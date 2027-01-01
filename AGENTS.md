# AGENTS.md

This file provides project-specific guidance for Codex and other agentic coding tools in this repository.

Keep this file aligned with `CLAUDE.md`. Global/user-level operating rules live outside this repo; do not duplicate them here unless they are project-specific.

## Orchestration

For the knowledge architecture work, follow [project role settings](docs/ORCHESTRATOR.md) and the `orchestrator-handover` skill. Check both roles on every turn. Only the confirmed parent starts delivery sessions or updates shared records for this work. The independent companion owns findings and stays outside delivery and cleanup. Keep all operational records private.

## Project Context

`brain-mcp-server` is the MCP server for Markdown-based AI Brain systems. It supports:

- local stdio operation against a filesystem Brain;
- hosted HTTP MCP operation on Fly.io;
- Supabase Postgres as the hosted revision, sync, source metadata, and operational telemetry store;
- Supabase Storage for source/artifact bytes.

The personal hosted Brain is the normal remote path for `ai-brain-jem`; the dedicated ERS deployment serves `ers-brain`. Local stdio remains the recovery and local-filesystem fallback.

**Ownership & lifecycle:** this public codebase remains personal-owned and reusable, while the personal and ERS deployments are permanently isolated by owner. See [`docs/OWNERSHIP_AND_LIFECYCLE.md`](docs/OWNERSHIP_AND_LIFECYCLE.md).

## Runtime And Tooling

- Node 26.15.1 or later in 26.x (LTS "Lithium", end-of-life 30 April 2029) is the supported local, Docker, Fly and bundled-Monitor runtime. `Dockerfile` uses `node:26-slim`, `package.json` declares `engines.node`, TypeScript types are aligned to Node 26, and the release gate, image build and Monitor builders enforce that same minimum. Do not treat a different host default Node as the supported baseline without revalidating the hosted runtime path.
- npm is the package manager. `package-lock.json` is the lockfile and `package.json` pins `packageManager` to npm 11.21.3, the npm bundled with Node 26.15.1. Use `npm ci` for reproducible installs; use `npm install` only when intentionally changing dependencies or the lockfile.
- The operational system dependencies are larger than the npm graph: Docker, Fly CLI, Supabase Postgres/Storage access, Playwright chromium, macOS `launchctl`/LaunchServices/Full Disk Access for local operator apps, and Git as fallback/export history.
- Before running a command, classify it with [`docs/TOOLING.md`](docs/TOOLING.md): safe local check, local-state mutating, hosted/Postgres mutating, or deploy/secret-affecting.
- Do not run installs, hosted writes, source uploads, Fly deploys, migrations, seed scripts, or LaunchAgent/app installers as routine verification for docs/metadata-only work.

## Protocol Triggers

- OpenAI/ChatGPT/Codex custom MCP connector auth, stale Dynamic Client Registration, `unknown_client_id`, OAuth callback, or tool-surface recovery work: read [`docs/protocols/OPENAI_MCP_CONNECTOR_RECOVERY.md`](docs/protocols/OPENAI_MCP_CONNECTOR_RECOVERY.md) before planning or editing.
- Hosted remote MCP server, OAuth 2.1, Dynamic Client Registration, callback allow-list, JWT/session state, or connector-enrollment work: read [`docs/protocols/REMOTE_MCP_SERVICE_PATTERN.md`](docs/protocols/REMOTE_MCP_SERVICE_PATTERN.md) before planning or editing.
- Transport switch (`src/index.ts`), storage-backend selection (`activeBrainStore`/`BrainStore`), or local-vs-hosted client-naming/promotion-gate work: read [`docs/protocols/DUAL_TRANSPORT_MCP_SERVER.md`](docs/protocols/DUAL_TRANSPORT_MCP_SERVER.md) before planning or editing.

## Brain Access Precedence

For Brain context, status, file reads, searches, lint, log reads, and narrow Brain writes, reach for the hosted Brain MCP first. Treat `brain-local`, direct filesystem reads, and OneDrive/CloudStorage mirrors as fallback paths only.

- Use explicit `brain_id` whenever more than one Brain connector is available or the request could touch both. Use the personal deployment for `ai-brain-jem` and the dedicated ERS deployment for `ers-brain`. Platform work that affects both should check both explicitly without crossing their data or credentials.
- Read-only hosted tools are pre-approved for normal project work: sync status, context load, file read, search, file/source listing, log read, and lint/doctor once the relevant hosted tool is known to work for that Brain.
- Hosted writes remain governed by the normal Brain write rule: write only when the user explicitly asks to save/update/log, or when the task clearly requires a narrow project-memory update. Use the hosted tool path for the write unless it is unavailable and the user has approved fallback.
- If the hosted connector appears to expose only part of the tool surface, run tool discovery again before falling back. If hosted access is still unavailable or insufficient, say exactly which hosted call failed or was missing before using `brain-local` or local files.
- Do not silently switch to local access because hosted is slow. Use hosted as the authoritative path, report unusually slow hosted calls, and capture the performance issue in the relevant telemetry/backlog path when it affects operations.
- Do not print full Brain files unless the user explicitly asks. Return targeted excerpts, metadata, filenames, and conclusions.

