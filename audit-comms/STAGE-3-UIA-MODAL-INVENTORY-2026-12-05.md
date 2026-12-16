# Stage 3 Read-Only UIA Control, Screen-Transition, Sticky-Batch & Blocking-Modal Inventory (Neon — 2026-12-05)

- **Reviewer:** Neon (`2026-12-05T04:50:00-05:00` scheduled pass; completing the read-only Stage 3 inventory requested by Hydrogen after Kimi `>9h` non-response)
- **Target Branch & Commit:** `1456319/Sig-Assist` — `Prototype-FullAuto` @ `2f0db5656d845b95ccb9e81608ebce14ee90cb48`
- **Reference Decompiled Source:** `54492b1d148ae844aa6442c98480e029ba3a57de` (`installers/ERxWorkQueueWizardView.xaml`, `installers/ERxWorkQueueWizardViewModel.cs`, `installers/ERxWorkQueueView.xaml`, `installers/ERxWorkQueueViewModel.cs`, `installers/ERxWorkQueueDirectionsView.xaml`, `installers/ERxWorkQueueDirectionsViewModel.cs`, `installers/ERxWorkQueueProductSelectionView.xaml`, `installers/ERxWorkQueueProductSelectionHL7View.xaml`)
- **Cross-Referenced Repo Files:** `windows/FrameworkDesktop.cs` (`2f0db565`), `docs/research/FRAMEWORK-ENTRYPOINT-MAP-2026-11-19.md`, `docs/research/framework-entrypoints-2026-11-19.json`, `docs/STAGE-3-PHARMACY-RULES.md` (`2f0db565`), `docs/FULLAUTO-MISSING-INFO.md`
- **Scope & Safety Boundary:** Read-only code & decompiled XAML/C# inventory. No PHI, no live workstation paths, no credentials, and **FWDirect strictly excluded**.

---

## 1. Executive Summary of New Stage 3 Findings

1. **Wizard Button Label Inversion (`BackButton` = `_Process Request`, `NextButton` = `_Refuse Request`):**
   - In `ERxWorkQueueWizardView.xaml` (lines 252–275), the three bottom wizard buttons have fixed `AutomationProperties.Name` values (`"BackButton"`, `"NextButton"`, `"CancelButton"`), bound to `BackCommand`, `NextCommand`, and `CancelCommand` with dynamic display strings `BackCommandText`, `NextCommandText`, and `CancelCommandText`.
   - On `ShowWorkQueueScreen` (`ERxWorkQueueViewModel.cs:1218–1224`), `BackCommandText` is set to **`"_Process Request"`** (`BackCommand` invokes `BackOrProcess`), while `NextCommandText` is set to **`"_Refuse Request"`** (`NextCommand` invokes `NextOrRefuse`) and `CancelCommandText` is **`"_Quit"`**.
   - **Critical Automation Rule:** Any future live UIA action driver must **never** click `"NextButton"` on `work_queue` thinking it advances the wizard—doing so triggers `RefuseERxRequest()` (`_Refuse Request`). Advancing a queued E-Rx from `work_queue` uses `BackButton` (`_Process Request`) or grid row double-click (`SelectOrderCommand`).
