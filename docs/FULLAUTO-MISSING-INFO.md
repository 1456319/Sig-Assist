# FullAuto missing information and validation checklist

Stage 2 tracks the evidence needed to get a verified E-Rx draft ready for technician review. Start with the [joint Stage 1 baseline](../audit-comms/STAGE-1-ERX-SCREEN-AUDIT.md#joint-stage-1-sign-off) and record the software version, controlled fixture case ID, expected outcome, actual outcome, evidence reference, and reviewer for each check. Route policy values remain open until the responsible site reviewer confirms them. Mark a check complete only for the route, site configuration, and installed build actually exercised.

## Route worksheet

Use one dummy NewRx for each route and one pair of consecutive dummy orders that switch routes. Supply an approved synthetic case identifier and route policy reference. Keep names, real order identifiers, screen captures, and other clinical data local. Publish sanitized outcomes or synthetic reproductions.

| Route | Current evidence | What to collect |
| --- | --- | --- |
| Morning | No verified route-specific sequence or default | Facility mapping, queue/folder, batch and delivery ID, cutoff and calendar, required field changes, morning review handoff |
| Evening / regular PM | One documented example, with a later ordered start affecting its window | Whether the observed exclusion of the processing day applies to this site/route, date and supply inputs, split or one-time exceptions, exact cutoff decisions |
| Sweeper | One distinct Paxit example and evidence that route selection may persist across orders | Applicability, exact facility/batch/delivery options, dates and permitted quantity/supply inputs for the fixture, change from previous route, override owner |
| Next-day morning | Future-batch date coupling and a reported one-time-dose exception | Dedicated next-day morning example, controlling date and cutoff, fields that recalculate together, handling of the exception, observed final screen |
| Next-day sweeper | No dedicated verified path | Separate entry sequence, batch/delivery options, before/at/after cutoff results, date/supply behavior and exceptions |

- [ ] For each row, document eligible facility, pharmacy, route and order type, source of policy and version, batch ID and label, delivery ID and label, availability and duplicate options, selection priority, and what happens when the expected batch is closed, missing, or already selected.
- [ ] For each row, record the governing timezone, wall clock, cutoff inclusivity, controlling timestamp, weekends/holidays, DST and midnight handling, future effective dates, reroutes, permissions, and who can override. Replay immediately before, at, and after the cutoff with a test clock.
- [ ] For each row, capture the expected and observed dispensed, start, effective, stop and delivery dates and date coupling. Record quantity, units, package or formulation, days' supply, SIG and administration times before entry, after focus loss, and when re-reading the final draft. Annotate which values were supplied, derived by Framework, or decided by the technician.

## Evidence requirements across all routes

### Environment and order identity

- [ ] Record Framework version, local Windows or Citrix session, UI build/version, bridge and native helper build IDs, site policy revision, and whether the helper can see the exact selected window. Exercise stale UI, stale bridge, restart, and a second window/process.
- [ ] Confirm the passive open signal, the NewRx message type, exact source identity and revision, correct facility and product context, and unambiguous visible order scope. Trace the identity into final Rx Entry. Exercise absent, reused, or suffixed PONs, same-time messages, cancellation/supersession, queue switches, and a stale or closed window.
- [ ] For each fallback query, record bounds, clock source, current-response records and eligible candidates, saved-queue records, and the technician's choice. Cover zero results, duplicate current revision, historical replay, out-of-window saved data, unsupported or cancelled records, saturation, and a retry that widens the window.

### Screen and field contracts

- [ ] For each observed page or modal, record the stable window/parent and control identifiers, mode, UIA patterns, enabled/editable state, selected value, action meaning, resulting screen, and whether the action changed queue or durable state. Cover Work Queue, patient and linked-order selection, product and substitution variants, Directions, Rx Entry, review, and unexpected dialogs.
- [ ] Capture exact eligibility decisions and hold conditions for unidentified product, strength or unit changes, substitution, linked orders, patient/prescriber mismatch, warning or validation dialogs, controlled or uncertain status, compound/partial and profile-only paths. Capture who resolves the exception and the manual recovery path.
- [ ] Record ownership and availability for SIG, split editor and split order, sequential mode, administration times, product, package, quantity, days' supply, route/batch, delivery ID, date fields, refills, DAW and any required profile/review flags. Confirm intended editor, stable selected option ID, before/after read-back and behavior on disabled, hidden, duplicate or missing controls.
- [ ] Observe both native Preview Sig variants, using the exact visible source mode, edited split/version and same-order identity. Cover stale, reopened, missing or ambiguous previews. Verify whether each page change preserves the selected draft and whether Framework recalculates dependent fields.

### Pause, recovery, and completion evidence

- [ ] Verify the system holds the draft without making another mutation on an unsupported page, ambiguous order, user switch, cancel, timeout, disconnected connector, UIA read limit, changed source, partial write, or lost read-back. Confirm the technician can inspect the written fields, re-read or abandon the operation, and use the ordinary manual workflow.
- [ ] For each hold, record phase, reason, expected/observed state, prior verified state, elapsed budget, completed fields and evidence availability. Test local journal write failure, screenshot disabled or failing, wrong-owner or obscured window, and prompt cancellation. Verify one optional synthetic transition pair and one bounded anomaly frame stay in the configured local evidence location. Text-only diagnostics remain useful if image capture fails.
- [ ] Identify the last verified draft-only state per route. Capture final order identity, source revision, reviewed field values and native preview. Keep the technician's Save/Submit and any later independent saved-record verification outside the advancement algorithm. Compare saved status to the original message in a synthetic environment when the read-only status contract has been established.

## Reviewable proposals for Stage 2

These proposals use the Stage 1 baseline at `8c08d92`. Record review and implementation separately. Stage 2 can collect evidence and exercise fixtures while runtime proposals are reviewed.

### FIX-SOL-001@r1 — Current lookup candidate provenance

Modify `src/lib/iguana/intake.ts` to expose current-query candidate order IDs from NewRx events it actually accepts. Count an in-window duplicate only when it matches the current saved revision. Exclude historical, ignored, quarantined or cancelled records and remove any earlier candidate made ineligible later in the same response. Let the existing merge remain authoritative for the saved queue. In `src/components/IguanaConnectorPanel.tsx`, use those IDs for Received-time counts and pass them to `src/components/OrderQueueView.tsx` for the active candidate display. Clear the active candidate view on a fresh lookup, manual search, cancellation, or Show all saved. Preserve saved-order browsing and exact-PON behavior. Use the existing facility hint on the current candidate subset, with an explicit unfiltered candidate fallback if that hint matches none. A decoded response with zero eligible candidates should offer the same widening path as an empty response.

An isolated Linux UI regression already failed on the baseline as expected. The case preloaded a synthetic saved order and expected `0 logs · 0 added · 0 matching` after an empty Received-time query. The actual UI reported one match.

- [ ] Extend `tests/erxTimeFallback.test.tsx` and the existing intake tests for previously loaded out-of-window data, accepted duplicates, stale revisions, multiple same-facility orders, conflicts, cancellations, non-NewRx responses, and zero results. Verify no automatic selection. Run the targeted suites with the exact-PON and Iguana-panel suites.
- [ ] Verify the query result count matches the visible candidate list, switching to saved orders remains possible, and cancellation/review state does not regress. Review the diff and roll back this single change if queue or review behavior regresses.

### FIX-SOL-002@r1 — UI-to-connector identity before any proposed advancement

Extend the page profile and bridge health contract in `scripts/iguana-bridge.mjs` to advertise the expected app version/build ID for the served page alongside existing protocol, bridge, and desktop helper IDs. Specify the future advancement endpoint to validate the UI's embedded version/build and current connector instance immediately before performing work. Compare the helper identity associated with that same instance. Keep existing read-only/manual behavior available. The client in `src/lib/frameworkDesktop.ts` should surface a hold reason for an unavailable, malformed, stale or mismatched identity. The server-side comparison is required even if the page already performed a successful probe.

- [ ] In `tests/iguanaBridge.test.ts` and `tests/frameworkDesktop.test.ts`, check exact matches, same version with a different build, missing older connector fields, restart between probe/request, changed helper, and stale UI. Verify a held request never reaches a mutating helper and read-only diagnosis still works.
- [ ] Carry the check into a same-session Windows synthetic launch and validate the package browser, bridge and helper identities. Revert the isolated identity change if legacy manual reads or launch reuse regress.

### CI-SOL-001@r1 — Diagnose Windows synthetic DocuTrack startup

The failure occurs in `scripts/smoke-docutrack.mjs` before the first native scan. The PowerShell fixture writes `ready` in `ContentRendered`, and the test waits about 15 seconds. The same branch baseline and two earlier docs-only commits passed Windows; two later docs-only commits failed at the same stage. This narrows the failure to fixture start/render/marker detection under the runner, with exact cause open.

- [ ] In a Windows synthetic CI run, distinguish spawn error, PowerShell exit/signal, WPF assembly load, XAML load, ContentRendered, and marker-write failure with bounded phase diagnostics. Capture only synthetic fixture metadata. Allow a timed wait with clear phase/error output and retain current semantic scan assertions. Re-run the isolated Windows case before classifying the failure.
- [ ] Preserve failing logs as diagnostic evidence. If a fix is needed, change only the observed failure mechanism and verify the smoke and adjacent Windows UIA fixture checks. A larger timeout alone should not be taken as proof of a product or root-cause fix.

### DESIGN-SOL-003@r1 — Guarded synthetic advancement

Reuse the passive `workflow-snapshot` path and its scoped window identity. Add a synthetic-only transition runner after identity validation, with explicit `observe`, `needs_review`, `ready_for_review`, and `held` outcomes. An opt-in test fixture provides page transitions, field expectations, and independent read-back. Each step identifies a single reviewed action and permits at most one write before identity and read-back are revalidated. Leave selectors without a proven transition contract in `needs_review`. Actual production navigation, save, submission, refusal and queue dispositions are outside this design.

- [ ] Start with a fixture detecting a dummy open E-Rx, a known page, and the four supported reviewed draft fields. Demonstrate one complete synthetic route and then exercise the full route matrix only when case-specific policy is available. Stand up the hold path and text log first, then validate optional local synthetic screenshots with the expected consent, ownership and failure cases.
- [ ] Exercise partial writes, order changes between reads, unsupported actions, stale build identity, missing evidence, and loss of logging/capture. Confirm the draft remains visible, the technician sees the expected next action and reason, and a retry requires a fresh verified read.


## Stage 2 incident lab increment — synthetic only

The FullAuto incident lab is available in the Order Queue as an explicitly labeled synthetic fixture panel. It creates fixed mock states for unmapped screen, unexpected modal, unknown cutoff, uncertain write, recalculation and focus loss. It does not call the real desktop transfer or enable production navigation. A hold produces an UnexpectedStateReport; the technician chooses a structured explanation and re-read fixture, continue manually, or stop. Re-read observes the same fixture only; it never retries a write or authorizes advancement. An initial dismissed/unspecified hold is archived before the decision. The archive is bounded to 100 sanitized records per browser origin, and the connector retains at most 100 session-local records. The export contains fixed reason/phase/role/decision codes, random incident IDs, build metadata and timing, not free text, identifiers, raw values, paths or images. If storage fails, retain the in-memory report and show an export warning. No clinical gap note free-text export is implemented.

The opt-in native image path renders a fixed 640 x 320 off-screen control owned by the helper; it is a **synthetic fixture rendering, not a screenshot of Framework, DocuTrack, an actual incident or a visible desktop**. It never accepts a window handle or captures screen pixels. Only a verified fixture field-change or unknown-cutoff hold is eligible. Other cases, helper unavailable, timeout, invalid image, or failed ownership/focus/uncertain-write guards leave capture unavailable and text diagnostics usable. The connector exposes no image upload; it keeps up to 16 PNGs (256 KiB each, 10-minute TTL, no disk retention) on its local origin, and the browser export excludes all images. A separate Windows smoke command `node scripts/smoke-fullauto-capture.mjs` checks native format/bounds and refused unsupported requests without conflating this check with the intermittent DocuTrack startup test. The render does not prove window capture behavior, and no live or real synthetic-workstation screen capture is enabled.

Remaining validation and evidence gaps:

- [ ] Run typecheck and targeted incident panel, synthetic runner, bridge, order queue and desktop tests; test archive reload, storage denied, concurrent tabs/connector restart and export. Browser storage is origin-scoped and non-transactional across tabs; connector reports are session-only. Explicit outcome sync is best-effort; unresolved holds in the browser archive remain dismissed and must not be treated as resolved.
- [ ] Run the isolated native capture smoke on Windows/Citrix with the correct compiled helper, including cold/warm startup and expiry. A missing compiled helper or 650 ms native timeout is intentionally nonfatal. Verify actual fixture image readability and bounds/DPI. Do not label a rendered fixture as an actual incident screenshot.
- [ ] Before adding real controlled dummy-window/owned-modal capture, establish a trusted synthetic fixture identity and capture method with no unrelated desktop pixels; verify owner ancestry, window generation, focus/occlusion/minimize, mixed-DPI, negative coordinates, monitor boundaries and changes during capture, and fail closed on uncertainty. No real patient window capture until separately reviewed and approved.
- [ ] Map the live read-only workflow snapshot and route policy into a safe, verified hold event; existing incident lab scenarios are simulation, not evidence that automatic Framework detection or route resolution is complete. Preserve source revision, last verified roles, unknown completion and no automatic retry across connector/browser restart. Keep actual save, submit, refusal and queue disposition disabled.
- [ ] Decide whether any locally stored clinician explanation can safely be captured beyond structured codes; do not introduce unrestricted free-text export. Verify explicit operator choice, cancellation and abandoned-session reporting, incident correlation, retention and handoff with site reviewers.
