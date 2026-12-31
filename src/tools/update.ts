import { registerBrainTool } from "../services/tool-telemetry.js";
import { McpServer } from "@modelcontextprotocol/server";
import {
  UpdateFileSchema,
  CommitSchema,
  DeleteFileSchema,
  RenameFileSchema,
  RestoreFileSchema,
} from "../schemas/tools.js";
import {
  autoSyncMessage,
  maybeAutoSync,
} from "../services/auto-sync.js";
import * as git from "../services/git.js";
import {
  activeBrainStore,
  revisionStoreModeEnabled,
} from "../services/active-brain-store.js";
import {
  authorIdentity,
  revisionActor,
  resolveToolBrain,
} from "../services/request-context.js";
import { policyFailure } from "../services/write-policy.js";
import { assertToolRole } from "../services/tool-authority.js";
import {
  countInboundLinkers,
  rewriteLinksAfterRename,
} from "../services/link-maintenance.js";

export function registerUpdateTools(server: McpServer): void {
  registerBrainTool(
    server,
    "brain_update_file",
    {
      description: "Update curated durable Brain knowledge; route drafts, tasks and temporary material to Capture/project home. Source-backed corrections remain automatic with write_context evidence and a readable retrospective log; no per-fact human approval. For replace, pass expected_revision from brain_read_file (or 'new' for creation); stale or missing reviewed revisions are refused. External sources/, inbox/, and .brain-sync/ paths are reserved for their dedicated workflows. Hosted revisions do not require Git. Filesystem fallback uses its configured operator workflow.",
      inputSchema: UpdateFileSchema,
    },
    async ({ brain_id, filename, content, mode, old_content, expected_revision, write_context }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertToolRole(ctx, "brain_update_file");
        if (mode === "replace" && !expected_revision) {
          throw new Error("expected_revision is required for replace; use the revision_id from brain_read_file, or 'new' for creation.");
        }
        const result = await activeBrainStore().writeFile(
          ctx.brainId,
          filename,
          content,
          mode,
          old_content,
          revisionActor(ctx),
          ctx.role,
          expected_revision === "new" ? null : expected_revision,
          write_context
        );
        const sync = revisionStoreModeEnabled()
          ? ""
          : await maybeAutoSync(
              ctx.brainId,
              autoSyncMessage("UPDATE", filename),
              authorIdentity(ctx)
            );
        return { content: [{ type: "text", text: result + sync }] };
      } catch (error) {
        return {
          ...policyFailure(error),
        };
      }
    }
  );

  registerBrainTool(
    server,
    "brain_delete_file",
    {
      description: "Delete a Brain file. Soft-delete — recoverable via brain_restore_file. Refuses the structural files 00_loader.md and NOW.md. Inbound [[wikilinks]] to the file will dangle after deletion.",
      inputSchema: DeleteFileSchema,
    },
    async ({ brain_id, filename }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertToolRole(ctx, "brain_delete_file");
        const store = activeBrainStore();
        const linkers = await countInboundLinkers(store, ctx.brainId, filename);
        const result = await store.deleteFile(
          ctx.brainId,
          filename,
          revisionActor(ctx)
        );
        const warn = linkers.length
          ? ` ⚠️ ${linkers.length} file(s) still link to ${filename}; those links now dangle${
              linkers.length <= 5 ? ` (${linkers.join(", ")})` : ""
            }. Restore with brain_restore_file if unintended.`
          : "";
        const sync = revisionStoreModeEnabled()
          ? ""
          : await maybeAutoSync(
              ctx.brainId,
              autoSyncMessage("DELETE", filename),
              authorIdentity(ctx)
            );
        return { content: [{ type: "text", text: result + warn + sync }] };
      } catch (error) {
        return { content: [{ type: "text", text: String(error) }], isError: true };
      }
    }
  );

  registerBrainTool(
    server,
    "brain_rename_file",
    {
      description: "Rename/move a Brain file (atomic: creates the new path, tombstones the old). Refuses to rename 00_loader.md or NOW.md, or to overwrite a live target. Inbound [[wikilinks]] are updated where unambiguous.",
      inputSchema: RenameFileSchema,
    },
    async ({ brain_id, from, to }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertToolRole(ctx, "brain_rename_file");
        const store = activeBrainStore();
        const result = await store.renameFile(
          ctx.brainId,
          from,
          to,
          revisionActor(ctx),
          ctx.role
        );
        const rewrite = await rewriteLinksAfterRename(
          store,
          ctx.brainId,
          from,
          to,
          revisionActor(ctx),
          ctx.role
        );
        const linkNote = rewrite.updated
          ? ` Updated ${rewrite.updated} inbound link(s).`
          : "";
        const ambigNote = rewrite.ambiguous
          ? ` Some [[basename]] links were ambiguous (name shared by another file) and left unchanged — review manually.`
          : "";
        const protectedNote = rewrite.protectedSkipped.length
          ? ` ${rewrite.protectedSkipped.join(", ")} contains inbound links but requires owner/admin review; no structural file was auto-edited.`
          : "";
        const sync = revisionStoreModeEnabled()
          ? ""
          : await maybeAutoSync(
              ctx.brainId,
              autoSyncMessage("UPDATE", `${from} -> ${to}`),
              authorIdentity(ctx)
            );
        return {
          content: [{ type: "text", text: result + linkNote + ambigNote + protectedNote + sync }],
        };
      } catch (error) {
        return { content: [{ type: "text", text: String(error) }], isError: true };
      }
    }
  );

  registerBrainTool(
    server,
    "brain_restore_file",
    {
      description: "Restore a previously-deleted Brain file to its last content (hosted Brain only).",
      inputSchema: RestoreFileSchema,
    },
    async ({ brain_id, filename }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertToolRole(ctx, "brain_restore_file");
        const result = await activeBrainStore().restoreFile(
          ctx.brainId,
          filename,
          revisionActor(ctx),
          ctx.role
        );
        const sync = revisionStoreModeEnabled()
          ? ""
          : await maybeAutoSync(
              ctx.brainId,
              autoSyncMessage("UPDATE", filename),
              authorIdentity(ctx)
            );
        return { content: [{ type: "text", text: result + sync }] };
      } catch (error) {
        return { content: [{ type: "text", text: String(error) }], isError: true };
      }
    }
  );

  registerBrainTool(
    server,
    "brain_commit",
    {
      description: "Commit current Brain changes to git, with an optional push to remote.",
      inputSchema: CommitSchema,
    },
    async ({ brain_id, message, push }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        assertToolRole(ctx, "brain_commit");
        const result = revisionStoreModeEnabled()
          ? (
              await activeBrainStore().commit(
                ctx.brainId,
                message,
                authorIdentity(ctx),
                push
              )
            ).message
          : await git.commit(message, push, ctx.brainId, authorIdentity(ctx));
        return { content: [{ type: "text", text: result }] };
      } catch (error) {
        return {
          ...policyFailure(error),
        };
      }
    }
  );
}