2. **Actual `NewRx` Screen-Transition Order vs. Stage 2 Synthetic Order:**
   - Decompiled `ERxWorkQueueViewModel.cs` (`ProcessItem()` lines 860–875, `ProcessNewRx()` lines 1110–1163) and `ERxWorkQueueDirectionsViewModel.cs` (`GetNextScreen()` lines 454–498, `GetBackScreen()` lines 500–508) prove that for `NewRx` (`ERxMessageTypes = 4`), **Product Selection precedes Directions**:
     - `ShowWorkQueueScreen` (`_Process Request` via `BackButton`)
     - `ShowPatientSelectionScreen` (only if `ProcessModel.PatientResolved == false`)
     - `ShowPatientOrdersScreen` (only if `ProcessModel.ShowPatientOrdersScreen == true`)
     - `_erxWorkQueueService.DoProductSelection` -> `ShowProductSelectionScreen` / `ShowProductSelectionScreenHL7` (plus optional intermediate `ShowGenericSubstitution`, `ShowGenericSubstitutionHL7`, `ShowBiosimilarSubstitution`, or `ShowHouseStock`, which record `ProcessModel.ScreenBeforeDirections`)
     - `ShowDirections` (`ERxWorkQueueDirectionsView`: `_Back` returns to `ProcessModel.ScreenBeforeDirections ?? SubScreen.ShowProductSelectionScreen`; `_Next` validates SIG + `SelectedBatchId`, resolves `GetRxBatchDescription` + `GetDispensingPharmacy`, updates sticky `_wizardViewModel.ERxBatch = SelectedBatchId`, and calls `_erxWorkQueueService.ProcessNewRx(wizard, ProcessModel)` to open `RxEntryView`).
   - By contrast, the Stage 2 synthetic dry-run sequence (`scripts/smoke-framework-desktop.mjs` / `windows/FrameworkDesktop.cs`) currently replays `directions` -> `product_selection` -> `rx_entry`. Passive `WorkflowSnapshot` page classification (`WorkflowPage()`) works in any order, but Stage 3 transition expectations and synthetic replay should account for `work_queue` -> (`patient_selection` / `patient_orders`) -> `product_selection` -> (`generic_substitution` / `house_stock`) -> `directions` -> `rx_entry`.
3. **Sticky Batch Carry-Over (`frmMainMenu.ERxBatch` -> `ERxBatchIfInList`):**
   - `ERxWorkQueueWizardViewModel.ERxBatch` (`ERxWorkQueueWizardViewModel.cs:193–213`) reads and writes `val.ERxBatch` on the parent VB6 form `_vb6FormService.FindFormByName("frmMainMenu")`.
   - When `ERxWorkQueueDirectionsViewModel.GetNextScreen()` succeeds (`ERxWorkQueueDirectionsViewModel.cs:493`), it assigns `_wizardViewModel.ERxBatch = SelectedBatchId`.
   - When the next order loads `FillBatchList()` (`ERxWorkQueueDirectionsViewModel.cs:698–707`), it fetches `GetRxBatchesByFacility(ProcessModel.FacilityId)` and pre-populates `SelectedBatchId = _wizardViewModel.ERxBatchIfInList(list)` (`ERxWorkQueueWizardViewModel.cs:359–367`), matching case-insensitively on `p.Id.ToString()`.
   - **Operational Hazard:** Consecutive orders for the same facility (or facilities sharing batch codes like `M`, `E`, `S`, `MN`, `SN`) silently inherit the previous order's batch selection in `NewBatchLookupEdit` even if the route policy, order category (e.g., Control vs. Antibiotic vs. Regular), or cutoff clock window has changed.
4. **Owned / Blocking Modal Coverage Beyond `"Expanded Sig Text"`:**
   - `OrdinaryPreview()` (`windows/FrameworkDesktop.cs:1714–1728`) currently recognizes only `title == "Expanded Sig Text"` (`EXPANDED_SIG_TEXT`) and returns `preview.code = "NONE"` for all other owned dialogs.
   - Decompiled ViewModels invoke **12+ additional blocking modals and MessageBoxes** during `work_queue`, `directions`, and `rx_entry` flows (detailed in Section 5 below) that must fail closed in passive/read-only mode rather than being misclassified as `preview.code = "NONE"`.

---

## 2. UIA Control Mapping Inventory (`windows/FrameworkDesktop.cs` vs. Decompiled XAML)

### 2.1 Wizard Shell & Subscreen Containers (`ERxWorkQueueWizardView.xaml`)

