import { archiveJoin } from "./search-eligibility.js";
import pg from "pg";
import {
  lineMatchesSearchQuery,
  sourceCandidateSearchTerms,
} from "../search-match.js";
import { contentHash } from "../sync/hash.js";
import { postgresPoolOptions } from "../sync/postgres-revision-store.js";
import { attachPoolErrorLogger } from "../services/pg-pool.js";
import { isSafeRelativePath } from "../source-references/schema.js";
import type {
  CreateSourceInput,
  RecordArtifactTextInput,
  RecordSourceArtifactInput,
  RecordSourceBrainLinkInput,
  SourceArtifactRecord,
  SourceArtifactTextRecord,
  SourceBrainLinkRecord,
  SourceManifestRecord,
  SourceMetadataStore,
  SourceRecord,
  SourceTextSearchResult,
} from "./types.js";
import type {
  StoredArtifactRef,
  SourceArtifactRetentionStatus,
} from "../artifacts/index.js";

const { Pool } = pg;
type Pool = pg.Pool;

interface SourceRow {
  id: string;
  brain_id: string;
  category: string;
  label: string;
  status: SourceRecord["status"];
  source_date: string | null;
  provenance_note: string | null;
  companion_path: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

interface SourceArtifactRow {
  id: string;
  source_id: string;
  artifact_kind: SourceArtifactRecord["artifactKind"];
  storage_bucket: string | null;
  storage_path: string | null;
  external_url: string | null;
  external_provider: string | null;
  external_id: string | null;
  provider_revision: string | null;
  root_alias: string | null;
  relative_path: string | null;
  observed_at: Date | null;
  original_filename: string | null;
  mime_type: string | null;
  byte_size: string | number | null;
  content_sha256: string | null;
  retention_status: SourceArtifactRecord["retentionStatus"];
  metadata: Record<string, unknown>;
  created_at: Date;
}

interface SourceManifestRow extends SourceRow {
  source_created_at: Date;
  source_updated_at: Date;
  artifact_id: string | null;
  source_id_row: string | null;
  artifact_kind: SourceArtifactRecord["artifactKind"] | null;
  storage_bucket: string | null;
  storage_path: string | null;
  external_url: string | null;
  external_provider: string | null;
  external_id: string | null;
  provider_revision: string | null;
  root_alias: string | null;
  relative_path: string | null;
  observed_at: Date | null;
  original_filename: string | null;
  mime_type: string | null;
  byte_size: string | number | null;
  content_sha256: string | null;
  retention_status: SourceArtifactRecord["retentionStatus"] | null;
  artifact_metadata: Record<string, unknown> | null;
  artifact_created_at: Date | null;
}

interface SourceBrainLinkRow {
  id: string;
  source_id: string;
  brain_filename: string;
  relation: SourceBrainLinkRecord["relation"];
  label: string | null;
  anchor: string;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

interface SourceTextSearchRow {
  source_date: string | null;
  source_id: string;
  source_label: string;
  artifact_id: string;
  display_path: string | null;
  text_format: SourceTextSearchResult["textFormat"];
  content: string;
}

interface SourceArtifactTextRow {
  artifact_id: string;
  text_format: SourceArtifactTextRecord["textFormat"];
  content: string;
  content_sha256: string;
  language: string | null;
  created_at: Date;
}

function sourceFromRow(row: SourceRow): SourceRecord {
  return {
    id: row.id,
    brainId: row.brain_id,
    category: row.category,
    label: row.label,
    status: row.status,
    sourceDate: row.source_date,
    provenanceNote: row.provenance_note,
    companionPath: row.companion_path,
    metadata: row.metadata,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function artifactFromRow(row: SourceArtifactRow): SourceArtifactRecord {
  return {
    id: row.id,
    sourceId: row.source_id,
    artifactKind: row.artifact_kind,
    storageBucket: row.storage_bucket,
    storagePath: row.storage_path,
    externalUrl: row.external_url,
    externalProvider: row.external_provider,
    externalId: row.external_id,
    providerRevision: row.provider_revision,
    rootAlias: row.root_alias,
    relativePath: row.relative_path,
    observedAt: row.observed_at?.toISOString() || null,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    byteSize: row.byte_size === null ? null : Number(row.byte_size),
    contentSha256: row.content_sha256,
    retentionStatus: row.retention_status,
    metadata: row.metadata,
    createdAt: row.created_at.toISOString(),
  };
}

function brainLinkFromRow(row: SourceBrainLinkRow): SourceBrainLinkRecord {
  return {
    id: row.id,
    sourceId: row.source_id,
    brainFilename: row.brain_filename,
    relation: row.relation,
    label: row.label,
    anchor: row.anchor,
    metadata: row.metadata,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function normalizeSourcePath(sourcePath: string): string {
  return sourcePath
    .replace(/^sources\//, "")
    .replace(/^brain\/working\//, "working/");
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

// Pull another match only when the caller has space. Discovery takes a
// turn per eligible path before a repetitive document can fill the pool.
function* matchingLines(content: string, query: string) {
  let lineNumber = 0;
  for (const line of content.split("\n")) {
    lineNumber++;
    if (lineMatchesSearchQuery(line, query)) yield { lineNumber, line };
  }
}

export class PostgresSourceMetadataStore implements SourceMetadataStore {
  readonly pool: Pool;

  constructor(poolOrConnectionString: Pool | string) {
    this.pool =
      typeof poolOrConnectionString === "string"
        ? attachPoolErrorLogger(
            new Pool(postgresPoolOptions(poolOrConnectionString)),
            "source_store"
          )
        : poolOrConnectionString;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async createSource(input: CreateSourceInput): Promise<SourceRecord> {
    const result = await this.pool.query<SourceRow>(
      `
        insert into brain.sources (
          brain_id,
          category,
          label,
          status,
          source_date,
          provenance_note,
          companion_path,
          metadata
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8)
        returning *
      `,
      [
        input.brainId,
        input.category,
        input.label,
        input.status ?? "pending",
        input.sourceDate ?? null,
        input.provenanceNote ?? null,
        input.companionPath ?? null,
        input.metadata || {},
      ]
    );
    return sourceFromRow(result.rows[0]);
  }

  async recordArtifact(input: RecordSourceArtifactInput): Promise<SourceArtifactRecord> {
    const result = await this.pool.query<SourceArtifactRow>(
      `
        insert into brain.source_artifacts (
          source_id,
          artifact_kind,
          storage_bucket,
          storage_path,
          external_url,
          external_provider,
          external_id,
          provider_revision,
          root_alias,
          relative_path,
          observed_at,
          original_filename,
          mime_type,
          byte_size,
          content_sha256,
          retention_status,
          metadata
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
        returning *
      `,
      [
        input.sourceId,
        input.artifactKind,
        input.storageBucket ?? null,
        input.storagePath ?? null,
        input.externalUrl ?? null,
        input.externalProvider ?? null,
        input.externalId ?? null,
        input.providerRevision ?? null,
        input.rootAlias ?? null,
        input.relativePath ?? null,
        input.observedAt ?? null,
        input.originalFilename ?? null,
        input.mimeType ?? null,
        input.byteSize ?? null,
        input.contentSha256 ?? null,
        input.retentionStatus ?? "active",
        input.metadata || {},
      ]
    );
    return artifactFromRow(result.rows[0]);
  }

  async recordBrainLink(input: RecordSourceBrainLinkInput): Promise<SourceBrainLinkRecord> {
    const result = await this.pool.query<SourceBrainLinkRow>(
      `
        insert into brain.source_brain_links (
          source_id,
          brain_filename,
          relation,
          label,
          anchor,
          metadata
        )
        values ($1, $2, $3, $4, $5, $6)
        on conflict (source_id, brain_filename, relation, anchor) do update
        set label = excluded.label,
            metadata = excluded.metadata,
            updated_at = now()
        returning *
      `,
      [
        input.sourceId,
        input.brainFilename,
        input.relation,
        input.label ?? null,
        input.anchor || "",
        input.metadata || {},
      ]
    );
    return brainLinkFromRow(result.rows[0]);
  }

  recordStoredArtifact(
    sourceId: string,
    artifact: StoredArtifactRef,
    retentionStatus: SourceArtifactRetentionStatus = "active"
  ): Promise<SourceArtifactRecord> {
    return this.recordArtifact({
      sourceId,
      artifactKind: artifact.artifactKind,
      storageBucket: artifact.storageBucket,
      storagePath: artifact.storagePath,
      originalFilename: artifact.originalFilename,
      mimeType: artifact.mimeType,
      byteSize: artifact.byteSize,
      contentSha256: artifact.contentSha256,
      retentionStatus,
      metadata: artifact.metadata,
    });
  }

  async recordArtifactText(input: RecordArtifactTextInput): Promise<void> {
    await this.pool.query(
      `
        insert into brain.source_artifact_text (
          artifact_id,
          text_format,
          content,
          content_sha256,
          language
        )
        values ($1, $2, $3, $4, $5)
        on conflict (artifact_id) do update
        set text_format = excluded.text_format,
            content = excluded.content,
            content_sha256 = excluded.content_sha256,
            language = excluded.language,
            created_at = now()
      `,
      [
        input.artifactId,
        input.textFormat,
        input.content,
        contentHash(input.content),
        input.language || null,
      ]
    );
  }

  async listArtifacts(sourceId: string): Promise<SourceArtifactRecord[]> {
    const result = await this.pool.query<SourceArtifactRow>(
      `
        select *
        from brain.source_artifacts
        where source_id = $1
        order by created_at desc
      `,
      [sourceId]
    );
    return result.rows.map(artifactFromRow);
  }

  async listBrainLinks(sourceId: string): Promise<SourceBrainLinkRecord[]> {
    const result = await this.pool.query<SourceBrainLinkRow>(
      `
        select *
        from brain.source_brain_links
        where source_id = $1
        order by brain_filename, relation, anchor
      `,
      [sourceId]
    );
    return result.rows.map(brainLinkFromRow);
  }

  async listSourcePaths(brainId: string, category?: string): Promise<string[]> {
    const manifests = await this.listSourceManifests(brainId, category);
    return Array.from(
      new Set(manifests.flatMap((manifest) => manifest.paths).filter(Boolean))
    ).sort();
  }

  async listSourceManifests(
    brainId: string,
    category?: string
  ): Promise<SourceManifestRecord[]> {
    const result = await this.pool.query<SourceManifestRow>(
      `
        select
          s.id,
          s.brain_id,
          s.category,
          s.label,
          s.status,
          s.source_date,
          s.provenance_note,
          s.companion_path,
          s.metadata,
          s.created_at as source_created_at,
          s.updated_at as source_updated_at,
          a.id as artifact_id,
          a.source_id as source_id_row,
          a.artifact_kind,
          a.storage_bucket,
          a.storage_path,
          a.external_url,
          a.external_provider,
          a.external_id,
          a.provider_revision,
          a.root_alias,
          a.relative_path,
          a.observed_at,
          a.original_filename,
          a.mime_type,
          a.byte_size,
          a.content_sha256,
          a.retention_status,
          a.metadata as artifact_metadata,
          a.created_at as artifact_created_at
        from brain.sources s
        left join brain.source_artifacts a on a.source_id = s.id
        where s.brain_id = $1
          and ($2::text is null or s.category = $2)
        order by s.category, s.label, a.created_at desc nulls last
      `,
      [brainId, category || null]
    );

    const manifests = new Map<string, SourceManifestRecord>();
    for (const row of result.rows) {
      let manifest = manifests.get(row.id);
      if (!manifest) {
        manifest = {
          source: sourceFromRow({
            id: row.id,
            brain_id: row.brain_id,
            category: row.category,
            label: row.label,
            status: row.status,
            source_date: row.source_date,
            provenance_note: row.provenance_note,
            companion_path: row.companion_path,
            metadata: row.metadata,
            created_at: row.source_created_at,
            updated_at: row.source_updated_at,
          }),
          artifacts: [],
          brainLinks: [],
          paths: row.companion_path?.startsWith("sources/") &&
            row.companion_path.endsWith(".md") && isSafeRelativePath(row.companion_path)
            ? [normalizeSourcePath(row.companion_path)] : [],
        };
        manifests.set(row.id, manifest);
      }

      if (!row.artifact_id) continue;
      const artifact = artifactFromRow({
        id: row.artifact_id,
        source_id: row.source_id_row || row.id,
        artifact_kind: row.artifact_kind || "original",
        storage_bucket: row.storage_bucket,
        storage_path: row.storage_path,
        external_url: row.external_url,
        external_provider: row.external_provider,
        external_id: row.external_id,
        provider_revision: row.provider_revision,
        root_alias: row.root_alias,
        relative_path: row.relative_path,
        observed_at: row.observed_at,
        original_filename: row.original_filename,
        mime_type: row.mime_type,
        byte_size: row.byte_size,
        content_sha256: row.content_sha256,
        retention_status: row.retention_status || "pointer_only",
        metadata: row.artifact_metadata || {},
        created_at: row.artifact_created_at || row.source_created_at,
      });
      manifest.artifacts.push(artifact);
      const displayPath =
        artifact.metadata.local_path ||
        artifact.externalId ||
        artifact.storagePath ||
        manifest.source.metadata.local_path ||
        manifest.source.label;
      if (typeof displayPath === "string" && displayPath) {
        manifest.paths.push(normalizeSourcePath(displayPath));
      }
    }

    for (const manifest of manifests.values()) {
      manifest.paths = Array.from(new Set(manifest.paths)).sort();
    }

    const sourceIds = Array.from(manifests.keys());
    if (sourceIds.length > 0) {
      const links = await this.pool.query<SourceBrainLinkRow>(
        `
          select *
          from brain.source_brain_links
          where source_id = any($1::uuid[])
          order by source_id, brain_filename, relation, anchor
        `,
        [sourceIds]
      );
      for (const row of links.rows) {
        manifests.get(row.source_id)?.brainLinks.push(brainLinkFromRow(row));
      }
    }
    return Array.from(manifests.values());
  }

  async searchArtifactText(
    brainId: string,
    query: string,
    maxResults: number,
    discoveryExclusions?: string[]
  ): Promise<SourceTextSearchResult[]> {
    const trimmed = query.trim();
    if (!trimmed || maxResults <= 0) return [];
    const candidateTerms = sourceCandidateSearchTerms(trimmed);
    if (candidateTerms.length === 0) return [];
    const contentClauses = candidateTerms
      .map((_, index) => `t.content ilike $${index + 2} escape '\\'`)
      .join(" or ");
    const limitParam = candidateTerms.length + 2;

    const result = await this.pool.query<SourceTextSearchRow>(
      `
        select
          s.id as source_id,
          s.label as source_label,
          s.source_date::text as source_date,
          a.id as artifact_id,
          coalesce(
            a.metadata->>'local_path',
            a.external_id,
            a.storage_path,
            s.metadata->>'local_path',
            s.label
          ) as display_path,
          t.text_format,
          t.content
        from brain.source_artifact_text t
        join brain.source_artifacts a on a.id = t.artifact_id
        join brain.sources s on s.id = a.source_id
        ${discoveryExclusions ? archiveJoin(limitParam + 1) : ""}
        where s.brain_id = $1
          and (${contentClauses})
        order by s.category, s.label, t.created_at desc
        limit $${limitParam}
      `,
      [
        brainId,
        ...candidateTerms.map((term) => `%${escapeLikePattern(term)}%`),
        Math.max(maxResults * 4, 8),
        ...(discoveryExclusions ? [discoveryExclusions] : []),
      ]
    );

    const matches: SourceTextSearchResult[] = [];
    const rows = result.rows.map(row => ({
      row, path: normalizeSourcePath(row.display_path || row.source_label),
      lines: matchingLines(row.content, trimmed),
    }));
    while (matches.length < maxResults) {
      const before = matches.length;
      const seen = new Set<string>();
      for (const { row, path, lines } of rows) {
        if (seen.has(path)) continue;
        for (let step = lines.next(); !step.done; step = lines.next()) {
          const line = step.value;
          matches.push({
            sourceId: row.source_id,
            ...(discoveryExclusions ? { sourceDate: row.source_date } : {}),
            sourceLabel: row.source_label, artifactId: row.artifact_id,
            path, textFormat: row.text_format, ...line,
          });
          if (matches.length >= maxResults) return matches;
          if (discoveryExclusions) {
            seen.add(path);
            break;
          }
        }
      }
      if (before === matches.length || !discoveryExclusions) break;
    }
    return matches;
  }

  async readArtifactText(
    brainId: string,
    artifactId: string
  ): Promise<SourceArtifactTextRecord | null> {
    const result = await this.pool.query<SourceArtifactTextRow>(
      `
        select
          t.artifact_id,
          t.text_format,
          t.content,
          t.content_sha256,
          t.language,
          t.created_at
        from brain.source_artifact_text t
        join brain.source_artifacts a on a.id = t.artifact_id
        join brain.sources s on s.id = a.source_id
        where s.brain_id = $1
          and t.artifact_id = $2
        limit 1
      `,
      [brainId, artifactId]
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      artifactId: row.artifact_id,
      textFormat: row.text_format,
      content: row.content,
      contentSha256: row.content_sha256,
      language: row.language,
      createdAt: row.created_at.toISOString(),
    };
  }
}
