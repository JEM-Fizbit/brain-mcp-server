# CLAUDE.md

<!-- Last reviewed: 2026-06-18 -->

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository. Keep it aligned with `AGENTS.md`, which carries the Codex/Agents-facing version of the same project-specific guidance.

<!-- LAYERING: This file is injected alongside ~/.claude/CLAUDE.md (global).
     Do NOT repeat global rules here (git config, security, commit protocol, MCP globals).
     Only include project-specific context. -->

## Orchestration

For the knowledge architecture work, follow [project role settings](docs/ORCHESTRATOR.md) and the `orchestrator-handover` skill. Check both roles on every turn. Only the confirmed parent starts delivery sessions or updates shared records for this work. The independent companion owns findings and stays outside delivery and cleanup. Keep all operational records private.

## Project Context

brain-mcp-server is a generic, open-source MCP server (TypeScript) that serves Markdown-based AI Brain files to any MCP-compatible client over stdio (local subprocess) or HTTP (hosted, multi-tenant).

**Hosted (personal Claude/Codex connector):** `brain` → `https://jem-brain-mcp.fly.dev/mcp` (Fly.io + personal Supabase Postgres revision store + Supabase Storage). It serves only `ai-brain-jem`; local stdio is retained as the `brain-local` fallback. The dedicated ERS deployment serves `ers-brain`. Operator guide: `docs/hosted-client-cutover.md`.
**Local:** stdio only (`node dist/index.js`, `BRAIN_DIR` env) — fast path for local filesystem work and recovery.
**Status:** Production

> **Current topology:** the shared public server is personal-owned and reusable. JEM and ERS have permanently separate hosted deployments, identities, databases and artifacts. HTTP, revision-backed storage and owner administration are implemented; the historical Phase 1/2 kickoff is not a pending implementation instruction. See `docs/OWNERSHIP_AND_LIFECYCLE.md` and `docs/ROADMAP.md`. Company-wide expansion is held pending the structural stabilization and acceptance in `docs/specs/020-production-stabilization.md`.

---

## Runtime And Tooling

- Node 26.15.1 or later in 26.x (LTS "Lithium", end-of-life 30 April 2029) is the supported local, Docker, Fly and bundled-Monitor runtime. `Dockerfile` uses `node:26-slim`, `package.json` declares `engines.node`, TypeScript types are aligned to Node 26, and the release gate, image build and Monitor builders enforce that same minimum. Do not treat a different host default Node as the supported baseline without revalidating the hosted runtime path.
- npm is the package manager. `package-lock.json` is the lockfile and `package.json` pins `packageManager` to npm 11.21.3, the npm bundled with Node 26.15.1. Use `npm ci` for reproducible installs; use `npm install` only when intentionally changing dependencies or the lockfile.
- The operational system dependencies are larger than the npm graph: Docker, Fly CLI, Supabase Postgres/Storage access, Playwright chromium, macOS `launchctl`/LaunchServices/Full Disk Access for local operator apps, and Git as fallback/export history.
- Before running a command, classify it with [`docs/TOOLING.md`](docs/TOOLING.md): safe local check, local-state mutating, hosted/Postgres mutating, or deploy/secret-affecting.
- Do not run installs, hosted writes, source uploads, Fly deploys, migrations, seed scripts, or LaunchAgent/app installers as routine verification for docs/metadata-only work.

---

## Protocol Triggers

- OpenAI/ChatGPT/Codex custom MCP connector auth, stale Dynamic Client Registration, `unknown_client_id`, OAuth callback, or tool-surface recovery work: read [`docs/protocols/OPENAI_MCP_CONNECTOR_RECOVERY.md`](docs/protocols/OPENAI_MCP_CONNECTOR_RECOVERY.md) before planning or editing.
- Hosted remote MCP server, OAuth 2.1, Dynamic Client Registration, callback allow-list, JWT/session state, or connector-enrollment work: read [`docs/protocols/REMOTE_MCP_SERVICE_PATTERN.md`](docs/protocols/REMOTE_MCP_SERVICE_PATTERN.md) before planning or editing.
- Transport switch (`src/index.ts`), storage-backend selection (`activeBrainStore`/`BrainStore`), or local-vs-hosted client-naming/promotion-gate work: read [`docs/protocols/DUAL_TRANSPORT_MCP_SERVER.md`](docs/protocols/DUAL_TRANSPORT_MCP_SERVER.md) before planning or editing.

