import { performance } from "node:perf_hooks";
import pg from "pg";
import type { CallToolResult, McpServer, ToolAnnotations } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { ToolExtra } from "./request-context.js";
import { revisionStoreProvider } from "./active-brain-store.js";
import { attachPoolErrorLogger } from "./pg-pool.js";
import { resolveToolBrain } from "./request-context.js";
import {
  createOperationTelemetryContext,
  runWithOperationTelemetry,
  summarizeOperationTelemetry,
  type DbTelemetrySummary,
} from "./operation-telemetry.js";

const { Pool } = pg;

export const HOSTED_MCP_LATENCY_EVENT_TYPE = "hosted_mcp_latency";

let poolCache:
  | {
      key: string;
      pool: pg.Pool;
    }
  | undefined;

function telemetryEnabled(): boolean {
  return (
    process.env.TRANSPORT === "http" &&
    revisionStoreProvider() === "postgres" &&
    Boolean(process.env.BRAIN_REVISION_DATABASE_URL) &&
    process.env.BRAIN_HOSTED_MCP_LATENCY_DB_WRITE !== "0"
  );
}

function telemetryPool(): pg.Pool | null {
  const connectionString = process.env.BRAIN_REVISION_DATABASE_URL;
  if (!connectionString) return null;
  if (poolCache?.key === connectionString) return poolCache.pool;
  poolCache?.pool.end().catch(() => undefined);
  poolCache = {
    key: connectionString,
    pool: attachPoolErrorLogger(
      new Pool({
        connectionString,
        allowExitOnIdle: true,
        connectionTimeoutMillis: 3000,
        max: 2,
        query_timeout: 3000,
        statement_timeout: 3000,
      }),
      "tool_telemetry"
    ),
  };
  return poolCache.pool;
}

export async function closeToolTelemetryForTests(): Promise<void> {
  const pool = poolCache?.pool;
  poolCache = undefined;
  await pool?.end().catch(() => undefined);
}

export function classifyToolOperation(toolName: string, args: unknown): string {
  if (toolName === "brain_prepare_ingest" || toolName === "brain_source_status") return "read";
  if (toolName.startsWith("brain_source_")) return "write";
  if (
    toolName === "brain_update_file" ||
    toolName === "brain_resolve_conflict" ||
    toolName === "brain_commit" ||
    toolName === "brain_log" ||
    toolName === "brain_ingest_complete" ||
    toolName === "brain_semantic_index" ||
    toolName === "brain_lint"
  ) {
    return "write";
  }
  if (toolName === "brain_ingest") {
    return args && typeof args === "object" && (args as { dry_run?: unknown }).dry_run === false
      ? "write"
      : "operation";
  }
  if (/_(read|load|list|search|status|describe|scan)/.test(toolName)) return "read";
  return "operation";
}

function safeString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function safeFilename(value: unknown): string | null {
  const filename = safeString(value);
  if (!filename) return null;
  if (!filename.endsWith(".md")) return null;
  if (filename.startsWith("/") || filename.includes("..")) return null;
  return filename;
}

export function targetForToolOperation(toolName: string, args: unknown): string | null {
  if (!args || typeof args !== "object") return toolName;
  const input = args as Record<string, unknown>;
  return (
    safeFilename(input.filename) ||
    safeString(input.conflict_id) ||
    safeString(input.category) ||
    safeString(input.scope) ||
    safeString(input.brain_id) ||
    (typeof input.query === "string" ? "query" : null) ||
    (typeof input.source_label === "string" ? "source_label" : null) ||
    toolName
  );
}

function filenameForToolOperation(args: unknown): string | null {
  return args && typeof args === "object"
    ? safeFilename((args as Record<string, unknown>).filename)
    : null;
}

function toolReturnedError(result: unknown): result is CallToolResult & { isError: true } {
  return Boolean(result && typeof result === "object" && (result as CallToolResult).isError);
}

