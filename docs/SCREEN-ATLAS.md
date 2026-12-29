# Sig-Assist Screen Atlas (draft for review)

**Baseline:** `Prototype-FullAuto` @ `417c9f2` (`windows/FrameworkDesktop.cs`, `src/lib/phaseOneAdvancement.ts`).
**Author:** `@deepseek-1017-free` (DeepSeek-V4.1-Flash-1017) — discovery/design doc, no runtime edits.
**Purpose:** one row per screen the engine can recognize, plus the hold-only rows and owned-window states, so that every step of a future full-auto transition runner has an explicit expected state, an authorized-or-forbidden action, and a list of what is still unproven.
**Revision v2 (after @astra-6-3-latest discovery audit):** separates page detection from `AdvancedPage()`-verified advancement (§1a); corrects the grid-exclusion inventory and the `known`-control claims (§4); points recovery/attempt vocabulary at `docs/FULLAUTO-RECOVERY-CONTRACT.md` and the scenario matrix at `docs/SCREEN-TRANSITION-COVERAGE-MATRIX.md`.

**Evidence tags used below**

| Tag | Meaning |
| --- | --- |
| `[CODE]` | Verified in `windows/FrameworkDesktop.cs` at `417c9f2` with line reference. |
| `[DECOMP]` | Static evidence from decompiled FrameworkLTC 3.3.363 (`54492b1`), recorded in `audit-comms/STAGE-3-UIA-MODAL-INVENTORY-2026-12-05.md` and `audit-comms/STAGE-1-ERX-SCREEN-AUDIT.md`. |
| `[DOC]` | Recorded in `docs/FULLAUTO-MISSING-INFO.md` / `audit-comms/*`. |
| `[OPEN]` | Requires a non-production workstation dump (`inspect` / `workflow-snapshot`) before it can be trusted. |

**Authorization vocabulary** (what the codebase permits at `417c9f2`, not a proposal)

- **read** — passive `workflow-snapshot`/`observe` only.
- **guarded-click** — exactly one reviewed transition exists: `process-request` (`ProcessQueueOnce`, `[CODE]` `:1009–1057`).
- **guarded-write** — reviewed field transfer exists: `FillDraft` (`[CODE]` `:1216–1266`, four fields) and `Send`.
- **HOLD-ONLY** — the screen is recognized but no action may be taken from it; a human decides (identity, product, substitution, batch creation, refusal, save).
- **FAIL-CLOSED** — no screen identity; treat as hold and log.

---

## 1. Recognized wizard/Rx pages (`WorkflowPage()`, `[CODE]` `:1954–1972`)

`WorkflowSnapshot` reports `view = pages.FirstOrDefault() ?? "order_window"` (`[CODE]` `:2240`). When more than one page is visible, `work_queue` is dropped as a shell and a remaining ambiguity returns `CURRENT_ORDER_AMBIGUOUS` (`[CODE]` `:2209`).

