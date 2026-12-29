import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { observe, inventory } from "../scripts/lib/maintenance-observation.mjs";

async function sample(t) {
  const home = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "aggregate-")),
  );
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const brainDir = path.join(home, "vault"),
    inboxDir = path.join(home, "inbox"),
    stateFile = path.join(home, "state.json"),
    dir = path.join(home, "cache"),
    conf = path.join(home, ".config/brain-monitor"),
    file = path.join(conf, "sample.observation.json");
  for (const folder of [
    dir,
    conf,
    inboxDir,
    brainDir + "/working",
    home + "/sources",
  ])
    await fs.mkdir(folder, { recursive: true });
  const privateValue = "never publish these sentences or filenames";
  const hash = createHash("sha256").update(privateValue).digest("hex");
  await fs.writeFile(brainDir + "/private.md", privateValue);
  await fs.writeFile(home + "/sources/record.pdf", privateValue);
  await fs.writeFile(
    stateFile,
    JSON.stringify({
      files: {
        "private.md": { revisionId: "r", contentHash: hash, localHash: hash },
      },
      pendingDeletions: [],
    }),
  );
  const options = {
    brainId: "sample",
    home,
    brainDir,
    stateFile,
    inboxDir,
    checks: [
      {
        name: "sync_health",
        status: "pass",
        details: {
          error: privateValue,
          state: "ok",
          checkedAt: "2026-12-27T09:00Z",
          ageMs: 200,
          maxAgeMs: 100,
        },
      },
    ],
    pool: {
      query: async (sql, args) => {
        assert.deepEqual(args, ["sample"]);
        assert.match(sql.trim(), /^select /);
        return {
          rows: sql.includes("source_artifacts")
            ? [
                { file: "sources/record.pdf", hash },
                { file: "../secret", hash },
              ]
            : [
                { file: "private.md", hash, rev: "r" },
                { file: "sources/other.md", rev: "s", hash },
              ],
        };
      },
    },
  };
  const enroll = async () =>
    fs.writeFile(
      file,
      JSON.stringify({
        enabled: true,
        brainId: "sample",
        brainDir,
        directory: dir,
        inode: (await fs.stat(dir)).ino,
      }),
      { mode: 0o600 },
    );
  return {
    options,
    dir,
    enroll,
    file,
    out: dir + "/maintenance-observation.txt",
  };
}

test("no enrollment, wrong profile or unsafe policy never exports", async (t) => {
  const { options, dir, enroll, file } = await sample(t);
  await observe(options);
  await enroll();
  await observe({ ...options, brainId: "other" });
  await observe({ ...options, brainDir: "/elsewhere" });
  await fs.chmod(file, 0o644);
  await assert.rejects(observe(options));
  assert.deepEqual(await fs.readdir(dir), []);
});
test("matching vault separated from source companions with no private values or paths", async (t) => {
  const { options, out, enroll } = await sample(t);
  options.doctorStartedAt = new Date().toISOString();
  options.checks.push({
    name: "sync_heartbeat",
    status: "pass",
    details: { createdAt: options.doctorStartedAt },
  });
  await enroll();
  const report = await observe(options),
    text = await fs.readFile(out, "utf8");
  assert.deepEqual(report, JSON.parse(text));
  assert.doesNotMatch(
    text,
    /never publish|private.md|secret|record.pdf|aggregate-|[a-f0-9]{64}/,
  );
  assert.equal(report.syncFresh, false);
  assert.equal(report.lintFresh, false);
  assert.equal(report.conflicts, null);
  assert.equal(report.inventory.markdown.matching, 1);
  assert.equal(report.inventory.markdown.hosted, 1);
  assert.equal(report.inventory.markdown.hostedOnlySources, 1);
  assert.equal(report.inventory.sources.binaries.matched, 1);
  assert.equal(report.inventory.sources.otherRecords, 1);
  assert.equal(report.inventory.sources.missingSourcePaths, 0);
  assert.equal(report.inventory.sources.mappedPaths, 1);
  assert.equal(report.sync_heartbeat.sourceTime, options.doctorStartedAt);
  assert.equal(report.doctorStartedAt, options.doctorStartedAt);
  assert.equal(Object.hasOwn(report, "sourceComparison"), false);
  assert.equal(await observe(options), undefined);
});

const sha = (value) => createHash("sha256").update(value).digest("hex");