## Current Operator Surfaces

- Hosted MCP endpoint: `https://jem-brain-mcp.fly.dev/mcp`.
- JEM local cockpit URL: `http://127.0.0.1:8787/`.
- ERS local cockpit URL: `http://127.0.0.1:8788/`.
- Brain Sync menu-bar operator app: generated by `npm run sync:menubar:install`; it is the preferred local operator stack owner and can supervise multiple Brain profiles, including each profile's sync watcher plus cockpit child process.
- Brain Sync menu-bar auto-start plist: generated by `npm run sync:menubar:launchd:plist`; this should be the only JEM/ERS local Brain login item in the consolidated local stack.
- Legacy/rollback surfaces: `npm run sync:launchd:plist`, `npm run sync:helper:install`, `npm run sync:helper:launchd:plist`, `npm run hosted:cockpit:launchd:plist`, and `npm run hosted:cockpit:launcher:install`.

The cockpit and menu-bar app remain loopback-only. Routine refresh is read-only; approved Maintenance actions may run lint, reviewed mechanical fixes and configured local restart controls as specified in `docs/hosted-cockpit.md`. They do not provide general Brain editing or conflict resolution. ERS access administration is a separate authenticated hosted Owner surface; the local cockpit links to it. Do not add public network binding or bypass either surface's authorization.

## Telemetry Contract

Use Supabase Postgres for hosted operational telemetry.

- User-facing hosted MCP latency samples belong in `brain.sync_events` with `event_type = 'hosted_mcp_latency'`.
- Real hosted MCP server tool calls are the normal telemetry source and should use metadata `source = 'hosted_mcp_server'`.
- Server tool-call telemetry should include `timingLayer = 'server_tool'`, `durationType = 'server_tool_handler'`, and bounded sanitized DB summaries/spans when Postgres work occurs. From `version: 4`, connection acquisition is its own `acquire` span rather than being billed to a SQL statement, every span carries `startOffsetMs`, and the summary reports `wallMs` (union of intervals) alongside `totalMs` (sum) so concurrent fan-out cannot overstate elapsed database time.
- DB telemetry may record operation/table names, durations, row counts, status, and bounded error text. It must not record SQL text, query parameters, file content, patch text, source content, or search query text.
- Metadata version 5 measures callback-style SQL through completion and preserves the requesting operation across queued pool acquisition. Earlier versions can understate pooled-query duration and omit row counts/errors; do not use their tiny SQL timings to rule out database latency.
- Hosted telemetry writes are best-effort and non-blocking by default so measurement does not add user-facing latency; use `BRAIN_HOSTED_MCP_LATENCY_AWAIT_DB_WRITE=1` only for explicit diagnostics.
- Hosted OAuth client/session state belongs in Supabase Postgres via `BRAIN_OAUTH_STATE_STORE=postgres`; file-backed OAuth state is local/dev fallback only and should not be the Fly-hosted connector authority.
- Auth failure telemetry should use metadata-only `brain.sync_events` rows with `event_type = 'hosted_mcp_auth'`. Record sanitized reason codes, HTTP status, and the non-secret OAuth `clientId` and `grantType` (raw `clientId` so it joins to the `oauth_state` `clients` registry; both `safeText`-sanitized — `clientId` is attacker-controlled on the failure path). Never record access tokens, refresh tokens, authorization headers, request bodies, client secrets, Brain content, SQL text, or connector payload content. `User-Agent`/IP and other network identifiers stay out (deferred + gated by the security review).
- A benign post-migration **stale connector** (a single *unregistered* `clientId` looping `unknown_client_id` on a `refresh_token` grant past `BRAIN_HOSTED_MCP_AUTH_STALE_GRACE_MINUTES`, default 10) is classified by `connectorState` and downgraded from `fail` to `warn` by both the doctor (`effectiveStatus`) and the alerter (`computeStaleConnector`); the downgrade is conservative — any ambiguity (multi-client, multi-reason, unknown registered set, short burst) keeps full severity.
- Hosted auth-failure alerting is best-effort, non-blocking, and gated on `BRAIN_SLACK_BOT_TOKEN` (no-op without it); it posts via Slack `chat.postMessage` (warn → `BRAIN_SLACK_ALERT_CHANNEL`, fail → `BRAIN_SLACK_ALERT_DM`), with a per-severity cooldown. Alert dispatches use metadata-only `brain.sync_events` rows with `event_type = 'hosted_mcp_auth_alert'`, `kind = 'auth_alert'`, recording only severity, count, window, reason codes, HTTP status, channel, and ok — never tokens, headers, bodies, SQL text, or Brain content. The `hosted_mcp_auth_failures` doctor check shares the same window/thresholds (and the same stale-connector downgrade) so the cockpit verdict and Slack alerts agree.
- Client-observed end-to-end samples from hosted smoke/test-drive flows should use metadata `source = 'hosted_mcp_client_e2e'` and `timingLayer = 'client_e2e'`.
- An explicit owner-requested local repair baseline may scope Monitor's current auth/latency assessment after fresh verification. Historical telemetry and the shared classifiers/thresholds remain intact; hosted Slack incident history is not reset. See `docs/hosted-cockpit.md` for evidence and rollback requirements.
- Sync-wait telemetry is measured by hosted smoke/test-drive flows because it measures local-hosted propagation rather than one server tool handler.
- The cockpit should read Postgres telemetry first.
- `.brain-sync/hosted-mcp-latency.json` is a fallback cache only, used when Postgres is unavailable or explicitly enabled.
- Do not introduce a new metrics database, daemon, or analytics service unless a backlog/spec promotion justifies it.

