# Stage 3 — documented pharmacy training rules (review-only)
 
Source: nine existing DOCX training sheets read from Prototype-FullAuto (initial six at 587a4b6e; remaining three titration/split-SIG/treatments sheets added at 69b54ed9). These are historical site training notes, not validated current pharmacy policy or an executable order algorithm. Do not apply to an actual prescription, infer clinical quantities, classify legal validity, or assume missing rules. Conflicts, overlapping order categories, controlled substances, missing chart data, unknown site policy and unclear field semantics require qualified technician/pharmacist review. No live writes, navigation, save, submit, refusal, or patient capture.
 
## Paxit profile and date window
 
**PAXIT CHEAT SHEET.docx** (blob 92434b9e82179236c9dff0a0c2e75ca2a6fbd0d0):
 
- Date headings: “Today – Nope”, “Tomorrow - Yes”, “Next Day – Yes”. This documents a relative three-day worksheet, not a clock cutoff, route mapping, or universal delivery rule.
- SNF Paxit profile: Qty 1; Days Supply 1; Cycle Fill and Unit Dose unchecked; Profile Only checked; Package PHDEF.
- ALF valid profile: Qty 1; Days Supply 1; appropriate Refills; Cycle Fill and Unit Dose unchecked; Profile Only checked; Package Type PHDEF; Total Qty Written is the total amount able to be dispensed off the script.
- ALF non-valid profile: Qty 0.1; Days Supply 1; Cycle Fill and Unit Dose unchecked; Profile Only checked; Package Type PHDEF (“anything other than paxit”); Total Qty Written 0.1. No refill value specified for this class; do not infer it. The quantity is a documented profile marker, not a dispensing dose.
- Common codes 1T tablet, 1C capsule, 1CP caplet. Do not use sample drug orders to infer whether an order is valid.
 
**Future Dated Paxit Cheat Sheet.docx** (blob 738e5fd6d5effe037b0b0087f48a985676d71344):
 
- Facility wants send and start lies outside the three-day Paxit window; Start Date is intended start, Quantity = one day supply, Days Supply = one day supply, Cycle Fill + Unit Dose + Profile Only checked, Package Type PAXIT.
- One day supply is not necessarily one unit. Need verified product, schedule, intended date and facility send intent; no inference from clock or today's date alone.
 
**Paxit Partial and PRN CHEAT sheet (1).docx** (blob 942f5b41339728e5ab8e09984e8c2d3bd35c0a90):
 
- PRN Paxit: three-day supply; Type PRN; Unit Dose checked. Other flags not specified.
- Partial tablet: 1/2T example; source instructs strength in parentheses when less/more than one tablet (source has typographical errors); use an available whole-tablet strength instead of half where applicable; 1½ tablets entered as two separate orders in the source. These notes require verified product/strength and review; no automatic substitution or split.
 
## ALF faxed-image requirements
 
**ALF Requirements by pharmacy site.docx** (blob 909e669cd242905aea559f5f3be2ea41bc3398ab). Record source distinctions, not a legal determination. Verify current policy, site, channel, prescriber authorization, evidence and agent agreements with qualified staff. Silence on a signature type does not establish permission or prohibition.
 
| Pharmacy | Source-stated fax/telephone distinctions |
|---|---|
| Troy and Cleveland | Wet signature from MD, DO, CNP, PA; no electronic signatures; nurse signature if T.O. or V.O. with nurse and prescriber named. |
| Detroit | Fax wet signature MD, DO, CNP, PA; verbal orders accepted directly from MD or physician agent (Dr. office). |
| Baltimore | Fax wet signature from authorized MD, DO, CNP, PA. |
| Richmond | Fax wet signature from authorized MD, DO, CNP, PA; nurse signature if clearly T.O./V.O. with nurse and prescriber named. |
| Oklahoma | Electronic signatures allowed; wet authorized MD, DO, CNP, PA; nurse signature valid with agent agreement on file. |
| Houston | Fax wet authorized MD, DO, CNP, PA; facility nurse may phone in valid orders with signed designated agent form. Source says “MN, DO, CNP, or PA” for form signoff (MN unclear, do not silently correct). |
 
These are faxed-image notes and do not establish the validity of an electronic NewRx. Never classify actual orders solely from pharmacy location or a signature string.
 
## Bulk, insulin and injections
 
**BULK, INSULIN AND INJECTION MEDS CHEAT SHEET.docx** (blob f9fef1b2df5c90403b8d11291a537b3ceddc9c96). Training descriptions below are for documenting missing evidence only. Do not derive actual dispensing quantities or default strengths from them.
 
| Category | Routine / PRN source notes | Evidence still required |
|---|---|---|
| Eye/ear drops | Initially one bottle for either; source uses 20 drops/mL | Product-specific drops per mL and package size, intended route, duration |
| Inhalers | Initially one inhaler either | Product-specific actuations per device; source refers to a cheat sheet/lookup |
| Liquids | Routine up to 30 days; PRN one unbreakable bottle or 120 mL if breakable; label per bottle | Product size, breakability, concentration, schedule, label count |
| Nebulizers | Routine close to 30 days without exceeding; PRN one box; typically box not breakable | Verified prescribed strength, route, package count and breakability. Source's unspecified-albuterol-strength and unspecified-route defaults are NOT authorized automation; hold missing prescription details for clinical review. |
| Nasal spray | Initially one bottle either | Product-specific spray count and package |
| Patches | Routine up to 30 days; PRN one box | Product size, schedule, duration |
| Insulin | Routine 30 days; PRN one vial or pen; source references days-supply chart and examples of 100 U/mL containers | Product concentration, package, discard/priming rules, actual chart, schedule, sliding scale, admin site/units; no assumption all products are 100 U/mL |
| Injections | Routine 30 days; PRN 5–7 day supply | Product concentration, route, package, admin site and qualified review of the range |
 
