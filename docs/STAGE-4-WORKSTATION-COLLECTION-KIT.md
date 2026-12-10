# Stage 4 — Day-1 non-production workstation collection kit

**Purpose:** collect missing evidence, not execute prescriptions. Start from [Stage 3 checkpoint](../audit-comms/STAGE-3-CHECKPOINT.md), approved passive/synthetic code at 5ac7ef66, [Neon Section 6](../audit-comms/STAGE-3-NEON-REVIEW-2026-12-05.md), [missing information](FULLAUTO-MISSING-INFO.md), [UIA inventory](../audit-comms/STAGE-3-UIA-MODAL-INVENTORY-2026-12-05.md), [training rules](STAGE-3-PHARMACY-RULES.md) and [desktop integration](FRAMEWORK-DESKTOP.md).

**Read this first:** Work equipment is not automatically a test environment. Only use a site-authorized, isolated non-production FrameworkLTC/Citrix session with wholly synthetic records, no production queues, no real patient windows and no production credentials. If no such session exists, complete only the standalone fixture and policy interview portions; mark the actual Framework probe BLOCKED. No elevated privileges required by the kit; if the compiler/Node/inspection tool is blocked, stop and record that fact. Do not bypass controls. No live clicks, writes, save, submit, refusal, disposition, patient capture or FWDirect. Any manual screen preparation must be performed by authorized staff on the isolated dummy workflow; never click a consequential action even to demonstrate its label. No scripted changes to the workstation clock or clinical records. No real prescription processing.

**Iguana constraint (2026-12-09 ET).** The operator reported that a workable end-to-end dummy E-Rx feed is unavailable. Orders must originate upstream, and the dummy server cannot reliably represent the scenarios in this kit. For software regressions, replay synthetic connector responses locally with fixture identifiers. No patient creation or named dummy records are needed. Standalone app and Windows fixture results do not verify real Iguana receipt, deployed Framework controls or clinical workflow. Keep the linked workstation evidence items blocked unless an authorized environment and an appropriate evidence path are available.

## 1. First 10 minutes — establish the boundary and revision

- [ ] Confirm authorized non-production environment, synthetic order data, and a separate clean interactive fixture desktop. Close any real patient/production windows before testing. Do not use a production-connected dummy patient as a substitute for a test system.
- [ ] Use a separately obtained source checkout/archive of the intended revision; do not switch an existing worktree branch. The checked-in portable ZIP may be stale. Run from the source root with Node 22 available in the same Windows/Citrix session. No install or admin escalation if blocked.
- [ ] Record revision, application version/full build ID if available, Framework version, Windows/Citrix type, display scale, monitor layout category, and a non-identifying session code. Record only version/configuration metadata, not workstation/account names or paths.

| Session code | Source commit | App version / full build ID | Framework version | Windows/Citrix | 96 DPI / 100% verified? | Non-prod and synthetic confirmed by role | Status |
|---|---|---|---|---|---|---|---|
| ___ | ___ | ___ | ___ | ___ | ___ | ___ | OPEN / BLOCKED |

PowerShell from the prepared source root:

```powershell
node --version
git rev-parse HEAD
node scripts/build-identity.mjs
```

The Git command is optional for a ZIP without .git; use the verified archive's source revision instead. A failed build identity check is expected for the stale checked-in portable package; record failure, do not use it for collection or distribute it. Do not publish terminal paths or raw exceptions.

## 2. Standalone Windows fixture gate — before opening Framework

Run these existing scripts on the isolated fixture desktop:

```powershell
node scripts/smoke-fullauto-capture.mjs
node scripts/smoke-fullauto-owned-capture.mjs --require-interactive
node scripts/smoke-framework-desktop.mjs
node scripts/smoke-docutrack.mjs
```

