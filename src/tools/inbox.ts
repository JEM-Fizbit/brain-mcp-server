import { registerBrainTool } from "../services/tool-telemetry.js";
import { assertOperationSupported, describeCapabilities, capabilityFailure } from "../services/capabilities.js";
import { activeBrainStore } from "../services/active-brain-store.js";
import { McpServer } from "@modelcontextprotocol/server";
import { ScanInboxSchema } from "../schemas/tools.js";
import { scanInbox } from "../services/inbox.js";
import { resolveToolBrain } from "../services/request-context.js";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function registerInboxTools(server: McpServer): void {
  registerBrainTool(
    server,
    "brain_scan_inbox",
    {
      description: "List files pending in a filesystem-backed Brain inbox. Hosted Postgres deployments use their documented operator ingestion workflow. Returns filenames, sizes, and dates when an inbox is available.",
      inputSchema: ScanInboxSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ brain_id }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertOperationSupported(ctx.brain, ctx.role, activeBrainStore().capabilities, "brain_scan_inbox");

        const files = await scanInbox(ctx.brainId);
        const observation = { state: "observed", count: files.length, observed_at: new Date().toISOString() };

        if (files.length === 0) {
          const instructions = "Inbox is empty. Drop files into the inbox/ folder (sibling to brain/) for processing.";
          return {
            structuredContent: { observation, files, instructions },
            content: [{ type: "text", text: instructions }],
          };
        }

        const rows = files.map(
          (f) =>
            `| ${f.name} | ${formatSize(f.size)} | ${f.modified.toISOString().split("T")[0]} |`
        );

        const instructions = [
          "### Processing instructions",
          "For each file:",
          "1. Read the per-Brain operations guide named by `brain_load_context`",
          "2. Inspect/extract the source with an appropriate filesystem or document tool",
          "3. Call `brain_ingest` with `dry_run=true` when an inventory/analysis plan is useful",
          "4. Read and update the relevant Brain files",
          "5. Move the source and reviewed markdown companion to `sources/{category}/`",
          "6. Call `brain_ingest_complete` to record provenance and clean up the inbox copy",
          "7. Run `brain_lint` after the coordinated update",
        ].join("\n");

        const text = [
          `## Brain Inbox: ${files.length} file(s) pending`,
          "",
          "| File | Size | Modified |",
          "|------|------|----------|",
          ...rows,
          "",
          instructions,
        ].join("\n");
        return { content: [{ type: "text", text }], structuredContent: { observation, files, instructions } };
      } catch (error) {
        return capabilityFailure(error);
      }
    }
  );
}
