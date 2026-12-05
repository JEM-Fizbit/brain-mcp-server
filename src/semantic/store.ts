import type pg from "pg";
import { excerptHits, isHeadingOnly } from "./excerpt.js";
import { isDefaultKnowledgeSearchPath } from "../search-ranking.js";
import { chunkMarkdown, embeddingInput, lineNumberAt, sha256 } from "./chunk.js";
import type { EmbeddingProvider } from "./provider.js";
import type { SemanticConfig } from "./config.js";

export interface SemanticHit {
  scope: "brain" | "sources";
  filename: string;
  chunkOrdinal: number;
  heading: string | null;
  lineNumber: number;
  text: string;
  score: number;
  /** Set when the passage was trimmed to its query-relevant parts. */
  omittedPassages?: number;
}

export interface ReconcileResult {
  documents: number;
  embeddedDocuments: number;
  embeddedChunks: number;
  removedDocuments: number;
  tokens: number;
  failed: number;
}

export interface SemanticStatus {
  documents: number;
  indexed: number;
  stale: number;
  chunks: number;
  lastIndexedAt: string | null;
}

interface LiveDocument {
  scope: "brain" | "sources";
  key: string;
  artifactId: string | null;
  sha: string;
}

const VECTOR = "extensions.vector";
const literal = (vector: number[]) => `[${vector.map((value) => Number(value).toPrecision(7)).join(",")}]`;

/** pgvector-backed derived index over live revisions and source texts (spec 027). */
export class PgSemanticIndex {
  constructor(
    private readonly pool: pg.Pool,
    private readonly provider: EmbeddingProvider,
    private readonly config: SemanticConfig,
  ) {}

  /** Live documents with their current hashes; the same visibility rules as keyword search. */
  async liveDocuments(brainId: string): Promise<LiveDocument[]> {
    const brain = await this.pool.query<{ filename: string; content_sha256: string }>(
      `select r.filename, r.content_sha256
         from brain.brain_files f
         join brain.brain_file_revisions r on r.id = f.current_revision_id
        where f.brain_id = $1 and r.deleted = false
        order by r.filename`,
      [brainId],
    );
    const sources = await this.pool.query<{ artifact_id: string; display_path: string; content_sha256: string }>(
      `select distinct on (t.artifact_id) t.artifact_id, t.content_sha256,
              coalesce(a.metadata->>'local_path', a.external_id, a.storage_path, s.metadata->>'local_path', s.label) as display_path
         from brain.source_artifact_text t
         join brain.source_artifacts a on a.id = t.artifact_id
         join brain.sources s on s.id = a.source_id
        where s.brain_id = $1 and not (s.category = any($2::text[]))
        order by t.artifact_id, t.created_at desc`,
      [brainId, this.config.excludedSourceCategories],
    );
    return [
      ...brain.rows
        .filter((row) => isDefaultKnowledgeSearchPath(row.filename))
        .map((row) => ({ scope: "brain" as const, key: row.filename, artifactId: null, sha: row.content_sha256 })),
      ...sources.rows.map((row) => ({
        scope: "sources" as const,
        key: `sources/${String(row.display_path || row.artifact_id).replace(/^\/+/, "").replace(/^sources\//, "")}#${row.artifact_id}`,
        artifactId: row.artifact_id,
        sha: row.content_sha256,
      })),
    ];
  }

  private async indexedDocuments(brainId: string): Promise<Map<string, string>> {
    const result = await this.pool.query<{ scope: string; document_key: string; document_sha256: string }>(
      `select distinct scope, document_key, document_sha256 from brain.semantic_chunks where brain_id = $1 and model = $2`,
      [brainId, this.provider.model],
    );
    return new Map(result.rows.map((row) => [`${row.scope}:${row.document_key}`, row.document_sha256]));
  }

  private async content(brainId: string, document: LiveDocument): Promise<string | null> {
    const result = document.scope === "brain"
      ? await this.pool.query<{ content: string; content_sha256: string }>(
          `select r.content, r.content_sha256 from brain.brain_files f
             join brain.brain_file_revisions r on r.id = f.current_revision_id
            where f.brain_id = $1 and r.filename = $2 and r.deleted = false`,
          [brainId, document.key])
      : await this.pool.query<{ content: string; content_sha256: string }>(
          `select t.content, t.content_sha256 from brain.source_artifact_text t
             join brain.source_artifacts a on a.id = t.artifact_id
             join brain.sources s on s.id = a.source_id
            where s.brain_id = $1 and t.artifact_id = $2
            order by t.created_at desc limit 1`,
          [brainId, document.artifactId]);
    const row = result.rows[0];
    return row && row.content_sha256 === document.sha ? row.content : null;
  }