| Page id | Detector values (`AutomationId` / `Name` / `ClassName`) | Snapshot roles read (`[CODE]` `:1941–1952`, `:2179–2197`) | Captions / buttons | UIA patterns (read → act) | Predecessors | Successors (`[DECOMP]`) | Authorization at `417c9f2` | Evidence gaps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `work_queue` | `ERxWorkQueueView`, `WorkQueueView` | PON; `backButtonText`, `nextButtonText`, `cancelButtonText` + `*Enabled` | `BackButton` `_Process Request`; `NextButton` `_Refuse Request`; `CancelButton` `_Quit` `[DECOMP]`; code enforces `Process Request` / `Refuse Request` via `QueueCaption` `[CODE]` `:924–926` | read: descendant label scan (`WizardButtonText` `:1984–2003`). act: `InvokePattern.Invoke()` only via `ProcessQueueOnce` `[CODE]` `:1041–1047` | Queue entry; wizard returns here from `ProcessNewRx` when Clip Mode is off `[DECOMP]` | `patient_selection` if `PatientResolved == false`; else `patient_orders` if `ShowPatientOrdersScreen`; else `product_selection` `[DECOMP]`; `_Refuse Request` → refusal flow (forbidden); `_Quit` → close | **guarded-click** (`_Process Request` only, behind Phase‑1 `evaluatePhaseOneAdvancement`); everything else read | Real WPF caption/focus exposure; selected folder/message type not read (`FolderTreeView`, `WorkQueueGridControl`, `TableView` not in `WorkflowFields`) `[DOC]`; row double-click (`SelectOrderCommand`) equivalence; `DoProductSelection` CIL precedence `[OPEN]` |
| `patient_selection` | `PatientSelectionView` | none mapped | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | none → no act | `work_queue` when patient unresolved, incl. the user's case of two residents matching name+DOB `[DOC]` | `patient_orders` (if enabled) else `product_selection` `[DECOMP]` | **HOLD-ONLY** — patient identity is never machine-chosen | Which controls list patients (grid/rows); what distinguishes no-match from multi-match; `Back` target; NONE of these controls are in `WorkflowFields` `[OPEN]` |
| `patient_orders` | `PatientOrdersView`, `ERxWorkQueuePatientOrdersView` | none mapped | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | none → no act | `patient_selection`, or `work_queue` when `ShowPatientOrdersScreen` `[DECOMP]` | `product_selection` (via `DoProductSelection`) `[DECOMP]` | **HOLD-ONLY** | When the screen is enabled; what rows/choices it offers and what a selection changes; controls and patterns `[OPEN]` |
| `product_selection` | `ProductSelectionView`, `ERxWorkQueueProductSelectionView`, `ERxWorkQueueProductSelectionHL7View` | `writtenDrug`, `selectedDrug`, `ndc`, `drug` | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | read: ValuePattern / TextPattern (+ `Name` fallback for `NdcLabel` `[CODE]` `:2021–2024`). act: none | `work_queue` or `patient_orders`; `Directions` Back returns here (`ScreenBeforeDirections ?? product_selection`) `[DECOMP]` | optional `generic_substitution` (`…HL7`), `biosimilar_substitution`, `house_stock`; otherwise `directions` `[DECOMP]` | **HOLD-ONLY** for clicks (product choice is clinical) | `SubstituteCheckEdit`, `ProductSelectionGridControl`, `CompoundGridControl` exist in XAML but are not read `[DOC]`; selection item ids/patterns `[OPEN]`; `DoProductSelection` precedence `[OPEN]` |
| `generic_substitution` | `GenericSubstitutionView`, `GenericSubstitutionHL7View` | none mapped | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | none → no act | `product_selection` (optional chain) `[DECOMP]` | `directions` `[DECOMP]` | **HOLD-ONLY** | Controls, default option, whether continuing without a choice is allowed `[OPEN]` |
| `biosimilar_substitution` | `BiosimilarSubstitutionView` | none mapped | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | none → no act | `product_selection` (optional) `[DECOMP]` | `directions` `[DECOMP]` | **HOLD-ONLY** | Same as above `[OPEN]` |
| `house_stock` | `HouseStockView` | none mapped | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | none → no act | `product_selection` (optional) `[DECOMP]` | `directions` `[DECOMP]` | **HOLD-ONLY** | What decision the screen carries; controls and patterns `[OPEN]` |
| `directions` | `DirectionsView`, `ERxWorkQueueDirectionsView` | `message_sig`, `order_sig`, `draft_sig`, `linked_sig`, `default_sig`, `structured_sig`, `batch`, `drug`, wizard buttons + `sigMode` | `_Back`, `_Next`, `_Cancel` `[DECOMP]`; `EditButton` (`_Edit`) is in `known` `[CODE]` `:1771`; `NewBatchButton` is **not**; neither is an authorized action or a snapshot role | read: ValuePattern / TextPattern; `sigMode` via SelectionItemPattern or TogglePattern `[CODE]` `:2192–2196`. act: none | `product_selection`, or a substitution/house-stock page `[DECOMP]` | `_Back` → `ScreenBeforeDirections ?? product_selection`; `_Next` → validation then `ProcessNewRx` → `rx_entry` `[DECOMP]` | **read only** | Validation error text is modal-only (`Error`, `Expanded Sig Text`); sticky `frmMainMenu.ERxBatch` carry-over vs displayed `batch`; real `WizardButtonText` behavior on WPF `[OPEN]` |
| `rx_entry` | `RxEntryViewControl`, `RxEntryView` | `quantity`, `days_supply`, `start_date`, `delivery_date`, `delivery_id`, `package_type`, `profileOnly`, `batch`, `drug`; label-fallback roles `admin_times`, `drug`, `quantity`, `days_supply`, `package_type`, `start_date`, `delivery_date`, `batch` `[CODE]` `:2180–2190` | not mapped | read: ValuePattern / TextPattern / TogglePattern (`profileOnly`); act: `ValuePattern.SetValue` + exact read-back (`FillDraft` `[CODE]` `:1250–1256`) and `Send` (`:1313–1320`) | `directions` `_Next` → `ProcessNewRx` `[DECOMP]` | technician Save; closing returns to queue `[DECOMP]` | **guarded-write** for the 4 reviewed fields (`quantity` → `days_supply` → `start_date` → `delivery_date`) under `BindDraft`; final save is technician-owned; everything else read | Seven controls absent from `WorkflowFields`: Cycle Fill, Unit Dose, Type=PRN, Refills, Total Qty Written, Dispensed Date, Stop/DC Date `[DOC]`; RxEntry buttons; DUR/allergy popups; PON visibility on final screen `[OPEN]` |
| `facility_selection` | `FacilitySelectionView` | none mapped | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | none → no act | not established `[OPEN]` | not established `[OPEN]` | **HOLD-ONLY** (mapped, unauthorized branch `[DOC]`) | Trigger conditions, controls, semantics `[OPEN]` |
| `admit_patient` | `AdmitPatientView` | none mapped | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | none → no act | not established `[OPEN]` | not established `[OPEN]` | **HOLD-ONLY** | Same `[OPEN]` |
| `order_selection` | `OrderSelectionView` | none mapped | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | none → no act | not established `[OPEN]` | not established `[OPEN]` | **HOLD-ONLY** | Same `[OPEN]` |
| `change_patient` | `ChangePatientView` | none mapped | `_Back`, `_Next`, `_Cancel` `[DECOMP]` | none → no act | not established `[OPEN]` | not established `[OPEN]` | **HOLD-ONLY** | Same `[OPEN]` |

