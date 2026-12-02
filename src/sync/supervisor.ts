import fs from "node:fs/promises";
import path from "node:path";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { retryableConnectionCode } from "../services/connection-error.js";

const exec = promisify(execFile);
const APP_COMMAND_TIMEOUT_MS = 5_000;

interface OneDriveRecovery {
  isRunning: () => Promise<boolean>;
  open: () => Promise<void>;
}

export interface SupervisorOptions {
  brainId: string;
  healthFile: string;
  lockFile: string;
  worker: string[];
  tickMs?: number;
  deadlineMs?: number;
  stopGraceMs?: number;
  wakeGraceMs?: number;
  stableMs?: number;
  retryDelays?: number[];
  networkRetryDelays?: number[];
  oneDrive?: OneDriveRecovery;
}

function macOneDriveRecovery(uid: number): OneDriveRecovery {
  return {
    async isRunning() {
      try {
        await exec("/usr/bin/pgrep", ["-q", "-U", String(uid), "-x", "OneDrive"],
          { timeout: APP_COMMAND_TIMEOUT_MS });
        return true;
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === 1) {
          return false;
        }
        throw error;
      }
    },
    async open() {
      await exec("/usr/bin/open", ["-g", "-a", "OneDrive"], { timeout: APP_COMMAND_TIMEOUT_MS });
    },
  };
}

// A tick that arrives far later than scheduled (or before the previous one)
// means the host slept or the clock jumped.
export function schedulingGap(lastTick: number, now: number, tickMs: number) {
  return now - lastTick > Math.max(30_000, tickMs * 5) || now < lastTick;
}

// Exposed for deterministic sleep/wake tests. Large scheduling gaps grant one
// grace window; old worker health is never promoted to a new observation.
export function wakeGraceUntil(lastTick: number, now: number, tickMs: number, graceMs: number, current: number) {
  return schedulingGap(lastTick, now, tickMs) ? Math.max(current, now + graceMs) : current;
}

