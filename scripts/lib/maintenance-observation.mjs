// Optional local, aggregate-only handoff for a disconnected maintenance reader.
// No upload client, remote-control grant, task state, or access to other profiles.
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const safeId = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const name = "maintenance-observation.txt";
const interval = 30 * 60_000;
const hexDigest = /^[a-f0-9]{64}$/;
const sha = (data) => createHash("sha256").update(data).digest("hex");
const baselineId = (pin) => sha("source-comparison-v1:" + pin).slice(0, 32);
const stamp = (value) =>
  typeof value === "string" && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : null;

async function files(root, base = "") {
  const list = [];
  for (const e of await fs.readdir(path.join(root, base), {
    withFileTypes: true,
  })) {
    if (e.name.startsWith(".")) continue;
    const rel = path.join(base, e.name);
    if (e.isDirectory()) list.push(...(await files(root, rel)));
    else if (e.isFile()) list.push(rel);
    else throw Error("Unsupported filesystem entry");
  }
  return list.sort();
}

async function digest(root, rel) {
  const file = path.join(root, rel);
  if ((await fs.realpath(file)) !== file) throw Error("Unexpected link");
  const handle = await fs.open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!(await handle.stat()).isFile()) throw Error("Unexpected file type");
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false }))
      hash.update(chunk);
    return hash.digest("hex");
  } finally {
    await handle.close();
  }
}

// A local operator approves the exact baseline bytes. Nothing in the vault,
// database or synced report may choose the file, change the pin or reset it.
async function readBaseline({ file, pin }) {
  if (
    typeof pin !== "string" ||
    !hexDigest.test(pin) ||
    (await fs.realpath(file)) !== file
  )
    throw Error("Invalid source baseline");
  const handle = await fs.open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.uid !== process.getuid() ||
      stat.mode & 0o077 ||
      stat.nlink !== 1 ||
      stat.size > 16 * 1024 * 1024
    )
      throw Error("Unsafe source baseline");
    const bytes = await handle.readFile();
    if (sha(bytes) !== pin) throw Error("Changed source baseline");
    const expected = JSON.parse(bytes);
    const entries = Object.entries(expected);
    if (
      Array.isArray(expected) ||
      !entries.length ||
      entries.some(
        ([key, value]) =>
          !hexDigest.test(key) ||
          !Array.isArray(value) ||
          value.length !== 2 ||
          typeof value[0] !== "string" ||
          !/^[a-zA-Z0-9_-]{1,64}$/.test(value[0]) ||
          typeof value[1] !== "string" ||
          !hexDigest.test(value[1]),
      )
    )
      throw Error("Invalid source baseline entries");
    return new Map(entries);
  } finally {
    await handle.close();
  }
}

async function compareSources(root, candidates, mapped, baseline) {
  const startedAt = new Date().toISOString();
  const expected = await readBaseline(baseline);
  const current = new Map();
  let added = 0,
    changed = 0,
    remapped = 0;
  for (const file of candidates) {
    const key = sha(file);
    const hash = await digest(root, file.slice(8));
    current.set(key, hash);
    const entry = expected.get(key);
    if (!entry) added++;
    else {
      if (entry[1] !== hash) changed++;
      if ((entry[0] === "mapped") !== mapped.has(file)) remapped++;
    }
  }
  // A single walk can straddle a sync. Reject movement, even if totals agree.
  for (const rel of await files(root)) {
    const key = sha("sources/" + rel);
    if (!current.has(key) || current.get(key) !== (await digest(root, rel)))
      throw Error("Unstable source inventory");
    current.delete(key);
  }
  if (current.size || (await fs.realpath(root)) !== root)
    throw Error("Unstable source inventory");
  await readBaseline(baseline);
  const removed = expected.size - (candidates.size - added);
  return {
    version: 1,
    baselineId: baselineId(baseline.pin),
    startedAt,
    finishedAt: new Date().toISOString(),
    status: added || removed || changed || remapped ? "investigate" : "match",
    expected: expected.size,
    observed: candidates.size,
    added,
    removed,
    changed,
    remapped,
  };
}

