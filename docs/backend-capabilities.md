# Endpoint capabilities and reviewed writes

**Status:** implemented in v1.9.0; deployment acceptance is tracked in spec 020.
**Date:** 2026-09-10


## Spec 023 write admission

Policy and authority are separate. Capability manifest v2 adds each operation's
policy reason and same-domain route. The deployment may supply a registry
`write_policy`, or `BRAIN_WRITE_POLICY_CONFIG` naming a deployment-owned
`{version:1, brains:[{id,write_policy}]}` JSON file outside served Markdown.
`BRAIN_REQUIRED_WRITE_POLICY` lists enrolled Brain IDs; an absent/invalid
required policy refuses writes rather than silently reverting to legacy intake.
Generic unconfigured deployments report legacy compatibility explicitly.

JEM's policy retires both capture aliases and protects `TASKS.md` and
`capture-queue.md` (case/NFKC canonicalised) across all update modes, imports,
restore, rename and sync. New active records are compared as complete blocks,
including adjacent/nested records and duplicate multiplicity. Historical
Transferred/closed rows remain readable and can receive narrow sourced pointer
corrections. Arbitrary prose disguised as history still needs agent judgement;
this is not a universal semantic classifier.

A normal factual correction requires no new human approval:

```json
{
  "brain_id": "selected-brain",
  "filename": "CONTEXT.md",
  "mode": "replace",
  "expected_revision": "revision-from-reviewed-read",
  "content": "The selected durable correction.",
  "write_context": {
    "operation_id": "one-stable-operation-id",
    "kind": "source_backed",
    "reason": "Correct the canonical project link from its owner document.",
    "evidence": [{
      "brain_id": "selected-brain",
      "reference": "PROJECT.md",
      "observed_at": "2026-10-22T12:00:00Z",
      "method": "hosted_source",
      "verification": "agent_observed",
      "revision": "revision-from-source-read",
      "excerpt": "The exact supporting passage."
    }]
  }
}
```

`hosted_source` rechecks current same-Brain revision/hash and passage under the
write transaction. Connector/local reads carry their observed provider revision
or SHA-256 and a bounded passage; the server labels them agent-observed rather
than independently retrieved. Direct instructions use `user_directed` with
`method:user_instruction` and the actual instruction reference/passage.
None of these labels grants wider authority or proves semantic entailment.
Do not ingest a whole document merely to correct one fact.

Existing reviewed ingestion, deterministic lint/link maintenance, explicit
restore and reviewed conflict resolution retain their own gates. Their internal
workflow identity cannot be supplied through request JSON. The queue fence
always applies, including those workflows.

ERS-style `brain_scoped` TASKS writes additionally require
`write_context.maintenance: {kind,brain_target}`, with `kind` one of
`content_gap`, `source_ingestion`, `link_repair`, `lint_finding`, and
evidence referencing the existing same-Brain target. The capture tools also
require `scope:brain_maintenance` and matching `brain_target`. A scope label
does not prove that an operational task is Brain maintenance; the writing agent
must route general work to Capture/Asana/project home.

Automatic corrections publish their bounded LOG index and private evidence as
one Postgres transaction. Audit failure rolls back the correction. Exact replay
returns the original revision/receipt, even after later edits, without another
log. Applied and read-back verification states remain distinct. Unread logs do
not block the next update. `brain_read_change({brain_id,revision_id})` and the
authenticated `/monitor/changes/:revisionId?brain_id=...` page expose exact
before/after text, evidence and actual verification status. Every page request
rechecks the current Brain role. No new approval inbox or notification exists.

Generic updates cannot rewrite LOG; use the bounded brain_log receipt workflow. Automatic knowledge corrections already log themselves. JOURNAL appends preserve historical bytes; existing rotation/curation workflows retain their gates.

New free-text log receipts are limited to 2,000 characters by the enrolled
profiles; full diffs/evidence stay in revision history. This is a receipt limit,
not a blanket knowledge/source length limit. Historical logs are preserved.
Filesystem mode uses a private fsynced intent journal and existing recoverable
CAS publication; interruption reports applied-but-incomplete recovery truthfully
and never replays over later content. It does not claim a database-style
multi-file transaction.

Filesystem correction journals are also consumed by sync when their before/result hashes match the tracked base. Recognised generated log receipts are reconciled only after the hosted operation is acknowledged; any extra manual LOG content remains local and held. This produces one hosted index entry without deleting local evidence.

For local sync, place matching context beside the configured state file:
`<stateFile>.write-context.json`, keyed by filename:

```json
{
  "CONTEXT.md": {
    "base_revision": "reviewed-hosted-revision",
    "result_hash": "sha256-of-complete-result",
    "context": {"operation_id":"same-operation-id","kind":"source_backed","reason":"...","evidence":[]}
  }
}
```

