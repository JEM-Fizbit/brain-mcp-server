import type { PgSemanticIndex, ReconcileResult } from "./store.js";

export interface IndexerState {
  running: boolean;
  lastRunAt: string | null;
  lastResult: ReconcileResult | null;
  lastError: string | null;
}

/**
 * Background reconcile: a periodic pass plus a short debounce after writes.
 * Single-flight, never blocks a write, and logs counts only (no text).
 */
export class SemanticIndexer {
  readonly state: IndexerState = { running: false, lastRunAt: null, lastResult: null, lastError: null };
  private timer: NodeJS.Timeout | null = null;
  private pending: NodeJS.Timeout | null = null;
  private again = false;

  constructor(
    private readonly index: PgSemanticIndex,
    private readonly brainId: string,
    private readonly intervalMs: number,
    private readonly log: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.run(), this.intervalMs);
    this.timer.unref();
    void this.run();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.pending) clearTimeout(this.pending);
    this.timer = this.pending = null;
  }

  /** Called after a write: index soon, coalescing bursts. */
  nudge(delayMs = 5_000): void {
    if (this.pending) return;
    this.pending = setTimeout(() => { this.pending = null; void this.run(); }, delayMs);
    this.pending.unref();
  }

  async run(): Promise<ReconcileResult | null> {
    if (this.state.running) { this.again = true; return null; }
    this.state.running = true;
    const started = Date.now();
    try {
      const result = await this.index.reconcile(this.brainId);
      this.state.lastResult = result;
      this.state.lastError = null;
      if (result.embeddedDocuments || result.removedDocuments || result.failed || result.retiredRows) {
        this.log(JSON.stringify({ event: "semantic_reconcile", brainId: this.brainId, ms: Date.now() - started, ...result }));
      }
      return result;
    } catch (error: any) {
      this.state.lastError = String(error?.message ?? error).slice(0, 200);
      this.log(JSON.stringify({ event: "semantic_reconcile_failed", brainId: this.brainId, ms: Date.now() - started, error: this.state.lastError }));
      return null;
    } finally {
      this.state.running = false;
      this.state.lastRunAt = new Date().toISOString();
      if (this.again) { this.again = false; this.nudge(1_000); }
    }
  }
}