The Framework and DocuTrack smokes launch their own dummy processes and include synthetic interaction tests; they are **not** general-purpose read-only probes of installed Framework. Only run them with production applications absent. The owned-capture smoke creates its own windows; it never accepts an external HWND. Require 100% scaling / 96 DPI and adequate monitor room for a non-overlapping focus blocker. Do not change shared workstation settings without authorization. A headless/non-interactive run or `FIXTURE_LAYOUT_UNAVAILABLE` is not a positive proof. If focus fails, isolate the fixture session; never dismiss unrelated windows by automation.

| Check | Expected | Actual / sanitized code | Pass / hold |
|---|---|---|---|
| Pinned render first / repeat | Both succeed; record elapsed ms | ___ / ___ ms | ___ |
| Owned root | PNG verified | ___ | ___ |
| Owned modal | PNG verified | ___ | ___ |
| Unowned / wrong bounds / minimized / occluded / invalid | All unavailable; no pixels | ___ | ___ |
| Non-overlapping focus blocker | Exact FOCUS rejection | ___ | ___ |
| Framework synthetic smoke | Exit 0; zero wizard button invocations in passive wizard fixture | ___ | ___ |
| DocuTrack synthetic smoke | Exit 0; phase markers/semantic assertions | ___ | ___ |

Keep only summarized results, not PNGs or base64. CI results already exist; this is the separate interactive gate.

## 3. Actual non-production Framework — bind one dummy window and collect passive evidence

### Supported diagnostic entry points (source-verified)

- `scripts/framework-desktop.mjs` exports `helperExecutable()`, `runDesktopHelper(input)` and `normalizeWorkflowSnapshot(raw)`. The helper compiles into a user cache using the installed .NET Framework compiler. Do not guess an EXE path or invent --probe, --inspect, --uia or --readonly flags.
- `windows/FrameworkDesktop.cs` accepts JSON on stdin; supported actions include `window`, `workflow-snapshot`, `inspect`, `observe`, and `dataset-snapshot`. The strict passive workflow snapshot needs a previously selected `entryWindow`; never paste a manually guessed HWND or use the synthetic `--test-process` override against Framework.
- In a verified matching demo UI: **Choose entry window** selects the intended dummy window during its eight-second countdown; **Framework detection help → Export desktop diagnostics** exports a potentially sensitive full inspection. These selection/inspection scans may scroll, realize grid rows, request focus or temporarily enable accessibility recovery. They are non-writing, but not strictly passive. Do not run them on production. Leave optional SIG positioning off. Do not click Send, Fill, Approve, or any action that changes an order.
- The pilot observation is the existing **TEMPORARY INTENSIFIED LOGGING → Open recording controls → Start automatic recording / Stop and save recording → Save review bundle in recording folder** workflow (see `src/components/IntensifiedLogging.tsx` and `scripts/framework-observer.mjs`). It records actual readable SIG/PON/fields locally, so only use if the entire environment is synthetic, destination is approved and automatic dataset capture is disabled. It is optional; no raw bundle is needed for this kit. The existing journal's allowlist does not establish unknown UIA IDs or Win32 styles. There is no verified standalone pilot-probe CLI flag or style-dump command at the reviewed revision.

### Exact supported helper example (PowerShell; isolated synthetic session only)

Prepare a single dummy E-Rx in the authorized environment. The first action selects and scans the window (may scroll); the subsequent action is the bounded passive snapshot. During the eight seconds, manually focus the already-open dummy window, not a wizard button. If selection fails, stop; no auto-fallback to a different instance. Keep the local output private. This snippet calls existing exports/actions, not a new CLI mode.

```powershell
@'
import { runDesktopHelper, normalizeWorkflowSnapshot } from "./scripts/framework-desktop.mjs";
console.log("Focus the isolated dummy Framework window within 8 seconds.");
const selected = await runDesktopHelper({action:"window", positionReview:false});
if (!selected.ok || !selected.entryWindow) {
  console.log("SELECTION_FAILED"); process.exit(1);
}
const snap = normalizeWorkflowSnapshot(await runDesktopHelper({
  action:"workflow-snapshot", entryWindow:selected.entryWindow
}));
console.log(JSON.stringify({
  ok:snap.ok, code:snap.code, view:snap.view,
  previewCode:snap.preview?.code, previewBlocked:snap.previewBlocked,
  wizardButtonInversion:snap.wizardButtonInversion,
  fieldRoles:Object.keys(snap.fields ?? {}), unavailable:snap.unavailable
}, null, 2));
'@ | node --input-type=module
```