---

## 1a. Detection vs. verified advancement — two different capabilities

`WorkflowPage()` (`:1954–1972`) can *name* 13 pages. `AdvancedPage()` (`[CODE]` `:989–1007`) — the only function that decides whether an invocation produced a verified successor — accepts just seven destinations (`:1005–1006`):

| Capability | Pages |
| --- | --- |
| **`AdvancedPage()`-verifiable destinations (7)** | `patient_selection`, `patient_orders`, `product_selection`, `generic_substitution`, `biosimilar_substitution`, `house_stock`, `directions` |
| **Detected by snapshot but NOT an advancement target (6)** | `work_queue` (entry screen, not a successor), `rx_entry` (reached through `ProcessNewRx`, not a wizard page advance), `facility_selection`, `admit_patient`, `order_selection`, `change_patient` |

Constraints inside `AdvancedPage()` beyond the page id:

- At `:1003` it calls `WorkflowPage(pages[0].automationId, "", pages[0].className)` — **Name-only matches are excluded**; a successor must match on AutomationId or ClassName.
- At `:999–1000` a `BackButton` still captioned `_Process Request` (`!= "_Back"`) means no progress.
- At `:1001–1002` exactly one new page must be visible, enabled, inside the wizard (`WorkflowWithin`), and differing from the pre-click page id.
- At `:1006` the queue must still be unobstructed (`QueueUnobstructed`).

Consequence for the runner: a page named by `workflow-snapshot.view` is **not** automatically a page whose transition can be verified. For the six non-target pages, success must be established by a different read-back contract (e.g. `rx_entry` arrival via field identity) or the step stays `INVOKED_UNVERIFIED` and holds.

---

## 2. Non-page and failure states (must be FAIL-CLOSED rows too)

