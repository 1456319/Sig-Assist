# FrameworkLTC structured SIG splits

Static trace for FrameworkLTC 3.3.363, installer evidence pinned at
[`54492b1d`](https://github.com/1456319/Sig-Assist/tree/54492b1d148ae844aa6442c98480e029ba3a57de/installers).

| Step | Evidence |
| --- | --- |
| Read NewRx | `NEWRXRequest` gets `MedicationPrescribed.Sig` from the parsed message. Its `StructuredSigs` property emits one row per `Instructions` entry in order, putting the **full** `SigText` on each row and copying the indexed modifier. [Request parser](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/NEWRXRequest.cs#L1077-L1175) |
| XML boundaries | Static IL in `Softwriters.SCRIPT.dll` (`81c6e580020f…`) shows `StructuredSigType.WriteXml` serializing direct `Sig/Instruction` children and writing `MultipleInstructionModifier` after an instruction. `MultipleTimingModifier` appears inside an instruction and describes its timing components. |
| Translate structured fields | In the managed desktop binary (`890a0a076e4f…`), `ERxWorkQueueService.LoadStructuredSig` calls `GetStructuredSigRequestModels` and submits an `ERxTranslateStructuredSig` request when the resulting list has entries. The request model copies each SIG's modifier, dose, route, timing, duration and indication. [Request mapping](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxMessageToViewModelService.cs#L1503-L1549) |
| Result model | In `SoftWriters.FrameworkLtc.Models.dll` (`52aa9b0e7231…`, installer member `fillDmKdJVo9zzeT4tmIiEUWpM.pCU`), the request list has coded SIG fields. The result list has `SigFreeText`, `MultipleSigModifier`, and `Sig`, a list of elements carrying `Text` and `Untranslated`. The same assembly defines `DrugProductType` as `Ndc = 0`, `Compound = 1`, `Iv = 2`. |
| Build split editors | The Directions view asks `ERxUseStructuredSig(MessageId)` first. It creates one editor per returned row when splits are allowed. With splits disabled for retail and IV products, the view combines returned entries into one editor. The first row's `THEN` sets the separate Sequential Sigs flag. [Eligibility and loading](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsViewModel.cs#L561-L596) · [Rendering and Sequential Sigs](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsViewModel.cs#L625-L711) |

This establishes where the NewRx boundaries originate and where translated text
enters the view. The API's eligibility handler and its server-side translation
implementation remain unresolved. This trace establishes no accuracy rate for
FrameworkLTC or site-specific Iguana traffic.

## December 10 pharmacy rule for controlled medications

**Implementation pending.** The behavior below describes baseline `4b66a1cb`.
Technicians can use split SIGs within a single controlled prescription. The
controlled-only output is one editable SIG. Use `**SPLIT**` between parts and
include each part's total dose in mg, even for a single tablet.

- For a taper with a supplied cutoff, the ending part carries its own
  `UNTIL [DATE] AT [TIME]`. For example, `2T (XMG) PO BID UNTIL [DATE] AT [TIME] **SPLIT** 1T (XMG) PO QD`.
  Keep a stated duration such as 14 days on the phase it governs.
- For half a tablet in the morning and one whole tablet at bedtime, the
  controlled-only convention is `1/2T (XMG) PO QAM **SPLIT** 2HT (XMG) PO QHS`.
- Verify the product strength and phase-level cutoff against the source.
  Leave missing or conflicting information for technician review.

## Sig-Assist behavior at baseline

The Iguana mapper retains the count of direct `Sig/Instruction` children,
their intervening `MultipleInstructionModifier`, and normalized dose and
timing evidence for supported entries. It keeps the full `SigText` for the
technician. A repeated dosage or timing element inside one instruction stays
part of that instruction. The path is limited to the NewRx profile traced
above. [NCPDP implementation recommendations, section 10](https://www.ncpdp.org/NCPDP/media/pdf/SCRIPT-Implementation-Recommendations.pdf)

- Two explicit `AND` instructions can produce review cards for two different
  oral tablet or capsule doses at different supported times of day (morning,
  afternoon, evening, bedtime). Each dose, form and timing must agree with
  the original directions in order. The oral route must be explicitly
  confirmed by each structured block and any route in the prose must agree.
- `THEN`, `OR`, conflicting or incomplete evidence, unsupported modifiers,
  and additional clinical constraints keep the original directions together
  with a split-review finding. The technician reviews the directions and
  determines how to enter them in FrameworkLTC.
- The text-only workflow still uses the existing translator. A single
  structured instruction paired with a prose result that would make
  multiple order cards prompts review of the complete directions.
- Each suggested part requires its own approval. The Rx Entry helper does
  not offer the whole prescription's quantity or days' supply as a
  part-specific value. The split suggestion does not change any Framework
  setting or invoke its Sequential Sigs workflow.
- Replaying the exact saved message can fill in missing split evidence from
  older builds. Changes to previously known evidence follow the intake
  conflict rules.

## Verification scope

Synthetic cases exercise NewRx parsing, intake, independent queue approvals,
exact-message reimport, and conflict handling. Deployment evidence still
needed is an approved deidentified sample of the structured NewRx shape seen
at this site, paired with a technician-confirmed Framework split result.
Keep only the synthetic directions or minimized coded fields and the
expected classification. Use those pairs to measure missed splits and false
splits before broadening the supported shapes.