Source distinguishes sliding-scale SIG (CBS/frequency/SS/diagnosis/parameters; read units/site under each admin time) from regular insulin (units/route/frequency/diagnosis; site under each admin time). Injections also specify site under each admin time. Preserve ordered parameters; do not infer insulin dose or select a strength from a generic rule.
 
## Every N Days / Duration
 
**Every N Days, Duration.docx** (blob c8ba916b3982ce9a70ffef3c45f8f2ed7347781c) contains examples of selected weekdays, monthly day-of-month, every four days, and finite-duration stop dates. It does not define interval anchors, date inclusivity, leap/month-end behavior, stop-date calculation or UI controls. Need explicit start/anchor, schedule representation, admin times, duration and stop-date confirmation. Never turn example schedules into actual dates without verified policy.
 
## Paxit titration, split SIGs, and treatments (remaining `docs/*.docx` sheets)

**Paxit Titration Cheat Sheet (1).docx** (blob `cfab7051f9cd95f1290be7511f391b06b6dc3d42`):

- Relative three-day window example (`Today - 4/28`, `Tomorrow – 4/29`, `Next Day – 4/30`).
- Each titration step is entered as its own separate prescription (example: Prednisone 50/40/30/20/10 mg QD x 3d).
- Duration / DC date note: `"Fix the DC date to 2 hours after the last dose"` (examples show `10AM` DC timestamps). Requires verified admin-time schedule, timezone, and DC-date UI control; do not auto-compute DC timestamps.
- Future titration steps starting outside the three-day window: `Start Date` = intended start date, `Quantity = 1 day supply`, `Days Supply = 1`, `Profile Only = checked`. Source omits `Cycle Fill`, `Unit Dose`, and `Package Type` on this sheet — do not infer them; reconcile with `Future Dated Paxit Cheat Sheet.docx` and site policy.

**Split Sigs Cheat Sheet.docx** (blob `667e5c4d71d737e542b140efa62614cf58f5236c`):

- Bulk medications only (`No Paxit Meds`).
- Applies when one medication has two different directions (Routine + PRN, Insulin + Sliding Scale Insulin, or Treatments to multiple areas).
- Source dispensing note: `Qty to dispense` based on **ROUTINE only**; `Days Supply` is a **combination of both orders**. Requires qualified clinical/product verification and verified multi-part/split-SIG UI behavior; no automatic split-SIG calculation or dispatch.

**Treatments Cheat Sheet.docx** (blob `c8aac2cde585e53ef068442587a7be9763cd2782`):

- Send 1 bottle, tube, etc. at a time regardless of PRN or Routine (`Exception is NS` — Normal Saline quantity/exception rules are not specified; hold for site policy/review).
- Enter SIG in application order starting with `ADM TPCL AREA FREQUENCY DIAGNOSIS`.
- Documents treatment SIG codes (`TX1`, `TX2`, `TX3`, `TXQS`, `TXHS`, `CWDSD`, `CWNS`, `CWS&W`, `CWWC`, `DSD`, `TPCL`, anatomical site codes `LFA`/`RFA`/`LLE`/`LUE`/`RLE`/`RUE`/`UBB`/`BLE`) and common treatment abbreviations (`NS`, `BL`/`B/L`, `ST`, `DWC`, `EPC`, `TAO`).

## Fixture classification and review boundary
 
The synthetic bridge maps 34 fixed order-class labels to required-evidence codes and crosses each with the existing five route labels and fictional before/at/after plus unknown/inclusive/exclusive policies. This is a checklist test, not order classification from clinical data. Unknown site cutoff or out-of-test-window remains a hold at the first frame; an eligible fictional cutoff permits only the scripted observations (documented NewRx by default, three-frame legacy fixture for compatibility), then holds ORDER_CLASS_REVIEW_REQUIRED. No class returns ready-for-review or field values. Generic Stage 2 fixture behavior remains unchanged. Overlapping classes are not resolved by precedence; classify for review, not automatic processing. Actual site clock times, timezone, DST and effective dates remain unverified.

The added review-only classes are `paxit_titration`, `paxit_titration_future`, `split_sig_routine_prn`, `split_sig_insulin_sliding_scale`, `split_sig_treatments_multi_area`, `treatment_routine`, `treatment_prn`, and `treatment_normal_saline`. The future-titration checklist includes omitted flag semantics for reconciliation, not inferred settings. Split SIG classes require bulk-only scope and separately verified routine quantity / combined days-supply bases. Treatment classes require application order, area, frequency, diagnosis, code and product/package evidence; the Normal Saline exception remains unspecified. Every classified scenario remains held.
