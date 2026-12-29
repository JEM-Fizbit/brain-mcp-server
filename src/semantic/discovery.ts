import { MAX_SEARCH_RESULTS } from "../constants.js";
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
    // Use the normal keyword pool even for a short answer. Semantic
    // neighbours still scale with the request, to avoid weak tail matches.
    const options = { scope, maxResults: cap, includeOperational, discoveryExclusions };
    const keywordCap = scope === "sources" ? Math.max(cap, MAX_SEARCH_RESULTS) : cap;
    return withSemanticRecall(brain, query, store.searchFiles(brain.id, query, { ...options, maxResults: keywordCap }), options);
  };
  const [guidance, sources] = await Promise.all([search("brain"), search("sources").catch(() => null)]);
  // Reserve the existing guidance share. Return unused slots to the other lane.
  const protectedCount = guidance.weakOnly ? 0 : Math.min(guidance.results.length, Math.max(1, cap - Math.ceil(cap / 3)));
  const allowance = cap - protectedCount;
  return { brain: guidance, sources, allowance };
}
