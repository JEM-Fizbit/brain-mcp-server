import { hostedLintFingerprint, refreshLintCache, readLintCache, validLintAssessment } from "./lib/lint-cache.mjs";
import {readRegistry, selectCredential, credentialStatus, managedFlyEnv} from "./lib/fly-credentials.mjs";
import { evaluateSupervision } from "./lib/sync-supervision.mjs";
import { readHealthBaseline, baselineForCheck, currentHealthRows } from "./lib/doctor-health-baseline.mjs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import pg from "pg";
import { loadLocalEnv } from "./lib/load-local-env.mjs";
import {
  evaluateSyncHeartbeatCheck,
  SYNC_HEARTBEAT_EVENT_TYPE,
} from "./lib/sync-heartbeat.mjs";
import {
  diagnoseLatencyPerformance,
  authFailureSummaryFromSyncEventRows,
  HOSTED_MCP_AUTH_EVENT_TYPE,
  HOSTED_MCP_LATENCY_EVENT_TYPE,
  latencyHistoryFromSnapshot,
  latencyHistoryFromSyncEventRows,
  latestSuccessfulLatency,
  normalizeLatencySloThresholds,
  operationEventLogFromSyncEventRows,
  operationKindLabel,
  slowestLatencyOperations,
  summarizeOperationUsage,
  summarizeLatencyHistory,
  summarizeLatencyHistoryByTimingLayer,
  summarizeLatencyHistoryByTool,
} from "./lib/latency-summary.mjs";
import { classifyPoolerUrl } from "../dist/services/pooler.js";
import { readAuthAlertThresholds } from "../dist/services/auth-alert.js";
import {
  enforceOperatorAlarmContract,
  classifyFlyStatusError,
  classifyFlyStatusOutput,
  classifyLintFindings,
  hostedAuthFailureGuidance,
  classifyPostgresError,
  consecutiveFailureStreak,
  postgresFailureDetail,
  postgresFailureStatus,
  evaluateSyncHealth,
  syncHealthAction,
  OPERATOR_ALARM_CHECKS,
} from "./lib/doctor-actionability.mjs";
import {
  applyBrainMonitorProfileEnv,
  assertHostedRuntimeBinding,
} from "./lib/hosted-runtime-binding.mjs";
import { hostedHealthFailureDetails } from "./lib/hosted-health-failure.mjs";

try {
  loadLocalEnv();
  await applyBrainMonitorProfileEnv(process.env);
  assertHostedRuntimeBinding(process.env, "Hosted doctor");
} catch (error) {
  process.stderr.write(`[hosted-doctor] ${error?.message || error}\n`);
  process.exit(2);
}

const exec = promisify(execFile);
const { Pool } = pg;

const baseUrl = (process.env.BRAIN_HOSTED_BASE_URL || "https://jem-brain-mcp.fly.dev")
  .replace(/\/$/, "");
const flyApp = process.env.BRAIN_FLY_APP?.trim();
const brainId = process.env.BRAIN_ID || "ai-brain-jem";
const brainDir =
  process.env.BRAIN_DIR || path.join(os.homedir(), "Projects", "ai-brain-jem", "brain");
const inboxDir =
  process.env.BRAIN_INBOX_DIR || path.resolve(brainDir, "..", "inbox");
const stateFile =
  process.env.BRAIN_SYNC_STATE_FILE ||
  path.resolve(brainDir, "..", ".brain-sync", "state.json");
const lockFile = process.env.BRAIN_SYNC_LOCK_FILE || `${stateFile}.lock`;
const healthFile =
  process.env.BRAIN_SYNC_HEALTH_FILE || `${stateFile}.health.json`;
const lintReportFile =
  process.env.BRAIN_LINT_REPORT_FILE ||
  path.join(path.dirname(healthFile), "hosted-lint-report.json");
const syncLogDir =
  process.env.BRAIN_SYNC_LOG_DIR ||
  process.env.BRAIN_SYNC_LAUNCHD_LOG_DIR ||
  path.dirname(healthFile);
const cockpitHost = process.env.BRAIN_COCKPIT_HOST || "127.0.0.1";
const cockpitPort = Number(process.env.BRAIN_COCKPIT_PORT || 8787);
const cockpitUrl =
  process.env.BRAIN_COCKPIT_URL || `http://${cockpitHost}:${cockpitPort}/`;
const profileName =
  process.env.BRAIN_PROFILE_NAME || process.env.BRAIN_DISPLAY_NAME || brainId;
const userOperationLatencyFile =
  process.env.BRAIN_HOSTED_MCP_LATENCY_FILE ||
  path.resolve(brainDir, "..", ".brain-sync", "hosted-mcp-latency.json");
const userOperationTelemetryCacheFile =
  process.env.BRAIN_DOCTOR_OPERATION_CACHE_FILE ||
  path.join(path.dirname(healthFile), "hosted-doctor-operation-cache.json");
const userOperationTelemetryRefreshMs = Math.max(
  60_000,
  Number(process.env.BRAIN_DOCTOR_OPERATION_REFRESH_MS || 15 * 60 * 1000)
);
const healthBaseline = await readHealthBaseline(
  path.join(path.dirname(healthFile), "hosted-doctor-health-baseline.json"), brainId
);
// Spec 019 phase 1. `hosted-doctor.out.json` is overwritten every cycle, so a
// failing snapshot is gone before it can be examined and a one-off cannot be
// told from a pattern. Keep a small bounded verdict history beside it.
const doctorHistoryFile =
  process.env.BRAIN_DOCTOR_HISTORY_FILE ||
  path.join(path.dirname(healthFile), "hosted-doctor-history.json");
const doctorHistoryLimit = Math.max(
  2,
  Number(process.env.BRAIN_DOCTOR_HISTORY_LIMIT || 40)
);
const postgresRetryAttempts = Math.max(
  1,
  Number(process.env.BRAIN_DOCTOR_POSTGRES_RETRY_ATTEMPTS || 3)
);
const postgresRetryBackoffMs = Math.max(
  0,
  Number(process.env.BRAIN_DOCTOR_POSTGRES_RETRY_BACKOFF_MS || 400)
);
const forceDeepOperationRefresh = process.env.BRAIN_DOCTOR_FORCE_DEEP === "1";
const userOperationLatencyHistoryLimit = Math.max(
  1,
  Number(process.env.BRAIN_HOSTED_MCP_LATENCY_HISTORY_LIMIT || 240)
);
const userOperationEventLogLimit = Math.max(
  1,
  Number(process.env.BRAIN_HOSTED_MCP_EVENT_LOG_LIMIT || 60)
);
const userOperationEventLogWindowDays = Math.max(
  1,
  Number(process.env.BRAIN_HOSTED_MCP_EVENT_LOG_DAYS || 30)
);
const ignoredInboxFilenames = new Set([".gitkeep", "README.md"]);
const authFailureEventLimit = Math.max(
  100,
  Number(process.env.BRAIN_HOSTED_MCP_AUTH_EVENT_LIMIT || 1000)
);
const authFailureRecentLimit = Math.max(
  1,
  Number(process.env.BRAIN_HOSTED_MCP_AUTH_RECENT_LIMIT || 20)
);
const authFailureBucketCount = Math.max(
  2,
  Number(process.env.BRAIN_HOSTED_MCP_AUTH_BUCKETS || 6)
);
const authStaleGraceMinutes = Math.max(
  1,
  Number(process.env.BRAIN_HOSTED_MCP_AUTH_STALE_GRACE_MINUTES || 10)
);
const supervisor = process.env.BRAIN_SYNC_SUPERVISOR || "launchd";
const monitorStackFile =
  process.env.BRAIN_MONITOR_STACK_FILE ||
  path.join(path.dirname(healthFile), "brain-monitor-stack.json");
const monitorStackMaxAgeMs = Number(
  process.env.BRAIN_MONITOR_STACK_MAX_AGE_MS || 2 * 60 * 1000
);
const launchdLabel = process.env.BRAIN_SYNC_LAUNCHD_LABEL || "com.jem.brain-sync";
const databaseUrl = process.env.BRAIN_REVISION_DATABASE_URL;
const doctorConnectionString = databaseUrl;
const doctorDbTimeoutMs = Math.max(
  1_000,
  Number(process.env.BRAIN_DOCTOR_DB_TIMEOUT_MS || 5_000)
);
const doctorPool = databaseUrl
  ? new Pool({
      max: 2,
      connectionString: doctorConnectionString,
      connectionTimeoutMillis: doctorDbTimeoutMs,
      query_timeout: doctorDbTimeoutMs,
      statement_timeout: doctorDbTimeoutMs,
    })
  : null;
