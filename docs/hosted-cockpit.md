# Hosted Brain Cockpit

## Optional local maintenance observation

Automatic menu-bar Doctor checks can leave one aggregate file for an authorised
reviewer who cannot reach loopback. There is no upload client or new schedule.
By default nothing is written. The operator must select an existing private
directory and verify its ownership, sharing and reader access separately.
An owner-only `~/.config/brain-monitor/<brainId>.observation.json` selects
`enabled` (true), `brainId`, the exact `brainDir`, a canonical `directory`
under the operator's home and its numeric `inode`. Use a separate empty
directory outside the vault. Disable by setting enabled to false. Remove the
reader's access separately if appropriate. Changing the destination inode
requires deliberate re-enrolment.

The Doctor replaces `maintenance-observation.txt` atomically at most twice
an hour during normal operation, retrying incomplete inventory after five
minutes. These intervals limit local hashing and file churn. A reader must
check owner, timestamps, status, counts and the actual delivery time. Cached
lint has its own timestamp. A missing, stale or null result cannot clear a
check. No names of files or people, paths, text, credentials, raw error
messages, source digests or task identifiers are exported. Sharing a location
also shares operational information. Keep access private.

The inventory compares tracked Markdown against current hosted revisions
and local bytes. Source companions outside vault sync are counted separately.
Format 2 counts only unique working basenames with a single exact second-level
index heading. A working original must match both its registered local path and
digest. A format 1 report is refreshed on the next automatic check.
The source comparison covers active original records with matching local
paths. Compare mapped record counts with distinct mapped paths to spot duplicates.
Edited Markdown companions may differ from archived originals.
Check other records at their owners. Counts do not verify remote object
bytes, all clients or successful delivery. A partial result never authorises
repairs or source replacement. The existing Doctor status is independent of
export delivery. The summary precedes alarm filtering. Observations span
multiple reads. Check for intervening changes before relying on the result.

### Optional source comparison

An enrolled profile can also set `sourceBaselineSha256` to the SHA-256 of a
reviewed, owner-only `<brainId>.source-baseline.json` beside its observation
configuration. Never put the baseline in the report directory. Its keys are
SHA-256 values of UTF-8 paths relative to the project, including `sources/`.
Each value is a pair containing a role and a SHA-256 of file bytes. The role
`mapped` means an active local original. Other roles describe local exceptions.
Only the operator can approve a new baseline. Removing the setting stops this
comparison. Existing profiles without the setting retain their original report.

The format 2 report adds `sourceComparison` version 1 for this opt-in only.
It compares two independent scans of non-hidden files. The 32-character
baseline ID is the first 32 hex digits of SHA-256 over the UTF-8 string
`source-comparison-v1:` followed by the lowercase baseline pin.
No paths, individual hashes or exception descriptions leave the device.
`match` requires stable scans and zero added, removed, changed or remapped
paths. A rename counts as one removal and one addition. Remapping checks
active local membership for paths present in both sets. It cannot certify
remote object custody or registration identity. Check those separately.
`investigate` reports counts for a stable difference. A missing, invalid or
inaccessible baseline, unstable scan or failed inventory yields `unobserved`
and the short retry interval. Neither result authorises a repair.
Require the expected profile, version and baseline ID, a fresh Doctor report
and ordered comparison times within the inventory interval. A missing or
stale comparison cannot clear a required check even if totals match.

### Optional local credential and link checks

To enable the check, add `knowledgeScan` with `binary` and `rules` set to
the reviewed SHA-256 digests of the Homebrew Gitleaks executable at
`/opt/homebrew/bin/gitleaks` and `~/.config/gitleaks/global.toml`.
After an upgrade verify the new versions before updating either pin.
Removing the setting disables this check. An enrollment change refreshes
the observation on the next automatic cycle. Other profiles do not opt in.

The Doctor reads current hosted Markdown, including source companions,
into memory. File, revision and hash must agree across the initial sync
inventory, scan and final hosted check. A mismatch invalidates coverage.
It sends each document through a local pipe with an empty child environment.
It never scans stored original binaries or earlier revisions. The check
detects patterns and can miss secrets. It ignores source opt-out comments
and excludes a specific generic match for historical audit counts.

Format 2 adds `knowledge` version 1. Require a fresh observation and
`scanned` equal to the vault plus hosted-only source count. A `checked`
status means zero flagged documents. For `review`, an authorised local
operator can repeat `inspectHeads` with the enrolled pins and profile pool
to inspect only filename and rule in memory. Treat filenames as private.
Verify each candidate privately and follow the owner’s incident procedure.
Never send a matched value to a model. A failed scan, missing pins,
inconsistent inventory or timeout yields `unobserved` and a short retry.
Never infer a clear result from missing evidence or from Doctor status.

For trend comparisons, `pages` excludes source companions and rotated
LOG and JOURNAL archives. `links` counts resolved non-self internal link
edges in that set. Identical targets repeated in the same syntax on a
page count once. Different syntaxes can count separately. `components` counts connected groups ignoring
direction, including isolated pages. These descriptive counts do not
change lint findings, alert thresholds or authorisation to edit.

## Connectivity recovery — 11 November 2026

The local sync worker preserves transport codes from nested `AggregateError`
and `cause` chains in its PID-bound health report. This includes macOS
`EADDRNOTAVAIL` and `ENETDOWN`, alongside DNS, refused/reset connection and
timeout errors. A known connectivity failure follows the existing paced
network retry path (15, 30, 60, 120, then 300 seconds), without exhausting
the three-attempt fault budget. Reconnection resumes normal sync automatically;
no new daemon, shorter healthy polling interval or database change is needed.

Every branch in a wrapped error must be a recognized transport failure.
Empty, mixed, cyclic, overly deep or unknown aggregates retain fault handling;
authentication, permission, schema errors and sync-cycle deadlines must not be
hidden by indefinite retries. Doctor uses the same transport recognition and
retains its repeated-outage warnings/failures while automatic recovery continues.
Pool idle-error logs contain only bounded error identifiers, never attached
database client objects, connection parameters or cancellation keys.

This addresses the 11 November incident: intermittent connectivity left both
workers reporting only `AggregateError`; the supervisor treated that as an
unknown fault and exhausted recovery despite connectivity returning. Operator
retry restored both profiles and fresh Doctors passed before this fix was built.

The tested build was activated on both existing local profiles at approximately
17:05 Europe/Berlin on 11 November. Multiple successful cycles and fresh Doctors
passed for both, with zero conflicts and the 10-second cadence retained. The full
Node 22 regression suite passed (679 tests, 15 optional skips); isolated fault
injection proved nested network outages outlast the fault budget and then converge,
while mixed authentication failures still require attention. No live network outage
was induced. Hosted Fly services, database schema and credentials were unchanged.

## Inventory transfer and polling — activated 10 November 2026

Postgres file inventories now return metadata and server-computed line/byte
counts; complete content is fetched only when sync needs a revision. This does
not change conflict handling, deletion guards, source custody or owner binding.
The CLI, developer Monitor installer and legacy helper/LaunchAgent generators
default to a 10,000 ms pause between completed cycles. Explicit overrides still
win. Heartbeat and Doctor timing are unchanged.

**Local pilot activation, 10 November:** both existing developer Monitor profiles
were updated to explicit `10000` ms settings and restarted on the tested build.
Their separate owner bindings, paths and bundled Node runtime were verified
unchanged. Both profiles passed hosted-to-local and local-to-hosted acceptance,
fixture deletion propagation and automatic health checks, with zero conflicts.
The worker inventory transfer reduction was observed directly on the network.
Hosted server deployment and billing-rollup acceptance are separate observations;
no database migration was needed.

Existing installations with explicit intervals require a Monitor configuration
refresh; changing the CLI default alone does not override them. Both developer
workers may share one checkout while retaining isolated owner credentials.

Ten seconds is a polling pause, not a strict propagation deadline. Add cycle
execution and any OneDrive delay; inferred local deletions retain the existing
two-scan debounce and therefore normally take roughly 10–20 seconds plus work.

## Local runtime isolation — 6 November 2026

The developer Monitor now owns a self-contained Node 22 binary inside its app
bundle. Sync, supervisor, Cockpit, Doctor and mechanical lint actions all use
that copy. Homebrew updates, changed `opt` symlinks, download-cache cleanup and
removal of the original distribution no longer affect its runtime dependencies.
The installer rejects external dylib links, the wrong Node major/architecture,
or a missing Node licence before replacing the installed runtime. It stages and
executes the copy before atomic promotion; no runtime download or Homebrew repair
runs in the background. Node security updates require an explicit reinstall with
a reviewed current Node 22 distribution; reusing the existing runtime does not
update its patch version. Fleet packages retain their existing release process.

**Incident cause:** `simdjson` 5.1.1 was installed on 5 November at 14:02 UTC.
Homebrew's active `opt/simdjson` link pointed to its library ABI 36 while the old
Node 22 build still requested ABI 34. The old ABI 34 file remained under
`Cellar/simdjson/5.0.5/lib`; it had not been deleted. The storage-cleanup receipt
records removal of the Homebrew download cache, not that installed library.
The initiating Homebrew upgrade command was not established. Reinstalling
Node 22 repaired the immediate mismatch; runtime isolation prevents recurrence
of that dependency failure in Monitor.

**Verification, 6 November at 23:58 UTC:** the laptop's existing two-profile
Monitor was reinstalled with checksum-verified official Node v22.23.4 for arm64.
The installed runtime has only system-library dependencies, its recorded digest
matches the installed bytes, and deep/strict app signature verification passes.
Both live supervisors, sync workers and Cockpits execute the private binary.
Fresh automatic Doctors pass for JEM and ERS; both watchers report healthy sync,
zero conflicts and no recovery retries. Existing profile bindings and the login
item were preserved. The full Node 22 suite passes (673 passed, 14 skipped).
Native fixtures also verify source removal/reinstall, rejection of external
dylibs and the wrong major, and preservation of the installed runtime after a
refused replacement. No hosted deployment or Brain-content change was needed.

## Monitor runtime and ERS recovery savepoint — 14 November 2026

ERS sync resumed after OneDrive reopened and made its recovery files readable.
The startup failure was reproduced reading an online-only OneDrive recovery
file. Independent read-only checks against the ERS database passed. Finder
confirmed the ERS Brain folder was **Always Available on This Device**, and
all 789 non-empty recovery files had local storage allocated at verification.

