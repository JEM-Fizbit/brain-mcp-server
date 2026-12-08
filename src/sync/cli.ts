import path from "node:path";
import fs from "node:fs/promises";
import { BRAIN_DIR } from "../constants.js";
import { FileRevisionStore } from "./file-revision-store.js";
import {
  parseLocalEditSurface,
  revisionActorForLocalEdit,
  type LocalEditSurface,
} from "./local-revision-actor.js";
import { LocalSyncAgent } from "./local-sync-agent.js";
import { PostgresRevisionStore } from "./postgres-revision-store.js";
import { summarizeReport } from "./report-summary.js";
import { assertLiveSyncRoot } from "./sync-root-guard.js";
import type { RevisionStore } from "./types.js";
import {
  applyBrainMonitorProfileEnvSync,
  loadLocalEnv as loadAmbientEnv,
  projectRefFromDatabaseUrl,
} from "./runtime-binding.js";
import {
  applyRecoveryPrune,
  planRecoveryPrune,
  recoveryUsage,
  VaultReadWriteTimeout,
  withVaultIo,
} from "./recoverable-file.js";
import { connectionErrorMetadata } from "../services/connection-error.js";

type SyncCommand =
  | "push"
  | "pull"
  | "once"
  | "status"
  | "summary"
  | "watch"
  | "rebase-state"
  | "recovery:prune";
type RevisionStoreProvider = "file" | "postgres";

interface SyncCliConfig {
  brainId: string;
  brainDir: string;
  stateFile: string;
  lockFile: string;
  healthFile: string;
  storeFile: string;
  revisionStore: RevisionStoreProvider;
  localEditSurface: LocalEditSurface;
  databaseUrl?: string;
  expectedSupabaseProjectRef?: string;
  includeFiles?: string[];
  watchIntervalMs: number;
  watchCycles?: number;
  watchOutput: "summary" | "full";
  cycleTimeoutMs: number;
  closeTimeoutMs: number;
}

interface StoreHandle {
  store: RevisionStore;
  close(): Promise<void>;
}

interface SyncLockPayload {
  pid: number;
  startedAt: string;
}

function syncFailure(error: unknown, surface: string | undefined) {
  if (error instanceof VaultReadWriteTimeout) {
    const oneDrive = surface === "sharepoint";
    return {
      error: oneDrive ? "OneDrive file access timed out (ETIMEDOUT)" : error.message,
      errorCode: "ETIMEDOUT",
      networkRetryable: false,
      errorSource: oneDrive ? "onedrive" : "local_filesystem",
    };
  }
  const failure = connectionErrorMetadata(error);
  return {
    error: failure.networkRetryable
      ? "Temporary database connection failure (" + failure.code + ")"
      : error instanceof Error ? error.message : String(error),
    errorCode: failure.code,
    networkRetryable: failure.networkRetryable,
  };
}

function usage(): string {
  return [
    "Usage: node dist/sync/cli.js <push|pull|once|status|summary|watch|rebase-state|recovery:prune> [--apply] [--older-than=<days>]",
    "",
    "rebase-state is dry-run by default. --apply atomically backs up and rebuilds local sync metadata only after exact local/hosted parity and zero open conflicts are proven.",
    "recovery:prune is dry-run by default. It classifies .brain-sync-recovery records and, with --apply, deletes only records older than --older-than days (default 7) whose displaced bytes hosted revision history verifiably holds. Records that may carry an unsynced edit are always retained.",
    "",
    "Environment:",
    "  BRAIN_ID                  Brain id (default: ai-brain-jem)",
    "  BRAIN_DIR                 Local Markdown Brain directory",
    "  BRAIN_SYNC_STATE_FILE     Local sync metadata JSON path",
    "  BRAIN_SYNC_LOCK_FILE      Local sync lock path",
    "  BRAIN_SYNC_HEALTH_FILE    Local sync daemon health JSON path",
    "  BRAIN_SYNC_STORE_FILE     File-backed hosted revision store path",
    "  BRAIN_SYNC_INCLUDE_FILES  Optional comma-separated .md file list",
    "  BRAIN_SYNC_INTERVAL_MS    Watch interval in milliseconds (default: 10000)",
    "  BRAIN_SYNC_WATCH_CYCLES   Optional finite watch cycles for tests/jobs",
    "  BRAIN_SYNC_WATCH_OUTPUT   Watch output mode: summary|full (default: summary)",
    "  BRAIN_SYNC_CYCLE_TIMEOUT_MS",
    "                            Watch cycle deadline; exits for supervisor recovery (default: 300000)",
    "  BRAIN_SYNC_CLOSE_TIMEOUT_MS",
    "                            Max milliseconds to wait for sync store shutdown (default: 5000)",
    "  BRAIN_REVISION_STORE      Revision store provider: file|postgres",
    "  BRAIN_REVISION_DATABASE_URL",
    "                            Required when BRAIN_REVISION_STORE=postgres",
    "  BRAIN_EXPECTED_SUPABASE_PROJECT_REF",
    "                            Optional fail-closed binding for the Postgres URL",
    "  BRAIN_SYNC_LOAD_LOCAL_ENV Set to 0 for explicitly configured supervisors",
    "  BRAIN_SYNC_LOCAL_EDIT_SURFACE",
    "                            local_filesystem|sharepoint (default: local_filesystem)",
    "                            SharePoint records an unresolved manual editor instead of the sync operator",
  ].join("\n");
}

function positiveNumberEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function defaultStateFile(brainDir: string): string {
  return path.resolve(brainDir, "..", ".brain-sync", "state.json");
}

function defaultStoreFile(brainDir: string): string {
  return path.resolve(brainDir, "..", ".brain-sync", "hosted-revisions.json");
}

function defaultLockFile(stateFile: string): string {
  return `${stateFile}.lock`;
}

function defaultHealthFile(stateFile: string): string {
  return `${stateFile}.health.json`;
}

function readConfig(): SyncCliConfig {
  const revisionStore =
    process.env.BRAIN_REVISION_STORE === "postgres" ? "postgres" : "file";
  const includeFiles = process.env.BRAIN_SYNC_INCLUDE_FILES
    ?.split(",")
    .map((file) => file.trim())
    .filter(Boolean);
  const stateFile =
    process.env.BRAIN_SYNC_STATE_FILE ||
    defaultStateFile(process.env.BRAIN_DIR || BRAIN_DIR);
  return {
    brainId: process.env.BRAIN_ID || "ai-brain-jem",
    brainDir: process.env.BRAIN_DIR || BRAIN_DIR,
    stateFile,
    lockFile: process.env.BRAIN_SYNC_LOCK_FILE || defaultLockFile(stateFile),
    healthFile:
      process.env.BRAIN_SYNC_HEALTH_FILE || defaultHealthFile(stateFile),
    storeFile:
      process.env.BRAIN_SYNC_STORE_FILE ||
      defaultStoreFile(process.env.BRAIN_DIR || BRAIN_DIR),
    revisionStore,
    localEditSurface: parseLocalEditSurface(
      process.env.BRAIN_SYNC_LOCAL_EDIT_SURFACE
    ),
    databaseUrl: process.env.BRAIN_REVISION_DATABASE_URL,
    expectedSupabaseProjectRef:
      process.env.BRAIN_EXPECTED_SUPABASE_PROJECT_REF,
    includeFiles: includeFiles && includeFiles.length > 0 ? includeFiles : undefined,
    watchIntervalMs: Math.max(
      250,
      Number(process.env.BRAIN_SYNC_INTERVAL_MS || 10000)
    ),
    watchCycles: process.env.BRAIN_SYNC_WATCH_CYCLES
      ? Math.max(1, Number(process.env.BRAIN_SYNC_WATCH_CYCLES))
      : undefined,
    watchOutput:
      process.env.BRAIN_SYNC_WATCH_OUTPUT === "full" ? "full" : "summary",
    closeTimeoutMs: positiveNumberEnv("BRAIN_SYNC_CLOSE_TIMEOUT_MS", 5_000),
    cycleTimeoutMs: Math.min(2_147_483_647, positiveNumberEnv("BRAIN_SYNC_CYCLE_TIMEOUT_MS", 300_000)),
  };
}

function writeJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function writeJsonLine(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function outputConfig(config: SyncCliConfig): Omit<SyncCliConfig, "databaseUrl"> & {
  databaseUrl: "set" | "missing";
} {
  return {
    ...config,
    databaseUrl: config.databaseUrl ? "set" : "missing",
  };
}

async function writeSyncHealth(
  config: SyncCliConfig,
  health: Record<string, unknown>
): Promise<void> {
  await fs.mkdir(path.dirname(config.healthFile), { recursive: true });
  const temporary = `${config.healthFile}.${process.pid}.tmp`;
  await fs.writeFile(
    temporary,
    `${JSON.stringify(
      {
        version: 1,
        pid: process.pid,
        brainId: config.brainId,
        brainDir: config.brainDir,
        stateFile: config.stateFile,
        ...health,
      },
      null,
      2
    )}\n`,
    "utf-8"
  );
  await fs.rename(temporary, config.healthFile);
}

function createStore(config: SyncCliConfig): StoreHandle {
  if (config.revisionStore === "postgres") {
    if (!config.databaseUrl) {
      throw new Error(
        "BRAIN_REVISION_DATABASE_URL is required when BRAIN_REVISION_STORE=postgres"
      );
    }
    if (config.expectedSupabaseProjectRef) {
      const actualProjectRef = projectRefFromDatabaseUrl(config.databaseUrl);
      if (actualProjectRef !== config.expectedSupabaseProjectRef) {
        throw new Error(
          "BRAIN_REVISION_DATABASE_URL does not match BRAIN_EXPECTED_SUPABASE_PROJECT_REF"
        );
      }
    }
    const store = new PostgresRevisionStore(config.databaseUrl);
    return {
      store,
      close: () => store.close(),
    };
  }

  return {
    store: new FileRevisionStore(config.storeFile),
    close: async () => undefined,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function closeWithTimeout(config: SyncCliConfig, storeHandle: StoreHandle): Promise<void> {
  let timeout: NodeJS.Timeout | undefined;
  const close = storeHandle.close();
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(
      () =>
        reject(
          new Error(
            `Timed out closing sync store after ${config.closeTimeoutMs}ms`
          )
        ),
      config.closeTimeoutMs
    );
  });
  try {
    await Promise.race([close, timeoutPromise]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function createLockPayload(): SyncLockPayload {
  return {
    pid: process.pid,
    startedAt: new Date().toISOString(),
  };
}

function parseLockPayload(raw: string): SyncLockPayload | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SyncLockPayload>;
    if (
      typeof parsed.pid !== "number" ||
      !Number.isInteger(parsed.pid) ||
      parsed.pid <= 0 ||
      typeof parsed.startedAt !== "string" ||
      Number.isNaN(Date.parse(parsed.startedAt))
    ) {
      return null;
    }
    return { pid: parsed.pid, startedAt: parsed.startedAt };
  } catch {
    return null;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error: any) {
    if (error?.code === "ESRCH") return false;
    return true;
  }
}

async function readLockPayload(lockFile: string): Promise<SyncLockPayload | null> {
  try {
    return parseLockPayload(await fs.readFile(lockFile, "utf-8"));
  } catch {
    return null;
  }
}

async function writeLock(lockFile: string): Promise<SyncLockPayload> {
  const payload = createLockPayload();
  const handle = await fs.open(lockFile, "wx");
  try {
    await handle.writeFile(`${JSON.stringify(payload, null, 2)}\n`, "utf-8");
  } finally {
    await handle.close();
  }
  return payload;
}

async function withLock<T>(
  lockFile: string,
  fn: () => Promise<T>
): Promise<T> {
  await fs.mkdir(path.dirname(lockFile), { recursive: true });
  let lockPayload: SyncLockPayload;
  try {
    lockPayload = await writeLock(lockFile);
  } catch (error: any) {
    if (error?.code === "EEXIST") {
      const existing = await readLockPayload(lockFile);
      if (existing && isProcessAlive(existing.pid)) {
        throw new Error(
          `Brain sync is already running: ${lockFile} (pid ${existing.pid}, started ${existing.startedAt})`
        );
      }
      await fs.rm(lockFile, { force: true });
      try {
        lockPayload = await writeLock(lockFile);
      } catch (retryError: any) {
        if (retryError?.code === "EEXIST") {
          throw new Error(`Brain sync is already running: ${lockFile}`);
        }
        throw retryError;
      }
    } else {
      throw error;
    }
  }

  try {
    return await fn();
  } finally {
    const current = await readLockPayload(lockFile);
    if (
      current &&
      current.pid === lockPayload.pid &&
      current.startedAt === lockPayload.startedAt
    ) {
      await fs.rm(lockFile, { force: true }).catch(() => undefined);
    }
  }
}

const DEFAULT_PRUNE_OLDER_THAN_DAYS = 7;

async function run(command: SyncCommand, apply = false, olderThanDays = DEFAULT_PRUNE_OLDER_THAN_DAYS): Promise<void> {
  const config = readConfig();
  // Read-only commands must be usable while the watcher holds the lock.
  const readOnly = command === "summary" || command === "status" || (command === "recovery:prune" && !apply);
  if (readOnly) {
    await runWithConfig(command, config, apply, olderThanDays);
    return;
  }
  await withLock(config.lockFile, () => runWithConfig(command, config, apply, olderThanDays));
}

/** Every (filename, contentHash) pair hosted revision history holds for the Brain. */
async function hostedHistoryIndex(store: RevisionStore, brainId: string): Promise<Set<string>> {
  const index = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await store.listChanges(brainId, cursor);
    for (const change of page.changes) index.add(`${change.filename}\0${change.contentHash}`);
    if (!page.nextCursor || page.nextCursor === cursor || !page.changes.length) break;
    cursor = page.nextCursor;
  }
  return index;
}

async function runWithConfig(
  command: SyncCommand,
  config: SyncCliConfig,
  apply = false,
  olderThanDays = DEFAULT_PRUNE_OLDER_THAN_DAYS
): Promise<void> {
  const storeHandle = createStore(config);
  const store = storeHandle.store;
  let stage = "sync.starting";
  const agent = new LocalSyncAgent({
    brainId: config.brainId,
    brainDir: config.brainDir,
    stateFile: config.stateFile,
    store,
    onProgress: (operation, phase) => { stage = `${operation}.${phase}`; },
    includeFiles: config.includeFiles,
    actor: revisionActorForLocalEdit(
      config.localEditSurface,
      process.env.USER
    ),
  });

  try {
    if (command === "push" || command === "pull" || command === "once") {
      await assertLiveSyncRoot(config.brainDir, { surface: config.localEditSurface });
    }
    if (command === "rebase-state") {
      writeJson({
        command,
        config: outputConfig(config),
        result: await agent.rebaseState(apply),
      });
      return;
    }

    if (command === "recovery:prune") {
      const history = await hostedHistoryIndex(store, config.brainId);
      const records = await planRecoveryPrune(config.brainDir, {
        olderThanMs: olderThanDays * 86_400_000,
        hostedHas: (filename, hash) => history.has(`${filename}\0${hash}`),
      });
      const deleted = apply ? await applyRecoveryPrune(config.brainDir, records) : [];
      writeJson({
        command,
        config: outputConfig(config),
        applied: apply,
        olderThanDays,
        redundant: records.filter((r) => r.verdict === "redundant").length,
        retained: records.filter((r) => r.verdict === "retain").length,
        deleted,
        records,
        usage: await recoveryUsage(config.brainDir),
      });
      return;
    }

    if (command === "push") {
      writeJson({
        command,
        config: outputConfig(config),
        report: await agent.pushLocalChanges(),
      });
      return;
    }

    if (command === "pull") {
      writeJson({
        command,
        config: outputConfig(config),
        report: await agent.pullHostedChanges(),
      });
      return;
    }

    if (command === "once") {
      writeJson({
        command,
        config: outputConfig(config),
        report: await agent.syncOnce(),
      });
      return;
    }

    if (command === "watch") {
      let stopped = false;
      let activeCycle = 0;
      let cycleStartedAt = new Date().toISOString();
      let progressWriting = false;
      const progressTimer = setInterval(() => {
        if (progressWriting) return;
        progressWriting = true;
        const target = `${config.healthFile}.progress.json`;
        const temporary = `${target}.${process.pid}.tmp`;
        void fs.mkdir(path.dirname(target), { recursive: true })
          .then(() => fs.writeFile(temporary, JSON.stringify({ version: 1, brainId: config.brainId,
            pid: process.pid, cycle: activeCycle, cycleStartedAt, stage,
            observedAt: new Date().toISOString() }) + "\n", { mode: 0o600 }))
          .then(() => fs.rename(temporary, target)).catch(() => undefined)
          .finally(() => { progressWriting = false; });
      }, 1_000);
      const stop = () => {
        stopped = true;
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      try {
        let cycle = 0;
        while (!stopped) {
          cycle += 1;
          activeCycle = cycle;
          cycleStartedAt = new Date().toISOString();
          stage = "sync.starting";
          let deadline: NodeJS.Timeout | undefined;
          let timedOut = false;
          try {
            // A rejected deadline cannot cancel in-flight I/O. On expiry we
            // must exit with the lock still held, never start another cycle or
            // release the lock while the abandoned operation can still write.
            await Promise.race([
              new Promise<never>((_resolve, reject) => {
                deadline = setTimeout(() => {
                  timedOut = true;
                  const error = new Error(`Sync cycle timed out after ${config.cycleTimeoutMs}ms; exiting for supervisor restart`);
                  process.stderr.write(`[brain-sync] ${error.message}\n`);
                  // Bound exit even if the ordinary error handler is already
                  // stuck writing health when the deadline fires.
                  setTimeout(() => process.exit(1), 1_000);
                  reject(error);
                }, config.cycleTimeoutMs);
              }),
              (async () => {
                // Checked every cycle: OneDrive can disconnect a sync root while the watcher runs.
                stage = "sync.root_check";
                await assertLiveSyncRoot(config.brainDir, { surface: config.localEditSurface });
                const report = await agent.syncOnce();
                if (timedOut) return;
                const summary = summarizeReport(report);
                stage = "sync.recovery_usage";
                const recovery = await withVaultIo(() => recoveryUsage(config.brainDir));
                if (timedOut) return;
                await writeSyncHealth(config, {
                  command,
                  status: report.guardTripped || report.admissionHeld?.length ? "warn" : "ok",
                  cycle,
                  checkedAt: new Date().toISOString(),
                  report: summary,
                  recovery,
                });
                if (timedOut) return;
                writeJsonLine({
                  command,
                  cycle,
                  config: outputConfig(config),
                  report: config.watchOutput === "full" ? report : summary,
                });
              })(),
            ]);
          } catch (error: any) {
            if (timedOut) {
              try {
                await writeSyncHealth(config, {
                  command, status: "error", cycle,
                  checkedAt: new Date().toISOString(),
                  error: error.message, reason: "sync_cycle_timeout",
                });
              } finally {
                process.exit(1);
              }
            }
            await writeSyncHealth(config, {
              command,
              status: "error",
              cycle,
              checkedAt: new Date().toISOString(),
              ...syncFailure(error, config.localEditSurface),
            });
            throw error;
          } finally {
            if (deadline) clearTimeout(deadline);
          }
          if (config.watchCycles && cycle >= config.watchCycles) break;
          stage = "sync.waiting";
          await sleep(config.watchIntervalMs);
        }
      } finally {
        clearInterval(progressTimer);
        process.off("SIGINT", stop);
        process.off("SIGTERM", stop);
      }
      return;
    }

    const [state, hostedFiles, openConflicts, recovery] = await Promise.all([
      agent.loadState(),
      store.listFiles(config.brainId),
      store.listConflicts(config.brainId, "open"),
      recoveryUsage(config.brainDir),
    ]);
    if (command === "summary") {
      writeJson({
        command,
        config: outputConfig(config),
        state: {
          version: state.version,
          clientId: state.clientId,
          cursor: state.cursor,
          trackedFiles: Object.keys(state.files).length,
        },
        hostedFiles: hostedFiles.length,
        openConflicts: openConflicts.length,
        recovery,
        latestHostedCursor:
          hostedFiles
            .map((file) => file.cursor)
            .filter(Boolean)
            .sort()
            .at(-1) || null,
      });
      return;
    }
    writeJson({
      command,
      config: outputConfig(config),
      state,
      hostedFiles,
      openConflicts,
      recovery,
    });
  } finally {
    await closeWithTimeout(config, storeHandle);
  }
}

function loadLocalEnv(): void {
  // BRAIN_SYNC_LOAD_LOCAL_ENV=0 is the sync-specific switch for explicitly
  // configured supervisors; the shared loader also honours BRAIN_LOAD_LOCAL_ENV.
  const ambientKeys = process.env.BRAIN_SYNC_LOAD_LOCAL_ENV === "0" ? new Set<string>() : loadAmbientEnv();
  applyBrainMonitorProfileEnvSync(process.env, { ambientKeys });
}

async function main(): Promise<void> {
  loadLocalEnv();
  const command = process.argv[2] as SyncCommand | undefined;
  const extraArgs = process.argv.slice(3);
  const apply = extraArgs.includes("--apply");
  const olderThanArg = extraArgs.find((arg) => arg.startsWith("--older-than="));
  const olderThanDays = olderThanArg
    ? Number(olderThanArg.slice("--older-than=".length))
    : DEFAULT_PRUNE_OLDER_THAN_DAYS;
  const applyCommands: SyncCommand[] = ["rebase-state", "recovery:prune"];
  if (
    !command ||
    ![
      "push",
      "pull",
      "once",
      "status",
      "summary",
      "watch",
      "rebase-state",
      "recovery:prune",
    ].includes(command) ||
    extraArgs.some((arg) => arg !== "--apply" && !arg.startsWith("--older-than=")) ||
    (apply && !applyCommands.includes(command)) ||
    (olderThanArg && (command !== "recovery:prune" || !Number.isFinite(olderThanDays) || olderThanDays < 0))
  ) {
    process.stderr.write(`${usage()}\n`);
    process.exitCode = 2;
    return;
  }

  await run(command, apply, olderThanDays);
}

main().catch((error) => {
  const failure = syncFailure(error, process.env.BRAIN_SYNC_LOCAL_EDIT_SURFACE);
  process.stderr.write(`[brain-sync] Fatal error: ${failure.error}\n`);
  process.exit(1);
});