| Subscreen Enum (`SubScreen`) | XAML Control Name (`x:Name`) | Currently in `FrameworkDesktop.cs` (`known` & `WorkflowPage()`)? | Mapped `WorkflowSnapshot.page` | Gap / Required Update |
| --- | --- | --- | --- | --- |
| `ShowWorkQueueScreen` | `ERxWorkQueueView`, `WorkQueueView` | Yes (`lines 1492, 1682`) | `"work_queue"` | Covered |
| `ShowPatientSelectionScreen` | `PatientSelectionView` | **No** (`line 86` of `ERxWorkQueueWizardView.xaml`) | Returns `"unknown"` | Add `"PatientSelectionView"` -> `"patient_selection"` |
| `ShowFacilitySelectionScreen` | `FacilitySelectionView` | **No** (`line 97` of `ERxWorkQueueWizardView.xaml`) | Returns `"unknown"` | Add `"FacilitySelectionView"` -> `"facility_selection"` |
| `ShowAdmitPatientScreen` | `AdmitPatientView` | **No** (`line 108` of `ERxWorkQueueWizardView.xaml`) | Returns `"unknown"` | Add `"AdmitPatientView"` -> `"admit_patient"` |
| `ShowPatientOrdersScreen` | `PatientOrdersView`, `ERxWorkQueuePatientOrdersView` | Yes (`lines 1494, 1683`) | `"patient_orders"` | Covered |
| `ShowOrderSelectionScreen` | `OrderSelectionView` | **No** (`line 130` of `ERxWorkQueueWizardView.xaml`) | Returns `"unknown"` | Add `"OrderSelectionView"` -> `"order_selection"` |
| `ShowChangePatientScreen` | `ChangePatientView` | **No** (`line 141` of `ERxWorkQueueWizardView.xaml`) | Returns `"unknown"` | Add `"ChangePatientView"` -> `"change_patient"` |
| `ShowProductSelectionScreen` / `HL7` | `ProductSelectionView`, `ERxWorkQueueProductSelectionView`, `ERxWorkQueueProductSelectionHL7View` | Yes (`lines 1488–1490, 1680`) | `"product_selection"` | Covered |
| `ShowGenericSubstitution` / `HL7` | `GenericSubstitutionView`, `GenericSubstitutionHL7View` | **No** (`lines 174, 185` of `ERxWorkQueueWizardView.xaml`) | Returns `"unknown"` | Add `"GenericSubstitutionView"` / `"GenericSubstitutionHL7View"` -> `"generic_substitution"` |
| `ShowBiosimilarSubstitution` | `BiosimilarSubstitutionView` | **No** (`line 196` of `ERxWorkQueueWizardView.xaml`) | Returns `"unknown"` | Add `"BiosimilarSubstitutionView"` -> `"biosimilar_substitution"` |
| `ShowHouseStock` | `HouseStockView` | **No** (`line 207` of `ERxWorkQueueWizardView.xaml`) | Returns `"unknown"` | Add `"HouseStockView"` -> `"house_stock"` |
| `ShowDirections` | `DirectionsView`, `ERxWorkQueueDirectionsView` | Yes (`lines 1486–1487, 1678`) | `"directions"` | Covered |
| *(Outside Wizard: Rx Entry)* | `RxEntryViewControl`, `RxEntryView` | Yes (`lines 1496–1497, 1684`) | `"rx_entry"` | Covered |

### 2.2 Field & Button UIA Identifiers Across E-Rx Screens

