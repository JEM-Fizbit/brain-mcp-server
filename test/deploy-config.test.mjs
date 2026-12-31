import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  assertUniversalLintProfile,
  isStableOwnerPrincipal,
} from "./lib/deploy-profile-contract.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const expectations = JSON.parse(
  await fs.readFile(path.join(__dirname, "deploy-expectations.json"), "utf-8")
);

function flyEnvValue(flyConfig, name) {
  const match = flyConfig.match(new RegExp(`^\\s*${name}\\s*=\\s*"([^"]+)"`, "m"));
  return match?.[1];
}

function imagePathToRepoPath(imagePath) {
  assert.match(imagePath, /^\/app\//, "deployment registry must be image-baked under /app");
  return path.join(repoRoot, imagePath.slice("/app/".length));
}

test("Fly config keeps universal hosted deployment invariants", async () => {
  const flyConfig = await fs.readFile(path.join(repoRoot, "fly.toml"), "utf-8");

  assert.equal(flyEnvValue(flyConfig, "TRANSPORT"), "http");
  assert.ok(flyEnvValue(flyConfig, "BRAIN_ID"));
  assert.ok(flyEnvValue(flyConfig, "BRAIN_PLATFORM_CONFIG"));
  assert.ok(flyEnvValue(flyConfig, "MCP_OAUTH_DOCUMENTATION_URL"));
  assert.match(flyConfig, /BRAIN_REVISION_STORE = "postgres"/);
  assert.match(flyConfig, /BRAIN_OAUTH_STATE_STORE = "postgres"/);
  assert.match(flyConfig, /MCP_OAUTH_REFRESH_REUSE_GRACE_SEC = "15"/);
  assert.match(flyConfig, /BRAIN_ARTIFACT_STORE = "supabase"/);
  assert.match(flyConfig, /BRAIN_ARTIFACT_BYTE_ACCESS = "metadata_only"/);
  assert.match(flyConfig, /BRAIN_SUPABASE_STORAGE_BUCKET = "brain-artifacts"/);
  assert.doesNotMatch(flyConfig, /BRAIN_AUTO_SYNC/);
  assert.doesNotMatch(flyConfig, /BRAIN_AUTO_PUSH/);
  assert.doesNotMatch(flyConfig, /BRAIN_GITHUB_REPO/);
  assert.doesNotMatch(flyConfig, /BRAIN_DEPLOY_KEY/);
  assert.doesNotMatch(flyConfig, /brain_deploy_key/);
  assert.doesNotMatch(flyConfig, /BRAIN_SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(flyConfig, /GITHUB_ALLOWED_(?:LOGINS|EMAILS)/);
});

test("Fly image does not install or configure deploy-key SSH access", async () => {
  const dockerfile = await fs.readFile(path.join(repoRoot, "Dockerfile"), "utf-8");
  const entrypoint = await fs.readFile(
    path.join(repoRoot, "scripts", "fly-entrypoint.sh"),
    "utf-8"
  );

  assert.doesNotMatch(dockerfile, /openssh-client/);
  assert.doesNotMatch(dockerfile, /\bgit\b/);
  assert.doesNotMatch(entrypoint, /ssh-keyscan/);
  assert.doesNotMatch(entrypoint, /brain_deploy_key/);
  assert.match(entrypoint, /exec "\$@"/);
});

test("Fly image carries the public Supabase root required by verify-full URLs", async () => {
  const certificatePath = path.join(repoRoot, "config", "prod-ca-2021.crt");
  const pem = await fs.readFile(certificatePath, "utf-8");
  const certificate = new X509Certificate(pem);

  assert.match(certificate.subject, /CN=Supabase Root 2021 CA/);
  assert.equal(certificate.ca, true);
});

test("HTTP entrypoint refuses to start without an explicit existing registry", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "brain-entrypoint-test-"));
  const registryPath = path.join(tmpDir, "registry.json");
  const entrypoint = path.join(repoRoot, "scripts", "fly-entrypoint.sh");
  const command = [entrypoint, "sh", "-c", "exit 0"];

  try {
    const missingEnv = {
      PATH: process.env.PATH,
      TRANSPORT: "http",
      BRAIN_PLATFORM_CONFIG: registryPath,
    };
    const missing = spawnSync("sh", command, { env: missingEnv, encoding: "utf-8" });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /BRAIN_PLATFORM_CONFIG.*existing file/i);

    await fs.writeFile(registryPath, "{}\n", "utf-8");
    const present = spawnSync("sh", command, { env: missingEnv, encoding: "utf-8" });
    assert.equal(present.status, 0, present.stderr);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("image-baked registry satisfies universal and profile expectations", async () => {
  const flyConfig = await fs.readFile(path.join(repoRoot, "fly.toml"), "utf-8");
  const dockerfile = await fs.readFile(path.join(repoRoot, "Dockerfile"), "utf-8");
  const configuredRegistryPath = flyEnvValue(flyConfig, "BRAIN_PLATFORM_CONFIG");
  assert.ok(configuredRegistryPath);
  const registry = JSON.parse(
    await fs.readFile(imagePathToRepoPath(configuredRegistryPath), "utf-8")
  );

  assert.match(dockerfile, /COPY config \.\/config/);
  assert.equal(registry.version, 1);
  assert.ok(registry.brains.some((brain) => brain.id === registry.default_brain_id));
  assert.ok(
    registry.principals.some((principal) =>
      isStableOwnerPrincipal(principal, registry.default_brain_id)
    ),
    "deployment registry must retain a provider-appropriate stable Owner identity"
  );
  assert.ok(registry.brains.every((brain) => brain.storage_backend === "postgres"));
  assert.ok(registry.brains.every((brain) =>
    Array.isArray(brain.source_categories) &&
    brain.source_categories.length > 0 &&
    brain.source_categories.every((category) => /^[a-z0-9][a-z0-9_-]*$/.test(category)) &&
    new Set(brain.source_categories).size === brain.source_categories.length
  ));
  assert.doesNotMatch(JSON.stringify(registry), /secret|token|postgresql:\/\//i);

  assertUniversalLintProfile(registry);

  assert.equal(registry.default_brain_id, expectations.registry.default_brain_id);
  assert.deepEqual(
    registry.brains.map((brain) => brain.id).sort(),
    [...expectations.registry.brain_ids].sort()
  );
  for (const [brainId, expectedMetadata] of Object.entries(
    expectations.registry.brain_metadata || {}
  )) {
    const brain = registry.brains.find((candidate) => candidate.id === brainId);
    assert.ok(brain, `expected Brain ${brainId}`);
    for (const [key, value] of Object.entries(expectedMetadata)) {
      assert.deepEqual(brain.metadata?.[key], value);
    }
  }
  const principal = registry.principals.find((candidate) =>
    candidate.provider === expectations.registry.principal.provider &&
    candidate.provider_user_id === expectations.registry.principal.provider_user_id
  );
  assert.ok(principal, "expected deployment principal");
  assert.deepEqual(principal.roles, expectations.registry.principal.roles);
});

test("deployment seed is data-only and private by default", {
  skip: expectations.pilot_seed ? false : "deployment profile has no pilot seed",
}, async () => {
  const seed = await fs.readFile(
    path.join(repoRoot, expectations.pilot_seed.path),
    "utf-8"
  );

  assert.match(seed, /insert into brain\.brains/i);
  assert.match(seed, new RegExp(`'${expectations.pilot_seed.brain_id}'`));
  for (const marker of expectations.pilot_seed.markers) assert.match(seed, new RegExp(marker));
  assert.doesNotMatch(seed, /\bgrant\b/i);
  assert.doesNotMatch(seed, /\bcreate policy\b/i);
  assert.doesNotMatch(seed, /\banon\b/i);
  assert.doesNotMatch(seed, /\bauthenticated\b/i);
  assert.doesNotMatch(seed, /\bpublic\b/i);
});

test("hosted OAuth smoke caches refresh grants without logging access tokens", async () => {
  const packageJson = JSON.parse(
    await fs.readFile(path.join(repoRoot, "package.json"), "utf-8")
  );
  const script = await fs.readFile(
    path.join(repoRoot, "scripts", "smoke-hosted-oauth.mjs"),
    "utf-8"
  );
  const latencySummary = await fs.readFile(
    path.join(repoRoot, "scripts", "lib", "latency-summary.mjs"),
    "utf-8"
  );

  assert.equal(packageJson.scripts["smoke:hosted:oauth"], "node scripts/smoke-hosted-oauth.mjs");
  assert.match(script, /token_endpoint_auth_method: "none"/);
  assert.match(script, /code_challenge_method", "S256"/);
  assert.match(script, /Bearer \$\{accessToken\}/);
  assert.match(script, /HOSTED_OAUTH_WRITE_SMOKE\.md/);
  assert.match(script, /BRAIN_SYNC_INCLUDE_FILES: smokeFilename/);
  assert.match(script, /BRAIN_HOSTED_OAUTH_TOKEN_CACHE/);
  assert.match(script, /hosted-oauth-token\.json/);
  assert.match(script, /refresh_token/);
  assert.match(script, /grant_type: "refresh_token"/);
  assert.match(script, /shouldReauth/);
  assert.match(script, /chmod\(tokenCacheFile, 0o600\)/);
  assert.match(script, /BRAIN_HOSTED_MCP_LATENCY_FILE/);
  assert.match(script, /hosted-mcp-latency\.json/);
  assert.match(script, /buildLatencySnapshot/);
  assert.match(script, /BRAIN_HOSTED_MCP_LATENCY_HISTORY_LIMIT/);
  assert.match(script, /BRAIN_REVISION_DATABASE_URL/);
  assert.match(script, /applyBrainMonitorProfileEnv/);
  assert.match(script, /assertHostedRuntimeBinding/);
  assert.match(script, /BRAIN_HOSTED_MCP_CLIENT_LATENCY_DB_WRITE/);
  assert.match(script, /BRAIN_HOSTED_MCP_SYNC_WAIT_DB_WRITE/);
  assert.match(script, /hosted_mcp_sync_wait/);
  assert.match(script, /hosted_mcp_client_e2e/);
  assert.match(script, /client_observed_tool_call/);
  assert.match(script, /brain\.sync_events/);
  assert.match(script, /HOSTED_MCP_LATENCY_EVENT_TYPE/);
  assert.match(script, /operationLatencies/);
  assert.match(script, /writeLatencySnapshot/);
  assert.match(latencySummary, /latestReadLatencyMs/);
  assert.match(latencySummary, /latestWriteLatencyMs/);
  assert.match(latencySummary, /operationSummaries/);
  assert.match(latencySummary, /latencyHistoryFromSyncEventRows/);
  assert.match(script, /brain-hosted-oauth-conflict-/);
  assert.match(script, /brain_resolve_conflict/);
  assert.match(script, /fs\.writeFile\(localPath, expectedContent, "utf-8"\)/);
  assert.doesNotMatch(script, /accessToken.*fs\.writeFile|fs\.writeFile.*accessToken/);
  assert.doesNotMatch(script, /appendFile|localStorage/);
  for (const line of script.split("\n")) {
    assert.doesNotMatch(line, /console\.log.*access_token|access_token.*console\.log/);
  }
});

test("hosted doctor is non-destructive and redacts database credentials", async () => {
  const packageJson = JSON.parse(
    await fs.readFile(path.join(repoRoot, "package.json"), "utf-8")
  );
  const script = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-doctor.mjs"),
    "utf-8"
  );

  assert.equal(packageJson.scripts["hosted:doctor"], "node scripts/hosted-doctor.mjs");
  assert.match(script, /hosted_health/);
  assert.match(script, /oauthStateStore/);
  assert.match(script, /postgres_summary/);
  assert.match(script, /recent_activity/);
  assert.match(script, /brain_file_revisions/);
  assert.match(script, /timedCheck/);
  assert.match(script, /latencyMs/);
  assert.match(script, /user_operation_latency/);
  assert.match(script, /BRAIN_HOSTED_MCP_LATENCY_FILE/);
  assert.match(script, /brain\.sync_events/);
  assert.match(script, /HOSTED_MCP_LATENCY_EVENT_TYPE/);
  assert.match(script, /HOSTED_MCP_AUTH_EVENT_TYPE/);
  assert.match(script, /hosted_mcp_server/);
  assert.match(script, /sync_wait/);
  assert.match(script, /latestReadLatencyMs/);
  assert.match(script, /latestWriteLatencyMs/);
  assert.match(script, /operationSummaries/);
  assert.match(script, /clientOperationSummaries/);
  assert.match(script, /timingLayerSummaries/);
  assert.match(script, /toolSummaries/);
  assert.match(script, /slowestOperations/);
  assert.match(script, /diagnoseLatencyPerformance/);
  assert.match(script, /normalizeLatencySloThresholds/);
  assert.match(script, /BRAIN_SLO_SERVER_READ_P95_WARN_MS/);
  assert.match(script, /BRAIN_SLO_DB_MAX_SPAN_WARN_MS/);
  assert.match(script, /performanceStatus/);
  assert.match(script, /performanceFindings/);
  assert.match(script, /dbSpanTargets/);
  assert.match(script, /operationUsageRowsQuery/);
  assert.match(script, /eventLogWindowDays/);
  assert.match(script, /event_type in \('hosted_mcp_latency', 'hosted_mcp_auth'\)/);
  assert.match(script, /BRAIN_HOSTED_MCP_EVENT_LOG_LIMIT/);
  assert.match(script, /BRAIN_HOSTED_MCP_EVENT_LOG_DAYS/);
  assert.match(script, /count_24h/);
  assert.match(script, /count_7d/);
  assert.match(script, /summarizeLatencyHistory/);
  assert.match(script, /lint_nudge/);
  assert.match(script, /lint_findings/);
  assert.match(script, /BRAIN_LINT_REPORT_FILE/);
  assert.match(script, /maintenance_cache/);
  assert.match(script, /Cockpit Maintenance/);
  assert.match(script, /BRAIN_LINT_NUDGE_DAYS/);
  assert.match(script, /lastLintAt/);
  assert.match(script, /inbox/);
  assert.match(script, /pendingFiles/);
  assert.match(script, /ignoredInboxFilenames/);
  assert.match(script, /README\.md/);
  assert.match(script, /buildOperatorActions/);
  assert.match(script, /actions: buildOperatorActions/);
  assert.match(script, /buildProfileSummary/);
  assert.match(script, /BRAIN_COCKPIT_PROFILES_JSON/);
  assert.match(script, /BRAIN_PROFILE_NAME/);
  assert.match(script, /profile: buildProfileSummary/);
  assert.match(script, /local_sync_state/);
  assert.match(script, /sync_health/);
  assert.match(script, /sync_lock/);
  assert.match(script, /launchd/);
  assert.match(script, /fly_status/);
  assert.match(script, /databaseUrl: "set"/);
  assert.match(script, /applyBrainMonitorProfileEnv/);
  assert.match(script, /assertHostedRuntimeBinding/);
  assert.doesNotMatch(script, /databaseUrl[,}]/);
  assert.doesNotMatch(script, /insert into|update brain|delete from|brain_update_file|brain_resolve_conflict/i);
});

test("hosted doctor supports monitor-owned sync supervision", async () => {
  const script = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-doctor.mjs"),
    "utf-8"
  );

  assert.match(script, /BRAIN_SYNC_SUPERVISOR/);
  assert.match(script, /BRAIN_MONITOR_STACK_FILE/);
  assert.match(script, /BRAIN_MONITOR_STACK_MAX_AGE_MS/);
  assert.match(script, /supervisor === "menubar"/);
  assert.match(script, /brain-monitor-stack\.json/);
  assert.match(script, /cockpitPidAlive/);
  assert.match(script, /brainIdMatches/);
  assert.match(script, /Confirm Brain Monitor is supervising this Brain/);
});

