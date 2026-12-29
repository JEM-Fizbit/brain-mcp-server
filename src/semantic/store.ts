import { archiveJoin } from "../sources/search-eligibility.js";
import type pg from "pg";
import { isDefaultKnowledgeSearchPath } from "../search-ranking.js";
import { chunkPassages, embeddingInput, isHeadingOnly, lineNumberAt, MAX_PASSAGE_CHARS, PASSAGE_LAYOUT, sha256, type TextChunk } from "./chunk.js";
import type { EmbeddingProvider } from "./provider.js";
import type { SemanticConfig } from "./config.js";

export interface SemanticHit {
  sourceDate?: string | null;
  scope: "brain" | "sources";
  filename: string;
  heading: string | null;
  lineNumber: number;
  text: string;
  score: number;
  /** Retrieved passages merged into this result (same file and section). */
  passages: number;
}

export interface ReconcileResult {
  documents: number;
  embeddedDocuments: number;
  embeddedChunks: number;
  removedDocuments: number;
  tokens: number;
  failed: number;
  /** True once every live document is indexed under the current layout. */
  complete: boolean;
  /** Rows of earlier layouts removed after the current layout took over. */
  retiredRows: number;
}

export interface SemanticStatus {
  documents: number;
  indexed: number;
  stale: number;
  chunks: number;
  lastIndexedAt: string | null;
  indexKey: string;
  servingKey: string;
}

interface LiveDocument {
  scope: "brain" | "sources";
  key: string;
  artifactId: string | null;
  sha: string;
}

const VECTOR = "extensions.vector";
const literal = (vector: number[]) => `[${vector.map((value) => Number(value).toPrecision(7)).join(",")}]`;
const QUERY_CACHE_SIZE = 256;
const INSERT_BATCH = 200;
/** Most passages shown in one result; rows arrive best first, so the strongest are kept. */
const MAX_PASSAGES_PER_RESULT = 4;

/** pgvector-backed derived index over live revisions and source texts (spec 027). */
export class PgSemanticIndex {
  /**
   * Rows are keyed by model and passage layout (stored in the `model` column).
   * A new layout is built alongside the old one, served once complete, and the
   * old rows are then retired, so search never runs on a half-built index.
   */
  readonly indexKey: string;
  private readonly serving = new Map<string, string>();
  /** Documents known to yield no passages at a given hash (they have no rows). */
  private readonly empty = new Map<string, string>();
  private readonly queryCache = new Map<string, number[]>();
  private readonly queryPending = new Map<string, Promise<number[]>>();

  constructor(
    private readonly pool: pg.Pool,
    private readonly provider: EmbeddingProvider,
    private readonly config: SemanticConfig,
  ) {
    this.indexKey = `${provider.model}@${PASSAGE_LAYOUT}`;
  }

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