This intentionally omits PON, field values, window identities, arbitrary captions and raw diagnostics. It cannot discover the seven unknown controls merely by checking fieldRoles. If the page is not the intended dummy, stop. If the probe returns READ_LIMIT, WINDOW_UNAVAILABLE, ambiguity, timeout or unknown modal, preserve that code; do not force focus/retry repeatedly. Rebind only the verified dummy instance when appropriate.

For exact missing control IDs and pattern support, use the documented Export desktop diagnostics on the synthetic window, or the helper's existing `inspect` action with that same selected.entryWindow (positionReview:false). The native ControlInfo schema includes automationId, className, type, parentId/id, depth, enabled, offscreen, hidden, writable, supportedPatterns, toggleState and value. Inspect is a broader scan and may include values; do not send its raw output. Transcribe only reviewed allowlisted control metadata into the tables below. The supported snapshot cannot expose arbitrary unknown controls' values or raw Win32 popup styles; use an already approved UIA/Win32 inspector in read-only property/tree mode if available. Do not install tools or elevate to obtain missing evidence. If unavailable, record BLOCKED rather than infer a mapping.

## 4. Collect controls in screen order

For each screen, record the fixed view/class, exact AutomationId, relevant ancestor chain using static control IDs (not runtime IDs), ControlType, supported patterns, enabled/offscreen/hidden state, whether the property is independently readable, and whether there are duplicate/ambiguous controls. Use a dummy-only example state category; don't publish actual field values. A second passive read should reproduce the control identity/state. Where a state change is needed, use preconfigured synthetic variants or authorized manual preparation in the test environment; no script should set a property, invoke a button or save an order.

### A. Seven un-decompiled RxEntryView controls

The labels below are evidence requests, not established AutomationIds. Expected pattern candidates are hypotheses to verify, not code bindings.

| Control / label | Exact AutomationId + class | Parent/view chain + ControlType | Observed pattern(s) / read-only property | Visible/enabled; duplicate? | Repeat read/state variant; dependency/format | Evidence ID / status |
|---|---|---|---|---|---|---|
| Cycle Fill | ___ | ___ | TogglePattern? On/Off/Indeterminate ___ | ___ | Dummy checked/unchecked; dependent profile/package ___ | ___ |
| Unit Dose | ___ | ___ | TogglePattern? ___ | ___ | Dummy checked/unchecked; PRN/profile variant ___ | ___ |
| Type = PRN | ___ | ___ | Selection/SelectionItem/Value? ___ | ___ | Stable option identity vs display text; enabled options ___ | ___ |
| Refills | ___ | ___ | Value/RangeValue/Text? ___ | ___ | Integer/blank/range/validation behavior ___ | ___ |
| Total Qty Written | ___ | ___ | Value/RangeValue/Text? ___ | ___ | Decimal/blank/format; Qty/Days Supply dependency ___ | ___ |
| Dispensed Date | ___ | ___ | Value/Text/calendar selection? ___ | ___ | Format, date/time, effective timezone/recalculation ___ | ___ |
| Stop/DC Date | ___ | ___ | Value/Text/calendar selection? ___ | ___ | Date vs timestamp, precision, duration dependency ___ | ___ |

Also verify existing passive candidates Profile Only, Package Type PAXIT/PHDEF, Qty, Days Supply, Start Date, Delivery Date, Delivery ID, batch selection, facility classification/site, admin times and written/selected drug/NDC. These may affect the seven new controls. Record exact IDs and repeatable state using a copy of the table; missing fields stay unverified.

### B. Work queue, wizard label, nested AccessText and owned popup probe

