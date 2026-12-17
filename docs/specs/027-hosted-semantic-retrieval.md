# 027 — Hosted semantic retrieval (real embeddings)

**Status:** live on JEM since v1.17.0 (5 December 2026); ERS off pending its AI-tool inventory entry
**Source:** private backlog line "pgvector Tier-1 semantic backend (real embeddings, hosted)"
**Roadmap link:** ad-hoc (P3 in the July 2026 platform review)
**Decisions impact:** locks the embedding provider, vector schema and hybrid ranking for hosted Brains
**Owner decisions:** John, 2–5 December 2026: use the production-grade provider (OpenAI); JEM first, ERS after its AI-tool inventory entry. Defaults taken where he did not choose: `text-embedding-3-large`, curated files plus sources.

## Problem

`brain_semantic_*` is not semantic. Its local index counts words into 128
hashed buckets (`src/services/semantic.ts`). It covers only `sources/`, needs
the operator Mac, and refuses on hosted. Hosted `brain_search` is Postgres
`simple` full-text search, which requires every query word to appear and has no
stemming or synonyms.

Retrieval eval, 5 December 2026: 36 private JEM cases, `npm run eval:brain:retrieval`.

| Retriever, query form | Paraphrase hit@5 (30) | Exact-term hit@5 (6) | Paraphrases with no results |
|---|---|---|---|
| Hosted, natural question | 0% | 100% | 29 of 30 |
| Hosted, agent keyword query | 7% | 100% | 26 of 30 |
| Local ranker, agent keyword query | 7% | 100% | 26 of 30 |

The backlog's trigger was "evals show keyword search failing on paraphrase or
recall". It has now fired. Caveat: agents normally reach a file through the
loader's routing first (the routing eval passes), so search is the fallback. The
real cost is that the fallback fails silently whenever the wording differs.

## Design

- **Store:** migration `db/migrations/2026-12-05_001_semantic_chunks.sql`
  enables `vector` in the `extensions` schema (0.8.2 available on JEM, not yet
  installed) and adds the private, runtime-only `brain.semantic_chunks` table:
  `brain_id`, `scope` (brain | sources), `document_key`, `source_artifact_id`,
  `document_sha256`, `chunk_ordinal`, `heading`, `char_start`, `char_end`,
  `model`, `embedding vector(1536)`, `indexed_at`.
  - Use an HNSW cosine index.
  - Don't store chunk text: hydrate it from the current revision at query time.
    This keeps one copy of the content and enforces deletion and visibility through
    the existing rows.
- **Model:** OpenAI `text-embedding-3-large` with `dimensions: 1536`, which fits
  the standard pgvector HNSW limit. Re-check the price at build; the expected
  cost is under $0.10 for the whole JEM corpus (~0.6 MB of text).
- **Chunking (v1.18.0, layout `passages-v2`):** each row is one answerable
  passage: a paragraph, a top-level list item with its sub-items, or a table
  row. Tiny neighbours in the same section merge up to 160 characters; anything
  over 1,200 characters splits at a line boundary. Each passage is embedded with
  its file, heading path and (for table rows) the table's header row, so short
  passages keep their meaning. Heading-only text is not a passage.
- **Indexing:** a background reconcile in the hosted process (at startup, then
  every `BRAIN_SEMANTIC_RECONCILE_MS`, default 60 s) compares each live
  document's content hash with the indexed one, re-embeds only changed
  documents, and removes rows for deleted or renamed files.
  - Writes never wait on it. Queries drop any row whose document hash no longer
    matches, so an edited or deleted file never surfaces stale text.
  - The startup run is the backfill; `brain_semantic_index` is the explicit
    owner-only reconcile.
  - The doctor's report-only `semantic_index` check shows stale and unindexed
    counts.
- **Query:** `brain_semantic_search` runs on hosted. `brain_search` gains hybrid
  ranking: keyword and vector candidates fused by reciprocal rank. Exact-term
  results must not get worse.
  - If the provider fails or times out, search returns keyword results and says
    semantic results were unavailable.