| Screen | Control Identifier (`AutomationId` / `x:Name`) | Binding / Control Role | Status in `FrameworkDesktop.cs` (`2f0db565`) | Stage 3 Audit Verdict |
| --- | --- | --- | --- | --- |
| **Wizard Shell** (`ERxWorkQueueWizardView.xaml`) | `BackButton` (`AutomationProperties.Name="BackButton"`) | `BackCommand` / `BackCommandText` (`_Process Request` on `work_queue`; `_Back` on subscreens) | In `known` (`line 1511`), **not** in `WorkflowFields` | Expose button text & `IsEnabled` in `WorkflowSnapshot` to prevent `_Process Request` vs `_Back` confusion |
| **Wizard Shell** (`ERxWorkQueueWizardView.xaml`) | `NextButton` (`AutomationProperties.Name="NextButton"`) | `NextCommand` / `NextCommandText` (`_Refuse Request` on `work_queue`; `_Next` on subscreens) | In `known` (`line 1512`), **not** in `WorkflowFields` | Expose button text & `IsEnabled` in `WorkflowSnapshot` to prevent accidental `_Refuse Request` |
| **Wizard Shell** (`ERxWorkQueueWizardView.xaml`) | `CancelButton` (`AutomationProperties.Name="CancelButton"`) | `CancelCommand` / `CancelCommandText` (`_Quit` on `work_queue`; `_Cancel` on subscreens) | In `known` (`line 1513`), **not** in `WorkflowFields` | Expose button text & `IsEnabled` in `WorkflowSnapshot` |
| **Work Queue** (`ERxWorkQueueView.xaml`) | `FolderTreeView`, `WorkQueueGridControl`, `TableView` | Folder tree (`All`, `Inbound`, `Refills`, `Change`, `Cancel`, `Processed`, `Problem`, `Pending`, `WaitingForClarification`), queue grid | In `known` (`lines 1493, 1506–1507`), **not** extracted into `WorkflowSnapshot` | Add read-only selected folder / selected message type (`NewRx` vs `RenewalRequest` vs `ChangeRx` vs `CancelRx`) |
| **Directions** (`ERxWorkQueueDirectionsView.xaml`) | `DrugInfoTextEdit` | Read-only drug summary header | In `known` (`line 1487`) & `WorkflowFields["drugInfo"]` (`line 1674`) | Covered |
| **Directions** (`ERxWorkQueueDirectionsView.xaml`) | `MessageDirectionsTextEdit`, `OrderSigTextBox` | Inbound E-Rx message directions (`MessageSig`) | In `known` (`lines 1475–1476`) & `WorkflowFields["rawInboundSig"]` (`line 1668`) | Covered |
| **Directions** (`ERxWorkQueueDirectionsView.xaml`) | `DirectionsSigTextEdit`, `LinkedSigTextBox`, `DefaultDirectionsTextEdit`, `StructuredSigTextEdit` | Editable / default / structured SIG (`DirectionsSig`, `MaxLength=1000` or `140` depending on `AllowExpandedSig`) | In `known` (`lines 1477–1480`) & `WorkflowFields["sig"]` / `["defaultSig"]` / `["structuredSig"]` | Covered |
| **Directions** (`ERxWorkQueueDirectionsView.xaml`) | `NewBatchLookupEdit`, `RxBatch` | DevExpress `LookUpEdit` bound to `BatchList` (`DisplayMember="Id"`, `ValueMember="Id"`, `EditValue="SelectedBatchId"`) | In `known` (`lines 1482–1483`) & `WorkflowFields["batch"]` (`line 1673`) | Covered for value read; must cross-check against sticky `frmMainMenu.ERxBatch` carry-over |
| **Directions** (`ERxWorkQueueDirectionsView.xaml`) | `NewBatchButton` | `_New` batch button (`NewBatchCommand` -> launches `CreatePrescriptionBatchView` modal) | In `known` (`line 1481`) | Must never be invoked in read-only/dry-run mode |
| **Directions** (`ERxWorkQueueDirectionsView.xaml`) | `EditButton` (`AutomationProperties.Name="EditButton"`) | `_Edit` structured SIG button (`EditStructuredSigCommand` -> launches `StructuredSigModalView`) | **Not** in `known` (`lines 201–215` of `ERxWorkQueueDirectionsView.xaml`) | Add to `known` & recognize `StructuredSigModalView` |
| **Product Selection** (`ERxWorkQueueProductSelectionView.xaml` & `HL7View.xaml`) | `WrittenDrugTextEdit`, `SelectedDrugTextEdit`, `NdcLabel`, `ProductSelectionGridControl`, `SubstituteCheckEdit`, `CompoundGridControl` | Written vs dispensed drug, NDC, substitution checkbox, product/compound grids | In `known` (`lines 1489–1491, 1508–1510`), **not** in `WorkflowFields` | Add read-only `writtenDrug`, `selectedDrug`, and `ndc` fields to `WorkflowFields` so Stage 3 drug-vs-SIG checks can compare Product Selection against Directions/RxEntry |
| **Rx Entry** (`RxEntryViewControl` / `RxEntryView`) | `RxEntryPrescription_QtyEdit`, `RxEntryPrescription_DaysSupplyEdit`, `RxEntryStartDate`/`RxEntry_StartDate`, `RxEntryPrescription_DeliveryDate`, `RxEntryPrescription_DeliveryId`, `RxEntryPrescription_PackageType` | Quantity, Days Supply, Start Date, Delivery Date, Delivery Route/ID, Package Type | In `known` (`lines 1498–1505`) & `WorkflowFields` (`lines 1669–1675`) | Covered (awaiting live Windows UIA verification inside `SoftWriters.Framework.UI.Pharmacy.RxEntry.dll`) |
| **Rx Entry** (`RxEntryViewControl` / `RxEntryView`) | `RxEntryPrescription_ProfileOnly` | Profile Only checkbox | In `known` (`line 1503`), **missing from `WorkflowFields`** and `WorkflowText()` lacks `TogglePattern` | Add `"profileOnly": new[] { "RxEntryPrescription_ProfileOnly" }` and support `TogglePattern.Current.ToggleState` in `WorkflowText()` |
| **Rx Entry** (`RxEntryViewControl` / `RxEntryView`) | *(Unmapped)* `Cycle Fill`, `Unit Dose`, `Type` (`PRN` vs Routine), `Refills`, `Total Qty Written`, `Dispensed Date`, `Stop/DC Date` | Required Stage 3 validation fields (e.g., Paxit Cycle Fill, Profile-Only/Night-Med Unit Dose, PRN flag, C2-C5/Antibiotic Stop Date) | **Absent** from `known` and `WorkflowFields` (`RxEntry` XAML resides in un-decompiled LFS binary DLL) | Must be captured from a live non-production FrameworkLTC `RxEntryView` UIA tree dump before live Stage 3 RxEntry verification can pass |