The illustrative empty evidence list must be replaced with actual evidence.
Public schemas reject caller-supplied internal workflow/hash fields. Held edits
retain local bytes and their tracked base, survive a changed hosted head, and
do not become ordinary conflicts. Unrelated edits continue. The health file,
Doctor and Monitor distinguish admission holds from a broken sync process.
A refusal provides a route; it does not create Capture custody or a receipt.
Use the actual same-domain Capture/project tool and verify its filing receipt.

## Direct session source ingestion (spec 026)

The session working with the user or within authorised operational context is a
primary Brain writer. Capture is optional for deferred or blocked work; it is
never required merely because the destination is Brain. Use the existing
`brain_update_file` lane for narrow sourced corrections. For a selected new source,
discover `brain_source_prepare`, `brain_source_review`, `brain_source_apply` and
`brain_source_status` support. Enabled deployments retain originals in private
Storage and use the existing durable ingestion jobs; no Mac is required.
Source prepare supports bounded UTF-8 text directly and a scoped binary upload.
The session inspects exact before/after and applies its digest within existing
authority, with no extra per-fact human approval. Status distinguishes reserved,
original verified, review and complete. Verify exact source/Brain read-back.
Local inbox access/cleanup and legacy filesystem ingest tools remain separate.

[Limits, security activation and rollout](specs/026-direct-session-source-ingestion.md).
This lane defaults off until each owner approves its private Storage activation.

## Select a workflow before approval

Call `brain_describe({brain_id})`. Its structured response contains `capabilities.version = 2`, per-operation support, execution surface, custody, effects, role requirement and preconditions. `variants` distinguishes ingestion analysis from source-path execution and lint inspection from apply. `brain_prepare_ingest` uses the same resolver for its read-only workflow advice. Actual handlers recheck support and authority when called.

| Operation | Filesystem endpoint | Hosted revision endpoint |
|---|---|---|
| Inbox scan and related nudge | Read the configured operator inbox; report a measured count or failed scan | Unsupported on this endpoint; local inbox remains unobserved |
| Semantic search / index | Unsupported (`revision_store_required`); use `brain_search` | pgvector index when the deployment enables it (spec 027); otherwise `semantic_index_not_enabled` |
| Ingest analysis | Read-only analysis | Read-only analysis |
| Ingest source path / complete | Configured local source workflow | Legacy filesystem tools unsupported; prefer the enabled direct session lane, otherwise the operator workflow |
| Conflict resolution / restore | Requires a revision provider | Revision-backed operation |

Support does not grant permission. Role authorization does not prove support. Approval remains the host client's decision, and discovery cannot suppress its prompts. Neither governs a person's independent Finder, editor, SharePoint or filesystem access. Local inbox custody was settled by spec 017. The existing Monitor scans it; another watcher or repeated permanent warning is not needed.

`brain_load_context` exposes inbox observation state independently from capability. An unsupported or failed scan is never count zero. Supported scans include count and observation time; permanent unsupported checks do not emit a text warning every session. Unsupported execution returns `isError` plus a structured reason and workflow pointer before mutation.

Where a hosted deployment enables semantic retrieval (spec 027), the hosted process keeps the derived pgvector index current in the background; writes never wait on it. `brain_semantic_index` is an explicit owner-only reconcile (a derived-index write) and `brain_semantic_search` reads the index. `brain_search` fuses semantic matches into keyword results and, if the embedding provider fails, returns keyword results with a visible notice. Disabled deployments refuse both semantic tools with `semantic_index_not_enabled` before any write.

## Guidance in text and structured responses

Some clients read only one representation. Generate each instruction once and
include it in both. For new structured responses, check the raw tool result in
[the HTTP tests](../test/revision-mcp.test.mjs) before updating the reviewed
producer list. Include every text block and test any branch that changes the advice.

A successful filesystem `brain_scan_inbox` returns `observation`, `files` and
`instructions`. An observed empty inbox includes the drop location. A populated
inbox includes the processing steps without repeating the file table. A failed
or unsupported scan gives no empty-inbox advice.

For `brain_prepare_ingest`, `structuredContent.preflight_notice` confirms that the
check made no writes and needs no content approval. This applies only to the
check. Any later write still requires its own authority and preconditions.

### Preflight response parity (v1.11.1)

`brain_prepare_ingest.structuredContent` retains `capabilities` and `source_categories` and adds `files` (sorted Brain filenames), `file_count`, `authoritative_workflow` and `instructions`. The workflow and instructions are the same strings included in the text response, generated from the same read-only inventory. Both response consumers receive the completion/verification guidance; filenames are not source bodies or a local-inbox observation. Hosted source custody uses the operator workflow unless direct session ingestion is explicitly enabled; discover its separate capability. The input schema and role/revision requirements are unchanged.

