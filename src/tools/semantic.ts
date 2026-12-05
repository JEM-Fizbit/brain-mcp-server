import { assertOperationSupported, capabilityFailure } from "../services/capabilities.js";
import { activeBrainStore } from "../services/active-brain-store.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SemanticIndexSchema, SemanticSearchSchema } from "../schemas/tools.js";
import { resolveToolBrain } from "../services/request-context.js";
import { assertToolRole } from "../services/tool-authority.js";
import { activeSemantic } from "../semantic/active.js";

export function registerSemanticTools(server: McpServer): void {
  server.tool(
    "brain_semantic_index",
    "Reconcile the hosted semantic index for one Brain now: embed changed Brain files and source texts, drop rows for deleted ones, and report coverage. The index also reconciles in the background, so this is only needed after a bulk change.",
    SemanticIndexSchema.shape,
    async ({ brain_id }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertToolRole(ctx, "brain_semantic_index");
        assertOperationSupported(ctx.brain, ctx.role, activeBrainStore().capabilities, "brain_semantic_index");
        const semantic = activeSemantic(ctx.brain)!;
        const reconcile = await semantic.index.reconcile(ctx.brainId);
        const status = await semantic.index.status(ctx.brainId);
        return { content: [{ type: "text", text: JSON.stringify({ reconcile, status }, null, 2) }] };
      } catch (error) {
        return capabilityFailure(error);
      }
    }
  );

  server.tool(
    "brain_semantic_search",
    "Meaning-based search across this Brain's files and source texts: finds passages that answer a natural-language question even when they use different words. Read-only. brain_search already fuses these matches with keyword results; use this tool to see semantic matches alone with their passages.",
    SemanticSearchSchema.shape,
    { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    async ({ brain_id, query, top_k }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertOperationSupported(ctx.brain, ctx.role, activeBrainStore().capabilities, "brain_semantic_search");
        const { index } = activeSemantic(ctx.brain)!;
        const vector = await index.embedQuery(query);
        const results = await index.excerpt(vector, await index.search(ctx.brainId, query, { topK: top_k, scopes: ["brain", "sources"], vector }));
        if (results.length === 0) {
          return { content: [{ type: "text", text: `No semantic matches found for "${query}". The index may still be building; brain_search also has keyword results.` }] };
        }
        const text = results
          .map((result, index) => [
            `## ${index + 1}. ${result.filename}:${result.lineNumber}${result.heading ? ` (${result.heading})` : ""}`,
            `Score: ${result.score.toFixed(4)}`,
            "",
            result.text,
            ...(result.omittedPassages
              ? ["", `(${result.omittedPassages} less related passage${result.omittedPassages === 1 ? "" : "s"} omitted; read the file for the full section)`]
              : []),
          ].join("\n"))
          .join("\n\n---\n\n");
        return { content: [{ type: "text", text }] };
      } catch (error) {
        return capabilityFailure(error);
      }
    }
  );
}
