import pg from "pg";
import { postgresPoolOptions } from "../sync/postgres-revision-store.js";
import { instrumentPostgresPool } from "../services/operation-telemetry.js";
import { attachPoolErrorLogger } from "../services/pg-pool.js";
import type { BrainDefinition } from "../services/registry.js";
import { semanticConfig, semanticIndexAvailable } from "./config.js";
import { OpenAIEmbeddingProvider, type EmbeddingProvider } from "./provider.js";
import { PgSemanticIndex } from "./store.js";
import { SemanticIndexer } from "./indexer.js";

let active: { key: string; index: PgSemanticIndex; indexer: SemanticIndexer } | null = null;
let providerOverride: EmbeddingProvider | null = null;

/** Test seam: replace the network provider. Never set in production. */
export function setEmbeddingProviderForTests(provider: EmbeddingProvider | null): void {
  providerOverride = provider;
  active = null;
}

export function activeSemantic(brain: BrainDefinition, env: NodeJS.ProcessEnv = process.env) {
  if (!semanticIndexAvailable(brain, env)) return null;
  const config = semanticConfig(env);
  const key = `${brain.id}:${env.BRAIN_REVISION_DATABASE_URL}:${config.model}`;
  if (active?.key === key) return active;
  active?.indexer.stop();
  const pool = instrumentPostgresPool(
    attachPoolErrorLogger(new pg.Pool(postgresPoolOptions(env.BRAIN_REVISION_DATABASE_URL!, { maxEnv: "BRAIN_SEMANTIC_PG_POOL_MAX", defaultMax: 2 })), "brain_semantic"),
    "brain_semantic",
  );
  const provider = providerOverride ?? new OpenAIEmbeddingProvider(config.model, config.dims, env.OPENAI_API_KEY!);
  const index = new PgSemanticIndex(pool, provider, config);
  active = { key, index, indexer: new SemanticIndexer(index, brain.id, config.reconcileMs) };
  return active;
}