---

## Brain Access Precedence

For Brain context, status, file reads, searches, lint, log reads, and narrow Brain writes, reach for the hosted Brain MCP first. Treat `brain-local`, direct filesystem reads, and OneDrive/CloudStorage mirrors as fallback paths only.

- Use explicit `brain_id` whenever more than one Brain connector is available or the request could touch both. Use the personal deployment for `ai-brain-jem` and the dedicated ERS deployment for `ers-brain`. Platform work that affects both should check both explicitly without crossing their data or credentials.
- Read-only hosted tools are pre-approved for normal project work: sync status, context load, file read, search, file/source listing, log read, and lint/doctor once the relevant hosted tool is known to work for that Brain.
- Hosted writes remain governed by the normal Brain write rule: write only when the user explicitly asks to save/update/log, or when the task clearly requires a narrow project-memory update. Use the hosted tool path for the write unless it is unavailable and the user has approved fallback.
- If the hosted connector appears to expose only part of the tool surface, run tool discovery again before falling back. If hosted access is still unavailable or insufficient, say exactly which hosted call failed or was missing before using `brain-local` or local files.
- Do not silently switch to local access because hosted is slow. Use hosted as the authoritative path, report unusually slow hosted calls, and capture the performance issue in the relevant telemetry/backlog path when it affects operations.
- Do not print full Brain files unless the user explicitly asks. Return targeted excerpts, metadata, filenames, and conclusions.

---

## Roadmap & Backlog System