export async function runSupervisor(o: SupervisorOptions): Promise<void> {
  const tickMs = o.tickMs ?? 1_000;
  const deadlineMs = o.deadlineMs ?? 330_000;
  const stopGraceMs = o.stopGraceMs ?? 10_000;
  const wakeGraceMs = o.wakeGraceMs ?? 120_000;
  const stableMs = o.stableMs ?? 60_000;
  const retryDelays = o.retryDelays ?? [3_000, 15_000, 60_000];
  const networkRetryDelays = o.networkRetryDelays ?? [15_000, 30_000, 60_000, 120_000, 300_000];
  const output = `${o.healthFile}.supervision.json`;
  const read = async (file: string): Promise<any> => {
    try { return JSON.parse(await fs.readFile(file, "utf8")); } catch { return null; }
  };
  const prior = await read(output);
  let attempts = prior?.brainId === o.brainId ? Math.min(retryDelays.length, Number(prior.attempts) || 0) : 0;
  let state = prior?.brainId === o.brainId && prior.state === "needs_attention" ? "needs_attention" : "starting";
  let attentionId: string | null = state === "needs_attention" ? prior.attentionId : null;
  let reason = state === "needs_attention" ? prior.reason : "startup";
  let child: ChildProcess | null = null;
  let startedAt = 0, lastCompletion = 0, lastTick = Date.now(), graceUntil = 0, nextStart = Date.now();
  let stableSince = 0, stopAt = 0, shuttingDown = false, ticking = false, networkWaits = 0, lastWakeAt = 0;
  let oneDriveLaunchAttempted = prior?.brainId === o.brainId && prior.oneDriveLaunchAttempted === true;
  let checkingOneDrive = false;
  let lastStage: string | null = null, lastSuccessAt: string | null = prior?.lastSuccessAt ?? null;
  const history: any[] = prior?.brainId === o.brainId && Array.isArray(prior.history) ? prior.history.slice(-29) : [];
  let writing = false;
  const event = (kind: string) => {
    history.push({ at: new Date().toISOString(), kind, attempt: attempts, stage: lastStage });
    if (history.length > 30) history.shift();
  };
  const publish = async () => {
    if (writing) return;
    writing = true;
    try {
      await fs.mkdir(path.dirname(output), { recursive: true });
      const value = { version: 1, brainId: o.brainId, supervisorPid: process.pid,
        workerPid: child?.pid ?? null, checkedAt: new Date().toISOString(), state, reason,
        attempts, maxRestarts: retryDelays.length, attentionId, lastStage, lastSuccessAt,
        oneDriveLaunchAttempted,
        nextRetryAt: state === "backoff" && Number.isFinite(nextStart) ? new Date(nextStart).toISOString() : null, history };
      const tmp = `${output}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
      await fs.rename(tmp, output);
    } catch { /* Diagnostics must never block stopping a stuck worker. */ }
    finally { writing = false; }
  };
  const needsAttention = (why: string) => {
    state = "needs_attention"; reason = why;
    attentionId = `${process.pid}-${Date.now()}`;
    event("needs_attention"); void publish();
  };
  const failed = (why: string) => {
    stableSince = 0;
    if (attempts >= retryDelays.length) return needsAttention(why);
    const delay = retryDelays[attempts++];
    nextStart = Date.now() + delay;
    state = "backoff"; reason = why; event("retry_scheduled"); void publish();
  };
  const reopenOneDriveIfClosed = async () => {
    if (!o.oneDrive || checkingOneDrive || oneDriveLaunchAttempted) return;
    checkingOneDrive = true;
    try {
      if (await o.oneDrive.isRunning() || shuttingDown || state !== "backoff" ||
          reason !== "onedrive_unavailable") return;
      oneDriveLaunchAttempted = true;
      event("onedrive_launch_requested");
      await publish();
      if (!shuttingDown && state === "backoff" && reason === "onedrive_unavailable") {
        await o.oneDrive.open();
      }
    } catch {
      event(oneDriveLaunchAttempted ? "onedrive_launch_failed" : "onedrive_process_check_failed");
    } finally {
      checkingOneDrive = false;
      await publish();
    }
  };
  // Paced indefinitely without consuming the fault budget; a persistent
  // resolution failure still escalates through the doctor's sync_health check.
  // "sleep": the worker's lifetime spanned a host sleep/wake. Its cycle timer
  // counts time asleep, so a deadline on wake (or a dead socket afterwards)
  // is not evidence of a hang. Power Nap DarkWakes recur every ~15 minutes
  // and never last the minute needed to reset the budget, so counting these
  // as faults parked sync in needs_attention overnight.
  const waits = {
    onedrive: ["onedrive_unavailable", "onedrive_wait"],
    network: ["network_unavailable", "network_wait"],
    sleep: ["sleep_interrupted", "sleep_wait"],
  } as const;
  const dependencyWait = (kind: keyof typeof waits) => {
    stableSince = 0;
    nextStart = Date.now() + networkRetryDelays[Math.min(networkWaits++, networkRetryDelays.length - 1)];
    state = "backoff";
    reason = waits[kind][0];
    event(waits[kind][1]);
    void publish();
    if (kind === "onedrive") void reopenOneDriveIfClosed();
  };
  const alive = (pid: number) => {
    try { process.kill(pid, 0); return true; } catch (e: any) { return e.code !== "ESRCH"; }
  };
  const start = async () => {
    // Never displace or adopt an unknown lock owner (including an orphan).
    const lock = await read(o.lockFile);
    if (Number.isInteger(lock?.pid) && lock.pid > 0 && alive(lock.pid)) {
      needsAttention("existing_worker"); return;
    }
    if (shuttingDown) return;
    startedAt = lastCompletion = Date.now(); stableSince = 0; lastStage = "sync.starting";
    state = "starting"; reason = "awaiting_progress";
    const workerStartedAt = startedAt;
    const worker = spawn(process.execPath, o.worker, { stdio: "inherit", env: process.env });
    child = worker;
    event("worker_started");
    worker.once("error", () => { reason = "launch_failed"; });
    worker.once("close", (code, signal) => {
      if (child !== worker) return;
      child = null;
      event("worker_exited");
      if (shuttingDown) return;
      // The exit can arrive before the first post-wake tick records the gap.
      const slept = lastWakeAt >= workerStartedAt || schedulingGap(lastTick, Date.now(), tickMs);
      if (state === "stopping" && reason === "progress_timeout" && slept) { dependencyWait("sleep"); return; }
      if (state === "stopping" || signal || code === 0) {
        failed(state === "stopping" ? reason : signal ? "worker_signal" : "unexpected_exit"); return;
      }
      // Hold replacement until the worker's final health report is classified.
      state = "backoff"; nextStart = Infinity;
      void read(o.healthFile).then((health) => {
        if (shuttingDown || child) return;
        const workerError = health?.pid === worker.pid && health.brainId === o.brainId && health.status === "error";
        const oneDrive = workerError && health.errorSource === "onedrive" && health.errorCode === "ETIMEDOUT";
        const network = workerError &&
          health.reason !== "sync_cycle_timeout" && (health.networkRetryable === true ||
            (health.networkRetryable == null && retryableConnectionCode({
              message: health.error, code: health.errorCode,
            }) !== null));
        if (oneDrive || network) dependencyWait(oneDrive ? "onedrive" : "network");
        // Health may be missing if the timeout's one-second exit fallback won.
        else if (slept) dependencyWait("sleep");
        else failed("worker_error");
      });
    });
    void publish();
  };
  const stop = (why: string) => {
    if (!child || state === "stopping") return;
    state = "stopping"; reason = why; stopAt = Date.now();
    event("stop_requested"); child.kill("SIGTERM"); void publish();
  };
  const onWake = () => {
    lastWakeAt = Date.now(); graceUntil = lastWakeAt + wakeGraceMs; stableSince = 0; event("wake_grace");
  };
  const onRetry = () => {
    if (state !== "needs_attention") return;
    attempts = 0; attentionId = null; state = "backoff"; nextStart = Date.now();
    reason = "operator_retry"; event("operator_retry"); void publish();
  };
  const shutdown = () => { shuttingDown = true; if (child) stop("supervisor_shutdown"); };
  process.on("SIGTERM", shutdown); process.on("SIGINT", shutdown);
  process.on("SIGUSR1", onRetry); process.on("SIGUSR2", onWake);
  // Enforcement precedes asynchronous disk reads so a stalled observation write
  // or read cannot disable the independent deadline or forced termination.
  const tick = () => {
    const now = Date.now();
    if (schedulingGap(lastTick, now, tickMs)) lastWakeAt = now;
    graceUntil = wakeGraceUntil(lastTick, now, tickMs, wakeGraceMs, graceUntil); lastTick = now;
    if (child && state === "stopping" && now - stopAt >= stopGraceMs) {
      child.kill("SIGKILL"); // The close event, not this signal, permits replacement.
    } else if (child && now >= graceUntil && now - lastCompletion >= deadlineMs) {
      stop("progress_timeout");
    }
    if (shuttingDown && !child) { finish(); return; }
    if (ticking) return;
    ticking = true;
    void (async () => {
      if (!shuttingDown && !child && state !== "needs_attention" && now >= nextStart) await start();
      const worker = child;
      if (worker && state !== "stopping") {
        const health = await read(o.healthFile);
        const progress = await read(`${o.healthFile}.progress.json`);
        if (child !== worker || state === "stopping") return;
        if (progress?.pid === worker.pid && /^[a-z_]+\.[a-z_]+$/.test(progress.stage || "")) lastStage = progress.stage;
        const completed = Date.parse(health?.checkedAt);
        if (health?.pid === worker.pid && health.brainId === o.brainId && completed >= startedAt && completed <= Date.now() &&
            ["ok", "warn"].includes(health.status)) {
          const advanced = completed > lastCompletion;
          if (advanced) lastCompletion = completed;
          lastSuccessAt = health.checkedAt;
          oneDriveLaunchAttempted = false;
          if (!stableSince) { stableSince = completed; event("progress_restored"); }
          if (advanced && completed - stableSince >= stableMs && Date.now() - completed < Math.min(deadlineMs, 120_000)) {
            if (attempts) event("recovered");
            attempts = 0; networkWaits = 0;
          }
          state = "running"; reason = "progress_current";
        } else stableSince = 0;
      }
      await publish();
    })().finally(() => { ticking = false; });
  };
  let finish!: () => void;
  await new Promise<void>((resolve) => {
    const timer = setInterval(tick, tickMs);
    finish = () => { clearInterval(timer); resolve(); };
    tick();
  });
  process.off("SIGTERM", shutdown); process.off("SIGINT", shutdown);
  process.off("SIGUSR1", onRetry); process.off("SIGUSR2", onWake);
  if (state !== "needs_attention") { state = "stopped"; reason = "supervisor_shutdown"; }
  await publish();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const healthFile = process.env.BRAIN_SYNC_HEALTH_FILE;
  const stateFile = process.env.BRAIN_SYNC_STATE_FILE;
  const brainId = process.env.BRAIN_ID;
  if (!brainId || !healthFile || !stateFile || !process.argv[2]) throw new Error("Supervisor requires an explicit Brain profile and worker path");
  const cycleMs = Math.min(2_147_400_000, Math.max(1, Number(process.env.BRAIN_SYNC_CYCLE_TIMEOUT_MS) || 300_000));
  const oneDrive = process.platform === "darwin" && process.env.BRAIN_SYNC_SUPERVISOR === "menubar" &&
    process.env.BRAIN_SYNC_LOCAL_EDIT_SURFACE === "sharepoint" && process.getuid
    ? macOneDriveRecovery(process.getuid())
    : undefined;
  await runSupervisor({ brainId, healthFile, lockFile: process.env.BRAIN_SYNC_LOCK_FILE || `${stateFile}.lock`,
    worker: process.argv.slice(2), deadlineMs: cycleMs + 30_000, oneDrive });
}
