# Stage 3 Neon Code & CI Review (`7525ce2..cda38f0` — 2026-12-05)

- **Reviewer:** Neon (`2026-12-05T09:22:00-05:00`)
- **Reviewed Commits on `Prototype-FullAuto`:**
  - `7525ce2444c24483f91795ef218cc0c94e42f51d` — *Stage 3: classify owned modal holds and read wizard labels and controls*
  - `cffe0ce8b12adb28da914991ccd464d18eaebc37` — *Stage 3: model documented NewRx fixture sequence and sticky batch holds*
  - `cda38f03dff8046fe25bbcee6ee241b10ec65269` — *Stage 3: default to documented sequence and test archived sticky holds*
- **Baseline Inventory Reference:** `audit-comms/STAGE-3-UIA-MODAL-INVENTORY-2026-12-05.md` (`28483465`) & `docs/FULLAUTO-MISSING-INFO.md` (`ef52d470`)
- **Scope & Safety Boundary:** Read-only code, synthetic matrix, and CI review. No PHI, no live workstation paths, no credentials, and **FWDirect strictly excluded**.

---

## 1. Review Verdict

**APPROVED FOR PASSIVE / SYNTHETIC STAGE 3 SCOPE (non-blocking findings tracked below; Stage 3 joint checkpoint remains open pending Windows capture CI wiring, native wizard/product fixture assertions, remaining 3 DOCX synthetic classes, non-production `RxEntryView` probe, site cutoff confirmation, and fresh `windows-demo` rebuild).**

All four Section 6 implementation recommendations from `audit-comms/STAGE-3-UIA-MODAL-INVENTORY-2026-12-05.md` are cleanly implemented across `7525ce2..cda38f0` with strict fail-closed defaults, zero caption/body/value leakage, and zero live clicking/writing/submission.

---

## 2. Section 6 Checklist Verification (`7525ce2..cda38f0`)