test("hosted doctor emits normalized user-action indicators", async () => {
  const doctor = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-doctor.mjs"),
    "utf-8"
  );
  const cockpit = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-cockpit.mjs"),
    "utf-8"
  );
  const menuBar = await fs.readFile(
    path.join(repoRoot, "scripts", "install-brain-menubar-app.mjs"),
    "utf-8"
  );

  assert.match(doctor, /function operatorAction/);
  assert.match(doctor, /brain_id:/);
  assert.match(doctor, /brainId/);
  assert.match(doctor, /status:/);
  assert.match(doctor, /reason:/);
  assert.match(doctor, /next_action:/);
  assert.match(doctor, /urgency:/);
  assert.match(doctor, /reason: "open_conflicts"/);
  assert.match(doctor, /syncHealthAction\(sync\)/);
  assert.match(doctor, /reason: "pending_inbox"/);
  assert.match(doctor, /pending Brain inbox file\(s\) in an interactive Claude session/);
  assert.match(doctor, /refreshing the scan is detection-only/);
  assert.match(doctor, /reason: "hosted_auth_failures"/);
  assert.match(doctor, /enforceOperatorAlarmContract\(checks\)/);
  assert.match(doctor, /reason: "fly_control_plane"/);
  assert.match(cockpit, /renderActionItems/);
  assert.match(cockpit, /action\.next_action/);
  assert.match(cockpit, /action\.brain_id/);
  assert.match(cockpit, /action\.urgency/);
  assert.match(cockpit, /\.pill\.info/);
  assert.doesNotMatch(cockpit, /reason: "check_failed"/);
  assert.doesNotMatch(cockpit, /needs review/i);
  assert.doesNotMatch(cockpit, /Inspect the details in the checks table/i);
  assert.match(menuBar, /doctorActions.firstObject\[@"title"\]/);
  assert.match(menuBar, /title:@"Open Cockpit" action:@selector\(openCockpit:\) profile:profile/);
});

