# Fly Deployment

Start with [Deploy](#deploy) and [Runtime Smoke Tests](#runtime-smoke-tests).
JEM tool changes also require [verification in both clients](#jem-tool-verification).

## JEM search latency repair — v1.19.1, 12 December 2026

JEM's guarded `v1.19.1` release (`8e574f3`) completed at **00:48:44 UTC**.
It overlaps keyword/semantic retrieval, batches current-document hydration and
coalesces identical in-flight query embeddings. Model, dimensions, candidate
counts, passage text, freshness checks and ranking are unchanged. The Node 26
gate passed (706 passes, 16 optional skips); a separate disposable pgvector
lifecycle test passed, and 84 full-result comparisons were identical.

In the same-machine 12-query comparison, uncached-search p95 fell from
1,421 ms to 624 ms. Twelve authenticated searches after deployment succeeded;
the six uncached calls measured 351 ms median / 677 ms maximum, and repeat
results matched exactly. Metadata v5 now measures callback SQL at completion
instead of submission. Public health reports v1.19.1; both owner sync checks
pass with zero conflicts. ERS remains v1.16.4. No schema, credential, service
size or alarm-threshold change. The Monitor retains pre-release observations.
[Full method, quality checks and limits](specs/027-hosted-semantic-retrieval.md#search-latency-repair--12-december-2026).

## Minimum Node release for new builds

Use Node 26.15.1 or later in 26.x for the [security fix](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability).
The guarded release and the common Docker base read the same minimum from
`package.json`. The base checks the actual Node version before installing
dependencies. At release, verify the running image against the build record.
Updating the local Monitor leaves deployed images unchanged.

## Node 26 LTS runtime — v1.19.0, 6 December 2026

`jem-brain-mcp` runs [annotated v1.19.0](https://github.com/JEM-Fizbit/brain-mcp-server/tree/v1.19.0)
on `node:26-slim`, deployed through the guarded path at 01:05 UTC. Node 22
reaches end-of-life on 30 April 2027; Node 26 is supported until 30 April 2029
([decision](DECISIONS.md#2026-12-06--move-the-supported-runtime-to-node-26-lts)).
The release gate ran on Node 26.14.0: 711 tests, 695 passed, 16 optional
Postgres-fixture skips, no failures and no deprecation warnings.

| Check after deploy | Result |
|---|---|
| Runtime inside the machine | Node v26.14.0, npm 11.21.3 |
| `/health` and unauthenticated `/mcp` | ok, version 1.19.0; 401 |
| Doctor, 39 s after deploy | pass: 15 checks passed, 2 informational |
| Authenticated read, `brain_search`, semantic search | all returned current content; 0 open conflicts |
| Memory on the 512 MB VM | server process 100 MB resident, 324 MB available |

`ers-brain-mcp` still runs v1.16.4 on Node 22 from its overlay checkout until
John approves its rollout.

With John's approval, the local developer Monitor's bundled runtime moved from
Node 22.23.5 to the official, signature-verified Node 26.14.0 at 01:14 UTC. The
app was backed up first. Only the runtime version and hash changed in its
generated config. After a clean restart, every sync, Cockpit and Doctor child ran
the new binary with no orphans. JEM sync reported 80 files and ERS sync 116
OneDrive files unchanged, with 0 conflicts and no errors. Full Disk Access
survived the re-sign. Both profiles' Doctors passed with 15 checks passing and
2 informational. The ERS hosted server was not touched.

## JEM VM right-sized to 512 MB — 2 December 2026

The November Fly invoice was $15.39. Two always-on shared-cpu-1x 1 GB machines
in `lhr` made up $15.19 of it, and extra RAM alone was $10.21. Thirty-day metrics
for `jem-brain-mcp` showed 256 MB used at peak and 0.16% CPU. At 09:50 UTC the
running machine was resized from 1 GB to 512 MB with `fly scale memory 512`. It
kept the same v1.16.4 image, and [fly.toml](../fly.toml) now matches. The
expected saving is about $3.40 a month.

Checks after the resize all passed: health, the 401 on unauthenticated `/mcp`,
an authenticated read and the JEM Doctor. A 500-result search across all Brain
files, sources and history ran during five minutes of one-second sampling. The
Node process peaked at 96 MB and free memory never fell below 332 MB of 461 MB.
`brain_semantic_index` cannot run on this machine, because it is an
operator-workspace operation. It was rebuilt locally through the stdio
connector: 666 chunks, nothing skipped. `ers-brain-mcp` keeps its own
`fly.toml` and was not changed. `miladvector` stays at 1 GB, which its 812 MB
peak needs.

## Passage-level semantic index — v1.18.0 / v1.18.1, 6 December 2026

JEM v1.18.0 (`9d94ac9`) deployed through `deploy:guarded` at 00:13 UTC and
v1.18.1 (`86dfe0c`) at 00:18 UTC, both from annotated tags with the guard's
tests passing. Fly's default (Depot) builder failed twice on v1.18.0 with a
transport error and a deadline; both deploys succeeded with `--depot=false`,
passed through a `BRAIN_FLY_BIN` wrapper. The guarded deploy now supports this
directly as `BRAIN_FLY_BUILDER=fly`. The new index layout built itself
and cut over without serving a partial index; the doctor reports
`semantic_index` current on the new key. No migration, secret or `fly.toml`
change. Results are in spec 027. `ers-brain-mcp` is unchanged.

## Hosted semantic retrieval — v1.17.0, 5 December 2026

JEM v1.17.0 deployed through `deploy:guarded` from annotated tag v1.17.0
(`e58d4a4f3c788b4195056badc82b19a045d0155c`) at 23:00:59 UTC. The guard's tests
passed. John approved the release, which also carries the undeployed
refusal-hint and sync-sleep commits. Before deploying, John approved the
spec 027 semantic-chunks migration, which was applied to JEM only and passed
the security gate. `OPENAI_API_KEY` (a service-account key in the `JEM Brain`
project) was staged by pipe, and `fly.toml` sets `BRAIN_SEMANTIC_BACKEND=pgvector`.
Health passed after start. The index built itself and the doctor reports it
current; results are in spec 027. To switch it off, remove the `fly.toml` line
and redeploy. `ers-brain-mcp` is unchanged.

## Plain-language authentication alerts — v1.16.4, 15 November 2026

Both Brain servers run [annotated v1.16.4](https://github.com/JEM-Fizbit/brain-mcp-server/tree/v1.16.4).
JEM deployed at 13:59 UTC and ERS at 14:02 UTC. Both guarded Node 22 release
suites passed 683 tests with 15 optional skips. Live health and the protected
alert route passed for both owners. Authenticated ERS sync status reported zero
conflicts. The revised alert text was checked in iPhone WebKit and against the
recorded JEM alert in the running release.

The Slack card and linked page explain what happened and what action is needed.
On 15 November, ERS activated its dedicated workspace-owned Slack app with
`chat:write`. Labelled tests from the live ERS alert dispatcher verified both
the warning channel and the urgent DM through Slack's Web API.

### Session savepoint — 15 November 2026

The sync changes landed on `main` and the urgent branch is gone locally and
remotely. Both Fly health endpoints reported the annotated `v1.16.4` release at
closeout. The ERS asset register entry was verified and the registration task
was closed. The alert cards ship with this release. The standalone notification
protocol mirror and full egress investigation are outside the release.

The [sync rollout receipt](hosted-cockpit.md#inventory-transfer-and-polling--activated-10-november-2026)
and [decision record](DECISIONS.md#2026-11-10--brain-sync-needs-quasi-real-time-freshness)
capture the sync and first full-day egress results. Use the maintainer backlog
for invoice and quota follow-up, comparing JEM and ERS separately. The private
ERS operations record holds the Slack delivery receipts.

## JEM sync resilience and mobile Slack alerts — v1.16.3, 15 November 2026

JEM deployed [annotated v1.16.3](https://github.com/JEM-Fizbit/brain-mcp-server/tree/v1.16.3)
at 13:45 UTC through the guarded release path. The Node 22 gate passed 683
tests with 15 optional skips, and live health, OAuth discovery, authenticated
sync status and the protected alert route passed. John confirmed that the Slack
sample opened the existing recorded alert on his iPhone.

ERS was running v1.16.2 at the time of this JEM rollout.

## Direct session ingestion — v1.16.2, 3 November 2026

Both JEM and ERS are deployed on the same annotated shared source v1.16.2.
Each owner's approved direct-source lane is active; authenticated text/binary
ingestion, exact read-back, idempotent receipts and the real Monitor diff passed.
General original downloads remain `metadata_only`; no schema or role changed.
[Owner-separated deployment and security receipts](specs/026-direct-session-source-ingestion.md#both-owner-deployment-receipt--3-november-2026).

Earlier release sections below are dated history.

## JEM reconcile-lint release — v1.15.0, 26 October 2026

JEM only. Annotated `v1.15.0` (`4f4e827b67d3e8ee7dd038560941ddd56980d537`)
deployed through `deploy:guarded` at 21:08:58 UTC; the guard passed 682 tests
(669 passed, 13 existing skips, 0 failures). Live health reports 1.15.0. Adds
advisory reconcile candidates to `brain_lint` (spec 025); no schema, data,
credential, permission or Monitor-asset change. The hosted JEM lint returned no
candidates after the two flagged discrepancies were corrected in the Brain.
`ers-brain-mcp` remains on its previous release pending a separate ERS decision.
Operator note: with two Monitor profiles configured, run the guard with
`BRAIN_ID=ai-brain-jem`.

## Current Monitor release — v1.14.2, 23 October 2026

Both owner services and signed normal update feeds are deployed. JEM source
`d7d2adc9d987a82a78801b81d97eee984c894721` deployed at 15:59:51 UTC; ERS
overlay `d0527578d30e411c2c149552cbd847c17cd2e393`, against that same annotated
upstream tag, deployed at 15:59:10 UTC. Each mandatory guard passed 658 tests with
13 optional skips. ERS protected source/runtime/migration/tooling diffs are zero.
Both 20/21-table private security gates passed following the separately approved
inventory migration. Both final Doctors passed at 16:01 UTC after bounded local
ERS sync recovery, preserving the developer app and its profiles.

Signed/notarised native build 9, separate Keychain signing accounts, installation
reports, normal/canary feed signatures and in-place upgrades were verified. No
colleague install or Intel-native acceptance is claimed. Release archives stay
out of Git; their owner-bound hashes are committed and checked against Docker
input by the release guard. [Downloads and complete acceptance boundary](monitor-distribution.md).

## Original closeout — before native update distribution

**Session closed, 23 October 2026:** both complete stacks are deployed on
v1.13.3 and final health/schema/parity checks pass. Read the
[completed-session handoff](savepoints/2026-10-23-brain-write-admission-and-monitor-parity.md)
for the verified baseline, custody limits and user-distribution answer. This
documentation checkpoint does not change the application release.

## Browseable change history and cockpit navigation — v1.13.3

**Deployed and live-verified, 23 October 2026 (Europe/London).** JEM guarded
v1.13.3 completed at **2026-10-22T23:28:13.388Z**, annotated source
`548b1150311c85b78603b3eb8b58bd002f30d811`, image
`deployment-01M5JZ1ANQ1XW9N02D1VVQZ450`. ERS independently completed the same
annotated release at **2026-10-22T23:29:11.208Z** through its private overlay;
exact ERS image and overlay provenance remains in its private runbook.

Both guarded gates passed **656 tests: 644 passed, 12 optional skips, zero
failures**. All **13 Chromium checks** passed, including desktop/narrow layouts,
both themes, list-to-diff navigation, search, exact snapshots, role revocation,
and per-profile local return links. The final existing-account browser journeys
independently verified **status → automatic history → retained diff → Back to
cockpit** for JEM (8787) and ERS (8788). The actual local pages exposed the
correct profile and outgoing return route. JEM's existing GitHub session was
renewed through its normal account picker; ERS's existing Entra monitor session
continued without re-enrolment. These are owner journeys, not a new workforce
cohort acceptance run. Signed-out history requests returned 401 without receipts.
Both Doctors passed after deployment (JEM 23:29:05 UTC; ERS 23:29:53 UTC),
observing v1.13.3, healthy sync and zero conflicts/admission holds.

The initial v1.13.1 delivered the read-only LOG index, automatic/all filters,
search, pagination and bounded unified diffs. v1.13.2 removed false midnight
precision from date-only historical receipts. John's navigation feedback added
v1.13.3's Back to cockpit buttons across authenticated status/history/diff views,
with actual originating loopback roots retained through search and pagination,
and non-secret per-Brain defaults for direct hosted links. Existing grants,
identity providers, write policy, credentials, schema and routines are unchanged.
No Brain content was written for this UI release. Source-backed corrections
remain automatic, with optional retrospective review. Older entries without
record links remain readable receipts; the list is not a census of all database
activity. [View contract and limits](hosted-monitoring.md#change-log-and-git-style-diffs).

## Spec 023 rollout — 22 October 2026

The approved v1.13.0 release adds per-Brain write admission, automatic
source-backed corrections and readable optional-review receipts. Both owner
migrations and activations are authorised. JEM's exact migration and retired
intake policy were applied at 22:21 UTC; its post-migration SQL gate passed.
JEM guarded deployment completed at **22:25:14.911 UTC** from annotated
**v1.13.0**, source `be324ad46c65ff7905823ff9eb4f231914293221`, image
`deployment-01M5JVDB6EW0HC8VXBK6GFTZCK`. The 652-test gate passed (640 passes,
12 optional skips), live synthetic admission/replay/routing and authenticated
change-page acceptance passed, and both owner Doctors remain healthy. Full
receipts and verification limits are in [Spec 023](specs/023-brain-write-admission-and-routing.md#verified-release-receipt--22-october-2026).
ERS independently completed its guarded v1.13.0 deployment at **22:42:02.061 UTC**
after John signed into its existing admin browser session. Its exact migration,
ERS-only scoped policy activation, security gate and fresh Security Advisor
passed before deployment. Actual sourced corrections, retry/CAS/domain refusals,
scoped-maintenance acceptance, authenticated change reading and local sourced
sync alongside a preserved transient hold all passed. Fixtures were cleaned up;
both Doctors pass with zero conflicts and admission holds. Exact ERS overlay and
image provenance remain in its private operational runbook. No new plugin,
credential, workforce grant, daemon or recurring schedule was introduced.

The Docker context explicitly includes only the non-secret
`config/brain-write-policies.json` alongside existing reviewed configuration.
Fly requires `BRAIN_WRITE_POLICY_CONFIG` and the exact owner-bound
`BRAIN_REQUIRED_WRITE_POLICY`; a missing or invalid policy fails closed.
Local Monitor profiles must also explicitly select the matching policy file.
See [Spec 023](specs/023-brain-write-admission-and-routing.md) and
[security gate](security/hosted-brain-supabase-security-gate.md).

**10 October 2026, ERS follow-through:** the separately approved ERS guarded
v1.12.7 release is deployed and verified. The gate passed 622 tests with 11
optional skips; live health, invalid-Origin rejection and the existing Codex
authenticated read pass. Existing ChatGPT and Claude web tool refreshes completed
without reconnecting, followed by successful actual read-only status calls in
both browser clients. Claude CLI's existing ERS MCP OAuth connection and
subscription sign-in were restored; its actual read-only status call also passed
with the same result as both browsers.
The broader write/role acceptance matrix was not rerun. Exact
overlay/image provenance and client evidence remain in the private operational
repository. Both isolated deployments now run v1.12.7.

## Session closeout — 10 October 2026

The approved plugin metadata refresh, Origin validation releases and ERS
client verification are complete. Public documentation baseline `95d653b`
contains the final CLI receipt summary; this closeout lives in the commit
containing this section. The running JEM release is still annotated `v1.12.7`,
source `a8421bde15fab35b91d4438bbf973c708d3a7f97`; later documentation commits
do not change the deployed image. Private ERS release/receipt provenance stays
in its owning repository and follows its release-branch policy.

At 19:47 UTC both normal Doctors passed with v1.12.7, current sync, zero
conflicts and zero credential rejections. Existing release gates passed
633 tests (622 pass, 11 optional skips, zero failures); no source changed
after those gates. Closeout verification is documentation/link review plus
`git diff --check`; no deployment or full test rerun is needed for this prose.

The SDK v2 / MCP 2026-07-28 compatibility upgrade remains only in
[`BACKLOG.md`](../BACKLOG.md). Do not start it, drop DCR, change credentials or
expand access on the strength of this checkpoint. No task remains blocked and
no new work unit is approved. If resumed, read `AGENTS.md`, this section and
the owning backlog, then reconcile current state before selecting work.
Preserve owner isolation, legacy clients, CAS and guarded ERS tag intake.

OAuth credentials and ignored operational caches remain local/managed state,
not Git artifacts or portable handoff material. A fresh checkout needs its own
authorized access. No new backup or recovery exercise was performed. All
in-scope evidence is in the existing runbooks; no separate handoff or task
queue was created. For routine follow-up reconciliation, the next-session
recommendation is **gpt-6.1-sol / medium**; reassess if a future task promotes
the security-sensitive protocol upgrade.

## MCP Origin validation — v1.12.7

**Deployed and verified, 10 October 2026:** JEM completed its guarded release at
**18:33:21 UTC**, annotated tag **v1.12.7**, source
`a8421bde15fab35b91d4438bbf973c708d3a7f97`. Image:
`registry.fly.io/jem-brain-mcp:deployment-01M4KHCPE8QJWQRHWC0ZFP1A0Q`,
digest `sha256:387ca65df0eb7989291869552ec0a2e34cf9d3dea57bc3a4e5924f145788b247`.
Both the implementation suite and guarded release gate passed **633 tests:
622 passed, 11 existing optional skips, zero failures**. The 39 focused HTTP
tests also passed. A live invalid-Origin request returned the fixed HTTP 403
JSON-RPC rejection, and authenticated status reads succeeded independently
through the direct connector and installed JEM app. The 18:34 UTC Doctor passed
with hosted **1.12.7**, current sync, zero conflicts and zero credential
rejections. Two low-count anonymous discovery rejections remained informational;
the invalid-Origin probe produced no credential-failure event. Brain inventory
and hosted cursor were unchanged. **ERS was not deployed.**

The approved initial target is JEM only. The release adds an early `/mcp` Origin
check, preserving bearer-authenticated requests without Origin. The resource
URI's own origin is always trusted; `MCP_ALLOWED_ORIGINS` adds exact HTTP(S)
origins. The JEM Fly configuration explicitly adds `https://chatgpt.com` and
`https://claude.ai`. Do not add wildcards, paths, userinfo, trailing slashes or
unreviewed origins. Invalid configuration refuses startup; invalid, opaque,
empty or duplicate request Origins receive a generic HTTP 403 before auth or
body parsing. Rejected Origin values are neither echoed nor recorded, and do
not feed credential-failure alerts. This does not add CORS permission, replace
authentication, change OAuth callbacks or implement the newer MCP revision.

Verification: focused HTTP tests cover authenticated native/trusted browser
discovery and rejection cases; the guarded release runs the full suite. The ERS
deployment is not part of this change's activation; its owner must explicitly
review its origin configuration during future tag intake. Roll back with a
reviewed revert and new patch/tag through the same guarded release route.

## Verified access-administration usability release — 6 October 2026

Annotated **v1.12.6**, public source `c5a6065dbc54bc007008e16488cf8278958e2059`, is deployed on both existing owner-isolated services. Each guarded gate passed **630 tests: 619 passed, 11 optional skips, zero failures**. Four focused access-page browser checks also passed across light/dark and desktop/narrow layouts.

JEM completed at **09:56:00 UTC**. The protected ERS overlay completed at **09:59:02 UTC** from the same annotated upstream source; its exact overlay/image receipt remains in the private operational repository. Live health reports **v1.12.6** on both services, preserves GitHub-only authentication with no access-admin route on JEM, and preserves Entra-only authentication with access administration enabled on ERS.

The ERS **Access & Roles** page now sorts the managed Entra grants by user, role, status, Entra reconciliation state, or update time. Re-selecting a column reverses direction, the active direction is exposed accessibly, and missing values remain last. Legacy GitHub fallback records now appear in a separate sortable, read-only table so they cannot be mistaken for managed Entra access. Live markup verification confirmed both table surfaces and the sorting controls. No grant, credential, Brain content, schema, permission, telemetry or authentication-path change was made.

## Verified reason-aware authentication release — 4 October 2026

Annotated **v1.12.5**, public source `d0c4afb0ccadff89fad614b77a47d1d7adf67452`, is deployed on both existing owner-isolated services. The final guarded suite, including the event-gap repetition refinement, passed **630 tests: 619 passed, 11 optional skips, zero failures**, independently in both release gates. All **12 isolated desktop/mobile browser checks** passed with ambient live-profile loading disabled.

The separate owner deployment completed at 03:07:34 UTC. Personal JEM completed at **03:09:45.189 UTC**, Fly release **101**, image `deployment-01M42E50D9MR9J60FKT4Q6RKM6`, digest `sha256:3c04c80089584bbd8eb950686cd8d764188160ec101010777f01dd06e8e2ba6e`. Live OCI labels match the intended source/version, machines are started with passing health, and each identity/runtime contract is unchanged. The other owner's exact overlay/image receipt remains in its private operational repository.

Anonymous requests are still rejected and retained as security telemetry. They cannot inflate credential-failure severity or create a failure DM; elevated anonymous activity warrants channel review. Slack names the runtime Brain and persists category/last-event state. Unchanged overlapping counts do not repeat after cooldown; new observed reasons, material count growth, proven quiet gaps and credential escalation retain appropriate notifications. Unknown/incomplete reason evidence stays conservative. See the [shared reporting contract](hosted-cockpit.md#reason-aware-authentication-readiness--v1125).

At 03:10 UTC both normal Monitor-owned Doctors had picked up the shared change and reported pass, fresh clean lint, no conflicts and no operator actions. Two earlier tokenless rejections remained informational. At the 03:14 live desktop/mobile check, a naturally occurring new rejection on each runtime brought that count to three, still informational with zero credential rejections; both Cockpits displayed **Deployed v1.12.5** and **Safe to use hosted**, without overflow. No production anonymous probes, test messages, new watcher/notifier, credentials, access, schema or permission changes were used.

Production dispatch inspection through 03:15 UTC found no alerts or credential rejections after activation; the existing anonymous history remains intact. This short observation demonstrates correct low-count live classification, **not** a production stress test of repeated high counts. Final bounded production observation completed at **03:42:32 UTC**, more than 30 minutes after both activations. Owner-scoped dispatch history showed **zero new notifications, zero failure DMs and zero repeated reminders**. Each runtime had six natural post-activation missing-bearer events and zero credential rejections; those events remained retained. Current normal Doctors passed with eight total trailing-window anonymous rejections (including two before activation), zero credential rejections, fresh clean lint, zero conflicts and no actions. Each owner still had one healthy v1.12.5 machine and the single telemetry-triggered notifier. This verifies low-count live behavior across the old cooldown; high-count escalation/dedup remains fixture coverage. Dedup/escalation/retry/clearing behavior is established by fixtures and the owner-scoped live metadata query with fake notification handlers; no synthetic production event was inserted. Recheck current reports rather than assuming this dated receipt remains current. Rollback requires a reviewed revert, new patch/tag and the same guarded route; no rollback was executed.


## Verified task-history and readiness release — 3 October 2026

Annotated **v1.12.4**, public source
`186a0027fdc4d541b600d94f149f307171479e0d`, is deployed and verified on
both existing owner-isolated services. Each guarded gate passed 620 tests:
609 passed, 11 optional skips, zero failures. All 12 isolated browser checks
passed, including desktop/mobile lint freshness and optional-housekeeping wording.
The ERS service completed at 14:01:16 UTC and JEM at 14:03:13 UTC. JEM is Fly
release 100; the separate owner's deployment provenance remains in its private
overlay. At 14:04 UTC both runtime images had their expected source/version
labels and passing health checks, with their existing identity/runtime contracts.

Mechanical fixes now preserve indented record history and source bullets, ignore
child bullets as independent stamping/archive candidates, and bind move/archive
approval IDs to the complete record. Optional completed-record housekeeping
remains visible in Maintenance without affecting operational readiness; explicit
content decisions remain actionable. The assessment policy fingerprint upgrades
old caches automatically even when hosted revisions are unchanged.

Auth actions distinguish rejected tokenless requests from credential failures.
Security telemetry, count thresholds, severity, stale-connector rules and alerts
are unchanged. Final live Cockpits show v1.12.4, Safe to use hosted, no open
operator actions and zero conflicts. The existing Monitor picked up local source
changes; no sync-service restart, new daemon, schedule, credentials, access,
schema or permissions change was required. Recurring lint stays detection-only;
this release grants no standing archival or deletion authority.

## Verified independent-publication release — 3 October 2026

Annotated **v1.12.3** (`8c3448d5d2d4e4ea3b072da280e6fd682b398d8b`)
is deployed and verified on both existing owner-isolated services. Each guarded
gate passed 614 tests: 603 passed, 11 optional skips, zero failures. ERS completed
at 12:32:23 UTC; JEM completed at 12:34:24 UTC. Both London machines are started,
health reports 1.12.3 with the expected image revision/version labels, and
unauthenticated MCP remains 401. JEM Fly release 99 uses image
`deployment-01M40W25MGGNB5ZTEJY00VK9KZ`; private ERS provenance remains in its
owning overlay runbook and `.brain-deploy/provenance.jsonl`.

The existing Mac Monitor restarted onto the fixed local sync build; both profiles
report current sync with zero conflicts and hosted version 1.12.3. The approved
single-file cloud reconciliation preserved its bytes and retained recovery
files, installed an independent canonical inode, and propagated normally through
OneDrive. Native cloud readback confirmed the exact canonical filename and hash,
rather than an internal recovery filename. No direct cloud upload/move, recovery
cleanup, credential, access, schema, permission or daemon change was performed.
See [publication and recovery identities](hosted-brain-recovery-and-git-export.md#cloud-mirror-publication-and-recovery-identities).

> Current status: the old Fly volume + git working-copy pilot is retired. Keep this document as the hosted HTTP deployment runbook, but the runtime state now belongs in Supabase Postgres plus private Supabase Storage. The personal hosted MCP serves only `ai-brain-jem`; local stdio `brain-local` remains the local-filesystem fallback. The ERS Brain runs on a separately owned deployment.

This is the hosted target for remote MCP clients that need a public HTTPS URL. Fly can host the Node MCP server and OAuth flow, but it must not be the operational Brain data store. Markdown revisions are read/written through the configured `RevisionStore`; original/source artifacts are retained in the configured artifact store.

## Lint freshness release — 3 October 2026

Annotated **v1.12.2** (public source `b5e4db71f23f4e2272c856cfa6b335bb9d588318`) is deployed and verified on both existing owner-isolated services. ERS completed its guarded deployment at 07:32:34 UTC; JEM completed at 07:33:29 UTC. Each release gate passed 607 tests: 596 passed, 11 optional skips, zero failures. Both London machines are started, public health reports 1.12.2, OCI revision/version labels match their intended release commits, and unauthenticated MCP requests remain 401. ERS overlay/image provenance stays in its private owning repository.

The release integrates current hosted structured lint with the local Doctor/Cockpit, preserving separate assessment and observation timestamps and historical failed/unobserved results. The already-landed sync network-outage resilience change is included. No migration, credential, permission, routine, Brain content or mechanical-fix application was required. The existing Mac Monitor picked up Doctor/Cockpit source changes automatically; no manual Monitor or sync restart was needed. [Freshness contract](hosted-cockpit.md#structured-lint-freshness).

## Managed Fly credentials

The reusable method is documented in the owner-maintained [Automation Credential Lifecycle protocol](https://github.com/JEM-Fizbit/ai-knowledge/blob/main/protocols/AUTOMATION_CREDENTIAL_LIFECYCLE.md) (private knowledge library). This runbook remains the authority for Brain-specific commands and settings.

**Verified 26 September 2026:** v1.12.1 (annotated tag object `398f854a14c33c11ed23cff5af4a3c0ad9880118`, public source `c487b18374bacd1e6943327d52d55566f347673a`) deployed successfully using the new Keychain tokens on both owner stacks. JEM completed at 12:52:41 UTC; the separate owner overlay completed at 12:53:54 UTC with its private provenance. Each guarded release passed 590 tests: 579 passed, 11 optional skips, zero failures. Two additional controlled CLI lifecycle tests passed for failed replacement preserving the active credential, verified replacement retaining the previous credential, and retirement refusing absent deployment proof. Those fixtures mock only the Fly/Keychain subprocess boundary; real issuance, Keychain readback, both app scopes, read-only attenuation, cross-Brain refusal and actual deployment were separately verified live.

Both current tokens expire on **25 March 2027**. Repeated Monitor reports show current credentials, passing Fly/hosted health, v1.12.1, fresh sync and zero conflicts. The automation config directories contain no saved account-login token. Existing runtime credentials and profile bindings were preserved. Monitor displays the credential check under Checks; the status command reports exact expiry. Normal operation now needs no Fly browser login; replacement issuance can still require the owner to sign in.

Local guarded deployment uses a separate app-scoped token per Brain, stored in macOS Keychain. Monitor uses a read-only derivative of that app token; it never loads the deployment credential. Both paths use a separate automation config directory with no cached human login and override ambient Fly tokens. The deployment target must match the checkout's `fly.toml`; an explicitly supplied Brain id must also match the credential profile. Tokens are loaded only after release tests and final guards pass. All `FLY_` variables are removed from test subprocesses.

The default lifetime is **180 days**, with a Monitor warning during the final **30 days**. Expired/missing credentials or unavailable Keychain access produce an automation-access warning; the independently checked hosted service and sync can remain healthy. There is no unattended creation of replacement credentials from an all-powerful account token. Fly may require a fresh owner sign-in when issuing replacements.

Secrets travel between Fly, Node and the native Keychain helper through private pipes or the specific Fly child's environment. They are not stored in profiles, app bundles, metadata, command arguments or test environments. Never run the helper's `get` command or Fly token creation/debug commands directly into a visible terminal or tool result. The helper keeps a stable signing identity and source record; reinstalling an unchanged helper is a no-op. A changed helper requires an explicit Keychain-access migration review instead of silently breaking background access.

Install once using `npm run fly:credentials:install`. Provision or replace with explicit owner bindings:

```sh
npm run fly:credentials -- provision --brain-id <brain-id> --app <app> \
  --owner <owner-email> --fly-config-dir <absolute-owner-login-directory>
npm run fly:credentials -- status
npm run fly:credentials -- verify --brain-id <brain-id> --app <app>
```

Provisioning checks the owner login, stores and reads back new Keychain items, verifies both tokens against the exact app, then atomically switches metadata. A serialized lock prevents concurrent replacements; a metadata-only transaction records the candidate token name before creation for crash recovery. Failed validation leaves the active credential unchanged and attempts to revoke only the newly created candidate. An interrupted operation's lock/transaction requires review; never blindly retry or delete an active lock. The previous working credential is retained during replacement. After a successful guarded deployment records the replacement's non-secret credential reference, retire it with:

```sh
npm run fly:credentials -- retire-previous --brain-id <brain-id> --app <app>
```

Retirement rechecks both new credentials and requires matching successful deployment provenance before revoking the previous token. Another replacement is refused while retirement remains outstanding. Metadata and transaction receipts are owner-only under the local Brain MCP application-support directory; they contain references, owner/app bindings and expiry, never secrets. A local same-user process can invoke the trusted helper: Keychain prevents plaintext custody, not compromise of the signed-in user account.

Other platforms/CI can deliberately select `BRAIN_FLY_AUTH_MODE=external` with an explicitly supplied scoped `FLY_API_TOKEN` or `FLY_ACCESS_TOKEN`; this is not a silent fallback from failed local Keychain access. A monitor profile still requires its local managed metadata. The existing isolated owner browser logins remain available for account administration and replacement issuance.

## Verified sync reliability release — 26 September 2026

Both isolated services now run annotated public v1.12.0 through guarded deployments. JEM source `14a06d3` deployed at 11:35:24 UTC; private overlay provenance remains in the owning repository. Both release test gates, live health/version, authenticated reads and local Monitor profiles pass. No live schema or permission change was required. [Verification and recovery behavior](hosted-cockpit.md#independent-sync-recovery-v1120).

## Verified maintenance release — 10 September 2026

**Build-boundary maintenance release completed 18 September:** annotated v1.11.2 carried the tested Docker-context allow-list through the protected ERS intake. The ERS guarded release passed 554 tests (543 pass, 11 existing skips, zero failures), transferred an 806.81 kB restricted context to Depot, deployed Fly release 26/image `deployment-01M2T4WQ8X3VFYY5PYYRJDKSG8`, and returned healthy v1.11.2 runtime state. The authenticated App Builders page readback immediately after the build showed the shared builder in LHR at 4 CPU / 4 GB. Application source, database schema, runtime credentials, permissions and Brain content were unchanged.

JEM v1.9.0 deployed through `deploy:guarded` from annotated tag v1.9.0 (`8aa762261e616ec0c19f3945da396d04ee7fd7d7`) at 22:32:58 UTC. Image: `registry.fly.io/jem-brain-mcp:deployment-01M26Q5PEJKVD5WDQES87N9K9N`. The independent ERS guarded release also serves v1.9.0; its operational provenance remains in the private overlay. No schema, credential, grant or DNS change was required. Health confirms Postgres revisions/OAuth and disabled Git hot path. Current client metadata acceptance remains open under spec 020.

## Shape

**Released 13 September:** [v1.11.1 preflight maintenance](preflight-maintenance-release.md) is deployed and verified on both existing services. Both guarded full test runs and live preflight/health checks pass. The overlay guard permits PNG/PDF/DOCX only under `docs/reviews/`; runtime/executable overlay changes remain prohibited.

- App name: `jem-brain-mcp`
- Public base: `https://jem-brain-mcp.fly.dev`
- MCP endpoint: `https://jem-brain-mcp.fly.dev/mcp`
- GitHub OAuth callback: `https://jem-brain-mcp.fly.dev/authorize/github/callback`
- Revision store: Supabase Postgres (`brain` schema)
- Artifact store: private Supabase Storage bucket (`brain-artifacts`)
- OAuth state root: deployment secret/storage path as configured by the hosted MCP server
- Brain registry: image-bundled `config/brain-platform.john-ers-pilot.json`
- Local Markdown mirror: maintained by the local sync agent, not by a Fly git checkout

## Why Fly Still Fits

The hosted MCP server needs a public HTTPS endpoint, a Node runtime, and OAuth callback handling. Fly is acceptable for that compute layer.

Fly should not provide the live Brain working copy. The previous deployment used a persistent volume and git checkout as the hosted write path. That path is retired because it allowed hosted state and local Markdown state to drift. Git is emergency async export/history only and must not return to routine Brain operations; see `docs/hosted-brain-recovery-and-git-export.md`.

The committed `fly.toml`, `Dockerfile`, and Fly entrypoint intentionally enforce this: no deploy key mount, no `BRAIN_AUTO_SYNC`, no `BRAIN_AUTO_PUSH`, and no SSH setup in the runtime image. Keep Supabase database URLs, OAuth secrets, and any service-role keys in Fly secrets, not in `fly.toml`.

## Builder region and build-input boundary

The build machine's region is separate from `primary_region` (runtime) and from image-registry storage. On 14 September 2026 the ERS Fly **Organization → Settings → App Builders → Configure** UI offered explicit region selection including London. John approved the ERS change; the dashboard confirmed LHR at unchanged 4 CPU / 4 GB on 14 September at approximately 21:09 UTC. The next guarded Depot build completed on 18 September, and the same authenticated App Builders page showed the shared builder still in LHR immediately afterward. See [the builder review](fly-builder-region-handoff.md#ers-acceptance-build-completed--18-september-2026).

Use an explicit London builder configuration for the approved move, keeping hardware unchanged. Read back the setting and check the next guarded build's actual region. Do not rely on the operator's physical location or silently fall back to a different region. Configuration changes recreate the shared builder and lose cached layers; coordinate with every app using the organisation builder and obtain approval before resetting it. This setting does not establish residency for registry replicas, logs, control-plane or support processing.

The root `.dockerignore` is a build-input allow-list, independent of `.gitignore`: package manifests, TypeScript source/configuration, `config/brain-platform.*.json`, the public CA certificate, README, licence and the Fly entrypoint. Keep credentials and Brain/source bytes out of those reviewed paths. Docker receives the allowed context, which is a wider boundary than final-image `COPY` instructions alone. Any new build input requires an explicit ignore-rule review; do not restore broad directory includes for convenience. Guarded release build arguments remain only commit SHA and app version, with no runtime credentials forwarded as build secrets. ERS adopted this protected build file through annotated upstream v1.11.2; the overlay retains no protected-path divergence.

## One-Time Setup

Apply the Supabase migrations and security gate before deploying the hosted MCP runtime:

```text
db/migrations/2026-06-14_001_hosted_brain_postgres.sql
db/migrations/2026-06-14_002_harden_hosted_brain_advisors.sql
db/migrations/2026-06-14_003_brain_runtime_role.sql
db/migrations/2026-06-22_001_durable_oauth_state.sql
db/migrations/2026-07-08_001_brain_file_tombstones.sql
db/migrations/2026-07-17_001_brain_revision_fts.sql
db/migrations/2026-08-19_001_bounded_sync_observability.sql
db/migrations/2026-08-22_001_source_reference_identity.sql
db/migrations/2026-08-25_001_entra_access_grants.sql
db/migrations/2026-10-22_001_brain_write_admission.sql
db/migrations/2026-10-23_001_monitor_installations.sql
db/migrations/2026-12-05_001_semantic_chunks.sql
db/migrations/20260911113912_resumable_local_ingestion.sql
db/seeds/2026-06-14_001_bootstrap_pilot_brain.sql
db/seeds/2026-06-24_001_bootstrap_ers_brain_pilot.sql
docs/security/hosted-brain-supabase-security-gate.md
```

Migration `003` creates a no-login `brain_runtime` role with Brain-schema table grants and matching RLS policies. Create a separate login role/user for the hosted runtime, grant it membership in `brain_runtime`, and use that login in `BRAIN_REVISION_DATABASE_URL`. For Supabase pooler URLs, preserve the tenant suffix in the username format, for example `brain_runtime_user.<project-ref>`. Keep the database owner and Supabase service-role database credentials for administration only.

The migrations above are the complete current sequence and must be applied in filename order. The 2026-07-17 migration adds only a tombstone-filtered GIN full-text index over private revision content. The 2026-08-19 migration adds the private, runtime-only `brain.sync_heartbeats` current-state table and a small partial index for hosted operational telemetry; it does not delete historical heartbeat events. The 2026-08-22 migration adds portable source-reference identity fields and the private, runtime-only `brain.source_brain_links` table without invalidating existing source or artifact rows. The 2026-08-25 migration adds tenant-stable principals, current grant status/version fields and the private append-only access audit. The 2026-12-05 migration installs `vector` in the `extensions` schema and adds the private, runtime-only `brain.semantic_chunks` table (embeddings and offsets, no chunk text); it is inert until the deployment sets `BRAIN_SEMANTIC_BACKEND=pgvector` (spec 027). Apply and security-check each migration separately on every deployment database.

After the 2026-08-19 migration, require the doctor to report
`sync_heartbeat.details.storageMode=current_state` and prove a fresh state row
before considering legacy heartbeat cleanup. A missing table is an actionable
migration warning even when the compatibility event is current. Historical
`sync_heartbeat` deletion is a separate, explicitly approved operation: bind
the command to one Brain/profile tuple, preserve the non-heartbeat count, use
bounded batches, and verify the current-state row again afterward. The
2026-08-26 JEM/ERS execution evidence is recorded in the Supabase security
gate and Decisions log.

> **`BRAIN_REVISION_DATABASE_URL` must use the Supabase _transaction_ pooler (port `6543`), not the _session_ pooler (port `5432`).** The runtime is a long-running server with a `pg.Pool`, and it shares the project's pooler client budget with the always-on local sync daemon and operator scripts. Session mode has a hard client cap (`pool_size`, ~15) and exhausts under that combined load with `EMAXCONNSESSION: max clients reached in session mode` (user-visible as failed Brain writes). The transaction pooler multiplexes short-lived clients and removes the ceiling; the code is compatible (client-scoped `begin`/`commit`, no named prepared statements / session GUCs / advisory locks / `LISTEN`). A secret reset that reverts this to `:5432` will re-trigger the outage — keep it on `:6543`. Use `sslmode=verify-full&sslrootcert=/app/config/prod-ca-2021.crt`; the image-bundled file is Supabase's public Root 2021 CA, not a tenant secret. Also keep `BRAIN_PG_POOL_MAX` (default 4) modest so the hosted runtime pool + telemetry pool + local sync pool sum well under the budget. Owned Postgres pools for the hosted runtime/source metadata, OAuth state, and local sync bound network stalls with `BRAIN_PG_CONNECTION_TIMEOUT_MS` (default `5000`), `BRAIN_PG_QUERY_TIMEOUT_MS` (default `30000`), `BRAIN_PG_STATEMENT_TIMEOUT_MS` (defaults to query timeout), and `BRAIN_PG_IDLE_TIMEOUT_MS` (default `10000`); OAuth state uses `BRAIN_OAUTH_STATE_PG_POOL_MAX` (default 2) for its pool size. Background and rationale: `ai-knowledge/protocols/SUPABASE_BEST_PRACTICES.md` § Connection Pooler Configuration.

Create or update a GitHub OAuth app for the hosted callback:

```text
Application name: Brain MCP Server
Homepage URL: https://jem-brain-mcp.fly.dev
Authorization callback URL: https://jem-brain-mcp.fly.dev/authorize/github/callback
Scopes requested by the server: read:user user:email
```

Create the Fly app:

```bash
fly apps create jem-brain-mcp
```

Set runtime secrets. Do not commit these values.

```bash
fly secrets set \
  MCP_OAUTH_SIGNING_SECRET="$(openssl rand -base64 48)" \
  GITHUB_OAUTH_CLIENT_ID="<hosted-github-oauth-client-id>" \
  GITHUB_OAUTH_CLIENT_SECRET="<hosted-github-oauth-client-secret>" \
  GITHUB_ALLOWED_LOGINS="<fallback-github-login>" \
  GITHUB_ALLOWED_EMAILS="owner@example.com" \
  BRAIN_OAUTH_STATE_STORE="postgres" \
  MCP_OAUTH_REFRESH_REUSE_GRACE_SEC="15" \
  BRAIN_REVISION_STORE="postgres" \
  BRAIN_REVISION_DATABASE_URL="<brain-runtime-postgres-url>" \
  BRAIN_ARTIFACT_STORE="supabase" \
  BRAIN_ARTIFACT_BYTE_ACCESS="metadata_only" \
  BRAIN_SUPABASE_URL="https://<project-ref>.supabase.co" \
  BRAIN_SUPABASE_STORAGE_BUCKET="brain-artifacts" \
  BRAIN_HTTP_TIMING_LOGS="1" \
  BRAIN_LINT_MODE_OVERRIDES='{"ai-brain-jem":"graph"}' \
  --app jem-brain-mcp
```

Do not set `BRAIN_SUPABASE_SERVICE_ROLE_KEY` for normal hosted runtime source metadata/search. Add it only for an approved ingestion/admin process: local operator uploads use `BRAIN_ARTIFACT_BYTE_ACCESS=admin`; spec 026 direct session ingestion instead uses its explicit Brain/project-bound activation with `BRAIN_ARTIFACT_BYTE_ACCESS=metadata_only`. Hosted MCP returns the complete stored text for an exact reviewed Markdown companion when available; binary and pointer-only reads return manifests. It never returns original binary bytes or creates download URLs. The separately enabled spec 026 tools can issue exact-object upload-only grants.

Do not set `BRAIN_AUTO_SYNC=true`, `BRAIN_AUTO_PUSH=true`, or a deploy key for the Supabase-backed hosted runtime. Those belong to the retired git hot path.

The image-bundled registry is the access authority for the personal JEM-only deployment and matches John by stable GitHub provider id. `GITHUB_ALLOWED_LOGINS` and `GITHUB_ALLOWED_EMAILS` are fallback controls for the default Brain only; do not use them as an organisational access model.

Hosted OAuth client registration, auth-code, OAuth-state, and refresh-token metadata should use `BRAIN_OAUTH_STATE_STORE=postgres`. File-backed OAuth state is acceptable for local harnesses only; on Fly it can be lost with machine replacement and leave Claude/ChatGPT connectors holding stale credentials. `MCP_OAUTH_REFRESH_REUSE_GRACE_SEC=15` preserves normal refresh-token rotation while tolerating short cloud-client refresh races across web, desktop, and mobile surfaces.

When migrating an already-enrolled connector from file-backed OAuth state to Postgres-backed OAuth state, expect one re-enrollment per client account. Existing Claude-held refresh tokens cannot be migrated from the server side because the server only stores their hash. After re-enrollment, future redeploys and Fly machine replacement should not require reconnecting solely because the server lost OAuth state.

The personal deployment must point only to a personal-owned, JEM-only Supabase project. The ERS deployment uses a separate ERS-owned project with the same migrations and environment contract.

JEM explicitly uses `BRAIN_IDENTITY_PROVIDERS=github` and
`BRAIN_IDENTITY_DEFAULT_PROVIDER=github`; it never loads Entra/Graph admin
configuration. ERS Entra migration, fixed groups, Owner bootstrap, dual-mode
canary, Entra-only cutover and rollback are governed by
[`ers-entra-access-runbook.md`](ers-entra-access-runbook.md). Do not copy its
private ERS values into this public Fly profile.

The enabled-provider set is also a live token boundary. Authorization-code
exchange, refresh and MCP bearer authentication reject any provider absent from
`BRAIN_IDENTITY_PROVIDERS` before consulting the grant store. This makes an
Entra-only ERS deployment deny pre-cutover GitHub tokens while leaving JEM's
separate GitHub-only deployment unaffected.

The Fly runtime reads the non-secret JEM-only registry from `/app/config/brain-platform.john-ers-pilot.json`. The filename is retained for deployment compatibility; its contents, not its historical name, define the current single-Brain registry. Do not depend on `/data/config/registry.json` for the current deployment.

For local operator scripts, copy `.env.local.example` to `.env.local` and fill the secret values once. The Postgres/Supabase smoke, seed, verify, inventory, and upload scripts load `.env.local` automatically; deployment still uses the hosting secret manager.

## Deploy

In a clean release checkout, use the supported Node and npm versions. Run `npm ci` and `npm run build` before the guard. Its environment loader imports the compiled runtime binding before the test suite starts. Verify the local Monitor assets against the release manifest when enabled.

Production deploys are release-tag-only. Every commit that changes the package
version must receive its matching annotated `v<version>` tag immediately; do not
deploy an untagged branch head or a lightweight tag.

```bash
BRAIN_FLY_APP=jem-brain-mcp npm run deploy:guarded
```

The guarded deploy refuses a dirty tree, a non-exact or non-annotated tag, and a
tag that does not match `package.json`. It runs `npm test` before calling Fly,
with hosted-runtime and credential environment variables removed from the test
subprocess so `.env.local` cannot redirect isolated tests to the live database,
passes the commit SHA and package version into OCI image labels, and appends the
successful app/tag/SHA/date record to the ignored local file
`.brain-deploy/provenance.jsonl` (override with
`BRAIN_DEPLOY_PROVENANCE_FILE`).

A private deployment mirror may carry a thin environment overlay while still
pinning its source release to an annotated upstream tag. In that checkout, set
`BRAIN_DEPLOY_UPSTREAM_TAG=v<version>` when running `deploy:guarded`. Overlay
mode requires the upstream tag to match `package.json` and be an ancestor of
`HEAD`; permits only added/modified `config/*.json`, `fly.toml`,
`test/deploy-expectations.json`, and `docs/*.md`; requires all four overlay
surfaces; and rejects every source, database, script, package, Dockerfile,
deletion, or rename delta. Provenance records both the peeled upstream SHA and
the overlay SHA, while the OCI revision label identifies the actual overlay
commit used to build the image. Do not use overlay mode to deploy a source-code
fork or to bypass a failing release gate.

### JEM tool verification

After [runtime smoke tests](#runtime-smoke-tests), verify every MCP tool change
in **both designated JEM ChatGPT clients**. Follow the
[private JEM operator checklist](https://github.com/JEM-Fizbit/ai-brain-jem/blob/main/docs/ref_jem_brain_operator_handover.md#jem-tool-changes).
This manual step applies to releases and rollbacks that add, remove or rename
tools or change descriptions, schemas, results, permissions or behaviour.
The guarded command records deployment only.

For each client, check discovery and run each changed action through its own
connection with a known result and a negative or boundary case. For removals,
verify absence and call a surviving action. Match live results to fresh hosted
tool receipts in separate time windows. A correct answer obtained by other
means cannot establish that the action worked. Respect existing permissions
and record gaps privately, including any effects unsafe to test.

Until both clients pass, report **deployed, client verification pending**.
If a client has stale tools, use the
[connector recovery procedure](protocols/OPENAI_MCP_CONNECTOR_RECOVERY.md)
within approved scope and retest.

### Personal source-reader release (v1.11.3)

This release takes the reviewed source-companion reader fix on the v1.11.2 build
boundary. It deliberately excludes subsequent local sync/recovery/profile work
on main. The approved target is `jem-brain-mcp` only; ERS is not deployed.
No schema, data migration, credential, or permission changes are required.

Preflight on 25 September found personal production at v1.11.1, image
`registry.fly.io/jem-brain-mcp:deployment-01M2DPDKM9AAVJEVH7HTAY7RRC`
(OCI revision `24ddb85794fbe1095f762ea937a8e8925b8b687e`), with passing
hosted health. Preserve this image as the rollback target. The local sync
heartbeat was stale; acceptance must use authenticated hosted source discovery
and an exact reviewed-companion read, not the local mirror.

Deployment completed 25 September 2026 at 17:52 UTC. Fly image
`registry.fly.io/jem-brain-mcp:deployment-01M3CV2Q7JEJX3YQMYEC5A9G33`
reports OCI revision `0082f8b12f2f83567e6fdac0e2881cde11bb2164`, version
1.11.3, and passing health on the existing London machine. The release guard
passed 545 tests (11 existing skips, zero failures). Authenticated source list
and exact reviewed companion read passed; see [ingestion acceptance](local-source-ingestion.md#reviewed-companion-read-back).
The release tag identifies the narrow deployed branch; subsequent main merges
and documentation commits are not additional deployments.

## Runtime Smoke Tests

```bash
curl -s https://jem-brain-mcp.fly.dev/health | jq .
curl -i https://jem-brain-mcp.fly.dev/.well-known/oauth-protected-resource/mcp
```

`/health` should report `runtime.revisionStore=postgres`, `runtime.artifactStore=supabase`, `runtime.oauthStateStore=postgres`, and `runtime.gitHotPath=disabled`. It must not include database URLs, Supabase keys, or other secret values.

Then enroll a remote MCP client against:

```text
https://jem-brain-mcp.fly.dev/mcp
```

For an operator-controlled OAuth enrollment smoke, run:

```bash
BRAIN_ID=ai-brain-jem \
BRAIN_MONITOR_CONFIG_FILE="$HOME/Applications/Brain Monitor.app/Contents/Resources/brain-menubar-config.json" \
npm run smoke:hosted:oauth
```

The script reuses a local refresh-token cache when available, then performs read-only hosted MCP checks. On first run, or when the cached grant has expired or been revoked, it registers a temporary public OAuth client, opens or prints the GitHub authorization URL, listens on a local loopback callback, exchanges the authorization code, and updates the cache. Access tokens stay in memory; only the rotating refresh token is written locally with `0600` permissions. Set `BRAIN_HOSTED_OAUTH_OPEN=0` to print the URL without opening a browser, `BRAIN_HOSTED_OAUTH_TOKEN_CACHE` to override the cache path, or pass `--reauth` to force a new browser approval.

The doctor and OAuth smoke are database/telemetry-aware operator commands. If
`BRAIN_REVISION_DATABASE_URL` is present, both fail before network access unless
the Brain id, hosted base URL and expected Supabase project ref form an explicit
matching tuple. Selecting the owner-only generated Brain Monitor config as above
loads that tuple from the named profile and overrides any ambient repo
`.env.local` credential. A single-profile manual environment must instead set
`BRAIN_EXPECTED_SUPABASE_PROJECT_REF` explicitly; changing only `BRAIN_ID` is
not a safe profile switch.

For a single operator rehearsal that runs the hosted doctor, OAuth MCP read/write parity, local-to-hosted parity, conflict lifecycle, latency snapshot, and final doctor summary, run:

```bash
npm run hosted:test-drive
```

The final output is intended to be readable without inspecting raw JSON: it reports pass/warn/fail status, hosted/local inventory, open conflicts, sync cycle activity, user-facing read/write/sync latency, and the next operator action. Use `--read-only` for a non-mutating check or `--skip-conflict` when the write parity checks are desired but the conflict lifecycle is not.

After `hosted:test-drive` passes, follow [`docs/hosted-client-cutover.md`](./hosted-client-cutover.md) to add hosted MCP as a shadow `brain-hosted` connector in Claude or Codex, exercise real-client reads and one narrow write, and decide when to promote hosted as the normal remote JEM path.

For a non-destructive hosted operator check, run:

```bash
BRAIN_ID=ai-brain-jem \
BRAIN_MONITOR_CONFIG_FILE="$HOME/Applications/Brain Monitor.app/Contents/Resources/brain-menubar-config.json" \
npm run hosted:doctor
```

The doctor reports public hosted health, Supabase Postgres summary counts, local sync state, last successful sync health, sync lock state, lint freshness, pending inbox files, launchd status on macOS, Fly app status when `flyctl` is available, and a `pooler_config` check that classifies `BRAIN_REVISION_DATABASE_URL` (warns on the session pooler `:5432`; reports active connection count + per-pool `max`). It redacts database credentials by reporting only whether the database URL is set. A failed hosted health, Postgres summary, or sync health error exits non-zero; stale local launchd/Fly/lint/inbox warnings are reported without blocking the command. Set `BRAIN_SYNC_HEALTH_MAX_AGE_MS` to change the stale-health threshold, `BRAIN_SYNC_CLOSE_TIMEOUT_MS` to change how long the local sync daemon waits for store shutdown before exiting for launchd restart, or `BRAIN_LINT_NUDGE_DAYS` to change the lint freshness threshold.

For a browser-visible local operator view over the same read-only checks, run:

```bash
npm run hosted:cockpit
```

The cockpit binds to `127.0.0.1:8787` by default and falls forward to the next available local port when the default is already occupied. In the consolidated Brain Monitor stack, `GET /api/doctor` reads the Monitor-owned last-good report and the page reloads that cache once per minute; it does not spawn a second doctor. A standalone cockpit with no `BRAIN_COCKPIT_DOCTOR_OUTPUT` retains on-demand doctor execution. The surface is intended for local visibility; it should not be exposed publicly or used as a general admin mutation surface. Set `BRAIN_COCKPIT_PORT` or `BRAIN_COCKPIT_HOST` only for deliberate local operator needs. Set `BRAIN_COCKPIT_PORT_FALLBACK=0` to make occupied-port startup fail instead of trying the next port.

File counts are inventory counts, not an activity log. Updating an existing smoke file should leave the hosted/local file counts unchanged. Use the cockpit's Recent Brain Activity panel, Operation Log, and Cockpit Watch to see revision writes, hosted MCP operations, conflict open/resolution events, sync pulls/pushes, and local-time timestamps while exercising hosted MCP operations.

The cockpit also reports latency and usage from the same telemetry table. User-facing read/write operation latency comes from real hosted MCP server tool calls, recorded to Supabase Postgres `brain.sync_events` with event type `hosted_mcp_latency`, metadata source `hosted_mcp_server`, `timingLayer = "server_tool"`, and `durationType = "server_tool_handler"`. Server telemetry writes are best-effort and non-blocking by default; use `BRAIN_HOSTED_MCP_LATENCY_AWAIT_DB_WRITE=1` only when deliberately diagnosing telemetry-write latency. Server rows include bounded sanitized DB summaries/spans when Postgres work occurs: operation/table names, durations, row counts, status, and bounded error text, never SQL text, query parameters, file content, patch text, source content, or search query text. Sync-wait latency comes from hosted smoke/test-drive flows because it measures local-hosted propagation, not a single server handler. Those flows also write client-observed end-to-end rows by default with source `hosted_mcp_client_e2e` and `timingLayer = "client_e2e"`; disable that diagnostic layer with `BRAIN_HOSTED_MCP_CLIENT_LATENCY_DB_WRITE=0`. `.brain-sync/hosted-mcp-latency.json` is only a fallback cache when Postgres is unavailable or `BRAIN_HOSTED_MCP_LATENCY_CACHE=1` is set. The doctor reads Postgres through one two-connection pool with a five-second timeout and refreshes historical operation telemetry at most every 15 minutes unless a manual force-deep check is requested. The dashboard shows SLO status, performance findings, DB span hotspots, timing-layer, operation-kind, exact-tool, slowest-operation, and DB-contribution summaries, plus total operation counts for all recorded server/sync telemetry, 24H, and 7D windows. The Activity tab has a bounded metadata-only operation log; tune its default 60-row/30-day window with `BRAIN_HOSTED_MCP_EVENT_LOG_LIMIT` and `BRAIN_HOSTED_MCP_EVENT_LOG_DAYS`. Infrastructure latency covers the hosted health request, Postgres summary query, most recent local sync cycle, total doctor run, and each underlying doctor check. The initial SLO layer is conservative and operator-facing; tune it with the `BRAIN_SLO_*` thresholds documented in `docs/hosted-cockpit.md`.

If doctor reports open conflicts, follow [`docs/conflict-resolution.md`](./conflict-resolution.md). Conflicts should be surfaced proactively and resolved with reviewed Markdown content, not hidden by manual database edits or duplicate filenames.

For a user-launchable local cockpit that does not require a Codex session or terminal to keep running, generate a reviewable macOS LaunchAgent:

```bash
npm run hosted:cockpit:launchd:plist
```

The generated plist binds cockpit to `127.0.0.1:8787`, disables port fallback so the URL stays stable, and writes logs beside the Brain sync health files. Review and install it per [`docs/hosted-cockpit.md`](./hosted-cockpit.md). This local LaunchAgent path remains the maintenance/sync operator surface. Spec 018 adds only the separate, deployment-bound ERS `/admin/access` permissions route; a general hosted maintenance, content or Brain-administration site remains deferred.

To include the hosted write/local mirror parity gate:

```bash
BRAIN_ID=ai-brain-jem \
BRAIN_MONITOR_CONFIG_FILE="$HOME/Applications/Brain Monitor.app/Contents/Resources/brain-menubar-config.json" \
npm run smoke:hosted:oauth -- --write --verify-local
```

This writes only `HOSTED_OAUTH_WRITE_SMOKE.md`, reads it back from hosted Postgres, and waits for the local Markdown mirror to match. If the launchd sync loop has not pulled it yet, the script runs one bounded sync cycle for that file.

To include the reverse local-to-hosted parity gate:

```bash
npm run smoke:hosted:oauth -- --local-write --verify-hosted
```

This writes only `HOSTED_OAUTH_WRITE_SMOKE.md` in the local Markdown Brain, waits for the local sync agent to push it to hosted Postgres, then verifies the hosted MCP read matches.

To include the hosted conflict lifecycle gate:

```bash
npm run smoke:hosted:oauth -- --conflict
```

This writes the dedicated smoke file through hosted MCP, creates a dirty local edit in a temporary local mirror, runs one bounded sync cycle to create a conflict, verifies the conflict is visible through hosted MCP, resolves it with reviewed replacement smoke content through `brain_resolve_conflict`, and removes the temporary mirror.

Expected first authenticated tool checks:

- `brain_list_brains`
- `brain_describe` with `brain_id=ai-brain-jem`
- `brain_load_context`
- `brain_list_files` should show hosted Markdown files from Postgres.
- `brain_sync_status` should report `Provider: revision` and the current open conflict count.
- `brain_list_conflicts` should show open sync conflicts or report none.
- `brain_search` should search hosted Markdown revisions from Postgres.
- `brain_list_sources` should show source manifests from Postgres.
- `brain_read_file` with `scope="sources"` returns exact retained Markdown companion text when available, otherwise a metadata manifest; it does not stream private binary artifact bytes.
- A small hosted write should create a Postgres revision without invoking git.

From a shell with hosted Supabase secrets set, the direct HTTP-handler smoke script exercises those same authenticated MCP paths without printing secrets:

```bash
npm run smoke:http:postgres
```

By default this does not write to the Brain. To include a tiny hosted write, set `BRAIN_HTTP_SMOKE_WRITE=1`; it writes `HOSTED_RUNTIME_SMOKE.md`.

For repeatable read-path latency checks, run the hosted benchmark. It calls read-only MCP tools multiple times and prints duration summaries only:

```bash
npm run bench:http:postgres
```

HTTP startup warms the hosted Brain store by default before accepting traffic. Set `BRAIN_HTTP_WARMUP=0` only for deliberate cold-start debugging. The benchmark also warms each measured scenario by default; set `BRAIN_HTTP_BENCH_WARMUP=0` to include cold path timings.

For the local Markdown mirror, `npm run sync -- watch` runs the interim polling sync loop. Set `BRAIN_SYNC_INTERVAL_MS` for cadence and `BRAIN_SYNC_WATCH_CYCLES` only for bounded smoke tests or scheduled jobs. Watch mode emits compact per-cycle summaries by default; set `BRAIN_SYNC_WATCH_OUTPUT=full` when debugging a specific sync report. Each successful watch cycle writes `${BRAIN_SYNC_STATE_FILE}.health.json` by default, or `BRAIN_SYNC_HEALTH_FILE` when set, with last-success counts for `hosted:doctor`.

The sync CLI uses an atomic lock file to prevent overlapping local mirror runs. By default the lock is `${BRAIN_SYNC_STATE_FILE}.lock`; set `BRAIN_SYNC_LOCK_FILE` only when the state path is shared in a non-standard layout. Locks include the owning PID and start time. A live owner still blocks overlapping runs, while malformed or dead-owner locks are replaced automatically on the next run.

Use `npm run sync -- summary` for routine operator checks. It reports compact counts and cursor status. Use `npm run sync -- status` only when the full tracked-file and hosted-head payload is needed for debugging.

On macOS, generate a reviewable launchd plist for the local mirror loop:

```bash
npm run sync:launchd:plist
```

The script writes `tmp/com.jem.brain-sync.plist` by default. Review it, then install manually if appropriate:

```bash
cp tmp/com.jem.brain-sync.plist ~/Library/LaunchAgents/com.jem.brain-sync.plist
launchctl load ~/Library/LaunchAgents/com.jem.brain-sync.plist
```

Unload it with:

```bash
launchctl unload ~/Library/LaunchAgents/com.jem.brain-sync.plist
```

The plist runs the compiled sync CLI directly through the absolute Node path captured when the plist is generated, relies on the repo `.env.local` for private Supabase settings, and writes logs under the Brain `.brain-sync/` directory by default. Set `BRAIN_SYNC_STATE_FILE`, `BRAIN_SYNC_LOCK_FILE`, `BRAIN_SYNC_HEALTH_FILE`, or `BRAIN_SYNC_LAUNCHD_LOG_DIR` to move daemon state and logs outside the Brain checkout. For SharePoint/OneDrive CloudStorage Brains, prefer `npm run sync:helper:install` to create an app under `~/Applications`, grant the generated helper app Full Disk Access, then use `npm run sync:helper:launchd:plist` if the helper should auto-start at login. macOS may deny raw launchd background processes direct access to the cloud-backed working tree even when Terminal can read it. A daemon-local checkout is a temporary fallback, not the normal authority, when OneDrive is the human-facing Brain source. Run `npm run build` before regenerating the plist or helper app, and regenerate it after changing Node installations.

After any deployment that changes schema, RLS, functions, Storage, or user-data access, rerun the security gate in `docs/security/hosted-brain-supabase-security-gate.md`.

## Notes

- Keep `auto_stop_machines = "off"` unless OAuth state is durably backed by Postgres and hosted warmup behavior has been checked after scale-to-zero/startup.
- If the app name changes, update `app`, `MCP_OAUTH_PUBLIC_BASE`, and GitHub OAuth callback URL together.
- Add client callback URLs to `MCP_OAUTH_ALLOWED_REDIRECT_URIS` only when a client requires a non-loopback redirect that is not already trusted. ChatGPT connector callbacks under `https://chatgpt.com/connector/oauth/<id>` and the legacy `https://chatgpt.com/connector_platform_oauth_redirect` callback are trusted by code; other remote callbacks should be added as exact values only.
- Brain dates use `BRAIN_DATE_TIME_ZONE`; the Fly app currently sets this to `Asia/Ho_Chi_Minh` so journal/log entries match John's working date rather than UTC.
- Store Supabase database URLs and service keys only in deployment secrets or a password manager. They must not appear in docs, commits, logs, screenshots, or client-side environment variables.
- `BRAIN_HTTP_TIMING_LOGS=1` enables coarse MCP request timing logs with method, path, status, and duration only; request bodies and authorization headers are not logged.

## Structural stabilization runtime contract

Steady-state ERS administration startup uses the same two-active-Owner floor as transactional grant mutations. The legacy `ENTRA_REQUIRED_INITIAL_OWNER_COUNT` provisioning setting does not raise the restart floor; existing grants remain unchanged. Provisioning and current role assignment are separate operator decisions.

Public OAuth registration is admitted atomically with defaults of 10,000 retained clients and 300 registrations per hour (`BRAIN_OAUTH_MAX_CLIENTS`, `BRAIN_OAUTH_REGISTRATIONS_PER_HOUR`). Invalid limits fail closed. Exhaustion returns 429 with Retry-After; existing clients and tokens remain valid. A bounded background sweep deletes expired codes, refresh tokens and upstream OAuth states, never client registrations or unexpired credentials. No identity migration is required.

Client write checks must use reviewed revision preconditions; see [capability contract](backend-capabilities.md). The OAuth smoke checks now read that evidence explicitly and verify local convergence after resolution. Source reads return retained exact Markdown companion text when present, otherwise the metadata manifest; a manifest-only assertion is incorrect.

Release the shared annotated tag first, then consume it through the ERS protected-overlay gate. Verify both owner-isolated deployments and restart the existing local Monitor children onto the matching built runtime. This does not authorize company-wide expansion; spec 020 records rollout acceptance separately.

## Authenticated monitoring release

`/monitor` is enabled when the hosted Postgres runtime is configured; `BRAIN_MONITORING_ENABLED=0` disables it. It uses existing OAuth state and requires no migration, provider permission expansion or additional upstream callback. Budget two extra bounded database connections per process. Verify the shell, unauthenticated API refusal and the existing-provider login flow after guarded deployment. See [monitoring runbook](hosted-monitoring.md).

Private overlay documentation includes `BACKLOG.md` and the exact `docs/reviews/production-acceptance-evidence.json` path. Arbitrary JSON and all protected runtime changes remain refused.

## Local ingestion delivery

The v1.11.0 operator CLI uses the additive `ingestion_jobs` migration listed above; apply it under each deployment owner and rerun the Supabase security gate. Both existing owner deployments completed this migration and passed the gate on 11 September 2026; their job tables remained empty. Runtime hosting stays metadata-only and receives no Storage service key. The migration is unused by hosted MCP/monitoring until an explicit operator job is created. [Local ingestion runbook](local-source-ingestion.md).


## Optional Monitor release assets

[Spec 024 distribution](monitor-distribution.md) adds an opt-in installation
inventory and signed application feed. Neither is activated by a normal server
upgrade. The inventory migration above requires separate production approval and
the Supabase security gate per owner. Exact private operator IDs live in the
owner's `config/monitor-operators.json`; enable only through
`BRAIN_MONITOR_POLICY_FILE` after the gate.

Prepared signed archives and appcast are staged under ignored
`config/monitor-release-assets/`, with a committed
`config/monitor-release-manifest.json`. The guarded deploy verifies owner, digest,
size and exact file allowlist against the selected `fly.toml`, then repeats after
tests. Docker admits only the named appcast/architecture archives and policy/
manifest. Do not put profiles, credentials or Brain source bytes there. Set
`BRAIN_MONITOR_RELEASE_DIR=/app/config/monitor-release-assets` only after a signed
bootstrap/upgrade canary and the separately approved publication decision.

## Direct session source ingestion activation

Spec 026 is disabled by default. After the separate security approval, enable only
the selected owner with `BRAIN_HOSTED_INGESTION_BRAINS` equal to `BRAIN_ID`. Reuse
the existing private Storage credentials and bucket and the existing private
ingestion-job table. Require matching `BRAIN_EXPECTED_SUPABASE_PROJECT_REF`,
`BRAIN_SUPABASE_URL` and database/key project binding. Do not add public grants or
change bucket limits implicitly. JEM and ERS activate and verify independently.
Read [the exact exposure, checks and acceptance sequence](specs/026-direct-session-source-ingestion.md#activation-and-security-decision)
before activating. Deploying code with this setting absent does not enable uploads.