## Preserve the review boundary

A Brain-scope `brain_read_file` response now supplies `revision_id`, `content_sha256` and `content` in `structuredContent`, with the revision/hash also visible in the text response. Source-scope reads retain their source-content format.

```text
brain_update_file({brain_id, filename, mode: "replace", content, expected_revision: "<revision_id from the reviewed read>"})
brain_update_file({brain_id, filename, mode: "replace", content, expected_revision: "new"})
brain_resolve_conflict({brain_id, conflict_id, content, expected_revision: "<reviewed hosted revision_id>"})
```

The server compares the supplied revision with the current head, then enforces the same base in its transaction. If another writer wins, it refuses without replacing that content or closing the reviewed conflict. Read again and reconsider the proposed content. Fetching a new token and replaying an old replacement automatically defeats the review boundary and is prohibited. Append and exact-text patch retain their own execution checks.

On a filesystem endpoint the read token is a content hash. Local replacement retains the displaced inode, so an editor's late save remains recoverable even after an installation succeeds. The sync agent surfaces retained late writes as conflicts and doctor warnings; see [conflict resolution](conflict-resolution.md).

## Checking answers and tracing corrections · v1.20.0

The context response gives the session a selective verification rule. A clear
answer from the right source needs no extra query. When a result is clipped,
read the passage. For consequential claims check conditions and later changes.
The server never automatically sends a follow-up to an embedding provider.
Turn a recurring failure into a fictional regression with expected evidence,
abstention or destination. Keep private questions and excerpts out of fixtures.

During an authorised revision, use a short, unique lowercase ID for an important
claim. Put markers on the same line as the statement. Repeat the dependency
marker for each prerequisite. Keep the evidence link, version, precise passage,
independent origin and limitations in the prose.

    Decision [claim:room-vote] Board authorised 23 seats for May only (signed minutes v1, §2, conditional on inspection).
    Inference [claim:minimum] [uses:room-vote] A minimum of 20 could be met if inspection passes.
    Inference [claim:booking] [uses:minimum] Provisional booking remains feasible.

If revised minutes allow 17 seats, compare the controlling passages and pass
`changed: ["room-vote"]` to `brain_trace_claims` with `filenames` listing the
relevant Brain Markdown files. It returns the three review locations and file
revisions. It follows explicit links through cycles once. Any line containing
these markers, including in examples or code, is reserved for trace records.
Use one definition per ID. A missing referenced ID is reported separately.

The reader selects up to 20 files (2 MiB total), 50 starting IDs and up to 500
records with 30 references per record. Narrow oversized results. Check revisions
again before editing. This is a scoped read. Unmarked facts and omitted files
are invisible. Search the subject separately. A copy does not add independent
support. A withdrawal cannot imply approval. Resolve disputed decisions with
their owner. The tool makes no writes or automatic truth judgments.

## Selected HTML · v1.20.0

Use the normal authorised source preparation, review and apply sequence.
For an inline UTF-8 .html original up to 256 KiB, supply the exact text, URL
and observation time in the original's manifest as applicable. Record redirects
and the final URL in the provenance note. Verified preparation can return a
disposable Defuddle preview. The extractor has no network permission and
does not run page scripts. Scripts in original tables remain untrusted text.
Treat metadata as tentative. Check dates, attribution, qualifications and
corrections against the original. Check every material table against the
original header assignments, including IDs, spans and footnotes.

For a larger selected page up to 1 MiB, after building, run
`node scripts/preview-html.mjs < selected.html` privately. It emits JSON on
stdout. Compare original_sha256 with the original you upload. Keep the page URL
in the manifest, as the standalone preview uses a placeholder origin. Do not
rely on relative links in that preview. Use the existing scoped upload route for
the unchanged file. Inspect the original directly on timeout, oversized output,
busy extractor, unsupported encoding or any uncertainty. Only reviewed Markdown
belongs in the companion. Previewing grants no authority to ingest, publish,
follow links or change existing knowledge.

### Historical receipts and current claims · v1.20.1

Claim tracing skips LOG.md, JOURNAL.md, their monthly rotations and the
archive/ tree before reading them. The response lists these in
`excluded_history`. A history-only request is an error. Receipts and journal
entries may quote outdated markers. Keep the originals for audit. Explicitly
selected working files remain available for comparisons.

Use a same-line comment such as `<!-- [claim:booking] [uses:minimum] -->`
before trailing spaces or the last table separator. Keep IDs stable across
revisions. The Library hides these comments without enabling raw HTML.
Plain text clients may show them. The caller still supplies the affected IDs
and relevant current files. Missing links require a separate subject check.
