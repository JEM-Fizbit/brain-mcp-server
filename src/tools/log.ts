import { registerBrainTool } from "../services/tool-telemetry.js";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/server";
import { LogSchema, ReadLogSchema } from "../schemas/tools.js";
import {
  autoSyncMessage,
  maybeAutoSync,
} from "../services/auto-sync.js";
import * as log from "../services/log.js";
import {
  activeBrainStore,
  revisionStoreModeEnabled,
} from "../services/active-brain-store.js";
import { authorIdentity, revisionActor, resolveToolBrain } from "../services/request-context.js";
import { assertToolRole } from "../services/tool-authority.js";

export function registerLogTools(server: McpServer): void {
  registerBrainTool(
    server,
    "brain_read_change",
    {
      description: "Read the exact retained before/after text, source evidence and verification result for a Brain change. Read-only; manual review is optional.",
      inputSchema: z.object({brain_id:z.string().optional(),revision_id:z.string().min(1).max(160)}),
      annotations: {readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
    },
    async ({brain_id,revision_id},extra)=>{
      try {const ctx=await resolveToolBrain(brain_id,extra);assertToolRole(ctx,"brain_read_change");
        return {content:[{type:"text" as const,text:await activeBrainStore().readChange(ctx.brainId,revision_id)}]};
      } catch(error) {return {content:[{type:"text" as const,text:String(error)}],isError:true};}
    });
  registerBrainTool(
    server,
    "brain_log",
    {
      description: "Append a concise operation/check receipt to the Brain change log. Source-backed updates already create their own automatic records; do not duplicate them or paste chats, documents, task inventories or diagnostic dumps here.",
      inputSchema: LogSchema,
    },
    async ({ brain_id, opType, filesTouched, summary }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertToolRole(ctx, "brain_log");
        const result = revisionStoreModeEnabled()
          ? await activeBrainStore().appendLog(
              ctx.brainId,
              opType,
              filesTouched,
              summary,
              revisionActor(ctx)
            )
          : await log.appendLog(opType, filesTouched, summary, ctx.brainId);
        const sync = revisionStoreModeEnabled()
          ? ""
          : await maybeAutoSync(
              ctx.brainId,
              autoSyncMessage("LOG", summary),
              authorIdentity(ctx)
            );
        return { content: [{ type: "text", text: result + sync }] };
      } catch (error) {
        return {
          content: [{ type: "text", text: String(error) }],
          isError: true,
        };
      }
    }
  );

  registerBrainTool(
    server,
    "brain_read_log",
    {
      description: "Read entries from the newest-first Brain change log. Use limit and offset to page through older entries.",
      inputSchema: ReadLogSchema,
    },
    async ({ brain_id, limit, offset }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        const result = await activeBrainStore().readLog(
          ctx.brainId,
          limit,
          offset
        );
        return { content: [{ type: "text", text: result }] };
      } catch (error) {
        return {
          content: [{ type: "text", text: String(error) }],
          isError: true,
        };
      }
    }
  );
}