test("cockpit labels the active multi-Brain profile explicitly", async () => {
  const doctor = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-doctor.mjs"),
    "utf-8"
  );
  const cockpit = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-cockpit.mjs"),
    "utf-8"
  );
  const menuBar = await fs.readFile(
    path.join(repoRoot, "scripts", "install-brain-menubar-app.mjs"),
    "utf-8"
  );

  assert.match(doctor, /function profileDisplayLabel/);
  assert.match(doctor, /profileLabel/);
  assert.match(doctor, /switcherLabel/);
  assert.match(doctor, /profileCount/);
  assert.match(doctor, /isMultiProfile/);
  assert.match(cockpit, /profile-current-label/);
  assert.match(cockpit, /function profileOptionLabel/);
  assert.match(cockpit, /profile\.profileLabel/);
  assert.match(cockpit, /item\.switcherLabel/);
  assert.match(menuBar, /displayNameWithBrainIdForProfile/);
  assert.match(menuBar, /addDisabledItem:detailsMenu title:displayName/);
});

test("cockpit surfaces active Brain identity and action queue above the fold", async () => {
  const cockpit = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-cockpit.mjs"),
    "utf-8"
  );

  assert.match(cockpit, /active-brain-panel/);
  assert.match(cockpit, /active-brain-title/);
  assert.match(cockpit, /active-brain-subtitle/);
  assert.match(cockpit, /action-summary-panel/);
  assert.match(cockpit, /action-summary-count/);
  assert.match(cockpit, /action-summary-list/);
  assert.match(cockpit, /function renderActionSummary/);
  assert.match(cockpit, /function displayTimestamp/);
  assert.match(cockpit, /function timeZoneOffsetLabel/);
  assert.match(cockpit, /UTC/);
  assert.match(cockpit, /timestamp-metric/);
  assert.match(cockpit, /timestamp-value/);
  assert.match(cockpit, /document\.getElementById\("active-brain-title"\)/);
  assert.match(cockpit, /renderActionSummary\(payload\)/);
  assert.match(cockpit, /document\.getElementById\("last-sync"\)\.textContent = sync\.checkedAt \? displayTimestamp\(sync\.checkedAt\) : "-"/);
  assert.doesNotMatch(cockpit, /current-profile-badge/);
  assert.doesNotMatch(cockpit, /profile-badge/);
});

