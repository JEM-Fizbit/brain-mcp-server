import type { SearchResult } from "../search-ranking.js";
import type { BrainDefinition } from "../services/registry.js";
import { activeSemantic } from "./active.js";
import type { SemanticHit } from "./store.js";

const RRF_K = 60;

export function semanticHitToResult(hit: SemanticHit, score: number): SearchResult {
  const snippet = hit.text.replace(/\s+/g, " ").trim();
  return {
    filename: hit.filename, lineNumber: hit.lineNumber, scope: hit.scope, score, mechanism: "semantic",
    line: hit.heading ? `[${hit.heading}] ${snippet}` : snippet,
  };
}

/** Reciprocal-rank fusion of keyword lines and semantic chunks at line level. */
export function fuseResults(keyword: SearchResult[], semantic: SemanticHit[], maxResults: number): SearchResult[] {
  const fused = new Map<string, { result: SearchResult; score: number }>();
  keyword.forEach((result, index) => {
    fused.set(`${result.filename}:${result.lineNumber}`, { result, score: 1 / (RRF_K + index + 1) });
  });
  semantic.forEach((hit, index) => {
    const key = `${hit.filename}:${hit.lineNumber}`;
    const contribution = 1 / (RRF_K + index + 1);
    const existing = fused.get(key);
    if (existing) existing.score += contribution;
    else fused.set(key, { result: semanticHitToResult(hit, 0), score: contribution });
  });
  return [...fused.values()]
    .sort((a, b) => b.score - a.score || a.result.filename.localeCompare(b.result.filename) || a.result.lineNumber - b.result.lineNumber)
    .slice(0, maxResults)
    .map(({ result, score }) => ({ ...result, score }));
}

export interface HybridOutcome { results: SearchResult[]; notice: string | null }

/** Adds semantic recall to keyword results; any semantic failure degrades to keyword-only, visibly. */
export async function withSemanticRecall(
  brain: BrainDefinition, query: string, keyword: SearchResult[] | Promise<SearchResult[]>,
  options: { scope: "brain" | "sources" | "all"; maxResults: number },
): Promise<HybridOutcome> {
  const semantic = activeSemantic(brain);
  if (!semantic || !query.trim()) return { results: await keyword, notice: null };
  // Start both retrieval paths together. Preserve keyword errors and the
  // existing visible keyword-only fallback for a failed semantic request.
  const [results, recall] = await Promise.all([
    keyword,
    semantic.index.search(brain.id, query, {
      topK: Math.min(20, Math.max(5, Math.ceil(options.maxResults / 3))),
      scopes: options.scope === "all" ? ["brain", "sources"] : [options.scope],
    }).then(hits => ({ hits, failed: false }), () => ({ hits: [] as SemanticHit[], failed: true })),
  ]);
  return recall.failed
    ? { results, notice: "Semantic results unavailable right now; showing keyword results only." }
    : { results: fuseResults(results, recall.hits, options.maxResults), notice: null };
}
