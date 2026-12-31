import { registerBrainTool } from "../services/tool-telemetry.js";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { BrainIdSchema } from "../schemas/tools.js";
import { activeBrainStore } from "../services/active-brain-store.js";
import { assertBrainVaultPath } from "../services/brain-path.js";
import { resolveToolBrain } from "../services/request-context.js";
import { isSafeRelativePath } from "../source-references/schema.js";

const key = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const request = BrainIdSchema.extend({
  filenames: z.array(z.string().max(255).regex(/\.md$/).refine(isSafeRelativePath)).min(1).max(20),
  changed: z.array(z.string().regex(key)).min(1).max(50)
});

type Claim = { id: string; file: string; line: number; uses: string[] };
type Page = { name: string; content: string; revision: string | null };

// Only explicit links. Do not guess dependency or authority from nearby text.
function historical(name: string) {
  return /^(?:archive\/)|(?:^|\/)(?:log|journal)(?:-\d{4}-\d{2})?\.md$/i.test(name);
}

export function traceClaims(input: Page[], changed: string[], skipped: string[] = []) {
  const pages = input.filter(page => !historical(page.name));
  const excluded_history = [...new Set([...skipped, ...input.filter(page => historical(page.name)).map(page => page.name)])];
  if (!pages.length) return { error: "Select at least one current file. Historical records are excluded.", excluded_history };
  const claims = new Map<string, Claim>();
  const malformed: string[] = [];
  for (const page of pages) {
    for (const [index, line] of page.content.split("\n").entries()) {
      if (!/\[(claim|uses):/i.test(line)) continue;
      const ids: string[] = [], uses: string[] = [];
      const remainder = line.replace(/\[(claim|uses):([^\]]*)\]/g, (_, kind, id) => {
        (kind === "claim" ? ids : uses).push(id);
        return "";
      });
      if (ids.length !== 1 || !key.test(ids[0]) || uses.some(id => !key.test(id)) ||
          claims.has(ids[0]) || /\[(claim|uses):/i.test(remainder)) {
        malformed.push(page.name + ":" + (index + 1));
        continue;
      }
      claims.set(ids[0], { id: ids[0], file: page.name, line: index + 1, uses });
      if (claims.size > 500 || uses.length > 30) throw Error("Narrow the trace.");
    }
  }
  if (malformed.length) return { error: "Ambiguous, duplicate or malformed claim markers", locations: malformed.slice(0, 20), excluded_history };
  const affected = new Set(changed);
  const rows = [...claims.values()];
  for (const id of affected) {
    for (const claim of rows) if (claim.uses.includes(id)) affected.add(claim.id);
  }
  const missing = [...new Set([...changed, ...rows.flatMap(row => row.uses)])].filter(id => !claims.has(id));
  return {
    excluded_history,
    checked: pages.map(({ name, revision }) => ({ name, revision })),
    unresolved_ids: missing,
    review: rows.filter(row => affected.has(row.id)),
    guidance: "Only explicit links in the selected files were checked. Read the cited lines and original passages. Search for unlinked conclusions. Compare remaining independent support and objections. Withdrawal is not approval. Refer material disputes to the decision owner. No conclusions changed."
  };
}

export function registerClaimTools(server: McpServer) {
  registerBrainTool(
    server,
    "brain_trace_claims",
    {
      description: "Read only. After comparing an original with its replacement or withdrawal, supply changed claim IDs and selected Brain Markdown filenames. Follows [claim:id] and repeated [uses:id] on the same line, including across files. IDs are lowercase letters, digits, dots, hyphens or underscores starting with a letter or digit. LOG, JOURNAL and archive files are reported in excluded_history and never traced. Select at least one current file. Returns review locations.",
      inputSchema: request,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ brain_id, filenames, changed }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        const pages: Page[] = [];
        const skipped: string[] = [];
        let size = 0;
        for (const name of new Set(filenames)) {
          assertBrainVaultPath(name);
          // Exclude before retrieval. Receipts quote both removed and added markers.
          if (historical(name)) {
            skipped.push(name);
            continue;
          }
          const snapshot = await activeBrainStore().readFileSnapshot(ctx.brainId, name);
          size += Buffer.byteLength(snapshot.content);
          if (size > 2 * 1024 * 1024) throw Error("Narrow the trace.");
          pages.push({ name, revision: snapshot.revisionId, content: snapshot.content });
        }
        const result = traceClaims(pages, changed, skipped);
        const text = JSON.stringify(result);
        if (text.length > 50000) throw Error("Narrow the trace.");
        return { content: [{ type: "text", text }], isError: "error" in result };
      } catch {
        return { isError: true, content: [{ type: "text", text: "Trace incomplete. Check access, selected files and size. No partial result." }] };
      }
    });
}