const maxSyncHealthAgeMs = Number(
  process.env.BRAIN_SYNC_HEALTH_MAX_AGE_MS || 2 * 60 * 1000
);
const maxSyncHeartbeatAgeMs = Number(
  process.env.BRAIN_SYNC_HEARTBEAT_MAX_AGE_MS || 5 * 60 * 1000
);
const lintNudgeDays = Number(process.env.BRAIN_LINT_NUDGE_DAYS || 30);
const latencySloThresholds = normalizeLatencySloThresholds({
  serverReadP95WarnMs: numericEnv("BRAIN_SLO_SERVER_READ_P95_WARN_MS"),
  serverReadP95FailMs: numericEnv("BRAIN_SLO_SERVER_READ_P95_FAIL_MS"),
  serverWriteP95WarnMs: numericEnv("BRAIN_SLO_SERVER_WRITE_P95_WARN_MS"),
  serverWriteP95FailMs: numericEnv("BRAIN_SLO_SERVER_WRITE_P95_FAIL_MS"),
  clientReadP95WarnMs: numericEnv("BRAIN_SLO_CLIENT_READ_P95_WARN_MS"),
  clientReadP95FailMs: numericEnv("BRAIN_SLO_CLIENT_READ_P95_FAIL_MS"),
  clientWriteP95WarnMs: numericEnv("BRAIN_SLO_CLIENT_WRITE_P95_WARN_MS"),
  clientWriteP95FailMs: numericEnv("BRAIN_SLO_CLIENT_WRITE_P95_FAIL_MS"),
  syncWaitP95WarnMs: numericEnv("BRAIN_SLO_SYNC_WAIT_P95_WARN_MS"),
  syncWaitP95FailMs: numericEnv("BRAIN_SLO_SYNC_WAIT_P95_FAIL_MS"),
  dbMaxSpanWarnMs: numericEnv("BRAIN_SLO_DB_MAX_SPAN_WARN_MS"),
  dbMaxSpanFailMs: numericEnv("BRAIN_SLO_DB_MAX_SPAN_FAIL_MS"),
  dbSpanWindowMs: numericEnv("BRAIN_SLO_DB_SPAN_WINDOW_MS"),
  dbSpanPercentile: numericEnv("BRAIN_SLO_DB_SPAN_PERCENTILE"),
  dbSpanMinBreachCount: numericEnv("BRAIN_SLO_DB_SPAN_MIN_BREACH_COUNT"),
  dbFailedQueryWarnCount: numericEnv("BRAIN_SLO_DB_FAILED_QUERY_WARN_COUNT"),
});
const CHECK_STATUS_RANK = {
  pass: 0,
  info: 0,
  warn: 1,
  fail: 2,
};

const checks = [];
let maintenanceLintReportPromise = null;
let maintenanceLintReportError = null;

function addCheck(name, status, details = {}) {
  const check = { name, status, details };
  checks.push(check);
  return check;
}

// --- Spec 019 phase 1: bounded verdict history ---

let doctorHistory = [];

async function loadDoctorHistory() {
  try {
    const parsed = JSON.parse(await fs.readFile(doctorHistoryFile, "utf-8"));
    const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
    doctorHistory = entries.filter(
      (entry) => entry && entry.brainId === brainId && entry.checkedAt
    );
  } catch {
    doctorHistory = [];
  }
}

function previousConsecutiveFailures(checkName) {
  return consecutiveFailureStreak(doctorHistory, checkName);
}

async function appendDoctorHistory(entry) {
  const entries = [...doctorHistory, entry].slice(-doctorHistoryLimit);
  const tempPath = `${doctorHistoryFile}.${process.pid}.next`;
  try {
    await fs.mkdir(path.dirname(doctorHistoryFile), { recursive: true });
    await fs.writeFile(
      tempPath,
      `${JSON.stringify({ version: 1, brainId, entries }, null, 2)}\n`,
      "utf-8"
    );
    await fs.rename(tempPath, doctorHistoryFile);
  } catch {
    // History is diagnostic context, never a gate. A failure to persist it must
    // not change the verdict the operator sees this cycle.
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
  }
}

function numericEnv(name) {
  if (process.env[name] === undefined || process.env[name] === "") return undefined;
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

function readConfiguredProfiles() {
  if (!process.env.BRAIN_COCKPIT_PROFILES_JSON) return [];
  try {
    const profiles = JSON.parse(process.env.BRAIN_COCKPIT_PROFILES_JSON);
    if (!Array.isArray(profiles)) return [];
    return profiles
      .map((profile) => ({
        brainId: profile.brainId || profile.id || null,
        profileName:
          profile.profileName || profile.displayName || profile.name || profile.brainId || null,
        stateFile: profile.stateFile || profile.syncStateFile || null,
        healthFile: profile.healthFile || profile.syncHealthFile || null,
        logDir: profile.logDir || null,
        cockpitUrl: profile.cockpitUrl || null,
      }))
      .filter((profile) => profile.brainId);
  } catch {
    return [];
  }
}

function profileDisplayLabel(profile) {
  const id = profile.brainId || brainId;
  const name = profile.profileName || profile.displayName || profile.name || id;
  return name && name !== id ? `${name} (${id})` : id;
}

function profileSwitcherLabel(profile) {
  const label = profile.profileLabel || profileDisplayLabel(profile);
  return profile.isCurrent ? `${label} - current` : label;
}

function buildProfileSummary() {
  const configuredProfiles = readConfiguredProfiles();
  const availableProfiles = configuredProfiles.length
    ? configuredProfiles
    : [
        {
          brainId,
          profileName,
          stateFile,
          healthFile,
          logDir: syncLogDir,
          cockpitUrl,
        },
      ];
  let enrichedProfiles = availableProfiles.map((profile) => {
    const enrichedProfile = {
      ...profile,
      profileName: profile.profileName || profile.brainId,
      isCurrent: profile.brainId === brainId,
    };
    const profileLabel = profileDisplayLabel(enrichedProfile);
    return {
      ...enrichedProfile,
      profileLabel,
      switcherLabel: profileSwitcherLabel({ ...enrichedProfile, profileLabel }),
    };
  });
  let currentProfile = enrichedProfiles.find((profile) => profile.isCurrent);
  if (!currentProfile) {
    const profileLabel = profileDisplayLabel({ brainId, profileName });
    currentProfile = {
      brainId,
      profileName,
      stateFile,
      healthFile,
      logDir: syncLogDir,
      cockpitUrl,
      isCurrent: true,
      profileLabel,
      switcherLabel: profileSwitcherLabel({
        brainId,
        profileName,
        isCurrent: true,
        profileLabel,
      }),
    };
    enrichedProfiles = [currentProfile, ...enrichedProfiles];
  }

  return {
    brainId,
    profileName,
    profileLabel: currentProfile.profileLabel,
    switcherLabel: currentProfile.switcherLabel,
    profileCount: enrichedProfiles.length,
    isMultiProfile: enrichedProfiles.length > 1,
    currentProfile,
    brainDir,
    inboxDir,
    stateFile,
    lockFile,
    healthFile,
    logDir: syncLogDir,
    cockpitUrl,
    supervisor,
    monitorStackFile,
    hostedBaseUrl: baseUrl,
    metricScopes: {
      brainScoped: ["hosted files", "local files", "conflicts", "sync health"],
      hostedScoped: ["auth failures", "operation usage", "latency"],
    },
    availableProfiles: enrichedProfiles,
  };
}

function isIgnoredInboxEntry(name) {
  return name.startsWith(".") || ignoredInboxFilenames.has(name);
}

function combineCheckStatuses(...statuses) {
  return statuses
    .flat()
    .filter(Boolean)
    .reduce(
      (current, next) =>
        (CHECK_STATUS_RANK[next] ?? 0) > (CHECK_STATUS_RANK[current] ?? 0)
          ? next
          : current,
      "pass"
    );
}

function lastCheckByName(name) {
  for (let index = checks.length - 1; index >= 0; index -= 1) {
    if (checks[index]?.name === name) return checks[index];
  }
  return null;
}

async function timedCheck(name, fn) {
  const startedAt = Date.now();
  try {
    await fn();
  } finally {
    const check = lastCheckByName(name);
    if (check) {
      check.details.latencyMs = Date.now() - startedAt;
    }
  }
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error?.code === "ESRCH") return false;
    return true;
  }
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, "utf-8"));
}

function readMaintenanceLintReport() {
  if (!maintenanceLintReportPromise) {
    maintenanceLintReportPromise = (async () => {
      if (!doctorPool) {
        const cached = await readLintCache(lintReportFile, brainId);
        return { ...(cached || { version: 2, brainId, checkedAt: null }),
          observation: { state: "unobserved", observedAt: new Date().toISOString(), reason: "hosted_store_unavailable" } };
      }
      const [{ PostgresRevisionStore }, { RevisionBrainStore }, { runLint },
        { planLintFixes }, { brainDate }, { resolveBrain, stdioPrincipal },
        { lintAssessment }] = await Promise.all([
        import("../dist/sync/postgres-revision-store.js"),
        import("../dist/services/revision-brain-store.js"),
        import("../dist/services/lint.js"),
        import("../dist/services/lint-apply.js"),
        import("../dist/services/date.js"),
        import("../dist/services/registry.js"),
        import("./lib/lint-assessment.mjs"),
      ]);
      const { brain } = await resolveBrain(brainId, stdioPrincipal());
      const store = new RevisionBrainStore(new PostgresRevisionStore(doctorPool));
      return refreshLintCache({
        file: lintReportFile, brainId, source: "doctor_hosted",
        getFingerprint: () => hostedLintFingerprint(doctorPool, brainId,
          [baseUrl, process.env.BRAIN_EXPECTED_SUPABASE_PROJECT_REF], brain.lint),
        assess: async () => lintAssessment({ brainId,
          report: await runLint(brainId, store),
          plan: await planLintFixes(brainId, brainDate(), 30, store),
          sourceLinkAudit: { state: "unavailable", reason: "Doctor assesses hosted vault Markdown; local source-link audit requires Maintenance refresh." },
        }),
      });
    })().catch(() => {
      maintenanceLintReportError = "lint assessment unavailable";
      return null;
    });
  }
  return maintenanceLintReportPromise;
}