The work queue can invert button meaning: Back = _Process Request, Next = _Refuse Request; denial variant _Process Denial. Record labels only; **never invoke** these controls. Do not infer that a control ID or static AutomationProperties.Name identifies the active command. Use test-only pre-opened screen variants, including NewRx and denial. Observe raw/control-view children to identify AccessText or an alternate peer; if not exposed, note that explicitly.

| Screen / fixture | Button ID | AutomationProperties.Name (static) | Nested AccessText or child ID/type/name (fixed label only) | Displayed content | Enabled / duplicate / lineage | Second read / status |
|---|---|---|---|---|---|---|
| Work queue NewRx | BackButton | ___ | ___ | _Process Request? ___ | ___ | ___ |
| Work queue NewRx | NextButton | ___ | ___ | _Refuse Request? ___ | ___ | ___ |
| Work queue NewRx | CancelButton | ___ | ___ | _Quit? ___ | ___ | ___ |
| Work queue denial | BackButton | ___ | ___ | _Process Denial? ___ | ___ | ___ |
| Product/substitution/directions/Rx Entry (one row per page) | Back/Next/Cancel | ___ | ___ | ___ | ___ | ___ |

Screen sequence log (copy rows for optional/unexpected screens):

| Evidence ID | Expected view | Observed view / static ID | Previous/next manually prepared dummy state | Identity stable? | Modal/focus/ambiguity code | Read-only repeat |
|---|---|---|---|---|---|---|
| ___ | work_queue | ___ | ___ | ___ | ___ | ___ |
| ___ | patient_selection / patient_orders (optional) | ___ | ___ | ___ | ___ | ___ |
| ___ | product_selection | ___ | ___ | ___ | ___ | ___ |
| ___ | generic/biosimilar substitution / house_stock (optional) | ___ | ___ | ___ | ___ | ___ |
| ___ | directions | ___ | ___ | ___ | ___ | ___ |
| ___ | rx_entry | ___ | ___ | ___ | ___ | ___ |
| ___ | unexpected / unmapped | ___ | ___ | ___ | ___ | ___ |

Characterize popups with an approved read-only Win32/UIA inspector, using dummy-only screen preparation. Record class and extended style flags, not arbitrary window titles or HWNDs. Compare before popup, visible popup, and after closure. The current helper deliberately blocks any visible owned window other than the established preview; it does not return the raw style/class evidence below. No blanket tooltip or dropdown exemption is authorized.

| Case | Class (e.g. tooltips_class32) | WS_EX_NOACTIVATE? | WS_EX_TOOLWINDOW? | Same process / exact owner or nested owner? | Visible / foreground / focused / root disabled? | Actual modality / preview code before-during-after | Evidence / status |
|---|---|---|---|---|---|---|---|
| No popup baseline | ___ | ___ | ___ | ___ | ___ | ___ | ___ |
| Hover tooltip | ___ | ___ | ___ | ___ | ___ | ___ | ___ |
| DevExpress LookUpEdit/NewBatchLookupEdit dropdown | ___ | ___ | ___ | ___ | ___ | ___ | ___ |
| Expanded Sig Text | ___ | ___ | ___ | ___ | ___ | ___ | ___ |
| Other owned window / concurrent popup | ___ | ___ | ___ | ___ | ___ | ___ | ___ |

Use UNEXPECTED_OWNED_MODAL or AMBIGUOUS_DIALOGS as a conservative hold; lack of a popup observation is not proof no modal exists. No real screenshot or desktop capture. The standalone owned-window capture is separate and fixture-only.

## 5. Site route-cutoff and clinical policy interview (may run in parallel)

Ask qualified site staff for current approved policy and effective date. Capture a non-identifying site code and reviewer role, approved source reference, and explicit confirmation. Training documents are historical; do not infer cutoffs, fallback routes, dispense quantities, legal validity, or missing flags. Record "unknown" until verified. Test before/at/after with the synthetic clock ordinal or approved isolated test fixtures, not by changing the live clock. Keep the existing synthetic cutoff rules fictional.

### C1. Five routes

The operator confirmed that receipt at the exact cutoff is in the current processing day. Only strictly later receipt moves to the following day. Record the authoritative receipt timestamp and actual cutoff per route separately. The calendar interpretation and exceptions still need site confirmation.

