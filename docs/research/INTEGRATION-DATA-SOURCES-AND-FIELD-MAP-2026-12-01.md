# FrameworkLTC, DocuTrack, and Iguana Data Sources & Final-Screen Field Manipulation Map

Date: 2026-12-01  
Reference installer baseline: `54492b1d148ae844aa6442c98480e029ba3a57de` (FrameworkLTC 3.3.363, DocuTrack 6.6.4)  
Prototype baseline: `4720336ec9f6cc38c6698c36734c4e77ab6bd24d` (v0.1.36)

## Executive Summary

Inspecting the disassembled FrameworkLTC 3.3.363 and DocuTrack 6.6.4 installers alongside Iguana message contracts shows three high-leverage paths to move Sig-Assist closer to a single-click technician submit workflow:

1. **Pull untapped structured fields already arriving in Iguana (`GET /api_query`, `source=MessageBroker`)**: `Quantity`, `QuantityUOM`, `QuantityQualifier`, `DaysSupply`, `DateWritten`, `EffectiveDate`, `StartDate`, `StopDate`, `Refills`, `DAW`, `GPI`, `ProfileOnly`, `AssocDx`, `Notes`, prescriber identifiers (`NPI`/`DEA`/`SPI`), and facility `Unit`/`Room`/`Bed`.
2. **Use FrameworkLTC's local Web API (`SoftWriters.FrameworkLtc.Api.dll`) for read-only site reference data** (authoritative SIG codes, default SIGs, facility batches, and cutoff times) using the technician's own session auth, while keeping **FWDirect strictly excluded**.
3. **Eliminate UIA `READ_LIMIT` timeouts in `windows/FrameworkDesktop.cs`** by replacing full-tree uncached traversals with targeted `FindFirst(TreeScope.Descendants, AutomationIdProperty)` + single-round-trip `CacheRequest` lookups and stopping `IsOffscreen` container pruning on known DevExpress wrappers.

---

## 1. Upstream Data Sources Across Iguana, FrameworkLTC, and DocuTrack

