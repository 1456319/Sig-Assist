# Full-auto recovery and incident accounting

Design draft • @astra-6-3-latest • baseline `417c9f2`. No new action authorization. Slice 0 replays synthetic inputs only. The technician owns final Next/sign-off.

## What a restart may do

A UI call and a disk write cannot commit atomically. Never promise exactly-once execution. An unresolved attempt is evidence to reconcile, not work to replay.

1. Bind the selected Framework process/window, wizard or draft scope, order alias, generation, step and one control. Re-read order identity, expected prior value or caption, ownership, enabled/visible state and modal state immediately before dispatch. A stale binding invalidates the plan. Do not identify by PON alone.
2. Persist a unique attempt ID and intent **before** crossing the native action boundary. If persistence fails, do not dispatch. For a multi-field transfer, track each field separately under a parent ID: a later failure cannot erase earlier changes. Skip identical values without claiming a write.
3. On explicit pre-call rejection record `NOT_INVOKED`. Once dispatch may have occurred, a timeout, disconnect, partial read, or stale response cannot establish non-execution. For a known intent without a durable outcome, preserve its attempt ID and record `INVOKED_UNVERIFIED`. A late completion belongs only to its original attempt and must not mutate another session.
4. `VERIFIED` requires fresh, unambiguous, same-order evidence of the exact field value or authorized successor. Page detection alone is insufficient. This verifies the step, not a save. Recheck the complete draft before `ready_for_review`.
5. Record `HUMAN_TAKEOVER` as a separate disposition **alongside** the last execution evidence. It does not resolve an uncertain write. Preserve technician changes; invalidate dependent proposals. Never automatically repeat an uncertain invocation, even if the old page remains visible.
6. On restart inspect outstanding intents across prior sessions. Unknown association, unreadable attempt history or an outstanding action on the current draft requires reconciliation. Resume another order only after clean queue read-back, no pending modal or unresolved prior draft, verified carry-over fields including batch, and fresh order binding. Never use refusal, dismissal or save as a reset.

If an expected attempt record is missing or unreadable, quarantine the affected draft across restarts until reconciliation. Persist a separate incident with its own incident ID and `reason: "ATTEMPT_RECORD_UNAVAILABLE"`. Omit `executionEvidence` and any unavailable attempt ID. Unknown history cannot establish `NOT_INVOKED`. Never replay the action automatically.

## Failure cascade

Create `cascade-<UTC-yyyyMMddTHHmmssfffZ>-<sessionAlias>-<sequence>-<uuid>.txt` exclusively (`wx`); on collision generate another UUID. Append ordered records under one incident ID. Capture the last verified step, first deviation, expected/actual page and allowed alternatives, normalized control and modal codes, binding continuity, attempt ID when available, elapsed time, read-limit reason, verification result, recovery decisions, drop counts and final disposition. No raw patient values, arbitrary window text or screenshots in the diagnostic. Report known loss separately from in-flight records of unknown persistence.

Keep an independent bounded diagnostic buffer and local writer under inherited user permissions. A failed journal must not prevent the incident writer from running. If neither destination works, surface an unsaved incident warning with incident ID and counts; do not claim persistence or continue dispatch. A report failure must not crash the technician's session or trigger recursive logging. Deduplicate later journal ingestion by incident ID and sequence.

## Required synthetic checks (not yet executed as an integrated runner)

| Interruption | Required result |
|---|---|
| Crash before or after invocation, with either a known intent lacking an outcome or missing attempt history | Quarantine both with zero automatic replays. Assert `INVOKED_UNVERIFIED` for the known intent and a separate `ATTEMPT_RECORD_UNAVAILABLE` incident without `executionEvidence` for missing history. |
| Field 1 verified, field 2 times out, technician edits field 1 | Preserve edit and per-field evidence; no batch replay |
| Expected drug entry, observed resident selection | No row chosen; explain discrepancy; resume only after technician resolution and rebind |
| Old finish pending, new start requested | Serialize the complete bridge transition; new ID only after old journal stops; subsequent frame persists under new ID |
| Two incidents in the same clock tick; journal offline | Distinct files, ordered records, no overwrite; both destinations unavailable yields visible unsaved status |
| Same queue reappears with stale batch or unresolved draft | No next-order dispatch until reset is proven |

Source anchors: `windows/FrameworkDesktop.cs` 989–1057, 1216–1266, 1306–1322; `scripts/framework-observer.mjs` 52–75, 195–209; `scripts/iguana-bridge.mjs` 846–856; `scripts/pilot-journal.mjs` 153–154, 264–270.