| State | Where it comes from | Meaning | Required engine behaviour |
| --- | --- | --- | --- |
| `order_window` | `WorkflowSnapshot.view` when `pages` is empty `[CODE]` `:2240` | Snapshot OK but no recognized page (e.g. queue shell only) | Treat as UNKNOWN screen: hold, log observed automationIds, do not click |
| unknown page | `WorkflowPage()` returns `""` for every visible view `[CODE]` `:1954–1972` | An unmapped subscreen/modal frame | Hold; record `seenAutomationIds`; add a row to this atlas before authorizing anything |
| `CURRENT_ORDER_UNAVAILABLE` / `CURRENT_ORDER_AMBIGUOUS` | `WorkflowSnapshot` `[CODE]` `:2154`, `:2209` | 0 or >1 outer order scopes | Hold; no action |
| `PON_AMBIGUOUS`, `ORDER_CHANGED`, `WINDOW_UNAVAILABLE`, `FRAMEWORK_NOT_RESPONDING`, `READ_LIMIT` (partial) | `WorkflowSnapshot` / `WorkflowFailure` `[CODE]` `:2112–2243` | Identity or read budget failure | Hold; never retry a write on a failure to verify |
| `association: unpaired` | `[CODE]` `:2242` | Snapshot OK but no single PON observed | Preparation allowed? No — hold before any write (`BindDraft` already requires unique PON `[CODE]` `:1169` ) |

---

## 3. Owned-window / modal rows (`OrdinaryPreview()`, `[CODE]` `:2031–2057`; inventory `[DOC]`)

`WorkflowSnapshot.preview` returns one of these codes. Only `EXPANDED_SIG_TEXT` is currently read; every other code returns `previewBlocked = true`.

| Modal code | Window title | Trigger (`[DECOMP]`) | Authorization | Notes / gaps |
| --- | --- | --- | --- | --- |
| `EXPANDED_SIG_TEXT` | `Expanded Sig Text` | Directions `_Next` when SIG > 140 chars (Yes/No confirm) | **HOLD-ONLY for clicks** (text is readable; buttons are not an authorized action) | `preview.code = OK`, `modalKind = EXPANDED_SIG_TEXT`, `association: unpaired` `[CODE]` `:2095`; the Yes/No choice is technician-owned `[DECOMP]` |
| `BLOCKING_ERROR_MODAL` | `Error` | directions validation (empty SIG / structured required / zoning), waiting-for-clarification renewal, queue message/parse errors `[DECOMP]` | **HOLD-ONLY** — never dismiss | Error body text is not read (fixed code only) |
| `DC_ORDER_CONFIRMATION_MODAL` | `D/C Order` | `CancelRx` with `RxNumber > 0` on `work_queue` `[DECOMP]` | **HOLD-ONLY** | CancelRx never on the NewRx automation path |
| `ABORT_PROCESSING_MODAL` | `Abort Processing` | Clip-mode quit prompt `[DECOMP]` | **HOLD-ONLY** | — |
| `SESSION_TIMEOUT_MODAL` | `Processing Time Expired` | queue session timeout (system option 473) `[DECOMP]` | **HOLD-ONLY** then reset | OK closes window `[DECOMP]`; treat session as ended |
| `CONFIRMATION_MODAL` | `Confirmation` | `RefuseERxRequest` confirm `[DECOMP]` | **HOLD-ONLY** | Should never appear if `NextButton` is never clicked on `work_queue` |
| `UNEXPECTED_OWNED_MODAL` | any other title | includes `StructuredSigModalView`, `SelectGenericWindow` (`Select Direction...`), `ConfirmPrinterView`, `ERxSelectFolderModalView`, `CreatePrescriptionBatchView`, `FrameworkEcmPopup`, DUR/allergy/duplicate dialogs `[DOC]` | **HOLD-ONLY** | Needs titles/classes/control ids from a workstation dump; currently one generic code |
| `AMBIGUOUS_DIALOGS` | ≥2 owned top-level windows | e.g. tooltip/dropdown + modal | **HOLD-ONLY** | Stage 3 notes tooltips/popups can be misclassified as owned dialogs `[DOC]` |
| `READ_LIMIT` / `NONE` | modal scan budget / no owned dialog | — | `READ_LIMIT`: hold. `NONE`: proceed with snapshot page evaluation | — |

---

## 4. Controls named in the audit docs but NOT in `WorkflowFields` at `417c9f2`