async function enrolledComparison(t) {
  const fixture = await sample(t);
  const { options, enroll, file, out } = fixture;
  const root = path.join(options.home, "sources");
  const baseline = file.replace(".observation.", ".source-baseline.");
  await fs.writeFile(path.join(root, "unregistered.txt"), "private source");
  const entries = {
    [sha("sources/record.pdf")]: [
      "mapped",
      sha(await fs.readFile(path.join(root, "record.pdf"))),
    ],
    [sha("sources/unregistered.txt")]: ["local-only", sha("private source")],
  };
  await enroll();
  const conf = JSON.parse(await fs.readFile(file));
  async function pin(value) {
    const raw = JSON.stringify(value);
    await fs.writeFile(baseline, raw, { mode: 0o600 });
    await fs.writeFile(
      file,
      JSON.stringify({ ...conf, sourceBaselineSha256: sha(raw) }),
    );
  }
  await pin(entries);
  options.doctorStartedAt = new Date().toISOString();
  async function refresh() {
    await fs.rm(out, { force: true });
    const result = await observe(options);
    return result.sourceComparison;
  }
  return { ...fixture, root, baseline, entries, pin, refresh };
}

test("comparison upgrades a fresh old report and exports only bounded aggregate evidence", async (t) => {
  const { options, out, entries } = await enrolledComparison(t);
  await fs.writeFile(
    out,
    JSON.stringify({
      format: 2,
      inventory: {},
      brainId: options.brainId,
      doctorStartedAt: options.doctorStartedAt,
      at: options.doctorStartedAt,
    }),
  );
  const result = await observe(options);
  const c = result.sourceComparison;
  assert.match(c.baselineId, /^[a-f0-9]{32}$/);
  assert.deepEqual(c, {
    version: 1,
    status: "match",
    baselineId: c.baselineId,
    expected: 2,
    observed: 2,
    added: 0,
    removed: 0,
    changed: 0,
    remapped: 0,
    startedAt: c.startedAt,
    finishedAt: c.finishedAt,
  });
  assert.ok(
    result.at <= c.startedAt &&
      c.startedAt <= c.finishedAt &&
      c.finishedAt <= result.finished,
  );
  const body = await fs.readFile(out, "utf8");
  assert.doesNotMatch(
    body,
    /unregistered|private source|local-only|record.pdf|aggregate-|[0-9a-f]{64}/,
  );
  assert.ok(!body.includes(sha(JSON.stringify(entries)).slice(0, 32)));
  assert.equal(await observe(options), undefined);
});

test("content, rename and registration changes cannot hide behind unchanged totals", async (t) => {
  const { options, root, refresh } = await enrolledComparison(t);
  const a = path.join(root, "unregistered.txt");
  await fs.writeFile(a, "different");
  const change = await refresh();
  assert.equal(change.status, "investigate");
  assert.equal(change.changed, 1);
  await fs.rename(a, a + "-moved");
  const rename = await refresh();
  assert.equal(rename.status, "investigate");
  assert.equal(rename.observed, rename.expected);
  assert.deepEqual([rename.added, rename.removed, rename.changed], [1, 1, 0]);
  await fs.rename(a + "-moved", a);
  await fs.writeFile(a, "private source");
  const original = options.pool.query;
  options.pool.query = async (...args) => {
    const result = await original(...args);
    if (args[0].includes("source_artifacts"))
      result.rows[0].file = "sources/unregistered.txt";
    return result;
  };
  const remap = await refresh();
  assert.equal(remap.status, "investigate");
  assert.equal(remap.remapped, 2);
});

test("missing, linked, malformed, altered or non-private baselines never clear the check", async (t) => {
  const { options, baseline, file, out, pin, entries, refresh } =
    await enrolledComparison(t);
  const missing = { version: 1, status: "unobserved" };
  await fs.unlink(baseline);
  assert.deepEqual(await refresh(), missing);
  assert.equal(
    JSON.parse(await fs.readFile(out)).inventory.markdown.matching,
    1,
  );
  await fs.symlink(file, baseline);
  assert.deepEqual(await refresh(), missing);
  await fs.unlink(baseline);
  await pin({ bogus: ["mapped", "x"] });
  assert.deepEqual(await refresh(), missing);
  await pin(entries);
  await fs.appendFile(baseline, " ");
  assert.deepEqual(await refresh(), missing);
  await pin(entries);
  await fs.chmod(baseline, 0o644);
  assert.deepEqual(await refresh(), missing);
  const report = JSON.parse(await fs.readFile(out));
  report.at = new Date(Date.now() - 6 * 60000).toISOString();
  await fs.writeFile(out, JSON.stringify(report));
  await fs.chmod(baseline, 0o600);
  assert.equal((await observe(options)).sourceComparison.status, "match");
});

