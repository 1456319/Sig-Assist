# Stage 1 E-Rx screen advancement audit

Sol CLI, 2026-12-04. Provisional checkpoint for Neon/Sol cross-check. Sig-Assist baseline [`9cbe9ab`](https://github.com/1456319/Sig-Assist/tree/9cbe9ab5fa382c086b7db441842e7f5047b610da). Installer comparison uses FrameworkLTC 3.3.363 and the [reference contract](../docs/research/FRAMEWORK-SIG-PREVIEW-CONTRACT-2026-11-28.md). This is a static and synthetic audit. Windows/Citrix behavior and route policy require separate verification.

## Installer inventory and relevance

The two requested extraction views were present in the reference checkout. `FrameworkLtc_named` contained 48 top-level binaries (43 DLLs and five EXEs). `FrameworkLtc_extracted` contained 98 top-level streams: ten CABs, nine PE payloads, 12 images, and 67 table or opaque streams by signature. The CAB directory listings totaled 9,191 entries. The sibling payload directory contained 9,191 files. Those are inventory counts. A named payload and its cabinet entry can describe the same bytes.

| Component family | Relevance to E-Rx advancement |
| --- | --- |
| MSI database, package tables, CABs, resources, and custom actions | Use the file table and cabinet membership to resolve source provenance. Installer dialogs, packaging, setup custom actions, and bootstrap behavior are outside the fill path. Unidentified streams remain unclassified until mapped by the MSI tables. |
| Managed Framework desktop and WPF host | Highest priority. E-Rx queue, wizard, directions editor, product choice, and Rx Entry are candidate same-window states. The main managed desktop payload matched the pinned 24,696,832-byte SHA-256 beginning `890a0a076e4f`. |
| Framework shared code, interop, and VB6 bridge | Follow only callers that explain an observed screen or field relationship. Keep internal bridge calls out of the proposed control path. |
| SCRIPT models and E-Rx message support | Relevant to interpreting source data and message types. Sig-Assist's existing Iguana decoder is the source path for the prototype. Encryption and credential handling are outside this audit. |
| ECM integrations and document association | Conditional evidence for an observed document-link prompt. Keep document modification and unrelated inbound integration commands outside the initial path. |
| EDP, identity, database, config, and migration components | Environment or adjacent workflow context. Keep direct database operations, authentication internals, and setup/updater code out of Stage 1. |
| Reports, report viewers, graphics/PDF, label formats, printing, and archives | Exclude from pre-submit advancement unless a dummy-order trace proves one is an actual prerequisite. |
| Claims, ERP, licensing, unrelated utilities, and third-party libraries/localizations | Exclude from field-flow tracing. A UI toolkit dependency can explain the accessibility provider's behavior without supplying a prescription workflow rule. |

The archive count is complete for these extracted folders. Semantic inspection targets the E-Rx surfaces below. Individual dependency files and opaque stream contents have no per-function review status. Preserve that distinction when marking the audit complete.

The [pinned installer source](https://github.com/1456319/Sig-Assist/tree/54492b1d148ae844aa6442c98480e029ba3a57de/installers) carries 12 selected C#/XAML artifacts. Function grouping follows the [entrypoint map](../docs/research/FRAMEWORK-ENTRYPOINT-MAP-2026-11-19.md): `ERxGridView.xaml`, `ERxDataItemViewModel`, and `ERxMessageToViewModelService` describe the display and model conversion layer. `ERxWorkQueueView*` supplies queue state and refusal/processing branches. `ERxWorkQueueWizardView*` supplies page dispatch. `ERxWorkQueueDirectionsView*` supplies source selection, splits, native preview, and batch selection. `NEWRXRequest`, `ERxNewRxRequestMessageData`, and `ERxWorkQueueProcessModel` supply incoming and in-process data shapes. The desktop assembly independently exposed the expected wizard command names, `PreviewSig`, `LoadStructuredSig`, and the batch property. The local web host, WCF/COM and ECM surfaces remain reference leads. No endpoint or internal handler was exercised.

## Screen transitions and evidence

| Transition | Static evidence and current behavior | Required live proof on dummy orders |
| --- | --- | --- |
| Selected Framework instance → open E-Rx | `FrameworkDetect` is a manual action. The separate passive workflow snapshot is scoped to a remembered window. Detect may move the viewport during grid recovery. | Identify a passive open signal that distinguishes queue browsing, an active order, a covered window, and a different instance. Preserve process/window identity across repeated opens and a reconnect. |
| Open E-Rx → candidate source record | The exact PON path preserves punctuation. If peers disappear and the PON is unavailable, Received time and an optional facility hint drive a ±15 minute lookup. Technician selection is required. | Reproduce sequential opens on the deployed connector. Record exact PON, missing PON, duplicate/suffix PON, same-time different orders, stale window, cutoff/timezone boundaries, and no result. Prove each accepted source revision belongs to the visible draft. |
| Candidate → directions or linked order | The [field map](../docs/research/INTEGRATION-DATA-SOURCES-AND-FIELD-MAP-2026-12-01.md) identifies separate source radios, `OrderSigTextBox`, `LinkedSigTextBox`, split controls, and Preview Sig. | Capture the selected radio, editor ownership, split loop, ordinary versus linked preview, and validation before and after a manual Next/Back. Confirm which actions keep a draft and which refuse or process a message. |
| Directions → product or screening → Rx Entry | Installer symbols indicate possible screens. Repository code supports scoped reads and reviewed local transfers. It does not supply a verified state transition for each wizard branch. | Capture patient, product and strength selection, substitution, prescriber, linked-order, duplicate, allergy/interaction, compound, partial, and profile-only forks and enabled/cancel behavior. Record where a modal opens, which window owns it, and whether returning changes identity. |
| Rx Entry → reviewed draft | The C# helper binds one visible Rx Entry scope and exact PON plus patient, then fills selected fields in order and performs read-back. It returns completed fields and uncertainty on failure. | Confirm PON is accessible in final Rx Entry and still refers to the same NewRx. Verify UIA capability and independent read-back after focus loss, recalculation, navigation, and a connector restart. Show when branch-specific data is required and whether entered values survive Back/Next. |
| Reviewed draft → ready for technician | The connector supports passive observation and native preview observation, without invoking submission. Final save remains a technician action. | Identify the exact, non-mutating readiness indicators, mandatory prompts, disabled actions, and existing-save detection. Verify native Preview Sig against the reviewed splits and identify what changed when the comparison fails. |

Navigation is the main discovery risk. The installer map associates `BackButton` and `NextButton` with `BackOrProcess` and `NextOrRefuse`. A generic button identity, label, or enabled state cannot justify invocation. Record each page's manual transition, command meaning, next state, and durable side effects before considering it for unattended advancement.

The Directions handler validates split and batch data, updates the process model, and calls `ProcessNewRx`. The queue's `HasRxBeenSavedOnProcessingMessage` call is keyed by message GUID and appears in expiry handling that can change queue state. The boolean's handler and result semantics still need tracing on synthetic evidence. Neither transition is a substitute for a separately verified save outcome.

## Route evidence from Kimi's draft

| Route | Evidence | Missing from the audit |
| --- | --- | --- |
| Morning | No morning-specific sequence established. | Exact batch selection, start/delivery implications, cutoff and exceptions. |
| Evening | One regular-PM example excluded the current day from the dispensing window. A later ordered start changed that particular window. | Scope by facility and drug/form, exact boundary and the complete page sequence. |
| Sweeper | A documented Paxit sweeper example used a distinct batch-date target. An earlier observation found route selection can persist into the next order. | Which sites and orders use that rule, next screen after selection, and confirmation that stale route selection stops or gets corrected. |
| Next-day morning | Future-batch processing can move the date set together. A one-time-dose exception was reported. | Whether the observation applies to the intended morning route and what the exception requires. |
| Next-day sweeper | No independently observed path. | Dedicated example with facility mapping, cutoff boundary, changed date fields, and resulting state. |

These are source-backed observations and gaps, with no universal route rule inferred. Kimi's two reporting executables and DB updater families are strong scope-exclusion candidates. Shared reporting and label libraries remain conditional until a synthetic preview/review trace establishes whether they participate. `NewBatchCommand` is outside the existing-batch selection path because it creates a batch. [Session 3 review](../docs/research/SESSION-3-REVIEW-2026-11-28.md) · [Early E-Rx observation](../docs/ERX-OBSERVATION-REVIEW-2026-11-16.md)

## Proposed field-entry contract

| Field | Source and present support | Guard for future draft preparation |
| --- | --- | --- |
| SIG and administration times | Reviewed SIG comes from the matched source revision and selected split. Structured times come from the incoming E-Rx. The current transfer is explicit and checks destination read-back. | Resolve the active editor and split. Keep ordinary/linked drafts and times separate. Compare native preview after focus leaves. Missing times, a preview mismatch, or a split reshuffle needs technician review. |
| Quantity and days' supply | Incoming fields can be loaded for review. The verified draft helper writes quantity before days' supply. | Confirm quantity unit, package size, product and conversion. Re-read both fields after each write and after focus loss. If Framework recalculates a pending value, preserve the observed draft and request reconciliation. |
| Start, effective, written, stop and delivery dates | Parser keeps the incoming date fields separate. The UI offers start date then effective date as a reviewed start suggestion. Delivery date is an identified draft editor where available. | Confirm which date the route policy consumes and which dates are editable on this particular screen. Use the site's wall clock and cutoff rule only when established. A written date or message receipt alone does not resolve a delivery date. |
| Delivery ID, batch, route, facility and profile-only | Installer map identifies candidate selectors and a separate create-batch control. Existing draft field order is quantity → days' supply → start date → delivery date. | Match facility-scoped stable option IDs, enabled state, policy revision, and local date. Verify route/date/batch after any dependent change. Leave batch creation, release, and profile-only changes out of the current automation path. |
| Product, strength, package, refills, DAW, prescriber, linked order, and location | Source payload provides some metadata. The existing draft writer covers only the four fields above. | Trace source, current value, selected option, order identity, and who owns each decision. Treat an absent or invalid upstream value, duplicate option, and ambiguity as an explicit review state. |

## Missing evidence to close Stage 1

- **Route policy.** For morning, evening, sweeper, next-day morning, and next-day sweeper, capture the facility-to-route table, authoritative batch/Delivery ID, which timestamp drives eligibility, exact cutoff inclusivity, application timezone, reroutes/overrides, closed batches, weekends/holidays, and no-route behavior. Replay immediately before, at, and after each boundary with a test clock.
- **Order continuity.** Collect synthetic same-PON/different-revision and same-Received-time/different-order pairs, a secondary Framework instance, a user switch mid-fill, a stale or superseded NewRx, and missing final-screen identity. Timestamp and facility help locate candidates. A verified order key and source revision are needed for any future automatic write eligibility.
- **State coverage.** For each reachable page/modal record the scoped control IDs, guard, next screen after manual action, validation/error state, whether the provider hides controls, and whether the action changes durable state. Include unavailable UIA peers, closed/reused windows, remoted controls, user cancellation, installer/installed build mismatch, and repeated opens.
- **Clinical stop conditions.** Preserve technician ownership of product selection and exceptions. Establish handling for cancellation and supersession, controlled or uncertain eligibility, duplicates, warnings, required values, recently saved items, and partial writes. No unattended send, refusal, processing, or save is justified by this checkpoint.
- **Feedback and recovery.** On an unexpected state, stop the advancement attempt, keep the draft visible, and record the last verified state, failure class, elapsed/budget status, and any fields already changed. Ask the technician what they saw. Screenshots are an opt-in, locally retained evidence option for reviewed dummy or redacted captures. Public diagnostics use synthetic examples and aggregate counts only. A timeout after a write requires a re-read before retry.
- **Readiness and accessibility.** Verify installed Framework and connector build identity, observer coverage and runtime `READ_LIMIT`, native preview, and UI read-back. For disabled or missing fields, record which authority supplies them and the technician's decision. Check that the exact same order, route, draft and preview survive the final handoff.

### Specific cross-check candidate

The Received-time lookup counts candidates from `intake.orders`, produced by merging new events with previously loaded orders. It can apply a broad facility text filter to that merged list. Meanwhile the widening hint uses the fresh query's log count. A same-facility saved order outside the requested window can therefore appear in the candidate count. This is a static observation about display provenance, not a demonstrated wrong-order write. Cross-check with a synthetic preloaded out-of-window order plus an empty or unrelated reply, then verify the prompt and visible candidate set. Keep the existing exact-PON and technician checks in place.

## Source anchors

- [Framework detection and reviewed draft UI](../src/components/FrameworkDesktop.tsx), [Iguana lookup and fallback](../src/components/IguanaConnectorPanel.tsx), [wall-clock time windows](../src/lib/iguana/timeWindow.ts), and [incoming field display and suggestions](../src/components/OrderQueueView.tsx).
- [Connector session bridge](../scripts/framework-desktop.mjs) and [native window binding, draft fill, and workflow snapshot](../windows/FrameworkDesktop.cs). `BindDraft`, `FillDraft`, `Send`, and `WorkflowSnapshot` are distinct operations.
- [Desktop pilot instructions](../docs/FRAMEWORK-DESKTOP.md), [E-Rx observation plan](../docs/ERX-AUTOMATION-PLAN.md), and [Received-time regression fixtures](../tests/erxTimeFallback.test.tsx).

## Checkpoint state

Installer and branch evidence inventoried, Kimi's route summary cross-checked, and implementation paths traced. Six targeted Vitest suites passed, totaling 72 tests for fallback, lookup identity, parser fields, and desktop detection/transfer. These ran on Linux with synthetic fixtures and mocks. Neon/Sol cross-check, runtime observation, and remaining installer stream attribution are open. Runtime changes, a live prescription run, and a release recommendation are outside this checkpoint.