test("hosted doctor distinguishes local connectivity from stack faults", async () => {
  const doctor = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-doctor.mjs"),
    "utf-8"
  );
  const classifier = await fs.readFile(
    path.join(repoRoot, "scripts", "lib", "hosted-health-failure.mjs"),
    "utf-8"
  );

  assert.match(doctor, /hostedHealthFailureDetails\(error, baseUrl\)/);
  assert.match(classifier, /export function hostedHealthFailureDetails/);
  assert.match(classifier, /faultDomain: "local_connectivity"/);
  assert.match(classifier, /faultDomain: "hosted_stack"/);
  assert.match(classifier, /connectivity: "unreachable"/);
  assert.match(classifier, /timeout/);
  assert.match(doctor, /reason: "local_connectivity"/);
});

test("source list verifier supports non-JEM expected counts", async () => {
  const script = await fs.readFile(
    path.join(repoRoot, "scripts", "verify-postgres-source-list.mjs"),
    "utf-8"
  );

  assert.match(script, /BRAIN_EXPECTED_SOURCE_COUNT/);
  assert.match(script, /BRAIN_EXPECTED_CATEGORY_COUNTS/);
  assert.doesNotMatch(script, /assert\.equal\(all\.length,\s*70\)/);
});

test("local sync daemon bounds Postgres stalls and shutdown", async () => {
  const cli = await fs.readFile(path.join(repoRoot, "src", "sync", "cli.ts"), "utf-8");
  const store = await fs.readFile(
    path.join(repoRoot, "src", "sync", "postgres-revision-store.ts"),
    "utf-8"
  );
  const activeStore = await fs.readFile(
    path.join(repoRoot, "src", "services", "active-brain-store.ts"),
    "utf-8"
  );
  const sourceStore = await fs.readFile(
    path.join(repoRoot, "src", "sources", "postgres-source-store.ts"),
    "utf-8"
  );
  const oauthStore = await fs.readFile(
    path.join(repoRoot, "src", "oauth", "postgres-state.ts"),
    "utf-8"
  );

  assert.match(cli, /BRAIN_SYNC_CLOSE_TIMEOUT_MS/);
  assert.match(cli, /closeWithTimeout/);
  assert.match(cli, /Promise\.race\(\[close, timeoutPromise\]\)/);
  assert.match(cli, /Timed out closing sync store/);
  assert.match(store, /BRAIN_PG_CONNECTION_TIMEOUT_MS/);
  assert.match(store, /BRAIN_PG_QUERY_TIMEOUT_MS/);
  assert.match(store, /BRAIN_PG_STATEMENT_TIMEOUT_MS/);
  assert.match(store, /BRAIN_PG_IDLE_TIMEOUT_MS/);
  assert.match(store, /connectionTimeoutMillis/);
  assert.match(store, /query_timeout/);
  assert.match(store, /statement_timeout/);
  assert.match(activeStore, /postgresPoolOptions\(databaseUrl\)/);
  assert.match(sourceStore, /postgresPoolOptions\(poolOrConnectionString\)/);
  assert.match(oauthStore, /postgresPoolOptions\(poolOrConnectionString/);
  assert.match(oauthStore, /BRAIN_OAUTH_STATE_PG_POOL_MAX/);
});

test("hosted MCP server records tool latency without payload content", async () => {
  const server = await fs.readFile(path.join(repoRoot, "src", "mcp-server.ts"), "utf-8");
  const telemetry = await fs.readFile(
    path.join(repoRoot, "src", "services", "tool-telemetry.ts"),
    "utf-8"
  );
  const authTelemetry = await fs.readFile(
    path.join(repoRoot, "src", "services", "auth-telemetry.ts"),
    "utf-8"
  );

  assert.match(server, /registerAllTools\(server\)/);
  assert.match(telemetry, /server\.registerTool\(toolName, \{ \.\.\.config, inputSchema \}/);
  assert.match(telemetry, /hosted_mcp_latency/);
  assert.match(telemetry, /hosted_mcp_server/);
  assert.match(telemetry, /server_tool/);
  assert.match(telemetry, /server_tool_handler/);
  assert.match(telemetry, /recordToolLatencyBestEffort/);
  assert.match(telemetry, /BRAIN_HOSTED_MCP_LATENCY_AWAIT_DB_WRITE/);
  assert.match(telemetry, /BRAIN_HOSTED_MCP_LATENCY_DB_WRITE/);
  assert.match(telemetry, /brain\.sync_events/);
  assert.match(telemetry, /dbTelemetry/);
  assert.match(telemetry, /brain_update_file/);
  assert.match(telemetry, /brain_resolve_conflict/);
  assert.match(telemetry, /tool_returned_error/);
  assert.match(authTelemetry, /hosted_mcp_auth/);
  assert.match(authTelemetry, /auth_failed|missing_bearer|token_expired/);
  assert.match(authTelemetry, /recordAuthEventBestEffort/);
  assert.match(authTelemetry, /BRAIN_HOSTED_MCP_AUTH_DB_WRITE/);
  assert.match(authTelemetry, /brain\.sync_events/);
  assert.doesNotMatch(authTelemetry, /req\.headers|rawBody|request body/i);
  assert.doesNotMatch(telemetry, /content:\s*input|input\.content|old_content|source_content/);
});

test("hosted doctor bounds database work and caches deep operation telemetry", async () => {
  const doctor = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-doctor.mjs"),
    "utf-8"
  );

  assert.match(doctor, /BRAIN_DOCTOR_DB_TIMEOUT_MS/);
  assert.match(doctor, /connectionTimeoutMillis: doctorDbTimeoutMs/);
  assert.match(doctor, /query_timeout: doctorDbTimeoutMs/);
  assert.match(doctor, /statement_timeout: doctorDbTimeoutMs/);
  assert.match(doctor, /BRAIN_DOCTOR_OPERATION_REFRESH_MS/);
  assert.match(doctor, /15 \* 60 \* 1000/);
  assert.match(doctor, /BRAIN_DOCTOR_FORCE_DEEP/);
  assert.match(doctor, /from brain\.sync_heartbeats/);
  assert.match(doctor, /legacy_event_fallback/);
  assert.match(doctor, /sync_heartbeat_legacy_fallback/);
  assert.match(doctor, /2026-08-19_001_bounded_sync_observability\.sql/);
  assert.match(doctor, /event_type in \('hosted_mcp_latency', 'hosted_mcp_auth'\)/);
  assert.equal((doctor.match(/new Pool\(/g) || []).length, 1);
});

test("hosted cockpit is local-only with narrowly guarded maintenance writes", async () => {
  const packageJson = JSON.parse(
    await fs.readFile(path.join(repoRoot, "package.json"), "utf-8")
  );
  const script = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-cockpit.mjs"),
    "utf-8"
  );

  assert.equal(packageJson.scripts["hosted:cockpit"], "node scripts/hosted-cockpit.mjs");
  assert.equal(
    packageJson.scripts["hosted:cockpit:launchd:plist"],
    "node scripts/write-cockpit-launchd-plist.mjs"
  );
  assert.equal(
    packageJson.scripts["hosted:cockpit:launcher:install"],
    "node scripts/install-cockpit-launcher.mjs"
  );
  assert.equal(
    packageJson.scripts["sync:menubar:install"],
    "node scripts/install-brain-menubar-app.mjs"
  );
  assert.equal(
    packageJson.scripts["sync:menubar:launchd:plist"],
    "node scripts/write-brain-menubar-launchd-plist.mjs"
  );
  assert.match(script, /BRAIN_COCKPIT_HOST \|\| "127\.0\.0\.1"/);
  assert.match(script, /requestedPort \|\| 8787/);
  assert.match(script, /BRAIN_COCKPIT_PORT_FALLBACK/);
  assert.match(script, /BRAIN_COCKPIT_PORT_ATTEMPTS/);
  assert.match(script, /EADDRINUSE/);
  assert.match(script, /trying \$\{portToTry \+ 1\}/);
  assert.match(script, /hosted-doctor\.mjs/);
  assert.match(script, /BRAIN_COCKPIT_DOCTOR_OUTPUT/);
  assert.match(script, /source: "brain_monitor"/);
  assert.match(script, /Standalone cockpit installs/);
  assert.match(script, /\/api\/doctor/);
  assert.match(script, /role="tablist"/);
  assert.match(script, /panel-overview/);
  assert.match(script, /panel-activity/);
  assert.match(script, /panel-latency/);
  assert.match(script, /panel-checks/);
  assert.doesNotMatch(script, /panel-raw/);
  assert.doesNotMatch(script, /Raw Doctor Output/);
  assert.match(script, /profile-switcher/);
  assert.match(script, /profile-brain-id/);
  assert.match(script, /profile-state-file/);
  assert.match(script, /profile-cockpit-url/);
  assert.match(script, /profileFromPayload/);
  assert.match(script, /renderProfileSwitcher/);
  assert.match(script, /availableProfiles/);
  assert.match(script, /activateTab/);
  assert.match(script, /User-Facing Operations/);
  assert.match(script, /Operation Log/);
  assert.match(script, /Usage/);
  assert.match(script, /ops-24h/);
  assert.match(script, /ops-7d/);
  assert.match(script, /ops-total/);
  assert.match(script, /renderOperationUsage/);
  assert.match(script, /renderOperationEvents/);
  assert.match(script, /Infrastructure Checks/);
  assert.match(script, /read-op-latency/);
  assert.match(script, /write-op-latency/);
  assert.match(script, /sync-wait-latency/);
  assert.match(script, /latency-subtab-trends/);
  assert.match(script, /latency-subtab-slo/);
  assert.match(script, /latency-subtab-slowest/);
  assert.match(script, /latency-subtab-samples/);
  assert.match(script, /latency-subtab-infra/);
  assert.match(script, /SLOs & Findings/);
  assert.match(script, /latency-slo-findings/);
  assert.match(script, /renderLatencySlo/);
  assert.match(script, /renderSloEvaluations/);
  assert.match(script, /DB Span Hotspots/);
  assert.match(script, /slowest-operation-latencies/);
  assert.match(script, /recent-operation-latencies/);
  assert.match(script, /renderUserOperationLatencies/);
  assert.match(script, /renderLatencySummaryCards/);
  assert.match(script, /renderSparkline/);
  assert.match(script, /hosted-latency/);
  assert.match(script, /doctor-latency/);
  assert.match(script, /payload\.actions/);
  assert.match(script, /formatDuration/);
  assert.match(script, /Recent Brain Activity/);
  assert.match(script, /Brain content state changes/);
  assert.match(script, /hosted MCP tool-call and auth metadata/);
  assert.match(script, /activity-subtab-operations/);
  assert.match(script, /activity-subtab-auth/);
  assert.match(script, /activity-subtab-brain/);
  assert.match(script, /activity-subtab-watch/);
  assert.match(script, /Auth Failures/);
  assert.match(script, /auth-failure-summary/);
  assert.match(script, /auth-failure-trend/);
  assert.match(script, /auth-failure-recent/);
  assert.match(script, /renderAuthFailures/);
  assert.match(script, /authFailureCheckSummary/);
  assert.match(script, /setupActivityViews/);
  assert.match(script, /setupSubtabGroup/);
  assert.match(script, /Client-Observed E2E/);
  assert.match(script, /Timing Layers/);
  assert.match(script, /Slowest Operations/);
  assert.match(script, /dbSummaryLabel/);
  assert.match(script, /renderOperationEventTable/);
  assert.match(script, /operation-log-table/);
  assert.match(script, /operation-table-wrap/);
  assert.match(script, /db-span-table/);
  assert.match(script, /grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(script, /data-label=\\"Operation\\"/);
  assert.match(script, /Local cockpit observations/);
  assert.match(script, /Cockpit Watch/);
  assert.match(script, /localDateTime/);
  assert.match(script, /operationLog/);
  assert.match(script, /BRAIN_LINT_REPORT_FILE/);
  assert.match(script, /\/api\/lint\/report/);
  assert.match(script, /\/api\/lint\/run/);
  assert.match(script, /\/api\/inbox\/scan/);
  assert.match(script, /Refresh lint assessment/);
  assert.match(script, /Informational review notes remain visible above/);
  assert.match(script, /Refresh inbox scan/);
  assert.match(script, /interactive Claude session/);
  assert.match(script, /Copy Claude ingestion prompt/);
  assert.match(script, /Actions You Can Approve/);
  assert.match(script, /Show full proposed change/);
  assert.match(script, /never need to review technical diagnostics individually/i);
  assert.match(script, /Maintainer-only diagnostics and context/);
  assert.match(script, /runMaintenanceLint/);
  assert.match(script, /countLintIssues/);
  assert.doesNotMatch(script, /insert into|update brain|delete from|brain_update_file|brain_resolve_conflict/i);
});

test("hosted test drive runs the operator rehearsal with a readable verdict", async () => {
  const packageJson = JSON.parse(
    await fs.readFile(path.join(repoRoot, "package.json"), "utf-8")
  );
  const script = await fs.readFile(
    path.join(repoRoot, "scripts", "hosted-test-drive.mjs"),
    "utf-8"
  );

  assert.equal(packageJson.scripts["hosted:test-drive"], "node scripts/hosted-test-drive.mjs");
  assert.match(script, /Hosted Brain Test Drive/);
  assert.match(script, /Preflight hosted doctor/);
  assert.match(script, /Hosted MCP client smoke/);
  assert.match(script, /Final hosted doctor/);
  assert.match(script, /smoke-hosted-oauth\.mjs/);
  assert.match(script, /--write/);
  assert.match(script, /--verify-local/);
  assert.match(script, /--local-write/);
  assert.match(script, /--verify-hosted/);
  assert.match(script, /--conflict/);
  assert.match(script, /--read-only/);
  assert.match(script, /--skip-conflict/);
  assert.match(script, /User-facing latency/);
  assert.match(script, /Next Action/);
  assert.match(script, /finalDoctor\.actions/);
  assert.match(script, /brain_resolve_conflict/);
});

test("Postgres integration test requires an explicit test database URL", async () => {
  const testFile = await fs.readFile(
    path.join(repoRoot, "test", "postgres-revision-store.test.mjs"),
    "utf-8"
  );

  assert.match(testFile, /BRAIN_POSTGRES_TEST_DATABASE_URL/);
  assert.match(testFile, /BRAIN_POSTGRES_TEST_ALLOW_RUNTIME_URL/);
  assert.doesNotMatch(
    testFile,
    /const databaseUrl = process\.env\.BRAIN_REVISION_DATABASE_URL;/
  );
});

test("Brain recovery runbook keeps Git out of routine operations", async () => {
  const runbookPath = path.join(
    repoRoot,
    "docs",
    "hosted-brain-recovery-and-git-export.md"
  );
  const runbookExists = await fs
    .access(runbookPath)
    .then(() => true)
    .catch(() => false);

  assert.equal(
    runbookExists,
    true,
    "docs/hosted-brain-recovery-and-git-export.md should document recovery/export policy"
  );
  if (!runbookExists) return;

  const runbook = await fs.readFile(runbookPath, "utf-8");
  const backlog = await fs.readFile(path.join(repoRoot, "BACKLOG.md"), "utf-8");
  const roadmap = await fs.readFile(path.join(repoRoot, "docs", "ROADMAP.md"), "utf-8");
  const ingestTool = await fs.readFile(
    path.join(repoRoot, "src", "tools", "ingest.ts"),
    "utf-8"
  );

  assert.match(runbook, /Git is not a routine Brain operation/);
  assert.match(runbook, /no manual commit\/push\/merge/);
  assert.match(runbook, /Check each owner.s database backup inventory/);
  assert.match(runbook, /PITR status explicitly owner-specific/);
  assert.match(runbook, /Supabase Storage objects are not included in database backups/);
  assert.match(runbook, /Async Git export cadence/);
  assert.match(runbook, /Restore rehearsal gate/);
  assert.match(roadmap, /routine Brain operations do not require manual Git commit\/push\/merge/);
  assert.doesNotMatch(
    backlog,
    /Deprecate GitHub repo backup from normal Brain operator workflows/
  );
  assert.doesNotMatch(ingestTool, /commit\/push status/);
});

test("MCP guidance uses the slim bootstrap and on-demand operations contract", async () => {
  const [server, contextTool, ingestTool, ingestService, inboxTool] =
    await Promise.all([
      fs.readFile(path.join(repoRoot, "src", "mcp-server.ts"), "utf-8"),
      fs.readFile(path.join(repoRoot, "src", "tools", "context.ts"), "utf-8"),
      fs.readFile(path.join(repoRoot, "src", "tools", "ingest.ts"), "utf-8"),
      fs.readFile(path.join(repoRoot, "src", "services", "ingest.ts"), "utf-8"),
      fs.readFile(path.join(repoRoot, "src", "tools", "inbox.ts"), "utf-8"),
    ]);

  assert.match(server, /slim loader\/task router plus NOW\.md/);
  assert.match(server, /on-demand operations guide/);
  assert.doesNotMatch(server, /loader is the single source of truth/);
  assert.match(contextTool, /operations guide/);
  assert.match(ingestTool, /per-Brain operations guide/);
  assert.match(ingestTool, /sourceCategoriesForBrain/);
  assert.match(ingestTool, /Source categories:/);
  assert.match(ingestService, /operations guide named by `brain_load_context`/);
  assert.doesNotMatch(ingestService, /Desktop Commander write_file/);
  assert.match(inboxTool, /Run `brain_lint` after the coordinated update/);
  assert.doesNotMatch(inboxTool, /Call `brain_commit` when done/);
});