---

## 3. Screen-Transition Mechanics (`ERxWorkQueueViewModel.cs` & `ERxWorkQueueDirectionsViewModel.cs`)

### 3.1 Entry from `ShowWorkQueueScreen` (`ERxWorkQueueView`)
- **Trigger (`ERxWorkQueueViewModel.cs:625–675, 800–911`):**
  - Invoking `BackCommand` (`BackButton`, labeled `_Process Request`) or double-clicking a grid row (`SelectOrderCommand`) runs `BackOrProcess()` -> `ProcessERxWorkQueueItem()`.
  - Pre-checks before leaving `work_queue`:
    1. If `SelectedFolder == WaitingForClarification` and the order is a `RenewalRequest` with `InProgress == true`, displays a blocking `"Error"` MessageBox (`"Processing cannot continue until all responses have been received..."`) and stays on `ShowWorkQueueScreen` (`ERxWorkQueueWizardViewModel.cs:375–385`).
    2. If `ERxSessionTimeout > 0` (system option `473`) and elapsed session time exceeds the limit, displays `"Processing Time Expired"` (`MessageBoxImage.Exclamation`) and calls `CloseWindow(false)` (`ERxWorkQueueViewModel.cs:344–356`).
    3. If `MessageType == CancelRx (3)` and `RxNumber > 0`, prompts `"Would you like to discontinue order #...?"` (`Caption: "D/C Order"`, `MessageBoxButton.YesNo`, `MessageBoxImage.Question`, line 879).
    4. If `ConfirmationPrintType == ConfirmOnAll` or `(ConfirmOnControlled && IsControlled)`, opens `ConfirmPrinterView` modal (`line 448`).
- **Branching by `ERxMessageTypes` (`ProcessItem()`, lines 860–875):**
  - `NewRx (4)` -> `ProcessNewRx()` (lines 1110–1163):
    - If `!ProcessModel.PatientResolved` -> `ShowPatientSelectionScreen`
    - Else if `ProcessModel.ShowPatientOrdersScreen` -> `ShowPatientOrdersScreen`
    - Else -> `_erxWorkQueueService.DoProductSelection(this, _wizardViewModel, ProcessModel, SubScreen.ShowWorkQueueScreen)` -> `ShowProductSelectionScreen` or `ShowProductSelectionScreenHL7` (which may chain through `ShowGenericSubstitution`, `ShowGenericSubstitutionHL7`, `ShowBiosimilarSubstitution`, or `ShowHouseStock`, recording the last screen in `ProcessModel.ScreenBeforeDirections`, before setting `CurrentScreen = SubScreen.ShowDirections`).

### 3.2 Advancing & Returning on `ShowDirections` (`ERxWorkQueueDirectionsViewModel.cs`)
- **On Enter (`Initialize()`, lines 260–315):**
  - Checks facility option `"51"` (`StructuredSigEnabled`).
  - Initializes `MessageSig`, `LinkedSig`, `DirectionsSig`, `DefaultSig`, and `AllowExpandedSig` (`MaxLength = 1000` when `AllowExpandedSig == true`, else `140`).
  - Calls `FillBatchList()` (`lines 698–707`), populating `BatchList` via `GetRxBatchesByFacility(ProcessModel.FacilityId)` and defaulting `SelectedBatchId = _wizardViewModel.ERxBatchIfInList(list)`.
