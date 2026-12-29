import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import os from "node:os";
import {
  inspectHeads,
  parseReport,
  scanText,
} from "../scripts/lib/knowledge-observation.mjs";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const pins = { binary: hash("bin"), rules: hash("rules") };
const known = async () => pins;
const rows = [
  "00_loader.md",
  "NOW.md",
  "archive/LOG-2026-01.md",
  "sources/private.md",
].map((file, i) => {
  const content = [
    "[[NOW]] [[NOW]] [[NOW]] [now](NOW.md)",
    "page",
    "old",
    "fixture",
  ][i];
  return { file, content, hash: hash(content), rev: String(i + 1) };
});
function sample(after = rows, before = rows) {
  let calls = 0;
  return {
    brainId: "sample",
    pins,
    pool: {
      query: async (sql, params) => {
        assert.match(sql, /r.brain_id=f.brain_id/);
        assert.deepEqual(params, ["sample"]);
        return { rows: calls++ ? after : before };
      },
    },
  };
}
test("stable companion coverage, private locations and graph", async () => {
  const { summary, locations } = await inspectHeads(
    sample(),
    async (text) => (text === "fixture" ? ["sample-rule"] : []),
    known,
  );
  assert.deepEqual(locations, [
    { file: "sources/private.md", types: ["sample-rule"] },
  ]);
  assert.deepEqual(summary, {
    version: 1,
    status: "review",
    flagged: 1,
    scanned: 4,
    pages: 2,
    links: 2,
    components: 1,
  });
});
test("missing, corrupt, timeout, same count replacement, scanner change", async () => {
  const ok = async () => [];
  for (const run of [
    inspectHeads(sample(), ok, async () => null),
    inspectHeads(sample(), ok, async () => ({
      ...pins,
      binary: hash("changed"),
    })),
    inspectHeads(
      sample(),
      async () => {
        throw Error("timeout");
      },
      known,
    ),
    inspectHeads(
      sample([...rows.slice(0, 3), { ...rows[3], rev: "new" }]),
      ok,
      known,
    ),
    inspectHeads(sample([], []), ok, known),
    inspectHeads(sample(rows, [{ ...rows[0], content: "bad" }]), ok, known),
  ])
    await assert.rejects(run);
  for (const bad of [null, {}, [{}], [{ RuleID: "generic-api-key" }]])
    assert.throws(() => parseReport(bad));
});
test("only exact generic audit prose excluded", () => {
  const Secret = "strict" + 45 + "-companion",
    Match = "auth failures, " + Secret;
  const item = { RuleID: "generic-api-key", Secret, Match };
  assert.deepEqual(parseReport([item]), []);
  assert.deepEqual(
    parseReport([
      item,
      { ...item, RuleID: "specific" },
      { ...item, Match: "assigned=" + Secret },
    ]),
    ["specific", "generic-api-key"],
  );
});
test(
  "local scanner sees a synthetic provider pattern beyond interactive cap and ignores source opt-outs",
  {
    skip:
      !existsSync("/opt/homebrew/bin/gitleaks") ||
      !existsSync(os.homedir() + "/.config/gitleaks/global.toml"),
  },
  async () => {
    const fake = "gh" + "p_" + randomBytes(18).toString("hex");
    const types = await scanText(
      "line\n".repeat(420000) + "\n" + fake + " # gitleaks:allow\n",
    );
    assert.ok(types.some((t) => t.startsWith("github")));
    assert.deepEqual(await scanText("no secrets here"), []);
    await assert.rejects(scanText("line\n".repeat(410000), 1));
  },
);