- **Results (v1.18.0):** search fetches the top max(4×topK, 40) passages in
  one query and clusters them: passages join a result only when they share a
  file and heading path and sit within 1,200 characters of each other, at most
  four per result, shown in document order with `…` between non-adjacent
  passages. (v1.18.1 added the proximity rule: unheaded sources such as PDFs
  are a single section, and v1.18.0 merged every hit in one into a ~10k-character
  result.) Relevance comes
  from the index itself, so there is no second scoring call and no tuned trim
  threshold (this replaced the v1.17.1–v1.17.2 query-time excerpting, which
  cost a second embeddings call, ~300 ms median). Identical source passages
  stored under two artifacts are shown once. Query embeddings are cached in
  process (LRU, 256 entries); concurrent requests for the same exact trimmed
  query share their in-flight embedding request, and failed requests can retry.
  Keyword and semantic retrieval run concurrently before the same fusion step.
  Candidate documents are hydrated in one current-revision query per scope,
  preserving the hash checks, candidate budget, ordering, passage grouping,
  deletion filtering and live-content hydration. Result text is not cached.
- **Layout changes are blue/green:** the `model` column holds the index key,
  `<model>@<layout>`. A new layout builds alongside the old one; search keeps
  serving the old key until every live document is indexed under the new one,
  then rows under other keys are retired. A half-built index is never served,
  and the doctor shows `building_new_layout` meanwhile.
- **Scope:** curated Brain files plus the source archive. Exclude operational and
  archive files (the same rule as search), sync-recovery copies, and any source
  category listed in `BRAIN_SEMANTIC_EXCLUDE_SOURCE_CATEGORIES` (default
  `personal`). The switch is per deployment: `BRAIN_SEMANTIC_BACKEND=pgvector`,
  the deployment's own `BRAIN_ID`, the Postgres revision store and
  `OPENAI_API_KEY` must all be present; anything less refuses with
  `semantic_index_not_enabled`.
- **Secrets and telemetry:** one key per deployment, held as a Fly secret named
  `OPENAI_API_KEY`. The JEM key comes from John's personal account; ERS will
  get its own. Telemetry records model, chunk count, token count, duration and
  status only, never text or queries.
- **Local path:** delete the hashed-token index. `brain-local` reports semantic
  search as hosted-only, using the existing capability refusal.

## Acceptance criteria

- On JEM, paraphrase hit@5 is at least 70% and exact-term hit@5 stays 100% on the
  private case set. Report MRR alongside.
- A write is searchable semantically within 2 minutes. A deleted file never
  appears in results.
- With the provider forced to fail, `brain_search` still returns keyword results
  and flags the degradation.
- No chunk text, query text or key appears in telemetry, logs or the cases repo.
- The ERS deployment stays off until its AI-tool inventory entry exists.

## Results on JEM, 5 December 2026

v1.17.0 deployed through the guarded release. The startup reconcile and the next
background run indexed all 115 live documents (1,300 chunks) within about a
minute, and the doctor reports `semantic_index` current. The Node process peaked
at 109 MB, leaving 340 MB free on the 512 MB VM. No reconcile failures were
logged.

| Retriever, query form | Paraphrase hit@5 (30) | Exact-term hit@5 (6) | MRR (all 36) |
|---|---|---|---|
| Hosted keyword only, natural question (before) | 0% | 100% | — |
| Hybrid, natural question | 100% | 100% | 0.94 |
| Hybrid, agent keyword query | 100% | 100% | 0.90 |

The acceptance bar was paraphrase hit@5 ≥70% with exact-term hits unchanged;
both are met. The natural-question run started while the backfill was still
finishing (94 of 115 documents indexed). A live `brain_search` through the
personal connector returned the matching work-style section first for a
question that shares no wording with it. The key is a service-account key
scoped to the `JEM Brain` OpenAI project, held only in the Fly secret.

## Passage index on JEM, 6 December 2026

v1.18.0 built the `passages-v2` layout alongside the old one in 54 seconds:
115 documents, 2,992 passages, 310k tokens. Search kept serving the old rows
until the build was complete, then the 1,300 old rows were retired. The Node
process peaked at 140 MB, with 339 MB still available. v1.18.1 added the
proximity rule. Measured on the live machine (8 questions, median / max):

| | v1.17.2 (chunks + excerpt call) | v1.18.1 (passages) |
|---|---|---|
| Semantic search, new query | ~530 ms / ~1.1 s | 236 ms / 425 ms |
| Semantic search, repeated query | same | 52 ms / 68 ms |
| Largest of 5 results | up to 1,800 chars, then trimmed | median 2.4k / max 3.4k chars |

| Hybrid eval (36 cases) | Paraphrase hit@5 | Exact hit@5 | MRR |
|---|---|---|---|
| Natural question | 100% | 100% | 0.94 (was 0.94) |
| Agent keyword query | 100% | 100% | 0.86 (was 0.90) |