This project uses the layered roadmap/backlog/spec system. Universal protocol: [ai-knowledge/protocols/ROADMAP_AND_BACKLOG.md](https://github.com/JEM-Fizbit/ai-knowledge/blob/main/protocols/ROADMAP_AND_BACKLOG.md). Triggers are semantic — invoke whenever the user gestures at open work (capture, retrieval, promotion, ship); don't wait for the literal word "backlog."

### Sources (this project)

- `BACKLOG.md` in the [private Personal backlog repository](https://github.com/JEM-Fizbit/brain-mcp-server-backlog/blob/main/BACKLOG.md) is the canonical inbox for Personal open work. Use the Personal GitHub connection to edit that file on `main`. If you lack direct write access, submit the request through Personal Capture with that exact file URL as its destination.
- `docs/specs/NNN-slug.md` — promoted work briefs; archive at `docs/specs/archive/`.
- `docs/DECISIONS.md` — locked design decisions with rationale.

Minimum-stack adoption: no strategic roadmap or audit-doc layers configured. Add later via `.backlogrc` if the project grows enough to need them.

Brain supplies stable context; reading it does not authorise a write. Same-domain Capture preserves incoming requests/originals and tracks blocked filing; project backlogs, Asana and existing workspaces retain their work. General personal intake in JEM Brain `TASKS.md` is retired: use `capture-personal`; use `capture-ers` for private ERS intake. Curate only selected durable knowledge, never transient status, session handoffs or draft dumps. An attachment or “save this” alone does not select Brain ingestion. Follow the selected Brain's loader/operations guide and the [Capture boundary decision](docs/DECISIONS.md#2026-10-22--capture-owns-intake-brain-holds-selected-durable-knowledge).

The reusable server still exposes `brain_capture_item` (`brain_report_item` compatibility alias) and lints legacy Capture / Triage queues. Tool availability is not routing permission: use those tools only when the selected Brain's current contract explicitly permits that scope; ERS `TASKS.md` is limited to Brain content/ingestion/maintenance. Do not recreate general intake in Brain when Capture is unavailable.

Direct authorised session updates are primary. Capture is optional for deferred
or blocked handoffs, not a mandatory intermediary. Discover `brain_source_*`
capabilities for selected hosted sources; when enabled, the working session
preserves the original, reviews the exact candidate, applies and verifies it.
Narrow sourced corrections continue through `brain_update_file`. Source upload
activation remains a per-owner security decision; keep general original downloads
metadata-only and preserve normal role, evidence, CAS and retired-intake checks.
See [direct session ingestion](docs/specs/026-direct-session-source-ingestion.md).

### Verification commands (cite in every spec)

- `git diff --check` — whitespace sanity for docs/metadata-only changes
- `npm run build` — TypeScript compile (use for type-only changes)
- `npm test` — build + Node test runner (use for any logic change)
- JEM MCP tool changes require [live verification in both designated clients](docs/deploy-fly.md#jem-tool-verification) after deployment and before sign-off.

---

## Hosted Cockpit And Telemetry

The cockpit and menu-bar app remain loopback-only. Routine refresh is read-only; approved Maintenance actions may run lint, reviewed mechanical fixes and configured local restart controls as specified in `docs/hosted-cockpit.md`. They do not provide general Brain editing or conflict resolution. ERS access administration is a separate authenticated hosted Owner surface; the local cockpit links to it. Do not add public network binding or bypass either surface's authorization.

Use Supabase Postgres for hosted operational telemetry:

- user-facing hosted MCP latency samples belong in `brain.sync_events` with `event_type = 'hosted_mcp_latency'`;
- real hosted MCP server tool calls are the normal telemetry source and should use metadata `source = 'hosted_mcp_server'`;
- server tool-call telemetry should include `timingLayer = 'server_tool'`, `durationType = 'server_tool_handler'`, and bounded sanitized DB summaries/spans when Postgres work occurs. From `version: 4`, connection acquisition is its own `acquire` span rather than being billed to a SQL statement, every span carries `startOffsetMs`, and the summary reports `wallMs` (union of intervals) alongside `totalMs` (sum) so concurrent fan-out cannot overstate elapsed database time;
- DB telemetry may record operation/table names, durations, row counts, status, and bounded error text. It must not record SQL text, query parameters, file content, patch text, source content, or search query text;
- metadata version 5 measures callback-style SQL through completion and preserves the requesting operation across queued pool acquisition. Earlier versions can understate pooled-query duration and omit row counts/errors; do not use their tiny SQL timings to rule out database latency;
- hosted telemetry writes are best-effort and non-blocking by default so measurement does not add user-facing latency; use `BRAIN_HOSTED_MCP_LATENCY_AWAIT_DB_WRITE=1` only for explicit diagnostics;
- hosted OAuth client/session state belongs in Supabase Postgres via `BRAIN_OAUTH_STATE_STORE=postgres`; file-backed OAuth state is local/dev fallback only and should not be the Fly-hosted connector authority;
- auth failure telemetry should use metadata-only `brain.sync_events` rows with `event_type = 'hosted_mcp_auth'`. Record sanitized reason codes, HTTP status, and the non-secret OAuth `clientId` and `grantType` (raw `clientId` so it joins to the `oauth_state` `clients` registry; both `safeText`-sanitized — `clientId` is attacker-controlled on the failure path). Never record access tokens, refresh tokens, authorization headers, request bodies, client secrets, Brain content, SQL text, or connector payload content. `User-Agent`/IP and other network identifiers stay out (deferred + gated by the security review);
- a benign post-migration **stale connector** (a single *unregistered* `clientId` looping `unknown_client_id` on a `refresh_token` grant past `BRAIN_HOSTED_MCP_AUTH_STALE_GRACE_MINUTES`, default 10) is classified by `connectorState` and downgraded from `fail` to `warn` by both the doctor (`effectiveStatus`) and the alerter (`computeStaleConnector`); the downgrade is conservative — any ambiguity (multi-client, multi-reason, unknown registered set, short burst) keeps full severity;
- hosted auth-failure alerting is best-effort, non-blocking, and gated on `BRAIN_SLACK_BOT_TOKEN` (no-op without it); it posts via Slack `chat.postMessage` (warn → `BRAIN_SLACK_ALERT_CHANNEL`, fail → `BRAIN_SLACK_ALERT_DM`), with a per-severity cooldown. Alert dispatches use metadata-only `brain.sync_events` rows with `event_type = 'hosted_mcp_auth_alert'`, `kind = 'auth_alert'`, recording only severity, count, window, reason codes, HTTP status, channel, and ok — never tokens, headers, bodies, SQL text, or Brain content. The `hosted_mcp_auth_failures` doctor check shares the same window/thresholds (and the same stale-connector downgrade) so the cockpit verdict and Slack alerts agree;
- client-observed end-to-end samples from hosted smoke/test-drive flows should use metadata `source = 'hosted_mcp_client_e2e'` and `timingLayer = 'client_e2e'`;
- an explicit owner-requested local repair baseline may scope Monitor's current auth/latency assessment after fresh verification. Historical telemetry and the shared classifiers/thresholds remain intact; hosted Slack incident history is not reset. See `docs/hosted-cockpit.md` for evidence and rollback requirements;
- sync-wait telemetry is measured by hosted smoke/test-drive flows because it measures local-hosted propagation rather than one server tool handler;
- the cockpit should read Postgres telemetry first;
- `.brain-sync/hosted-mcp-latency.json` is a fallback cache only, used when Postgres is unavailable or explicitly enabled;
- do not introduce a new metrics database, daemon, or analytics service unless a backlog/spec promotion justifies it.

When changing launcher, LaunchAgent, cockpit, or telemetry behaviour, update `docs/hosted-cockpit.md` and relevant tests in the same change.

---

## Tech Stack

| Component | Technology |
|-----------|------------|
| Runtime | Node.js + TypeScript |
| Protocol | MCP (Model Context Protocol) via `@modelcontextprotocol/sdk` |
| Validation | Zod |
| Transport | stdio (local subprocess) |

---

## Development Commands

### Local Development
```bash
npm install              # Install dependencies
npm run build            # Compile TypeScript
npm run dev              # Watch mode
npm run start            # Run server
npm run inspector        # Test with MCP Inspector
```

---

## Architecture Overview

### Core Data Flow
```
Claude Client → stdio → MCP Server → local filesystem (BRAIN_DIR) → response
                                    → git operations (commit/push)
```

### Directory Structure
```
brain-mcp-server/
├── src/
│   ├── index.ts          # Entry point, transport select (stdio/HTTP), server boot
│   ├── mcp-server.ts     # MCP server construction + tool registration wiring
│   ├── constants.ts      # Paths, limits, config
│   ├── search-match.ts   # Shared search/match helper
│   ├── search-ranking.ts # Search result ranking
│   ├── http/             # Cloud (HTTP) transport
│   │   ├── server.ts     # HTTP MCP server
│   │   └── mcp-auth.ts   # Per-request auth for the HTTP transport
│   ├── oauth/            # OAuth 2.1 provider (GitHub IdP, PKCE, JWT, DCR)
│   │   ├── config.ts · metadata.ts · register.ts     # discovery + dynamic client registration
│   │   ├── github.ts · pkce.ts · crypto.ts · jwt.ts · token.ts  # auth-code/PKCE/token flow
│   │   └── state.ts · postgres-state.ts              # in-memory + Postgres-backed OAuth state
│   ├── services/         # Core logic. Highlights:
│   │   ├── brain.ts · brain-store.ts · active-brain-store.ts · revision-brain-store.ts  # Brain access + multi-tenant store abstractions
│   │   ├── git.ts · log.ts · task-intake.ts          # git ops, change log, TASKS capture/triage
│   │   ├── lint.ts · lint-fix.ts · lint-apply.ts     # health checks + autofix
│   │   ├── ingest.ts · inbox.ts · issues.ts          # source ingestion, inbox scan, GH issue checks
│   │   ├── registry.ts                               # brain registry
│   │   ├── active-artifact-store.ts · auto-sync.ts   # artifact store selection, background sync
│   │   ├── auth-alert.ts · auth-telemetry.ts · operation-telemetry.ts · tool-telemetry.ts  # alerts + telemetry
│   │   └── pooler.ts · request-context.ts · runtime-config.ts · date.ts · slack.ts  # infra helpers
│   ├── semantic/         # Hosted semantic retrieval (spec 027): config, chunker, OpenAI provider, pgvector store, background indexer, hybrid fusion
│   ├── sources/          # Ingested-source store (index.ts, postgres-source-store.ts, types.ts)
│   ├── sync/             # Local-first ↔ hosted revision sync
│   │   ├── local-sync-agent.ts · cli.ts · hash.ts    # sync agent + CLI + content hashing
│   │   └── file-/memory-/postgres-revision-store.ts  # revision-store backends
│   ├── artifacts/        # Binary artifact store (local + Supabase backends, hash/path/types)
│   ├── schemas/
│   │   └── tools.ts      # Zod schemas for all tool inputs
│   └── tools/
│       ├── registry.ts   # brain_list_brains, brain_describe
│       ├── semantic.ts   # brain_semantic_index, brain_semantic_search
│       ├── sync.ts       # brain_sync_status, brain_list_conflicts, brain_resolve_conflict
│       ├── context.ts    # brain_load_context, brain_read_file
│       ├── update.ts     # brain_update_file, brain_commit
│       ├── status.ts     # brain_list_files, brain_search, brain_list_sources
│       ├── log.ts        # brain_log, brain_read_log
│       ├── tasks.ts      # brain_capture_item, brain_report_item alias
│       ├── lint.ts       # brain_lint
│       ├── ingest.ts     # brain_prepare_ingest, brain_ingest, brain_ingest_complete
│       ├── inbox.ts      # brain_scan_inbox
│       └── index.ts      # Tool registration barrel
└── dist/                 # Compiled output
```

### Tools (discover the current registry and capabilities)

Registered in `src/tools/index.ts` across the registry, semantic, sync, context, update, status, log, tasks, lint, ingest, and inbox modules.

**Registry:**
- `brain_list_brains` — List the Brains the caller can reach, with metadata
- `brain_describe` — Describe a single Brain (id, type, integration mode, role, metadata)

**Semantic search:**
- `brain_semantic_index` — Owner-only reconcile of the hosted pgvector index (spec 027); the hosted process also reconciles in the background
- `brain_semantic_search` — Meaning-based search over curated Brain files and sources
- Both run only on a hosted deployment that sets `BRAIN_SEMANTIC_BACKEND=pgvector` with `OPENAI_API_KEY`; elsewhere they refuse (`semantic_index_not_enabled` / `revision_store_required`). `brain_search` fuses semantic matches in when enabled and falls back to keyword results with a notice.

**Sync / conflicts:**
- `brain_sync_status` — Hosted sync health: provider, hosted file count, open conflicts, latest cursor
- `brain_list_conflicts` — List open sync conflicts
- `brain_resolve_conflict` — Resolve a sync conflict (per `docs/conflict-resolution.md`)

**Core:**
- `brain_load_context` — Entry point: returns loader + NOW.md + nudges (stale lint, stale/oversized Capture / Triage Queue, open maintenance issues, pending inbox files). Nudges are emitted on every transport; the inbox nudge is skipped on non-filesystem backends, which have no host inbox, rather than reported as empty.
- `brain_read_file` — Read a specific Brain file by name. Accepts `scope`: "brain" (default) or "sources" to read from the source archive instead.
- `brain_update_file` — Write changes to a Brain file (replace, append, or patch with find-and-replace)
- `brain_delete_file` — Soft-delete a Brain file (tombstone revision; recoverable). Refuses `00_loader.md`/`NOW.md`; warns about inbound `[[wikilinks]]` that will dangle (spec 011)
- `brain_rename_file` — Atomically rename/move a Brain file (create-new + tombstone-old) and rewrite unambiguous inbound `[[wikilinks]]`. Refuses protected files and live-target overwrite (spec 011)
- `brain_restore_file` — Restore a previously-deleted Brain file to its last content, hosted only (spec 011)
- `brain_commit` — Git commit (optionally push)
- `brain_list_files` — List all Brain vault files with staleness metadata
- `brain_list_sources` — List files in the source archive, optionally filtered by category
- `brain_search` — Search across files. Exact keyword matches are preferred; normalized fallback handles spacing, punctuation, camel-case, and common lookup wording. Accepts `scope`: "brain" (default), "sources", or "all".

**Direct selected-source ingestion (enabled hosted deployments):**
- `brain_source_prepare` — Reserve original identity and accept bounded UTF-8 text or issue a scoped binary upload grant.
- `brain_source_review` — Verify original custody and inspect exact source/index/knowledge candidates.
- `brain_source_apply` — Apply the session-reviewed digest atomically under existing authority; no extra per-fact approval.
- `brain_source_status` — Read the caller-bound job, receipt and current companion baseline.

**Operations:**
- `brain_log` — Append an entry to the Brain change log (LOG.md)
- `brain_read_log` — Read recent change log entries
- `brain_capture_item` — Generic compatibility tool for a Brain `TASKS.md` Capture / Triage Queue; use only where that Brain's current contract permits the scope. JEM general intake is retired and routes through Personal Capture; ERS tasks here are Brain-scoped only.
- `brain_report_item` — Compatibility alias for `brain_capture_item`.
- `brain_lint` — Health check: bloat, staleness, orphans, drift, capture queue, unindexed working binaries, plus advisory reconcile candidates (cross-file contradictions; detection only, not counted — spec 025). Auto-logs the pass.
- `brain_prepare_ingest` — Read-only backend/category/capability preflight. Call before any ingestion-related write.
- `brain_ingest` — Filesystem-backed source analysis/save. Postgres-backed Brains route source custody through their operator workflow.
- `brain_ingest_complete` — Complete filesystem provenance and inbox cleanup after preflight. Hosted revision logging remains available through `brain_log`.
- `brain_scan_inbox` — List a filesystem-backed inbox; hosted Postgres output explicitly reports that operator-side inbox state is not observable.

---

## Environment Variables

| Variable | Description | Default |
|----------|-------------|----------|
| `BRAIN_DIR` | Path to Brain markdown files directory | `~/Projects/ai-brain-jem/brain` |
| `BRAIN_GITHUB_REPO` | GitHub repo for issue checks (owner/name) | `JEM-Fizbit/ai-brain-jem` |
| `BRAIN_SOURCES_DIR` | Path to the `sources/` archive (sibling of `brain/`) | `~/Projects/ai-brain-jem/sources` |
| `BRAIN_SYNC_MAX_DELETES` | Guarded sync (spec 011): max confirmed local deletions auto-applied per cycle; a larger batch is skipped for operator review | `5` |
| `BRAIN_SYNC_MAX_DELETE_PCT` | Guarded sync (spec 011): max % of tracked files auto-deleted per cycle before the mass-delete guard trips | `10` |
| `BRAIN_SEMANTIC_BACKEND` | Hosted only: `pgvector` enables spec 027 semantic retrieval for the deployment's own `BRAIN_ID` (needs `OPENAI_API_KEY` as a Fly secret and the `2026-12-05_001_semantic_chunks.sql` migration) | unset (off) |
| `BRAIN_SEMANTIC_EXCLUDE_SOURCE_CATEGORIES` | Source categories never embedded | `personal` |
| `BRAIN_MONITOR_CONFIG_FILE` | Owner-only Brain Monitor config that supplies per-Brain credentials to the sync CLI and operator scripts; with several profiles `BRAIN_ID` must be explicit, and a profile never overrides an explicit conflicting shell value | unset |

---

## Common Gotchas

1. **Path traversal**: All filename inputs are validated — no `..`, no absolute paths, must end in `.md`
2. **Git operations**: Server uses existing SSH config (`github-personal` alias) for push. No credentials stored.
3. **stdio transport**: All logging goes to stderr (MCP convention). Never write to stdout except MCP protocol messages.

## Capability and write preconditions

Policy-enrolled Brains require observed `write_context` for durable corrections;
source-backed updates remain automatic with optional retrospective log review.
Use the selected Brain's policy from `brain_describe`; never invent per-fact
approval or bypass retired intake. See [write admission and routing](docs/backend-capabilities.md#spec-023-write-admission).

Use `brain_describe` for endpoint support before selecting an operation or requesting approval. Manual inbox custody and filesystem access are independent of MCP roles. Follow `docs/backend-capabilities.md` for support, effects, authorization and observations. Replacements must carry the `revision_id` from the read used for review as `expected_revision` (`new` only for creation); conflict resolution also requires the reviewed hosted revision. A stale refusal requires a fresh review, never an automatic retry with the new head. Local sync retains displaced bytes under `.brain-sync-recovery/`; do not silently delete those records.

## Reason-aware authentication alert contract

Reason-aware auth reporting (v1.12.5): only `missing_bearer` events are classified as anonymous rejections. They remain in the original telemetry and Auth panel; below the existing fail-count threshold they are informational, and at that threshold (default 10/60m) they produce an anonymous-activity warning/channel review, never a credential-failure DM. Caller origin remains unknown. Other/unknown/incomplete reason evidence counts conservatively toward credential/authentication rejection thresholds (default warn 3, fail 10), independently of anonymous counts. Both Slack and Doctor use the same pure classifier. Slack includes the exact runtime Brain id. Successful dispatch metadata v2 adds category and last observed category-event timestamp, with owner-scoped durable dedup; legacy dispatches are interpreted without rewriting them. After the existing 30m cooldown, continued incidents notify only for a newly observed reason or at least doubled count with a new event; a cleared-window new incident may notify again. Credential warn-to-fail escalation remains immediate. Failed sends do not consume the dedup state. No auth enforcement, secrets, network-identifier collection, watcher or access change is included.