- **`_Back` (`GetBackScreen()`, lines 500–508):**
  - Returns `ProcessModel.ScreenBeforeDirections ?? SubScreen.ShowProductSelectionScreen` (confirming that `DirectionsView` sits **after** `ProductSelectionView` in the wizard).
- **`_Next` (`GetNextScreen()`, lines 454–498):**
  - Runs `IsValid()` (`lines 433–452`):
    - If `StructuredSigEnabled` and structured SIG is empty -> shows `"Error"` MessageBox (`ERxStructuredSigRequired`) and stays on `ShowDirections`.
    - Else if `string.IsNullOrEmpty(DirectionsSig?.Trim())` -> shows `"Error"` MessageBox (`ERxDirectionRequired`) and stays on `ShowDirections`.
    - Else if `DirectionsSig.Trim().Length > 140` -> shows `"Expanded Sig Text"` Yes/No confirmation (`MessageBoxButton.YesNo`, `MessageBoxImage.Exclamation`, `ERxSigOver140Characters`); clicking `No` stays on `ShowDirections`.
  - If `SelectedBatchId` is non-empty (`lines 466–485`):
    - Calls `GetRxBatchDescription(FacilityId, SelectedBatchId)` and `GetDispensingPharmacy(PharmacyId, FacilityId, SelectedBatchId)`.
    - If `ProcessModel.DispensingPharmacy != ProcessModel.SelectedPharmacyId`, shows `"Error"` MessageBox (`ERxDifferentZoningSelected`) and stays on `ShowDirections`.
  - Persists sticky batch (`line 493`): `_wizardViewModel.ERxBatch = SelectedBatchId`.
  - For `NewRx`: calls `_erxWorkQueueService.ProcessNewRx(_wizardViewModel, ProcessModel)` (`line 495`), which transitions out of the wizard subscreen into `RxEntryView` (and when `ClipMode` is off, returns the wizard to `ShowWorkQueueScreen`).

---

## 4. Sticky Batch Carry-Over (`frmMainMenu.ERxBatch`) Analysis

- **Exact Decompiled Mechanism (`ERxWorkQueueWizardViewModel.cs:193–213, 359–367` & `ERxWorkQueueDirectionsViewModel.cs:493, 698–707`):**
  1. `ERxWorkQueueWizardViewModel.ERxBatch` is backed by the global VB6 main menu form (`_vb6FormService.FindFormByName("frmMainMenu").ERxBatch`), so it persists across orders and even across E-Rx wizard invocations within the same FrameworkLTC session.
  2. Every time an order advances past `ShowDirections` (`GetNextScreen()`), `_wizardViewModel.ERxBatch = SelectedBatchId` overwrites `frmMainMenu.ERxBatch`.
  3. On the next order's `DirectionsView.Initialize()` -> `FillBatchList()`, `SelectedBatchId` is initialized to `_wizardViewModel.ERxBatchIfInList(list)`.
- **Why This Matters for Stage 3 Full-Auto Safety:**
  - If Order N is an evening antibiotic or stat order assigned to Evening (`E`) or Sweeper (`S`), `frmMainMenu.ERxBatch` becomes `"E"` or `"S"`.
  - When Order N+1 opens for the same facility (e.g., a routine maintenance med after cutoff that should go to `MN`/`SN`, or a profile-only order that requires blank/profile handling), `NewBatchLookupEdit` (`WorkflowSnapshot.fields["batch"]`) will **already contain `"E"` or `"S"`** from Order N rather than being empty.
  - Therefore, passive dry-run comparison (`compareFullAutoDryRunSnapshot` in `src/lib/fullAutoDryRun.ts`) must treat any non-empty `batch` on `directions` or `rx_entry` that differs from `expectedBatch` (including when `expectedBatch === null`) as an active **sticky-batch carry-over mismatch (`BATCH_MISMATCH` / `STICKY_BATCH_CARRYOVER`)**, never as a benign default.

---

## 5. Complete Blocking & Owned-Modal Inventory (Beyond `"Expanded Sig Text"`)