  private async indexedDocuments(brainId: string, key = this.indexKey): Promise<Map<string, string>> {
    const result = await this.pool.query<{ scope: string; document_key: string; document_sha256: string }>(
      `select distinct scope, document_key, document_sha256 from brain.semantic_chunks where brain_id = $1 and model = $2`,
      [brainId, key],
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

  /** Hydrate the same current revisions in batches, rather than one network round trip per document. */
  private async searchContents(brainId: string, documents: LiveDocument[],
    discoveryExclusions?: string[], dates = new Map<string, string | null>()): Promise<Map<string, string | null>> {
    const contents = new Map<string, string | null>();
    const brain = documents.filter(document => document.scope === "brain");
    const sources = documents.filter(document => document.scope === "sources");
    await Promise.all([
      brain.length ? (async () => {
        const result = await this.pool.query<{ filename: string; content: string; content_sha256: string }>(
          `select r.filename, r.content, r.content_sha256 from brain.brain_files f
             join brain.brain_file_revisions r on r.id = f.current_revision_id
            where f.brain_id = $1 and r.filename = any($2::text[]) and r.deleted = false`,
          [brainId, brain.map(document => document.key)]);
        const current = new Map(result.rows.map(row => [row.filename, row]));
        for (const document of brain) {
          const row = current.get(document.key);
          contents.set(`brain:${document.key}`, row?.content_sha256 === document.sha ? row.content : null);
        }
      })() : undefined,
      sources.length ? (async () => {
        const result = await this.pool.query<{ artifact_id: string; content: string; content_sha256: string; path?: string; source_date?: string | null }>(
          `select distinct on (t.artifact_id) t.artifact_id, t.content, t.content_sha256
                  ${discoveryExclusions ? ", eligible.path, eligible.source_date" : ""}
             from brain.source_artifact_text t
             join brain.source_artifacts a on a.id = t.artifact_id
             join brain.sources s on s.id = a.source_id
             ${discoveryExclusions ? archiveJoin(3) : ""}
            where s.brain_id = $1 and t.artifact_id = any($2::uuid[])
            order by t.artifact_id, t.created_at desc`,
          [brainId, sources.map(document => document.artifactId), ...(discoveryExclusions ? [discoveryExclusions] : [])]);
        const current = new Map(result.rows.map(row => [row.artifact_id, row]));
        for (const document of sources) {
          const row = current.get(document.artifactId!);
          if (discoveryExclusions) {
            if (!row || document.key !== `sources/${row.path}#${document.artifactId}`) continue;
            dates.set(`sources/${row.path}`, row.source_date ?? null);
          }
          contents.set(`sources:${document.key}`, row?.content_sha256 === document.sha ? row.content : null);
        }
      })() : undefined,
    ]);
    return contents;
  }

  private isCurrent(document: LiveDocument, indexed: Map<string, string>): boolean {
    const key = `${document.scope}:${document.key}`;
    return indexed.get(key) === document.sha || this.empty.get(key) === document.sha;
  }

  /** Embed only changed documents, drop rows for documents that are gone, and cut over when complete. */
  async reconcile(brainId: string, options: { maxDocuments?: number } = {}): Promise<ReconcileResult> {
    const live = await this.liveDocuments(brainId);
    const indexed = await this.indexedDocuments(brainId);
    const result: ReconcileResult = {
      documents: live.length, embeddedDocuments: 0, embeddedChunks: 0, removedDocuments: 0, tokens: 0, failed: 0,
      complete: false, retiredRows: 0,
    };
    const liveKeys = new Set(live.map((document) => `${document.scope}:${document.key}`));
    for (const key of indexed.keys()) {
      if (liveKeys.has(key)) continue;
      const [scope, ...rest] = key.split(":");
      await this.pool.query(
        `delete from brain.semantic_chunks where brain_id = $1 and model = $2 and scope = $3 and document_key = $4`,
        [brainId, this.indexKey, scope, rest.join(":")]);
      result.removedDocuments += 1;
    }
    const changed = live.filter((document) => !this.isCurrent(document, indexed));
    let pending = changed.length;
    for (const document of changed.slice(0, options.maxDocuments ?? Number.POSITIVE_INFINITY)) {
      const content = await this.content(brainId, document);
      if (content === null) continue; // Changed again since listing; the next pass picks it up.
      const chunks = chunkPassages(content);
      try {
        const label = document.key.replace(/#[^#]*$/, "");
        const { vectors, tokens } = chunks.length
          ? await this.provider.embed(chunks.map((chunk) => embeddingInput(label, chunk, content)))
          : { vectors: [], tokens: 0 };
        await this.replaceDocument(brainId, document, chunks, vectors);
        if (!chunks.length) this.empty.set(`${document.scope}:${document.key}`, document.sha);
        result.embeddedDocuments += 1;
        result.embeddedChunks += chunks.length;
        result.tokens += tokens;
        pending -= 1;
      } catch (error) {
        result.failed += 1;
        if (result.failed >= 3) throw error;
      }
    }
    result.complete = pending === 0;
    if (result.complete) {
      this.serving.set(brainId, this.indexKey);
      const retired = await this.pool.query(
        `delete from brain.semantic_chunks where brain_id = $1 and model <> $2`, [brainId, this.indexKey]);
      result.retiredRows = retired.rowCount ?? 0;
    }
    return result;
  }

  /**
   * The layout queries read: the current one once complete (or once it has
   * taken over), otherwise the most recent earlier layout that still has rows.
   */
  async servingKey(brainId: string): Promise<string> {
    const cached = this.serving.get(brainId);
    if (cached) return cached;
    const previous = await this.pool.query<{ model: string }>(
      `select model from brain.semantic_chunks where brain_id = $1 and model <> $2
        group by model order by max(indexed_at) desc limit 1`,
      [brainId, this.indexKey]);
    const key = previous.rows[0]?.model ?? this.indexKey;
    // Only pin the answer once the current layout serves; an earlier one is re-checked each time.
    if (key === this.indexKey) this.serving.set(brainId, key);
    return key;
  }

  private async replaceDocument(brainId: string, document: LiveDocument, chunks: TextChunk[], vectors: number[][]): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      await client.query(
        `delete from brain.semantic_chunks where brain_id = $1 and model = $2 and scope = $3 and document_key = $4`,
        [brainId, this.indexKey, document.scope, document.key]);
      for (let from = 0; from < chunks.length; from += INSERT_BATCH) {
        const batch = chunks.slice(from, from + INSERT_BATCH);
        await client.query(
          `insert into brain.semantic_chunks
             (brain_id, scope, document_key, source_artifact_id, document_sha256, model,
              chunk_ordinal, heading, char_start, char_end, embedding)
           select $1, $2, $3, $4, $5, $6, t.ordinal, t.heading, t.char_start, t.char_end, t.embedding::${VECTOR}
             from unnest($7::int[], $8::text[], $9::int[], $10::int[], $11::text[])
                  as t(ordinal, heading, char_start, char_end, embedding)`,
          [brainId, document.scope, document.key, document.artifactId, document.sha, this.indexKey,
            batch.map((chunk) => chunk.ordinal), batch.map((chunk) => chunk.heading?.slice(0, 1000) ?? null),
            batch.map((chunk) => chunk.start), batch.map((chunk) => chunk.end),
            batch.map((_, index) => literal(vectors[from + index]))]);
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Nearest passages, hydrated from current content and grouped by file and
   * section: one embedding call, one vector query, no second pass. Rows whose
   * document changed since indexing are dropped, never shown.
   */
  async search(
    brainId: string, query: string,
    options: { topK: number; scopes: Array<"brain" | "sources">; visibleFiles?: ReadonlySet<string>; vector?: number[]; discoveryExclusions?: string[] },
  ): Promise<SemanticHit[]> {
    const vector = options.vector ?? await this.embedQuery(query);
    // Exclude old copies before LIMIT so a high-scoring snapshot cannot
    // crowd out a current document. Hydration rechecks eligibility and hash.
    const archiveFilter = options.discoveryExclusions && options.scopes.includes("sources");
    const rows = await this.pool.query<{
      scope: "brain" | "sources"; document_key: string; source_artifact_id: string | null; document_sha256: string;
      heading: string | null; char_start: number; char_end: number; distance: number;
    }>(
      `select scope, document_key, source_artifact_id, document_sha256, heading, char_start, char_end,
              embedding operator(extensions.<=>) $2::${VECTOR} as distance
         from brain.semantic_chunks
        where brain_id = $1 and model = $3 and scope = any($4::text[])
        ${options.discoveryExclusions ? "and (scope <> 'brain' or lower(document_key) not like 'sources/%')" : ""}
        ${archiveFilter ? `and (scope <> 'sources' or source_artifact_id in
          (select a.id from brain.source_artifacts a ${archiveJoin(6)}))` : ""}
        order by embedding operator(extensions.<=>) $2::${VECTOR}
        limit $5`,
      [brainId, literal(vector), await this.servingKey(brainId), options.scopes, Math.max(options.topK * 4, 40),
        ...(archiveFilter ? [options.discoveryExclusions] : [])],
    );
    const documents = new Map<string, LiveDocument>();
    for (const row of rows.rows) {
      if (row.scope === "brain" && options.visibleFiles && !options.visibleFiles.has(row.document_key)) continue;
      const key = `${row.scope}:${row.document_key}`;
      if (!documents.has(key)) documents.set(key, {
        scope: row.scope, key: row.document_key, artifactId: row.source_artifact_id, sha: row.document_sha256,
      });
    }
    const dates = new Map<string, string | null>();
    const contents = await this.searchContents(brainId, [...documents.values()], options.discoveryExclusions, dates);
    type Group = { scope: "brain" | "sources"; filename: string; heading: string | null; content: string;
      score: number; spans: Array<{ start: number; end: number }> };
    // A result is a cluster of nearby passages in one section, best first.
    // Proximity matters for long unheaded sources (PDFs), where a section is the whole file.
    const groups: Group[] = [];
    const bySection = new Map<string, Group[]>();
    const seen = new Set<string>();
    for (const row of rows.rows) {
      const filename = row.scope === "brain" ? row.document_key : row.document_key.replace(/#[^#]*$/, "");
      if (row.scope === "brain" && options.visibleFiles && !options.visibleFiles.has(filename)) continue;
      const cacheKey = `${row.scope}:${row.document_key}`;
      const content = contents.get(cacheKey);
      if (content == null || row.char_end > content.length) continue;
      const text = content.slice(row.char_start, row.char_end).trim();
      if (!text || isHeadingOnly(text)) continue;
      // The same source text can sit under two artifacts with one display path; show it once.
      const identity = `${row.scope}:${filename}:${row.char_start}:${row.document_sha256}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const sectionKey = `${row.scope}:${filename}:${row.heading ?? ""}`;
      const section = bySection.get(sectionKey) ?? [];
      const near = section.find((group) => group.spans.some((span) =>
        row.char_start - span.end <= MAX_PASSAGE_CHARS && span.start - row.char_end <= MAX_PASSAGE_CHARS));
      if (near) {
        if (near.spans.length < MAX_PASSAGES_PER_RESULT) near.spans.push({ start: row.char_start, end: row.char_end });
      } else if (groups.length < options.topK) {
        const group: Group = { scope: row.scope, filename, heading: row.heading, content, score: 1 - Number(row.distance),
          spans: [{ start: row.char_start, end: row.char_end }] };
        groups.push(group);
        bySection.set(sectionKey, [...section, group]);
      }
    }
    return groups.map((group) => {
      const spans = group.spans.sort((a, b) => a.start - b.start);
      const parts: string[] = [];
      spans.forEach((span, index) => {
        if (index > 0 && group.content.slice(spans[index - 1].end, span.start).trim()) parts.push("…");
        parts.push(group.content.slice(span.start, span.end).trim());
      });
      const first = group.content.slice(spans[0].start, spans[0].end);
      return {
        ...(dates.has(group.filename) ? { sourceDate: dates.get(group.filename) } : {}),
        scope: group.scope, filename: group.filename, heading: group.heading, score: group.score,
        lineNumber: lineNumberAt(group.content, spans[0].start + first.length - first.trimStart().length),
        text: parts.join("\n"), passages: spans.length,
      };
    });
  }

  /** Query embedding, cached per exact query text (embeddings are deterministic per model). */
  async embedQuery(query: string): Promise<number[]> {
    const key = query.trim();
    const cached = this.queryCache.get(key);
    if (cached) {
      this.queryCache.delete(key);
      this.queryCache.set(key, cached);
      return cached;
    }
    const pending = this.queryPending.get(key);
    if (pending) return pending;
    const request = this.provider.embed([key], { timeoutMs: this.config.queryTimeoutMs }).then(({ vectors }) => {
      this.queryCache.set(key, vectors[0]);
      if (this.queryCache.size > QUERY_CACHE_SIZE) this.queryCache.delete(this.queryCache.keys().next().value!);
      return vectors[0];
    }).finally(() => this.queryPending.delete(key));
    this.queryPending.set(key, request);
    return request;
  }

  async status(brainId: string): Promise<SemanticStatus> {
    const live = await this.liveDocuments(brainId);
    const indexed = await this.indexedDocuments(brainId);
    const summary = await this.pool.query<{ chunks: number; last: Date | null }>(
      `select count(*)::int as chunks, max(indexed_at) as last from brain.semantic_chunks where brain_id = $1 and model = $2`,
      [brainId, this.indexKey]);
    const current = live.filter((document) => this.isCurrent(document, indexed)).length;
    return {
      documents: live.length, indexed: current, stale: live.length - current,
      chunks: summary.rows[0]?.chunks ?? 0, lastIndexedAt: summary.rows[0]?.last?.toISOString() ?? null,
      indexKey: this.indexKey, servingKey: await this.servingKey(brainId),
    };
  }
}

export { sha256 };
