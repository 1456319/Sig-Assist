# Sig-Assist

**Prototype · Richmond E-DC pilot and SIG assistance.** The app header shows its current version and build ID. Open the Richmond Process folder in DocuTrack and choose **Show E-DC PONs** in Order Queue. See the [technician workflow](docs/DOCUTRACK-EDC.md).

## Full Auto on Windows

Download [the Prototype-FullAuto ZIP](https://github.com/1456319/Sig-Assist/raw/refs/heads/Prototype-FullAuto/windows-demo/Sig-Assist-Windows-Demo.zip), extract it and start **Start-Iguana-Connector.bat** inside the Framework session. For a checkout, run **start-iguana-connector.bat** from the root. Check the displayed build against [BUILD.json](windows-demo/BUILD.json).

Open a NewRx in a Process or Sweep work queue and click **Full Auto** once. It checks the current order, invokes **Process Request** once if eligible and stops on the next screen. Translation warnings stay with the editable SIG for later review. Later wizard screens and final review remain manual. See [the workflow and holds](docs/FRAMEWORK-DESKTOP.md).

If Full Auto stops, click **Export all logs** beside **Full Auto** before leaving Order Queue or reloading. Review `sig-assist-summary-full-auto.json` before sharing. It includes recent attempts and their available scans, desktop timings, and connector and trace summaries. You can leave payload capture off. See [how to read a hold](docs/FRAMEWORK-DESKTOP.md#diagnosing-a-phase-1-hold).

Both checkout shortcuts call [windows/launch-connector.cmd](windows/launch-connector.cmd). This is the only connector launcher to edit. The ZIP installs that implementation directly. Checkouts use the local build. Extracted copies can update to newer release versions.

The Prototype-FullAuto branch includes the compiled page and demo ZIP. After every push passes Windows/Linux checks, CI refreshes these files on the branch automatically. Wait for **MVP checks → publish-prototype** to finish before downloading a source-only update; a failed check leaves the previous package in place. Release versions identify feature batches; the build ID distinguishes source changes within a version. `windows-demo/BUILD.json` records the packaged identity. Developers can rebuild and verify both downloads with `npm run prototype:package`.

**v0.1.13:** insulin sliding scales use the [technician-specified CBS/frequency/SS template and ordered concessions](docs/SLIDING-SCALE-FORMAT.md). The review shows typed length and the estimated expanded 199-character budget shared across entered parts. See the [November 19 handoff](docs/SLIDING-SCALE-HANDOFF-2026-11-19.md) for the worked example, regression evidence and remaining site-preview check.


## Try the local review MVP

### On Windows
1. **Offline demo** · Download the same ZIP, extract all files, then double-click **Start-Sig-Assist.bat**. The launcher opens the prebuilt `index.html` in your browser, then exits. You can also open `index.html` directly in Edge/Chrome. This prebuilt version requires no PowerShell, Node.js, dependency installation, local server, internet connection, or admin rights.
2. Click **Load demo queue**. Review DEMO-001, edit its uppercase SIG, acknowledge review, then copy. DEMO-002 demonstrates split cards; DEMO-003 a taper; DEMO-004 PRN; DEMO-005 multiline hold parameters. **Revise source**, **Cancel order**, exclusions, and **Trace Logs** demonstrate the review and diagnostics workflow. Use **Flag Discrepancy** and **Private case exports → Export discrepancy cases** to collect local mistranslation cases for later fixes; see [evaluation steps](docs/WINDOWS-DEMO.md#collect-mistranslations-during-an-evaluation).
3. **Development:** Node.js 22.12+ is required. `start-windows.bat` installs locked dependencies and launches Vite. `preview-windows.bat` builds and serves the production version. Edge/Chrome supports optional folder persistence in Settings.

If you downloaded the repository ZIP instead, launch `windows-demo/Start-Sig-Assist.bat` directly. The older `windows/Start-Sig-Assist.cmd` now delegates to that browser launcher too. The root `start-windows.bat` and `preview-windows.bat` automatically use that bundled demo when Node.js/npm is unavailable. All launchers support Citrix/network UNC folders. The BAT and CMD browser launchers do not invoke PowerShell.

### On Linux / macOS
Run `npm ci` and `npm run dev` with Node.js 22.12+. No external database configuration
is required for the local **Order Queue**. Choose **Load demo queue**,
add the order, review/correct the uppercase SIG, acknowledge review and copy.

Orders and reversible exclusions persist in this browser or the selected folder. Use **Clear orders** to remove orders, **Archive current reports** to start a fresh discrepancy list while retaining older cases, and **Undo** to remove custom exclusions. Known rejected packaging codes are always restricted; see [the October 4 translator update](docs/TRANSLATOR-2026-10-04.md). This
prototype supports manual PON matching and captured/read-only SCRIPT intake;
live site access and clinical parser validation remain outstanding. See [the MVP implementation and handoff notes](docs/MVP-REVIEW-QUEUE.md)
for workflow details, corrected-HAR findings, limitations and next steps.

This build supports **read-only Iguana intake**. **Import HAR / log XML** in Order Queue reads captured NewRx details without replaying requests. For live polling, run **Start-Iguana-Connector.bat** (checks for Node.js 22.12+ and downloads a verified user-only runtime if missing; no administrator access or PowerShell), then use **Find E-Rx** or **Load recent E-Rx**. In the preconfigured pharmacy LAN edition, **Start-Sig-Assist.bat** starts live intake and checks access silently. See [the connector guide](docs/IGUANA-CONNECTOR.md) for field mappings, verbose debugging and remaining live checks. Actual site access, Framework queue/route matching, site dictionary qualification and Citrix copy/paste still need verification. Iguana is never modified. Rebuild the portable page with `npm run build:demo` and the ZIP with `python scripts/package-demo.py`; CI checks the committed build against source and tests the Windows workflow.

Long-Term Care Facilities and Assisted Living Facilities depend on closed-door pharmacies.. These pharmacies are dedicated only to the needs needs of these facilities 24-hours a day, and so must meet these needs totally and successfully meet them every single day. Typically, the process is thus:

A facility nurse will type a medical order disctated, verbally, by a practitioner into their Electronic Medical Administration Records system. Although this sounds simple, it takes a great deal of competence to transcribe the order in a way that ensures it is both 100% correct, and syntactically entered in a manner which meets all regulatory standards and so can be transferred to the pharmacy for dispensing. If processed correctly, the EMAR entry is then converted to an HL7 message and transmitted to the pharmacy. Once reaching the pharmacy, it is accepted by the the pharmacy's Iguana (or similar) HL7 message receiver and minimally preprocessed before then being pushed to the appropriate state's pharmacy, where a human operator must parse the nurse's entry via some interface software like FrameworkLTC or some similar interface where a human operator interprets the HL7 nearly-raw message to sensical, pharmaceutically elegant instruction-set which is verified by a skilled pharmacist, then administered to residents by nurses.

These two enteties, pharmacies and LTHCs, endevor to work together, but are ultimately completely at the mercy of one-another. When error are made, complexe and expensive subpoenas of medical records must be issued and can take months to determine fault, if any fault is determined at all. Pharmacies must dispense medications based on what LTHC, ALF facilities, nurses, PAs, NPs, MD, etc free-type into their MAR - so long as it is sensible. However, sensibile does not always mean correct. Patients being treated for hypotension are sometimes administered anti-hypertensive drugs for years before such a subtle error is caught. SPS and Potassium are both kept onsite at nearly every facility as insidious and apparently insignificant drug interactions of low doses ultimately hospitalize someone who was simply to sensitive to the error in the medications administered to them, exposing patients to harm and pharmacies and care facilities alike to liability.  

Without facility-to-pharmacy and back pipeline with as many safeguards as possible, a fortified pipeline conductive to ACCURATE order entry AND administration, patients at facilities are put at risk. 



*****

The residents at these facilities are people. Loved ones. Your parents, parents of your friends, people enduring some of the worst hardships imaginable.

A closed-door, LTHC-oriented pharmacy has a duty to ensure that they never have to explain that an already at-risk and suffering resident at any facility was harmed as a result of poor transcription by a human operator. In the same vein, these human operators are not unfeeling machines. They endevor ruthlessly to do their jobs accurately and safely.

However, the less glamorous side of this pipeline is cost. Human agents need to do their job with 100% accuracy. It would be reasonable to believe that to neglect patient safety in the effort of moving quickly to keep up with a constant influx of orders and prescriptions would be the action of a cold, uncaring operator, detached from the suffering and vulnerable people on the receiving end of their haste.

However paradoxical it may seem, the opposite is also true. Seasoned operators understand that when they only have enough operators and pharmacists working that day to process 2,000 orders total, suddenly receiving an influx of 5,000 orders immediately creates an untenable situation.  If these operators process their absolute limit of what is possible to do safely, 3,000 medications go unprocessed. If they push themselves so hard as to succeed in completing the 5,000 orders, the rate of careless mistakes that would otherwise not be made rises drastically.

The concept of avoiding such a desperate situation demands a solution. Often, these are even less glamorous, as these solutions are often expensive.

Calling in technicians AND pharmacists to cover the increased demand introduces monetary barriers as overtime expenses soar. The human cost of tasking a technician to work a 100-hour week just as burdensome. Money and people, no matter how willing or skilled they might be, will make mistakes when ordered to move fast. They miss time with their children, and trade that for more and more exhaustion. As excellent as planning ahead as these pharmacies are at the highest levels of management, a pharmacy better tooled to handle a sudden influx of work that must be done demands a more predictable solution, one that offers employees, nurses, patients, and management all peace-of-mind without a significant increase in expenditure of moral nor money.

people could be your elderly friends and parents. , designed to display those HL7 messages as complete prescriptions/orders to be parsed by a human, then transcribed to shorthands "SIG Codes".
Sig processing will be handled in a priority-based order of importance - SIGs that affect fields such as "quantity per day" automatically based on the SIG code itself will be considered high-priority when compared to much less important diagnosis-based sig-codes, which affect no clinically significant fields automatically.

Considered important:
Daily use frequency (QD? BID?)
Quantity be dose (1T? 2T? 2T650?)
Pre-populated sig blending: (DISSOLVE 17GM [(SEE INSIDE CAP)]/[1PACKET] IN [8]/[4-8] OZ OF [WATER]/[WATER OR JUICE]/[FLUID OF CHOICE] AND GIVE [PO]/[GT]/[PEGT] [Q24H]/[QD]/[Q24H AT NIGHT] [[PRN]] [[(H FLS]])




[![Open in Bolt](https://bolt.new/static/open-in-bolt.svg)](https://bolt.new/~/sb1-anlnsuwh)

## SIG engine foundation

`src/lib/sigEngine.ts` uses three separate stages: `parseSigOrder` extracts
structured facts, validation records warnings/blocking issues, and `renderSig`
builds the concise SIG. Add medication-specific defaults as data/templates
around this engine; do not add final-output substitutions to the UI parser.

Run the regression tests with `npm test`.

Drug-context-aware conversions [20.3ML (650MG)]? [10ML (200MG)]?
Pharmaceutical Elegance [DATE IN SIG? NURSE TYPED 1ML WHEN SHE OBVIOUSLY MEANT 1 TABLET?]
CRITICAL REVIEW FLAGGING - EDGE CASES OR CASES WHERE THE TECH DISAGREES WITH THE SUGGESTED SIG MUST BE ANONYMIZED, STORED, AND ADDRESSED.

Less important:
F[x] [FDEM? FHEM? FPAIN?]