async function addFreshOperationCacheCheck() {
  if (forceDeepOperationRefresh) return false;
  try {
    const cache = await readJson(userOperationTelemetryCacheFile);
    const cachedAtMs = Date.parse(cache.cachedAt || "");
    const ageMs = Number.isFinite(cachedAtMs) ? Date.now() - cachedAtMs : Infinity;
    if (
      cache.version !== 1 ||
      cache.brainId !== brainId ||
      cache.check?.name !== "user_operation_latency" ||
      JSON.stringify(cache.check.details?.healthBaseline || null) !==
        JSON.stringify(baselineForCheck(healthBaseline, "user_operation_latency")) ||
      ageMs < 0 ||
      ageMs > userOperationTelemetryRefreshMs
    ) {
      return false;
    }
    const cachedFindings = cache.check.details?.performanceFindings || [];
    const hasCachedAlarm = cachedFindings.some(
      (finding) => finding?.level === "warn" || finding?.level === "fail"
    );
    const cachedStatus =
      (cache.check.status === "warn" || cache.check.status === "fail") &&
      !hasCachedAlarm
        ? "info"
        : cache.check.status;
    addCheck(cache.check.name, cachedStatus, {
      ...cache.check.details,
      ...(cachedStatus === "info" && cache.check.status !== "info"
        ? {
            message:
              "Cached latency telemetry is visible for context but has no current performance finding requiring operator action.",
          }
        : {}),
      telemetryCache: {
        state: "fresh",
        cachedAt: cache.cachedAt,
        ageMs,
        refreshMs: userOperationTelemetryRefreshMs,
      },
    });
    return true;
  } catch {
    return false;
  }
}

async function cacheOperationCheck(check) {
  if (!check) return;
  const cachedAt = new Date().toISOString();
  const tempPath = `${userOperationTelemetryCacheFile}.${process.pid}.next`;
  try {
    await fs.mkdir(path.dirname(userOperationTelemetryCacheFile), { recursive: true });
    await fs.writeFile(
      tempPath,
      `${JSON.stringify({ version: 1, brainId, cachedAt, check }, null, 2)}\n`,
      "utf-8"
    );
    await fs.rename(tempPath, userOperationTelemetryCacheFile);
  } catch {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
  }
}

async function checkHostedHealth() {
  try {
    const response = await fetch(`${baseUrl}/health`, {
      signal: AbortSignal.timeout(10000),
    });
    const body = await response.json();
    const runtime = body.runtime || {};
    const reportedVersion = body?.mcp?.server?.version;
    const serverVersion = typeof reportedVersion === "string" &&
      /^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.+-]+)?$/.test(reportedVersion) &&
      reportedVersion.length <= 64 ? reportedVersion : null;
    const ok =
      response.ok &&
      body.ok === true &&
      runtime.revisionStore === "postgres" &&
      runtime.artifactStore === "supabase" &&
      runtime.oauthStateStore === "postgres" &&
      runtime.gitHotPath === "disabled" &&
      runtime.autoSyncEnabled === false;
    addCheck("hosted_health", ok ? "pass" : "fail", {
      baseUrl,
      httpStatus: response.status,
      transport: body.transport,
      serverVersion,
      versionObservedAt: serverVersion ? new Date().toISOString() : null,
      revisionStore: runtime.revisionStore,
      artifactStore: runtime.artifactStore,
      oauthStateStore: runtime.oauthStateStore,
      artifactByteAccess: runtime.artifactByteAccess,
      gitHotPath: runtime.gitHotPath,
      autoSyncEnabled: runtime.autoSyncEnabled,
      connectivity: "reachable",
      faultDomain: ok ? "none" : "hosted_stack",
    });
  } catch (error) {
    const details = hostedHealthFailureDetails(error, baseUrl);
    addCheck(
      "hosted_health",
      details.faultDomain === "local_connectivity" ? "warn" : "fail",
      details
    );
  }
}

async function checkPostgresSummary() {
  if (!databaseUrl) {
    addCheck("postgres_summary", "warn", {
      brainId,
      databaseUrl: "missing",
    });
    return;
  }

  const pool = doctorPool;
  const attempts = [];
  // Retry before judging. A single momentary exception used to reach the top
  // severity with no retry, no threshold and no classification, so a resolver
  // blip during a laptop darkwake was indistinguishable from a dead database.
  for (let attempt = 1; attempt <= postgresRetryAttempts; attempt += 1) {
    try {
      await runPostgresSummaryQuery(pool, attempts.length);
      return;
    } catch (error) {
      const classification = classifyPostgresError(error);
      attempts.push(classification);
      // A durable fault will not fix itself in 400ms; stop burning cycles.
      if (classification.durable) break;
      if (attempt < postgresRetryAttempts) {
        await delay(postgresRetryBackoffMs * attempt);
      }
    }
  }

  const classification = attempts.at(-1);
  const consecutiveFailures = previousConsecutiveFailures("postgres_summary") + 1;
  addCheck(
    "postgres_summary",
    postgresFailureStatus(classification, consecutiveFailures),
    {
      brainId,
      databaseUrl: "set",
      state: "query_failed",
      errorClass: classification.class,
      durable: classification.durable,
      transient: !classification.durable,
      attempts: attempts.length,
      consecutiveFailures,
      observedAt: new Date().toISOString(),
      summary: classification.summary,
      resolution: classification.resolution,
      error: classification.error,
    }
  );
}

// Spec 027: report-only view of the hosted semantic index. It is info, never an
// operator alarm: the hosted process reconciles on its own, and a stale count
// that does not shrink points to `semantic_reconcile_failed` in the Fly logs.
async function checkSemanticIndex() {
  if (!doctorPool) return;
  try {
    await readSemanticIndexStatus();
  } catch (error) {
    // Never let this report-only check take down the doctor run.
    addCheck("semantic_index", "info", { brainId, state: "unreadable", errorClass: error?.code ?? error?.name ?? "error" });
  }
}

async function readSemanticIndexStatus() {
  const installed = await doctorPool.query("select to_regclass('brain.semantic_chunks') is not null as installed");
  if (!installed.rows[0]?.installed) {
    addCheck("semantic_index", "info", { brainId, state: "not_installed" });
    return;
  }
  const [{ semanticConfig }, { PgSemanticIndex }] = await Promise.all([
    import("../dist/semantic/config.js"),
    import("../dist/semantic/store.js"),
  ]);
  const config = semanticConfig();
  const readOnlyProvider = {
    model: config.model,
    dims: config.dims,
    embed: async () => { throw new Error("the doctor never embeds"); },
  };
  const status = await new PgSemanticIndex(doctorPool, readOnlyProvider, config).status(brainId);
  addCheck("semantic_index", status.stale === 0 && status.chunks > 0 ? "pass" : "info", {
    brainId,
    model: config.model,
    // A layout change builds alongside the served index; report it as building, not stale.
    state: status.servingKey !== status.indexKey ? "building_new_layout"
      : status.chunks === 0 ? "not_built" : status.stale === 0 ? "current" : "stale_documents",
    ...status,
  });
}

