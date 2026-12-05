-- Spec 027. Hosted semantic retrieval: one embedding per chunk of each live
-- Brain file and source text. Chunk text is not stored; search hydrates it from
-- the current revision or source text and drops any row whose document hash no
-- longer matches, so deletes, edits and visibility follow the existing rows.
-- Apply separately with each deployment's database owner after approval.
begin;
create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create table if not exists brain.semantic_chunks (
  brain_id text not null references brain.brains(id) on delete cascade,
  scope text not null check (scope in ('brain','sources')),
  document_key text not null check (length(document_key) between 1 and 1024),
  source_artifact_id uuid,
  document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  chunk_ordinal integer not null check (chunk_ordinal >= 1),
  heading text check (heading is null or length(heading) <= 1000),
  char_start integer not null check (char_start >= 0),
  char_end integer not null check (char_end > char_start),
  model text not null check (length(model) between 1 and 100),
  embedding extensions.vector(1536) not null,
  indexed_at timestamptz not null default now(),
  primary key (brain_id, model, scope, document_key, chunk_ordinal),
  check ((scope = 'sources') = (source_artifact_id is not null))
);
alter table brain.semantic_chunks enable row level security;
revoke all on brain.semantic_chunks from public, anon, authenticated, brain_runtime;
grant select, insert, update, delete on brain.semantic_chunks to brain_runtime;
grant usage on schema extensions to brain_runtime;
drop policy if exists brain_runtime_semantic_chunks on brain.semantic_chunks;
create policy brain_runtime_semantic_chunks on brain.semantic_chunks
  for all to brain_runtime using (true) with check (true);
create index if not exists semantic_chunks_embedding_hnsw
  on brain.semantic_chunks using hnsw (embedding extensions.vector_cosine_ops);
create index if not exists semantic_chunks_documents
  on brain.semantic_chunks (brain_id, model, scope, document_key, document_sha256);
comment on table brain.semantic_chunks is
  'Derived embedding index (spec 027). No chunk text, queries or keys. Rebuildable from current revisions and source texts at any time.';
commit;
