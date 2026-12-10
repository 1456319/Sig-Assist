# FrameworkLTC structured SIG splits

Static trace for FrameworkLTC 3.3.363, installer evidence pinned at
[`54492b1d`](https://github.com/1456319/Sig-Assist/tree/54492b1d148ae844aa6442c98480e029ba3a57de/installers).

| Step | Evidence |
| --- | --- |
| Read NewRx | `NEWRXRequest` gets `MedicationPrescribed.Sig` from the parsed message. Its `StructuredSigs` property emits one row per `Instructions` entry in order, putting the **full** `SigText` on each row and copying the indexed modifier. [Request parser](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/NEWRXRequest.cs#L1077-L1175) |
| XML boundaries | Static IL in `Softwriters.SCRIPT.dll` (`81c6e580020f…`) shows `StructuredSigType.WriteXml` serializing direct `Sig/Instruction` children and writing `MultipleInstructionModifier` after an instruction. `MultipleTimingModifier` appears inside an instruction and describes its timing components. |
| Translate structured fields | In the managed desktop binary (`890a0a076e4f…`), `ERxWorkQueueService.LoadStructuredSig` calls `GetStructuredSigRequestModels` and submits an `ERxTranslateStructuredSig` request when the resulting list has entries. The request model copies each SIG's modifier, dose, route, timing, duration and indication. [Request mapping](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxMessageToViewModelService.cs#L1503-L1549) |
| Build split editors | The Directions view asks `ERxUseStructuredSig(MessageId)` first. It creates one editor per returned row when splits are allowed. With splits disabled for retail and product type value `2`, the view combines returned entries into one editor. The first row's `THEN` sets the separate Sequential Sigs flag. [Eligibility and loading](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsViewModel.cs#L561-L596) · [Rendering and Sequential Sigs](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsViewModel.cs#L625-L711) |

This establishes where the NewRx boundaries originate and where translated text
enters the view. The API's eligibility handler and its server-side translation
implementation remain unresolved. This trace establishes no accuracy rate for
FrameworkLTC or site-specific Iguana traffic.

Implementation and verification are in progress.