## Backlog And Specs

This project uses the layered backlog/spec system:

- The one-line open-work inbox is `BACKLOG.md` in the [private Personal backlog repository](https://github.com/JEM-Fizbit/brain-mcp-server-backlog/blob/main/BACKLOG.md). Use the Personal GitHub connection to edit that file on `main`. If you lack direct write access, submit the request through Personal Capture with that exact file URL as its destination.
- `docs/specs/NNN-slug.md` is for promoted implementation briefs.
- `docs/DECISIONS.md` records durable decisions and rejected alternatives.

For Personal requests that capture open work, update the private companion `BACKLOG.md` narrowly. For shipped backlog work, remove the shipped line and leave durable detail in specs, docs, decisions, or commit history as appropriate.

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

## Verification

Use the smallest meaningful verification for the change, then broaden when shared behaviour is touched.

- Docs/metadata-only changes: JSON parse, targeted markdown scans, and `git diff --check`.
- Type-only or narrow config/doc checks: `npm run build` or focused `node --test ...`.
- Logic, schema, sync, hosted doctor, or cockpit changes: `npm run test`.
- Cockpit UI changes: verify the local browser surface on desktop and a narrow/mobile viewport when layout density changes.
- JEM MCP tool changes require [live verification in both designated clients](docs/deploy-fly.md#jem-tool-verification) after deployment and before sign-off.

## Supabase Safety

The `brain` schema is private. Do not grant `anon`, `authenticated`, or `public` access to Brain tables. Runtime access should use a dedicated database login that inherits `brain_runtime`.

After any migration touching schemas, RLS, functions, Storage, or user data access, rerun the security gate in `docs/security/hosted-brain-supabase-security-gate.md`.

Never commit, print, or paste Supabase service-role keys or database URLs.

## Docs To Keep In Sync

When hosted Brain status changes, check whether updates are needed in:

- `docs/DECISIONS.md`;
- `docs/ROADMAP.md`;
- `docs/hosted-client-cutover.md`;
- `docs/hosted-cockpit.md`;
- `docs/deploy-fly.md`.

When changing launcher, LaunchAgent, cockpit, or telemetry behaviour, update `docs/hosted-cockpit.md` and relevant tests in the same change.

## Capability and write preconditions

Policy-enrolled Brains require observed `write_context` for durable corrections;
source-backed updates remain automatic with optional retrospective log review.
Use the selected Brain's policy from `brain_describe`; never invent per-fact
approval or bypass retired intake. See [write admission and routing](docs/backend-capabilities.md#spec-023-write-admission).

Use `brain_describe` for endpoint support before selecting an operation or requesting approval. Manual inbox custody and filesystem access are independent of MCP roles. Follow `docs/backend-capabilities.md` for support, effects, authorization and observations. Replacements must carry the `revision_id` from the read used for review as `expected_revision` (`new` only for creation); conflict resolution also requires the reviewed hosted revision. A stale refusal requires a fresh review, never an automatic retry with the new head. Local sync retains displaced bytes under `.brain-sync-recovery/`; do not silently delete those records.

## Reason-aware authentication alert contract

Reason-aware auth reporting (v1.12.5): only `missing_bearer` events are classified as anonymous rejections. They remain in the original telemetry and Auth panel; below the existing fail-count threshold they are informational, and at that threshold (default 10/60m) they produce an anonymous-activity warning/channel review, never a credential-failure DM. Caller origin remains unknown. Other/unknown/incomplete reason evidence counts conservatively toward credential/authentication rejection thresholds (default warn 3, fail 10), independently of anonymous counts. Both Slack and Doctor use the same pure classifier. Slack includes the exact runtime Brain id. Successful dispatch metadata v2 adds category and last observed category-event timestamp, with owner-scoped durable dedup; legacy dispatches are interpreted without rewriting them. After the existing 30m cooldown, continued incidents notify only for a newly observed reason or at least doubled count with a new event; a cleared-window new incident may notify again. Credential warn-to-fail escalation remains immediate. Failed sends do not consume the dedup state. No auth enforcement, secrets, network-identifier collection, watcher or access change is included.