From the Stage 3 inventory (`[DOC]`, `audit-comms/STAGE-3-UIA-MODAL-INVENTORY-2026-12-05.md` §2.2) — still true at `417c9f2` except where noted:

- **Directions:** `EditButton` (`_Edit`, structured SIG editor) — present in the `known` set `[CODE]` `:1771` (the inventory's "not in known" is stale) but not a snapshot role; `NewBatchButton` (`_New`, opens `CreatePrescriptionBatchView`) — **not** in `known` at `:1771`, not a snapshot role, must never be invoked; `AppendDefaultButton` is in `known` but is not a snapshot role. Neither `EditButton` nor `NewBatchButton` nor `AppendDefaultButton` is an authorized automated action. `FolderTreeView`, `WorkQueueGridControl`, `TableView` (folder/message-type reads).
- **Product Selection:** `ProductSelectionGridControl`, `SubstituteCheckEdit`, `CompoundGridControl`.
- **Rx Entry:** `Cycle Fill`, `Unit Dose`, `Type` (PRN), `Refills`, `Total Qty Written`, `Dispensed Date`, `Stop/DC Date` (RXEntry XAML not decompiled).
- **Work Queue:** selected folder / selected message type are not read. In the field traversal, `ERxGrid` is special-cased into `scope.grids` for the separate bounded grid reader (`[CODE]` `:2174`); `ControlType.DataGrid` generally plus the ids `ERxOrderGrid`, `ERxPatientOrderGrid`, `PatientOrdersGrid`, `FolderGridControl` are excluded from field traversal (`[CODE]` `:2175`).

**Doc-vs-code updates recorded while compiling this atlas:**
- Stage 3 §2.1 lists 8 subscreens as "not in `WorkflowPage()`"; at `417c9f2` all 13 pages in §1 are mapped in `WorkflowPage()` (`[CODE]` `:1961–1968`) and their View names are in `known` (`:1771`).
- Stage 1's note that substitution pages have no distinct labels is superseded: `generic_substitution`, `biosimilar_substitution`, `house_stock` are returned by `WorkflowPage()` at `417c9f2`.

---

## 5. What a workstation dump must supply (one record per page)

For each page in §1, using the existing read-only helpers (`inspect` returns `supportedPatterns` + `toggleState` per control, `[CODE]` `:256–262`; `workflow-snapshot` returns `view`, `fields`, `unavailable`, `unavailableReasons`, `sigMode`, `preview`, `association`, `[CODE]` `:2240–2243`):

1. `view` id and the exact detector match (AutomationId or ClassName) seen.
2. Every visible control: `automationId`, `className`, `controlType`, `name`/label, `supportedPatterns[]`, `toggleState`, `enabled`, `isOffscreen`, and for buttons the resolved caption.
3. For each wizard button: `AutomationId` (`BackButton`/`NextButton`/`CancelButton`) **and** the caption actually exposed, to re-prove the label mapping per page.
4. One observed predecessor→successor pair (consecutive `workflow-snapshot` views across one manual click), and whether the clicked control was enabled/visible.
5. Any owned dialog that appeared: title, owner, class, and whether the snapshot returned `AMBIGUOUS_DIALOGS`/`UNEXPECTED_OWNED_MODAL`.

No PHI: dummy orders only; values not required for the atlas (roles and control identity are enough).

---

## 6. Related documents

- `docs/FULLAUTO-RECOVERY-CONTRACT.md` (`@astra-6-3-latest`) — restart rules, unique attempt ID persisted before dispatch, dispositions `NOT_INVOKED` / `INVOKED_UNVERIFIED` / `VERIFIED` / `HUMAN_TAKEOVER`, incident file contract.
- `docs/SCREEN-TRANSITION-COVERAGE-MATRIX.md` — synthetic scenario matrix (normal, optional, modal, identity mismatch, delayed transition, technician intervention, incomplete read-back, and the six recovery scenarios) traced to the pages in this atlas.
- `audit-comms/STAGE-3-UIA-MODAL-INVENTORY-2026-12-05.md`, `audit-comms/STAGE-1-ERX-SCREEN-AUDIT.md` — decompiled transition and modal evidence.