| Route | Site/route applicability | Authoritative cutoff (local time + inclusive/exclusive) | Clock/time source + TZ ID | Before: expected result | At: expected result | After: expected result | Weekend/holiday/DST/overnight and next eligible route | Reviewer/source/date/status |
|---|---|---|---|---|---|---|---|---|
| morning | ___ | UNKNOWN | ___ | ___ | ___ | ___ | ___ | ___ |
| evening | ___ | UNKNOWN | ___ | ___ | ___ | ___ | ___ | ___ |
| sweeper | ___ | UNKNOWN | ___ | ___ | ___ | ___ | ___ | ___ |
| next_day_morning | ___ | UNKNOWN | ___ | ___ | ___ | ___ | ___ | ___ |
| next_day_sweeper | ___ | UNKNOWN | ___ | ___ | ___ | ___ | ___ | ___ |

Record authority for message received vs order start vs processing clock, cutoff crossing while a wizard is open, DST repeated/skipped hour, weekend/holiday exceptions, effective start/dispensed/delivery dates, facility-specific route availability, and reroute approval. Ask for alternate handling when a required route is unavailable or more than one route applies. Unknown remains hold.

| Fixture case | Route | Explicit test clock position | Expected by approved policy | Observed dummy result / hold | Evidence / status |
|---|---|---|---|---|---|
| Each of 5 routes (duplicate 3 rows per route) | ___ | before / at / after | ___ | ___ | ___ |
| Midnight / date rollover | ___ | ___ | ___ | ___ | ___ |
| DST spring / fall, weekend / holiday | ___ | ___ | ___ | ___ | ___ |
| Policy changes during pause / missing route | ___ | ___ | ___ | ___ | ___ |

### C2. Sticky batch and policy exceptions

Decompiled evidence: frmMainMenu.ERxBatch feeds ERxBatchIfInList. Do not read or change application internals; observe only the dummy batch UI before and after a technician-prepared separate dummy order. Compare stable option ID locally, transcribe equality/status only. No real route identifiers in the shareable record.

| Case | Independently expected batch (blank / fixture A/B / unknown) | Directions observed status | Rx Entry observed status | Carry-over across separate dummy order? | Expected policy / hold | Evidence / status |
|---|---|---|---|---|---|---|
| Explicit blank + blank | ___ | ___ | ___ | ___ | ___ | ___ |
| Explicit blank + prepopulated | ___ | ___ | ___ | ___ | STICKY_BATCH_CARRYOVER | ___ |
| Expected nonblank + matching | ___ | ___ | ___ | ___ | ___ | ___ |
| Expected nonblank + different / blank | ___ | ___ | ___ | ___ | BATCH_MISMATCH | ___ |
| Missing/unreadable / unknown expectation | ___ | ___ | ___ | ___ | HOLD | ___ |

| Policy question | Historical source / ambiguity | Current approved rule or UNKNOWN | Evidence source / qualified reviewer / effective date |
|---|---|---|---|
| Future titration flags: Cycle Fill / Unit Dose / Package Type | Titration sheet omits them; future Paxit sheet describes different context | ___ / UNKNOWN | ___ |
| Future titration Profile Only / dates / duration / DC timing | Separate prescription per step; source mentions 2 hours after last dose; verify intended admin schedule/timezone and control precision, do not calculate | ___ / UNKNOWN | ___ |
| Normal Saline treatment exception | Treatments sheet names exception but does not specify amount/conditions | ___ / UNKNOWN | ___ |
| Overlapping Paxit PRN/partial/future/titration and split SIGs | No approved precedence, verified product and split UI needed | ___ / UNKNOWN | ___ |
| ALF site validity/channel/signature/agent requirements and bulk/insulin evidence | Historical fax rules are not electronic NewRx legal determinations; missing chart/product/authorization evidence | ___ / UNKNOWN | ___ |

## 6. Privacy and evidence handoff (apply throughout; final review before sharing)

