# Working Decisions Log

## 2026-12-06 — Move the supported runtime to Node 26 LTS

Node 22 reaches end-of-life on 30 April 2027. The supported baseline moves to
Node 26 ("Lithium", LTS since 28 October 2026, end-of-life 30 April 2029) for
local work, the Fly image of both deployments and the bundled Monitor runtime.
Node 24 was rejected: it is already maintenance-only and ends a year earlier
(30 April 2028), so it would force another migration in 2027. Dates are from
the official [Node.js release schedule](https://github.com/nodejs/Release/blob/main/schedule.json).

The Node 23–26 semver-major changes were checked against the code: it uses
none of the removed or newly deprecated APIs, and the full suite runs on Node 26
without deprecation warnings. The guarded deploy now refuses to run its release
gate on a Node major other than `engines.node`, and a test fails if the
Dockerfile images, `engines.node` and the bundled Monitor major disagree. The
2026-11-06 runtime-isolation decision below still applies; only the major moved.

## 2026-11-10 — Brain sync needs quasi real-time freshness

Roughly 30 seconds of sync lag is acceptable at the current pilot volume. This
supersedes the five-second interval constraint retained on 19 August. The
implementation uses metadata-only inventory and a 10-second pause between
cycles. End-to-end latency also includes cycle execution, offline or sleep
recovery, and any OneDrive propagation delay.

Both local profiles were updated and verified in both directions on 10 November.
Worker traffic fell after the rollout, and the first full-day provider readings
showed lower egress for both owner deployments. Invoice and quota verification
is tracked in the [backlog](../BACKLOG.md). See the [local rollout receipt](hosted-cockpit.md#inventory-transfer-and-polling--activated-10-november-2026).

Automatic propagation, local Markdown usability, explicit conflicts, recovery,
and owner isolation remain requirements. Hosted clients can read a committed
revision as soon as it is available in the hosted store.

## 2026-11-06 — Isolate the developer Monitor runtime from Homebrew

The local supervisor app bundles its own self-contained Node 22 binary, using
the same system-only dylib validation as portable Monitor releases. Every managed
child and Doctor/lint invocation uses the owned copy. Installation validates the
staged executable, major and architecture and retains the Node licence; invalid
inputs leave the previous runtime intact. Explicit runtime updates remain part
of installation, not an unattended download or Homebrew mutation.

The Homebrew `simdjson` ABI change stranded a still-running older Node build when
its processes restarted. A stable `opt/node@22` executable path did not protect
that executable's library dependencies. Retrying launches or preserving an old
Homebrew keg does not remove this coupling. Copying only the Homebrew executable,
inventing compatibility symlinks between library ABIs and automatically running
`brew reinstall` are rejected. [Incident, behavior and installation](hosted-cockpit.md#local-runtime-isolation--6-november-2026).

## 2026-11-03 — The working session is a primary Brain writer

John clarified that Claude/ChatGPT sessions working with him or within authorised
operational context should normally perform Brain updates directly. Capture
tracks to-dos, routes information and supports surfaces; it is an optional
deferred or blocked handoff, never a mandatory intermediary for Brain work.

Spec 026 adds a separately enabled direct source lane using existing private
Storage and durable ingestion jobs, with session-reviewed exact candidates,
normal roles, evidence, CAS and readable logs. Narrow source-backed corrections
remain automatic. Retired intake remains blocked. The local inbox remains
operator-owned; no ephemeral Fly filesystem is introduced. This supersedes the
operator-only hosted source-upload assumption of spec 017 for enabled deployments.
John separately approved both owner activations and installation of each existing
matching Storage key. Both v1.16.2 services are deployed; authenticated direct
text/binary ingestion, exact read-back, real Monitor diffs and fresh intended
client discovery/read acceptance passed. Source-backed updates remain automatic;
no new migration, role, public access or original-download permission was added.

[Contract and rollout](specs/026-direct-session-source-ingestion.md).

## 2026-10-26 — Reconcile lint is deterministic, advisory and detection-only

**Decision:** Detect cross-file contradictions (spec 025) with a deterministic
extractor of quantified claims inside `brain_lint`, reported as advisory
candidates with both locations and excerpts. Candidates are excluded from the
maintenance count and Cockpit readiness, never produce fix plans, and are
adjudicated by the agent or owner through the normal reviewed write path with
source evidence.

**Why:** The Brain repeats load-bearing facts in hubs and detail files, and
staleness lint cannot see two reviewed pages that disagree. A deterministic
pass runs identically on filesystem and hosted stores, adds no model call,
key, cost or service, and found six real candidates (two genuine
discrepancies) on `ai-brain-jem` with one false positive on `ers-brain`.
Advisory status follows the `graph_shadow` precedent: measure before enforcing.

**Alternatives rejected:** an in-server LLM pass (new credentials, cost and a
non-deterministic lint); auto-correcting the minority copy (no evidence of
which copy is right, and the 2026-08-23 decision rejects auto-refreshing
semantic claims); counting candidates immediately (unmeasured false-positive
rate would degrade a lint surface John was just relieved of); comparing
operational history files (LOG, JOURNAL, archive), which legitimately hold
superseded values.

**Related:** `docs/specs/archive/025-reconcile-lint.md`; `src/services/reconcile.ts`.

## 2026-10-23 — Signed Monitor updates and observed installation inventory

John approved automatic updates with developer exclusions and build visibility
inside the existing access control plane. Eligibility requires exact approved
human identities and current roles; break-glass accounts and agents are excluded.
Default developer holds remain conservative, with exceptions tied to observed
installation UUIDs. Access grants do not prove installation. Reports are bounded,
authenticated self-reports, not hardware identity or remote attestation.

The portable app carries its runtime and no database profile or developer sync
stack. Use the existing Developer ID/notarisation custody and separate JEM/ERS
Sparkle keys held in Keychain. Signed owner-origin feeds publish only after a
signed upgrade canary passes. John separately approved both private inventory
migrations and keys; both are complete. Published releases check daily and install
on quit while the app runs; legacy apps need one bootstrap. Source-backed Brain
corrections and their retrospective review remain automatic.
[Deployment, evidence and remaining rollout](monitor-distribution.md).

## 2026-10-23 — Human-browsable change history

John requested a Git-style change log in both monitors. Reuse each Brain's
existing LOG index and authenticated retained revision reader. Default to the
explicit source-backed automatic receipt type; retain all older entries under
All entries. Show line diffs, exact snapshots, source evidence and verification
scope without requiring an agent. Existing read roles apply per request. This
is retrospective review, with no per-fact approval gate, schema, notification
schedule or broader write authority. [View contract](hosted-monitoring.md#change-log-and-git-style-diffs).

## 2026-10-22 — Capture owns intake; Brain holds selected durable knowledge

**Decision:** Brain supplies stable context. Same-domain Capture preserves incoming
requests and originals, tracks clarification and verified delivery, and may own
an individual's commitments without another established home. Existing project
workspaces, backlogs and Asana retain execution and live state. Transient status,
drafts and session handoffs stay with that work owner. Only selected durable
facts, decisions or sources are curated into Brain under explicit user intent or
clear task authority. Reading Brain, receiving an attachment or “save this” alone
does not authorise ingestion. Precise direct Brain corrections remain possible
without creating a Capture wrapper for every edit.

**Handoff:** capture and original custody, assignment to a named capable harness,
reviewed curation, and verified result are distinct steps. A Capture Brain result
is attributed to its reporting harness; the coordinator does not independently
inspect Brain content. Missing access or evidence stays pending/blocked. Do not
use Brain hubs, NOW, JOURNAL, LOG, working artefacts or source indexes to bypass
this boundary. A concise Brain-operation receipt is appropriate in LOG; detailed
execution evidence belongs with the operation's owner.

**Why:** the existing ownership model was sound, but broad ingestion wording and
legacy general-capture tool descriptions could steer agents towards transient
Brain writes. Both live loaders and their operations guides now state the
boundary explicitly. Generic compatibility tools remain available; per-Brain
enforcement and behavioural routing evaluation remain backlog work. This is an
instruction clarification, not a runtime or permission change.

**Source:** John E. Milad's explicit confirmation in the 22 October 2026 Capture
handoff review. Domain-specific records stay in their own Brains and workspaces.

**Enforcement design direction, confirmed later on 22 October:** retain automatic
source-backed updates with a clear human-readable change log for optional manual
review. Do not require approval for each factual correction. Hard-block retired
capture intake and route transient material to same-domain Capture or its project
home. [Spec 023](specs/023-brain-write-admission-and-routing.md) reflects this
direction. John approved implementation/deployment and then separately approved
both JEM and ERS production migrations and policy activations on 22 October.
Source-backed corrections run automatically with bounded evidence, stable retry
identities, CAS and readable retrospective receipts; unread logs do not gate the
next correction. Deployment-owned per-Brain policy separates this admission from
RBAC. JEM retired intake is fenced at tools, stores, sync and database heads;
ERS scoped Brain maintenance remains available. The earlier proposal for exact
human approval of all prose is superseded, not an outstanding decision.

**Implemented:** both owner-isolated v1.13.0 deployments completed their approved
migrations, policy activations, security gates and independent live acceptance.
The readable history uses existing LOG/revision storage and an authenticated
change reader. Missing evidence produces a preserved admission hold, rather
than a new per-fact approval request. [Release receipt and limits](specs/023-brain-write-admission-and-routing.md#verified-release-receipt--22-october-2026).

## 2026-10-10 — Validate MCP Origins independently of the protocol upgrade

**Decision:** reject untrusted, malformed, opaque or duplicate Origin headers
on `/mcp` before authentication, body parsing or tool execution. Requests without
Origin retain bearer authentication. Trust the configured resource's own origin
and optional exact `MCP_ALLOWED_ORIGINS`, never request Host/forwarded headers or
dynamically registered callbacks. JEM explicitly includes `https://chatgpt.com`
and `https://claude.ai` for its existing browser clients. Do not echo or persist
rejected Origin values, or classify these rejections as credential failures.

**Why:** the local assessment demonstrated arbitrary authenticated Origins were
accepted. This is a bounded transport hardening change; SDK v2 / MCP 2026-07-28
remains deferred, with legacy client and DCR compatibility required. The initial
release target is JEM only; ERS intake remains separately owner-controlled.

**Source:** John E. Milad's explicit implementation instruction, 10 October 2026;
[MCP Origin requirement](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http).

## 2026-10-06 — Distinguish human contacts from non-human ERS identities

**Decision:** Alice is an AI agent under development, not a person or a human
escalation contact for Brain corrections or curation. Rick Price is a dedicated
break-glass administrative account, not a person or a support contact. User
guidance, access records and operational documentation must label both identities
accordingly. Human escalation routes remain named human Curators and Owners.

**Why:** role grants describe technical authority, not whether an identity is a
person or an appropriate support contact. Conflating the two creates misleading
guidance and an unusable escalation path.

**Source:** John E. Milad, 2026-10-06.

## 2026-10-05 — ERS wider-rollout governance gate is closed

**Decision:** treat the Fly.io and Supabase vendor clearances recorded in the
ERS governance pack, together with AI-DEC-2026-027, as closure of the remaining
item-14 rollout gate. ERS Brain Owners may enrol the named Reader cohort and
issue the launch guide. Residual Fly.io and Supabase assurance, recovery,
retention and change-notice actions remain visible backlog, but are not
pre-rollout conditions.

**Why:** the technical, identity, client/role and vendor-review evidence has
been completed and the designated governance decision explicitly authorises
rollout. Preserving the residual actions as backlog avoids turning useful
resilience and assurance improvements into an unrecorded launch veto.

**Source:** ERS AI Governance decision AI-DEC-2026-027 and Cillian McGorman's
5 October 2026 clearance email, retained in the ERS Brain source archive.

## 2026-09-26 — App-scoped Fly credentials replace browser sessions in routine automation

**Decision:** each owner deployment uses its own 180-day Keychain-held app token; Monitor receives a read-only derivative. Warn at 30 days remaining. Guarded releases bind the selected app to the checkout, remove Fly credentials from tests, and retrieve secrets only for the final Fly operation. Owner sign-in is reserved for account administration and replacement issuance. No permanent account-wide automation token is stored. Rotation stages and validates before atomic activation; previous credentials remain until matching deployment proof allows explicit retirement.

**Why:** interactive Fly login expiry interrupted approved releases. A token for one app limits the effect of wrong-owner selection, while stable Keychain custody eliminates copies in profiles and global environment settings. This changes local deployment/monitoring access only; runtime database, OAuth, Brain-content and X credentials are unchanged. [Workflow and limits](deploy-fly.md#managed-fly-credentials).

## 2026-09-26 — Independent, bounded sync recovery for both owner profiles

**Decision:** v1.12.0 adds a separate supervisor process between Monitor and each sync worker. It enforces a 330-second completed-cycle deadline even when the worker event loop freezes, waits for process exit before replacement, and allows three replacements with 3/15/60-second backoff. The retry budget resets only after completed cycles demonstrate 60 seconds of sustained progress. Exhaustion survives Monitor restart and requires the operator's **Retry Sync Recovery** action. Sleep/wake grants 120 seconds for reconnection; it never refreshes old health timestamps.

**Observability:** atomic, owner-only metadata records expose the last stage, successful cycle, retry count and bounded incident history. Monitor and doctor show exhausted recovery as a failure; Monitor requests one macOS notification per incident (delivery depends on OS notification settings). This does not add a remote telemetry service or carry Brain content into diagnostics.

**Source boundary:** vault file listings now omit hosted `sources/` companions, just as sync does. This closes the previously open hosted-lint abort without weakening source-path validation or modifying archived bytes, manifests, revisions or local recovery records.

**Evidence:** Node 22 subprocess tests exercise blocked event loops, database interruption, retry exhaustion and restart persistence, explicit retry, one-cycle false recovery, wake grace and sync convergence without loss of local work. Disposable PostgreSQL acceptance covers ingestion through manifest-verified companion reading, vault listing, lint and sync, plus rollback and receipt replay. See [operator behavior](hosted-cockpit.md#independent-sync-recovery-v1120). These are controlled engineering tests; the original September 24 stall's underlying cause remains unproven.

## 2026-09-26 — Bound stalled sync cycles and keep hosted source companions outside vault sync

**Decision:** supervised `watch` cycles have a configurable five-minute deadline. Expiry records an error and terminates the worker with its lock retained until process exit; Monitor replaces it and normal startup reclaims the dead-PID lock. Do not retry a timed-out operation in the same process, because a timeout does not cancel its pending writes. Health reporting cannot delay exit beyond one additional second. The timer covers asynchronous stalls, not a blocked JavaScript event loop.

**Custody:** hosted `sources/` companion heads and tombstones are excluded from vault pulls and named in `excludedSourceFiles`. Reviewed ingestion deliberately stores companions in the revision store, but they must not become `brain/sources/` files. Other path refusals stay in force. No source bytes, hosted revisions, recovery records or conflict decisions are changed by this exclusion.

**Evidence:** the JEM worker remained alive with no completed cycle after 24 September 20:42 UTC. A forced restart on 26 September exposed a second blocker: a reviewed source companion in the shared revision inventory tripped the vault-path refusal. After the fix, JEM doctor and heartbeat passed with zero conflicts and subsequent cycles reported no outstanding vault changes. Node 22 full suite: 565 passed, 11 skipped, zero failed; subprocess fixtures cover stalled cycles, stalled health output and dead-lock reclamation. The precise cause of the original asynchronous stall remains unproven. The separately recorded hosted-lint source-link defect remains open.

**Related:** [operator behavior](hosted-cockpit.md#doctor-findings-carry-provenance-and-tolerate-transients-spec-019); `src/sync/cli.ts`; `test/sync-cli.test.mjs`; `test/sync.test.mjs`.

## 2026-09-19 — Credentials are keyed by Brain, never by folder; the ambient repo credential is retired

**Decision:** The repo's `.env.local` carries no database credential. Brain selection and credentials come from the owner-only Brain Monitor profile named by `BRAIN_MONITOR_CONFIG_FILE`, chosen by an explicit `BRAIN_ID` whenever more than one profile exists. A profile value may replace an ambient `.env.local` value but never an explicit environment value that disagrees with it; that is a refusal. The rule lives once in `src/sync/runtime-binding.ts` and is applied by the sync CLI and by the shared loader every operator script uses. Read-only sync commands (`summary`, `status`, prune dry run) do not take the sync lock.

**Why:** This repo serves two Brains, so a credential keyed by the folder a command runs from is structurally wrong for one of them whatever check surrounds it. The August 2026 misrouting (481k JEM telemetry rows in the ERS database) was guarded three times but the ambient file was never retired, and a September hand-edit of one line reproduced the mismatch. The refusal-on-conflict rule also closes the test-suite hazard: a spawned process with its own `BRAIN_DIR` that inherits the machine profile is refused, not redirected to a live Brain. The same model is the one that scales to colleagues: one installer-generated profile per Brain per machine with a per-person login, and later an identity-based local sync with no database credential on the laptop.

**Alternatives rejected:** repointing the ambient file at the personal project (keeps a folder-keyed credential); a TypeScript twin of the script-side binding (two homes for one rule); adding profile calls to each script (omissions); defaulting to the JEM profile when no Brain id is given (the identity-beside-credential failure again); storing the Storage admin key in any file (supplied per invocation instead).

**Related:** 2026-08-26 entry; `docs/TOOLING.md` § Brain Selection From The Repo Folder; `test/runtime-binding.test.mjs`; `test/hosted-runtime-binding.test.mjs`; `BACKLOG.md` identity-based local sync.

## 2026-09-19 — Recovery records shrink only by verified redundancy, never by age

**Decision:** `.brain-sync-recovery/` is reduced only through `sync:recovery:prune`: dry-run classification, then an explicit `--apply` that deletes records whose operation completed, are older than a threshold, and whose displaced bytes hosted revision history verifiably holds. Records whose `original.md` diverged from `expectedHash` are retained indefinitely until their conflict is resolved. Retention usage is a gauge in sync health, the doctor and the cockpit, warning at 70%.

**Why:** Every record ends `complete: true`, including conflict outcomes, so an age-and-completion rule cannot separate a redundant copy from the only copy of an unsynced edit. Moving such records to an archive folder would also remove them from `inspectLocalRecovery`, silencing the `local_recovery` guard that reports stranded edits. Hosted verification turns "probably redundant" into "shown redundant", which is what makes deletion compatible with the never-silently-prune rule. The budget hard-stop also halts pulls, so the risk to manage is the surprise, which a gauge removes.

**Alternatives rejected:** an `archive` command selecting on `complete && age` (unsafe selector, hides stranded edits); moving redundant records to a second local folder (same disk, same custody duty, no reviewer, only exempt from the budget by accident); auto-pruning redundant records inside the sync loop (reverses the documented rule without operator review).

**Related:** `docs/conflict-resolution.md` § Local replacement recovery; `docs/TOOLING.md`; `src/sync/recoverable-file.ts`; `test/recovery-prune.test.mjs`.

## 2026-09-14 — Build context is an explicit data boundary

Docker build inputs must be allow-listed independently of Git ignore rules and final-image `COPY` instructions. Operator working files, inbox/source bytes, reports and credentials must not join the context merely because they sit inside a checkout. Keep permitted source and deployment configuration reviewed; configuration contains identity/role metadata and is not categorically non-personal data. Runtime location, builder location and registry/control-plane processing are separate claims. An explicit builder-region setting is preferable to placement inferred from the deployer's location; a region move never grants governance clearance by itself. See [the builder review and validation](fly-builder-region-handoff.md#engineering-follow-up--14-september-2026). John explicitly approved the shared-builder/cache change and it was applied on 14 September; Fly reported LHR at unchanged 4 CPU / 4 GB. Annotated v1.11.2 then carried the allow-list through the protected ERS intake, and the 18 September guarded Depot build transferred an 806.81 kB restricted context before the authenticated post-build builder readback again showed LHR. Remaining registry, cache/log-retention, control-plane and support evidence stays separate from this completed build-location proof.

## 2026-09-13 — Preflight information must survive either response representation

Structured output and text must both carry the promised inventory and authoritative workflow, generated from one analysis. v1.11.1 adds fields without changing existing inputs, machine role identifiers or write preconditions. The shared schema retains optional `expected_revision` because append/patch are also supported; replace still requires it at execution. Do not globally require that field or rename `member` to fix a presentation issue. [Implementation and verification](preflight-maintenance-release.md).

> Locked design decisions for this project, with rationale. Append-only — when a decision is reversed, add a new entry referencing the prior one. Do not delete history.

Each entry captures: **what was decided**, **why** (the constraint or insight), **when**, and **what alternatives were rejected**. This is the durable answer to "why did we do it this way?" months from now.

Format: newest entries at the top.

---

## 2026-09-11 — Sync alarms count source observations, not dashboard polls

**Decision:** apply existing transient/durable failure classes to local sync health. First and second fresh transient failed attempts warn; three distinct observed failed attempts fail. Keep durable or unrecognised errors immediately actionable. Report stale observations as stale, with heartbeat and supervisor checks providing their own liveness evidence.

**Principle:** An observation's severity must reflect its cause, freshness and independently observed recurrence. Repeatedly reading the same failed attempt is not evidence of repeated failure. Preserve operator-side custody and existing retry supervision; a diagnostic refresh must not initiate a sync write.

**Reason:** the watcher exits at its first error and the supervisor can restart it at cycle one. Timestamped source observations, an explicit recovery reset and bounded history distinguish a short connection interruption from a recurring fault without hiding durable errors.

**Rejected:** immediate critical failure for every network interruption, escalation on poll count, claiming that stale samples describe current state, and adding a second watcher or an unreviewed retry loop. See [implementation and follow-on designs](production-engineering-followthrough.md).

## 2026-09-10 — Deployed safety requires current client contracts

**Decision:** v1.9.0 deploys the spec 020 protections to both owner-isolated services and propagates the operator-custody/capability guidance. Preserve existing grants and the company rollout hold. Deployment health and fixture success do not establish client acceptance.

**Reason:** the installed OpenAI client retained an older schema after deployment. It omitted the reviewed revision parameter, and the server rejected replacement before writing. Verify schema discovery, read revision metadata, reviewed replacement and read-only preflight in fresh supported clients before declaring the capability deliverable closed.

**Rejected:** making the revision precondition optional for old clients, retrying with an unreviewed current token, treating a healthy server as proof of refreshed client metadata, and deleting/re-enrolling working connectors merely to refresh schemas without a justified recovery decision. Retain nondestructive metadata refresh as the first recovery step when available.

## 2026-09-10 — Structural production safety before expansion

**Decision:** retain current access and permissions while holding company-wide rollout for structural protections (spec 020). Require caller-reviewed revision preconditions for whole-file replacement and conflict resolution; retain displaced local bytes with recoverable no-replace installation; reject incomplete deletion inventories; use one steady-state Owner invariant for mutation and restart. Bound OAuth enrollment and sweep only expired transient state.

**Reason:** low utilization reduces expected collisions but cannot establish correctness. Manual filesystem access is independent of MCP roles and must remain safe without asking users to coordinate routine edits. Recoverable custody is required where filesystem APIs cannot provide compare-and-swap against arbitrary editors.

**Rejected:** timing assumptions, another hash check as an atomic guarantee, routine edit coordination, permission changes as a substitute for correctness, and automatic retry of stale reviewed content. Company rollout does not reopen automatically when a build passes.

## 2026-09-10 — Declare operational capabilities consistently; implement after the production design audit

**Decision:** John accepted a shared, machine-readable capability contract for
Brain operations. Carry it into the broad production design audit as an accepted
requirement, then implement it with related findings in the sequenced post-audit
remediation. The exact schema and integration remain subject to that audit;
extending `brain_describe` is the preferred starting point, not a locked API.
Do not create a full implementation spec before the audit establishes its scope.
This entry records design acceptance, not shipped behaviour.

**Principle:** Every Brain operation must declare its support, execution surface
and custody boundary before invocation. Capability, caller authorization and
observed state are distinct: unsupported, unobserved or failed checks must never
imply empty or healthy state. Discovery, preflight and execution use one
capability contract; execution revalidates before side effects. Permanent
limitations are discoverable without recurring warnings. Client approval neither
establishes capability nor replaces server authorization.

**Scope and boundaries:** Resolve support for an operation on the selected Brain
in its deployment, using backend abilities and configured adapters. Keep caller
permissions and temporary operational health separate. Apply the contract to all
three reported cases: inbox scan/context nudges, `brain_semantic_*`, and capability
discovery before approval-gated operations. Preserve one shared tool catalog and
implementation; derive declarations, availability and refusals from the common
contract. Storage abilities belong at the store boundary; user roles, client
approvals and operator custody do not become responsibilities of `BrainStore`.
The server can declare support in advance and refuse before writes, but cannot
guarantee that a third-party host suppresses an approval prompt.

Spec 017 and the 24 August source-custody decision already retain operator-side
inboxes. Users independently drop, read, edit and remove files through filesystem
or SharePoint permissions; MCP roles and approvals do not govern those actions.
Monitor observes the local inboxes and surfaces work; it does not control manual
access. Hosted incapability describes this endpoint's reach, not the user's reach.
Preserve owner-isolated deployments and their different source-access topologies;
introduce no shared credential or second hosted inbox authority.

**Why:** The focused review corrected the report's unwatched-folder premise.
The installed Monitor schedules doctor runs every 60 seconds;
`scripts/hosted-doctor.mjs` scans each configured local inbox and raises pending
work. Existing reports on 10 September showed successful scans for both profiles.
This establishes detection, not a processing SLA or coverage while the operator
Mac is asleep/offline. Spec 017 already provides ingestion preflight and
fail-before-write refusals, but broader discovery remains inconsistent and the
loader/primer/operations guidance has not fully propagated the custody contract.
There is no demonstrated urgent inbox-loss issue requiring a patch ahead of the
audit. Reviewing the shared boundaries first avoids conflicting remediation.

**Closure evidence:** A caller can discover support for the selected Brain and
operation without trial calls; all three cases follow the same declaration and
refusal rules; unsupported/unobserved state is never reported as an empty result;
supported operations retain their behaviour and authorization checks; relevant
loaders, operations guides and primer agree with the contract; and the supported
client matrix verifies discovery, preflight and approval behaviour, explicitly
recording host limitations. Permanent incapability produces no recurring warning.
Keep this as a named remediation deliverable until that evidence is recorded.

**Alternatives rejected:** A new inbox watcher; a per-session unavailable warning;
a cloud routine assumed to reach local disk; documentation-only remediation;
bringing manual file access under MCP permissions; implementing deferred vector
retrieval to hide unsupported tools; and implementing the shared contract before
the broad audit. No new inbox architecture spec is warranted.

**Related:** [problem report](backend-capability-parity.md);
[open remediation](../BACKLOG.md);
[spec 017](specs/017-hosted-ingestion-preflight.md);
[spec 002](specs/002-local-first-hosted-sync-contract.md).
This extends the 24 August ingestion-preflight and session-nudge decisions:
silent routine nudges remain valid, while capability discovery must make clear
which observations are unavailable.

---

## 2026-09-08 — Hosted latency findings are windowed, spans are annotated, and connection warmth comes from the idle timeout

**Decision:** Three locks from spec 019. (1) The `db_max_span` SLO is scored as
a percentile over a bounded time window (default 24h) with a recurrence floor,
never as a maximum over an unbounded row count. (2) Connection acquisition is
measured as its own `acquire` span, and concurrent spans are annotated with
`startOffsetMs` plus a `wallMs` union — never de-duplicated. (3) Pooled
connection warmth comes from `BRAIN_PG_IDLE_TIMEOUT_MS` (120000 on both hosted
deployments); pg-pool `min` is deliberately not set, and `keepAlive` stays on
as a prerequisite for holding a connection at all.

**Why:** The old SLO read a single maximum over the last 240 telemetry rows with
no time filter, so one cold-connection outlier latched a warning for about three
weeks on a sparse Brain — training the operator to dismiss the check most likely
to catch a real regression. The old span wrapped `pool.query`, which acquires a
connection before running SQL, so a handshake was billed to whichever SELECT
triggered it: measured in production, a `brain_sync_status` call spent 0.4-1.5ms
on SQL and 53-84ms acquiring connections, all of it previously reported as a slow
table read. On concurrency, summed spans exceeded the handler duration (1072ms of
"DB time" inside a 544ms handler), so both a sum and a union are needed for
either to be honest.

**Alternatives rejected:** De-duplicating concurrent spans — they are independent
costs that happened to overlap, and collapsing them would erase the evidence
needed to diagnose a common-cause stall. Raising the idle timeout without TCP
keepalive — a silently dropped socket would be handed to the next caller and
stall for the full 30s query timeout. Tuning the 500ms/2500ms thresholds — the
defect was the statistic, not the cutoff. Relying on pg-pool `min`, which was
shipped first on a plausible reading of the pg-pool source and then measured to
do nothing: a four-arm A/B on the live JEM deployment found that at a ~26s
inter-call gap the 10s default reused 0/6 connections under two keepalive
settings while a 120s timeout reused 6/6, with `min` making no difference in
either direction. ERS independently reproduced the benefit on its own pooler.

**Related:** `docs/specs/archive/019-hosted-latency-finding-semantics.md`;
upstream `v1.8.10`; ERS overlay `475902c`.

## 2026-09-01 — Complete the Entra-only technical cutover before final governance closeout

**Decision:** Deploy the already accepted `v1.8.8` technical baseline to JEM
first and then to ERS in Entra-only mode before completing the final item-14
governance review. Treat that review as the last gate before broader workforce
enrolment, not as a prerequisite for validating the reversible technical
cutover. Do not add the broader cohort until the governance decision is
recorded.

**Why:** John explicitly prioritized completing and testing the technical
mechanism first. The cutover was reversible through a guarded dual-provider
rollback, the existing John/Cillian/Jeronimo acceptance evidence was complete,
and external monitoring was already live. Separating technical validation from
the final governance decision makes that decision evidence-based without
silently authorizing new users.

**Alternatives rejected:** keep ERS dual-provider until item 14 closes; treat
the deployment itself as approval for company-wide enrolment; or retire GitHub
credentials before the rollback window and final governance decision.

**Related:** Spec 018; `docs/ers-entra-access-runbook.md`; private ERS
`docs/ers-deploy-and-operations.md`; ERS Brain
`governance/brain-mcp-fork-signoff.md` item 14.

---

## 2026-09-01 — Separate MCP roles from broad SharePoint manual curation

**Decision:** ERS Brain Reader, Curator, Admin and Owner roles govern access
through MCP and connected AI clients only. Systems & IT SharePoint permissions
separately govern direct Markdown editing through SharePoint, OneDrive and
Obsidian and may remain broader by ERS policy. The hosted Access & Roles page
must make this boundary explicit and must not imply that changing an MCP role
adds or removes SharePoint access.

SharePoint-origin revisions must not be attributed to the Mac sync operator.
Until exact Graph editor passthrough is implemented, they carry an honest
file-plane actor—SharePoint manual edit, editor unresolved—and SharePoint
version history is the exact human-editor audit source.

**Why:** Manual curation is normal company practice, not a privilege bypass.
Trying to force SharePoint ACLs to mirror agent roles would remove a useful
human workflow and confuse two different controls. The existing sync fallback
was nonetheless unacceptable because it confidently named John for edits made
by someone else. Surface-level attribution plus version history preserves
traceability without pretending the sync process observed an identity it did
not observe.

**Alternatives rejected:** restrict SharePoint writers to MCP Curators; grant
MCP write authority to every SharePoint editor; leave the two planes implicit;
continue attributing every file-plane edit to the sync operator; or block wider
rollout until per-file Graph editor lookup is implemented.

**Related:** Spec 018 decision 6; `src/sync/local-revision-actor.ts`;
`docs/ers-entra-access-runbook.md`; SharePoint version history.

---

## 2026-08-28 — Treat the enabled provider set as a live authorization boundary

**Decision:** Every Brain authorization-code exchange, refresh-token exchange
and authenticated MCP request must reject an identity whose provider is not in
the deployment's current `BRAIN_IDENTITY_PROVIDERS` set. An Entra-only ERS
release therefore makes existing GitHub codes, refresh tokens and bearer tokens
inert immediately, even if bounded GitHub grants remain in private Postgres for
the approved rollback window. JEM remains explicitly GitHub-only. Retained
GitHub grants are retired with the ERS credentials after the rollback window;
they do not require a legacy-user administration UI.

**Why:** Blocking only new GitHub redirects is not a complete provider cutover:
a previously issued Brain token can still carry a valid signature, and the
grant ledger deliberately remains live across deployments. Provider mode must
be enforced before grant lookup so the deployment configuration is a real kill
switch and disabled-provider requests cannot reactivate through refresh.

**Alternatives rejected:** rely on access-token expiry; remove only the GitHub
login button and callback; require manual revocation of every GitHub grant at
cutover; delete rollback grants before the rollback window closes; or build a
permanent GitHub-user administration surface for a provider being retired.

**Related:** `src/http/mcp-auth.ts`; `src/oauth/token.ts`;
`docs/ers-entra-access-runbook.md`;
`docs/specs/018-ers-production-identity-and-rollout.md`.

---

## 2026-08-28 — Make Cockpit the normal ERS identity entry without merging trust boundaries

**Decision:** The ERS Cockpit first screen exposes a prominent **Identity &
Access** module, backed by the same ERS-only navigation link, as the normal way
for John to reach Access & Roles. It opens the hosted Entra Owner surface in a
separate tab. The loopback Cockpit still receives no Graph token and proxies no
permission mutation. Direct hosted access remains available to other Owners.
JEM displays neither entry. The hosted page explains the role model and
**Review & reconcile** workflow, and legacy GitHub fallback rows expose no
Entra action.

**Why:** A unified control plane must be discoverable from Cockpit, but placing
delegated Graph mutation inside the loopback maintenance process would weaken
the existing origin, session and deployment boundary. Clear user guidance also
prevents an Owner from treating reconciliation as an automatic repair or
trying to reconcile a principal that Entra does not manage.

**Alternatives rejected:** require operators to remember the hosted URL; move
Graph sessions and mutations into the local Cockpit; hide legacy grants during
the dual-provider canary; rely only on native title tooltips; or let the UI
offer a broken reconciliation action for GitHub principals.

**Related:** `scripts/hosted-cockpit.mjs`; `src/admin/page.ts`;
`docs/hosted-cockpit.md`; `docs/ers-entra-access-runbook.md`;
`docs/specs/018-ers-production-identity-and-rollout.md`.

---

## 2026-08-28 — Reconcile Entra roles from the fixed managed groups

**Decision:** The ERS access-administration surface reads direct membership from
the four allowlisted Brain role groups and maps those member object IDs back to
the private grant ledger. It does not enumerate each target user's directory
memberships. One bounded reconciliation load reads each fixed group once, even
when several grants are displayed. GitHub fallback grants remain visible but
are explicitly outside Graph drift reconciliation.

**Why:** The first live Entra Owner canary proved the certificate-backed admin
login but exposed that `/users/{id}/memberOf` requires a broader delegated read
permission for other users. The already-consented `GroupMember.ReadWrite.All`
permission can read the dedicated groups it manages. Querying that fixed set is
the narrower authority boundary, avoids another tenant-consent request and
keeps reconciliation proportional to four small groups rather than to the
number of users.

**Alternatives rejected:** add `User.Read.All`, `GroupMember.Read.All` or
`Directory.Read.All`; accept `unavailable` drift for non-current users; trust
mutable token group claims; query transitive membership; or make a Graph call
for every grant/group pair.

**Related:** `src/admin/entra-graph.ts`; `src/admin/access-service.ts`;
`docs/ers-entra-access-runbook.md`;
`docs/specs/018-ers-production-identity-and-rollout.md`.

---

## 2026-08-26 — Fail visibly on heartbeat fallback and retire obsolete heartbeat events

**Decision:** A current legacy `sync_heartbeat` event proves local-sync
liveness but is not a healthy long-term observability configuration. If
`brain.sync_heartbeats` is missing, the doctor must return an actionable warning
that names `2026-08-19_001_bounded_sync_observability.sql`; it may not silently
pass through the append-only fallback. Apply and security-check that migration
on every Brain database before deleting legacy heartbeat history. Delete only
profile-matched `sync_heartbeat` rows, in bounded batches, after proving a fresh
current-state row and preserving the non-heartbeat event count.

The JEM migration and security gate passed on 2026-08-26. The active watcher
switched from its final legacy event at 16:49:51 UTC to the current-state row at
16:50:54 UTC without a restart. The guarded cleanup then removed 57,861 JEM and
475,091 ERS legacy heartbeat events; the 1,890 JEM and 1,404 ERS non-heartbeat
events were unchanged. This cleanup is distinct from the earlier removal of
481,170 misrouted JEM-labelled events from the ERS database.

Release `v1.8.2` was then deployed to JEM as Fly release 76. Its health surface
reported version 1.8.2, GitHub-only identity, Postgres/Supabase stores,
metadata-only artifact access and no access-administration route. ERS remained
untouched on version 1.7.3 / Fly release 15. Automatic vacuum completed on both
event tables with zero estimated dead rows; allocated relation space remains
available for PostgreSQL reuse, so no locking `VACUUM FULL` was justified.

**Why:** The bounded-observability code had deployed correctly, but the JEM
database had missed its per-database migration. The compatibility fallback
therefore continued one append per minute and the doctor falsely showed green.
Fallback must preserve availability during rollout without concealing schema
drift indefinitely. Once current-state liveness is proven, retaining hundreds
of thousands of routine heartbeat rows adds IO and storage cost without useful
historical value.

**Alternatives rejected:** keep a green compatibility fallback; disable the
five-second sync loop; retain all heartbeat history; delete rows before proving
the state table; combine cleanup with an automatic migration-time delete; or
upgrade database compute to mask avoidable housekeeping IO.

**Related:** `db/migrations/2026-08-19_001_bounded_sync_observability.sql`;
`scripts/lib/sync-heartbeat.mjs`; `scripts/hosted-doctor.mjs`;
`docs/hosted-cockpit.md`;
`docs/security/hosted-brain-supabase-security-gate.md`.

---

## 2026-08-26 — Bind hosted diagnostics and canaries to one Brain deployment

**Decision:** Every hosted doctor/OAuth-canary process that has a Brain database
URL must fail before network access unless it can prove one explicit deployment tuple:
`BRAIN_ID`, HTTPS `BRAIN_HOSTED_BASE_URL`, and
`BRAIN_EXPECTED_SUPABASE_PROJECT_REF`, with the project ref matching the
Supabase tenant encoded in the database URL. `hosted:doctor` and
`smoke:hosted:oauth` now enforce the same boundary already used by the sync and
source-companion paths. For the normal two-Brain local stack, manual commands
select the exact Brain from the owner-only generated Brain Monitor config with
`BRAIN_MONITOR_CONFIG_FILE`; the selected profile's allowlisted values override
ambient repo `.env.local` values. JEM and ERS still use separate databases,
hosted endpoints, Fly apps, OAuth state and credentials.

The operator template is realm-neutral and requires the expected project ref.
Changing only `BRAIN_ID`, or relying on a default Brain id beside an unrelated
database credential, is not a supported profile switch.

**Why:** The first JEM Spec 018 canary passed the MCP/OAuth behavior checks, but
the smoke and doctor processes inherited a stale repo `.env.local` containing
the ERS database URL while defaulting to the JEM Brain id and endpoint. Hosted
content and OAuth remained isolated, but historical client telemetry was
mislabelled into the ERS operational database: 481,170 JEM-labelled
`brain.sync_events` rows and one JEM heartbeat were removed on 2026-08-26.
An identity label is not a deployment boundary unless it is cryptographically
or structurally tied to the credential it selects.

**Alternatives rejected:** trust `.env.local` plus command-line `BRAIN_ID`;
infer ownership from the hosted URL or Fly app name; silently disable telemetry
on ambiguity; keep separate ad hoc shell files without a shared assertion; or
merge the two Brain databases to make misrouting impossible by convention.

**Related:** `scripts/lib/hosted-runtime-binding.mjs`;
`scripts/hosted-doctor.mjs`; `scripts/smoke-hosted-oauth.mjs`;
`.env.local.example`; `docs/hosted-cockpit.md`;
`docs/ers-entra-access-runbook.md`.

---

## 2026-08-25 — Use Entra and in-app role administration for ERS production

**Decision:** Rollout of ERS Brain beyond the existing John+Cillian pilot
requires single-tenant Microsoft Entra ID authentication. Entra proves the
tenant and person through exact `tid` plus `oid`. Dedicated Entra security
groups mapped to application roles govern workforce roles, while a private
Postgres grant ledger provides immediate Brain enforcement and audit. Email
address, UPN, display name and domain are not authorization. New colleagues
selected by an owner default to `reader`; SharePoint Brain-folder writes are
restricted to named curators so the human file plane cannot bypass MCP roles.
GitHub remains only a bounded pilot/rollback provider and is disabled for ERS
after the Entra canary.

Brain Cockpit will provide the shared control-plane shell, with capabilities
selected by the active owner-isolated profile. John, Cillian and the designated
IT/TDM identity are the initial ERS `owner`s. After TDM performs the one-time
app/group setup and tenant consent, John and Cillian can use the ERS **Access &
Roles** section to search the basic directory and add, change, suspend or revoke
users without recurring TDM intervention. The UI may mutate only fixed
allowlisted role groups through delegated Microsoft Graph permissions in the
signed-in owner's context; it is not a generic Graph client and receives no
app-only/background Graph writer.

JEM remains GitHub-authenticated and single-owner. Its Cockpit profile does not
register or display multi-user role administration. The current local Cockpit
servers remain loopback-only; the shared shell transitions ERS access work to a
hosted, Entra-authenticated ERS route. Sharing navigation and components does
not share sessions, identities, grant records, credentials or Brain data.

The timed restore rehearsal previously required by spec 012 is reclassified as
non-blocking resilience work. Supabase-hosted state plus the SharePoint/OneDrive
mirror and its version history are accepted as adequate rollout redundancy.
The rehearsal remains tracked, and this decision does not claim a tested RTO or
authorize removal of an existing redundancy layer.

**Why:** Corporate identity and permission management are the material risks in
wider access. Stable tenant/object identifiers, application-scoped role groups
and a current private grant ledger fail closed; mutable identity claims and
domain-wide grants do not. A dedicated in-app workflow avoids making every
ordinary joiner/leaver change an IT ticket while preserving Entra as the
workforce authority and an auditable local enforcement path. Aligning
SharePoint writes with the same curator population prevents a stricter agent
path from coexisting with a looser human bypass. A restore drill would improve
assurance but does not materially reduce the immediate identity/authorization
risk given the two current content copies and SharePoint history.

**Alternatives rejected:** GitHub as the workforce login; email-domain or UPN
authorization; an image-baked roster requiring deployment for every access
change; unrestricted tenant self-enrolment; raw/nested group claims; an app-only
Graph writer; per-principal RLS as a prerequisite; enabling every authenticated
colleague as a writer; leaving broad SharePoint writes outside the MCP role
model; bundling the MCP `2026-07-28` transport migration with the identity
cutover; retaining a restore rehearsal as a hard launch gate.

**Related:** `docs/specs/018-ers-production-identity-and-rollout.md`;
`docs/specs/012-ers-mcp-fork.md`; `BACKLOG.md` access-control and recovery
items; ERS Brain `governance/brain-mcp-fork-signoff.md` item 14.

---

## 2026-08-24 — Preflight ingestion and preserve operator-side source custody

**Decision:** Every ingestion begins with the read-only, idempotent
`brain_prepare_ingest` tool. It resolves the selected Brain and returns its
configured categories, file inventory, backend capabilities, and authoritative
completion/verification surface before any content write. Filesystem-backed
Brains retain the existing save/provenance/inbox workflow. Postgres-backed
Brains use the local Monitor/operator workspace for source bytes, provenance
inventory and real inbox cleanup; Fly remains the hosted Brain revision and
source-metadata reader, not a second filesystem authority. Unsupported ingest
mutation calls fail before server-side writes and state that no writes occurred.

**Why:** JEM and ERS hosted tools previously advertised a filesystem workflow
that Fly could not execute. The real backend refusal appeared only after a host
approval prompt, and `brain_ingest_complete` could fail after Brain revisions
had already landed. The hardcoded JEM category examples were also wrong for
ERS, hosted inbox output could not establish real inbox state, and the shared
filesystem guard incorrectly said hosted log append was unavailable even though
`brain_log` already writes through the revision store. A dedicated annotated
preflight gives clients a correct no-write decision surface while preserving
one source authority.

**Alternatives rejected:** create an ephemeral Fly `sources/`/`inbox/` tree
(silent divergence and data loss on replacement); make Postgres artifact text a
new unversioned Markdown authority (conflicts with local canonical content);
upload source bytes through ordinary MCP writes (widens the private artifact
surface); keep only better error text on the mutation tools (still burns an
avoidable approval prompt and permits content writes before capability is
known); copy JEM categories into the ERS runtime (tenant error).

**Related:** `docs/specs/017-hosted-ingestion-preflight.md`;
`src/tools/ingest.ts`; `src/services/ingest.ts`;
`src/services/registry.ts`; `scripts/hosted-cockpit.mjs`.

---

## 2026-08-24 — Session-start nudges are a transport-independent contract

**Decision:** `brain_load_context` must emit its health nudges on every
transport, and the capture queue is one of them. Nudge assembly lives in a pure
`buildContextNudges` fed by explicitly-typed inputs, and every input
distinguishes *measured empty* from *not answerable on this backend*: a
Postgres-backed Brain has no host inbox, so `inboxCount` is `null` and no inbox
nudge is emitted, rather than a count of zero implying an all-clear. An
unreadable `LOG.md` likewise suppresses the lint nudge instead of reporting
"never linted". `test/load-context-nudges.test.mjs` holds the contract.

**Why:** the nudges silently stopped on the hosted path when `36bdcec` rewired
the tool onto the store abstraction — the replacement was written without the
nudge block and the original was left with zero callers. Six docs still asserted
the nudges existed and `docs/conflict-resolution.md` stated it as a live
requirement, so nothing but the running code disagreed, and nothing failed.
The compounding cost was the capture queue: `summarizeCaptureQueue` was correct
but reachable only from an explicit `brain_lint` run, and the only prompt to run
`brain_lint` was the dead lint nudge. The JEM queue consequently reached 13 open
items with 12 stale — both thresholds breached every session, unreported — which
is the workload the 2026-08-24 cockpit decision below was written to clear. That
decision covers the operator-initiated path; this one covers the agent-facing
one, so the queue surfaces without John opening the cockpit first.

**Alternatives rejected:** leave the hosted bootstrap deliberately slim and
update the docs to match (the queue would keep silently refilling); keep the
capture-queue warning exclusive to lint and the cockpit (both require someone to
already suspect a problem); call `scanInbox` and render `0` when it refuses on a
non-filesystem backend (reports an all-clear the backend cannot support);
restore the nudges without tests (this exact block regressed to silence once
already, undetected).

**Related:** `src/services/context-nudges.ts`;
`src/services/active-brain-store.ts`; `src/services/task-intake.ts`;
`test/load-context-nudges.test.mjs`; `docs/conflict-resolution.md`.

---

## 2026-08-24 — Give capture-queue findings a completion workflow

**Decision:** A `TASKS.md` Capture / Triage warning must state that the open
count is the total queue and the stale count is its age-based subset. Cockpit
shows an approval-first, model-neutral LLM handoff as the recommended path and
a manual Obsidian procedure as the alternative. The copied prompt requires a
complete item-by-item disposition table, names the canonical task owners, and
stops before any write. After John approves, inaccessible destinations remain
open with an exact handoff; the workflow ends by re-reading `TASKS.md` and
rerunning lint. Cockpit never transfers, closes, or deletes semantic items
automatically.

**Why:** “13 open, 12 stale” was technically accurate but looked like two
different workloads and did not tell John what action would clear the warning.
This queue can span personal tasks, project backlogs, ERS Asana, and audit
backlogs, so judgement and destination access are required. A ready-to-use
handoff makes the bounded decision executable without asking John to inspect
technical diagnostics or manually reconstruct the routing rules.

**Alternatives rejected:** Show counts without a procedure; ask John to review
all items manually; auto-route by keyword; let an LLM write before presenting
the complete proposal; clear an item by changing its date; mark an inaccessible
transfer complete.

**Related:** `scripts/hosted-cockpit.mjs`; `src/services/task-intake.ts`;
`docs/hosted-cockpit.md`; `docs/specs/reviews/016-acceptance-review.md`;
`docs/brain-content-linking-runbook.md`.

## 2026-08-23 — Keep graph telemetry out of the operator lint queue

**Decision:** Brain lint counts only semantic/structural maintenance findings.
Real unresolved Markdown links and wikilinks remain broken-internal-link
diagnostics owned by the Brain content maintainer. Links from `brain/` to the
reviewed `sources/` archive, absolute or parent-relative machine locators, and
backtick project/file/directory references are classified separately as
external/reference telemetry and never inflate the maintenance total. Cockpit
automatically runs the strict local source-link audit when lint is refreshed,
closes source-boundary references when that audit passes, and keeps all
technical detail collapsed in a maintainer-only panel. Operator warnings are
reserved for safe mechanical fixes and explicitly labelled bounded content
decisions.

**Why:** JEM's 279 edge records mixed valid source navigation, intentional
project locators, stale links and parser false positives into one apparent
manual review task. John could not reasonably adjudicate that queue and should
not have been asked to. Classification establishes the correct ownership while
preserving diagnostic evidence; ignoring inline-code link examples removes a
known false-positive class. The 16 genuine stale links into the retired JEM ERS
mirror were repaired separately rather than hidden by classification.

**Alternatives rejected:** Ask the operator to inspect every edge; suppress all
graph telemetry; treat every backtick locator as a missing Brain node; count
valid `sources/` links as graph failures; auto-rewrite ambiguous external
locators into hyperlinks.

**Related:** `src/services/brain-graph.ts`; `src/services/lint.ts`;
`scripts/hosted-cockpit.mjs`; `scripts/hosted-doctor.mjs`;
`docs/brain-content-linking-runbook.md`.

## 2026-08-23 — Version reviewed Markdown separately from private source bytes

**Decision:** An exact reviewed `.md` source companion is readable hosted
content, not a private-binary download. `brain_read_file(scope="sources")`
returns its complete stored `brain.source_artifact_text` when the requested path
matches that artifact; binary and pointer-only paths continue to return bounded
metadata and never create a signed URL. Companion-only maintenance may create a
hashed `pointer_text` artifact through the target Brain's owner-only Monitor
database profile, retaining the prior active artifact as a snapshot. Private
Storage byte replacement remains a distinct `storage` mode requiring the
explicit admin-only service credential. Ordinary relative Markdown links expose
an adjacent ingested original to local Obsidian/viewer users without making it
public or embedding a laptop absolute path. A matching companion hash is current
only when the versioned text row also exists; pointer-only legacy or interrupted
states must be refreshed.

**Why:** The KRUK acceptance prompt found the correct source but received only a
manifest/opening search excerpt even though the complete reviewed Markdown was
already stored. Requiring a broad Storage key to update or read that text would
collapse the deliberate runtime/admin credential boundary. Treating Postgres
text as its own versioned authority fixes the tool contract honestly while
leaving original binary custody unchanged.

**Alternatives rejected:** Return original binary bytes from hosted MCP; require
the Storage service-role key in normal runtime or Brain Monitor; overwrite an
old artifact-text row in place; call a plain-text excerpt a complete source
read; use machine-specific `file://` links.

**Related:** `src/services/revision-brain-store.ts`;
`src/sources/postgres-source-store.ts`;
`scripts/refresh-source-companions-postgres.mjs`;
`docs/brain-content-linking-runbook.md`.

## 2026-08-23 — Make freshness semantic and lint diagnostics owned

**Decision:** For cadence-controlled Brain content, an explicit `Last reviewed`
date outranks filesystem modification time and a supported declared `Review
cadence` outranks filename-tier defaults. Volatile pages name their review
owner, cadence, event trigger and canonical live authority; the Brain keeps
durable orientation rather than copying live plans. Cockpit separates primary
semantic findings, grouped technical diagnostics and safe mechanical actions.
Each diagnostic class explains status, owner and completion; each mechanical
candidate has an expandable full proposal before selection.

**Why:** Mechanical sync/hyperlink edits were masking semantically stale pages,
including `05_projects.md`, while the old lint surface asked John to “review”
hundreds of mixed graph findings without defining his action. The same surface
truncated the content he was expected to approve. Dates, cadence and ownership
make staleness enforceable; progressive disclosure makes the review gate usable
without turning Cockpit into a general content editor.

**Alternatives rejected:** Use mtime as proof of review; auto-refresh semantic
claims; treat every graph diagnostic as user work; hide review-only diagnostics;
show only truncated mechanical candidates; activate Spec 014 to compensate for
stale content.

**Related:** `docs/jem-brain-freshness-register.md`;
`docs/hosted-cockpit.md`; `src/services/lint.ts`;
`scripts/hosted-cockpit.mjs`.

## 2026-08-22 — Make semantic destinations a separate reviewed content contract

**Decision:** Treat external semantic-destination completeness as independent
from graph reachability and Brain-to-source link integrity. Every declared
entity hub must contain a human-readable `## Canonical destinations` section
that records one of three reviewed states: current official website,
authoritative historical/successor evidence, or no verified public website.
Active Brain content uses ordinary Markdown hyperlinks; source-only domains are
promotion candidates, not automatic relationships. Routing evals may require an
exact Markdown destination and lifecycle marker. JEM is the development pilot;
the complete source-link plus semantic-destination sequence is recorded in a
tenant-neutral runbook for a separately approved ERS replay.

**Why:** The JEM graph and source-link audit were green while the Quanta hub had
no link to Quanta's website, even though the correct URL already existed in a
reviewed source companion. Internal reachability, direct evidence, human
clickability and authoritative external destination are different guarantees
and need different checks. Historical, private and pre-launch entities also
make a universal "official website required" rule both inaccurate and prone to
fabrication.

**Alternatives rejected:** Count any external URL anywhere in a file (allows a
counterparty link to satisfy the entity itself); promote every source-only
domain automatically (invents relevance); require a live homepage for defunct
or private entities (fabricates identity); treat HTTP status as authority
(redirects, bot blocking and outages are ambiguous); activate Spec 014 to solve
the gap (a compiler would only package incomplete content).

**Related:** `docs/brain-content-linking-runbook.md`;
`docs/specs/016-source-links-and-brain-library-pilot.md`;
`src/semantic-destinations/audit.ts`;
`evals/brain-routing/golden.json`.

## 2026-08-22 — Compile source identity and keep content reading separate from Cockpit

**Decision:** Use a versioned `brain.source-reference/v1` manifest as the
canonical compilation input for source companions. Artifact identity records a
provider id and revision, HTTPS locator, content hash, observation time, and a
registered local-root alias plus safe relative path; machine-specific absolute
paths are runtime configuration, not canonical data. The compiler emits
ordinary reciprocal Markdown links for humans and one bounded embedded JSON
manifest for LLM traceability. Brain relationships are reviewed declarations:
the compiler and persistence layer may format and replace a manifest's declared
link set, while the audit may identify thin, distant, broken, or non-clickable
connections, but neither may invent semantic backlinks.

Rendered content belongs in a separate local-only **Brain Library**, not Brain
Cockpit. Cockpit remains the maintenance and health surface. Library is
loopback-only and read-only, renders untrusted Markdown without HTML execution,
keeps local artifact opening disabled by default, and resolves any enabled
local open through registered artifact ids, allowlisted root aliases,
containment checks, and a nonce-protected POST. JEM is the only development
canary; ERS schema, content, deployment, and credentials remain untouched until
a separate rollout decision.

Multi-profile local sync is fail-closed by deployment identity. Each managed
Postgres profile must explicitly bind its database URL to an expected Supabase
project ref; managed sync children do not inherit repo `.env.local`, and the
sync CLI refuses a URL whose project ref differs. This prevents a correctly
named Brain profile from silently operating against another deployment.

This work improves the evidence and navigation plane but does **not** activate
spec 014. The task-context compiler remains deferred until its existing
post-slim measured trigger passes; richer provenance alone is not an activation
signal.

**Why:** Provider web links are portable but do not identify an exact observed
revision; absolute laptop paths are clickable but non-portable and leak machine
layout; code-span references are readable to models but poor human navigation.
The combined contract gives humans click-through navigation and models exact
trace identity without duplicating source bytes or coupling content reading to
the operator dashboard. Declared-only semantics prevent plausible-looking but
unsupported graph edges.

**Alternatives rejected:** Canonical `file://` URLs (machine-specific and
viewer-dependent); Dropbox paths without provider id/revision (weak exact-file
identity); automatic semantic backlink generation (fabricated provenance
risk); a Cockpit content tab (blurs operator and reader responsibilities); a
hosted multi-user viewer during development (premature auth and isolation
surface); activating spec 014 as part of ingestion work (no measured compiler
trigger).

**Related:** `docs/specs/015-compiled-source-ingestion.md`;
`docs/specs/016-source-links-and-brain-library-pilot.md`;
`docs/specs/014-task-context-compiler.md`; `docs/brain-library.md`;
`db/migrations/2026-08-22_001_source_reference_identity.sql`.

## 2026-08-19 — Make pending inbox warnings an explicit ingestion handoff

**Decision:** **Refresh inbox scan** is detection-only and never claims to ingest or clear a file. A pending inbox warning routes the operator to Cockpit Maintenance, where every file states that it is not stuck, explains that clearing requires reviewed ingestion, and provides a filename-specific **Claude ingestion handoff** with a copy action. The handoff directs an interactive Claude session with access to the selected Brain and ingestion-capable tools to load Brain context, follow the Brain's ingestion protocol, preserve source and provenance, update only justified durable content, complete ingestion with the exact `inbox_file`, and verify that `brain_scan_inbox` is clear. If only hosted read tools are available, the handoff directs the session to the documented local ingestion-capable workflow instead of manual deletion.

**Why:** Re-running the scan only proved that the same ERS file was still present, but the prior UI said merely “ingestion requires review.” That made a deliberate review boundary look like a stalled job and gave the operator no executable next step. The scan and the ingestion workflow are different jobs; the Cockpit must make that boundary explicit and hand off enough context to finish safely.

**Alternatives rejected:** Clear the warning when a scan succeeds (the source is still unprocessed); ingest automatically from Cockpit (classification, source authority, provenance, and durable Brain edits require judgement); add a dismiss button (hides an unprocessed source); delete the inbox file after scanning (data loss); require the operator to invent a Claude prompt from documentation (unnecessary surface switching and ambiguity).

**Related:** `scripts/hosted-doctor.mjs`; `scripts/hosted-cockpit.mjs`; `e2e/cockpit.playwright.mjs`; `docs/hosted-cockpit.md`; `docs/specs/010-cockpit-fixes-tab.md`; the 2026-08-19 operator-alarm and Maintenance decisions below.

---

## 2026-08-19 — Separate lint refresh, actionable fixes, and review-only notes

**Decision:** The Cockpit action is named **Refresh lint assessment** and is explicitly detection-only: it refreshes the structured report and clears a stale-lint nudge, but it does not claim to fix current findings. `lint_findings` is an operator warning only while the report contains safe mechanical fixes that can be applied in Maintenance. When findings remain but no automatic fixes are available, the check is `info` with state `review_only`; the findings and grouped graph diagnostics stay visible in Maintenance without changing overall readiness or entering Operator Queue. An explicit lint refresh or mechanical apply requests one fresh doctor run so the Cockpit reflects the new classification immediately instead of waiting for the Monitor-owned cache cycle.

**Why:** A successful ERS lint run left the Cockpit in warning state with five judgement-only findings, 680 grouped graph diagnostics, and zero automatic fixes. Re-running the detector could never clear that condition, so the alarm violated the project's actionability contract and taught the operator that the button was ineffective. Freshness, fixability, and advisory review are different states and must not share one warning treatment.

**Alternatives rejected:** Keep all non-zero lint results as warnings (not resolvable from Cockpit); add a dismiss button (hides regenerated findings without changing their meaning); claim a successful run means the Brain is clean (false); remove review-only findings entirely (loses useful quality evidence); rerun the full doctor on every routine Cockpit refresh (duplicates the Monitor and recreates avoidable observability load).

**Related:** `scripts/lib/doctor-actionability.mjs`; `scripts/hosted-doctor.mjs`; `scripts/hosted-cockpit.mjs`; `test/doctor-actionability.test.mjs`; `test/cockpit-fixes.test.mjs`; `docs/hosted-cockpit.md`; 2026-08-19 operator-alarm and Maintenance decisions below.

---

## 2026-08-19 — Remove Raw Output from the operator cockpit

**Decision:** Remove the **Raw Output** top-level tab from Brain Cockpit. The supported operator interface is Overview, Activity, Latency, Checks, and Maintenance. Exact doctor JSON remains available to developers through the loopback `/api/doctor` endpoint and each profile's `hosted-doctor.out.json` file, but it is not promoted as a permanent user-facing destination.

**Why:** Raw Output was a direct serialization of the same payload already rendered into the other cockpit views. It offered no distinct operator task, exposed implementation structure without interpretation, and made the navigation look less deliberate. Keeping developer diagnostics behind the existing endpoint and file preserves troubleshooting evidence without asking users to interpret internal JSON.

**Alternatives rejected:** Retain the tab as a generic troubleshooting escape hatch (duplicates Checks and shifts interpretation burden to the user); hide it behind an “advanced” toggle (adds state and complexity for a developer-only path already available elsewhere); remove raw diagnostic access entirely (unnecessarily weakens debugging).

**Related:** `scripts/hosted-cockpit.mjs`; `e2e/cockpit.playwright.mjs`; `test/deploy-config.test.mjs`; `docs/hosted-cockpit.md`; `docs/specs/007-brain-cockpit-ux-redesign.md`.

---

## 2026-08-19 — Reserve operator alarms for actionable conditions

**Decision:** Brain Monitor and Cockpit use four check states: `pass`, `info`, `warn`, and `fail`. `warn` and `fail` are reserved for current, meaningful conditions with a defined operator action; only those states can enter Operator Queue or change the overall readiness verdict. Optional or unavailable diagnostics remain visible as `info` and do not raise an alarm. In particular, missing or expired local Fly CLI authentication is `info`: hosted health and sync remain authoritative, Checks explains that the control-plane probe was skipped, and it offers the optional `fly auth login` command. An authenticated Fly result with no passing Machine, or another real control-plane error, remains an actionable warning. The doctor carries an explicit alarm-capable check registry and suppresses any future diagnostic that lacks an action contract. Cockpit no longer invents generic “needs review” or “inspect details” fallback alarms.

**Why:** An alarm without a relevant consequence and concrete next step trains the operator to ignore the monitor. Local Fly CLI login is an optional diagnostic capability, not evidence that the hosted Brain is unhealthy; the independent hosted-health and sync checks already establish service readiness. Condition-derived status also makes manual dismissal unnecessary: fixing the condition and reloading clears the warning, while informational limitations remain honestly visible.

**Alternatives rejected:** Keep missing Fly login as a warning (false alarm); add a dismiss/clear button (hides a regenerating condition without fixing it); hide Fly diagnostics entirely (loses useful Machine/release evidence when the CLI is available); expose Fly authentication inside Cockpit (unnecessary credential-bearing admin surface); retain a generic warning fallback for unknown checks (cannot promise a useful operator response).

**Related:** `scripts/lib/doctor-actionability.mjs`; `scripts/hosted-doctor.mjs`; `scripts/hosted-cockpit.mjs`; `test/doctor-actionability.test.mjs`; `e2e/cockpit.playwright.mjs`; `docs/hosted-cockpit.md`.

---

## 2026-08-19 — Make Cockpit Maintenance the executable lint and inbox surface

**Decision:** Rename the Cockpit **Fixes** tab to **Maintenance** and make it the primary operator surface for detection plus governed repair. **Run lint now** calls the canonical `runLint` implementation, records one narrow `LINT` receipt through the active Brain store, and atomically writes a per-profile `hosted-lint-report.json`. The doctor reads that cache first and reports freshness (`lint_nudge`) separately from current results (`lint_findings`). Each Monitor profile must carry the same explicit `BRAIN_LINT_MODE_OVERRIDES` promotion mode as its hosted deployment; synthesized local registries carry the standard graph roots and rotated-history exemptions so that promotion remains meaningful. Primary lint findings stay individually visible, while high-volume graph edge diagnostics are counted and grouped into one bounded review signal rather than flooding the action surface. The same tab exposes a visibility-only inbox scan and retains per-item application of the safe mechanical task fixes. Mechanical fixes start unchecked, use a standard select-all header checkbox, and remain separate from the **Apply selected** action. Semantic and structural lint findings remain review-required; Inbox files are not ingested, classified, moved, or deleted. An empty mechanical plan must not be presented as a clean Brain. Mechanical apply reruns lint to refresh the cache without duplicating its existing receipt.

**Why:** The previous operator journey detected lint and Inbox warnings in Brain Monitor but required a different client or CLI to rerun the detector, while the misleading Fixes empty state could say the Brain was clean merely because no automatic task edits existed. Keeping detection, current findings, and the narrow repair plan together preserves observability and makes warnings actionable without turning Cockpit into a general editing or admin surface. The report cache also lets routine doctor polling render current findings without rerunning lint or adding database load.

**Security posture:** `POST /api/lint/run` uses the same loopback Host allowlist, per-process nonce, JSON-only content type, and no-CORS posture as `POST /api/fixes/apply`. `GET /api/lint/report`, `GET /api/inbox/scan`, and `GET /api/fixes/plan` are loopback-only reads. Lint runs are explicit and single-flight per Cockpit process; routine refresh stays read-only. This extends, rather than removes, the narrow localhost-write decision from 2026-07-01.

**Alternatives rejected:** Keep warnings detection-only in Cockpit (surface switching remains); run lint on every refresh (unnecessary local/hosted load and write amplification if receipts are recorded); auto-apply all findings (semantic corruption risk); auto-ingest Inbox files (classification and source metadata require judgement); treat an empty mechanical plan as an all-clear result (conflates fixability with lint health).

**Related:** `scripts/hosted-cockpit.mjs`; `scripts/hosted-doctor.mjs`; `scripts/install-brain-menubar-app.mjs`; `src/services/lint.ts`; `test/cockpit-fixes.test.mjs`; `docs/hosted-cockpit.md`; `docs/specs/010-cockpit-fixes-tab.md`; 2026-07-01 localhost write and mechanical lint-fix decisions below.

---

## 2026-08-19 — Bound observability IO with current-state heartbeats and one doctor owner

**Decision:** Keep the five-second local sync loop and five-minute hosted stale-heartbeat threshold, but represent normal sync liveness as one upserted `brain.sync_heartbeats` row per Brain, written at most once per minute. Reserve append-only `brain.sync_events` for real hosted operations, auth events, transitions, and other historical events. Brain Monitor remains the sole automatic doctor owner in the consolidated local stack; Cockpit reloads Monitor's last-good report instead of launching a duplicate doctor. The doctor uses one two-connection pool with five-second connection/query/statement limits, refreshes historical operation telemetry at most every 15 minutes, and retains a manual force-deep path. Monitor terminates a doctor that exceeds 45 seconds and keeps the previous valid report.

**Why:** Pre-production monitoring had become the database's dominant workload: a successful five-second sync cycle appended a new heartbeat event, duplicate Monitor/Cockpit doctors repeatedly scanned the same append-only table, and unbounded doctor processes could overlap or remain stuck. This consumed Supabase Disk IO despite light product use. Liveness is state, not history; coalescing it preserves the one-minute/five-minute detection contract while removing write amplification. Cached deep telemetry and a single doctor owner preserve operator visibility without paying for the same historical scan every browser refresh.

**Alternatives rejected:** Move immediately to a larger Supabase compute package (masks self-inflicted IO and raises recurring cost); slow or disable the sync watcher (degrades local-first freshness); remove monitoring or extend stale thresholds (degrades observability); automatically delete historical telemetry in the migration (unnecessary data loss and a high-IO rollout); introduce a new metrics service or daemon (extra infrastructure for a load created by the existing monitor).

**Related:** `db/migrations/2026-08-19_001_bounded_sync_observability.sql`; `src/sync/postgres-revision-store.ts`; `scripts/hosted-doctor.mjs`; `scripts/hosted-cockpit.mjs`; `scripts/install-brain-menubar-app.mjs`; `docs/hosted-cockpit.md`.

---

## 2026-07-17 — Adopt shallow Brain content graph; defer task-context compiler pending evidence

**Decision:** Adopt a shallow L0/L1/L2 Brain content architecture plus ranked search: a slim `00_loader.md` contract, one-screen `NOW.md`, one directly selected substantive hub and a terminal canonical-source pointer. Replace loader-direct orphan detection with convention-aware graph reachability, remove the `orphan_index` and loader-writing `reviewed_date` auto-fixes, and enforce a provisional combined bootstrap budget of **2,500 tokens per Brain**. After role parsing is hardened deny-by-default, protect both always-loaded files (`00_loader.md` and `NOW.md`) with a fail-closed store-layer `admin`/`owner` write allowlist. Improve and instrument structured search before changing the load interface. The proposed `task`/`max_tokens` context compiler is deferred to trigger-gated spec 014 and defaults to **do not build** unless post-slim evidence demonstrates a material residual routing or follow-up-read gap; if the slim baseline meets the agreed sufficiency target, record the no-build result and archive the stub.

**Why:** Fable 5's independent review confirmed the loader/context problem and endorsed the progressive-disclosure content, lint and role layers, but found the bundled compiler premature and unmeasured. The existing shallow hub graph already resolves most content; the immediate defects are excessive bootstrap content, an edge parser that contradicts the Brains' graph convention, auto-fixes that write structural content, unranked search and fail-open roles. Splitting the compiler prevents a measured, reversible correction from being coupled to a new retrieval subsystem. Named destinations for every evicted loader block, a precise edge grammar, shadow-mode graph lint, instrumented acceptance criteria and a sync-aware rollback make the approved direction operationally testable.

**Alternatives rejected:** A flat comprehensive loader (permanent token tax and multi-user write contention); a deep manual hierarchy (unnecessary hops and extra staleness surfaces for the current corpus); pure search-first retrieval (cannot reliably push authority, policy and safety markers at cold start); and the original bundled shallow-graph-plus-compiler proposal (coupled a justified content fix to an unmeasured subsystem). The shallow core of the hierarchy option and the search improvements are retained. Search-first may be reconsidered if corpus scale measurably degrades hub routing; the compiler may be reconsidered only under spec 014's activation trigger and is killed under its no-gap criterion.

**Related:** `docs/specs/013-brain-context-architecture.md`; `docs/specs/014-task-context-compiler.md`; `docs/specs/reviews/013-review1-architecture.md`; `docs/specs/008-brain-routing-evals.md`; 2026-07-01 lint-apply decision below (fixes A and C superseded); 2026-07-06 Brain Platform Review decision below (distinct schemas preserved).

---

## 2026-07-16 — ERS Brain deployment fork executes through a mandatory private tag-tracking mirror

**Decision:** The ERS Brain migration authorized on 2026-07-13 proceeds now; ELT comments inform the rollout gate beyond the John+Cillian pilot, not whether the migration may begin. This entry amends the 2026-07-06 topology wording: the ERS deployment uses a **mandatory private ERS-org mirror** of the public upstream, tracks **annotated upstream release tags only**, and carries only the ERS config/test/docs overlay. All source development remains upstream and `src/`, `db/`, and `scripts/` never diverge in the mirror.

**Why:** ERS needs custody of its deployment configuration and release inputs without creating a second code line. The private overlay keeps staff identifiers and deployment-specific configuration out of the public upstream, while tag-only intake makes every ERS deployment reviewable and reproducible.

**Alternatives rejected:** The 2026-07-06 optional-mirror wording (insufficient ERS custody); deploying directly from public `main` (unreviewed moving target); a source-code fork (permanent divergence and doubled maintenance); committing the ERS registry or deployment overlay upstream (public disclosure of ERS-specific configuration).

**Related:** 2026-07-06 decision below (D1 migration + D2 topology, amended here); `docs/specs/012-ers-mcp-fork.md`; `docs/savepoints/2026-07-16-ers-fork-execution.md`.

---

## 2026-07-10 — Brain file delete/rename via tombstone revisions + guarded delete-aware sync

**Decision:** Deletion and rename are first-class revision-store operations, not filesystem side effects. A delete appends a **tombstone revision** (`deleted=true`, `content`/`content_sha256` null) that the head points at; a rename is an **atomic** create-new + tombstone-old in one store transaction, carrying `renamedFrom`/`renamedTo` metadata and rewriting inbound `[[wikilinks]]`. Delete ships with `brain_restore_file`. The local sync agent infers a local deletion only behind **three defence-in-depth guards** — folder health (a scan that is empty or missing a structural marker `00_loader.md`/`NOW.md` is treated as unmounted/damaged, never as deletions), a two-scan **debounce**, and a **mass-delete threshold** (`BRAIN_SYNC_MAX_DELETES`, default 5; `BRAIN_SYNC_MAX_DELETE_PCT`, default 10%) — and pull applies hosted tombstones as explicit signals (unlink only a clean local copy, conflict on unsynced edits, never touch a protected file). The old pull-side "resurrect a locally-missing tracked file" branch is removed.

**Why:** The hosted revision store had no delete/rename concept, so local deletions resurrected within ~5s and renames left duplicate stale heads — recurred ≥3× (2026-06-27; the 2026-07-07 `ip_landscape.md` move = registry action A11). Two adversarial reviews (correctness + prior-art) found that a naive "missing file = delete" would tombstone the **whole Brain** on an empty/unmounted OneDrive scan; the guard set is lifted from Syncthing `.stfolder`, Unison `confirmbigdel`, and rsync `--max-delete`. Tombstone-as-revision preserves the append-only/CAS/attribution model (textbook CouchDB `_deleted`). Absence is now owned solely by the guarded push path, which is why pull-side resurrection had to go — it re-created exactly the file push was trying to tombstone.

**Alternatives rejected:** Explicit-signal-only deletion (no inference) — rejected by review 2 because the real incidents were on-disk file removals, not MCP calls, so an explicit-only path would not have caught them. Hard-delete/purge of history — rejected; recoverability requires the tombstone chain. Two-transaction rename — rejected (R1 #4: a mid-rename conflict reproduces the duplicate-head bug).

**Related:** `docs/specs/011-brain-file-delete-rename.md` (+ `reviews/011-review1-correctness.md`, `reviews/011-review2-prior-art.md`); `db/migrations/2026-07-08_001_brain_file_tombstones.sql`; `src/sync/{types,local-sync-agent,report-summary,postgres-,memory-,file-revision-store}.ts`; `src/services/{wikilinks,link-maintenance,brain,brain-store,revision-brain-store}.ts`; `src/tools/update.ts`; `docs/conflict-resolution.md`.

---

## 2026-07-06 — Brain Platform Review: six checkpoint decisions locked (topology, migration, schemas, linking, build-vs-adopt, MD-vs-HTML)

**Decision:** The 2026-07 Brain Platform Review (evidence base: `~/Projects/claude-ops/plans/brain-platform-review-2026-07/` — 86 verified findings, 4 workstream reports, landscape whitepaper v2) closed with John approving all six recommendations on 2026-07-06:

1. **Migration:** ERS team rollout runs on a fresh ERS-owned stack — new ERS Supabase org+project (re-run migrations + security gate), new Fly app in an ERS org, new GitHub OAuth app under ERS-Genomics, ERS-only registry with `default_brain_id: ers-brain` and **no** `GITHUB_ALLOWED_*` env fallback. Data cutover by re-seed from the SharePoint Markdown mirror (archived `pg_dump` + export checkpoint first); the restore rehearsal from `docs/hosted-brain-recovery-and-git-export.md` runs against the *new* project during cutover; `ers-brain` content **and** ERS-related telemetry/OAuth rows are then verifiably deleted from the personal pilot. GitHub stays the IdP at rollout (principals pinned by numeric `provider_user_id`); Entra ID is roadmap.
2. **Topology:** Two single-tenant deployments of the same codebase; the personal `jem-brain-mcp` stack is untouched apart from shrinking its registry back to one brain. Rationale: the runtime binds exactly one revision-store database per process (registry `storage_backend` is ignored by the hosted path), and the compliance test is symmetric — JEM personal data on ERS infra is as unacceptable as ERS data on personal infra. **"Fork" in `OWNERSHIP_AND_LIFECYCLE.md` means deployment fork, not code fork**: one upstream repo, ERS pins tagged releases (optional ERS-Genomics mirror for custody).
3. **Schemas:** Both brain schemas stay; JEM keeps numeric prefixes (stable identifiers, never renumbered), ERS stays prefix-free. The server's only hard filename contracts remain `00_loader.md` + `NOW.md`.
4. **Linking:** Reference integrity becomes lint-enforced — a `dead-wikilink` rule first, then an `external_refs` family (no `/Users/<name>/` paths in knowledge files, SharePoint refs need `sharepoint.com` hrefs via a site-mapping table, bare URLs wrapped); advisory (non-blocking) warnings on the write path.
5. **Build-vs-adopt (memory layer):** Keep building brain-mcp-server; adopt components, never a platform. Standing kill criteria recorded in the review's `research/build-vs-adopt.md`.
6. **Storage/UX:** Markdown stays canonical; live links via native web URLs per reference class now, cockpit content routes + `/r` resolver later.

**Why:** ERS rollout (5–20 trusted users) pulls the Phase 0→1 trigger this doc already defines; the review's audit found the architecture sound but the shared-instance topology impossible to make compliant, and the 2026 market convergence on files-canonical memory (Letta MemFS pivot, Karpathy LLM-wiki, Google OKF) removed the case for adopting a framework.

**Alternatives rejected:** shared instance on either party's infra (fails symmetric compliance; unsupported by per-process store binding); Supabase project transfer to ERS (would hand JEM personal data to ERS); code fork (doubles single-maintainer burden, forecloses productization); adopting Letta/Zep/Mem0/Cognee (wrong shape or lock-in; three forced migrations in 24 months across the adopt path); HTML-first storage (dead on arrival vs. MD-canonical + rendered surfaces); numeric prefixes for ERS / dropping them for JEM (each argued from how tools actually navigate).

**Related:** `~/Projects/claude-ops/plans/brain-platform-review-2026-07/01_target-architecture-and-roadmap.md` (roadmap + success criteria); `reports/audit-platform.md`, `reports/audit-infra-migration.md`, `reports/audit-schemas-content.md`, `reports/gaps-and-unknowns.md` (findings incl. the P0 fixes shipped alongside this entry); `docs/OWNERSHIP_AND_LIFECYCLE.md` (wording update pending per decision 2).

---

## 2026-07-01 — Cockpit gains one localhost write endpoint for per-item fix approval

**Decision:** The Brain Cockpit — previously read-only — gains a **Fixes** tab and two routes on its per-profile loopback server: `GET /api/fixes/plan` (read-only, live per-item plan) and `POST /api/fixes/apply` (the one write endpoint). The tab lists each atomic fix (each orphan, each archived/stamped task, the date bump) with its own checkbox plus an "Approve all" control, and applies only the approved ids. Apply **re-reads current Brain state and recomputes the plan**, so approved ids that no longer match a live candidate are ignored — a stale plan cannot write against changed content. This supersedes the spec-009 menubar modal as the primary approval UX; the menubar button and CLI remain as the no-GUI paths. The fix rules reuse `lint-fix.ts` via an approved-key filter — no duplicated logic.

**Why:** The menubar dropdown + native modal was all-or-nothing and hard to read; per-item approval in the cockpit the operator already has open is materially better, and lets them accept some fixes while skipping others. The cockpit was read-only by default (a conservative posture, not a hard safety boundary), and the endpoint is loopback-only, so a single confirm-gated write route is a defensible, scoped evolution rather than opening a public write surface.

**Security posture (required, all together):** a write endpoint on a loopback server is reachable by other local processes and — via DNS rebinding / CSRF — potentially by a malicious web page. Mitigations: bind `127.0.0.1` only; **Host-header allowlist** (reject any Host that is not a loopback literal — defeats DNS rebinding); a **per-process nonce** (`crypto.randomBytes`) embedded in the served page and required in an `X-Cockpit-Nonce` header (a cross-origin page cannot read it since no CORS headers are ever sent); **JSON-only** content-type (with the custom header this forces a preflight the server never approves); **no `Access-Control-Allow-*` headers, ever**. The plan GET is read-only but gets the same Host allowlist. Covered by `test/cockpit-fixes.test.mjs` (bad nonce → 403, non-loopback Host → 403, non-JSON → 415, valid → applies only approved).

**Alternatives rejected:** keeping the cockpit strictly read-only and applying only via menubar/CLI (loses the per-item UX in the surface the operator actually uses); per-*type* approval (4 checkboxes) instead of per-item (coarser than asked for); auth heavier than the localhost posture (unjustified for a single-operator local tool); applying a client-held plan without re-reading state (would risk writing a stale plan).

**Related:** `docs/specs/010-cockpit-fixes-tab.md`; `scripts/hosted-cockpit.mjs`; `src/services/lint-fix.ts` (approved-key filter + stable ids); `src/services/lint-apply.ts` (`planLintFixes`, `applyLintFixSelection`); `test/cockpit-fixes.test.mjs`; `docs/hosted-cockpit.md`; DECISIONS 2026-07-01 (the spec-009 mechanical fix engine this builds on).

---

## 2026-07-01 — Mechanical `brain_lint` auto-fix: hosted tool + narrow operator write, stamp-forward dating

**Decision:** `brain_lint` gains a `fix` mode (`brain_lint({ fix: true })`, with `dry_run` for preview) that applies four mechanical, non-fabricating fixes through the governed store write path: (A) index orphaned files into the loader, (B) archive Done items older than 30 days into `archive/tasks-done.md`, (C) bump the loader "Last reviewed" date when a change lands, (D) relocate completed `[x]` tasks into Done. Age (for B) is handled **stamp-forward**: undated Done items are tagged with a visible `(done YYYY-MM-DD)` marker (matching the Brain's existing convention) the first time the tool sees them; no line-level history is reconstructed. Old Done items are **archived, not deleted**. The operator surface (Brain Monitor) may expose exactly one **confirm-gated "Apply lint fixes" action that delegates** to this logic (`scripts/brain-lint-fix.mjs` / the hosted tool) — a **narrow, deliberate relaxation** of the cockpit/Monitor read-only invariant. The Monitor still performs no direct Postgres/Storage/file mutation, no conflict resolution, and no admin mutation, and stays local-bound.

**Why:** Retiring the `brain-health-audit` scheduled routine (2026-07-01) removed its mechanical auto-fixes, which had no hosted equivalent — the routine was retired specifically because it re-implemented (and drifted from) `src/services/lint.ts`. Housing the fixes in the server as one canonical implementation, reusing `runLint`, means no routine or surface re-derives the rules. Stamp-forward dating is the deliberate "set the foundation going forward" call for a nascent prototype Brain: reconstructing true completion dates from the revision store would require walking per-file revision history (file-level timestamps only, no line-level blame) for marginal value; tagging items as first-seen is honest, cheap, and store-agnostic. Archiving instead of deleting preserves referable history at near-zero cost. The Monitor button relaxation is scoped tightly so the read-only contract is narrowed, not lifted.

**Alternatives rejected:** Keeping a scheduled routine that re-implements the checks (the drift problem that caused the retirement); a separate `brain_lint_fix` tool (an extra surface where a `fix` flag on the existing detector is enough, and the mutation is still explicit); revision-history/`git log` archaeology to date Done items (cost and store-coupling not justified for a prototype); deleting old Done items (loses referable history); a Monitor button that writes Postgres/files directly (would breach the read-only invariant rather than narrow it).

**Related:** `docs/specs/009-brain-lint-apply-mode.md`; `src/services/lint-fix.ts`; `src/services/lint-apply.ts`; `src/tools/lint.ts`; `scripts/brain-lint-fix.mjs`; `scripts/install-brain-menubar-app.mjs` (Brain Monitor Controls → "Apply Lint Fixes...", confirm-gated dry-run → apply); `docs/hosted-cockpit.md`; [claude-ops/LOG.md](../../claude-ops/LOG.md) 2026-07-01 CLEANUP (routine retirement).

---

## 2026-06-25 — Remove Git from routine Brain operations, retain it only as emergency export/history

**Decision:** Routine Brain operations no longer include manual Git commit/push/merge or GitHub repo backup checks. Hosted MCP, Supabase Postgres, Supabase Storage, local sync, doctor/cockpit, and conflict records are the normal operator surfaces. Git is retained only as an async export, human-readable history, and emergency recovery lane until a later restore rehearsal supports removing it entirely.

**Why:** Hosted Brain now uses the Supabase revision store for both `ai-brain-jem` and the John-only `ers-brain` pilot, with 0 open hosted conflicts in the live connector check. Supabase backup metadata is visible through the CLI, but PITR is not currently enabled and Storage objects are not included in database backups, so Git should leave the daily workflow now without being deleted as emergency fallback.

**Alternatives rejected:** Continuing to require Brain operators to commit/push/merge during normal writes or ingests (reintroduces the old hot-path drift problem); deleting Git backup/history immediately (premature until restore-to-new-project, Storage-object recovery, and local Markdown reseed are rehearsed); treating PITR as active before the project actually reports it enabled.

**Related:** `docs/hosted-brain-recovery-and-git-export.md`; `docs/specs/003-hosted-brain-sync-architecture.md`; `docs/specs/006-brain-sync-architecture-simplification.md`; `docs/ROADMAP.md`.

---

## 2026-06-24 — Use the personal hosted MCP for John-only ERS Brain pilot before ERS production fork

**Decision:** Add `ers-brain` to the existing hosted Brain MCP as a John-only multi-Brain pilot, using the same Fly app and pilot Supabase project for routing, revision sync, source metadata, and private artifact storage. Keep the local ERS Brain checkout as the canonical local-first mirror and fallback. This is not ERS team access and not ERS production; the ERS-owned Supabase/project fork remains required before team or production rollout.

**Why:** The next technical risk is Brain selection and isolation, not organizational tenancy. Proving `brain_id` routing, per-Brain sync state, source manifests, artifact paths, and client ergonomics with John as the sole user is lower risk than combining those concerns with ERS-owned infrastructure, onboarding/offboarding, and multi-user authorization. The ERS Brain remains an ERS content asset; the personal hosted MCP remains a pilot substrate until Phase 1.

**Alternatives rejected:** Forking a dedicated ERS MCP before the multi-Brain contract is proven (too much tenancy machinery before routing risk is retired); keeping ERS on local-only/GitHub-only access until the full ERS production migration (slows the exact hosted-path proof we need); treating the personal pilot Supabase as final ERS infrastructure (explicitly rejected).

**Related:** `config/brain-platform.john-ers-pilot.json`; `db/seeds/2026-06-24_001_bootstrap_ers_brain_pilot.sql`; `docs/ers-brain-hosted-pilot.md`; `docs/OWNERSHIP_AND_LIFECYCLE.md`; `docs/ROADMAP.md`; `docs/hosted-client-cutover.md`.

---

## 2026-06-24 — Record non-secret client identity on auth telemetry; classify stale-connector loops separately

**Decision:** Hosted auth-failure telemetry (`brain.sync_events`, `event_type = 'hosted_mcp_auth'`) now records two **non-secret** OAuth identifiers in `metadata` when derivable: the raw `clientId` and the `grantType`. The cockpit auth summary (`authFailureSummaryFromSyncEventRows`) exposes per-`clientId` and per-`grantType` breakdowns and derives a `connectorState`. A **conservative** `stale_connector` verdict — a single *unregistered* `clientId` looping `unknown_client_id` on a `refresh_token` grant, sustained past a grace window — is downgraded from `fail` to `warn` by both the `hosted_mcp_auth_failures` doctor check (via `effectiveStatus`) and the spec-004 Slack alerter (via `computeStaleConnector` + `decideAuthAlert`), so a benign post-migration zombie connector no longer pages at full severity. Any ambiguity (multi-client, multi-reason, unknown registered set, short burst) keeps full severity. Grace window: `BRAIN_HOSTED_MCP_AUTH_STALE_GRACE_MINUTES` (default 10), shared by doctor and alerter.

**Why:** A frozen/half-deleted ChatGPT connector kept presenting a pre-migration `client_id` on a ~11-minute timer (observed 2026-06-24). The server rejected it correctly, but the failure was unidentifiable (no client identity recorded) and tripped `fail` + Slack pages indefinitely — contradicting the 2026-06-23 decision that the post-migration `invalid_client` wave is expected and self-healing. The rejected `client_id` is the one stable, unique signature, available at `src/oauth/token.ts` and previously discarded. Recording it (and `grantType`) makes the zombie precisely identifiable and lets monitoring tell expected stale-connector noise apart from a real auth incident. The server cannot stop a remote client's retry loop (a `401` is already the spec-correct "give up"); this is an observability/classification fix, not enforcement.

**Alternatives rejected:** Recording a hash of the `client_id` (breaks the join to the `clients` registration store for surface/name resolution, with no benefit — `client_id` is non-secret); capturing `User-Agent`/IP now to identify unregistered clients (deferred to the observability BACKLOG item and gated by the Supabase security review — higher privacy cost, and `client_id` alone classifies the zombie); a broad downgrade whenever `unknown_client_id` dominates (risks masking a real incident — kept conservative); importing the `.mjs` summary classifier into the `src/` alerter (cross-layer dependency that may not ship in the Fly image — instead a small shared-rule helper is duplicated in spirit and pinned by tests on both sides).

**Related:** `docs/specs/005-auth-client-identity-and-stale-connector-classification.md`; `src/oauth/token.ts`; `src/services/auth-telemetry.ts`; `src/services/auth-alert.ts`; `scripts/lib/latency-summary.mjs`; `scripts/hosted-doctor.mjs`; `scripts/hosted-cockpit.mjs`; `docs/security/hosted-brain-supabase-security-gate.md`; `DECISIONS.md` 2026-06-23 (expected post-migration `invalid_client` wave).

---

## 2026-06-23 — Trust ChatGPT's documented MCP connector OAuth callback path by pattern

**Decision:** Accept ChatGPT MCP app OAuth redirect URIs under `https://chatgpt.com/connector/oauth/<callback-id>` by code, plus the documented legacy `https://chatgpt.com/connector_platform_oauth_redirect` callback. Keep the trust narrow: HTTPS only, exact `chatgpt.com` host, no query or fragment, and a single callback-id path segment. Continue to use `MCP_OAUTH_ALLOWED_REDIRECT_URIS` for other exact non-loopback callbacks.

**Why:** ChatGPT creates connector-specific callback IDs, and the previous exact-secret allowlist caused connector registration failures whenever the callback changed. During the 2026-06-23 ChatGPT re-enrollment failure, hosted Postgres had no ChatGPT dynamic-client record and a live DCR probe returned `invalid_redirect_uri` for the documented ChatGPT callback shape. Trusting only that documented callback class removes the per-app secret churn without broadly opening OAuth redirects.

**Alternatives rejected:** Exact per-ChatGPT-callback Fly secrets (too brittle for connector recreation); broad `https://chatgpt.com/*` trust (unnecessarily wide); moving to CIMD/private-key JWT in this hardening slice (valuable later, but larger than needed to restore DCR).

**Related:** `src/oauth/config.ts`; `test/oauth-register.test.mjs`; `docs/hosted-client-cutover.md`; `docs/deploy-fly.md`; OpenAI Apps SDK authentication docs.

---

## 2026-06-23 — Hosted Brain MCP ownership: personal-owned, ERS beta-shared; fork at cutover

**Decision:** The hosted Brain MCP (this repo + Fly app `jem-brain-mcp` + Supabase `brain-platform-pilot`) is a **personal-owned** asset, currently **shared with ERS for beta hardening** with John as the sole user. It is dual-registered in both the personal and ERS asset registers. At full multi-tenant / multi-Brain ERS cutover a **dedicated ERS MCP is forked** (separate Fly.io instance(s), Supabase migrated to ERS control, all other dependencies audited + migrated); the personal MCP/infra stays personal. The JEM Brain and the `mcp__brain__*` connector are personal; the ERS Brain content is a separate ERS asset. Canonical detail: [`docs/OWNERSHIP_AND_LIFECYCLE.md`](OWNERSHIP_AND_LIFECYCLE.md).

**Why:** The personal/ERS boundary for the shared hosted MCP kept needing re-explanation. Locking it once — with a canonical doc as the source of truth — prevents drift and re-litigation, and sets a clear trigger (multi-user and/or multi-Brain need) for the fork.

**Alternatives rejected:** Treating the hosted MCP as ERS-owned now (it is personal-owned; ERS is only beta-using it). Moving the personal asset to ERS at migration instead of forking (the personal MCP stays personal — the ERS service is a separate forked deployment).

**Related:** `docs/OWNERSHIP_AND_LIFECYCLE.md`; `jem-registry/personal-assets.md`; `ers-registry/ers-assets.md`; `BACKLOG.md` (ERS Brain MCP fork item); `docs/ROADMAP.md`.

---

## 2026-06-23 — Surface hosted auth failures and alert to Slack in real time

**Decision:** Add a `hosted_mcp_auth_failures` doctor check (so the Checks tab and overall status reflect `hosted_mcp_auth` rows) and a real-time, server-side Slack alerter that posts from the Fly app when an auth failure is recorded: `warn` (≥ 3 failures / trailing 60m) to `#claude-ops`, `fail` (≥ 10) to the operator DM with `[Action needed]`, with a per-severity cooldown. Alerting is gated on `BRAIN_SLACK_BOT_TOKEN` and posts via Slack `chat.postMessage` (bot identity), not the slack-claude-jembot MCP connector (unreachable from the Fly runtime).

**Why:** Auth telemetry was written and displayed in the cockpit Operation Log but wired into no health check and no notification path — so a persistent OAuth failure could run for hours while the Checks tab stayed green and the operator was never told (observed 2026-06-23). Real-time server-side delivery catches failures 24/7 regardless of whether the operator's Mac is awake; piggybacking on the existing best-effort/non-blocking auth-telemetry write keeps it off the latency-critical path.

**Alternatives rejected:** Scheduled local doctor poll (misses failures while the Mac sleeps); scheduled cloud routine driving the jembot MCP (most moving parts; the interactively-authed MCP may be absent in headless cron runs). A new metrics DB/daemon — rejected; cooldown/dispatch state reuses `brain.sync_events` via a new `hosted_mcp_auth_alert` event type.

**Related:** `docs/specs/004-hosted-auth-failure-alerting.md`; `src/services/auth-alert.ts`; `src/services/slack.ts`; `scripts/hosted-doctor.mjs`; `docs/hosted-cockpit.md`.

---

## 2026-06-23 — Durable OAuth state migration intentionally invalidates pre-existing connector registrations

**Decision:** Record that the 2026-06-22 `Harden hosted OAuth connector state` deploy (`brain.oauth_state` migration, releases v17/v18) intentionally starts the client-registration store empty, which is a one-time forced re-auth of every connector holding a pre-migration `client_id`. The resulting `invalid_client` spike on the `oauth_token` endpoint is an expected, self-healing consequence as connectors re-register via dynamic client registration — not an incident.

**Why:** The migration moved OAuth client/session state into Postgres so a Fly machine replacement can no longer strand cloud-synced clients. The migration file documents that rationale, but the operational side-effect (existing connectors invalidated → expected `invalid_client` wave) was not recorded anywhere, so the spike read as a fresh fire on 2026-06-23 — compounded by `hosted_mcp_auth` telemetry being introduced in the same deploy, giving the errors no pre-deploy baseline. This entry makes the next such spike immediately attributable.

**Alternatives rejected:** Leaving the consequence implicit in the migration header and commit message (what caused the 2026-06-23 confusion); attempting to migrate/preserve old in-memory registrations (unnecessary — dynamic client registration re-establishes them).

**Related:** `db/migrations/2026-06-22_001_durable_oauth_state.sql`; commit `52324c4`; `src/oauth/postgres-state.ts`; the 2026-06-23 `hosted_mcp_auth` analysis.

---

## 2026-06-17 — Verify hosted Brain on Claude personal and ERS accounts

**Decision:** Treat hosted Brain as activated and verified for both the Claude personal Max account and the Claude ERS account, strictly for John's personal use of `ai-brain-jem`.

**Why:** The personal Max and ERS verifications prove the hosted `/mcp` endpoint, GitHub OAuth flow, and revision-backed Brain tools work from Claude's cloud-synced custom connector path across John's account surfaces. The ERS connector is a user-scope path for John to reach his own JEM Brain from that account; it is not an ERS team rollout or a multi-user tenancy milestone.

**Alternatives rejected:** Keeping Claude ERS grouped with unverified Claude accounts; treating ERS account verification as an org-wide/team deployment; reopening the OpenAI/Codex/ChatGPT cutover decisions.

**Related:** `docs/hosted-client-cutover.md`; `docs/ROADMAP.md`; `https://jem-brain-mcp.fly.dev/mcp`.

---

## 2026-06-16 — Verify hosted Brain across OpenAI accounts before Claude rollout

**Decision:** Treat hosted Brain as deployed and verified for OpenAI surfaces after successful Codex verification plus ChatGPT verification in both ERS and personal OpenAI accounts. The next client rollout target is Claude surfaces for both personal and ERS accounts.

**Why:** Cross-account OpenAI verification proves the hosted `/mcp` endpoint, OAuth registration, and revision-backed `brain_sync_status` path work outside the local Codex-only configuration. Recording this as the handoff point keeps the next phase focused on Claude enrollment and verification rather than re-litigating OpenAI readiness.

**Alternatives rejected:** Waiting for Claude before recording OpenAI cutover success; treating one ChatGPT account as enough account-surface proof; moving immediately to cockpit productization without marking Claude as the next client deployment target.

**Related:** `docs/hosted-client-cutover.md`; `docs/ROADMAP.md`; `https://jem-brain-mcp.fly.dev/mcp`.

---

## 2026-06-16 — Make hosted Brain the default Codex connector

**Decision:** Codex now uses hosted Brain MCP as the default `brain` connector, and the previous local stdio connector is retained as `brain-local` for fallback and local filesystem-heavy work. ChatGPT uses the same hosted `/mcp` endpoint through its server-side connector settings.

**Why:** The hosted MCP path passed scripted and real-client rehearsal, and the user explicitly requested full cutover for OpenAI clients. Keeping the local connector under a fallback name preserves the local-first recovery path without leaving Codex's default Brain tool on filesystem mode.

**Alternatives rejected:** Leaving Codex default on local stdio after promotion; removing the local fallback entirely; trying to edit ChatGPT Electron caches instead of using ChatGPT's connector settings; using separate Brain endpoints for Codex and ChatGPT.

**Related:** `~/.codex/config.toml`; `docs/hosted-client-cutover.md`; `https://jem-brain-mcp.fly.dev/mcp`.

---

## 2026-06-16 — Promote hosted Brain MCP as the normal remote JEM path

**Decision:** Hosted `brain-hosted` is promoted as the normal remote MCP path for `ai-brain-jem`, while local stdio `brain` remains configured for fast local work, source-file handling, and recovery.

**Why:** The hosted test drive passed with hosted/local sync parity, OAuth reuse, conflict lifecycle, latency reporting, zero open conflicts, and a fresh local sync loop. A real hosted client shadow rehearsal then passed, and the post-rehearsal cockpit doctor reported hosted health green, 50 hosted files, 0 open conflicts, and fresh sync health. This satisfies the JEM remote-client promotion gate without weakening the local-first contract.

**Alternatives rejected:** Keeping hosted as a smoke-script-only pilot after a successful real-client rehearsal; removing the local stdio connector; making hosted mandatory for local filesystem-heavy work; waiting for multi-Brain or ERS tenancy before using the JEM remote path.

**Related:** `docs/hosted-client-cutover.md`; `docs/ROADMAP.md`; `npm run hosted:test-drive`; `npm run hosted:cockpit`.

---

## 2026-06-16 — Rehearse hosted MCP as a shadow client connector before promotion

**Decision:** Add hosted Brain MCP to Claude/Codex as a separate `brain-hosted` connector for real-client rehearsal before making it the normal remote JEM path, while preserving the local stdio `brain` connector as the default local fallback.

**Why:** The hosted test drive now verifies the server, OAuth smoke, sync parity, conflict lifecycle, and latency, but the final cutover risk is client enrollment and day-to-day ergonomics. A shadow connector lets a real client prove OAuth, reads, writes, cockpit visibility, and local mirror catch-up without removing the trusted local path.

**Alternatives rejected:** Replacing the local `brain` connector immediately after a passing scripted rehearsal; requiring every local Claude/Codex session to use hosted MCP before a real shadow session; leaving hosted usable only through bespoke smoke scripts; removing the local fallback during the JEM pilot.

**Related:** `docs/hosted-client-cutover.md`; `docs/ROADMAP.md`; `docs/deploy-fly.md`; `npm run hosted:test-drive`; `npm run hosted:doctor`.

---

## 2026-06-16 — Automate Brain maintenance and proactively surface required user action

**Decision:** Brain MCP maintenance must be automation-first: routine linting, sync health, hosted health, conflict detection, and stale-state checks should run through tools or scheduled/operator commands, and any issue needing human judgement must be clearly and proactively surfaced to the user with the next required action.

**Why:** The Brain is meant to reduce cognitive and operational load, not create a second system the user must manually babysit. Sync conflicts, lint drift, stale daemon health, and source-ingestion issues are real, but they should be detected automatically and presented as actionable exceptions. Manual work is acceptable only where semantic judgement is required, such as choosing the correct merged Markdown content for a conflict.

**Alternatives rejected:** Requiring users to remember maintenance commands; burying sync/lint failures in logs; silently resolving semantic conflicts; treating hosted Brain operation as an expert-only database/admin workflow; making every routine check a manual user ritual.

**Related:** `docs/ROADMAP.md`; `docs/conflict-resolution.md`; `docs/deploy-fly.md`; `brain_load_context` lint/inbox nudges; `npm run hosted:doctor`.

---

## 2026-06-16 — Stage hosted Brain cutover before ERS multi-tenant buildout

**Decision:** Treat the JEM hosted Brain as a local-first pilot that must become operationally boring before normal remote-client cutover, then build multi-Brain support, ERS-owned Supabase migration, ERS multi-user access, and true multi-tenant product shape in that order.

**Why:** The rebuild has proven the core Supabase-backed sync, conflict, and OAuth paths, but production trust depends on repeatable operator checks, daemon health, conflict resolution guidance, and recovery rehearsal. ERS multi-user and multi-tenant work should build on a proven single-user/multi-Brain contract rather than mixing product tenancy concerns into the remaining JEM pilot hardening.

**Alternatives rejected:** Cutting over hosted MCP immediately because tests pass once; treating hosted cutover as abandoning local Markdown; building ERS multi-tenant machinery before multi-Brain routing and operational recovery are proven; treating John's private Supabase pilot as final ERS production infrastructure.

**Related:** `docs/ROADMAP.md`; `docs/specs/002-local-first-hosted-sync-contract.md`; `docs/specs/003-hosted-brain-sync-architecture.md`.

---

## 2026-06-14 — Remove git hot path from Fly hosted runtime config

**Decision:** The committed Fly runtime config, Docker image, and entrypoint must represent the Supabase-backed hosted Brain runtime, not the retired git working-copy pilot. Fly must not mount a deploy key, install SSH/git only for hosted writes, or enable `BRAIN_AUTO_SYNC`/`BRAIN_AUTO_PUSH` for the Supabase-backed server.

**Why:** Documentation already retired the hosted git hot path, but executable deployment files still preserved it. That mismatch could accidentally redeploy the old architecture with sensitive Brain data and recreate local/hosted drift. Keeping deployment-specific Supabase URLs and credentials in Fly secrets also preserves the future ERS-owned Supabase cutover path.

**Alternatives rejected:** Leaving the old Fly config as a historical artifact; keeping deploy-key support in the image "just in case"; committing the pilot Supabase project URL into `fly.toml`; treating docs as sufficient protection against deploying the wrong runtime.

**Related:** `fly.toml`; `Dockerfile`; `scripts/fly-entrypoint.sh`; `docs/deploy-fly.md`; `docs/specs/003-hosted-brain-sync-architecture.md`.

---

## 2026-06-14 — Keep artifact byte access out of the normal hosted runtime

**Decision:** Normal hosted Brain runtime may use Supabase Storage as the artifact authority while running in `BRAIN_ARTIFACT_BYTE_ACCESS=metadata_only` mode, without a Supabase service-role key. Service-role-backed Storage byte access is restricted to explicit ingestion/admin operations with `BRAIN_ARTIFACT_BYTE_ACCESS=admin`.

**Why:** Hosted source tools currently expose Postgres manifests and extracted text, not original binary bytes. Requiring a broad Storage service key in the public hosted MCP runtime increases blast radius without providing runtime value. Separating metadata/search from byte upload/download lets the runtime use the narrower `brain_runtime` database login while keeping original artifact byte handling behind explicit operator/admin paths.

**Alternatives rejected:** Requiring `BRAIN_SUPABASE_SERVICE_ROLE_KEY` for every hosted runtime process; exposing signed URLs or raw artifact bytes before the download authorization model is designed; treating Supabase Storage object access as equivalent to Postgres metadata access.

**Related:** `docs/security/hosted-brain-supabase-security-gate.md`; `docs/deploy-fly.md`; `src/services/runtime-config.ts`.

---

## 2026-06-14 — Use a dedicated Brain runtime database role

**Decision:** Use a no-login `brain_runtime` Postgres role as the server-side database access boundary for hosted Brain revision/source metadata traffic. Dedicated runtime login roles may inherit `brain_runtime`; browser/client roles (`anon`, `authenticated`, `public`) must not receive Brain schema access.

**Why:** The hosted runtime needs transactional read/write access to private Brain tables while preserving the decision that Brain data is not exposed through Supabase client roles or the public Data API. A dedicated runtime role avoids routine use of the database owner/service-role connection for revision traffic and keeps the future ERS production cutover portable.

**Alternatives rejected:** Continuing to use a privileged database owner connection for all hosted runtime queries; granting `anon`/`authenticated` table access before the end-user access model is designed; using `BYPASSRLS` for the runtime role; putting Brain tables into an exposed schema.

**Related:** `db/migrations/2026-06-14_003_brain_runtime_role.sql`; `docs/security/hosted-brain-supabase-security-gate.md`; `docs/specs/003-hosted-brain-sync-architecture.md`.

---

## 2026-06-14 — Treat Supabase security as a pre-ingestion gate

**Decision:** Before continuing hosted Brain migration work with sensitive data, record and pass a Supabase security gate for the pilot project. The gate requires the `brain` schema to remain private, Brain tables to have RLS enabled with no public/client policies, the artifact bucket to remain private, security advisors to be free of active WARN/ERROR findings, and privileged credentials to stay out of chat, docs, commits, logs, and screenshots.

**Why:** Hosted Brain will contain private Markdown revisions, source provenance, extracted source text, and original artifacts. The main leak risk at this stage is not anonymous database access, but accidentally exposing privileged Supabase credentials or widening schema/API access before the hosted access model is designed.

**Alternatives rejected:** Importing sensitive data before checking grants, RLS, policies, Storage privacy, and advisor output. Treating private bucket status alone as sufficient. Adding broad `anon`/`authenticated` grants early for convenience. Treating the private-org pilot as production security approval for the future ERS-owned project.

**Related:** `docs/security/hosted-brain-supabase-security-gate.md`; `docs/specs/003-hosted-brain-sync-architecture.md`; `db/migrations/2026-06-14_002_harden_hosted_brain_advisors.sql`.

---

## 2026-06-14 — Use a dedicated Supabase project and preserve ERS account portability

**Decision:** Create a new dedicated Supabase project for hosted Brain in John's private Supabase org for the first MCP rebuild/pilot, then migrate to an ERS-owned Supabase project before ERS production cutover. Existing application projects such as Promptalis, Social Creator, Fizbit-DM, or TeachMeIn5 must not host Brain production state.

**Why:** Brain storage will contain private Markdown revisions, source provenance, original artifacts, and future ERS-owned operational data. Starting in John's private org is the fastest controlled pilot path, but ERS production data must be owned by ERS, with billing, access control, audit, and account continuity separated from John's personal/private Supabase account. A dedicated project also keeps migration, backup, RLS, Storage, and lifecycle policies clean.

**Alternatives rejected:** Reusing an existing Supabase app project; hard-coding project refs, org ids, bucket URLs, or account-specific assumptions into the server; treating the private-org pilot as final ERS production infrastructure; using a shared Supabase project for unrelated applications and Brain state.

**Related:** `docs/specs/003-hosted-brain-sync-architecture.md`; prior decision "2026-06-14 — Use Postgres plus Supabase Storage for production hosted Brain state".

---

## 2026-06-14 — Use immutable Supabase Storage object paths for source artifacts

**Decision:** Store Brain source artifacts in a private Supabase Storage bucket named `brain-artifacts` using immutable object paths that include Brain id, source id, artifact kind, content hash, and sanitized original filename. Postgres stores the manifest row and provenance; object uploads default to `upsert=false`.

**Why:** Source artifacts are evidence, not mutable working files. Immutable paths prevent silent overwrites, avoid stale CDN/cache behavior, make duplicate detection checksum-driven, and keep the Postgres revision path focused on Markdown state and metadata. This also works for large/binary inputs while allowing SharePoint/OneDrive pointers where those systems remain canonical.

**Alternatives rejected:** Mutable object names such as `latest.pdf`; using Storage as the source of truth for curated Markdown revisions; storing binary content directly in Postgres; making the artifact bucket public.

**Related:** `docs/specs/003-hosted-brain-sync-architecture.md`; `db/migrations/2026-06-14_001_hosted_brain_postgres.sql`.

---

## 2026-06-14 — Use Postgres plus Supabase Storage for production hosted Brain state

**Decision:** Use Postgres as the production `RevisionStore` and metadata database, with Supabase Storage private buckets for original binary/source artifacts. Curated Markdown revisions, sync cursors, conflicts, source provenance, extracted text, and future semantic chunks live in Postgres; PDFs, DOCX files, images, audio, and other original binaries live in object storage with Postgres manifest rows.

**Why:** Brain file revisions need transactional compare-and-swap writes, conflict tracking, audit metadata, cursors, and future RLS/pgvector support. Original source artifacts need blob/object semantics, retention metadata, checksums, and private access control without bloating database backups or mixing binary storage into the hot revision path. Supabase is a good fit because it provides managed Postgres plus integrated private Storage, while still leaving room for self-hosting or a Mac mini Postgres later.

**Alternatives rejected:** Storing original binaries as Postgres `bytea` except for tiny test fixtures. Using Supabase Storage as the authority for Markdown revisions. Treating SharePoint/OneDrive as the universal platform store; it remains an ERS collaboration/canonical-source adapter where appropriate, not the core Brain revision engine. Continuing with file-backed JSON beyond local harness tests.

**Related:** `docs/specs/003-hosted-brain-sync-architecture.md`; prior decision "2026-06-14 — Rebuild hosted Brain around replicated revisions, not git hot path".

---

## 2026-06-14 — Rebuild hosted Brain around replicated revisions, not git hot path

**Decision:** Rebuild hosted Brain sync around a hosted revision store plus local sync agent, with local Markdown preserved as a first-class editing surface and git demoted to async backup/export/history rather than live sync transport.

**Why:** The Fly/git pilot made remote MCP reachable but failed the local-first product contract: hosted writes did not automatically update the local Markdown Brain, local edits had no automatic hosted propagation path, and git push/pull semantics created drift and latency risk. A revision store with compare-and-swap writes, local sync cursors, and explicit conflicts directly addresses the required hosted-to-local, local-to-hosted, dirty-file block, and latency-instrumented acceptance tests.

**Alternatives rejected:** Continuing to patch the Fly hosted working copy as the default architecture. Treating GitHub as the live sync fabric because it already provides backup/history. Making local Markdown a stale export of a cloud-only Brain. Re-enabling `brain-hosted` as an active Codex connector before the sync contract passes.

**Related:** `docs/specs/003-hosted-brain-sync-architecture.md`; `docs/specs/002-local-first-hosted-sync-contract.md`; prior decision "2026-06-14 — Revert Codex to local Brain MCP while hosted is rebuilt".

---

## 2026-06-14 — Revert Codex to local Brain MCP while hosted is rebuilt

**Decision:** Remove the experimental `brain-hosted` MCP registration from Codex and keep the existing local stdio `brain` MCP as the active/default Brain path while the hosted architecture is rebuilt against the local-first sync contract.

**Why:** The hosted pilot introduced regressions against the actual working baseline: higher latency, hosted writes that did not automatically update the local Markdown working surface, and an unclear path for local edits to sync back to hosted clients. Remote/mobile access remains required, but it cannot come at the cost of the current local MCP behavior.

**Alternatives rejected:** Continuing to use hosted MCP as the default while fixing sync later. Treating Fly/GitHub availability as sufficient proof of Brain platform success. Removing the hosted work entirely; it remains a useful pilot and deployment reference, but not the load-bearing connector.

**Related:** `docs/specs/002-local-first-hosted-sync-contract.md`; prior decision "2026-06-14 — Put git-backed hosted Brain architecture under review".

---

## 2026-06-14 — Put git-backed hosted Brain architecture under review

**Decision:** Do not treat the Fly + git working-copy pilot as the settled architecture. Further hosted Brain work must satisfy the local-first hosted sync contract before it is considered successful, and git's role must be re-derived from requirements rather than inherited from the local-only backup workflow.

**Why:** The pilot proved hosted OAuth/MCP reachability and hosted auto-commit/push, but exposed a product regression: remote writes did not automatically update John's primary local Markdown working surface, and local edits did not have a defined path back to the hosted server. GitHub was originally a backup/versioning layer; using it as live sync requires an explicit decision and complete bidirectional verification.

**Alternatives rejected:** Continuing to patch around local drift without revisiting storage/sync architecture. Treating GitHub as the hot path simply because it was already present. Blocking all hosted progress indefinitely; the interim host remains useful if it can meet the sync contract and stay portable to the future Mac mini.

**Related:** `docs/specs/002-local-first-hosted-sync-contract.md`; prior decision "2026-06-13 — Pilot hosted Brain on Fly with filesystem git storage".

---

## 2026-06-13 — Pilot hosted Brain on Fly with filesystem git storage

**Decision:** Use Fly.io plus a persistent volume as the first hosted Brain MCP runtime, preserving the current Markdown filesystem and git working-copy model.

**Why:** The current server edits Markdown files in a real git checkout and relies on commit/push behavior, so a Node runtime with durable filesystem state is the fastest low-regression path to remote MCP access. This requires a repo-scoped deploy key on the host; revisit whether a cloud database/content-store backend would provide a better long-term security and operations model after the hosted pilot proves the product flow.

**Alternatives rejected:** Cloudflare Workers + D1/KV as the first host because the Brain needs filesystem git operations in Phase 2. Cloud database as source of truth deferred because it would change the storage model and local Markdown/git workflows.

**Related:** `docs/specs/001-brain-platform-phase-1-2.md`; `BACKLOG.md` item "Revisit Brain Platform storage architecture after hosted Fly pilot".

---

<!-- Template for a new entry. Copy-paste, fill in, leave the divider. -->

<!--
## YYYY-MM-DD — <Short title of the decision>

**Decision:** <One sentence — what was locked in.>

**Why:** <The constraint, insight, or trade-off that drove it. The reasoning that future-you needs to evaluate whether this still applies.>

**Alternatives rejected:** <What else was on the table. One line each.>

**Related:** <Spec NNN, PR link, audit reference, or the conversation that produced it.>

---
-->

## 2026-09-11 — Monitoring follows current Brain roles

Approved colleague monitoring uses existing sign-in and a separate browser session with current grants checked for every response. Readers/Curators receive basic status; Admins/Owners receive sanitized aggregates. Local inbox and manual filesystem authority remain independent and unobserved by the hosted page. No database credentials are distributed to viewers. [Contract and limits](hosted-monitoring.md).

The private release overlay may retain its root backlog and the exact `docs/reviews/production-acceptance-evidence.json` report as documentation, in addition to existing allowed docs/config paths. This preserves deployment-specific acceptance evidence without permitting changes to shared source, scripts, database schema, dependencies or arbitrary JSON. The guarded release tests enforce that boundary.

## 2026-09-11 — Resumable ingestion preserves bytes and exact approval

Approved local ingestion uses explicit stable source identity and immutable verified originals. A durable fenced job records each recoverable stage; every approved Brain revision, source metadata update and completion receipt commits atomically. Review includes exact previous/proposed bytes and revision preconditions. A stale target clears approval and requires new review; it never automatically rebases a write. Manual inbox custody and MCP permissions remain independent. Graph automation and permission expansion are later decisions. [Implementation and limits](local-source-ingestion.md).

## 2026-10-04 — Separate anonymous rejection visibility from credential readiness

Reason-aware auth reporting (v1.12.5): only `missing_bearer` events are classified as anonymous rejections. They remain in the original telemetry and Auth panel; below the existing fail-count threshold they are informational, and at that threshold (default 10/60m) they produce an anonymous-activity warning/channel review, never a credential-failure DM. Caller origin remains unknown. Other/unknown/incomplete reason evidence counts conservatively toward credential/authentication rejection thresholds (default warn 3, fail 10), independently of anonymous counts. Both Slack and Doctor use the same pure classifier. Slack includes the exact runtime Brain id. Successful dispatch metadata v2 adds category and last observed category-event timestamp, with owner-scoped durable dedup; legacy dispatches are interpreted without rewriting them. After the existing 30m cooldown, continued incidents notify only for a newly observed reason or at least doubled count with a new event; a cleared-window new incident may notify again. Credential warn-to-fail escalation remains immediate. Failed sends do not consume the dedup state. No auth enforcement, secrets, network-identifier collection, watcher or access change is included.

Rejected alternatives: muting auth alerts, reconnecting healthy clients, suppressing/erasing security telemetry, treating missing headers as rejected credentials, and adding caller IP/User-Agent collection without its separate security review. Existing per-runtime notifier and Monitor remain the only owners; no new poller.