export async function inventory({
  brainId,
  brainDir,
  stateFile,
  inboxDir,
  pool,
  comparison,
  recordHeads,
}) {
  const state = await fs.readFile(stateFile, "utf8");
  const { files: tracked, pendingDeletions } = JSON.parse(state);
  for (const root of [
    brainDir,
    inboxDir,
    stateFile,
    path.join(path.dirname(brainDir), "sources"),
  ]) {
    if ((await fs.realpath(root)) !== path.resolve(root))
      throw Error("Unexpected root link");
  }
  const entries = await fs.readdir(inboxDir, { withFileTypes: true });
  const inbox = entries.filter(
    (e) =>
      !e.name.startsWith(".") && ![".gitkeep", "README.md"].includes(e.name),
  );
  const all = await files(brainDir);
  const local = all.filter((f) => f.endsWith(".md"));
  const working = all.filter(
    (f) => f.startsWith("working/") && !f.endsWith(".md"),
  );
  // Never follow a path supplied by a hosted record.
  const { rows } = await pool.query(
    `
    select f.filename as file,r.id::text as rev,r.content_sha256 as hash
    from brain.brain_files f join brain.brain_file_revisions r on r.id=f.current_revision_id
    where f.brain_id=$1 and r.brain_id=$1 and not r.deleted
  `,
    [brainId],
  );
  recordHeads?.(rows);
  const vault = rows.filter((r) => !r.file.startsWith("sources/"));
  const heads = new Map(vault.map((r) => [r.file, r]));
  const matched = [];
  for (const f of local) {
    const r = heads.get(f),
      t = tracked[f];
    if (
      r &&
      t?.revisionId === r.rev &&
      t.contentHash === r.hash &&
      t.localHash === r.hash &&
      (await digest(brainDir, f)) === r.hash
    )
      matched.push(f);
  }
  const originals = await pool.query(
    `
    select case when a.external_provider in ('brain_local','local_filesystem')
      then a.external_id end as file,a.content_sha256 as hash
    from brain.source_artifacts a join brain.sources s on s.id=a.source_id
    where s.brain_id=$1 and a.artifact_kind='original' and a.retention_status='active'
  `,
    [brainId],
  );
  const sources = path.join(path.dirname(brainDir), "sources");
  const candidates = new Set((await files(sources)).map((f) => "sources/" + f));
  // Markdown companions can legitimately change after an original is archived.
  // The original comparison is scoped to active records with local source paths.
  const byType = {
    binaries: { mapped: 0, matched: 0 },
    markdown: { mapped: 0, matched: 0 },
  };
  const uniqueMapped = new Set();

  for (const row of originals.rows) {
    if (!candidates.has(row.file)) continue;
    uniqueMapped.add(row.file);
    const group = row.file.endsWith(".md") ? byType.markdown : byType.binaries;
    group.mapped++;
    if ((await digest(sources, row.file.slice(8))) === row.hash)
      group.matched++;
  }
  const workingHashes = [];
  if (comparison) {
    // A missing baseline must not suppress unrelated health observations.
    comparison.result = await compareSources(
      sources,
      candidates,
      uniqueMapped,
      comparison,
    ).catch(() => ({ version: 1, status: "unobserved" }));
  }
  for (const f of working) workingHashes.push(await digest(brainDir, f));
  const indexed = working.length
    ? await fs.readFile(path.join(brainDir, "working/INDEX.md"), "utf8")
    : "";
  const headings = indexed.split(/\r?\n/);
  const described = working.filter((f) => {
    const base = path.basename(f);
    return (
      !/[\r\n]/.test(base) &&
      working.filter((other) => path.basename(other) === base).length === 1 &&
      headings.filter((line) => line === "## " + base).length === 1
    );
  }).length;
  if (
    state !== (await fs.readFile(stateFile, "utf8")) ||
    JSON.stringify(all) !== JSON.stringify(await files(brainDir))
  )
    throw Error("Inventory moved");
  return {
    markdown: {
      hosted: vault.length,
      hostedOnlySources: rows.length - vault.length,
      tracked: Object.keys(tracked).length,
      local: local.length,
      matching: matched.length,
      pendingDeletes: pendingDeletions?.length ?? null,
    },
    inbox: {
      topLevelFiles: inbox.filter((e) => e.isFile()).length,
      otherEntries: inbox.filter((e) => !e.isFile()).length,
    },
    working: {
      binaries: working.length,
      readable: workingHashes.length,
      listed: described,
      matchingActiveOriginal: workingHashes.filter((h, i) =>
        originals.rows.some(
          (r) => r.file === "brain/" + working[i] && r.hash === h,
        ),
      ).length,
    },
    sources: {
      activeOriginalRecords: originals.rows.length,
      mappedPaths: uniqueMapped.size,
      missingSourcePaths: originals.rows.filter(
        (r) => r.file?.startsWith("sources/") && !candidates.has(r.file),
      ).length,
      workingRecords: originals.rows.filter((r) =>
        r.file?.startsWith("brain/working/"),
      ).length,
      ...byType,
      unmatchedLocalPaths: candidates.size - uniqueMapped.size,
      otherRecords:
        originals.rows.length - byType.binaries.mapped - byType.markdown.mapped,
    },
  };
}