| System | Interface / Endpoint | Untapped Data & Capabilities | Auth & Boundary Constraints | Priority |
| --- | --- | --- | --- | --- |
| **Iguana (Primary NewRx)** | `GET /api_query` (`source=MessageBroker`, `NEWRXRequest.cs`) | `Quantity`, `QuantityUOM`, `QuantityQualifier`, `DaysSupply`, `DateWritten`, `EffectiveDate`, `StartDate`, `StopDate`, `Refills`, `DAW`, `GPI`, `ProfileOnly`, `AssocDx` / `AssocDxType`, `RxFillIndicator`, `ProhibitRenewalRequest`, `Notes`, `PrescriberNPI`/`DEA`/`SPI`, `PatientFacilityUnit`/`Room`/`Bed`. | Already connected via existing Iguana bridge; requires parser expansion only (zero new credentials or workstation setup). | **P1 (Immediate)** |
| **Iguana (Secondary Channels)** | `POST /dashboard_data`, `/channel_status_data.html`, `/log_entries`, `/log_view_entry`, `/log_browse_get_dequeue_position` | Channel health, dequeue position, and additional HL7 / NCPDP channels (`PimsRestService.svc`, `RxFill`, `CancelRx`, `Resupply`). | Useful for confirming saved/dequeued/canceled order state without UI polling. | **P2 (Near-term)** |
| **FrameworkLTC Local Web API** | `http://localhost` (`SoftWriters.FrameworkLtc.Api.dll`, `CreateLocalWebHost=True` in `FrameworkLTC.exe.config`) | `RxsController`, `PrescriptionsController`, `RxBatchesController`, `PatientOrdersController`, `EdpWorkQueueController`, `InitialReviewController`, `FinalReviewController`, `HRxDirectionsController`, `RxBatchDataController`, `ScanRxController`. | JWT auth (`/Authentication/OAuthBearerToken`). Must use technician's own session auth (never mint tokens from static config keys) and verify strict **FWDirect** separation before probing. | **P2 (High-value)** |
| **FrameworkLTC Internal Services** | `ERxWorkQueue*ViewModel.cs` contracts | `ITranslateSigService.Translate(input)` (authoritative site SIG expansion), `GetSigCodesComboBoxModels`, `GetDefaultSig(pharmacy, NDC, CCID)`, `GetRxBatchesByFacility`, `GetRxBatchDescription`, `GetDispensingPharmacy`, `GetFacilityCutOffDateInfo`, `IERxWorkQueueService.LoadStructuredSig(rawMessage)`, `HasRxBeenSavedOnProcessingMessage(Guid)`. | In-process .NET services backing the UI and local API; defines exact business logic for batch cutoffs, default SIGs, and saved-message checks. | **P2 (Reference)** |
| **FrameworkLTC WCF Named Pipe** | `net.pipe://localhost/FrameworkLTC{pid}/Service` (`ILtcIntegrationService`, COM `LtcIntegrationServiceVB`, CLSID `D70AAAFB-14F8-4D92-9E0D-4072588DA7EE`) | `LoadScreen(xml)` (`RxEntry=1`, `InitialReview`, `FinalReview`, `Patient`, `Physician`, `Facility`, `Reorders=7`), `OpenLiteralOrder(xml)`, `SubmitRefill(xml)`, `LookupSender(xml)`, `ProcessPackingSlip(xml)`, `ProcessQueueMessage(xml)`, `AssociationFormCreated(xml)`, `AssociationRemoved(xml)`. | Navigation and document-association hooks only; does **not** expose read/write access to individual Rx Entry fields. | **P4 (Navigation only)** |
| **DocuTrack 6.6.4 Server WCF** | `net.tcp://localhost:8007/DocuTrack/ServiceProviders/...` (`DocuTrack.exe.config`) | `IDocumentService`, `ISearchFolderService`, `IDocumentMetadataService`, `IWorkflowService`, `IEventNotification`, `ILogonService`, `ISourceService`, `IFaxService`, `IFileTransferService` (`/get`, `/put`), `IResourceLockService`. | Only programmatic path to list and query the `Process` folder. Authenticated via user's DocuTrack login; contract DTO assemblies must be inspected on a live host. | **P3 (Fax queue)** |
| **DocuTrack 6.6.4 Client DirectConnect** | `DirectConnect.DirectConnectCOMClient.1` / `IDirectConnectClientService` (`NetNamedPipeBinding` & `net.tcp`) | 23 client ops including `GetDocumentInformation(clientId, documentId)`, `GetDocumentData(clientId, fieldType)`, `SetDocumentData`, `AssociateDocumentEntities`, `AtomicDocumentSearch`, `SaveDocument`. | Operates on the currently loaded document in the user's DocuTrack client (no folder-listing op; `LoadDocumentList` mutates UI). Distinct from excluded Framework FWDirect. Skip `DTClientInterfaceHarness.exe` (SendKeys/clipboard screen-scraper only). | **P3 (Active doc)** |

---

## 2. Fixing the UIA `READ_LIMIT` Bottleneck (`windows/FrameworkDesktop.cs`)

Current `Observe` walks the full FrameworkLTC UI tree issuing ~20+ uncached cross-process UIA calls per node (~10 ms/node), hitting the 1,200 ms / 3,200 ms `READ_LIMIT` budget before reaching deep `RxEntry` fields. In addition, pruning subtrees when `current.IsOffscreen` is `true` hides visible child editors nested inside DevExpress layout wrappers.

### Recommended Connector Refactor

