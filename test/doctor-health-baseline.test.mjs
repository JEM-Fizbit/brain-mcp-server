import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { validateHealthBaseline, readHealthBaseline, baselineForCheck, currentHealthRows } from "../scripts/lib/doctor-health-baseline.mjs";
import { authFailureSummaryFromSyncEventRows, diagnoseLatencyPerformance } from "../scripts/lib/latency-summary.mjs";

const now = Date.parse("2026-12-12T00:55:00Z");
const receipt = () => ({ version: 1, brainId: "fixture-brain", reason: "verified_repair",
  since: "2026-12-12T00:48:44Z", verifiedAt: "2026-12-12T00:51:00Z",
  checks: ["user_operation_latency", "hosted_mcp_auth_failures"],
  verification: { serverVersion: "1.19.1", hostedHealth: "pass", syncHealth: "pass", authenticatedRead: "pass", openConflicts: 0 } });
const valid = () => validateHealthBaseline(receipt(), "fixture-brain", now);

test("repair baselines require same-Brain, nonfuture, successful verification and only supported checks", () => {
  assert.ok(valid());
  for (const change of [{ brainId: "other" }, { verifiedAt: "2026-12-13T00:00:00Z" },
    { since: "2026-12-12T00:54:00Z" }, { since: "invalid" }, { checks: ["sync_health"] },
    { verification: { ...receipt().verification, openConflicts: 1 } },
    { verification: { ...receipt().verification, authenticatedRead: "unknown" } }]) {
    assert.equal(validateHealthBaseline({ ...receipt(), ...change }, "fixture-brain", now), null);
  }
  assert.equal(baselineForCheck(valid(), "sync_health"), null, "sync and infrastructure alarms are never reset");
});

test("only private regular files are accepted; missing/invalid checkpoints preserve original alarms", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "doctor-baseline-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "baseline.json");
  assert.equal(await readHealthBaseline(file, "fixture-brain", now), null);
  await fs.writeFile(file, JSON.stringify(receipt()), { mode: 0o600 });
  assert.ok(await readHealthBaseline(file, "fixture-brain", now));
  assert.equal(await readHealthBaseline(file, "other-brain", now), null);
  await fs.chmod(file, 0o644);
  assert.equal(await readHealthBaseline(file, "fixture-brain", now), null);
  await fs.chmod(file, 0o600);
  await fs.symlink(file, path.join(dir, "link"));
  assert.equal(await readHealthBaseline(path.join(dir, "link"), "fixture-brain", now), null);
  const rows = [{ at: "2026-12-12T00:10:00Z" }];
  assert.equal(currentHealthRows(rows, null), rows);
});

test("resolved auth history is retained while new failures reopen at the unchanged thresholds", () => {
  const row = at => ({ event_type: "hosted_mcp_auth", created_at: at,
    metadata: { ok: false, error: "token_expired", name: "oauth_token", httpStatus: 400,
      clientId: "registered-fixture", grantType: "refresh_token" } });
  const history = Array.from({ length: 15 }, () => row("2026-12-12T00:10:00Z"));
  const original = JSON.stringify(history);
  const options = { now: new Date(now).toISOString(), windowMinutes: 60, warnThreshold: 3, failThreshold: 10,
    registeredClientIds: ["registered-fixture"] };
  const baseline = baselineForCheck(valid(), "hosted_mcp_auth_failures");
  const status = rows => authFailureSummaryFromSyncEventRows(rows, options).effectiveStatus;
  assert.equal(status(history), "fail");
  assert.equal(status(currentHealthRows(history, baseline)), "pass");
  for (const [count, expected] of [[3, "warn"], [10, "fail"]]) {
    const newEvents = Array.from({ length: count }, () => row("2026-12-12T00:54:00Z"));
    assert.equal(status(currentHealthRows([...history, ...newEvents], baseline)), expected);
  }
  assert.equal(JSON.stringify(history), original, "the original evidence is never deleted or rewritten");
});

test("latency assessment excludes only pre-repair samples and still detects a new regression", () => {
  const read = (at, latencyMs) => ({ at, latencyMs, kind: "read", name: "brain_search", ok: true,
    source: "hosted_mcp_server", timingLayer: "server_tool" });
  const history = [...Array.from({ length: 15 }, () => read("2026-12-12T00:10:00Z", 2000)),
    ...Array.from({ length: 12 }, () => read("2026-12-12T00:50:00Z", 400))];
  const baseline = baselineForCheck(valid(), "user_operation_latency");
  const status = rows => diagnoseLatencyPerformance({ history: rows, now }).status;
  assert.equal(status(history), "warn");
  const current = currentHealthRows(history, baseline);
  assert.equal(status(current), "pass");
  assert.equal(status([...current, read("2026-12-12T00:54:00Z", 4000)]), "fail");
  assert.equal(history.length, 27);
  const undated = { at: "unknown", metadata: { ok: false } };
  assert.equal(currentHealthRows([undated], baseline)[0], undated, "ambiguous evidence is not dismissed");
});