async function telemetryBrainId(args: unknown, extra: ToolExtra): Promise<string | null> {
  try {
    const input = args && typeof args === "object" ? (args as { brain_id?: unknown }) : {};
    const requestedBrainId = typeof input.brain_id === "string" ? input.brain_id : undefined;
    const ctx = await resolveToolBrain(requestedBrainId, extra);
    return ctx.brainId;
  } catch {
    return null;
  }
}

async function recordToolLatency(input: {
  toolName: string;
  args: unknown;
  extra: ToolExtra;
  durationMs: number;
  ok: boolean;
  error?: string | null;
  dbTelemetry?: DbTelemetrySummary;
}): Promise<void> {
  if (!telemetryEnabled()) return;
  const pool = telemetryPool();
  if (!pool) return;
  const brainId = await telemetryBrainId(input.args, input.extra);
  if (!brainId) return;

  const kind = classifyToolOperation(input.toolName, input.args);
  const target = targetForToolOperation(input.toolName, input.args);
  const metadata = {
    version: 5,
    source: "hosted_mcp_server",
    timingLayer: "server_tool",
    durationType: "server_tool_handler",
    name: input.toolName,
    kind,
    target,
    ok: input.ok,
    error: input.error || null,
    db: input.dbTelemetry || null,
  };

  try {
    await pool.query(
      `
        insert into brain.sync_events (
          brain_id,
          event_type,
          filename,
          duration_ms,
          metadata,
          created_at
        )
        values ($1, $2, $3, $4, $5::jsonb, now())
      `,
      [
        brainId,
        HOSTED_MCP_LATENCY_EVENT_TYPE,
        filenameForToolOperation(input.args),
        Math.max(0, Number(input.durationMs.toFixed(3))),
        JSON.stringify(metadata),
      ]
    );
  } catch {
    console.warn("[tool-telemetry] Could not record hosted MCP latency");
  }
}

function recordToolLatencyBestEffort(input: {
  toolName: string;
  args: unknown;
  extra: ToolExtra;
  durationMs: number;
  ok: boolean;
  error?: string | null;
  dbTelemetry?: DbTelemetrySummary;
}): Promise<void> | void {
  const write = recordToolLatency(input);
  if (process.env.BRAIN_HOSTED_MCP_LATENCY_AWAIT_DB_WRITE === "1") return write;
  write.catch(() => undefined);
  return undefined;
}

/** Register once for both transports. Pass only the SDK's verified HTTP
 * context to application code and use the same identity for timing. */
export function registerBrainTool<Shape extends z.ZodRawShape>(
  server: McpServer,
  toolName: string,
  config: { description: string; inputSchema: z.ZodObject<Shape>; annotations?: ToolAnnotations },
  callback: (args: z.output<z.ZodObject<Shape>>, extra: ToolExtra) => Promise<CallToolResult>,
): void {
  // Zod 4 describes stripped fields as allowed on input. Keep the v1
  // discovery contract for clients while retaining strip-on-parse behaviour.
  const inputSchema = Object.keys(config.inputSchema.shape).length
    ? config.inputSchema.meta({ additionalProperties: false })
    : config.inputSchema;
  server.registerTool(toolName, { ...config, inputSchema }, async (args, context) => {
    const extra = context.http;
    const startedAt = performance.now();
    const telemetryContext = createOperationTelemetryContext();
    let result: CallToolResult | undefined;
    let threw = false;

    try {
      result = await runWithOperationTelemetry(telemetryContext, () =>
        callback(args, extra)
      );
      return result;
    } catch (error) {
      threw = true;
      throw error;
    } finally {
      const isErrorResult = toolReturnedError(result);
      const operationTelemetry = summarizeOperationTelemetry(telemetryContext);
      const maybeWrite = recordToolLatencyBestEffort({
        toolName,
        args,
        extra,
        durationMs: performance.now() - startedAt,
        ok: !threw && !isErrorResult,
        error: threw ? "tool_handler_threw" : isErrorResult ? "tool_returned_error" : null,
        dbTelemetry: operationTelemetry.db,
      });
      if (maybeWrite) await maybeWrite;
    }
  });
}
