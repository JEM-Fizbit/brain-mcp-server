import { registerBrainTool } from "../services/tool-telemetry.js";
import { writePolicyForBrain } from "../services/write-policy-runtime.js";
import { hostedIngestionAvailable } from "../ingestion/hosted-config.js";
import { assertOperationSupported, describeCapabilities, capabilityFailure } from "../services/capabilities.js";
import { activeBrainStore } from "../services/active-brain-store.js";
import { McpServer } from "@modelcontextprotocol/server";
import {
  IngestSchema,
  IngestCompleteSchema,
  PrepareIngestSchema,
} from "../schemas/tools.js";
import {
  autoSyncEnabled,
  autoSyncMessage,
  maybeAutoSync,
} from "../services/auto-sync.js";
import {
  analyzeForIngest,
  assertConfiguredSourceCategory,
  resolveSourceContent,
  saveSource,
  recordIngest,
  deleteInboxFile,
} from "../services/ingest.js";
import { sourceCategoriesForBrain } from "../services/registry.js";
import { authorIdentity, resolveToolBrain } from "../services/request-context.js";
import { assertToolRole } from "../services/tool-authority.js";

export function registerIngestTools(server: McpServer): void {
  registerBrainTool(
    server,
    "brain_prepare_ingest",
    {
      description: "Read-only ingestion preflight. Call this before any source or Brain-content write. It reports the selected Brain's backend, exact source categories, current file inventory, supported operations, and the authoritative completion/verification path.",
      inputSchema: PrepareIngestSchema,
      annotations: {
      title: "Prepare Brain ingestion",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    },
    async ({ brain_id, source_label }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        ctx.brain = {...ctx.brain,write_policy:await writePolicyForBrain(ctx.brainId)};
        const analysis = await analyzeForIngest(source_label, ctx.brain);
        const capabilities = describeCapabilities(ctx.brain, ctx.role, activeBrainStore().capabilities);
        const filesystem = capabilities.operations.brain_ingest.supported;
        const categories = sourceCategoriesForBrain(ctx.brain);
        const authoritativeWorkflow = filesystem
          ? "Authoritative workflow: this server can save source Markdown, record SOURCES.md provenance, append the Brain log, and clean its own inbox after reviewed Brain updates."
          : hostedIngestionAvailable(ctx.brain) ? "Authoritative workflow: this session can ingest directly with brain_source_prepare, brain_source_review and brain_source_apply. Preserve the selected original, review exact candidate changes, then apply under existing task authority and verify source and Brain read-back. Capture is optional for deferred or blocked handoffs. Local inbox cleanup remains separate; no Mac or Capture is required for hosted source ingestion."
          : "Authoritative workflow: use the selected Brain's local Monitor/operator workspace to preserve the source, update Postgres/Storage source metadata, and verify/clear the real inbox before Brain-content writes. Fly has no copy of that inbox or source tree. Return to hosted MCP only for reviewed Brain revision writes and revision-store logging; do not call the filesystem ingest mutation tools.";
        const preflightNotice = "This preflight made no writes and requires no content approval.";
        const capability = [
          `# Ingestion preflight: ${source_label}`,
          "",
          `- Brain: \`${ctx.brainId}\``,
          `- Backend: \`${ctx.brain.storage_backend}\``,
          `- Source categories: ${categories.map((item) => `\`${item}\``).join(", ")}`,
          `- Read-only analysis: supported`,
          `- Direct session source ingestion: ${hostedIngestionAvailable(ctx.brain) ? "supported (brain_source_prepare → brain_source_review → brain_source_apply)" : "not enabled; discover brain_describe for the available workflow"}`,
          `- Server source-path read/write: ${filesystem ? "supported" : "not supported"}`,
          `- Server inbox scan/cleanup: ${filesystem ? "supported" : "not supported"}`,
          `- \`brain_ingest_complete\`: ${filesystem ? "supported" : "not supported"}`,
          "",
          authoritativeWorkflow,
          "",
          preflightNotice,
          "",
          analysis.instructions,
        ].join("\n");
        return {
          content: [{ type: "text", text: capability }],
          structuredContent: {
            capabilities,
            source_categories: categories,
            files: analysis.files,
            file_count: analysis.fileCount,
            authoritative_workflow: authoritativeWorkflow,
            preflight_notice: preflightNotice,
            instructions: analysis.instructions,
          },
        };
      } catch (error) {
        return capabilityFailure(error);
      }
    }
  );

  registerBrainTool(
    server,
    "brain_ingest",
    {
      description: `Filesystem source-ingest mutation plus backward-compatible read-only analysis. Always call brain_prepare_ingest first. If preflight reports a Postgres backend, do not call this mutation path; use the selected Brain's operator source workflow before any Brain-content write.

LARGE DOCUMENTS (over 500 words or non-text files):
1. Follow brain_prepare_ingest and the per-Brain operations guide named by brain_load_context
2. Save a reviewed markdown conversion alongside it as .md
3. Call this tool with dry_run=true (no large content parameter) when an inventory/analysis plan is useful
4. Update Brain files, then call brain_ingest_complete with source paths and files touched

SHORT TEXT (under 500 words): Pass source_content directly with dry_run=false.

Use only a source category returned by brain_prepare_ingest for the selected Brain. Follow that Brain's operations guide for source authority, backlinks, output capture, and inbox cleanup.

NEVER pass large text, raw binary, base64, or hex as source_content.`,
      inputSchema: IngestSchema,
    },
    async ({ brain_id, source_content, source_path, source_label, category, dry_run }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertToolRole(ctx, "brain_ingest");
        assertConfiguredSourceCategory(category, ctx.brain);
        if (dry_run) {
          ctx.brain = {...ctx.brain,write_policy:await writePolicyForBrain(ctx.brainId)};
          const analysis = await analyzeForIngest(source_label, ctx.brain);

          // If content was provided, include it (short text only)
          const contentSection =
            source_content || source_path
              ? await (async () => {
                  if (source_path) assertOperationSupported(ctx.brain, ctx.role, activeBrainStore().capabilities, "brain_ingest", "source_path");
                  const content = await resolveSourceContent(
                    source_content,
                    source_path
                  );
                  return [
                    "",
                    "---",
                    "",
                    `## Source content (${content.length} chars):`,
                    "",
                    content,
                  ].join("\n");
                })()
              : "";

          return {
            content: [
              { type: "text", text: analysis.instructions + contentSection },
            ],
          };
        }

        // dry_run=false: save the source .md file
        assertOperationSupported(ctx.brain, ctx.role, activeBrainStore().capabilities, "brain_ingest");
        const content = await resolveSourceContent(source_content, source_path);
        const savedPath = await saveSource(
          content,
          source_label,
          category,
          ctx.brainId
        );
        const sync = await maybeAutoSync(
          ctx.brainId,
          autoSyncMessage("SOURCE", source_label),
          authorIdentity(ctx)
        );

        const result = [
          `Source saved: \`${savedPath}\``,
          sync.trim(),
          "",
          "Next steps:",
          "1. Use `brain_read_file` and `brain_update_file` to update Brain files",
          "2. Call `brain_ingest_complete` with the source details and list of Brain files touched",
          autoSyncEnabled()
            ? "3. Hosted auto-sync is enabled; each successful write reports its sync status."
            : "3. Call `brain_commit` to commit all changes",
        ].join("\n");

        return { content: [{ type: "text", text: result }] };
      } catch (error) {
        return capabilityFailure(error);
      }
    }
  );

  registerBrainTool(
    server,
    "brain_ingest_complete",
    {
      description: "Complete a filesystem-backed ingest after source custody and reviewed Brain updates. Always call brain_prepare_ingest first. Postgres-backed Brains complete source provenance and inbox cleanup through their operator workflow; hosted Brain revision logging remains available through brain_log.",
      inputSchema: IngestCompleteSchema,
    },
    async ({ brain_id, source_label, category, original_file, md_file, files_touched, inbox_file }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertToolRole(ctx, "brain_ingest_complete");
        assertConfiguredSourceCategory(category, ctx.brain);
        assertOperationSupported(ctx.brain, ctx.role, activeBrainStore().capabilities, "brain_ingest_complete");
        const result = await recordIngest(
          source_label,
          category,
          md_file,
          files_touched,
          original_file,
          ctx.brainId
        );

        // Clean up inbox file if provided
        let inboxResult = "";
        if (inbox_file) {
          inboxResult = await deleteInboxFile(inbox_file, ctx.brainId);
        }
        const sync = await maybeAutoSync(
          ctx.brainId,
          autoSyncMessage("INGEST", source_label),
          authorIdentity(ctx)
        );

        return { content: [{ type: "text", text: result + inboxResult + sync }] };
      } catch (error) {
        return capabilityFailure(error);
      }
    }
  );
}
