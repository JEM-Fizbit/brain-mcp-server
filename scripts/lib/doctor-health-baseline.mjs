import fs from "node:fs/promises";

const CHECKS = new Set(["user_operation_latency", "hosted_mcp_auth_failures"]);

/** An explicit owner-reviewed repair boundary, never an automatic alarm reset. */
export function validateHealthBaseline(value, brainId, now = Date.now()) {
  const since = Date.parse(value?.since || "");
  const verified = Date.parse(value?.verifiedAt || "");
  const proof = value?.verification;
  if (value?.version !== 1 || value.brainId !== brainId || value.reason !== "verified_repair" ||
      !Number.isFinite(since) || !Number.isFinite(verified) || since > verified || verified > now ||
      !Array.isArray(value.checks) || !value.checks.length || value.checks.some(check => !CHECKS.has(check)) ||
      proof?.hostedHealth !== "pass" || proof?.syncHealth !== "pass" || proof?.authenticatedRead !== "pass" ||
      proof?.openConflicts !== 0 || !/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(proof?.serverVersion || "")) return null;
  return {
    version: 1, brainId, since: new Date(since).toISOString(), verifiedAt: new Date(verified).toISOString(),
    reason: "verified_repair", checks: [...new Set(value.checks)],
    verification: { hostedHealth: "pass", syncHealth: "pass", authenticatedRead: "pass", openConflicts: 0,
      serverVersion: proof.serverVersion },
  };
}

export async function readHealthBaseline(file, brainId, now = Date.now()) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > 8192 || (stat.mode & 0o077) ||
        (process.getuid && stat.uid !== process.getuid())) return null;
    return validateHealthBaseline(JSON.parse(await fs.readFile(file, "utf8")), brainId, now);
  } catch { return null; } // Missing or invalid evidence keeps the original alarms.
}

export function baselineForCheck(baseline, check) {
  if (!baseline?.checks.includes(check)) return null;
  const { since, verifiedAt, reason, verification } = baseline;
  return { since, verifiedAt, reason, serverVersion: verification.serverVersion };
}

export function currentHealthRows(rows, baseline) {
  if (!baseline) return rows;
  const since = Date.parse(baseline.since);
  return rows.filter(row => {
    const at = Date.parse(row.at || row.created_at || "");
    // Ambiguous dates cannot be used to dismiss evidence.
    return !Number.isFinite(at) || at >= since;
  });
}