  /** Embed only changed documents and drop rows for documents that are gone. */
  async reconcile(brainId: string, options: { maxDocuments?: number } = {}): Promise<ReconcileResult> {
    const live = await this.liveDocuments(brainId);
    const indexed = await this.indexedDocuments(brainId);
    const result: ReconcileResult = { documents: live.length, embeddedDocuments: 0, embeddedChunks: 0, removedDocuments: 0, tokens: 0, failed: 0 };
    const liveKeys = new Set(live.map((document) => `${document.scope}:${document.key}`));
    for (const key of indexed.keys()) {
      if (liveKeys.has(key)) continue;
      const [scope, ...rest] = key.split(":");
      await this.pool.query(
        `delete from brain.semantic_chunks where brain_id = $1 and model = $2 and scope = $3 and document_key = $4`,
        [brainId, this.provider.model, scope, rest.join(":")]);
      result.removedDocuments += 1;
    }
    const changed = live.filter((document) => indexed.get(`${document.scope}:${document.key}`) !== document.sha)
      .slice(0, options.maxDocuments ?? Number.POSITIVE_INFINITY);
    for (const document of changed) {
      const content = await this.content(brainId, document);
      if (content === null) continue; // Changed again since listing; the next pass picks it up.
      const chunks = chunkMarkdown(content);
      try {
        const { vectors, tokens } = chunks.length
          ? await this.provider.embed(chunks.map((chunk) => embeddingInput(document.key.replace(/#[^#]*$/, ""), chunk, content)))
          : { vectors: [], tokens: 0 };
        await this.replaceDocument(brainId, document, chunks, vectors);
        result.embeddedDocuments += 1;
        result.embeddedChunks += chunks.length;
        result.tokens += tokens;
      } catch (error) {
        result.failed += 1;
        if (result.failed >= 3) throw error;
      }
    }
    return result;
  }

  private async replaceDocument(
    brainId: string, document: LiveDocument,
    chunks: ReturnType<typeof chunkMarkdown>, vectors: number[][],
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      await client.query(
        `delete from brain.semantic_chunks where brain_id = $1 and model = $2 and scope = $3 and document_key = $4`,
        [brainId, this.provider.model, document.scope, document.key]);
      for (let index = 0; index < chunks.length; index += 1) {
        const chunk = chunks[index];
        await client.query(
          `insert into brain.semantic_chunks
             (brain_id, scope, document_key, source_artifact_id, document_sha256, chunk_ordinal, heading, char_start, char_end, model, embedding)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::${VECTOR})`,
          [brainId, document.scope, document.key, document.artifactId, document.sha, chunk.ordinal,
            chunk.heading?.slice(0, 1000) ?? null, chunk.start, chunk.end, this.provider.model, literal(vectors[index])]);
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Nearest chunks, hydrated from current content; stale rows are dropped, never shown. */
  async search(
    brainId: string, query: string,
    options: { topK: number; scopes: Array<"brain" | "sources">; visibleFiles?: ReadonlySet<string>; vector?: number[] },
  ): Promise<SemanticHit[]> {
    const vectors = [options.vector ?? await this.embedQuery(query)];
    const rows = await this.pool.query<{
      scope: "brain" | "sources"; document_key: string; source_artifact_id: string | null; document_sha256: string;
      chunk_ordinal: number; heading: string | null; char_start: number; char_end: number; distance: number;
    }>(
      `select scope, document_key, source_artifact_id, document_sha256, chunk_ordinal, heading, char_start, char_end,
              embedding operator(extensions.<=>) $2::${VECTOR} as distance
         from brain.semantic_chunks
        where brain_id = $1 and model = $3 and scope = any($4::text[])
        order by embedding operator(extensions.<=>) $2::${VECTOR}
        limit $5`,
      [brainId, literal(vectors[0]), this.provider.model, options.scopes, Math.max(options.topK * 4, 20)],
    );
    const contents = new Map<string, string | null>();
    const hits: SemanticHit[] = [];
    const seen = new Set<string>();
    for (const row of rows.rows) {
      const filename = row.scope === "brain" ? row.document_key : row.document_key.replace(/#[^#]*$/, "");
      if (row.scope === "brain" && options.visibleFiles && !options.visibleFiles.has(filename)) continue;
      const cacheKey = `${row.scope}:${row.document_key}`;
      if (!contents.has(cacheKey)) {
        contents.set(cacheKey, await this.content(brainId, {
          scope: row.scope, key: row.document_key, artifactId: row.source_artifact_id, sha: row.document_sha256,
        }));
      }
      const content = contents.get(cacheKey);
      if (content == null || row.char_end > content.length) continue;
      const raw = content.slice(row.char_start, row.char_end);
      const text = raw.trim();
      // A chunk holding only headings answers nothing; skip it rather than spend a result slot.
      if (!text || isHeadingOnly(text)) continue;
      // The same source text can sit under two artifacts with one display path; show it once.
      const identity = `${row.scope}:${filename}:${row.char_start}:${row.char_end}:${row.document_sha256}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      hits.push({
        scope: row.scope, filename, chunkOrdinal: row.chunk_ordinal, heading: row.heading,
        lineNumber: lineNumberAt(content, row.char_start + raw.length - raw.trimStart().length),
        text,
        score: 1 - Number(row.distance),
      });
      if (hits.length >= options.topK) break;
    }
    return hits;
  }

  async embedQuery(query: string): Promise<number[]> {
    const { vectors } = await this.provider.embed([query], { timeoutMs: this.config.queryTimeoutMs });
    return vectors[0];
  }

  /** Trim each hit to its query-relevant passages (see excerpt.ts); never throws. */
  excerpt(queryVector: number[], hits: SemanticHit[]): Promise<SemanticHit[]> {
    return excerptHits(this.provider, queryVector, hits, { timeoutMs: this.config.queryTimeoutMs });
  }

  async status(brainId: string): Promise<SemanticStatus> {
    const live = await this.liveDocuments(brainId);
    const indexed = await this.indexedDocuments(brainId);
    const summary = await this.pool.query<{ chunks: number; last: Date | null }>(
      `select count(*)::int as chunks, max(indexed_at) as last from brain.semantic_chunks where brain_id = $1 and model = $2`,
      [brainId, this.provider.model]);
    const current = live.filter((document) => indexed.get(`${document.scope}:${document.key}`) === document.sha).length;
    return {
      documents: live.length, indexed: current, stale: live.length - current,
      chunks: summary.rows[0]?.chunks ?? 0, lastIndexedAt: summary.rows[0]?.last?.toISOString() ?? null,
    };
  }
}

export { sha256 };