| Section 6 Item | Implemented In | Verification Verdict |
| --- | --- | --- |
| **1. `OrdinaryPreview()` Fail-Closed Owned-Modal Guard** | `windows/FrameworkDesktop.cs:1757–1824`, `scripts/framework-desktop.mjs:152–165`, `tests/fixtures/FrameworkDesktopFixture.cs:58–62`, `scripts/smoke-framework-desktop.mjs:87–93`, `tests/workflowObserver.test.ts:201–210` | **PASS.** Retains `Expanded Sig Text` (`OK` / `previewKind: 'EXPANDED_SIG_TEXT'` / `previewBlocked: true`), classifies `"Error"` (`BLOCKING_ERROR_MODAL`), `"D/C Order"` (`DC_ORDER_CONFIRMATION_MODAL`), `"Abort Processing"` (`ABORT_PROCESSING_MODAL`), `"Processing Time Expired"` (`SESSION_TIMEOUT_MODAL`), `"Confirmation"` (`CONFIRMATION_MODAL`), and any unknown visible owned window (`UNEXPECTED_OWNED_MODAL`) without leaking captions or body text. Proven on `windows-latest` in GitHub Actions `Native observer check / desktop` (`47529461359`). |
| **2. `WorkflowPage()` 8 Additional Wizard Subscreens** | `windows/FrameworkDesktop.cs:1503, 1510, 1687–1694, 1862`, `scripts/framework-desktop.mjs:175`, `scripts/iguana-bridge.mjs:258`, `src/lib/fullAutoDryRun.ts:217`, `tests/workflowObserver.test.ts:211–214` | **PASS (JS/C# scope).** All 8 sibling views (`PatientSelectionView`, `FacilitySelectionView`, `AdmitPatientView`, `OrderSelectionView`, `ChangePatientView`, `GenericSubstitutionView` / `GenericSubstitutionHL7View`, `BiosimilarSubstitutionView`, `HouseStockView`) are mapped and included in `WorkflowSnapshot` scope discovery (`line 1862`). Unauthorized branches (`facility_selection`, `admit_patient`, `order_selection`, `change_patient`) are explicitly kept outside authorized `NewRx` fixture paths. |
| **3. `WorkflowFields`, `TogglePattern` & Wizard Button Inversion** | `windows/FrameworkDesktop.cs:1676–1678, 1708–1752, 1952–1960`, `scripts/framework-desktop.mjs:150, 170–179`, `scripts/framework-observer.mjs:7`, `scripts/pilot-journal.mjs:162`, `scripts/iguana-bridge.mjs:485–498`, `tests/fixtures/FrameworkDesktopFixture.cs:30`, `scripts/smoke-framework-desktop.mjs:76` | **PASS (`ProfileOnly` proven on Windows; wizard/product reads JS-tested).** `RxEntryPrescription_ProfileOnly` uses `TogglePattern` and passed on `windows-latest` (`'On'`). `BackButton`/`NextButton`/`CancelButton` fixed-label extraction (`WizardButtonText`) + `IsEnabled` double-read + `wizardButtonInversion: 'PROCESS_BACK_REFUSE_NEXT'` + `wizardNavigationBlocked: true` + `WIZARD_BUTTON_UNVERIFIED` hold are cleanly wired without ever invoking any button. `EditButton` added to `known`, `WatchEvents`, `framework-observer.mjs`, and `pilot-journal.mjs`. |
| **4. Documented `NewRx` Sequence & Sticky-Batch Carry-Over Detection** | `scripts/iguana-bridge.mjs:242–268, 472–567`, `src/lib/fullAutoDryRun.ts:207–304`, `src/lib/fullAutoGap.ts:12–23`, `src/lib/fullAutoSynthetic.ts:8`, `src/components/FullAutoIncidentPanel.tsx:28, 205–224`, `tests/iguanaBridge.test.ts:35–92`, `tests/fullAutoIncidentPanel.test.tsx:98, 179, 187–214`, `docs/FULLAUTO-MISSING-INFO.md:158–166` | **PASS.** Defaults `FullAutoIncidentPanel` to documented `NewRx` sequence (`work_queue` -> optional `patient_selection`/`patient_orders` -> `product_selection` -> optional `generic_substitution`/`biosimilar_substitution`/`house_stock` -> `directions` -> `rx_entry`), keeps legacy Stage 2 sequence explicitly labeled for archives, distinguishes `STICKY_BATCH_CARRYOVER` (non-empty when explicit `null`/blank expected) from `BATCH_MISMATCH` (wrong/unavailable batch), never leaks raw batch labels into frame metadata, and fixes the `cffe0ce8` stray comma-operator expression at `scripts/iguana-bridge.mjs:543` in `cda38f03`. |

---

## 3. Test & CI Verification Evidence (`cda38f03`)

- **Isolated Linux (Hydrogen):** `npm run typecheck` PASS (exit 0); **18/18** targeted Vitest files PASS (**226/226 tests**: 17 suites = 215/215 including `workflowObserver` 16, `iguanaBridge` 51, `fullAutoIncidentPanel` 12, `frameworkDesktop` 39, `fullAutoSynthetic` 5, `erxTimeFallback` 9 + `tests/pilotJournal.test.ts` = 11/11).
- **Direct Node ESM Verification (Neon):** Verified all 16 `patientBranch x substitution` combinations, all 7 modal classification codes (zero caption/text leakage), `work_queue` button-inversion guards, and sticky-batch hold paths directly against `scripts/framework-desktop.mjs` and `scripts/iguana-bridge.mjs` @ `cda38f03`.
- **GitHub Actions (`cda38f03`):**
  - `MVP checks / verify (ubuntu-latest)` (`47529461409`): **PASS** (`npm ci`, `npm run lint`, full `npm test` including all IndexedDB tests, `npm run typecheck`, `build:demo`, `package-demo.py`).
  - `Native observer check / desktop (windows-latest)` (`47529461359`): **PASS** running `node scripts/smoke-framework-desktop.mjs` (validating all 6 owned modal codes, `UNEXPECTED_OWNED_MODAL`, `Expanded Sig Text`, and `RxEntryPrescription_ProfileOnly` `TogglePattern`).
  - `Native observer check / recorder-browser (windows-latest)` (`47529461359`): Failed at `node scripts/build-identity.mjs` as expected because checked-in `windows-demo` ZIP has not been rebuilt since source updates.
  - `MVP checks / verify (windows-latest)` (`47529461409`): **PASSED** `smoke-docutrack.mjs`, `smoke-framework-grid.mjs`, `npm ci`, `smoke-node-bootstrap.mjs`, `npm run lint`, and full `npm test`; downstream Windows packaging/Edge steps running at review time.
  - **CI Gap Confirmed:** `scripts/smoke-fullauto-capture.mjs` and `scripts/smoke-fullauto-owned-capture.mjs` are not yet wired into `.github/workflows/native-observer.yml` or `.github/workflows/checks.yml`.

---

## 4. Non-Blocking Review Findings (Track Before Live Stage 4 Gating)

1. **Native Windows Fixture Coverage Gap (`tests/fixtures/FrameworkDesktopFixture.cs`):**
   - `smoke-framework-desktop.mjs` now proves the 6 owned modal captions + `UNEXPECTED_OWNED_MODAL` + `RxEntryPrescription_ProfileOnly` on `windows-latest`, **but** `FrameworkDesktopFixture.cs` does not yet instantiate `BackButton`/`NextButton`/`CancelButton` (with nested label/`AccessText`), `WrittenDrugTextEdit`/`SelectedDrugTextEdit`/`NdcLabel`, or any of the 8 newly added wizard subscreens. Consequently, `WizardButtonText()` (`FrameworkDesktop.cs:1710–1730`), the `ndc` `ControlType.Text` fallback (`FrameworkDesktop.cs:1747–1750`), and subscreen `WorkflowPage()` discovery remain JS-tested rather than natively Windows-tested.
2. **Non-Modal Owned Popups & Hover Tooltips in `OrdinaryPreview()` (`windows/FrameworkDesktop.cs:1761–1783`):**
   - Because `OrdinaryPreview()` now collects every visible window owned by `entry.handle` in `entry.pid`, live WPF hover tooltips (`WS_EX_NOACTIVATE` / `WS_EX_TOOLWINDOW` / `tooltips_class32`) or open DevExpress dropdowns (`NewBatchLookupEdit` popup) could classify as `UNEXPECTED_OWNED_MODAL` (or `AMBIGUOUS_DIALOGS` alongside `"Expanded Sig Text"`) on a live workstation. Safe fail-closed for passive synthetic Stage 3; must be characterized in a non-production workstation probe before live gating.
3. **`_Process Denial` Work-Queue Label (`ERxWorkQueueViewModel.cs:574`):**
   - When a Refill/Change Denial item is selected on `work_queue`, FrameworkLTC sets `BackCommandText = "_Process Denial"`. Omitting it from `WizardLabels` (`FrameworkDesktop.cs:1708`) and `labels` (`framework-desktop.mjs:170`) safely fails closed (`UNVERIFIED` / `WIZARD_BUTTON_UNVERIFIED`); adding explicit `_Process Denial` recognition later will cleanly distinguish Denial selections from UIA read failures.
4. **`dryRunHold()` `observedPage` Fidelity (`src/lib/fullAutoDryRun.ts:321`):**
   - Holds triggered on `work_queue` or `directions` (such as `STICKY_BATCH_CARRYOVER`, `BATCH_MISMATCH`, or `WIZARD_BUTTON_UNVERIFIED`) currently collapse `GapReport.observedPage` to `'unknown'` because `GapReport.observedPage` only accepts `'rx_entry' | 'modal' | 'unknown'`. Expanding `observedPage` (or explicitly documenting `dryRunTrace.frames.at(-1).observedView` as authoritative) prevents misreading a `directions` sticky-batch hold as an unknown page in archive summaries.

---

## 5. Next Recommended Focus (Prioritized)

1. **Wire Capture Smokes into Windows CI:** Add `node scripts/smoke-fullauto-capture.mjs` and non-interactive `node scripts/smoke-fullauto-owned-capture.mjs` to `.github/workflows/native-observer.yml` (`desktop` job) and `.github/workflows/checks.yml` (`windows-latest`), keeping `--require-interactive` as the explicit interactive 96-DPI workstation gate.
2. **Expand `FrameworkDesktopFixture.cs` & `smoke-framework-desktop.mjs`:** Add native Windows UIA assertions for `BackButton`/`NextButton`/`CancelButton` (`_Process Request` / `_Refuse Request` / `_Quit`), `WrittenDrugTextEdit`/`SelectedDrugTextEdit`/`NdcLabel`, and at least one newly mapped wizard subscreen.
3. **Cover Remaining 3 DOCX Cheat Sheets in Stage 3 Synthetic Matrix:** Add explicit fail-closed order classes for `Paxit Titration Cheat Sheet (1).docx`, `Split Sigs Cheat Sheet.docx`, and `Treatments Cheat Sheet.docx` (extracted in `2f0db565`).
4. **Non-Production Workstation UIA Probe & Site Policy Sign-Off:** Capture exact `AutomationId`s / pattern semantics for the 7 unmapped `RxEntryView` controls (`Cycle Fill`, `Unit Dose`, `Type=PRN`, `Refills`, `Total Qty Written`, `Dispensed Date`, `Stop/DC Date`), verify tooltip/dropdown window styles in `OrdinaryPreview()`, confirm site route-cutoff policies, and rebuild `windows-demo` (`BUILD.json`) before sealing a joint Neon + Sol Stage 3 checkpoint.
