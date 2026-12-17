# Hosted semantic retrieval — session closeout

**Date:** 5–6 December 2026, closed 17 December 2026 (Europe/London)

**Status:** complete and live on JEM; ERS held until John's cross-licence with ERS is signed.
**Releases from this session:** v1.17.0–v1.18.1 (semantic retrieval). v1.19.0 (Node 26) shipped from a child session it started. Later sessions advanced `main` to v1.19.1.
**Verified baseline at closeout:** public `main` at `25811ff` before this savepoint. On 17 December the JEM Doctor passed with no non-pass checks, and `semantic_index` was current at 2,993 passages. This checkpoint is the commit that contains this file; it is not a new application build.

## What was completed

- **Hosted semantic retrieval on JEM** ([spec 027](../specs/027-hosted-semantic-retrieval.md)), using pgvector and OpenAI `text-embedding-3-large` at 1536 dimensions.
  - `brain_search` merges keyword and semantic results; `brain_semantic_search` is semantic only.
  - Hybrid eval on 36 cases: paraphrase hit@5 rose from 0% (keyword only) to 100%, and exact-term hits stayed at 100%.
- **Passage index (v1.18.x):** the index stores paragraphs, list items and table rows, each embedded with its heading context.
  - A search makes one embedding call and one database query, and repeated queries are cached.
  - Live median latency: 236 ms for a new query, 52 ms for a repeat, against ~530 ms before.
  - Results group nearby passages in one section, at most four per result (v1.18.1 fixed PDFs merging into one result).
- **Blue/green layout changes:** the index key is stored in the `model` column. A new layout is served only once it is complete; then the old rows are retired.
- **Guarded deploy fallback:** `BRAIN_FLY_BUILDER=fly` uses Fly's own builder when the default Depot builder fails ([TOOLING](../TOOLING.md)).
- **Records:** [deploy log](../deploy-fly.md) and the personal assets register (the `JEM Brain` OpenAI project, $5/month hard limit, confirmed by John).

## Settled decisions

- The OpenAI key lives only in the Fly secret `OPENAI_API_KEY` on `jem-brain-mcp`; it is never stored locally. ERS gets its own key.
- Fusion stays line-exact. Span-aware fusion was tested on the live index and rejected because it lowered MRR (agent query 0.86 → 0.81).
- The agent-query MRR dip (0.90 → 0.86) amounts to about three cases moving from first to second place; every expected file is still in the top five. Re-check when the eval set grows.
- **No `ers-brain-mcp` update of any kind until the cross-licence is signed** (John, 6 December).

## Remaining work

The [private backlog](https://github.com/JEM-Fizbit/brain-mcp-server-backlog/blob/main/BACKLOG.md) holds two URGENT ERS items, both gated on the cross-licence and run in this order:

1. ERS Node 26 rollout: v1.16.4 → v1.19.x, plus a signed portable Monitor.
2. ERS semantic retrieval switch-on: inventory entry, ERS-owned key, migration under John's approval and the security gate, then deploy and eval.

Risk: the ERS server's Node 22 loses security support on 30 April 2027.

## Checks and artifacts

- Checks run: full `npm test` before each release, the pgvector integration test against a throwaway local Postgres 18, the 36-case hybrid eval and latency probes on the live machine, and the Doctor.
- The eval cases are private, in `ai-brain-jem/evals/retrieval-cases.json`, and are never committed here.
- Local `brew` `postgresql@18` and `pgvector` stay installed by John's choice. The throwaway cluster lived in a session scratchpad and may be gone.
