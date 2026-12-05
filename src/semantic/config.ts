import type { BrainDefinition } from "../services/registry.js";

/** Spec 027 runtime switches. Off unless a deployment opts in explicitly. */
export interface SemanticConfig {
  model: string;
  dims: number;
  excludedSourceCategories: string[];
  reconcileMs: number;
  queryTimeoutMs: number;
}

export const SEMANTIC_DIMS = 1536;

function positive(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function semanticConfig(env: NodeJS.ProcessEnv = process.env): SemanticConfig {
  return {
    model: env.BRAIN_SEMANTIC_MODEL?.trim() || "text-embedding-3-large",
    dims: SEMANTIC_DIMS,
    excludedSourceCategories: (env.BRAIN_SEMANTIC_EXCLUDE_SOURCE_CATEGORIES ?? "personal")
      .split(",").map((value) => value.trim()).filter(Boolean),
    reconcileMs: positive(env.BRAIN_SEMANTIC_RECONCILE_MS, 60_000),
    queryTimeoutMs: positive(env.BRAIN_SEMANTIC_QUERY_TIMEOUT_MS, 8_000),
  };
}

/**
 * Hosted semantic retrieval runs only for the deployment's own Brain on the
 * Postgres revision store, with pgvector selected and a provider key present.
 * The ERS deployment stays off until its AI-tool inventory entry exists.
 */
export function semanticIndexAvailable(brain: BrainDefinition, env: NodeJS.ProcessEnv = process.env): boolean {
  return brain.storage_backend === "postgres" &&
    env.BRAIN_REVISION_STORE === "postgres" &&
    env.BRAIN_SEMANTIC_BACKEND === "pgvector" &&
    env.BRAIN_ID === brain.id &&
    Boolean(env.BRAIN_REVISION_DATABASE_URL && env.OPENAI_API_KEY);
}
