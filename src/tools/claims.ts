import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { BrainIdSchema } from "../schemas/tools.js";
import { activeBrainStore } from "../services/active-brain-store.js";
import { assertBrainVaultPath } from "../services/brain-path.js";
import { resolveToolBrain } from "../services/request-context.js";
import { isSafeRelativePath } from "../source-references/schema.js";

const key = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const request = BrainIdSchema.extend({
  filenames: z.array(z.string().max(255).endsWith(".md").refine(isSafeRelativePath)).min(1).max(20),
  changed: z.array(z.string().regex(key)).min(1).max(50)
});

type Claim = { id: string; file: string; line: number; uses: string[] };
type Page = { name: string; content: string; revision: string | null };

// Only explicit links. Do not guess dependency or authority from nearby text.
export function traceClaims(pages: Page[], changed: string[]) {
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
  if (malformed.length) return { error: "Ambiguous, duplicate or malformed claim markers", locations: malformed.slice(0, 20) };
  const affected = new Set(changed);
  const rows = [...claims.values()];
  for (const id of affected) {
    for (const claim of rows) if (claim.uses.includes(id)) affected.add(claim.id);
  }
  const missing = [...new Set([...changed, ...rows.flatMap(row => row.uses)])].filter(id => !claims.has(id));
  return {
    checked: pages.map(({ name, revision }) => ({ name, revision })),
    unresolved_ids: missing,
    review: rows.filter(row => affected.has(row.id)),
    guidance: "Only explicit links in the selected files were checked. Read the cited lines and original passages. Search for unlinked conclusions. Compare remaining independent support and objections. Withdrawal is not approval. Refer material disputes to the decision owner. No conclusions changed."
  };
}

export function registerClaimTools(server: McpServer) {
  server.tool("brain_trace_claims",
    "Read only. After comparing an original with its replacement or withdrawal, supply changed claim IDs and selected Brain Markdown filenames. Follows [claim:id] and repeated [uses:id] on the same line, including across files. IDs are lowercase letters, digits, dots, hyphens or underscores starting with a letter or digit. Returns review locations, not verdicts.",
    request.shape, { readOnlyHint: true, openWorldHint: false },
    async ({ brain_id, filenames, changed }, extra) => {
      try {
        const ctx = await resolveToolBrain(brain_id, extra);
        const pages: Page[] = [];
        let size = 0;
        for (const name of new Set(filenames)) {
          assertBrainVaultPath(name);
          const snapshot = await activeBrainStore().readFileSnapshot(ctx.brainId, name);
          size += Buffer.byteLength(snapshot.content);
          if (size > 2 * 1024 * 1024) throw Error("Narrow the trace.");
          pages.push({ name, revision: snapshot.revisionId, content: snapshot.content });
        }
        const result = traceClaims(pages, changed);
        const text = JSON.stringify(result);
        if (text.length > 50000) throw Error("Narrow the trace.");
        return { content: [{ type: "text", text }], isError: "error" in result };
      } catch {
        return { isError: true, content: [{ type: "text", text: "Trace incomplete. Check access, selected files and size. No partial result." }] };
      }
    });
}