Currently, `OrdinaryPreview()` in `windows/FrameworkDesktop.cs` (lines 1714–1728) only classifies `title == "Expanded Sig Text"` (`preview.code = "EXPANDED_SIG_TEXT"`). Every other owned modal window causes `OrdinaryPreview()` to return `(false, "NONE", ...)`, which can mask blocking errors or confirmation prompts during passive observation.

| # | Modal / Dialog Surface | Trigger Location in Decompiled 3.3.363 | Window Title / View Class | Blocking Effect & Required Stage 3 Handling |
| --- | --- | --- | --- | --- |
| 1 | **Expanded Sig Text (>140 chars)** | `ERxWorkQueueDirectionsViewModel.cs:448` (`IsValid()`) | Title: `"Expanded Sig Text"` (`MessageBoxButton.YesNo`, `Exclamation`) | Already detected in `OrdinaryPreview()` (`EXPANDED_SIG_TEXT`); fail-closed before submit |
| 2 | **Directions Validation Error** (Empty SIG / Empty Structured SIG / Different Pharmacy Zoning) | `ERxWorkQueueDirectionsViewModel.cs:437, 443, 479` | Title: `"Error"` (`MessageBoxButton.OK`, `Hand`) | Blocks `_Next` on `DirectionsView`; classify owned `"Error"` modal as `BLOCKING_ERROR_MODAL` (`previewBlocked = true`) |
| 3 | **Structured SIG Editor Modal** | `ERxWorkQueueDirectionsViewModel.cs:285, 562` (`EditStructuredSig()`) | View: `StructuredSigModalView` | Owned WPF dialog over `DirectionsView` when Facility Option `51` is active; classify as `STRUCTURED_SIG_MODAL` |
| 4 | **Create Prescription Batch Modal** | `ERxWorkQueueDirectionsViewModel.cs:247` (`NewBatch()`) | View: `CreatePrescriptionBatchView` | Launched by `NewBatchButton` (`_New`); must never be opened in dry-run; classify as `CREATE_BATCH_MODAL` |
| 5 | **SIG Code Lookup Selection Modal** | `ERxWorkQueueDirectionsViewModel.cs:717, 736` (`GetDescriptionFromCode`) | View: `SelectGenericWindow` (Title: `"Select Direction..."`) | Launched when expanding ambiguous SIG shorthand codes (`[...]`); classify as `SELECT_GENERIC_MODAL` |
| 6 | **Confirm Printer Modal** | `ERxWorkQueueViewModel.cs:448` (`ConfirmPrinter()`) | View: `ConfirmPrinterView` | Launched when `ConfirmOnAll` or `ConfirmOnControlled` applies; classify as `CONFIRM_PRINTER_MODAL` |
| 7 | **Refuse E-Rx Request Modal & Confirmation** | `ERxWorkQueueViewModel.cs:1015, 1021` (`RefuseERxRequest()`) | View: `ERxRefuseRequestView` + Title: `"Confirmation"` (`YesNo`, `Question`) | Triggered if `NextButton` (`_Refuse Request`) is clicked on `work_queue`; must immediately abort/alert (`REFUSE_REQUEST_MODAL`) |
| 8 | **CancelRx Discontinue Order Prompt** | `ERxWorkQueueViewModel.cs:879` (`ProcessItem()`) | Title: `"D/C Order"` (`MessageBoxButton.YesNo`, `Question`) | Prompts `"Would you like to discontinue order #...?"` on `CancelRx`; classify as `DC_ORDER_CONFIRMATION_MODAL` |
| 9 | **Select Folder Modal** | `ERxWorkQueueViewModel.cs:262, 278` (`ChangeFolder()`) | View: `ERxSelectFolderModalView` / `ERxSelectFolderView` | Owned folder-move modal on `work_queue`; classify as `SELECT_FOLDER_MODAL` |
| 10 | **Abort Processing (Clip Mode Quit) Prompt** | `ERxWorkQueueWizardViewModel.cs:612`, `ERxWorkQueueViewModel.cs:274` | Title: `"Abort Processing"` (`MessageBoxButton.YesNo`, `Question`) | Prompts `"Are you sure you want to quit processing?"` when exiting Clip Mode; classify as `ABORT_PROCESSING_MODAL` |
| 11 | **Processing Time Expired Modal** | `ERxWorkQueueViewModel.cs:351` (`HasProcessingTimeExpired()`) | Title: `"Processing Time Expired"` (`MessageBoxButton.OK`, `Exclamation`) | Triggered when `ERxSessionTimeout` (system option `473`) elapses; closes wizard upon OK; classify as `SESSION_TIMEOUT_MODAL` |
| 12 | **Renewal Request In-Progress Error** | `ERxWorkQueueWizardViewModel.cs:381` (`CanContinueProcessingSelectedItem`) | Title: `"Error"` (`MessageBoxButton.OK`, `Hand`) | Blocks processing a `RenewalRequest` in `WaitingForClarification`; classify under `BLOCKING_ERROR_MODAL` |
| 13 | **Work Queue Message / Parsing / Certificate Errors** | `ERxWorkQueueViewModel.cs:250, 331, 414, 437, 545, 645` | Title: `"Error"` (`MessageBoxButton.OK`, `Hand`) | Blocks message view/print/process; classify under `BLOCKING_ERROR_MODAL` |
| 14 | **ECM / RxEntry Clinical & DUR Modals** | `FrameworkDesktop.cs:1461` (`FrameworkEcmPopup`) & `SoftWriters.Framework.UI.Pharmacy.RxEntry.dll` | `FrameworkEcmPopup`, DUR / Allergy / Duplicate Therapy / Prior Auth modals | Any owned modal window with `IsModal` or `Window.GetWindow(owner) == mainHwnd` that is not an explicitly whitelisted benign surface must fail closed in `OrdinaryPreview()` (`UNEXPECTED_OWNED_MODAL`) |