Every expected file is still in the top five. Keyword-style queries rank the
expected file slightly lower on average: the 0.04 MRR gap is about three of 36
cases moving from first to second place. One explanation was tested and
rejected: making fusion treat a keyword line inside a semantic passage as the
same result lowered MRR further (0.86 to 0.81 agent query, 0.94 to 0.91
natural question), so fusion stays line-exact. No change is warranted on this
evidence; re-check it when the eval set grows.

## Search latency repair — 12 December 2026

The v1.19.1 release removes serial waits without changing retrieval quality:
keyword and semantic retrieval overlap, candidate documents hydrate in batches,
and simultaneous identical queries share one embedding request. The embedding
provider, model, dimensions, scopes, candidate counts, full passage text, hash
checks and reciprocal-rank fusion remain unchanged. Nothing caches result text
or returns a faster keyword-only answer in place of successful semantic recall.

Read-only comparisons ran inside JEM's existing Fly machine against its live
index, alternating baseline/candidate order. The existing private 36-case eval
plus six fresh controls covered Brain, sources and combined searches. Using the
same query vectors, **all 84 full result comparisons were identical** across two
passes; the expected file was in the top five for **36/36 cases on each pass**.

| Measurement | Baseline | Candidate |
|---|---:|---:|
| Semantic retrieval excluding embedding, 84 samples, median / p95 | 65 / 83 ms | 20 / 30 ms |
| Full search, uncached query embeddings, 12 controls, median / p95 | 288 / 1,421 ms | 206 / 624 ms |
| Full search, cached repeats, 12 controls, median / p95 | 115 / 153 ms | 73 / 107 ms |

Full search means keyword retrieval, semantic retrieval and fusion inside the
server; it excludes the MCP client's network/auth overhead. The 12-query p95 is
the largest sample, not a long-run latency guarantee. Those 24 full-search
baseline/candidate comparisons also returned identical results. New unique
queries still depend on the external embedding service; its delay is not removed
or hidden with a shorter fallback timeout. No alarm threshold or history changed.

The investigation also found an instrumentation defect: pooled callback-style
queries were measured at submission rather than completion. Metadata version 5
corrects this and attributes queued acquisition to the original caller. Earlier
tiny SQL timings cannot establish that the database contributed no delay.

Verification: the full Node 26 suite passed (706 passes, 16 optional skips), and
the semantic pgvector lifecycle test separately passed on a disposable local
Postgres 17 fixture, including edits, deletions, excluded sources and layout
cutover. No production schema, data, secret or service-size change is needed.

**Live receipt:** JEM's guarded release completed at **00:48:44 UTC on
12 December**, annotated tag `v1.19.1`, source `8e574f3`. Public health reports
v1.19.1. Twelve authenticated MCP searches across Brain, sources and combined
scopes succeeded with semantic results available; every repeat returned the
same text and ordering. The six uncached searches measured **351 ms median /
677 ms maximum**; their six cached repeats measured **114 ms median / 242 ms
maximum**. All twelve telemetry rows are metadata version 5 with nonzero
completed-query row counts. Both Brains' sync checks passed with zero conflicts;
ERS still reports v1.16.4 and was not deployed.

The Monitor retains its preceding 240-operation latency history and its
one-hour authentication-failure window. At the 00:50 fresh check it still
reported historical slow reads and the earlier, now-inactive token failures.
The new release does not delete observations, raise thresholds or fabricate
fast traffic to make that history green. The live search measurements above
verify the repair; the badge is not a release-specific latency measurement.

Session closeout: [savepoint](../savepoints/2026-12-05-hosted-semantic-retrieval.md).

## Rollout

1. Merge the code. The production migration (`create extension vector`, the new
   table and index) is flagged before it runs on JEM.
2. Set the JEM key, deploy through the guarded release, backfill, then run the
   eval against hosted.
3. ERS follows the same steps after the policy step.

## Out of scope

Re-ranking models, answer generation, cross-Brain search, and moving the
local-filesystem search.

## Verification

`npm test` (unit tests in `test/semantic-unit.test.mjs`; the pgvector lifecycle
test `test/semantic-postgres.test.mjs` runs when
`BRAIN_SEMANTIC_TEST_DATABASE_URL` points at a disposable Postgres with
pgvector), `npm run eval:brain:retrieval -- --cases ~/Projects/ai-brain-jem/evals/retrieval-cases.json --retriever hybrid`
(needs `OPENAI_API_KEY` in the environment), and the hosted doctor.