1. **Targeted `FindFirst` lookups**: Replace full-tree enumeration with `FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.AutomationIdProperty, id))` for known static `AutomationId`s.
2. **Single `CacheRequest` per lookup**: Pre-fetch `Name`, `AutomationId`, `ClassName`, `ControlType`, `IsOffscreen`, `IsEnabled`, `IsValuePatternAvailable`, `Value.Value`, `ToggleState`, and `IsSelected` in one cross-process COM round trip.
3. **Stop pruning containers on `IsOffscreen`**: Evaluate visibility on the target leaf control (or its bounding rectangle) rather than discarding entire DevExpress parent panels.
4. **Strict write order and read-back guard**: Write grouped fields in dependency order (`Quantity` -> `Days Supply` -> `Start Date` -> `Delivery Date`), verify immediate and post-focus-loss read-back, and halt immediately if Framework recalculates a pending field or if `RxEntry_PatientIdDisplay` / active PON changes.

---

## 3. Final-Screen (`RxEntryViewControl`) Field Manipulation Map

All writes remain draft-only; final review and **Save / Submit** stay strictly with the technician.

| Rank | Field | AutomationId / Binding | UIA Pattern & Mode | Write Risks & Verification Rules |
| --- | --- | --- | --- | --- |
| 1 | **SIG** | `DirectionsSigTextEdit` (`SelectedItem.Sig`) | `ValuePattern` (Read/Write); fallback check for read-only `TextPattern` | Verify only the active editable draft (including splits) receives text. Verify exact read-back and Framework Preview Sig after focus leaves. |
| 2 | **Quantity** | `RxEntryPrescription_QtyEdit` | `ValuePattern` (Read/Write) | Apply first in grouped writes. Verify whole/decimal quantities, rounding, and whether leaving focus triggers a Days' Supply recalculation. |
| 3 | **Days' Supply** | `RxEntryPrescription_DaysSupplyEdit` | `ValuePattern` (Read/Write) | Apply immediately after Quantity. Re-read after focus leaves to detect automatic recalculation from Quantity or SIG changes. |
| 4 | **Start Date** | `RxEntryStartDate` / `RxEntry_StartDate` | `ValuePattern` (Read/Write) | Uses shipped `MM/DD/YYYY` mask. Pull from Iguana `EffectiveDate`/`StartDate` or technician review (never derive from local wall clock). Test blank/disabled and midnight edge cases. |
| 5 | **Administration Times** | `SelectedItem.AdminTimes` (`PrescriptionTabDirectionsView`) | `ValuePattern` / `GridPattern` | Supports single or delimited multi-time schedules per split. Separate **Dates** button opens the split-specific Start/Stop Date & Time dialog (interface communication fields). Read each split independently. |
| 6 | **Delivery Date** | `RxEntryPrescription_DeliveryDate` | `ValuePattern` (Conditional Write) | Enablement tied to delivery state, batch, and facility cutoff. Re-check after any Delivery ID or Batch change; skip if released or disabled. |
| 7 | **Delivery ID** | `RxEntryPrescription_DeliveryId` | `SelectionItemPattern` (Combo / Lookup) | Displayed label alone is insufficient—verify exact option ID and facility scope to avoid duplicate-label collisions and unexpected Delivery Date recomputation. |
| 8 | **Batch** | `RxBatch` / `MoveRxBatchUserControl` | `SelectionItemPattern` (Read/Write) | Pair with `GetRxBatchesByFacility` and `GetFacilityCutOffDateInfo` to match facility batch IDs accurately. |
| 9 | **Profile-Only** | `RxEntryPrescription_ProfileOnly` | `TogglePattern` (Read/Write) | Two-state checkbox; inspect `ToggleState` first so repeated runs are idempotent. Can be informed by Iguana `ProfileOnly`. |
| 10 | **D/C Date & Lower Checkboxes** | D/C Date panel (live capture required); `chkPatientProfileReviewed` (`PatientViewControl`) | `ValuePattern` / `TogglePattern` | Installer bindings alone do not confirm the live D/C Date AutomationId or checkboxes below it. Capture exact IDs, labels, indeterminate states, and workflow side effects via **Export desktop diagnostics** on a dummy Rx before enabling writes. |
| 11 | **Same-Order Guard** | `RxEntry_PatientIdDisplay` (+ active PON) | Read-only verification | Mandatory pre-write gate: confirm single visible Rx Entry view, matching Patient ID, and active PON before touching any field. Confirm on workstation whether PON remains accessible after leaving the wizard. |