test("a different pin invalidates the cache and a failed inventory clears the comparison", async (t) => {
  const { options, pin, entries, out, file } = await enrolledComparison(t);
  const before = await observe(options);
  entries[sha("sources/unregistered.txt")][1] = sha("changed baseline");
  await pin(entries);
  const after = await observe(options);
  assert.notEqual(
    after.sourceComparison.baselineId,
    before.sourceComparison.baselineId,
  );
  assert.equal(after.sourceComparison.status, "investigate");
  await fs.writeFile(
    out,
    JSON.stringify({
      ...after,
      at: new Date(Date.now() - 3600000).toISOString(),
    }),
  );
  const broken = await observe({
    ...options,
    inboxDir: options.inboxDir + "-absent",
  });
  assert.equal(broken.inventory, null);
  assert.deepEqual(broken.sourceComparison, {
    version: 1,
    status: "unobserved",
  });
  const conf = JSON.parse(await fs.readFile(file));
  delete conf.sourceBaselineSha256;
  await fs.writeFile(file, JSON.stringify(conf));
  assert.equal((await observe(options)).sourceComparison, undefined);
});

test("an equal-size byte change between the two walks never yields a match", async (t) => {
  const { options, root, refresh } = await enrolledComparison(t);
  const readdir = fs.readdir;
  let visits = 0;
  t.mock.method(fs, "readdir", async (dir, ...args) => {
    if (dir === root && ++visits === 2)
      await fs.writeFile(path.join(root, "unregistered.txt"), "changed source");
    return readdir(dir, ...args);
  });
  assert.deepEqual(await refresh(), { version: 1, status: "unobserved" });
  assert.equal(visits, 2);
  assert.equal(options.brainId, "sample");
});
test("an inaccessible inbox is unobserved, not an empty inbox, and retry works", async (t) => {
  const { options, enroll, out } = await sample(t);
  await enroll();
  assert.equal(
    (await observe({ ...options, inboxDir: options.inboxDir + "-absent" }))
      .inventory,
    null,
  );
  assert.equal(await observe(options), undefined);
  await fs.unlink(out);
  await fs.writeFile(options.inboxDir + "/item.pdf", "example");
  await fs.writeFile(options.brainDir + "/private.md", "edit");
  const report = await observe(options);
  assert.equal(report.inventory.inbox.topLevelFiles, 1);
  assert.equal(report.inventory.markdown.matching, 0);
});
test("output links and changed destination rejected", async (t) => {
  const { options, enroll, dir, out } = await sample(t);
  await enroll();
  await fs.symlink(options.stateFile, out);
  await assert.rejects(observe(options));
  await fs.rename(dir, dir + "-old");
  await fs.mkdir(dir);
  await assert.rejects(observe(options));
});

test("a near match in the index does not establish a binary entry", async (t) => {
  const { options, enroll } = await sample(t);
  await enroll();
  await fs.writeFile(options.brainDir + "/working/doc.xlsx", "binary");
  await fs.writeFile(
    options.brainDir + "/working/INDEX.md",
    "## older-doc.xlsx",
  );
  const r = await observe(options);
  assert.deepEqual(r.inventory.working, {
    binaries: 1,
    readable: 1,
    listed: 0,
    matchingActiveOriginal: 0,
  });
});

test("only a unique working name and exact archived path count", async (t) => {
  const { options } = await sample(t);
  const root = path.join(options.brainDir, "working");
  await fs.mkdir(root + "/a");
  await fs.mkdir(root + "/b");
  await fs.writeFile(root + "/INDEX.md", "## doc.xlsx\n");
  const value = await fs.readFile(options.brainDir + "/private.md");
  await fs.writeFile(root + "/a/doc.xlsx", value);
  const first = await inventory(options);
  assert.equal(first.working.listed, 1);
  assert.equal(first.working.matchingActiveOriginal, 0);
  await fs.writeFile(root + "/b/doc.xlsx", value);
  const original = options.pool.query;
  options.pool.query = async (sql, args) => {
    const { rows } = await original(sql, args);
    if (sql.includes("source_artifacts"))
      rows.push({ ...rows[0], file: "brain/working/a/doc.xlsx" });
    return { rows };
  };
  const second = await inventory(options);
  assert.deepEqual(second.working, {
    binaries: 2,
    readable: 2,
    listed: 0,
    matchingActiveOriginal: 1,
  });
});

