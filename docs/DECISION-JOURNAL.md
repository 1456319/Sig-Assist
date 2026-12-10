# Decision journal — slice 1 schema and popup policy

Status: first increment on `Prototype-FullAuto` from `834b9bc` (Ember, single
writer per Sol). Scope is deliberately small: make one order's review
reconstructable from the existing pilot journal. Product, quantity, days'
supply and batch instrumentation are the next slice, not this one.

## What a timeline entry is

Stored journal rows already carry a session `seq`. Slice 1 adds an offline,
pure reconstruction (`src/lib/diagnostics/orderTimeline.ts`,
`buildOrderTimelines`) over those rows:

- Grouping key is the opaque connector alias `orderRef`
  (`order-<uuid>` per facility+patientRef+PON), **never** `ponGroup`.
  Facilities reuse PONs: two orders sharing a PON group stay two timelines.
- `erx.stage` rows become the order's entries in `seq` order. New
  allowlisted fields on those rows:
  - `partOrdinal` — 1-based split-part index (1–1000), tagged at the call
    site in `OrderQueueView` (draft edit, approval, copy, verified transfer).
  - `origin` — `technician_edit` | `app_reset` | `app_default`. The reset
    button previously recorded nothing; it now records
    `draft_edited` with `app_reset`, so an edit and a reset are
    distinguishable in the journal instead of both looking like "draft changed".
  - `outcome` — `read_back_matched` (verified transfer callback only) |
    `invoked_unverified`. A button invocation, a matched field read-back and
    a durable save remain three different claims; slice 1 only ever emits
    `read_back_matched`, and only from the existing verified-transfer path.
- Gaps are first-class: a `seq` discontinuity, an `erx.stage_gap` record
  (dropped order events), or an `observation_gap` (dropped native frames)
  produces a `gap` entry with a count — never a silently bridged timeline.
- Native `framework.observation` rows and stages without an `orderRef`
  stay in an unpaired lane. A PON-group match is a reviewer cue, not a
  binding; the builder never merges on it.

The connector-side projection (`scripts/pilot-deidentification.mjs`,
`orderEvent`) validates `partOrdinal`/`origin`/`outcome` against enums and
ranges and drops anything else. No field values, hashes, free text or
reason prompts are added in this slice (per Sol); a missing reason is
recorded downstream as unknown, not fabricated.

## Unexpected popup policy

Standing behind the technician means the observer's job at a popup is to
*watch and record*, never to react on the workstation:

1. **Never dismiss, click or type into an unknown modal.** An unclassified
   dialog could be Abort Processing, a D/C confirmation or a session-timeout
   warning; invoking any button is a prescription action, not observation.
2. **Classify by owned-window title only** (existing behaviour in
   `windows/FrameworkDesktop.cs`): `EXPANDED_SIG_TEXT`, `BLOCKING_ERROR_MODAL`,
   `DC_ORDER_CONFIRMATION_MODAL`, `ABORT_PROCESSING_MODAL`,
   `SESSION_TIMEOUT_MODAL`, `CONFIRMATION_MODAL`, otherwise
   `UNEXPECTED_OWNED_MODAL`; more than one owned dialog is
   `AMBIGUOUS_DIALOGS`. Caption/body text of non-preview modals is not
   returned by the native read.
3. **Freeze automation, keep recording.** While a non-preview modal is open
   the snapshot reports `previewBlocked` and no SIG transfer is offered into
   a field the observer cannot currently verify. The timeline keeps a
   segment for the popup: screen/order context before it, classification,
   dwell until resolution, and the first verified state after it.
4. **Resolution is observed, not assumed.** Which control was invoked (UIA
   invocation event), how long the popup lived, and the resulting screen are
   separate entries. "Popup dismissed" is never recorded as "order saved".
5. **Unknown popups are data.** `UNEXPECTED_OWNED_MODAL` occurrences are
   counted in the journal so the taxonomy can grow from real workstation
   popups rather than guesses; extending the title map is a code change with
   a synthetic fixture (`CaptureOwnedFixtureSurface` modal mode), not a
   runtime guess.

Recording remains click-to-start/stop and scoped to the selected Framework
window; losing window ownership pauses capture and is itself a gap entry.

Recorder tuning (`56e4041`) expedites the first edge of a burst — an
invocation, or a change after a quiet period, reads at the next permitted
slot instead of after the settle delay, and later burst events cannot
postpone that expedited read. The native 100ms change dedupe and the 1s
minimum read interval still bound read volume; a modal shorter than the
remaining minimum-read window can still be missed, and the journal reports
that as an observation gap rather than a guessed transition.