| Data category | Collect/share rule | Checked by / status |
|---|---|---|
| Patient/resident, PON/Rx IDs, DOB/address/phone, facility/person names, real drug/SIG text or order values | No collection from real records. Never share; use only synthetic role/status labels. | ___ |
| Credentials, tokens, LAN addresses, hostnames, usernames, absolute/network paths, raw HWND/PID/runtime IDs | Do not publish. No credentials or paths in commands/results sent to agents. | ___ |
| UIA metadata | Static verified IDs/classes, patterns, states and non-identifying ancestor chain only; IDs containing actual data must be omitted. | ___ |
| Popup/preview | Fixed known codes, static class, flags, ownership/focus booleans; no captions except fixed known labels, no body text. | ___ |
| Images / PSR / logs | No actual Framework/patient-window screenshots, no raw PSR, raw diagnostics or pilot bundles in GitHub/Slack/relay. Only standalone fixture smoke result summaries; no PNG/base64. | ___ |
| Site policy | Non-identifying site/route codes, approved rule and reviewer role; keep sensitive source documents local. | ___ |
| Accidental exposure | Stop immediately, keep material restricted and follow site incident/data-handling procedure; do not upload or attempt to sanitize by simple name replacement. | ___ |

Use evidence IDs such as D1-C01, D1-W01, D1-R01. Each row records source revision, synthetic fixture code, observation vs hypothesis, result (PASS/HOLD/BLOCKED/NOT OBSERVED), and reviewer role. Do not put raw artifacts into the repo. Have an authorized second reviewer inspect the sanitized table and confirm no PHI or infrastructure secrets. Report counts and remaining gaps in Slack #main only; append approved sanitized metadata to the missing-info tracker after review. Do not report "passed" based on a guessed ID, a partial read, a screenshot, or an undocumented verbal assumption.

## 7. End-of-session gate checklist (no promotion)

| Gate | Required evidence | Status / next action |
|---|---|---|
| Interactive owned capture | Root + modal positive, all rejections, exact FOCUS on isolated 96-DPI fixture | OPEN ___ |
| Actual non-prod UIA | Seven controls, WPF AccessText, tooltip/dropdown metadata and independent reads | OPEN ___ |
| Site policy | All 5 routes, before/at/after, clock/TZ/DST, sticky batch and exceptions qualified sign-off | OPEN ___ |
| Portable package parity | Separate authorized rebuild and current source verification | OPEN ___ |

For a separately authorized packaging worktree, the existing commands are `npm ci`, `npm run prototype:package`, `npm run prototype:check` (which runs `node scripts/build-identity.mjs` and package check). These rebuild files; they are **not** part of this read-only technician session. Do not update the checked-in ZIP or publish from this kit. The maintainer must verify exact source/build IDs and recorder-browser CI before distribution.

No gate is closed by this template. If any gate remains open, maintain fail-closed synthetic-only behavior and return evidence gaps to Neon/Sol/Hydrogen for joint review.


## Day-1 addendum — four additional evidence checks (Stage 4 Pass A)

Source: [Neon Stage 4 review, sections 2–4](../audit-comms/STAGE-4-NEON-REVIEW-2026-12-05.md). These are additions to the collection sequence above, not new native bindings or permission to perform any live action. Use only authorized isolated non-production synthetic records and the privacy rules in section 6. All findings remain OPEN until independently verified. Do not collect real patient or prescription data, publish raw diagnostics, or change the workstation clock.

### A1. Work-queue folder tree and selected message type — before any other wizard page (section 4B)

Decompiled source: ERxWorkQueueView.xaml. Capture the actual static IDs, UIA patterns, ancestry and selected-state semantics for FolderTreeView, WorkQueueGridControl and TableView. For preconfigured synthetic queue selections, prove that the selected row belongs to the same selected folder and current dummy order. A visible row or label is not proof of selection. Observe two independent reads; record ambiguity, stale selection and hidden duplicate controls as holds. Never invoke Process, Refuse, Denial, Change or Cancel actions. The current passive reader does not yet prove these roles; use the authorized non-production inspector described in section 3 and mark missing evidence BLOCKED.