// A fixed filename inside an owner-selected, existing, identity-pinned directory.
// The private enrollment lives outside the synced vault and the output folder.
export async function observe(options) {
  const { brainId, brainDir, checks, home = os.homedir() } = options;
  if (!safeId.test(brainId)) return;
  const opt = path.join(
    home,
    ".config",
    "brain-monitor",
    brainId + ".observation.json",
  );
  const stat = await fs.lstat(opt).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (!stat) return;
  if (
    (await fs.realpath(opt)) !== opt ||
    !stat.isFile() ||
    stat.uid !== process.getuid() ||
    stat.mode & 0o077
  )
    throw Error("Unsafe enrollment");
  const conf = JSON.parse(await fs.readFile(opt, "utf8"));
  if (
    conf.brainId !== brainId ||
    conf.brainDir !== brainDir ||
    conf.enabled !== true
  )
    return;
  const enrolled = Object.hasOwn(conf, "knowledgeScan");
  const dir = conf.directory;
  const comparison = Object.hasOwn(conf, "sourceBaselineSha256")
    ? {
        file: path.join(path.dirname(opt), brainId + ".source-baseline.json"),
        pin: conf.sourceBaselineSha256,
      }
    : undefined;
  const out = path.join(dir, name);
  const target = await fs.stat(dir);
  if (
    !target.isDirectory() ||
    target.uid !== process.getuid() ||
    target.ino !== conf.inode ||
    (await fs.realpath(dir)) !== dir ||
    !dir.startsWith(home + "/") ||
    dir.startsWith(brainDir + "/") ||
    dir === brainDir
  )
    throw Error("Destination moved");
  const old = await fs.lstat(out).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (old && (!old.isFile() || old.uid !== process.getuid()))
    throw Error("Unsafe output");
  if (old) {
    if (old.size > 8192) throw Error("Unexpected output size");
    const last = JSON.parse(await fs.readFile(out, "utf8"));
    if (last.brainId !== brainId || ![1, 2].includes(last.format))
      throw Error("Unexpected report");
    const age = Date.now() - Date.parse(last.at);
    const previous = last.sourceComparison;
    const sameProfile = comparison
      ? previous?.version === 1 &&
        (previous.status === "unobserved" ||
          (typeof comparison.pin === "string" &&
            previous.baselineId === baselineId(comparison.pin)))
      : previous === undefined;
    if (
      sameProfile &&
      stat.mtimeMs <= Date.parse(last.at) &&
      (enrolled
        ? last.knowledge?.version === 1
        : !Object.hasOwn(last, "knowledge")) &&
      last.format === 2 &&
      Object.hasOwn(last, "doctorStartedAt") &&
      age >= 0 &&
      age <
        (last.inventory &&
        previous?.status !== "unobserved" &&
        last.knowledge?.status !== "unobserved"
          ? interval
          : 5 * 60_000)
    )
      return;
  }
  const at = new Date().toISOString();
  const report = {
    format: 2,
    brainId,
    doctorStartedAt: stamp(options.doctorStartedAt),
    at,
  };
  const check = (k) => checks.find((c) => c.name === k);
  for (const key of [
    "sync_health",
    "hosted_health",
    "postgres_summary",
    "lint_findings",
    "sync_heartbeat",
    "launchd",
    "inbox",
  ]) {
    const c = check(key);
    report[key] = {
      status: ["pass", "warn", "info", "fail"].includes(c?.status)
        ? c.status
        : "unobserved",
      sourceTime: stamp(
        c?.details?.checkedAt ??
          c?.details?.observedAt ??
          c?.details?.versionObservedAt ??
          (key === "sync_heartbeat" ? c?.details?.createdAt : null),
      ),
    };
  }
  report.doctorAssessment = checks.some((c) => c.status === "fail")
    ? "fail"
    : checks.some((c) => c.status === "warn")
      ? "warn"
      : "pass";
  const sync = check("sync_health")?.details;
  report.syncFresh =
    Number.isFinite(sync?.ageMs) &&
    sync.ageMs >= 0 &&
    report.sync_health.sourceTime !== null &&
    report.sync_health.sourceTime <= at &&
    check("sync_health")?.details?.state === "ok" &&
    (check("sync_health")?.details?.ageMs ?? Infinity) <=
      (check("sync_health")?.details?.maxAgeMs ?? -1);
  report.lintFresh =
    report.lint_findings.sourceTime !== null &&
    report.lint_findings.sourceTime <= at &&
    check("lint_findings")?.details?.freshness === "fresh";
  report.conflicts = Number.isSafeInteger(
    check("postgres_summary")?.details?.openConflicts,
  )
    ? check("postgres_summary").details.openConflicts
    : null;
  let inventoryHeads;
  try {
    report.inventory = await inventory({
      ...options,
      comparison,
      recordHeads: (rows) => {
        inventoryHeads = rows;
      },
    });
  } catch {
    report.inventory = null;
  }
  if (comparison)
    report.sourceComparison = (report.inventory && comparison.result) || {
      version: 1,
      status: "unobserved",
    };
  if (enrolled) {
    report.knowledge = { version: 1, status: "unobserved" };
    try {
      if (!report.inventory || !inventoryHeads)
        throw Error("Missing inventory");
      const { inspectHeads } = await import("./knowledge-observation.mjs");
      const { summary } = await inspectHeads({
        pool: options.pool,
        brainId,
        pins: conf.knowledgeScan,
        inventoryHeads,
      });
      const md = report.inventory?.markdown;
      if (md && md.hosted + md.hostedOnlySources === summary.scanned)
        report.knowledge = summary;
    } catch (error) {
      if (error?.code === "HEADS_MOVED") {
        report.inventory = null;
        if (comparison)
          report.sourceComparison = { version: 1, status: "unobserved" };
      }
      // Never print a scanner error or claim coverage on failure.
    }
  }
  report.finished = new Date().toISOString();
  const tmp = path.join(dir, "." + randomUUID() + ".tmp");
  await fs.writeFile(tmp, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  try {
    await fs.rename(tmp, out);
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
  return report;
}