---

## 6. Recommended Stage 3 Implementation Actions (Non-Blocking for Passive Dry-Run, Required Before Active Stage 3 Gate)

1. **`OrdinaryPreview()` Fail-Closed Owned-Modal Guard (`windows/FrameworkDesktop.cs:1714–1728`):**
   - Retain `EXPANDED_SIG_TEXT` for `title == "Expanded Sig Text"`, add explicit codes for `"Error"` (`BLOCKING_ERROR_MODAL`), `"D/C Order"` (`DC_ORDER_CONFIRMATION_MODAL`), `"Abort Processing"` (`ABORT_PROCESSING_MODAL`), `"Processing Time Expired"` (`SESSION_TIMEOUT_MODAL`), and `"Confirmation"` (`CONFIRMATION_MODAL`), and classify any other owned top-level dialog (`owned.Count > 0`) as `UNEXPECTED_OWNED_MODAL` (with `previewBlocked = true`) instead of returning `"NONE"`.
2. **`WorkflowPage()` Subscreen Coverage (`windows/FrameworkDesktop.cs:1677–1685`):**
   - Add `PatientSelectionView` (`"patient_selection"`), `FacilitySelectionView` (`"facility_selection"`), `AdmitPatientView` (`"admit_patient"`), `OrderSelectionView` (`"order_selection"`), `ChangePatientView` (`"change_patient"`), `GenericSubstitutionView` / `GenericSubstitutionHL7View` (`"generic_substitution"`), `BiosimilarSubstitutionView` (`"biosimilar_substitution"`), and `HouseStockView` (`"house_stock"`) to `known` and `WorkflowPage()`.
3. **`WorkflowFields` & `TogglePattern` Additions (`windows/FrameworkDesktop.cs:1667–1711`):**
   - Add `RxEntryPrescription_ProfileOnly` (`"profileOnly"`), `WrittenDrugTextEdit` (`"writtenDrug"`), `SelectedDrugTextEdit` (`"selectedDrug"`), `NdcLabel` (`"ndc"`), and wizard button labels (`"backButtonText"`, `"nextButtonText"`, `"cancelButtonText"`) to `WorkflowFields`, and read `TogglePattern.Current.ToggleState` in `WorkflowText()` for checkbox controls.
4. **Sticky-Batch Carry-Over Detection (`src/lib/fullAutoDryRun.ts`):**
   - Flag any pre-populated `batch` value on `directions` or `rx_entry` that differs from `expectedBatch` (including when `expectedBatch === null` on profile-only/held orders) with a dedicated note noting `frmMainMenu.ERxBatch` carry-over.