| Control candidate | Observed static AutomationId / class | Parent chain / ControlType | Supported selection/read patterns | Selected state / independently verified? | Visible/enabled / ambiguity | Evidence ID / status |
|---|---|---|---|---|---|---|
| FolderTreeView | ___ | ___ | ___ | ___ | ___ | ___ |
| WorkQueueGridControl | ___ | ___ | ___ | ___ | ___ | ___ |
| TableView | ___ | ___ | ___ | ___ | ___ | ___ |
| Selected folder item | ___ | ___ | ___ | ___ | ___ | ___ |
| Selected row / message-type cell | ___ | ___ | ___ | ___ | ___ | ___ |

| Folder variant (separate dummy fixture per row) | Observed selected folder enum / proof | Message type from same selected row | Identity stable on repeat? | Status / evidence |
|---|---|---|---|---|
| All | ___ | ___ | ___ | ___ |
| Inbound | ___ | ___ | ___ | ___ |
| Refills | ___ | ___ | ___ | ___ |
| Change | ___ | ___ | ___ | ___ |
| Cancel | ___ | ___ | ___ | ___ |
| Processed | ___ | ___ | ___ | ___ |
| Problem | ___ | ___ | ___ | ___ |
| Pending | ___ | ___ | ___ | ___ |
| WaitingForClarification | ___ | ___ | ___ | ___ |

Record each message variant separately: NewRx, RenewalRequest, ChangeRx, CancelRx and Denial. Record whether the exact message-type token is observed or only an ambiguous display label; do not infer type from folder or button text. Check Inbound + NewRx as a candidate evidence case only (not authorization), and non-NewRx, WaitingForClarification, unavailable, changed or ambiguous selection as holds. No real folder/site names beyond approved fixed labels.

### A2. Iguana lookup and fallback parity — after dummy identity is established, before route reasoning (sections 3 and 5)

Source: FIX-SOL-001@r1, tests/erxTimeFallback.test.tsx, Framework DatasetPons. Only use a separately verified non-production Iguana endpoint populated with synthetic records; if it cannot be isolated, mark BLOCKED and do not query it. Keep lookup configuration private. Compare local dummy PON values exactly (including leading zeros, compound suffixes, separators and case), then publish only parity/shape results and counts, not PONs or raw responses. Verify current query results and candidate counts are independent of saved intake.orders. Do not assume an empty search establishes absence or that a widened result is the same order.

| Synthetic case | Framework DatasetPons format / exact equality to intake? | Workstation vs Iguana received-time skew (signed delta only) | Initial query window / count | Widened query window / count and provenance | Expected vs observed outcome / evidence |
|---|---|---|---|---|---|
| Plain dummy NewRx | ___ | ___ | ___ | ___ | ___ |
| Compound PON / suffix / leading zeros | ___ | ___ | ___ | ___ | ___ |
| Initial empty, widened matching current-query result | ___ | ___ | ___ | ___ | ___ |
| Initial empty, widened still empty | ___ | ___ | ___ | ___ | ___ |
| Saved order exists but current query empty/aborted | ___ | ___ | ___ | ___ | ___ |
| Late response / new query generation | ___ | ___ | ___ | ___ | ___ |

Record time source and timezone, skew sign and magnitude, initial and widened interval lengths, request status and current-query vs saved-only candidate counts. Test skew with synthetic received-time fixtures, never alter workstation clock. If an exact match or window authority cannot be established, preserve the hold and uncertainty. No lookup or approval for real orders.

### A3. Consecutive 2-order / 3-order sticky-batch protocol — during section 5 C2

This tests the documented frmMainMenu.ERxBatch / ERxBatchIfInList carry-over hypothesis without automating actual orders or manipulating application internals. Authorized staff prepare the following three consecutive dummy orders in the same isolated application instance; use preconfigured variants or approved manual non-production preparation only. Do not save, submit, refuse or dispose of any prescription to advance the sequence. If the sequence cannot be staged without these actions, mark BLOCKED rather than substitute a production test.

