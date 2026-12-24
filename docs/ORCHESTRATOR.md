# Brain knowledge architecture

These rules govern the maintainer's knowledge architecture work. They confer no authority over any deployment. Resolve paths from the main checkout with `git rev-parse --show-toplevel`. Use the absolute paths in the private operator settings in `runs/SETTINGS.md` on that machine. Other checkouts have no role authority.

## Delivery

Use [Orchestrated Sessions](https://github.com/JEM-Fizbit/ai-knowledge/blob/main/protocols/ORCHESTRATED_SESSIONS.md) and the `orchestrator-handover` skill. On every turn check the private parent marker under `runs/orchestrator.json` and the companion status before acting. Only the confirmed parent starts delivery sessions and updates this work's shared decisions, contract, backlog and savepoint in `runs/NOW.md`. Read its current pickup first. No scheduled loop.

Give each delegated task a separate session and isolate overlapping edits. Reserve temporary agents for bounded work the parent can verify and close that turn. Verify outcomes against original evidence before relying on them. Other work in this checkout retains its own scope and owners.

## Independent review

Follow [Companion Auditor](https://github.com/JEM-Fizbit/ai-knowledge/blob/main/protocols/COMPANION_AUDITOR.md). The separate confirmed auditor challenges original evidence, reconciles changes since the last checkpoint and alone records and closes findings after retest. Request separate reviews of method, evidence and recommendation. Preserve dissent and report it to the owner. Appointment alone grants no clearance. Existing approval and release gates still apply.

Keep the auditor outside delivery, handovers of delivery work and child cleanup. Rotate either role separately only at the owner's request. Suggest a fresh parent after 24 hours or lost context. Auditor authority expires 24 hours after confirmation. Hold affected decisions on expiry, disputed identity, missing history or changed evidence. Keep the ledger, receipts, identities, briefs and evidence private.
