# Tooling And Script Safety

**Status:** active operational reference
**Last updated:** 2026-12-06

This file records the local, hosted, and system-tool assumptions for `brain-mcp-server`. The package graph is small; the operational surface is not. Treat Fly, Supabase, local sync state, LaunchAgents, Playwright browsers, and hosted Brain writes as separate risk classes from ordinary TypeScript checks.

## Runtime And Package Manager

| Tool | Supported baseline | Where declared |
|---|---|---|
| Node.js | `26.x` (LTS, end-of-life 30 April 2029) | `package.json` `engines.node`, `Dockerfile` `node:26-slim`, Fly runtime image, bundled Monitor runtime |
| npm | `11.21.3` | `package.json` `packageManager` |
| TypeScript | repo dependency | `package-lock.json` |

- Use Node 26 for local development, CI-style checks, Docker builds, Fly deploy parity, and generated LaunchAgent/menu-bar paths. `npm run deploy:guarded` refuses to run its release test gate on any other major.
- To move to a new major, change `engines.node`, both `Dockerfile` stages, `@types/node`, `packageManager` and `MONITOR_NODE_MAJOR` in `scripts/lib/monitor-package.mjs` together; `test/release-contract.test.mjs` fails if they disagree. Then reinstall the developer Monitor runtime with `BRAIN_MENUBAR_NODE`.
- The Mac's default shell may have a newer Node/npm. Do not treat that as the supported Brain MCP baseline unless the Docker/Fly path is deliberately revalidated.
- This is an npm project. `package-lock.json` is the lockfile; do not introduce pnpm, yarn, Bun, or a monorepo runner as tooling cleanup.
- Use `npm ci` for a clean reproducible install. Use `npm install` only when intentionally changing dependencies or regenerating `package-lock.json`.
- The developer Brain Monitor bundles a self-contained Node 26 runtime and rejects Homebrew/external dylib dependencies. `BRAIN_MENUBAR_NODE` selects the source distribution for installation/update; reinstalls otherwise reuse the isolated copy. See [runtime isolation and installation](hosted-cockpit.md#local-runtime-isolation--6-november-2026). Legacy standalone helper/LaunchAgent generators still capture an external Node path and need regeneration when that installation changes.

## MCP SDK v2 compatibility checks

This candidate uses the split v2 server, client and Node adapter with Zod 4. The HTTP and stdio entry points share the registry. Legacy clients can initialise as before. Clients requesting the 2026-07-28 revision can use discovery without persistent HTTP sessions. The [generation tests](../test/mcp-generations.test.mjs) pin each mode, use disposable data, and check tool visibility, roles, stale replacements and timing records. After building, run `node --test test/mcp-generations.test.mjs` with loopback enabled. If local subprocess tests time out under contention, record the original failures and repeat the full set with `node --test --test-concurrency=3`.

Local results alone cannot establish hosted access and role enforcement. Before adoption, review the temporary type declaration for the existing authentication module, run the disposable database integrations, check the [remote-service matrix](protocols/REMOTE_MCP_SERVICE_PATTERN.md#verification-matrix) and verify rollback to the prior artefact. Preserve existing connections and legacy discovery through verification in every active client.

## System And Hosted Dependencies

| Dependency | Used for | Notes |
|---|---|---|
| Docker | Builds the hosted image and supports some Supabase/export workflows | Required for deploy/recovery work, not for ordinary TypeScript checks. |
| Fly CLI (`fly`/`flyctl`) | App status, secrets, deploys | Deploy-affecting. Keep secrets in Fly, not in docs or commits. |
| Supabase Postgres | Hosted revisions, OAuth state, conflicts, source metadata, telemetry | Use runtime DB URLs only from `.env.local` or hosting secrets. Never print or commit them. |
| Supabase Storage | Private source/artifact bytes | Normal hosted runtime should use metadata/extracted text, not service-role byte access. |
| Playwright chromium | Cockpit E2E check | Install once per machine with `npx playwright install chromium`; not part of `npm ci`. |
| macOS `launchctl`, LaunchServices, Full Disk Access | Local sync/helper/menu-bar operator surfaces | LaunchAgent/app generation writes local artifacts and may need privacy permissions for CloudStorage Brains. |
| Git | Local filesystem fallback and emergency export/history | Git is not the live hosted sync fabric and should not be re-promoted into routine Brain operations. |

## Command Safety Taxonomy

### Safe Local Checks

- `npm run build` - TypeScript compile.
- `npm test` - build plus Node test runner. Safe for logic verification; may be broader than needed for docs-only edits.
- `npm run eval:brain:routing -- --jem-dir ... --ers-dir ...` - read-only routing eval against supplied local Brain roots.
- `npm run hosted:doctor` - non-destructive hosted/local operator check. It reads hosted health, Postgres summaries, local sync state, launchd status, Fly status when available, lint freshness, and inbox state. If a database URL is present, the command requires an explicit matching `BRAIN_ID` + `BRAIN_HOSTED_BASE_URL` + `BRAIN_EXPECTED_SUPABASE_PROJECT_REF` tuple, or an owner-only Brain Monitor profile selected with `BRAIN_MONITOR_CONFIG_FILE`; it fails before network access on an absent or mismatched binding.
- `npm run hosted:cockpit` - starts a local read-only browser surface on loopback.
- `npm run test:cockpit:e2e` - Playwright cockpit E2E using deterministic fixture data; requires installed chromium.
- `npm run sources:inventory:postgres`, `npm run sources:verify-list:postgres` - read/report source metadata when configured.
- `npm run bench:http:postgres` - read-only benchmark, but networked and telemetry-adjacent; run only when measuring hosted performance.
- `npm run sync:recovery:prune` (no `--apply`) - read-only classification of `.brain-sync-recovery/` records against hosted revision history; runs beside a live watcher without taking the sync lock.

### Local-State Mutating

- Creating or updating a profile's owner-only `hosted-doctor-health-baseline.json` explicitly acknowledges a verified repair for Monitor's current-health assessment. It requires the owner's request and fresh hosted-health, sync and authenticated-read evidence. Routine doctor refresh never creates or advances it; see [resolved-warning baselines](hosted-cockpit.md#explicitly-clearing-a-verified-repair).

- `dist/sync/supervisor.js` is Monitor-owned local process supervision, including bounded worker restarts; it is not a read-only check. `SIGUSR1` explicitly retries an exhausted recovery episode, and `SIGUSR2` grants wake grace.
- `npm run dev`, `npm run start`, `npm run sync -- watch`, `npm run sync -- once`, and `npm run sync -- pull` start processes or update local mirror/state files.
- `npm run sync:launchd:plist`, `npm run hosted:cockpit:launchd:plist`, `npm run sync:helper:launchd:plist`, and `npm run sync:menubar:launchd:plist` generate local LaunchAgent plists under `tmp/` or configured paths.
- `npm run sync:helper:install`, `npm run hosted:cockpit:launcher:install`, and `npm run sync:menubar:install` create local macOS app bundles.
- `npm run sync:recovery:prune -- --apply` deletes recovery records the dry run classified as redundant (completed, older than `--older-than` days, and whose displaced bytes hosted revision history verifiably holds). It takes the sync lock, never touches a retained record, and is the only sanctioned way to shrink `.brain-sync-recovery/`.

### Hosted/Postgres Mutating

- Spec 026 `brain_source_prepare/review/apply` preserves selected originals and commits reviewed ingestion through the explicitly enabled hosted source lane. `brain_source_status` is a read. Upload grants are private bearer capabilities, not an ingestion receipt. Activation is security-affecting and requires the per-owner approval in the spec.

- `npm run sync -- push`, `sync:canary:postgres`, `sync:seed:core:postgres`, `sync:seed:all-markdown:postgres`, and `sync:reconcile:duplicate-brain-paths` can write hosted revision/conflict state.
- `npm run sources:upload:postgres` and `sources:extract-text:postgres` write source artifact metadata, Storage objects, or extracted text records depending on configuration.
- `npm run smoke:http:postgres` is read-only by default, but writes when `BRAIN_HTTP_SMOKE_WRITE=1`.
- `npm run smoke:hosted:oauth` is read-only by default, but it records client latency/sync telemetry when database telemetry is enabled; `--write`, `--local-write`, and `--conflict` perform hosted/local parity or conflict-lifecycle writes. It applies the same fail-closed Brain/endpoint/Supabase binding as the doctor before any network request or telemetry write.
- `npm run hosted:test-drive` includes write/conflict gates by default. Use `--read-only` for a non-mutating operator check.

### Deploy-Affecting Or Secret-Affecting

- `fly:credentials:install` installs the native Keychain helper. `fly:credentials -- provision` creates app-scoped credentials and switches verified Keychain references; `retire-previous` revokes only the prior managed token after replacement deployment proof. These are expressly authorized credential operations, never routine verification. `status` is metadata-only and `verify` uses non-mutating Fly app reads. See [managed credentials](deploy-fly.md#managed-fly-credentials).

- `fly deploy --app jem-brain-mcp`, `fly secrets set ...`, and `fly apps create ...` affect hosted infrastructure.
- Release through `BRAIN_ID=<brain> BRAIN_FLY_APP=<app> npm run deploy:guarded`. If Fly's default (Depot) builder fails while building the image, rerun with `BRAIN_FLY_BUILDER=fly`, which passes `--depot=false` to use Fly's own builder.
- Applying `db/migrations/*.sql` or `db/seeds/*.sql` changes Supabase state. Rerun `docs/security/hosted-brain-supabase-security-gate.md` after migrations touching schemas, RLS, functions, Storage, or user data.
- Backup/restore/export rehearsals can affect Supabase projects, Storage, Docker state, or external CLI state. Use `docs/hosted-brain-recovery-and-git-export.md` as the runbook.

## Brain Selection From The Repo Folder

Credentials are keyed by Brain, never by folder. The owner-only Brain Monitor config holds one profile per Brain; the repo's `.env.local` names that config with `BRAIN_MONITOR_CONFIG_FILE` and carries no database credential. Every command run from this folder that touches a Brain therefore needs an explicit `BRAIN_ID` (`BRAIN_ID=ai-brain-jem npm run hosted:doctor`, `BRAIN_ID=ers-brain npm run sync -- summary`); with two profiles and no Brain id the command refuses. A profile value may replace a value that came from `.env.local`, but an explicit shell value that disagrees with the profile is a refusal, so a test or script with its own `BRAIN_DIR` can never be redirected to a live Brain. The rule has one home, `src/sync/runtime-binding.ts`; the script-side module re-exports it and the shared env loader applies it for every operator script. Explicitly configured supervisors set `BRAIN_LOAD_LOCAL_ENV=0` (scripts) or `BRAIN_SYNC_LOAD_LOCAL_ENV=0` (sync CLI) and pass the profile env directly.

## Hosted/Local State Boundaries

- The personal hosted MCP is the normal remote path for `ai-brain-jem`; the dedicated ERS deployment serves `ers-brain`.
- Local stdio Brain and local Markdown remain fallback/recovery surfaces.
- Supabase Postgres owns hosted revisions, OAuth state, conflicts, cursors, source metadata, and telemetry.
- Supabase Storage owns private source/artifact bytes.
- Git is emergency export/history only; routine Brain work should not depend on manual commit/push/merge.
- The cockpit and menu-bar app remain loopback-only. Routine refresh is read-only; approved Maintenance actions may run lint, reviewed mechanical fixes and configured local restart controls as specified in `docs/hosted-cockpit.md`. They do not provide general Brain editing or conflict resolution. ERS access administration is a separate authenticated hosted Owner surface; the local cockpit links to it. Do not add public network binding or bypass either surface's authorization.

## Verification Guidance

- Docs/metadata-only edits: JSON parse, markdown/link scans where relevant, and `git diff --check`.
- Type or config edits: `npm run build`.
- Logic, schema, sync, hosted doctor, or cockpit changes: `npm test`.
- Cockpit UI/layout changes: `npm run test:cockpit:e2e` after `npx playwright install chromium` has been run for the machine.
- Hosted-state or deploy work: include `npm run hosted:doctor` or `npm run hosted:test-drive -- --read-only` before mutating commands, then run the relevant post-change smoke from the runbook.
- For JEM tool changes, finish with [live verification in both clients](deploy-fly.md#jem-tool-verification) before sign-off.

## Capability and write preconditions

Use `brain_describe` for endpoint support before selecting an operation or requesting approval. Manual inbox custody and filesystem access are independent of MCP roles. Follow `docs/backend-capabilities.md` for support, effects, authorization and observations. Replacements must carry the `revision_id` from the read used for review as `expected_revision` (`new` only for creation); conflict resolution also requires the reviewed hosted revision. A stale refusal requires a fresh review, never an automatic retry with the new head. Local sync retains displaced bytes under `.brain-sync-recovery/`; do not silently delete those records. The only sanctioned reduction is a reviewed `sync:recovery:prune -- --apply`, which removes records whose bytes hosted revision history already holds.

## Isolated recovery and capacity fixture

`scripts/verify-isolated-resilience.mjs` is **local-state mutating** and opt-in; it is not a routine docs check and is not included in `npm test`. Build first under Node 26. Set `BRAIN_ISOLATED_ADMIN_URL` to a disposable local PostgreSQL cluster with the fixture administrator `brain_acceptance`, literal host `127.0.0.1`, and the cluster's selected port. It must have the `anon` and `authenticated` fixture roles used by the migrations. `BRAIN_ISOLATED_PG_BIN` optionally selects the directory containing matching `pg_dump` and `pg_restore` binaries; the default is Homebrew PostgreSQL 17.

Run `BRAIN_LOAD_LOCAL_ENV=0 node scripts/verify-isolated-resilience.mjs` with that explicit fixture URL. Do not use a production profile or forward a hosted database to the loopback port. The script creates uniquely named disposable databases, applies migrations, performs synthetic authenticated HTTP writes and local sync, dumps/restores synthetic data, and drops only its generated databases in `finally`. It removes its own synthetic files and emits a JSON evidence summary. The caller owns starting/stopping the fixture cluster. Provider backups, Storage permissions, native app installation and production writes are outside this check. See [evidence and limits](production-engineering-followthrough.md#resilience-and-workload-verification).

## Resumable local ingestion (spec 022)

`sources:ingest:local` builds and runs `scripts/ingest-local-source.mjs`. `dry-run` is a safe local source read; `status` is an owner-bound database read with optional local export. `prepare`/`resume` write private jobs, immutable Storage originals and extraction checkpoints. `review`/`approve` write only job review state; `apply` atomically writes approved Brain revisions, source metadata and a receipt. These are explicit operator commands, never routine health checks. The new job-table migration is separately administration-affecting. [Runbook](local-source-ingestion.md).
