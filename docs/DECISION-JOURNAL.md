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

### Window changes and short-lived popups

Recording starts and stops at the technician's request. When Detect selects
a different Framework window, the connector retires the old listener and
requests a fresh read. It checks the selection again on native callbacks
and when a read settles. A late event, read result or failure from the old
window cannot establish the new window's state. The first successful read
starts with `order_visible`, even when both windows show the same PON.

An unavailable read records `observation_unavailable`. A successful read
that loses the PON records `identity_unavailable`, followed by
`identity_restored` when the PON returns. Neither transition establishes
that the technician changed orders.

The first event in a burst expedites a read within the existing one-second
minimum interval. The native hook also records a selected window's owned
top-level SHOW/HIDE events independently of snapshots. The existing
`modal_transition` name covers modeless windows too. Each edge remains
`unknown`, `unpaired` and `unverified`. An ordinary child control can
trigger a read without creating an edge. Only a separate snapshot can
classify the dialog.

An out-of-process hook can miss a window destroyed before ownership can
be checked. Missing edges do not establish that a popup was absent or
dismissed. `observation_gap` specifically counts dropped queued records.