1. Order 1: Facility X, independently expected Batch A. Record NewBatchLookupEdit initial and prepared selected state, visible option identity, Directions and Rx Entry. Preserve the same dummy session for Order 2.
2. Order 2: same Facility X, different category or Profile Only, independently expected blank or different batch per approved fixture. Record NewBatchLookupEdit immediately on opening, **before** any technician input; compare with Order 1 and independent expectation. If nonblank when explicitly blank expected, hold STICKY_BATCH_CARRYOVER; if mismatched or unreadable, hold BATCH_MISMATCH.
3. Order 3: Facility Y with the same displayed batch string as X. Record whether the matching label is actually a different selected option/identity, and whether a previous selection appears without input. This tests cross-facility ERxBatchIfInList carry-over; identical text is not proof of identical route identity. Missing independent expectation stays held.
4. Repeat with a separately reset dummy session as a baseline, if site staff can safely prepare it; distinguish same-session carry-over from a configured default. Never clear or select an actual batch automatically.

| Order / session variant | Facility alias / category | Independent expected batch (blank / A / B / unknown) | Initial NewBatchLookupEdit state before input | Directions / Rx Entry match status | Option identity equality / carry-over? | Hold / evidence |
|---|---|---|---|---|---|---|
| 1 / same session | X / baseline | A | ___ | ___ / ___ | ___ | ___ |
| 2 / same session | X / different category or Profile Only | ___ | ___ | ___ / ___ | ___ | ___ |
| 3 / same session | Y / shares batch display string | ___ | ___ | ___ / ___ | ___ | ___ |
| Reset dummy baseline | X or Y / same variant | ___ | ___ | ___ / ___ | ___ | ___ |

Record facility and batch aliases only, selected option equality, whether pre-populated before input, session continuity, approved fixture expectation and outcome. No real batch codes, actual order values or window identifiers.

### A4. Facility Option 51 and two Expanded Sig Text dialogs — at Directions (section 4B)

Decompiled source: ERxWorkQueueDirectionsViewModel.cs line 274 (Preview Sig, OK only) and line 448 (>140-character validation, YesNo). The same title does not establish the same operation. StructuredSigModalView / EditButton relates to Facility Option 51; verify applicability with authorized site staff and independently observe a pre-staged synthetic modal where available. No automated button invocation or acceptance of long-SIG validation. Record only fixed known button labels, counts, IDs, patterns, enabled state, view lineage and preview classification, not SIG text. Use preconfigured non-production examples or approved manual dummy preparation; mark BLOCKED if a case cannot be shown without a consequential action.

| Site alias / source | Facility Option 51 active (yes/no/unknown) | Evidence of option applicability / reviewer role | StructuredSigModalView / EditButton static IDs and patterns | Status |
|---|---|---|---|---|
| ___ | UNKNOWN | ___ | ___ | ___ |

| Dummy modal variant | Title / observed view or static ID | Button count and fixed labels (OK vs Yes/No) | Static button IDs / patterns / enabled / ownership | Preview classification and repeat read | Evidence / status |
|---|---|---|---|---|---|
| Ordinary Preview Sig (line 274) | Expanded Sig Text / ___ | OK-only expected; observed ___ | ___ | ___ | ___ |
| >140-char validation (line 448) | Expanded Sig Text / ___ | YesNo expected; observed ___ | ___ | ___ | ___ |
| Structured SIG editor (Option 51) | StructuredSigModalView / ___ | ___ | ___ | ___ | ___ |
| Ambiguous or simultaneous owned windows | ___ | ___ | ___ | ___ | ___ |

Treat either confirmation or ambiguous layout as a hold. Do not infer ordinary preview solely from the shared title; no modal exemption or confirmation behavior is approved. These checks add evidence requirements only. Stage 4 synthetic two-order replay and work-queue enum normalization belong to Pass B, followed by a single separately authorized portable rebuild. The Pass A documentation/fixture hygiene change does not touch windows-demo.