The Mac is running the simplified profile menu with coloured status dots
([menu fix](https://github.com/JEM-Fizbit/brain-mcp-server/commit/307bd3e)),
OneDrive-specific timeout reporting
([warning fix](https://github.com/JEM-Fizbit/brain-mcp-server/commit/a7737c0)),
and one background OneDrive launch per incident when the app is absent
([recovery fix](https://github.com/JEM-Fizbit/brain-mcp-server/commit/caaa6f3)).
The Node.js 22.23.5 Apple Silicon runtime was installed on 12 November using
the official archive and signed checksums. The installed app passed signature
verification. At 21:34 UK time on 14 November, both profiles reported zero
conflicts, passing Doctor results and current hosted heartbeats. The supervisor
tests reproduced the timeout, the single launch request, and automatic sync
recovery. A real outage after installation has yet to exercise automatic
relaunch. The implementation changes are on personal `main` and active on
the Mac. Hosted deployments were outside this rollout.

For the next scheduled read-only runtime review, verify the bundled version
against official Node.js release notes for the bundled major and check each profile's Doctor,
sync and heartbeat independently. If a OneDrive timeout has recurred, inspect
the ERS supervisor history for the launch request and a later successful
cycle. Local health reports and the Finder pin are machine state. The move
to Node 26 is recorded in [DECISIONS](DECISIONS.md#2026-12-06--move-the-supported-runtime-to-node-26-lts).

## Installation inventory and native updates — v1.14.2

ERS's existing Identity & Access page now includes **Installed Monitors**; JEM's
hosted status links to its Owner inventory. These show authenticated build/source
reports, last contact, current update policy, missing receipts and stale/offline
observations. Both owner feeds serve signed/notarised portable build 9. Developer
supervision and its private profiles remain separate and excluded from fleet
replacement. Older colleague apps still require bootstrap; no installation is
inferred from their access role. [Downloads, release process and proof](monitor-distribution.md).

## Browse changes — v1.13.1

The toolbar's **Change log** link opens the selected Brain's authenticated
hosted history. It defaults to automatic source-backed updates and offers search,
All entries and pagination. Open a revision for a Git-style line diff, original
snapshots and source/verification evidence. Existing Brain sign-in is sufficient;
there is no approval queue or local editing API. The local cockpit stays
loopback-only. [History behavior and limits](hosted-monitoring.md#change-log-and-git-style-diffs).

The v1.13.3 navigation follow-through carries the originating cockpit URL and
provides **Back to cockpit** buttons on hosted status, history and diff pages.
Search, pagination and revision navigation retain the local return route. A
direct hosted link uses that Brain's configured local default. No iframe, public
cockpit binding, credential sharing or local API proxy is added.

## Write-admission holds — v1.13.0

Policy-enrolled sync preserves local bytes when evidence or routing is missing.
Doctor reports an actionable admission hold separately from a transport failure
or content conflict. A hold is not a request for John to approve each correction:
attach observed source context through the documented sidecar, or route temporary
material to Capture or its project home. Unread change logs never create a hold.
Retries with unchanged content, base and context do not generate duplicate work.

Automatic corrections add a bounded human-readable LOG receipt. Its authenticated
change link opens exact before/after text, actor, reason, bounded source passages
and verification state; read permission is checked on every request. Manual review
is optional. The existing cockpit remains loopback-only and no schedule or new
notifier is added. [Write contract and local sync](backend-capabilities.md#spec-023-write-admission).

**Live verification, 22 October 2026:** both owner profiles are explicitly enrolled
in their separate policy files. A finite ERS local sourced edit synced while an
unrelated synthetic transient edit remained held locally without a conflict or
hosted overwrite. After recoverable fixture restoration and cleanup, both
Doctors passed with zero conflicts and no holds. Sync remains every 5 seconds,
heartbeat/Doctor every 60 seconds, under the existing bounded supervisor.
[Per-owner release evidence](specs/023-brain-write-admission-and-routing.md#verified-release-receipt--22-october-2026).

## Reason-aware authentication readiness — v1.12.5

Reason-aware auth reporting (v1.12.5): only `missing_bearer` events are classified as anonymous rejections. They remain in the original telemetry and Auth panel; below the existing fail-count threshold they are informational, and at that threshold (default 10/60m) they produce an anonymous-activity warning/channel review, never a credential-failure DM. Caller origin remains unknown. Other/unknown/incomplete reason evidence counts conservatively toward credential/authentication rejection thresholds (default warn 3, fail 10), independently of anonymous counts. Both Slack and Doctor use the same pure classifier. Slack includes the exact runtime Brain id. Successful dispatch metadata v2 adds category and last observed category-event timestamp, with owner-scoped durable dedup; legacy dispatches are interpreted without rewriting them. After the existing 30m cooldown, continued incidents notify only for a newly observed reason or at least doubled count with a new event; a cleared-window new incident may notify again. Credential warn-to-fail escalation remains immediate. Failed sends do not consume the dedup state. No auth enforcement, secrets, network-identifier collection, watcher or access change is included.

The Auth panel separates anonymous and credential/other rejection counts. Its rejection share describes recorded auth events, not the success rate of authenticated tool calls. Low anonymous counts do not create an operator action or an unusable verdict. Elevated anonymous traffic remains a security-review warning; authentic credential failures retain actionability. A 100% auth-event rejection share is not evidence that successful MCP tools stopped working.

Hosted authentication alerts use a short phone preview and a Slack card with a
status, rejection count, recorded reasons, and one next step. Both owner
deployments use the same format and their separately configured alert destinations.
Alerts about requests without access tokens explain that Brain blocked the
requests and that a single burst needs no immediate action. If notices recur,
check known monitors or connectors. Alerts about sign-in errors ask the operator
to try a normal Brain action and reconnect the connector only if sign-in fails.
The card opens the recorded alert on the sending Brain's HTTPS Monitor. It
returns to the same alert after sign-in and checks the current Owner role
before reading the receipt. The page shows the alert's count, window, reason
codes and next step. Local Cockpit still exposes the current **Activity → Auth**
view for live diagnostics.

Tests use isolated anonymous/expired-token/mixed/unknown-reason, escalation, cooldown, clearing, retry, concurrency and owner-isolation fixtures, plus desktop/mobile UI. Never generate anonymous production probes just to test alerts. Deployment and live observation receipts are separate from fixture evidence.

### Codex Desktop authentication closeout — 17 December 2026

Codex Desktop catalog refreshes across open sessions generated tokenless MCP
requests while its configured OAuth credential store lacked the entries. The
same bundled client authenticated when tested with the existing direct Keychain
grants in a separate process. Reauthenticating JEM in Desktop restored a fresh
native `brain_sync_status` call, independently confirmed by the hosted tool
receipt. Both deployments passed authenticated reads and their Doctor checks at
closeout, with zero open sync conflicts. The remaining tokenless requests were
below the warning threshold. [Codex connector recovery](protocols/OPENAI_MCP_CONNECTOR_RECOVERY.md) · [Related upstream report](https://github.com/openai/codex/issues/63552)

Codex MCP configuration on the Mac applies across accounts using that host. If
personal and work startup need separate MCP lists, verify a work-scoped route
before disabling a shared registration. The fix required no Brain server release
or adjustment to Monitor alert thresholds.

**Status:** active operator guide
**Last updated:** 2026-09-13

Brain Cockpit is the local, read-mostly operator surface for the
hosted JEM and ERS Brain pilot. It is meant to answer one question quickly: can
hosted Brain be trusted right now, or does John need to intervene before using
it? Its narrow shipped Maintenance actions are documented below; it is not a
general Brain editor. The tenant-neutral Spec 018 build adds one ERS-only
hosted permissions surface. The ERS migration, one-time Entra setup, Fly secret
loading, three-Owner bootstrap and first Reader grant are complete. The
ERS service is now Entra-only. Company-wide expansion remains held pending stabilization acceptance.

Spec 018 promotes Cockpit as the normal shared control-plane entry for the ERS
production rollout. The implemented navigation is profile-scoped: JEM keeps GitHub
authentication and its single-owner posture, while only the ERS Overview gains a
prominent **Identity & Access** module and matching navigation link. Both open the
hosted, Entra-authenticated **Access & Roles** surface. This is a unified user
journey, not a shared trust boundary or a plan to publish the current loopback
server.

## v1.9.0 operator verification — 10 September 2026

The existing Monitor was restarted after building the matching local runtime. Both installed owner-bound doctor profiles pass and both sync profiles report healthy operation with zero conflicts. Continue using explicit installed profiles and disabled ambient repo environment loading; a stale bare environment was correctly refused by the deployment binding guard. Local recovery retains displaced files under `.brain-sync-recovery/`; do not prune these bytes as routine cleanup. Inbox custody remains manual and Monitor continues its existing local scans. This release adds no permissions or distributed operator credentials.

## Deployed version visibility

On 13 September, both existing local cockpit `/api/doctor?fresh=1` routes passed and observed hosted v1.11.1 with a fresh observation timestamp after the guarded releases. The installed version-display code consumes this hosted observation; no app reinstall, credential change or operator restart was required. This check verifies the live data path, not a new visual-layout test.

Cockpit's active-Brain header and each Brain Monitor profile menu show the version reported by that profile's hosted `/health` response (`mcp.server.version`). The doctor carries it as `hosted_health.details.serverVersion`, with `versionObservedAt`; the displayed observation time makes a cached report distinguishable from a new deployment check. This is the hosted server version, not the local app/package version or an inferred Git tag.

Missing, malformed or unreachable version observations display **unknown**; a prior successful value is not carried into a failed health result. Reload/Refresh Doctor obtains another observation through the existing profile-scoped health check. No extra polling service or permissions are needed. Regenerate the installed native Monitor app after changing its menu code; restarting an old binary alone cannot expose the new menu rows.

Verification on 11 September 2026: the full Node22 suite passed (531 passes, eight fixture-dependent skips); three Cockpit browser tests passed, including distinct endpoint versions and missing/failed observations. Live JEM and ERS each show v1.9.0 with observation times on desktop and 390px layouts, without horizontal overflow. Both light/dark browser preferences were checked; Cockpit currently retains its existing single visual theme. Native AppKit menu construction verified both profile labels, timestamps, unknown state and a distinct-version fixture. The updated native executable was installed and restarted with an unchanged configuration; both doctor/sync profiles remain healthy. This is a local operator UI update and requires no hosted redeployment.

## Current Recommendation

Use the consolidated local menu-bar operator app as the normal John/operator
surface. It supervises the JEM and ERS local sync watchers plus their cockpit
servers, and it exposes each local cockpit as a loopback browser surface:

- cockpit stays bound to `127.0.0.1`;
- the stable JEM local URL is `http://127.0.0.1:8787/`;
- the stable ERS local URL is `http://127.0.0.1:8788/`;
- checks continue to come from `npm run hosted:doctor`;
- checks use `pass`/`info`/`warn`/`fail`: informational diagnostic limitations stay visible in Checks but do not enter Operator Queue or change readiness, while every warning or failure carries a concrete next action;
- local sync health, launchd state, local mirror state, lint freshness, inbox state, and local latency snapshots remain visible;
- local recovery retention (`.brain-sync-recovery/` entries and bytes as a percent of the tighter budget) is carried in the watcher health file and `sync_health.details.recovery`; at 70% the doctor warns and the cockpit adds a `recovery_budget` action pointing at the reviewed `sync:recovery:prune` workflow;
- the `pooler_config` check classifies `BRAIN_REVISION_DATABASE_URL` (transaction `:6543` vs session `:5432` vs direct) and warns on session mode — whose hard ~15-client cap, shared across the hosted runtime pool + telemetry + local sync daemon + operator scripts, exhausts under load (`EMAXCONNSESSION`); it also reports the active backend connection count and the per-pool `max` (`BRAIN_PG_POOL_MAX`) for visibility;
- the report-only `semantic_index` check (spec 027) shows whether `brain.semantic_chunks` is installed and, when it is, documents, indexed, stale and chunk counts plus the last index time; it is `info` unless the index is built and current (`pass`) and never enters the Operator Queue, because the hosted process reconciles on its own — a stale count that does not shrink points to `semantic_reconcile_failed` in the Fly logs;
- user-facing hosted MCP latency shows SLO status, performance findings, DB hotspots, latest, average, p50, p95, failures, and short trendlines for read, write, and sync-wait operations;
- hosted MCP auth failures show current-window counts, prior-window trend, safe reason/target metadata, and recent metadata-only events in a dedicated Activity > Auth subpanel;
- the cockpit header shows the active profile label as `<display name> (<brain_id>)` in the first-screen identity block, plus the local profile name, sync state path, cockpit URL, and metric scope; when the consolidated Brain Monitor app is installed with multiple profiles, the cockpit also exposes a profile selector using the same unambiguous labels and links to each configured local cockpit URL;
- the cockpit first screen includes a dedicated `Needs Action` panel above the tabbed sections; the Overview tab keeps the fuller `Next Actions` list for the same doctor actions;
- the cockpit first screen gives the primary health summary and `Needs Action` panel the top priority row, collapses long local path diagnostics under `Local Diagnostics`, then groups secondary cards such as hosted/local file counts, operation volume, and latency into a separate `Operational Signals` section below that row;
- the Overview tab is organized as an operator work queue first, with usage as a secondary snapshot rather than an equal-weight panel;
- the full dashboard context lives inside the Overview tab; Activity, Latency, Checks, and Maintenance start directly with their focused content and only show a compact context strip for Brain, status, action queue, sync, and doctor recency;
- raw doctor JSON is deliberately not a cockpit tab: the operator views are the supported interface, while developers can still inspect `/api/doctor` or the per-profile `hosted-doctor.out.json` file when exact payload debugging is required;
- primary cockpit tabs use a contained navigation strip, while nested Activity and Latency panel choices use compact secondary controls inside the selected tab panel;
- Activity > Operation Log uses deliberate column classes and renders global timestamps as two-line cells, with date above time plus timezone, so the `When` column remains readable without making the whole table sparse;
- the doctor treats `BRAIN_SYNC_SUPERVISOR=menubar` as the normal consolidated path and checks the per-profile Brain Monitor stack file for the expected Brain id plus live sync watcher and cockpit child processes, rather than warning only on the retired raw `com.jem.brain-sync` LaunchAgent;
- the menu-bar app is the sole automatic doctor owner in the consolidated stack: it refreshes each profile every 60 seconds, while Cockpit reloads that last-good report rather than launching a duplicate doctor; historical operation telemetry is cached for 15 minutes, but health, sync, auth, and other lightweight checks remain on the one-minute cadence;
- the top-level menu includes `Open Cockpit` for the default/first configured Brain so the operator can reach the browser cockpit immediately, then switch profiles from the cockpit selector if needed;
- `Open Cockpit` is the supported entrypoint: Brain Monitor starts and supervises the local cockpit server itself, checks whether the cockpit script changed before opening the page, and restarts stale cockpit child processes automatically during the normal stack heartbeat;
- the top-level profile list shows a coloured dot and short status label for each Brain. Green means OK, amber covers warnings, offline and action needed, and red means failed. Checking and unknown are neutral;
- `Monitor Details` shows the Doctor refresh interval and latest app-wide monitor action, and holds the all-profile restart control;
- operator-facing timestamps use `YYYY-MMM-DD; HH:MM:SS UTC+/-HH:MM`, rendered in the local machine timezone with an explicit UTC offset for global readability;
- the menu-bar status uses color plus text: green for `Brain OK`, orange/yellow for action, warning, offline, or initial checking states, and red for `Brain Fail`; routine automatic doctor polling does not switch a known-good status to yellow just because a poll is in flight;
- the menu-bar status distinguishes local connectivity loss (`Brain Offline`, local device cannot reach hosted Brain) from a hosted Brain stack fault (`Brain Fail`, hosted health responded unhealthy or another real check failed);
- each Brain's parent menu row uses that profile's **overall** state under the same precedence as the aggregate header (`fail` → `offline` → `action` → `warn` → `checking` → `ok`); its Overview submenu labels **Overall status**, **Sync status**, and **Doctor** separately so a healthy local sync watcher cannot be mistaken for an all-clear doctor verdict;
- the cockpit browser surface exposes no general Brain editing, conflict resolution, source ingestion, or admin mutations; its narrow Maintenance exceptions are an explicit lint run that records one `LINT` receipt and the confirm-gated application of selected mechanical task fixes. The menu-bar app retains **Controls → "Apply Lint Fixes..."** as the secondary all-or-nothing path;
- the local ERS Overview includes a dedicated **Identity & Access** card, with a
  matching top-level navigation link; both open the hosted, same-origin Entra
  Owner surface configured by
  `BRAIN_COCKPIT_ACCESS_ADMIN_URL` (or the active ERS hosted base); the JEM
  profile renders neither the card nor the access-administration link, and the
  local process never receives a Graph token or permission mutation;
- the hosted Access & Roles surface provides an always-visible role guide,
  contextual role help inside the confirmation modal, plain-language Entra
  drift labels, an expandable explanation of **Review & reconcile**, and
  sortable managed-grant columns; legacy GitHub fallback rows appear in a
  separate sortable, read-only table and cannot offer a non-functional Entra
  reconciliation action.

Do not expose the current local Cockpit process as a hosted website. Its local
signals and narrow maintenance endpoints remain loopback-only. Spec 018 adds a
bounded hosted ERS Access & Roles backend and reuses the Cockpit entry and
navigation for it: the local ERS profile transitions to that Entra-authenticated
route, while Cillian and IT/TDM can open the hosted ERS surface directly. The
JEM profile does not register or display ERS role-administration capability.
This supersedes the earlier blanket deferral of any hosted admin surface only
for the narrow Spec 018 permissions scope; it does not authorize a general
hosted maintenance, content-editing or Brain administration site.

Hosted operation, failure handling and onboarding/offboarding are documented in
[`ers-entra-access-runbook.md`](ers-entra-access-runbook.md).

## Separate content-reading surface

Brain Cockpit remains an operator surface. Rendered Brain content, source
companions, provenance, and local artifact inspection belong in the separate
local-only **Brain Library** pilot documented in
[`brain-library.md`](brain-library.md). The Library consumes the same Markdown
and source-reference contract but does not share Cockpit navigation or expand
Cockpit's mutation boundary. This separation is deliberate and is the first
JEM-only slice of the broader human Brain viewer direction; ERS and hosted
multi-user use remain separately gated.

## Optional Cockpit E2E Check

Run the Playwright cockpit check after cockpit layout or hydration changes:

```bash
npx playwright install chromium
npm run test:cockpit:e2e
```

This is intentionally separate from `npm test`. It launches the real local
cockpit server on an ephemeral loopback port, uses a deterministic stub doctor
payload through `BRAIN_COCKPIT_DOCTOR_SCRIPT`, and verifies the first screen on
desktop and narrow viewports. Keep it optional until the browser dependency and
timing are proven stable enough for the default test path.

## Legacy Standalone Cockpit LaunchAgent

The standalone cockpit LaunchAgent remains available as a rollback/debugging
path, but it should not run beside the consolidated menu-bar app for the same
Brain.

From the repo:

```bash
npm run hosted:cockpit:launchd:plist
```

Default assumptions:

- Brain checkout: `~/Projects/ai-brain-jem`;
- Brain id: `ai-brain-jem`;
- cockpit launchd label: `com.jem.brain-cockpit`;
- cockpit URL: `http://127.0.0.1:8787/`;
- Node runtime: the `node` executable running the generator.

For another local Brain checkout or label, set environment variables before generating:

```bash
BRAIN_REPO_ROOT="$HOME/Projects/<brain-repo>" \
BRAIN_ID="<brain-id>" \
BRAIN_COCKPIT_LAUNCHD_LABEL="com.example.brain-cockpit" \
BRAIN_COCKPIT_PORT=8787 \
npm run hosted:cockpit:launchd:plist
```

The generated plist pins both `BRAIN_ID` and `BRAIN_DIR`, so the doctor checks, local sync health, and logs align with the selected Brain. For the ERS Brain pilot, use a distinct label and port, for example `BRAIN_ID=ers-brain`, `BRAIN_COCKPIT_LAUNCHD_LABEL=com.jem.ers-brain-cockpit`, and `BRAIN_COCKPIT_PORT=8788`.

If the Brain checkout lives under SharePoint/OneDrive CloudStorage, do not make
a daemon-local checkout the normal authority. Keep the cloud-backed checkout as
the human-facing local-first source, move sync state/logs outside the checkout,
and run the sync loop through the helper app described below. A raw launchd Node
process can be denied CloudStorage access by macOS privacy controls even when
Terminal can read the same files.

This writes a reviewable plist to:

```text
tmp/com.jem.brain-cockpit.plist
```

The generated plist runs `scripts/hosted-cockpit.mjs` directly through an absolute Node path. It does not run through `npm`, shell aliases, or PATH-dependent wrappers. It sets `BRAIN_COCKPIT_PORT_FALLBACK=0` so the browser URL stays stable; if port `8787` is occupied, the service should fail visibly rather than silently move to a new URL.

The plist also sets a conservative runtime `PATH` including Homebrew locations so `hosted:doctor` can find operator tools such as `flyctl` when running under launchd's sparse default environment. Override with `BRAIN_COCKPIT_LAUNCHD_PATH` if the tool layout changes.

## Legacy Standalone Install On macOS

Review the generated plist first, then install it as a user LaunchAgent:

```bash
cp tmp/com.jem.brain-cockpit.plist ~/Library/LaunchAgents/com.jem.brain-cockpit.plist
launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/com.jem.brain-cockpit.plist
launchctl kickstart -k "gui/$(id -u)/com.jem.brain-cockpit"
```

Then open:

```text
http://127.0.0.1:8787/
```

## Legacy Desktop Launcher

To create a double-clickable launcher app:

```bash
npm run hosted:cockpit:launcher:install
```

This writes:

```text
~/Desktop/Brain Cockpit.app
```

The app is a small local wrapper. It does not host anything itself and does not expose any write/admin surface. On launch, it asks launchd to start or kick `com.jem.brain-cockpit` if needed, then opens `http://127.0.0.1:8787/` in the default browser.

For a different user, app name, label, or local URL, use the same launcher script with overrides:

```bash
BRAIN_COCKPIT_LAUNCHER_APP="$HOME/Desktop/Brain Cockpit.app" \
BRAIN_COCKPIT_LAUNCHD_LABEL="com.example.brain-cockpit" \
BRAIN_COCKPIT_URL="http://127.0.0.1:8787/" \
BRAIN_COCKPIT_LAUNCHER_BUNDLE_ID="com.example.brain-cockpit.launcher" \
npm run hosted:cockpit:launcher:install
```

The launcher and LaunchAgent labels must match. If the LaunchAgent was generated with `BRAIN_COCKPIT_LAUNCHD_LABEL="com.example.brain-cockpit"`, use the same value when installing the Desktop launcher.

To stop the cockpit LaunchAgent:

```bash
launchctl bootout "gui/$(id -u)/com.jem.brain-cockpit"
```

## Legacy Sync Helper App

For SharePoint/OneDrive CloudStorage Brains, prefer the menu-bar operator app
below. It owns the sync watcher and cockpit server as child processes and is the
only local login item needed for the consolidated John/operator stack.

The older sync helper app remains documented as a rollback path. It gives the
sync loop a stable app identity for CloudStorage reads while keeping the
OneDrive checkout as the primary human-facing Brain checkout, but it should not
be installed beside the consolidated menu-bar stack unless deliberately
debugging or rolling back.

```bash
BRAIN_ID="<brain-id>" \
BRAIN_REPO_ROOT="$HOME/Library/CloudStorage/<brain-checkout>" \
BRAIN_SYNC_STATE_FILE="$HOME/Library/Application Support/Brain MCP/<brain>-sync/state.json" \
BRAIN_SYNC_LAUNCHD_LOG_DIR="$HOME/Library/Application Support/Brain MCP/<brain>-sync" \
BRAIN_SYNC_HELPER_APP="$HOME/Applications/<Brain> Sync.app" \
BRAIN_SYNC_HELPER_BUNDLE_ID="com.example.<brain>-sync.helper" \
npm run sync:helper:install
```

After generation, add the app to Full Disk Access, then launch it. The helper
execs the compiled sync CLI directly with pinned `BRAIN_ID`, `BRAIN_DIR`, sync
state, and log paths. It writes `sync-helper.out.log` and `sync-helper.err.log`
under the configured log directory.

To start the helper automatically at login after Full Disk Access has been
granted, generate and install the companion LaunchAgent:

```bash
BRAIN_SYNC_HELPER_APP="$HOME/Applications/<Brain> Sync.app" \
BRAIN_SYNC_HELPER_LAUNCHD_LABEL="com.example.<brain>-sync.helper" \
BRAIN_SYNC_HELPER_LAUNCHD_PLIST="$HOME/Library/LaunchAgents/com.example.<brain>-sync.helper.plist" \
BRAIN_SYNC_LAUNCHD_LOG_DIR="$HOME/Library/Application Support/Brain MCP/<brain>-sync" \
npm run sync:helper:launchd:plist

launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.example.<brain>-sync.helper.plist"
launchctl kickstart -k "gui/$(id -u)/com.example.<brain>-sync.helper"
```

The LaunchAgent opens the helper app with LaunchServices and waits for it,
rather than running Node directly. To stop the helper app, terminate the
`<Brain> Sync` process from Activity Monitor or unload the helper LaunchAgent.

## Install The Menu-Bar Operator App

For John/operator use, generate a native macOS status-bar app that owns the
local JEM/ERS stack:

- shows the selected Brain id, sync health status, last check/sync, and open
  conflict count from the configured sync health JSON;
- starts and supervises each configured Brain's local sync watcher;
- starts and supervises each configured Brain's local cockpit server;
- opens each local cockpit;
- opens each sync log directory;
- restarts one Brain's local stack or all local stacks;
- runs `scripts/hosted-doctor.mjs` and writes bounded stdout/stderr under the
  configured log directory.

It is a local, read-mostly operator wrapper. It does not expose general Brain
editing, conflict resolution, source ingestion, hosted admin mutations, or
public network binding. Its only Brain-content mutations are the governed lint
receipt and mechanical-fix actions described below.

```bash
BRAIN_ID="<brain-id>" \
BRAIN_REPO_ROOT="$HOME/Library/CloudStorage/<brain-checkout>" \
BRAIN_SYNC_STATE_FILE="$HOME/Library/Application Support/Brain MCP/<brain>-sync/state.json" \
BRAIN_SYNC_HEALTH_FILE="$HOME/Library/Application Support/Brain MCP/<brain>-sync/state.json.health.json" \
BRAIN_COCKPIT_URL="http://127.0.0.1:8788/" \
BRAIN_SYNC_LAUNCHD_LOG_DIR="$HOME/Library/Application Support/Brain MCP/<brain>-sync" \
BRAIN_MENUBAR_APP="$HOME/Applications/<Brain> Monitor.app" \
BRAIN_MENUBAR_BUNDLE_ID="com.example.<brain>-monitor" \
npm run sync:menubar:install
```

The installer bundles a self-contained Node 26 runtime at
`Contents/Resources/runtime/node`; it never launches a Homebrew executable.

The minimum is 26.15.1 following the [Node security advisory](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability).
Both Monitor builders check the copied executable against the same `package.json`
range as the local release gate and Docker base. When a security fix raises
that minimum, update the range, lockfile and boundary tests together.
A running Monitor needs an explicit update and restart. Back up the app securely,
preserve the original owner profiles and verify the signed checksums before
local signing. After restart verify the installed hash, signature, new process
paths and fresh sync, Doctor, heartbeat and Cockpit results for each profile.
A retained report from before the restart cannot establish recovery.

For the first install or a runtime update, set `BRAIN_MENUBAR_NODE` to the
`bin/node` of an official Node 26 macOS distribution for the current architecture.
Its `LICENSE` is copied to `Contents/Resources/ThirdPartyNotices/Node.txt`;
use `BRAIN_MENUBAR_NODE_LICENSE` if the licence is stored separately. A binary
already inside a portable Monitor package can also supply its adjacent notice.
Obtain the source from Node's official distribution and verify its archive against
the release's `SHASUMS256.txt` before installation. The installer validates library
dependencies, signs the private copy ad hoc like the developer app, verifies that
signature and runs it using a minimal environment before promotion. This local
signature is an integrity check, not upstream publisher authentication.
Explicit Homebrew inputs are refused.
Without an explicit input, reinstalls reuse the app's existing isolated runtime;
a first install may use the installer process's Node only if it passes the same
checks. No fallback to Homebrew or another Node major is allowed.
Managed child launch failures retry automatically, and doctor refreshes
write to temporary files before atomically promoting valid JSON, preserving the
last usable report when a launch fails.

For one operator app that supervises both JEM and ERS, pass
`BRAIN_MENUBAR_PROFILES_JSON` as a JSON array, or point
`BRAIN_MENUBAR_PROFILES_FILE` at an owner-readable JSON file so credentials do
not appear in a shell command.

**Prefer the file, and keep it as the source of truth.** The installer writes
its generated config inside the app bundle; that copy is derived output, not a
record. If profiles were supplied inline and never persisted, a later reinstall
has nothing to read and silently falls back to a single default profile, taking
a two-Brain setup down to one — and any hand-edit of the bundle copy is lost at
the same moment. The convention on the current operator machine is
`~/.config/brain-monitor/profiles.json`, mode 0600, alongside the per-profile
Fly credential directories it names in `FLY_CONFIG_DIR`. Edit that file and
reinstall; do not edit the bundle. Each profile supports `id` or
`brainId`, `name` or `displayName`, `brainRoot` or `brainDir`, `stateFile`,
`healthFile`, `logDir`, `cockpitUrl`, and an optional `env` object. The profile
environment allow-list is `BRAIN_REVISION_STORE`,
`BRAIN_REVISION_DATABASE_URL`, `BRAIN_HOSTED_BASE_URL`, `BRAIN_FLY_APP`,
`BRAIN_EXPECTED_SUPABASE_PROJECT_REF`,
`BRAIN_SYNC_HEARTBEAT_INTERVAL_MS`, `BRAIN_SYNC_CYCLE_TIMEOUT_MS`, `BRAIN_SYNC_LOCAL_EDIT_SURFACE`,
`BRAIN_DOCTOR_OPERATION_REFRESH_MS`, `BRAIN_DOCTOR_DB_TIMEOUT_MS`, and
`BRAIN_LINT_MODE_OVERRIDES`; `FLY_CONFIG_DIR`
may also be supplied when different profiles use isolated Fly CLI identities.
These values are passed only to that profile's sync, cockpit, and doctor
processes. This lets two profiles target different hosted stacks, lint
promotion modes, and Fly organizations from one app without switching the
global Fly login.
Every sync-enabled profile in a multi-profile Monitor must declare its revision
store explicitly. A Postgres profile must also declare its database URL and
expected Supabase project ref. Installation fails if the URL does not match the
declared ref, and managed sync children ignore ambient repo `.env.local` files.
The sync CLI repeats the project-ref check before opening a connection. This is
a fail-closed cross-deployment guard, not a naming convention.

Set `BRAIN_SYNC_LOCAL_EDIT_SURFACE=sharepoint` for a profile whose Markdown tree
is a SharePoint/OneDrive mirror. The sync agent then records the file-plane
revision as an unresolved SharePoint manual edit instead of falsely naming the
Mac sync operator. SharePoint version history remains the exact human-editor
record until Graph editor passthrough is implemented. Omit the setting for an
ordinary local filesystem profile; it defaults to `local_filesystem`.

On macOS a `sharepoint` profile under `~/Library/CloudStorage` must sit inside a live OneDrive
sync folder, one whose root carries the `com.apple.file-provider-domain-id` attribute. `push`, `pull`, `once` and every `watch` cycle check this first and refuse to sync
otherwise, so the Monitor shows an error instead of a quiet "OK" while changes go nowhere.
OneDrive can disconnect a root without deleting it (it did on 5 December 2026); when that
happens, point the profile's `brainDir` at the live library folder. If the attribute cannot be
read, the check is skipped rather than blocking sync.

Manual `hosted:doctor` and `smoke:hosted:oauth` commands use the same boundary.
Select a profile from this owner-only generated config rather than relying on
the repo's ambient `.env.local`:

```bash
BRAIN_ID=ai-brain-jem \
BRAIN_MONITOR_CONFIG_FILE="$HOME/Applications/Brain Monitor.app/Contents/Resources/brain-menubar-config.json" \
npm run hosted:doctor
```

The command loads only the selected profile's allowlisted runtime values and
then verifies its database URL against `BRAIN_EXPECTED_SUPABASE_PROJECT_REF`
before any network access. With more than one profile the Brain id must be
explicit; a profile value replaces an ambient `.env.local` value but never an
explicit shell value that disagrees with it (that is a refusal). The sync CLI
and every operator script that loads ambient env apply the same rule from
`src/sync/runtime-binding.ts`. A missing profile, inconsistent Brain id, non-HTTPS
hosted endpoint, absent expected ref, or cross-project URL is a hard refusal.
The generated config is owner-readable only (`0600`) because a database URL is
a credential; never commit or print the profiles JSON:

```bash
BRAIN_MENUBAR_APP="$HOME/Applications/Brain Monitor.app" \
BRAIN_MENUBAR_BUNDLE_ID="com.jem.brain-monitor" \
BRAIN_MENUBAR_PROFILES_JSON='[
  {
    "id": "ai-brain-jem",
    "name": "JEM",
    "brainRoot": "/Users/johnemilad/Projects/ai-brain-jem",
    "stateFile": "/Users/johnemilad/Projects/ai-brain-jem/.brain-sync/state.json",
    "healthFile": "/Users/johnemilad/Projects/ai-brain-jem/.brain-sync/state.json.health.json",
    "logDir": "/Users/johnemilad/Projects/ai-brain-jem/.brain-sync",
    "cockpitUrl": "http://127.0.0.1:8787/",
    "env": {
      "BRAIN_REVISION_STORE": "postgres",
      "BRAIN_REVISION_DATABASE_URL": "<JEM_RUNTIME_DATABASE_URL>",
      "BRAIN_EXPECTED_SUPABASE_PROJECT_REF": "gfipcidoyrtgngauzijy",
      "BRAIN_LINT_MODE_OVERRIDES": "{\"ai-brain-jem\":\"graph\"}"
    }
  },
  {
    "id": "ers-brain",
    "name": "ERS",
    "brainRoot": "/Users/johnemilad/Library/CloudStorage/OneDrive-SharedLibraries-ERSGenomics/Systems & IT - Documents/01_ers-brain",
    "stateFile": "/Users/johnemilad/Library/Application Support/Brain MCP/ers-brain-onedrive-sync/state.json",
    "healthFile": "/Users/johnemilad/Library/Application Support/Brain MCP/ers-brain-onedrive-sync/state.json.health.json",
    "logDir": "/Users/johnemilad/Library/Application Support/Brain MCP/ers-brain-onedrive-sync",
    "cockpitUrl": "http://127.0.0.1:8788/",
    "env": {
      "BRAIN_REVISION_STORE": "postgres",
      "BRAIN_REVISION_DATABASE_URL": "<ERS_RUNTIME_DATABASE_URL>",
      "BRAIN_EXPECTED_SUPABASE_PROJECT_REF": "omnwbcdtmtvxasgdmvwr",
      "BRAIN_SYNC_LOCAL_EDIT_SURFACE": "sharepoint",
      "BRAIN_LINT_MODE_OVERRIDES": "{\"ers-brain\":\"graph\"}"
    }
  }
]' \
npm run sync:menubar:install
```

Launch the generated app once to put `Brain OK`, `Brain Action`, `Brain Warn`,
or `Brain Fail` in the macOS menu bar. Each profile menu provides quick access
to its Cockpit and Doctor refresh. `Status Details` shows the deployed version,
sync diagnostics and the last completed sync, including during retry backoff.
`Tools` contains hosted status, logs, recovery, restart and lint actions.
`Open Cockpit` also appears at the top level and opens
the default/first configured Brain cockpit; use the cockpit selector to switch
to another Brain. The app is config-driven and per-Brain.
For CloudStorage Brains, grant the monitor app Full Disk Access; the sync
watcher runs as the monitor's child process and uses that app identity. Broad
signed/notarized installer packaging remains separate backlog work.

To start the menu-bar app automatically at login:

```bash
BRAIN_MENUBAR_APP="$HOME/Applications/<Brain> Monitor.app" \
BRAIN_MENUBAR_LAUNCHD_LABEL="com.example.<brain>-monitor" \
BRAIN_MENUBAR_LAUNCHD_PLIST="$HOME/Library/LaunchAgents/com.example.<brain>-monitor.plist" \
BRAIN_MENUBAR_LAUNCHD_LOG_DIR="$HOME/Library/Application Support/Brain MCP/<brain>-sync" \
npm run sync:menubar:launchd:plist

launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.example.<brain>-monitor.plist"
launchctl kickstart -k "gui/$(id -u)/com.example.<brain>-monitor"
```

When this consolidated monitor is active, do not also run the legacy sync-helper
LaunchAgent, standalone sync LaunchAgent, or standalone cockpit LaunchAgent for
the same Brain.

The generated monitor config passes each profile's display name, Brain id,
cockpit URL, sync state path, health path, log directory, stack status file,
and a sanitized list of available profiles into the per-Brain doctor/cockpit
processes. The hosted doctor enriches that profile block with `profileLabel`,
`switcherLabel`, `profileCount`, and `isMultiProfile` so the cockpit and menu
bar can show `JEM (ai-brain-jem)` / `ERS (ers-brain)`-style labels instead of
relying on ambiguous browser tabs or display names alone.

The monitor also runs `scripts/hosted-doctor.mjs` automatically for each
configured profile. Override the polling interval with
`BRAIN_MENUBAR_DOCTOR_INTERVAL_MS`; values below 60000 are clamped to 60
seconds so the local menu does not create avoidable hosted-check churn. Each
run uses one Postgres pool capped at two connections and applies a five-second
connection, query, and statement timeout (`BRAIN_DOCTOR_DB_TIMEOUT_MS`). The
Monitor terminates a doctor after 45 seconds by default
(`BRAIN_MENUBAR_DOCTOR_TIMEOUT_MS`) and retains the previous valid report.
Historical operation telemetry is reused for 15 minutes by default
(`BRAIN_DOCTOR_OPERATION_REFRESH_MS`); manual `Refresh Doctor` bypasses that
cache for an immediate deep check.

For Postgres-backed profiles, the sync loop coalesces successful
liveness into one metadata-only `brain.sync_heartbeats` row per Brain, upserted
at most once per minute (`BRAIN_SYNC_HEARTBEAT_INTERVAL_MS`). The row contains
counts, duration, and guard status only—never filenames, content, database
URLs, or credentials. Append-only `brain.sync_events` remains the historical
store for real operations and transitions, not routine liveness. The doctor
warns when `last_seen_at` is older than five minutes; override the threshold
with `BRAIN_SYNC_HEARTBEAT_MAX_AGE_MS` for a deliberately slower watcher
cadence. Code deployed before the migration falls back to a coalesced legacy
`sync_heartbeat` event, so migration/runtime ordering does not interrupt sync.
That fallback is deliberately visible as an actionable Brain Monitor warning:
apply `db/migrations/2026-08-19_001_bounded_sync_observability.sql` to the
affected profile database, rerun the Supabase security gate, and refresh the
Monitor. A current fallback event proves liveness but does not count as a
healthy long-term observability configuration.

## Operator Contract

Green means hosted Brain is ready for normal use.

Action means the latest hosted doctor output contains one or more non-pass
operator actions that need human judgement. Only `warn` and `fail` checks enter
this queue; `info` checks are visibility-only. Each doctor action is normalized
with `status`, `brain_id`, `reason`, `next_action`, and `urgency`, while keeping
the legacy `level`, `title`, and `detail` fields for older menu readers. The
cockpit first screen shows `Needs Action`; each Brain's menu shows `Action
required`, up to two bounded action titles/reasons/next steps, and an `Open
Cockpit for details` shortcut for the relevant profile.

Offline means the local Mac could not reach the hosted Brain health endpoint.
This is reported separately from a Brain MCP stack fault: check Wi-Fi, VPN,
DNS, or local network access first, then let Brain Monitor's next automatic
doctor refresh clear the status.

A transport timeout that returns no HTTP response is also an offline/local
connectivity warning. It does not prove that the hosted runtime is unhealthy.
A reachable health response that violates the hosted runtime contract, or a
non-transport error while interpreting that response, remains a hosted stack
failure. This distinction prevents a transient Mac-to-Fly timeout from turning
the menu-bar header red while the service itself is healthy.

Info means an optional diagnostic is unavailable or has context worth showing,
but no operator intervention is required for readiness. Missing or expired local
Fly CLI authentication is informational because hosted health and sync are
checked independently. The Checks row explains the skipped capability and
offers `fly auth login` as an optional way to restore Machine and release
diagnostics. A missing `flyctl`, unconfigured `BRAIN_FLY_APP`, unavailable
recent-activity telemetry, and unavailable latency telemetry follow the same
visibility-without-alarm rule.

Warn means use judgement and always includes a concrete next action. Typical
examples are stale sync health, stale or missing Brain lint, explicit content decisions, stale or oversized `TASKS.md` Capture / Triage Queue,
pending inbox files, an authenticated Fly result with no passing
Machine, or a latency SLO warning. Warnings are condition-derived rather than
dismissible: perform the stated action and reload, and the next doctor result
clears the queue item when the condition has recovered.

Fail means pause hosted writes until the issue is understood. Typical examples are hosted health failure, Postgres summary failure, or sync health error.

If `sync_health` is stale while `sync_lock` and the local supervisor still show
an active sync process, treat the watcher as wedged rather than healthy. The
sync daemon bounds Postgres connect/query/statement/idle waits and store
shutdown by default; if it still wedges, restart the local stack from the
menu-bar app, inspect `monitor-sync.err.log`, and rerun `npm run hosted:doctor`.

When `launchd` reports `supervisor: menubar`, read that check as the local
supervisor status for the Brain Monitor app. A warning means the monitor stack
file is missing/stale, belongs to a different `brain_id`, or does not show live
sync watcher and cockpit children for that profile. Restart the profile's local
stack from Brain Monitor, then rerun `npm run hosted:doctor`.

Open conflicts must be resolved through `docs/conflict-resolution.md`. Do not manually delete database rows to make the cockpit green.

## Cockpit Maintenance: lint, inbox, and mechanical fixes

The **Maintenance** tab keeps detection and governed repair in the operator
surface instead of forcing a switch to an MCP client or CLI:

- **Refresh lint assessment** invokes the canonical `runLint` implementation for
  the active Brain. A successful explicit run writes one narrow `LINT` receipt
  through the configured Brain store and atomically refreshes the per-profile
  `hosted-lint-report.json` cache. The action is detection-only and does not
  change Brain content. The Monitor-owned Doctor verifies that cache against the selected hosted vault revisions so `lint_nudge`
  represents freshness while the separate `lint_findings` check represents the
  current result. Completed-record housekeeping (relocation, date stamping and archival) remains visible as optional `info` in Maintenance and does not change operational readiness. Explicitly labelled operator
  content decisions make `lint_findings` an actionable warning; maintainer-only
  findings and genuine broken internal links remain `info` without changing
  readiness. Graph telemetry does not inflate the maintenance finding count.
  Real unresolved Markdown links and wikilinks are grouped as maintainer-owned
  repair items; source-boundary links and backtick project/file/directory
  locators are classified automatically. Cockpit runs the strict local
  source-link audit with each lint refresh and marks source-boundary references
  complete when it passes. All technical groups retain a plain-language
  meaning, status, owner, completion criterion, and expandable representative
  paths inside a collapsed **Maintainer-only diagnostics and context** panel.
  The operator never needs to review those paths individually. An empty
  mechanical plan never claims the whole Brain is clean. After an explicit lint
  refresh or mechanical apply, Cockpit requests one fresh doctor run so the
  action state updates immediately; routine reloads still use the Monitor-owned
  last-good report and do not duplicate polling.
  A Capture / Triage finding states the total number of open items, identifies
  the stale count as the subset at least seven days old, and shows the newer
  remainder. Its recommended **LLM-assisted triage** handoff is model-neutral
  and copyable from the **Copy** control fixed inside the prompt window's upper
  right corner: the LLM must inspect all items, propose canonical destinations
  in one table, and stop for John's approval before any write. The adjacent
  **Manual triage in Obsidian** alternative explains how to move personal work
  into `TASKS.md` Active, transfer project/ERS/audit work to its real owner,
  mark the Capture item checked only after that destination is updated, and
  rerun lint. Changing a date or leaving an item unchecked does not clear the
  queue; inaccessible destinations remain open with an explicit handoff.
- **Refresh inbox scan** lists pending source filenames, sizes, and modification times.
  The button is labelled **Refresh inbox scan** because it does not ingest,
  classify, summarize, move, or delete content. Each pending item says that it
  is not stuck and exposes a filename-specific **Claude ingestion handoff**.
  Copy that prompt into an interactive Claude session with access to the
  selected Brain and its operator workspace. The handoff first calls the
  read-only `brain_prepare_ingest`. A filesystem-backed Brain may then use
  `brain_ingest_complete` with the exact `inbox_file` and verify through
  `brain_scan_inbox`. A Postgres-backed Brain must instead preserve source and
  provenance, clear the exact operator-side inbox file only after its source
  receipt exists, and verify by refreshing the local Monitor inbox scan; Fly
  cannot see that state. Hosted `brain_log` remains available for the reviewed
  Brain-revision receipt. If the session cannot access the operator workspace,
  it stops with an explicit handoff rather than deleting the file manually.
- **Actions You Can Approve** lists each task relocation, Done-date stamp, and
  non-destructive archive candidate with an unchecked per-item checkbox. A
  standard header checkbox selects or clears all current items; the separate
  **Apply selected** button remains disabled until at least one item is
  selected. The compact row may truncate a long item for scanning, but every row
  has **Show full proposed change** and renders the complete untruncated change
  before approval. Maintenance uses the available content width and retains the
  same stacked behavior at 390px. Apply re-reads the current Brain, applies only
  still-valid selected ids, then reruns lint to refresh the report without
  writing a duplicate receipt.

These are deliberate, narrow relaxations of the read-only default. They never
resolve conflicts or perform source/admin mutations. See `docs/DECISIONS.md`
(2026-08-19 and 2026-07-01), `docs/specs/009-brain-lint-apply-mode.md`, and
`docs/specs/010-cockpit-fixes-tab.md`.

The remaining fixes are mechanical and non-fabricating: relocate completed
`[x]` tasks into Done (stamped `(done YYYY-MM-DD)`) and archive Done items older
than 30 days into `archive/tasks-done.md` (moved, never deleted). Dates are
handled stamp-forward — undated Done items are tagged the first time the tool
sees them; no history is reconstructed. Spec 013 removed orphan-to-loader and
loader-reviewed-date fixes. No lint plan or apply path may modify `00_loader.md`
or `NOW.md`.

Operator usage from the repo (dry run is the default; nothing is written without
`--apply`):

```bash
npm run brain:lint:fix                 # preview the planned fixes
npm run brain:lint:fix -- --apply      # apply them to the local-first Brain
```

Mechanical application always starts from a live plan and requires explicit
per-item selection or confirmation before apply. There are three surfaces:

- **Cockpit Maintenance tab (primary).** The **Safe Mechanical Fixes** section lists each atomic
  fix — each relocated, archived, or stamped task — with its own
  unchecked checkbox plus a select-all header checkbox, and applies only the
  checked items when you press **Apply selected**. It
  is backed by `GET /api/fixes/plan` (read-only, live per-item plan) and
  `POST /api/fixes/apply`. Apply re-reads current Brain
  state and only applies still-valid approved ids, then refreshes the doctor.
- **Menu-bar app (secondary).** Brain Monitor → **Controls → "Apply Lint Fixes..."**
  shells out to `scripts/brain-lint-fix.mjs`, shows the plan in a confirmation
  dialog, and applies all-or-nothing on confirm.
- **CLI.** `npm run brain:lint:fix` (dry run) / `-- --apply`.

Both narrow write endpoints, `POST /api/lint/run` and
`POST /api/fixes/apply`, are loopback-only and guarded by a Host-header allowlist
(defeats DNS rebinding), a per-process nonce embedded in the page and required
via `X-Cockpit-Nonce` (a cross-origin page cannot read it — no CORS is ever
sent), and a JSON-only content-type. `GET /api/lint/report`,
`GET /api/inbox/scan`, and `GET /api/fixes/plan` are loopback-only reads. See
`docs/DECISIONS.md` (2026-08-19 and 2026-07-01) and
`docs/specs/010-cockpit-fixes-tab.md`.

## Latency Trend Semantics

The cockpit does not run hidden writes or a second doctor just to refresh charts. Under Brain Monitor its once-per-minute poll and its first paint both read the Monitor-owned last-good JSON report. Pressing **Reload** is the deliberate exception: it requests `/api/doctor?fresh=1`, which bypasses that cached report and runs the doctor live, so an operator can clear a transient failure — a cold-connection timeout on one sync cycle, say — without waiting for the next scheduled run. The distinction is hidden versus explicit, not cached versus fresh: nothing re-runs the doctor unless a person asks for it. User-facing latency normally comes from real hosted MCP server tool calls. The hosted server records one latency sample per tool invocation after the handler finishes, including successful and failed read, write, and operational calls. The telemetry write is best-effort and non-blocking by default, so recording a sample should not add response latency. Set `BRAIN_HOSTED_MCP_LATENCY_AWAIT_DB_WRITE=1` only when deliberately diagnosing the telemetry write path itself.

Hosted tool calls write user-facing latency samples to Supabase Postgres `brain.sync_events` with event type `hosted_mcp_latency` and metadata source `hosted_mcp_server`. Server rows use `timingLayer = "server_tool"` and `durationType = "server_tool_handler"`. The telemetry row records tool name, operation kind, safe target metadata such as filename or category, latency, success/failure state, and a bounded DB summary when Postgres work occurred. DB spans record sanitized operation/table names, duration, row count, status, and bounded error text. They do not record SQL text, SQL parameters, file content, patch text, source content, or search query text.

The SDK v2 candidate registers timing together with the tool callback for both protocol generations. Returned failures use `tool_returned_error`. Thrown failures use `tool_handler_threw` so exception text cannot include request content. Failure to persist a sample emits a generic warning. The database event layout, attribution, timing boundary and asynchronous default are unchanged. See the [synthetic transport and telemetry checks](../test/mcp-generations.test.mjs).

From telemetry `version: 4` (spec 019 phase 2) a span also carries `kind` (`query` or `acquire`) and `startOffsetMs`, the offset from the start of the tool handler. Connection acquisition is measured as its own `acquire` span instead of being billed to whichever SQL statement happened to trigger it — node-postgres implements `Pool.query` as connect-then-query, so a span previously read as "this table was slow" when the real cost was a TCP/TLS/SCRAM handshake or a wait for a free client. Acquire spans use targets `connection.new` and `connection.pooled`, and are recorded only when they cost something (a new connection, a measurable wait, or an error), so the bounded span budget is not spent on sub-millisecond no-ops. The DB summary gains `wallMs` (the union of span intervals — the database-attributable critical path, which cannot exceed the handler duration), alongside the existing `totalMs` (the sum, which double-counts concurrency), plus `acquireCount`, `acquireMs` and `newConnections`. `queryCount` still counts SQL statements only. Rows written before version 4 have no acquire spans and no `startOffsetMs`; they are read as sequential query spans, which is what they were.

Acquire spans participate in the DB span SLO on the same terms as query spans, because the latency is real and a user waits on it. What changes is that the slowest-target finding now names `connection.new` rather than blaming a table for a handshake. The cockpit reads server-emitted Postgres rows first when `BRAIN_REVISION_DATABASE_URL` is configured.

Hosted auth failures write metadata-only events to the same table with event type `hosted_mcp_auth`, metadata source `hosted_mcp_server`, `timingLayer = "auth"`, and operation kind `auth`. These rows are meant to expose stale/disconnected connector credentials, token expiry, invalid grants, and missing bearer headers. They record sanitized reason codes and HTTP status; OAuth token failures use the detailed server-side failure class when available, such as `unknown_client_id` or `client_authentication_failed`, while keeping the OAuth error family as the safe target. They also record the non-secret OAuth `clientId` and `grantType` when derivable (raw `clientId` so it joins to the `oauth_state` `clients` registry; both sanitized — `clientId` is attacker-controlled on the failure path). They do not record access tokens, refresh tokens, authorization headers, request bodies, client secrets, `User-Agent`/IP, or Brain content. Auth events appear in usage counts and the Operation Log, and they drive a dedicated `hosted_mcp_auth_failures` doctor check, but they remain excluded from latency trendlines and SLO calculations. The `hosted_mcp_auth_failures` check counts failures (`metadata->>'ok' = 'false'`) in a trailing window and returns `warn`/`fail`, so the Checks tab and overall status reflect auth health. It returns a bounded summary for the cockpit: current-window failures and successes, failure rate, prior-window delta, first/last failure, active-vs-stale state, reason/client/grant/target/name/HTTP breakdowns, fixed buckets for a trendline, and recent metadata-only failures. It also classifies a benign **stale connector** — a single *unregistered* `clientId` looping `unknown_client_id` on a `refresh_token` grant past `BRAIN_HOSTED_MCP_AUTH_STALE_GRACE_MINUTES` (default 10) — via `connectorState`, and downgrades that case from `fail` to `warn` through `effectiveStatus` (the Checks tab reads `effectiveStatus`). The downgrade is conservative: any ambiguity (multiple client ids, mixed reasons, unknown registered set, or a short burst) keeps full severity. Tune the bounded auth read with `BRAIN_HOSTED_MCP_AUTH_EVENT_LIMIT`, `BRAIN_HOSTED_MCP_AUTH_RECENT_LIMIT`, and `BRAIN_HOSTED_MCP_AUTH_BUCKETS`. It shares its window, thresholds, and stale-connector downgrade with the alerter described next.

The hosted server also raises real-time Slack alerts on auth failures. When a `hosted_mcp_auth` failure is recorded, the server evaluates — best-effort and non-blocking, never adding latency to the auth path — whether to post: `warn` (default ≥ 3 failures in the trailing 60m) goes to the configured channel, and `fail` (default ≥ 10) goes to the configured operator DM with an `[Action needed]` prefix. A per-severity cooldown (default 30m) throttles a persistent condition while letting a worsening `warn → fail` escalate immediately. Alert dispatches are recorded as metadata-only `hosted_mcp_auth_alert` rows (`source = 'hosted_mcp_server'`, `kind = 'auth_alert'`) carrying only severity, count, window, reason codes, HTTP status, channel, and an `ok` flag — never tokens, headers, bodies, SQL text, or Brain content. Alerting requires `BRAIN_SLACK_BOT_TOKEN`, `BRAIN_SLACK_ALERT_CHANNEL`, and `BRAIN_SLACK_ALERT_DM`; if any is absent it is a no-op (so local/dev and tests stay hermetic and a deployment cannot silently alert the wrong destination). Configure the token as a Fly secret and both destinations explicitly, plus `BRAIN_AUTH_ALERT_WINDOW_MINUTES` (60), `BRAIN_AUTH_ALERT_WARN_THRESHOLD` (3), `BRAIN_AUTH_ALERT_FAIL_THRESHOLD` (10), `BRAIN_AUTH_ALERT_COOLDOWN_MINUTES` (30), and `BRAIN_AUTH_ALERT_ENABLED=0` to disable. Set `BRAIN_AUTH_ALERT_AWAIT=1` only to await the post for diagnostics.

Sync-wait latency is measured by `npm run smoke:hosted:oauth` and `npm run hosted:test-drive`, because it measures local-hosted propagation rather than one server tool handler. Those flows write `sync_wait` rows by default. The same smoke/test-drive flows also write client-observed end-to-end samples by default with metadata source `hosted_mcp_client_e2e` and `timingLayer = "client_e2e"`. These rows include client/network/MCP response parsing overhead and are reported separately from countable server tool calls to avoid double-counting usage. Disable those diagnostic client rows with `BRAIN_HOSTED_MCP_CLIENT_LATENCY_DB_WRITE=0`.

If Postgres is unavailable, or if `BRAIN_HOSTED_MCP_LATENCY_CACHE=1` is set, the smoke flow writes a bounded fallback cache to:

```text
<brain-repo>/.brain-sync/hosted-mcp-latency.json
```

Treat Postgres as the source of record and the JSON file as a fallback/cache, not the primary metrics store.

The cockpit also reports aggregate operation usage from the same Postgres telemetry rows. The top-level cards show total recorded operations, operations in the last 24H, and operations in the last 7D. The Overview tab breaks those counts down by operation kind, including read, write, sync-wait, and other operational calls, with failed operations counted separately.

The cockpit now applies conservative latency SLOs over the bounded telemetry window. Defaults are intentionally operator-facing rather than contractual customer promises:

- server read p95 warns at `1000ms` and fails at `3000ms`;
- server write p95 warns at `2500ms` and fails at `6000ms`;
- client-observed read p95 warns at `2000ms` and fails at `5000ms`;
- client-observed write p95 warns at `3500ms` and fails at `8000ms`;
- sync-wait p95 warns at `10000ms` and fails at `30000ms`;
- the DB span measure warns at `500ms` and fails at `2500ms`;
- any failed DB span in the window warns.

Override those thresholds with `BRAIN_SLO_SERVER_READ_P95_WARN_MS`, `BRAIN_SLO_SERVER_READ_P95_FAIL_MS`, `BRAIN_SLO_SERVER_WRITE_P95_WARN_MS`, `BRAIN_SLO_SERVER_WRITE_P95_FAIL_MS`, `BRAIN_SLO_CLIENT_READ_P95_WARN_MS`, `BRAIN_SLO_CLIENT_READ_P95_FAIL_MS`, `BRAIN_SLO_CLIENT_WRITE_P95_WARN_MS`, `BRAIN_SLO_CLIENT_WRITE_P95_FAIL_MS`, `BRAIN_SLO_SYNC_WAIT_P95_WARN_MS`, `BRAIN_SLO_SYNC_WAIT_P95_FAIL_MS`, `BRAIN_SLO_DB_MAX_SPAN_WARN_MS`, `BRAIN_SLO_DB_MAX_SPAN_FAIL_MS`, and `BRAIN_SLO_DB_FAILED_QUERY_WARN_COUNT`. The SLO layer does not write telemetry or add a background metrics job. It evaluates the same bounded rows already read by `hosted:doctor`.

### DB span scoring is windowed, not all-time (spec 019)

The DB span measure is scored as a **percentile over a bounded time window**, never as an all-time maximum. It reports `DB span p99` over the `last 24h` by default.

This matters because the underlying row read is bounded by *count*, not time: `hosted:doctor` selects the most recent `BRAIN_HOSTED_MCP_LATENCY_HISTORY_LIMIT` rows (default `240`) with no date filter. Scoring an un-windowed maximum over that set meant a single slow span latched the check for as long as those rows took to turn over — roughly three weeks on a sparse personal Brain. A cold-connection outlier therefore read as a live incident days after it resolved, which trains an operator to dismiss the check most likely to catch a real regression.

Two guards separate signal from noise:

- **the percentile**, so one outlier among hundreds of spans cannot carry the verdict; and
- **a recurrence floor** (`BRAIN_SLO_DB_SPAN_MIN_BREACH_COUNT`, default `2`), which is what actually bites at low sample counts, where a percentile degenerates to the maximum. A single breaching span is reported in the finding detail but held at `pass`.

A Brain with no hosted MCP traffic inside the window reports zero samples and passes, rather than scoring stale rows. Findings carry `observedAt`, the window label, and the sample count, so a reader can tell a live breach from an aged one without opening the raw snapshot. The slowest-DB-target finding is scored on the same window and only fires when the SLO itself escalated, so the two cannot contradict each other.

Tune with `BRAIN_SLO_DB_SPAN_WINDOW_MS` (default 24h), `BRAIN_SLO_DB_SPAN_PERCENTILE` (default `99`, clamped to 1-100), and `BRAIN_SLO_DB_SPAN_MIN_BREACH_COUNT` (default `2`). Failed DB spans are counted on the same window.

**Caveat on what a DB span currently measures.** A span wraps `pool.query`, and node-postgres acquires a connection before running the SQL, so a span bills connection setup — TCP, TLS, SCRAM — to the query, and attributes it to a table and a SQL verb. Spans taken on a client acquired explicitly through `pool.connect()` exclude that cost, so spans are not yet mutually comparable. Spec 019 phase 2 separates acquisition into its own span; until then, read a slow span as "this operation waited on Postgres", not as "this SQL was slow".

### Doctor findings carry provenance and tolerate transients (spec 019)

#### Fly automation credentials (v1.12.1)

The `fly_credentials` check reports the selected app's managed credential expiry and warns 30 days before its 180-day lifetime ends. `fly_status` uses only the app's Keychain-held read-only token, so routine diagnostics do not depend on an interactive Fly login. No token appears in the report or app bundle. If access expires, Keychain is locked, or profile selection fails, Monitor reports the automation-access issue while continuing independent hosted/sync checks. Correct the owner-bound credential via the [managed credential workflow](deploy-fly.md#managed-fly-credentials); refreshing the Cockpit never rotates or revokes credentials.

#### Independent sync recovery (v1.12.0)

Keep the SharePoint/OneDrive Brain folder available offline using Finder's
**Always Keep on This Device**. When file access times out, Doctor and Brain
Monitor show **OneDrive file access timed out**. On the Mac, the supervisor
checks whether OneDrive is running for the signed-in user and requests one
background launch per incident if it is closed. The next successful sync
rearms the launch. A running OneDrive is left alone. If the warning persists,
check OneDrive and the folder's offline availability.

Monitor records `onedrive_unavailable` and uses the network-outage retry
delays without spending the worker restart budget. Launch requests and
process-check or launch failures appear in the supervisor's bounded history.
The stale heartbeat remains visible in Checks while sync is paused.

**26 September 2026 release verification:** annotated public tag `v1.12.0` (tag object `d814722c5e42903c2e327d9e9e2fad31218a38be`, source `14a06d3d305f220786982c1523d73e4ee468d939`) was deployed through the guarded path to both isolated services. JEM deployed at 11:35:24 UTC; the separately owned overlay deployed at 11:38:52 UTC and retains its private provenance. Each release gate passed 583 Node 22 tests: 572 passed, 11 optional skips, zero failures. A separate disposable PostgreSQL lifecycle run passed all 9 tests, including ingestion, manifest-verified companion reads, lint, sync, rollback and receipt replay.

The installed native Monitor was rebuilt from this release and restarted with the existing two owner profiles. Identity, paths and runtime credentials were compared unchanged. All old workers exited before the new supervisors started. Both profiles subsequently reported current PID-bound successful cycles, zero recovery attempts and zero conflicts; the Cockpit showed **Safe to use hosted**, no required action and deployed **v1.12.0** for each. Hosted read-only lint completed on both; the personal source-companion abort is resolved. Ordinary content-maintenance findings remain separate from operational readiness. Sleep/freeze/outage/exhaustion behavior was proven with controlled subprocess fixtures; macOS notification delivery and the cause of the original September 24 stall are not established by these checks.

Monitor now launches a small per-profile supervisor around the sync CLI. The supervisor has its own event loop, observes PID-bound completed sync health, and terminates a worker that makes no progress for the configured cycle deadline plus 30 seconds (default 330 seconds). It asks the worker to stop, forces termination after ten seconds if necessary, and waits for the actual child exit before replacement. An unknown live lock owner is never killed or adopted automatically.

Automatic recovery waits 3, 15 and 60 seconds before its three replacement attempts. A full minute of fresh successful cycles resets the budget. A worker that exits because the network or database is unreachable (the doctor's transient resolution, connectivity and timeout classes, read from the worker's own final PID-bound health report) does not spend this budget: the supervisor records `network_wait`, reports `backoff` / `network_unavailable`, and retries after 15, 30, 60, 120 and then every 300 seconds until a cycle succeeds. A worker whose life spanned a Mac sleep (a wake notification, or a tick scheduling gap of more than five ticks and at least 30 seconds, since the worker started) and that then hits its cycle deadline, the supervisor's progress timeout or an unrecognised exit also does not spend the budget: the supervisor records `sleep_wait`, reports `backoff` / `sleep_interrupted`, and retries on the same paced schedule. Cycle deadlines count wall-clock time including sleep, so under Power Nap a 300-second deadline expires during a 20-second DarkWake that cannot show the 60 seconds of stable progress needed to reset the budget; this stopped both profiles twice on 2 December 2026. An awake sync-cycle deadline, signal or unrecognised error still spends the budget. A persistent outage remains visible because `sync_health` escalates repeated transient failures on its own. This prevents the 30 September 2026 incident, where sleep/DarkWake DNS gaps exhausted both profiles' budgets within 17 minutes and parked them in **Sync needs intervention** after the network returned. Exhaustion becomes **Sync needs intervention**, persists across Monitor restarts, and attempts one native macOS notification per incident (delivery depends on macOS notification settings). Correct the cause and select **Retry Sync Recovery** in that Brain's Monitor menu to reset the budget. Merely refreshing the Cockpit does not authorize or run recovery.

Mac wake notifications and long scheduling gaps grant a two-minute grace period; they do not fabricate successful sync observations. Intentional application shutdown stops the worker before its supervisor exits. Each profile retains a bounded 30-event metadata history at `<healthFile>.supervision.json`, with restart reason, current stage and last success. The worker writes atomic health reports with its PID and a separate `<healthFile>.progress.json` containing only cycle/stage/timing metadata. Stage updates cannot keep a stuck cycle healthy. Doctor checks reject stale, mismatched-Brain or mismatched-supervisor reports and expose recovery details under the supervisor check.

No source bytes, Brain content, credentials or query text are captured by these new diagnostics. Conflict decisions and recovery copies remain human-controlled. A sleeping/offline Mac cannot promise local convergence; hosted service health remains a separate observation.

The local sync watch loop has a per-cycle deadline (`BRAIN_SYNC_CYCLE_TIMEOUT_MS`, default `300000`, five minutes), including recovery accounting and health output. If asynchronous work stalls, it records `sync_cycle_timeout` and exits nonzero for Monitor's existing supervisor to replace it. Health reporting has a one-second exit fallback. A timed-out worker keeps its lock until process exit; the replacement reclaims the dead PID's lock through the normal startup path. It never starts another cycle alongside unfinished writes. This timer handles stalled asynchronous work, not a synchronously blocked Node event loop. Large legitimate syncs may need a higher configured deadline.

Hosted reviewed source companions under `sources/` share revision storage but remain outside vault-sync custody. The worker skips those heads (including tombstones), reports `excludedSourceFiles` in its health/log summary, and continues syncing vault Markdown. It does not copy them into `brain/sources/`, delete operator originals, or alter hosted source revisions. Other reserved namespaces and unsafe vault paths remain refused. Vault listings also exclude these companions in v1.12.0, allowing hosted lint to complete without treating archived sources as vault files. A restart itself does not change source custody.

`postgres_summary` retries before judging (`BRAIN_DOCTOR_POSTGRES_RETRY_ATTEMPTS`, default `3`; `BRAIN_DOCTOR_POSTGRES_RETRY_BACKOFF_MS`, default `400`, applied with linear backoff) and then classifies the failure. Durable classes — authentication, permission, schema, and unrecognised errors — keep `fail` and are not retried, since they will not resolve in a few hundred milliseconds. Transient classes — name resolution, connectivity, and timeouts — degrade to `warn` and escalate to `fail` only after three consecutive cycles. The check records the fault class, attempt count, consecutive-cycle count, and `observedAt`, and the operator action names the actual class rather than one generic instruction.

`sync_health` applies the same error classes to the watcher's last completed attempt. The first two fresh transient failures are warnings; three distinct failed observations escalate to failure. Re-reading the same timestamp never increments the count, including after the bounded history rolls over. The watcher exits on an error and Monitor supervises its restart, so cycle numbers alone are not identities. A success, missing history, an observation gap longer than the freshness window, or a later error at watch cycle greater than one resets recurrence; that later cycle proves an intervening success even if the doctor missed it. These are observed failed attempts, not a complete failure-rate measurement. Durable and unknown errors still fail immediately; protected-sync guards remain warnings. Stale transient samples report unknown current health and stay warnings, with heartbeat/supervisor checks assessed separately. Actions show the error class, observation time and recurrence count; Checks retain the source cycle. No extra watcher or doctor-triggered sync retry is introduced.

A bounded verdict history is written beside the report at `hosted-doctor-history.json` (`BRAIN_DOCTOR_HISTORY_FILE`, `BRAIN_DOCTOR_HISTORY_LIMIT`, default `40` cycles), recording brain id, timestamp, overall status, per-check status, and the last sync observation timestamp/status/failed-attempt count. No error text, paths or Brain content is added to history. It exists so a one-off can be told from a pattern: `hosted-doctor.out.json` is overwritten every cycle, so a failing snapshot used to be gone before it could be examined. Persisting it is best-effort and never gates the verdict.

The Activity tab separates content-state activity from operation telemetry with an in-tab sub-menu rather than stacked sections. Operation Log, Auth, Recent Brain Activity, and Cockpit Watch each get the full content width and are reachable from the top of the tab. Operation Log is the primary troubleshooting feed: a bounded metadata feed from `brain.sync_events`, not Brain content. By default it shows up to 60 events from the last 30 days; tune this with `BRAIN_HOSTED_MCP_EVENT_LOG_LIMIT` and `BRAIN_HOSTED_MCP_EVENT_LOG_DAYS`. Operation Log is a compact table with one row per operation or auth event: tool/auth name, latency where applicable, operation kind, timing layer, status, safe target metadata, telemetry source, DB summary, and timestamp. Rows with DB spans expose a bounded drill-down table with operation, target, duration, row count, and status. Auth is the focused troubleshooting view for `hosted_mcp_auth_failures`: it shows summary cards, a bucketed trend, reason/client/grant/target/name/HTTP breakdowns, and a bounded recent-failures table so the operator can tell active failures from stale telemetry aging out. When the summary classifies a stale connector it shows a banner naming the looping client id and noting the fail→warn downgrade, so a benign post-migration zombie connector is visibly distinguished from a real auth incident. Recent Brain Activity shows Brain state changes, such as file revisions and conflict open/resolution events. Cockpit Watch is local to the open browser session and reports refresh-observed status, sync, and conflict-count changes.

The Latency tab uses its own in-tab sub-menu so performance views do not stack vertically. SLOs & Findings is the first view: it shows each threshold, pass/warn/fail status, observed value, warning/failure cutoffs, sample count, performance findings, and DB span hotspots when available. Operation Trends shows the high-level latency cards:

- timing layers: server tool handler, client-observed end-to-end, and sync wait;
- operation kinds: read, write, sync wait, and other operational calls;
- exact tools, sorted by the slowest p95 values in the bounded history.

Slowest Operations is a separate view for the slowest individual operations in the current bounded sample set. Recent Samples is a separate view for recent server-side and client-observed samples. Infrastructure Checks is a separate view for doctor, sync, Postgres, hosted health, Fly, and other check runtimes.

For each bucket, the cockpit shows latest, average, p50, p95, range, sample count, failed count, DB contribution when present, and a short trendline. Failed samples are counted separately and shown in the recent sample list, but they are not included in the latency averages.

Telemetry metadata version 5 fixes callback-style Postgres measurements.
`pg.Pool.query` internally uses a callback: its submission return value is not
query completion. Versions before 5 could therefore understate SQL duration,
omit returned row counts and miss asynchronous SQL errors on that path.
Version 5 measures through the completion callback and binds queued acquisitions
to the requesting operation. The separate acquire/query spans and interval-union
`wallMs` contract remain unchanged. Historical rows are retained; a tiny SQL
duration in an older row is not sufficient evidence to exclude database waits.

Routine refresh remains read-only. Lint runs and fix application happen only on explicit button presses. The additional usage and operation-log views use bounded server-side Postgres reads over the existing telemetry table. They do not add hidden writes, a metrics daemon, another datastore, or a separate analytics service.

### Explicitly clearing a verified repair

An owner's explicit request to clear resolved warnings can establish a local
current-health boundary. The doctor reads an optional, owner-only (0600), regular
file named `hosted-doctor-health-baseline.json` beside that profile's sync health
file. It is never created or advanced by routine polling. Record version `1`,
the exact `brainId`, reason `verified_repair`, a fixed `since` timestamp at the
actual repair, `verifiedAt`, and the selected check names. Only
`user_operation_latency` and `hosted_mcp_auth_failures` are eligible. Verification
must record passing hosted health, sync health and an authenticated hosted read,
zero open conflicts and the observed server version. Set the boundary only
after reviewing all observations since the repair; do not move it past an
unresolved failure just to turn the badge green.

Current latency SLOs and auth counts use observations at or after that boundary;
new evidence continues through the existing classifiers and thresholds. Other
health checks are untouched. Full latency trends and operation logs remain
historical, and auth details retain `historicalAssessment`. `healthBaseline`
and `currentHealthSampleCount` identify the current assessment's scope. A changed
or removed boundary invalidates the operation cache. Missing, malformed,
cross-Brain, public-readable, symlinked or future-dated evidence is ignored,
restoring the ordinary assessment; it never suppresses an alarm.

This is an explicit local owner acknowledgement, not a change to hosted auth
enforcement or Slack incident history. Doctor and Slack still share the same
classifier for the same evidence; only the local Monitor's reviewed assessment
has the additional boundary. Removing the file restores the original windows.
No telemetry rows are deleted and no service restart is required for the doctor
to read it on its next scheduled run.

**12 December 2026 verification:** at John's explicit request, JEM's reviewed
boundary was set to the verified v1.19.1 repair at 00:48:44 UTC. Fresh reports
then passed for both JEM and ERS; JEM's current read p95 was 677 ms, with the
full historical sample set retained. ERS had already cleared through its normal
window and needed no boundary. The full Node 26 suite passed (710 passes,
16 optional skips), including regressions proving that new auth failures and
slow reads still raise their original warnings. This local doctor change
required no hosted deployment or Monitor reinstall.

**Session closeout — 12 December 2026.** The direct Codex JEM and ERS
connections were reauthorized and passed authenticated status reads. The
installed Monitor's reports at 01:07 UTC passed for both profiles, with healthy
sync and zero conflicts. JEM serves `v1.19.1` (`8e574f3`), with search speed and
result parity recorded in the [release receipt](specs/027-hosted-semantic-retrieval.md#search-latency-repair--12-december-2026).
ERS serves `v1.16.4`. The local doctor code shipped to `main` in `1076f4c`.
The JEM acknowledgement is device-local, beside its sync health file, and a
fresh checkout will use the ordinary windows until an operator establishes a
verified boundary for that installation.

The incident is closed. On the next operational check, verify each hosted
connection and its corresponding Monitor report. Investigate only new
findings against current evidence. The [private project backlog](https://github.com/JEM-Fizbit/brain-mcp-server-backlog/blob/main/BACKLOG.md)
owns remaining improvements and the separate ERS rollout, which stays gated
on John's cross-licence confirmation.

## Next Hardening

- Add an explicitly reviewed inbox-ingestion workflow only when its classification and source-record contract is specified; the current Maintenance scan remains visibility-only.
- Rehearse recovery/reseed from local Markdown and a restored Supabase project using `docs/hosted-brain-recovery-and-git-export.md`.

## Structural sync protection (spec 020)

A completed sync cycle can carry a guard warning. Doctor and Monitor report the guard and its recovery location instead of treating recent completion as healthy. Local displaced bytes are retained under `.brain-sync-recovery/`; see [recovery and conflict handling](conflict-resolution.md#local-replacement-recovery). Hosted file inventory counts live heads only, excluding tombstones. Inbox scanning remains the existing local Monitor operation; hosted MCP capability discovery cannot observe a user's local inbox.

## Hosted status viewer (spec 021)

The Cockpit toolbar and Brain Monitor menu offer **Hosted status** for the selected profile. It opens the endpoint’s `/monitor` page using existing Brain sign-in; viewers need no database credentials or local installation. This does not replace local sync supervision or manual inbox access. See [authentication, role tiers and observation limits](hosted-monitoring.md).

### Structured lint freshness

Doctor's existing 60-second cycle checks selected-Brain hosted revision metadata.
It recomputes the canonical structured lint and mechanical-fix preview on revision
changes, missing/legacy reports, configuration changes, or a one-day assessment
age; unchanged content uses the validated report. Automatic assessment is read-only
and writes only the local per-profile cache, without LINT receipts or Brain edits.
Hosted LOG receipts (including enhanced routine success prose) are not structured
lint evidence and never replace these findings. The assessment source is
`doctor_hosted`, `cockpit_hosted`, or `cockpit_local`, with separate assessment and
observation timestamps. Hosted assessment covers synced vault Markdown; local
working binaries and the local source-link audit remain explicitly outside its scope.

Doctor and explicit hosted Maintenance serialize cache updates using a recoverable
PID lock. Revision changes during assessment reject the candidate. ERS and JEM
fingerprints include the selected Brain, endpoint/project binding and lint config;
source-companion revisions are excluded from vault lint. Freshness is `fresh`,
`stale`, `failed`, or `unobserved`. Failed/unobserved checks preserve prior findings
as historical with their original timestamp, never as an all-clear. No additional
polling daemon, hosted telemetry/schema change, or routine configuration is needed.
An explicit Maintenance receipt changes LOG after assessment; the following Doctor
cycle reassesses that revised vault.

The existing Monitor reads the canonical Doctor script each cycle and checks
Cockpit source freshness through its existing child-supervision mechanism. With
the canonical checkout built, both surfaces picked up this fix automatically on
the Mac; no manual Monitor or sync restart was needed. Monitor remains the only
periodic Doctor owner. The v1.12.2 guarded release is deployed and verified on both
existing owner-isolated services. Do not restart Monitor or its sync supervisors
merely to refresh this display.


### Housekeeping and authentication evidence

Mechanical task fixes preserve the complete record, including indented source
bullets and history. Child bullets are not independent date-stamping or archive
candidates. Applying a reviewed filing receipt closes the Brain capture, not the
underlying project assessment. Existing revision/CAS safeguards and explicit
selection remain required; detection does not grant recurring write authority.

Authentication counts and thresholds remain unchanged. When every recorded
rejection is `missing_bearer`, Doctor says that tokenless requests were rejected
and asks the operator to identify intentional probes or unexpected anonymous
traffic. It does not infer expired credentials, attribute a sender, or recommend
reconnecting a working client. Mixed, incomplete and credential-failure evidence
keeps its authentication investigation action. The conservative registered-client
stale-connector rule and all retained security telemetry remain unchanged.

Enhanced auto-lint should continue to detect and report these housekeeping
candidates. Recurring application would require separately approved standing
scope, deterministic block eligibility, reviewed current revisions, complete
history preservation and receipts; this change adds no auto-archive, deletion,
schedule or daemon authority. Review dates are not refreshed automatically.


## Monitor distribution and installation inventory — spec 024

The [distribution runbook](monitor-distribution.md) defines the new portable
Monitor, signed automatic updates and the Owner installation/build inventory.
Implementation is under verification; production schema/feed/key activation and
colleague installation receipts are still pending. The existing developer
Monitor continues to own local sync and the full loopback Cockpit/Doctor. Its
profiles, checkout and toolchain are excluded from fleet replacement.

The portable app carries no local sync or database login. It uses existing Brain
sign-in for hosted diagnostics and an authenticated metadata-only build report.
An installation report is separate from a Brain access grant; no report means
installation unverified. Explicit operator policy preserves developer/MDM modes
and excludes break-glass and agent accounts. It does not upgrade content roles.

## Selected sources from a working session

**3 November 2026:** both hosted services run v1.16.2. Their authenticated source
diffs show authority evidence, verified retained bytes, exact before/after text
and working cockpit return links. Both existing loopback cockpit doctor endpoints
report pass. No native app/feed or developer/MDM exclusion changed.
[Owner-separated acceptance receipt](specs/026-direct-session-source-ingestion.md#both-owner-deployment-receipt--3-november-2026).

An enabled hosted Brain now offers direct session ingestion through its MCP tools
(spec 026). A Monitor/operator is not a mandatory source-upload intermediary; it
continues to own local filesystem inbox observation and any explicitly selected
cleanup. The hosted job receipt never claims a local inbox scan or deletion.
Capture is an optional deferred handoff. Existing read-only Monitor behaviour and
developer/update exclusions are unchanged. See [the source workflow](specs/026-direct-session-source-ingestion.md).