function delay(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

async function runPostgresSummaryQuery(pool, retriedAfterFailures) {
  const result = await pool.query(
    `
      select
        (select count(*)::int from brain.brain_files f join brain.brain_file_revisions r on r.id = f.current_revision_id where f.brain_id = $1 and r.deleted = false) as hosted_files,
        (select count(*)::int from brain.sync_conflicts where brain_id = $1 and status = 'open') as open_conflicts,
        (select max(updated_at) from brain.brain_files where brain_id = $1) as latest_hosted_update
    `,
    [brainId]
  );
  const row = result.rows[0];
  addCheck("postgres_summary", "pass", {
    brainId,
    databaseUrl: "set",
    hostedFiles: row.hosted_files,
    openConflicts: row.open_conflicts,
    latestHostedUpdate: row.latest_hosted_update
      ? row.latest_hosted_update.toISOString()
      : null,
    observedAt: new Date().toISOString(),
    // A pass that needed retries is still a pass, but the operator should be
    // able to see that the connection was flaky rather than clean.
    ...(retriedAfterFailures > 0
      ? { recoveredAfterFailures: retriedAfterFailures }
      : {}),
  });
}

async function checkRecentActivity() {
  if (!databaseUrl) {
    addCheck("recent_activity", "info", {
      brainId,
      databaseUrl: "missing",
      state: "telemetry_unavailable",
      message: "Recent activity telemetry is unavailable because no database URL is configured.",
      events: [],
    });
    return;
  }

  const pool = doctorPool;
  try {
    const result = await pool.query(
      `
        with revision_events as (
          select
            created_at as occurred_at,
            'file_revision' as event_type,
            filename,
            origin,
            actor_name,
            actor_email,
            content_sha256,
            id::text as reference_id
          from brain.brain_file_revisions
          where brain_id = $1
        ),
        conflict_events as (
          select
            created_at as occurred_at,
            'conflict_opened' as event_type,
            filename,
            local_origin as origin,
            null::text as actor_name,
            null::text as actor_email,
            local_content_sha256 as content_sha256,
            id::text as reference_id
          from brain.sync_conflicts
          where brain_id = $1

          union all

          select
            resolved_at as occurred_at,
            'conflict_resolved' as event_type,
            filename,
            remote_origin as origin,
            null::text as actor_name,
            null::text as actor_email,
            remote_content_sha256 as content_sha256,
            id::text as reference_id
          from brain.sync_conflicts
          where brain_id = $1 and resolved_at is not null
        )
        select *
        from (
          select * from revision_events
          union all
          select * from conflict_events
        ) events
        where occurred_at is not null
        order by occurred_at desc
        limit 12
      `,
      [brainId]
    );
    addCheck("recent_activity", "pass", {
      brainId,
      events: result.rows.map((row) => ({
        occurredAt: row.occurred_at.toISOString(),
        eventType: row.event_type,
        filename: row.filename,
        origin: row.origin,
        actorName: row.actor_name,
        actorEmail: row.actor_email,
        contentSha256: row.content_sha256,
        referenceId: row.reference_id,
      })),
    });
  } catch (error) {
    addCheck("recent_activity", "info", {
      brainId,
      databaseUrl: "set",
      state: "telemetry_unavailable",
      message: "Recent activity telemetry could not be read; core health checks continue separately.",
      error: error.message,
      events: [],
    });
  }
}

async function checkLocalState() {
  try {
    const state = await readJson(stateFile);
    const stat = await fs.stat(stateFile);
    addCheck("local_sync_state", "pass", {
      brainDir,
      stateFile,
      modifiedAt: stat.mtime.toISOString(),
      clientId: state.clientId || null,
      cursor: state.cursor || null,
      trackedFiles: state.files ? Object.keys(state.files).length : 0,
    });
  } catch (error) {
    addCheck("local_sync_state", "warn", {
      brainDir,
      stateFile,
      error: error.message,
    });
  }
}

async function checkSyncLock() {
  try {
    const raw = await fs.readFile(lockFile, "utf-8");
    let payload = null;
    try {
      payload = JSON.parse(raw);
    } catch {
      addCheck("sync_lock", "warn", {
        lockFile,
        state: "malformed",
      });
      return;
    }

    const pid = Number(payload.pid);
    const alive = Number.isInteger(pid) && pid > 0 ? isProcessAlive(pid) : false;
    addCheck("sync_lock", alive ? "pass" : "warn", {
      lockFile,
      state: alive ? "active" : "stale_or_dead_owner",
      pid: Number.isInteger(pid) ? pid : null,
      startedAt: payload.startedAt || null,
    });
  } catch (error) {
    if (error?.code === "ENOENT") {
      addCheck("sync_lock", "pass", {
        lockFile,
        state: "absent",
      });
      return;
    }
    addCheck("sync_lock", "warn", {
      lockFile,
      error: error.message,
    });
  }
}

let syncHealthObservation = null;
async function checkSyncHealth() {
  try {
    const health = await readJson(healthFile);
    const evaluated = evaluateSyncHealth(health, doctorHistory.at(-1)?.syncHealth, {
      maxAgeMs: maxSyncHealthAgeMs,
    });
    syncHealthObservation = evaluated.observation;
    addCheck("sync_health", evaluated.status, {
      healthFile,
      ...evaluated.details,
      checkedAt: health.checkedAt || null,
      cycle: health.cycle ?? null,
      pushed: health.report?.pushed ?? null,
      pulled: health.report?.pulled ?? null,
      unchanged: health.report?.unchanged ?? null,
      conflicts: health.report?.conflicts ?? null,
      conflictFiles: health.report?.conflictFiles ?? [],
      guardTripped: health.report?.guardTripped ?? null,
      admissionHeld: health.report?.admissionHeld ?? [],
      totalMs: health.report?.totalMs ?? null,
      error: health.error || null,
    });
  } catch (error) {
    addCheck("sync_health", "warn", {
      healthFile,
      error: error.message,
    });
  }
}

async function checkUserOperationLatency() {
  if (await addFreshOperationCacheCheck()) return;

  let postgresFallback = null;
  if (databaseUrl) {
    try {
      const pool = doctorPool;
      const primarySourceFilter =
        "and (metadata->>'source' = 'hosted_mcp_server' or metadata->>'kind' = 'sync_wait')";
      const clientSourceFilter =
        "and metadata->>'source' in ('hosted_mcp_client_e2e', 'smoke-hosted-oauth')";
      const serverTelemetry = await readPostgresOperationTelemetry(
        pool,
        primarySourceFilter
      );
      const clientTelemetry = await readPostgresOperationTelemetry(pool, clientSourceFilter);
      const history = serverTelemetry.history;
      const clientHistory = clientTelemetry.history;
      if (history.length > 0 || clientHistory.length > 0) {
        await cacheOperationCheck(
          addUserOperationLatencyCheck({
            source: "postgres",
            telemetrySource: "hosted_mcp_server_plus_sync_wait_plus_client_e2e",
            checkedAt: latestAt([history, clientHistory]),
            history,
            clientHistory,
            operationCount: history.length,
            usageStats: serverTelemetry.usageStats,
            eventLog: mergeEventLogs(serverTelemetry.eventLog, clientTelemetry.eventLog),
          })
        );
        return;
      }

      const legacyTelemetry = await readPostgresOperationTelemetry(pool, "");
      const legacyHistory = legacyTelemetry.history;
      if (legacyHistory.length > 0) {
        await cacheOperationCheck(
          addUserOperationLatencyCheck({
            source: "postgres",
            telemetrySource: "legacy_client_or_unspecified",
            postgresState: "server_empty",
            checkedAt: legacyHistory.at(-1)?.at || null,
            history: legacyHistory,
            operationCount: legacyHistory.length,
            usageStats: legacyTelemetry.usageStats,
            eventLog: legacyTelemetry.eventLog,
          })
        );
        return;
      }

      postgresFallback = { postgresState: "empty" };
    } catch (error) {
      postgresFallback = {
        postgresState: "unreadable",
        postgresError: error.message,
      };
    }
  }

  try {
    const snapshot = await readJson(userOperationLatencyFile);
    const history = latencyHistoryFromSnapshot(snapshot);
    await cacheOperationCheck(addUserOperationLatencyCheck({
      status: postgresFallback?.postgresState === "unreadable" ? "info" : "pass",
      source: "local_json_cache",
      latencyFile: userOperationLatencyFile,
      checkedAt: snapshot.checkedAt || null,
      latestOperationAt: snapshot.latestOperationAt || null,
      latestReadLatencyMs: snapshot.latestReadLatencyMs ?? null,
      latestWriteLatencyMs: snapshot.latestWriteLatencyMs ?? null,
      latestSyncWaitLatencyMs: snapshot.latestSyncWaitLatencyMs ?? null,
      operationCount: snapshot.operationCount ?? history.length,
      history,
      usageStats: summarizeOperationUsage(history),
      eventLog: eventLogFromHistory(history, "local_json_cache"),
      ...postgresFallback,
    }));
  } catch (error) {
    if (error?.code === "ENOENT") {
      if (postgresFallback?.postgresState === "unreadable") {
        addCheck("user_operation_latency", "info", {
          source: "postgres",
          latencyFile: userOperationLatencyFile,
          state: "unreadable",
          message: "Latency telemetry is unavailable; hosted health and sync continue to determine readiness.",
          operations: [],
          ...postgresFallback,
        });
      } else {
        addCheck("user_operation_latency", "pass", {
          latencyFile: userOperationLatencyFile,
          state: "not_recorded",
          operations: [],
          ...postgresFallback,
        });
      }
      return;
    }
    addCheck("user_operation_latency", "info", {
      latencyFile: userOperationLatencyFile,
      state: "unreadable",
      message: "Latency telemetry is unavailable; hosted health and sync continue to determine readiness.",
      error: error.message,
      operations: [],
      ...postgresFallback,
    });
  }
}

async function checkSyncHeartbeat() {
  if (process.env.BRAIN_REVISION_STORE !== "postgres" || !databaseUrl) {
    addCheck("sync_heartbeat", "pass", {
      state: "not_applicable",
      revisionStore: process.env.BRAIN_REVISION_STORE || "filesystem",
    });
    return;
  }

  const pool = doctorPool;
  try {
    let result;
    let storageMode = "current_state";
    try {
      result = await pool.query(
        `
          select last_seen_at as created_at, duration_ms, metadata
          from brain.sync_heartbeats
          where brain_id = $1
        `,
        [brainId]
      );
    } catch (error) {
      if (error?.code !== "42P01") throw error;
      storageMode = "legacy_event_fallback";
      result = await pool.query(
        `
          select created_at, duration_ms, metadata
          from brain.sync_events
          where brain_id = $1 and event_type = $2
          order by created_at desc
          limit 1
        `,
        [brainId, SYNC_HEARTBEAT_EVENT_TYPE]
      );
    }
    const evaluation = evaluateSyncHeartbeatCheck(
      result.rows[0] || null,
      storageMode,
      Date.now(),
      maxSyncHeartbeatAgeMs
    );
    addCheck("sync_heartbeat", evaluation.status, evaluation);
  } catch (error) {
    addCheck("sync_heartbeat", "warn", {
      state: "unreadable",
      maxAgeMs: maxSyncHeartbeatAgeMs,
      error: String(error?.message || error).slice(0, 180),
    });
  }
}

function latencyRowsQuery(sourceFilter) {
  return `
    select event_type, filename, duration_ms, metadata, created_at
    from brain.sync_events
    where brain_id = $1
      and event_type = 'hosted_mcp_latency'
      ${sourceFilter}
    order by created_at desc
    limit $2
  `;
}

function operationUsageRowsQuery(sourceFilter) {
  return `
    select
      coalesce(nullif(metadata->>'kind', ''), 'operation') as kind,
      count(*)::int as total_count,
      count(*) filter (where metadata->>'ok' = 'false')::int as failed_total,
      count(*) filter (where created_at >= now() - interval '24 hours')::int as count_24h,
      count(*) filter (
        where created_at >= now() - interval '24 hours'
          and metadata->>'ok' = 'false'
      )::int as failed_24h,
      count(*) filter (where created_at >= now() - interval '7 days')::int as count_7d,
      count(*) filter (
        where created_at >= now() - interval '7 days'
          and metadata->>'ok' = 'false'
      )::int as failed_7d
    from brain.sync_events
    where brain_id = $1
      and event_type in ('hosted_mcp_latency', 'hosted_mcp_auth')
      ${sourceFilter}
    group by kind
    order by kind
  `;
}

function operationLogRowsQuery(sourceFilter) {
  return `
    select event_type, filename, duration_ms, metadata, created_at
    from brain.sync_events
    where brain_id = $1
      and event_type in ('hosted_mcp_latency', 'hosted_mcp_auth')
      ${sourceFilter}
      and created_at >= $2::timestamptz
    order by created_at desc
    limit $3
  `;
}

function latestAt(histories) {
  return histories
    .flat()
    .map((operation) => operation.at)
    .filter(Boolean)
    .sort()
    .at(-1) || null;
}

function mergeEventLogs(...logs) {
  return logs
    .flat()
    .filter(Boolean)
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
    .slice(0, userOperationEventLogLimit);
}

async function readPostgresOperationTelemetry(pool, sourceFilter) {
  const eventLogCutoff = new Date(
    Date.now() - userOperationEventLogWindowDays * 24 * 60 * 60 * 1000
  ).toISOString();
  const [latencyResult, usageResult, eventLogResult] = await Promise.all([
    pool.query(latencyRowsQuery(sourceFilter), [
      brainId,
      userOperationLatencyHistoryLimit,
    ]),
    pool.query(operationUsageRowsQuery(sourceFilter), [brainId]),
    pool.query(operationLogRowsQuery(sourceFilter), [
      brainId,
      eventLogCutoff,
      userOperationEventLogLimit,
    ]),
  ]);

  return {
    history: latencyHistoryFromSyncEventRows(latencyResult.rows),
    usageStats: usageStatsFromAggregateRows(usageResult.rows),
    eventLog: operationEventLogFromSyncEventRows(eventLogResult.rows),
  };
}

function usageStatsFromAggregateRows(rows) {
  const now = Date.now();
  const kindOrder = new Map([
    ["read", 0],
    ["write", 1],
    ["sync_wait", 2],
    ["operation", 3],
  ]);
  const normalizedRows = (Array.isArray(rows) ? rows : []).map((row) => ({
    kind: String(row.kind || "operation"),
    label: operationKindLabel(String(row.kind || "operation")),
    totalCount: Number(row.total_count || 0),
    failedTotal: Number(row.failed_total || 0),
    count24h: Number(row.count_24h || 0),
    failed24h: Number(row.failed_24h || 0),
    count7d: Number(row.count_7d || 0),
    failed7d: Number(row.failed_7d || 0),
  })).sort((left, right) => {
    const leftRank = kindOrder.get(left.kind) ?? Number.MAX_SAFE_INTEGER;
    const rightRank = kindOrder.get(right.kind) ?? Number.MAX_SAFE_INTEGER;
    return leftRank === rightRank ? left.kind.localeCompare(right.kind) : leftRank - rightRank;
  });

  function bucket(key, label, countKey, failedKey, durationMs) {
    const byKind = normalizedRows
      .map((row) => ({
        kind: row.kind,
        label: row.label,
        totalCount: row[countKey],
        failedCount: row[failedKey],
      }))
      .filter((row) => row.totalCount > 0 || row.failedCount > 0);
    const bucketDetails = {
      key,
      label,
      totalCount: byKind.reduce((total, row) => total + row.totalCount, 0),
      failedCount: byKind.reduce((total, row) => total + row.failedCount, 0),
      byKind,
    };
    if (durationMs) {
      bucketDetails.durationMs = durationMs;
      bucketDetails.windowStartedAt = new Date(now - durationMs).toISOString();
      bucketDetails.windowEndedAt = new Date(now).toISOString();
    }
    return bucketDetails;
  }

  return {
    allTime: bucket("all", "All Recorded", "totalCount", "failedTotal"),
    windows: [
      bucket("24h", "24H", "count24h", "failed24h", 24 * 60 * 60 * 1000),
      bucket("7d", "7D", "count7d", "failed7d", 7 * 24 * 60 * 60 * 1000),
    ],
  };
}

function eventLogFromHistory(history, source) {
  return [...history]
    .slice(-userOperationEventLogLimit)
    .reverse()
    .map((operation) => ({
      eventType: HOSTED_MCP_LATENCY_EVENT_TYPE,
      filename: operation.target?.endsWith(".md") ? operation.target : null,
      ...operation,
      source: operation.source || source,
    }));
}

function addUserOperationLatencyCheck({
  status = "pass",
  source,
  telemetrySource,
  latencyFile,
  checkedAt,
  latestOperationAt,
  latestReadLatencyMs,
  latestWriteLatencyMs,
  latestSyncWaitLatencyMs,
  operationCount,
  history,
  clientHistory = [],
  usageStats,
  eventLog,
  postgresState,
  postgresError,
}) {
  const operationSummaries = summarizeLatencyHistory(history);
  const clientOperationSummaries = summarizeLatencyHistory(clientHistory);
  const timingLayerSummaries = summarizeLatencyHistoryByTimingLayer([
    ...history,
    ...clientHistory,
  ]);
  const toolSummaries = summarizeLatencyHistoryByTool([...history, ...clientHistory]);
  const slowestOperations = slowestLatencyOperations([...history, ...clientHistory]);
  const operations = history.slice(-12).reverse();
  const clientOperations = clientHistory.slice(-12).reverse();
  const baseline = baselineForCheck(healthBaseline, "user_operation_latency");
  const currentHistory = currentHealthRows(history, baseline);
  const currentClientHistory = currentHealthRows(clientHistory, baseline);
  const performance = diagnoseLatencyPerformance({
    history: currentHistory,
    clientHistory: currentClientHistory,
    thresholds: latencySloThresholds,
  });

  return addCheck("user_operation_latency", combineCheckStatuses(status, performance.status), {
    source,
    telemetrySource,
    latencyFile,
    state: "recorded",
    postgresState,
    postgresError,
    checkedAt,
    latestOperationAt: latestOperationAt || latestAt([history, clientHistory]),
    latestReadLatencyMs: latestReadLatencyMs ?? latestSuccessfulLatency(history, "read"),
    latestWriteLatencyMs: latestWriteLatencyMs ?? latestSuccessfulLatency(history, "write"),
    latestSyncWaitLatencyMs:
      latestSyncWaitLatencyMs ?? latestSuccessfulLatency(history, "sync_wait"),
    operationCount: operationCount ?? operations.length,
    historyCount: history.length,
    clientHistoryCount: clientHistory.length,
    usageStats: usageStats || summarizeOperationUsage(history),
    eventLogWindowDays: userOperationEventLogWindowDays,
    eventLogLimit: userOperationEventLogLimit,
    eventLog: eventLog || eventLogFromHistory(history, source),
    operationSummaries,
    clientOperationSummaries,
    timingLayerSummaries,
    toolSummaries,
    slowestOperations,
    performanceStatus: performance.status,
    healthBaseline: baseline,
    currentHealthSampleCount: currentHistory.length + currentClientHistory.length,
    slo: performance.slo,
    performanceFindings: performance.findings,
    dbSpanTargets: performance.dbSpanTargets,
    operations,
    clientOperations,
  });
}

async function checkLintNudge() {
  const cachedReport = await readMaintenanceLintReport();
  const observed = cachedReport?.observation || { state: "failed", reason: maintenanceLintReportError };
  const assessed = validLintAssessment(cachedReport, brainId);
  const ageDays = assessed ? Math.floor((Date.now() - Date.parse(cachedReport.checkedAt)) / 86400000) : null;
  const fresh = assessed && observed.state === "fresh" && ageDays >= 0 && ageDays <= lintNudgeDays;
  addCheck("lint_nudge", fresh ? "pass" : "warn", {
    lintReportFile, source: cachedReport?.source || "unobserved",
    state: fresh ? "fresh" : observed.state === "fresh" ? "stale" : observed.state,
    lastLintAt: assessed ? cachedReport.checkedAt : null,
    ageDays, maxAgeDays: lintNudgeDays, observation: observed,
    assessmentScope: cachedReport?.assessmentScope || null,
    note: "Structured assessment of current hosted Markdown; LOG receipts alone do not prove lint findings.",
  });
}

async function checkLintFindings() {
  const cachedReport = await readMaintenanceLintReport();
  if (!validLintAssessment(cachedReport, brainId)) {
    addCheck("lint_findings", "info", {
      lintReportFile,
      state: cachedReport?.observation?.state || "failed",
      observation: cachedReport?.observation || null,
      issueCount: null,
      note: "Run lint in Cockpit Maintenance to create a current structured report.",
      ...(maintenanceLintReportError
        ? { message: "The structured lint cache is unreadable; the separate lint freshness check provides the operator action." }
        : {}),
      ...(maintenanceLintReportError ? { error: maintenanceLintReportError } : {}),
    });
    return;
  }

  const issueCount = Number(cachedReport.issueCount || 0);
  const diagnosticCount = Number(
    cachedReport.diagnosticCount ??
      cachedReport.report?.graphReachability?.diagnostics?.length ??
      0
  );
  const primaryIssueCount = Number(
    cachedReport.primaryIssueCount ?? issueCount
  );
  const automaticFixCount = Number(cachedReport.automaticFixCount || 0);
  const operatorDecisionCount = Number(cachedReport.operatorDecisionCount || 0);
  const maintainerFindingCount = Number(
    cachedReport.maintainerFindingCount ?? Math.max(0, issueCount - operatorDecisionCount)
  );
  const externalReferenceCount = Number(cachedReport.externalReferenceCount || 0);
  const classification = classifyLintFindings({
    issueCount,
    automaticFixCount,
    operatorDecisionCount,
    diagnosticCount,
  });
  const current = cachedReport.observation?.state === "fresh";
  addCheck("lint_findings", current ? classification.status : "info", {
    lintReportFile,
    state: current ? classification.state : "historical",
    freshness: cachedReport.observation?.state || "unobserved",
    observation: cachedReport.observation,
    source: cachedReport.source || "maintenance_cache",
    checkedAt: cachedReport.checkedAt,
    issueCount,
    primaryIssueCount,
    diagnosticCount,
    externalReferenceCount,
    automaticFixCount,
    operatorDecisionCount,
    maintainerFindingCount,
    reviewFindings: (cachedReport.reviewFindings || []).slice(0, 20),
    technicalDiagnostics: (cachedReport.technicalDiagnostics || []).slice(0, 20),
    sourceLinkAudit: cachedReport.sourceLinkAudit || null,
    warnings: (cachedReport.warnings || []).slice(0, 20),
  });
}

async function checkInbox() {
  try {
    const entries = await fs.readdir(inboxDir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      if (entry.isDirectory()) continue;
      if (isIgnoredInboxEntry(entry.name)) continue;
      const stat = await fs.stat(path.join(inboxDir, entry.name));
      files.push({
        name: entry.name,
        size: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      });
    }
    files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    addCheck("inbox", files.length > 0 ? "warn" : "pass", {
      inboxDir,
      pendingFiles: files.length,
      files: files.slice(0, 8),
    });
  } catch (error) {
    if (error?.code === "ENOENT") {
      addCheck("inbox", "pass", {
        inboxDir,
        pendingFiles: 0,
        state: "missing_empty",
      });
      return;
    }
    addCheck("inbox", "warn", {
      inboxDir,
      state: "unreadable",
      error: error.message,
    });
  }
}

function parseLaunchdOutput(stdout) {
  const state = stdout.match(/state = ([^\n]+)/)?.[1]?.trim() || null;
  const activeCount = stdout.match(/active count = ([^\n]+)/)?.[1]?.trim() || null;
  const lastExitCode = stdout.match(/last exit code = ([^\n]+)/)?.[1]?.trim() || null;
  return { state, activeCount, lastExitCode };
}

async function checkMenuBarSupervisor() {
  try {
    const stack = await readJson(monitorStackFile);
    const sync = stack.sync || {};
    const cockpit = stack.cockpit || {};
    const syncPid = Number(sync.pid);
    const cockpitPid = Number(cockpit.pid);
    const syncPidAlive =
      Number.isInteger(syncPid) && syncPid > 0 ? isProcessAlive(syncPid) : false;
    const cockpitPidAlive =
      Number.isInteger(cockpitPid) && cockpitPid > 0
        ? isProcessAlive(cockpitPid)
        : false;
    const checkedAt = stack.checkedAt || null;
    const parsedCheckedAt = checkedAt ? Date.parse(checkedAt) : NaN;
    const ageMs = Number.isNaN(parsedCheckedAt) ? null : Date.now() - parsedCheckedAt;
    const stale = ageMs === null || ageMs > monitorStackMaxAgeMs;
    const stackBrainId = stack.brainId || null;
    const brainIdMatches = !stackBrainId || stackBrainId === brainId;
    let recoveryReport = null;
    try { recoveryReport = await readJson(`${healthFile}.supervision.json`); } catch {}
    const recovery = evaluateSupervision(recoveryReport, { brainId, supervisorPid: syncPid, expected: sync.supervisionExpected });
    const ok =
      ["pass", "info"].includes(recovery.status) &&
      stack.supervisor === "menubar" &&
      brainIdMatches &&
      !stale &&
      sync.state === "running" &&
      syncPidAlive &&
      cockpit.state === "running" &&
      cockpitPidAlive;

    addCheck("launchd", recovery.status === "fail" ? "fail" : ok ? "pass" : "warn", {
      supervisor: "menubar",
      recovery,
      brainId,
      profileName,
      stackBrainId,
      brainIdMatches,
      stackStatusFile: monitorStackFile,
      cockpitUrl,
      checkedAt,
      ageMs,
      maxAgeMs: monitorStackMaxAgeMs,
      state: stale ? "stale" : ok ? "running" : "incomplete",
      syncState: sync.state || null,
      syncPid: Number.isInteger(syncPid) ? syncPid : null,
      syncPidAlive,
      cockpitState: cockpit.state || null,
      cockpitPid: Number.isInteger(cockpitPid) ? cockpitPid : null,
      cockpitPidAlive,
    });
  } catch (error) {
    addCheck("launchd", "warn", {
      supervisor: "menubar",
      stackStatusFile: monitorStackFile,
      error: error.message,
    });
  }
}

async function checkLaunchd() {
  if (supervisor === "menubar") {
    await checkMenuBarSupervisor();
    return;
  }

  if (process.platform !== "darwin") {
    addCheck("launchd", "warn", {
      label: launchdLabel,
      state: "unsupported_platform",
      platform: process.platform,
    });
    return;
  }

  try {
    const uid = String(process.getuid?.() || "");
    const { stdout } = await exec("launchctl", [
      "print",
      `gui/${uid}/${launchdLabel}`,
    ], {
      timeout: 10000,
      maxBuffer: 1024 * 1024,
    });
    const parsed = parseLaunchdOutput(stdout);
    const ok =
      parsed.state === "running" ||
      parsed.state === "spawn scheduled" ||
      parsed.activeCount === "1";
    addCheck("launchd", ok ? "pass" : "warn", {
      label: launchdLabel,
      ...parsed,
    });
  } catch (error) {
    addCheck("launchd", "warn", {
      label: launchdLabel,
      error: error.stderr?.trim() || error.message,
    });
  }
}

async function checkFlyStatus() {
  if (!flyApp) {
    addCheck("fly_status", "info", {
      state: "not_configured",
      optional: true,
      message:
        "Optional Fly control-plane check skipped because BRAIN_FLY_APP is not configured. Hosted health and sync are checked separately.",
      resolution:
        "Optional: configure BRAIN_FLY_APP for this profile and reload Brain Monitor to enable Machine and release diagnostics.",
    });
    return;
  }
  let managed = false;
  try {
    const registry = await readRegistry();
    const {profile} = selectCredential(registry, {app:flyApp, brainId, purpose:"monitor"});
    const credential = credentialStatus(profile);
    addCheck("fly_credentials", credential.status, credential);
    const env = await managedFlyEnv({app:flyApp, brainId, purpose:"monitor"});
    managed = true;
    const { stdout } = await exec("flyctl", ["status", "--app", flyApp], {
      env,
      timeout: 20000,
      maxBuffer: 1024 * 1024,
    });
    const result = classifyFlyStatusOutput(stdout, flyApp);
    addCheck("fly_status", result.status, result.details);
  } catch (error) {
    if (!managed) {
      if (!checks.some(c => c.name === "fly_credentials")) addCheck("fly_credentials", "warn", {state:"unavailable", message:"Managed Fly credential missing, mismatched or Keychain unavailable."});
      addCheck("fly_status", "warn", {app:flyApp, state:"credential_unavailable", resolution:"Restore the managed Fly credential for this profile; hosted service and sync are checked separately."});
      return;
    }
    // Do not retain subprocess stdout/stderr from an authenticated command.
    const result = classifyFlyStatusError({message:"Managed Fly status request failed"}, flyApp);
    addCheck("fly_status", result.status, result.details);
  }
}

function checkByName(name) {
  return checks.find((check) => check.name === name);
}

async function checkAuthFailures() {
  const { windowMinutes, warnThreshold, failThreshold } = readAuthAlertThresholds(
    process.env
  );
  if (!databaseUrl) {
    addCheck("hosted_mcp_auth_failures", "warn", {
      databaseUrl: "missing",
      windowMinutes,
      warnThreshold,
      failThreshold,
    });
    return;
  }

  const pool = doctorPool;
  try {
    const result = await pool.query(
      `
        select event_type, filename, duration_ms, metadata, created_at
        from brain.sync_events
        where brain_id = $1
          and event_type = 'hosted_mcp_auth'
          and created_at >= now() - make_interval(mins => ($2::int * 2))
        order by created_at desc
        limit $3
      `,
      [brainId, windowMinutes, authFailureEventLimit]
    );
    // Registered client ids let the summary tell a benign stale-connector loop
    // (an unrecognized client id retrying refresh) apart from a real incident.
    // Best-effort: if this read fails, the summary keeps full severity.
    let registeredClientIds;
    try {
      const clientRows = await pool.query(
        `select state_key from brain.oauth_state where store = 'clients'`
      );
      registeredClientIds = clientRows.rows.map((row) => row.state_key);
    } catch {
      registeredClientIds = undefined;
    }
    const baseline = baselineForCheck(healthBaseline, "hosted_mcp_auth_failures");
    const options = {
      windowMinutes,
      warnThreshold,
      failThreshold,
      bucketCount: authFailureBucketCount,
      recentLimit: authFailureRecentLimit,
      staleGraceMinutes: authStaleGraceMinutes,
      registeredClientIds,
    };
    const historical = authFailureSummaryFromSyncEventRows(result.rows, options);
    const summary = baseline ? authFailureSummaryFromSyncEventRows(currentHealthRows(result.rows, baseline), options) : historical;
    // effectiveStatus encodes the stale-connector downgrade so the doctor verdict
    // and the Slack alerter agree for the same evidence. An explicit local
    // repair baseline scopes only Monitor's current assessment, not Slack history.
    const status = summary.effectiveStatus || "pass";
    addCheck("hosted_mcp_auth_failures", status, {
      ...summary,
      healthBaseline: baseline,
      ...(baseline ? { historicalAssessment: historical } : {}),
      eventLimit: authFailureEventLimit,
      eventLimitReached: result.rows.length >= authFailureEventLimit,
    });
  } catch (error) {
    addCheck("hosted_mcp_auth_failures", "warn", {
      error: String(error?.message || error).slice(0, 180),
      windowMinutes,
    });
  }
}

function buildOperatorActions(status) {
  const actions = [];
  const postgres = checkByName("postgres_summary");
  const sync = checkByName("sync_health");
  const launchd = checkByName("launchd");
  const lint = checkByName("lint_nudge");
  const lintFindings = checkByName("lint_findings");
  const inbox = checkByName("inbox");
  const latency = checkByName("user_operation_latency");
  const heartbeat = checkByName("sync_heartbeat");
  const localState = checkByName("local_sync_state");
  const syncLock = checkByName("sync_lock");
  const fly = checkByName("fly_status");
  const pooler = checkByName("pooler_config");
  const credential = checkByName("fly_credentials");
  if (credential?.status === "warn") actions.push({level:"warn", reason:"fly_credential_maintenance", title:"Renew or restore Fly automation access.", detail:credential.details?.message || "Check the app credential in Keychain. Running Brain services and sync are checked separately."});

  const openConflicts = postgres?.details?.openConflicts || 0;
  if (openConflicts > 0) {
    actions.push({
      level: "fail",
      reason: "open_conflicts",
      title: "Resolve open sync conflicts before hosted writes.",
      detail: "Follow docs/conflict-resolution.md and resolve with reviewed Markdown content.",
    });
  }

  // Three distinct conditions share this check. A missing URL is a setup gap; a
  // transient class is a degraded observation that usually self-heals; a
  // durable class is a fault to act on now. Rendering them identically is what
  // trained the operator to dismiss the check.
  if (postgres?.status === "warn" && postgres.details?.databaseUrl === "missing") {
    actions.push({
      level: "warn",
      reason: "postgres_diagnostics_unconfigured",
      title: "Configure database diagnostics for this Brain profile.",
      detail:
        "Set BRAIN_REVISION_DATABASE_URL for the profile, restart its local stack, then reload Brain Monitor.",
    });
  } else if (postgres?.status === "warn") {
    actions.push({
      level: "warn",
      reason: "postgres_diagnostics_degraded",
      title: "Watch Brain database connectivity.",
      detail: postgresFailureDetail(postgres.details),
    });
  } else if (postgres?.status === "fail") {
    actions.push({
      level: "fail",
      reason: "postgres_diagnostics_failed",
      title: "Restore Brain database diagnostic access.",
      detail: postgresFailureDetail(postgres.details),
    });
  }

  if (localState?.status === "warn") {
    actions.push({
      level: "warn",
      reason: "local_sync_state_unreadable",
      title: "Restore the local sync state file.",
      detail:
        "Restart this Brain's local stack from Brain Monitor. If the warning remains, inspect the profile sync log and state-file path shown in Checks.",
    });
  }

  if (syncLock?.status === "warn") {
    actions.push({
      level: "warn",
      reason: "sync_lock_invalid",
      title: "Clear the stale or unreadable sync lock by restarting the local stack.",
      detail:
        "Use Brain Monitor to restart this Brain's local stack, then reload the Cockpit and confirm sync_lock passes.",
    });
  }

  const syncAction = syncHealthAction(sync);
  if (syncAction) actions.push(syncAction);

  if (launchd?.status === "fail" && launchd.details?.recovery?.state === "needs_attention") {
    actions.push({ level: "fail", reason: "sync_recovery_exhausted",
      title: "Sync needs intervention: automatic recovery has stopped.",
      detail: "Inspect the recovery history and current sync error, correct the cause, then choose Retry Sync Recovery in Brain Monitor. Local edits, conflicts and recovery copies are retained." });
  }
  const oneDriveBackoff = syncAction?.reason === "sync_onedrive_timeout" &&
    launchd?.details?.recovery?.state === "backoff" &&
    launchd.details.recovery.reason === "onedrive_unavailable" &&
    launchd.details.brainIdMatches && launchd.details.syncPidAlive && launchd.details.cockpitPidAlive;
  if (launchd?.status === "warn" && !oneDriveBackoff) {
    const supervisorKind = launchd.details?.supervisor || supervisor;
    actions.push({
      level: "warn",
      reason: supervisorKind === "menubar" ? "monitor_supervisor" : "sync_launchagent",
      title:
        supervisorKind === "menubar"
          ? "Confirm Brain Monitor is supervising this Brain."
          : "Confirm the local sync LaunchAgent is running.",
      detail:
        supervisorKind === "menubar"
          ? "Open Brain Monitor, restart this Brain's local stack, then rerun hosted:doctor."
          : "Restart the local sync agent if the state is stale, missing, or not confidently active.",
    });
  }

  if (heartbeat?.status === "warn") {
    if (heartbeat.details?.storageMode === "legacy_event_fallback") {
      actions.push({
        level: "warn",
        reason: "sync_heartbeat_legacy_fallback",
        title: "Apply the bounded sync-observability migration to this Brain database.",
        detail:
          "Sync liveness is working through the temporary append-only fallback. Apply db/migrations/2026-08-19_001_bounded_sync_observability.sql to this profile's database, rerun the Supabase security gate, then refresh Brain Monitor.",
      });
    } else if (!oneDriveBackoff || heartbeat.details?.state !== "stale") {
      actions.push({
        level: "warn",
        reason: "sync_heartbeat_stale",
        title: "Hosted sync heartbeat is missing or stale.",
        detail:
          "Confirm the profile's local sync watcher is running with the correct database target; a sleeping or offline sync host will stop emitting heartbeats.",
      });
    }
  }

  if (lint?.status === "warn") {
    actions.push({
      level: "warn",
      reason: "stale_lint",
      title: "Run lint from Cockpit Maintenance before accuracy-sensitive Brain work.",
      detail: "The current hosted lint assessment is stale, failed, or unobserved. Check hosted connectivity, then refresh Maintenance; historical findings retain their original timestamp.",
    });
  }

  if (lintFindings?.status === "warn") {
    const automaticFixCount = Number(lintFindings.details?.automaticFixCount || 0);
    const operatorDecisionCount = Number(lintFindings.details?.operatorDecisionCount || 0);
    const title =
      automaticFixCount > 0 && operatorDecisionCount > 0
        ? `Review ${automaticFixCount} mechanical lint fix(es) and ${operatorDecisionCount} bounded content-triage decision(s) in Cockpit Maintenance.`
        : automaticFixCount > 0
          ? `Review and apply ${automaticFixCount} safe mechanical lint fix(es) in Cockpit Maintenance.`
          : `Review ${operatorDecisionCount} bounded Brain content-triage decision(s) in Cockpit Maintenance.`;
    actions.push({
      level: "warn",
      reason: "lint_findings",
      title,
      detail:
        "Approve mechanical fixes selectively and triage only the explicitly labelled user decision. Technical graph and source-link diagnostics are maintainer-only and never require item-by-item operator review.",
    });
  }

  if (inbox?.status === "warn" && inbox.details?.state === "unreadable") {
    actions.push({
      level: "warn",
      reason: "inbox_unreadable",
      title: "Restore access to the Brain inbox.",
      detail:
        "Check the inbox path and local filesystem or OneDrive availability shown in Checks, then use Maintenance > Refresh inbox scan to verify access.",
    });
  } else if ((inbox?.details?.pendingFiles || 0) > 0) {
    const pendingFiles = Number(inbox.details.pendingFiles || 0);
    actions.push({
      level: "warn",
      reason: "pending_inbox",
      title: `Process ${pendingFiles} pending Brain inbox file(s) in an interactive Claude session.`,
      detail:
        "Open Cockpit Maintenance > Inbox and copy the prepared Claude ingestion handoff. The item clears only after reviewed ingestion removes it from inbox; refreshing the scan is detection-only.",
    });
  }

  const hostedHealth = checkByName("hosted_health");
  if (hostedHealth?.details?.faultDomain === "local_connectivity") {
    actions.push({
      level: hostedHealth.status,
      reason: "local_connectivity",
      title: "Local device cannot reach hosted Brain.",
      detail:
        "Check Wi-Fi, VPN, DNS, or local network access. Brain Monitor will auto-refresh doctor output when connectivity returns.",
    });
  } else if (hostedHealth?.status === "fail") {
    actions.push({
      level: "fail",
      reason: "hosted_health_failed",
      title: "Restore hosted Brain health before relying on remote clients.",
      detail:
        `The hosted health endpoint failed its runtime contract${hostedHealth.details?.httpStatus ? ` (HTTP ${hostedHealth.details.httpStatus})` : ""}. Inspect the Fly app logs and most recent release, restore a healthy runtime, then reload Brain Monitor.`,
    });
  }

  if (fly?.status === "warn") {
    actions.push({
      level: "warn",
      reason: "fly_control_plane",
      title:
        fly.details?.state === "no_passing_machines"
          ? `Fly reports no passing Machine for ${fly.details?.app || "the hosted Brain app"}.`
          : `Fly control-plane status could not be verified for ${fly.details?.app || "the hosted Brain app"}.`,
      detail:
        fly.details?.resolution ||
        "Run flyctl status for the configured app, resolve the reported problem, then reload Brain Monitor.",
    });
  }

  if (pooler?.status === "warn") {
    actions.push({
      level: "warn",
      reason: "session_pooler",
      title: "Move the Brain database connection to the transaction pooler.",
      detail:
        "Update the profile database URL to the Supabase transaction-pooler endpoint on port 6543, restart the local stack, then rerun the Supabase security gate and reload Brain Monitor.",
    });
  }

  const authFailures = checkByName("hosted_mcp_auth_failures");
  if (authFailures?.status === "warn" || authFailures?.status === "fail") {
    const count = authFailures.details?.failureCount || 0;
    const windowMinutes = authFailures.details?.windowMinutes || 60;
    const delta = Number(authFailures.details?.failureDelta || 0);
    const trend =
      delta === 0
        ? "flat versus the previous window"
        : `${delta > 0 ? "+" : ""}${delta} versus the previous window`;
    const activityState = authFailures.details?.activityState || "active";
    const lastFailure = authFailures.details?.minutesSinceLastFailure;
    const lastFailureLabel =
      lastFailure === null || lastFailure === undefined
        ? "no last-failure age available"
        : `last failure ${lastFailure}m ago`;
    if (authFailures.details?.databaseUrl === "missing" || authFailures.details?.error) {
      actions.push({
        level: authFailures.status,
        reason: "auth_telemetry_unavailable",
        title: "Restore hosted authentication telemetry access.",
        detail:
          authFailures.details?.databaseUrl === "missing"
            ? "Set BRAIN_REVISION_DATABASE_URL for this profile, restart its local stack, then reload Brain Monitor."
            : `The auth telemetry query failed: ${String(authFailures.details.error).slice(0, 160)}. Verify database reachability and permissions, then reload Brain Monitor.`,
      });
    } else if (authFailures.details?.anonymousStatus === "warn" && !["warn", "fail"].includes(authFailures.details?.credentialStatus)) {
      actions.push({ level: "warn", reason: "anonymous_activity",
        title: `Review ${authFailures.details.anonymousCount} anonymous requests rejected in the last ${windowMinutes}m.`,
        detail: "Authentication was enforced. Caller origin is unknown; inspect unusual anonymous activity in the Auth panel. This count does not show rejected credentials or prove the Brain is unusable. Reconnect only if authenticated calls also fail." });
    } else if (authFailures.details?.connectorState === "stale_connector") {
      const staleClientId = authFailures.details?.staleClientId;
      actions.push({
        level: authFailures.status,
        reason: "stale_connector",
        title: `Stale connector looping: ${count} unknown_client_id auth failures in the last ${windowMinutes}m (${trend}).`,
        detail:
          `A single unregistered client${staleClientId ? ` (${staleClientId})` : ""} is retrying a refresh-token grant the server purged. This is expected post-migration noise, not an incident, and is downgraded to warn. Fix it at the client: fully REMOVE the connector (a re-auth reuses the dead client id) — likely a frozen/half-deleted connector on the provider side. It stops on its own when the provider tears down the connector or its cached refresh token expires.`,
      });
    } else {
      const guidance = hostedAuthFailureGuidance(authFailures.details);
      actions.push({
        level: authFailures.status,
        reason: "hosted_auth_failures",
        title: `Review ${count} ${guidance.label} in the last ${windowMinutes}m (${trend}).`,
        detail:
          `${activityState === "active" ? "Rejections are still recent" : "Rejections appear stale"} (${lastFailureLabel}). ${guidance.detail}`,
      });
    }
  }

  const latencyFinding = (latency?.details?.performanceFindings || [])
    .find((finding) => finding.level === "fail") ||
    (latency?.details?.performanceFindings || [])
      .find((finding) => finding.level === "warn");
  if (latencyFinding) {
    actions.push({
      level: latencyFinding.level,
      reason: "latency_slo",
      title: "Investigate hosted Brain latency.",
      detail: `${latencyFinding.title}. ${latencyFinding.detail}`,
    });
  }

  if (actions.length === 0 && status === "pass") {
    actions.push({
      level: "pass",
      reason: "none",
      title: "No operator action required.",
      detail:
        "Core hosted health, local sync, conflicts, lint freshness, inbox, and daemon checks are acceptable. Optional diagnostics may appear as informational checks.",
    });
  }

  return actions.map(operatorAction);
}

function operatorAction(action) {
  const actionStatus = action.status || action.level || "warn";
  const nextAction = action.next_action || action.nextAction || action.detail || action.title;
  return {
    level: actionStatus,
    status: actionStatus,
    brain_id: action.brain_id || brainId,
    reason: action.reason || "check_review",
    title: action.title,
    detail: action.detail || nextAction,
    next_action: nextAction,
    urgency: action.urgency || urgencyForActionStatus(actionStatus),
  };
}

function urgencyForActionStatus(actionStatus) {
  if (actionStatus === "fail") return "now";
  if (actionStatus === "warn") return "soon";
  return "none";
}

async function checkPoolerConfig() {
  const poolMax = Number(process.env.BRAIN_PG_POOL_MAX) || 4;
  const classification = classifyPoolerUrl(databaseUrl);

  if (process.env.BRAIN_REVISION_STORE !== "postgres" || !databaseUrl) {
    addCheck("pooler_config", "pass", {
      revisionStore: process.env.BRAIN_REVISION_STORE || "filesystem",
      mode: classification.mode,
      note: "postgres revision store not active; pooler config not applicable",
    });
    return;
  }

  // Live headroom: how many backend connections the runtime role currently
  // holds across all clients. max:1 so this probe adds at most one connection.
  let activeConnections = null;
  let connectionError = null;
  const pool = doctorPool;
  try {
    const result = await pool.query(
      "select count(*)::int as n from pg_stat_activity where usename = current_user"
    );
    activeConnections = result.rows[0]?.n ?? null;
  } catch (error) {
    connectionError = error.message;
  }

  // Warn only on the deterministic session-mode config. activeConnections is
  // reported for visibility but not auto-warned: the meaningful ceiling differs
  // by pooler mode, and the count is partly confounded by this doctor run's own
  // pools. The hard, known failure mode is session mode (~15-client cap).
  const sessionRisk = classification.mode === "session";

  addCheck("pooler_config", sessionRisk ? "warn" : "pass", {
    mode: classification.mode,
    pooler: classification.label,
    host: classification.host,
    port: classification.port,
    poolMaxPerPool: poolMax,
    activeConnections,
    ...(connectionError ? { connectionError } : {}),
    ...(sessionRisk
      ? {
          warning:
            "session-mode pooler in use: hard per-project client cap (~15) is shared across the hosted runtime pool + telemetry pool + local sync daemon + operator scripts and risks EMAXCONNSESSION under concurrent load. Use the transaction pooler (:6543). See docs/deploy-fly.md.",
        }
      : {}),
  });
}

const doctorStartedAt = Date.now();

// Loaded before any check runs: the Postgres check consults the prior streak
// to decide whether a transient class has stopped being plausibly momentary.
await loadDoctorHistory();

try {
  await Promise.all([
    timedCheck("hosted_health", checkHostedHealth),
    timedCheck("postgres_summary", checkPostgresSummary),
    timedCheck("recent_activity", checkRecentActivity),
    timedCheck("local_sync_state", checkLocalState),
    timedCheck("sync_lock", checkSyncLock),
    timedCheck("sync_health", checkSyncHealth),
    timedCheck("sync_heartbeat", checkSyncHeartbeat),
    timedCheck("user_operation_latency", checkUserOperationLatency),
    timedCheck("hosted_mcp_auth_failures", checkAuthFailures),
    timedCheck("lint_nudge", checkLintNudge),
    timedCheck("lint_findings", checkLintFindings),
    timedCheck("inbox", checkInbox),
    timedCheck("launchd", checkLaunchd),
    timedCheck("fly_status", checkFlyStatus),
    timedCheck("pooler_config", checkPoolerConfig),
    timedCheck("semantic_index", checkSemanticIndex),
  ]);
  // Only automatic menu-bar runs can produce an opted-in local observation.
  // No new listener, transfer client, or database writes.
  if (process.env.BRAIN_SYNC_SUPERVISOR === "menubar" &&
      process.env.BRAIN_DOCTOR_FORCE_DEEP === "0" && doctorPool) {
    try {
      const { observe } = await import("./lib/maintenance-observation.mjs");
      await observe({
        brainId, brainDir, inboxDir, stateFile, pool: doctorPool, checks,
        doctorStartedAt: new Date(doctorStartedAt).toISOString(),
      });
    } catch {
      console.error("[hosted-doctor] Local maintenance observation unavailable");
    }
  }
} finally {
  await doctorPool?.end().catch(() => undefined);
}

enforceOperatorAlarmContract(checks);

const failed = checks.filter((check) => check.status === "fail");
const warnings = checks.filter((check) => check.status === "warn");
const status = failed.length ? "fail" : warnings.length ? "warn" : "pass";
const summary = {
  ok: failed.length === 0,
  status,
  checkedAt: new Date().toISOString(),
  latencyMs: Date.now() - doctorStartedAt,
  profile: buildProfileSummary(),
  checks,
  actions: buildOperatorActions(status),
};

await appendDoctorHistory({
  brainId,
  checkedAt: summary.checkedAt,
  status,
  checks: Object.fromEntries(checks.map((check) => [check.name, check.status])),
  syncHealth: syncHealthObservation,
});

console.log(JSON.stringify(summary, null, 2));
if (failed.length > 0) process.exitCode = 1;