---

## 4. Upstream E-Rx Wizard Controls (`ERxWorkQueueDirectionsView.xaml` & `ERxWorkQueueWizardView.xaml`)

| Wizard Surface | Exact AutomationId(s) | Control Type / Pattern | Notes |
| --- | --- | --- | --- |
| **Read-Only Context** | `PatientTextEdit`, `DrugInfoTextEdit`, `MessageDirectionsTextEdit`, `DefaultDirectionsTextEdit`, `StructuredSigTextEdit` | Read-only text | Reliable anchor for active patient, drug, and source prose in the wizard. |
| **Direction Source Radios** | `DirectionsFromTheMessageRadioButton`, `DirectionsFromLinkedOrderRadioButton`, `UseDefaultDirectionsRadioButton`, `UseOrderSigRadioButton` | `SelectionItemPattern` | Selects which SIG editor is active. |
| **Order SIG & Splits** | `OrderSigTextBox` (DevExpress `RichEditControl`), `SequentialSigsCheckBox`, `PreviousDirectionButton`, `NextDirectionButton`, `AddSplitButton`, `RemoveSplitButton`, `AppendDefaultButton` | `ValuePattern` / `TextPattern`, `TogglePattern`, `InvokePattern` | Primary wizard SIG write target; supports multi-split entry and sequential flag toggling. |
| **Linked Order SIG Controls** | `LinkedSigTextBox`, `SequentialLinkedSigsCheckBox`, `PreviousLinkedDirectionButton`, `NextLinkedDirectionButton`, `AddLinkedSplitButton`, `RemoveLinkedSplitButton` | Same as above | Used when editing directions copied from a linked order. |
| **Native SIG Preview** | `PreviewSigButton`, `PreviewLinkedSigButton` | `InvokePattern` | Invokes `ITranslateSigService.Translate`, joins splits with ` ; `, and opens modal titled `"Expanded Sig Text"`. |
| **Batch Selector** | `NewBatchLookupEdit` (selector) vs. `NewBatchButton` (**creates a new batch**) | Lookup combo vs. Action button | `NewBatchLookupEdit` binds two-way to `SelectedBatchId`. Never invoke `NewBatchButton` when selecting an existing batch. |
| **Wizard Navigation** | `BackButton` (`BackOrProcess`), `NextButton` (`NextOrRefuse`), `CancelButton` | `InvokePattern` | Labels change by active wizard page. Keep navigation and refusal strictly technician-driven. |

---

## 5. Phased Implementation Roadmap

1. **Phase 1 — Expand Iguana NewRx parser**: Surface `Quantity`, `QuantityUOM`, `DaysSupply`, `EffectiveDate`/`StartDate`/`StopDate`, `Refills`, `DAW`, `ProfileOnly`, and `Notes` from existing `GET /api_query` payloads into the Sig-Assist review panel.
2. **Phase 2 — Refactor `windows/FrameworkDesktop.cs` to targeted UIA**: Switch to `FindFirst` + `CacheRequest` and remove `IsOffscreen` container pruning to eliminate `READ_LIMIT` and unlock fast, verified writes for `Quantity`, `Days Supply`, `Start Date`, and `Delivery Date`.
3. **Phase 3 — Live workstation diagnostics for remaining controls**: Run **Export desktop diagnostics** on a dummy Rx Entry screen to capture exact AutomationIds and side effects for D/C Date, lower checkboxes, and `DeliveryId` option IDs, plus verify PON visibility on the final screen.
4. **Phase 4 — Evaluate read-only FrameworkLTC Local Web API & DocuTrack WCF**: Using technician-owned auth (and strictly excluding FWDirect), validate read-only access to site SIG dictionaries, facility batches/cutoffs, saved-message status, and DocuTrack `Process` folder metadata.