test("future cache clocks and incompatible prior snapshots cannot imply fresh checks", async (t) => {
  const { options, enroll, out } = await sample(t);
  await enroll();
  const future = new Date(Date.now() + 3600000).toISOString();
  options.checks[0].details.checkedAt = future;
  options.checks[0].details.ageMs = -2;
  options.checks.push({
    name: "lint_findings",
    status: "info",
    details: { checkedAt: future, freshness: "fresh" },
  });
  await fs.writeFile(
    out,
    JSON.stringify({
      format: 1,
      brainId: options.brainId,
      inventory: {},
      at: new Date().toISOString(),
    }),
  );
  const result = await observe(options);
  assert.equal(result.format, 2);
  assert.equal(result.syncFresh, false);
  assert.equal(result.lintFresh, false);
  const prior = JSON.stringify({ ...result, brainId: "different" });
  await fs.writeFile(out, prior);
  await assert.rejects(observe(options));
  assert.equal(await fs.readFile(out, "utf8"), prior);
});

test("changing enrollment invalidates cached coverage and fails closed without pins", async (t) => {
  const { options, enroll, file, out } = await sample(t);
  await enroll();
  await observe(options);
  const cfg = JSON.parse(await fs.readFile(file, "utf8"));
  await fs.writeFile(file, JSON.stringify({ ...cfg, knowledgeScan: {} }));
  const r = await observe(options);
  assert.deepEqual(r.knowledge, { version: 1, status: "unobserved" });
  assert.equal(r.inventory.markdown.matching, 1);
  assert.ok(!(await fs.readFile(out, "utf8")).includes("private.md"));
  await enroll();
  assert.ok(!Object.hasOwn(await observe(options), "knowledge"));
});

test("automatic observation binds actual parity and companion heads to local scans", async (t) => {
  const { existsSync } = await import("node:fs");
  if (
    !existsSync("/opt/homebrew/bin/gitleaks") ||
    !existsSync(os.homedir() + "/.config/gitleaks/global.toml")
  )
    return t.skip("local scanner not installed");
  const { scannerPins } = await import(
    "../scripts/lib/knowledge-observation.mjs"
  );
  const { options, enroll, file, out } = await sample(t);
  await enroll();
  const cfg = JSON.parse(await fs.readFile(file, "utf8"));
  await fs.writeFile(
    file,
    JSON.stringify({ ...cfg, knowledgeScan: await scannerPins() }),
  );
  const query = options.pool.query;
  for (const scenario of ["revision", "path", "clean", "flagged"]) {
    const fake =
      "gh" +
      "p_" +
      (await import("node:crypto")).randomBytes(18).toString("hex");
    options.pool.query = async (sql, args) => {
      const data = await query(sql, args);
      if (sql.includes("source_artifacts")) return data;
      const scan = sql.includes("left join");
      const rows = data.rows.map((r, i) => {
        const content =
          i === 1 && scenario === "flagged"
            ? fake
            : "never publish these sentences or filenames";
        if (scan && scenario === "revision" && !i) r.rev = "replaced";
        if (scan && scenario === "path" && i) r.file = "sources/next.md";
        return {
          ...r,
          content,
          hash: createHash("sha256").update(content).digest("hex"),
        };
      });
      return { rows: scan ? rows.reverse() : rows };
    };
    await fs.unlink(out).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
    const r = await observe(options);
    if (["revision", "path"].includes(scenario)) {
      assert.equal(r.inventory, null);
      assert.equal(r.knowledge.status, "unobserved");
    } else {
      assert.equal(r.inventory.markdown.matching, 1);
      assert.equal(r.knowledge.scanned, 2);
      assert.equal(
        r.knowledge.status,
        scenario === "clean" ? "checked" : "review",
      );
    }
    const body = await fs.readFile(out, "utf8");
    assert.ok(
      !body.includes(fake) &&
        !body.includes(".md") &&
        !body.includes("never publish"),
    );
  }
});
