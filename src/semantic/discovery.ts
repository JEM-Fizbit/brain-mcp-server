import type { BrainDefinition } from "../services/registry.js";
import type { BrainStore } from "../services/brain-store.js";
import { semanticConfig, semanticIndexAvailable } from "./config.js";
import { withSemanticRecall, type HybridOutcome } from "./hybrid.js";

export function groupedSearchEnabled(brain: BrainDefinition, env = process.env): boolean {
  return env.TRANSPORT === "http" && env.BRAIN_GROUPED_SEARCH_ID === brain.id &&
    semanticIndexAvailable(brain, env);
}

export interface Discovery {
  brain: HybridOutcome;
  sources: HybridOutcome | null;
  allowance: number;
}

// Both lanes start together. PgSemanticIndex coalesces the query embedding.
// Keep the Brain candidate pool intact even when the archive has no good hit.
export async function discover(store: BrainStore, brain: BrainDefinition, query: string,
  cap: number, includeOperational: boolean): Promise<Discovery> {
  const discoveryExclusions = [...new Set(["personal", ...semanticConfig().excludedSourceCategories.map(c => c.toLowerCase())])];
  const search = (scope: "brain" | "sources") => {
    const options = { scope, maxResults: cap, includeOperational, discoveryExclusions };
    return withSemanticRecall(brain, query, store.searchFiles(brain.id, query, options), options);
  };
  const [guidance, sources] = await Promise.all([search("brain"), search("sources").catch(() => null)]);
  const allowance = Math.min(2, Math.ceil(cap / 3), guidance.results.length && !guidance.weakOnly ? cap - 1 : cap);
  return { brain: guidance, sources, allowance };
}
