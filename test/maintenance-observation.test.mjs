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
  assert.equal(await observe(options), undefined);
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
