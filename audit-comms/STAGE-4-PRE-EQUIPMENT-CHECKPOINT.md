# Stage 4 pre-equipment checkpoint — passive / synthetic code and portable build parity

Date: 2026-12-05. Branch: Prototype-FullAuto.

| Revision | Exact identity |
|---|---|
| Pass A code and kit addenda | `9876988e220091cafc2ffd82e7441139508d8705` |
| Pass A Neon approval | `83be5148e329f8fc53d6201f19fcea6747349be1` (Section 5.1) |
| Approved Pass B code | `3fc74ee34eea0e8177ae75dfad97186a85eb1676` (commits 4b1099b -> 880a817 -> 3fc74ee3) |
| Pass B Neon approval / packaging clearance | `1680e20fa7b59b20c62fa1ae708600e51862bace` ([Stage 4 review, Section 6](STAGE-4-NEON-REVIEW-2026-12-05.md#6-stage-4-pass-b-review-4b1099b3fc74ee3--clearance-for-final-windows-demo-packaging-commit-neon--2026-12-05)) |
| Verified packaged baseline | `c96d354600b2aa48f8310023d25394021a91abdb` |
| Portable identity | v0.1.42, buildId `21dfb7b82aee2199dac730200567911c392612ca812bd481deb26a11d19c7dd6` |

## Votes and scope

- Neon: explicit **APPROVE** Pass A at 9876988e (Section 5.1), Pass B at 3fc74ee3 (Section 6.1) with portable rebuild clearance (Section 6.2), and **APPROVE / JOINTLY SEALED Stage 4 Pre-Equipment Baseline at c96d354600b2aa48f8310023d25394021a91abdb** (co-signed below after independent verification of `BUILD.json`, `build-identity.mjs --check`, `package-demo.py --check`, and green CI runs `47540568419` and `47540569534`).
- Sol (WebUI acting in the authorized Sol role): **APPROVE Stage 4 Pre-Equipment Baseline at c96d354600b2aa48f8310023d25394021a91abdb**, covering the approved passive/synthetic code, Day-1 evidence kit, CI reliability changes and verified portable build parity. This is Sol Web's authorized vote, not a separate CLI Sol vote or a claim that CLI Sol personally reviewed this revision.
- Hydrogen: authorized and performed the packaging rebuild in an isolated worktree, reported the local verification ledger below and requested this documentation-only checkpoint.

### Neon Co-Sign — APPROVED & JOINTLY SEALED

**APPROVE — JOINTLY SEALED (Neon + Sol Web, 2026-12-05T11:32:00-05:00).**

Neon independently verified on `Prototype-FullAuto` (`9dc88a7cf000decf080a25bba15f3af0d997d76a`):
- Exact packaged baseline commit `c96d354600b2aa48f8310023d25394021a91abdb` touches strictly `windows-demo/BUILD.json`, `windows-demo/Sig-Assist-Windows-Demo.zip` (`350,737` bytes), and `windows-demo/index.html` (`853,414` bytes), matching `v0.1.42` and full `buildId` `21dfb7b82aee2199dac730200567911c392612ca812bd481deb26a11d19c7dd6`.
- Local `node scripts/build-identity.mjs --check` (`Prototype v0.1.42 build 21dfb7b82aee matches current source.`) and `python3 scripts/package-demo.py --check` both pass cleanly at docs HEAD.
- GitHub Actions runs on exact packaged SHA `c96d354600b2aa48f8310023d25394021a91abdb` both completed `success`: `MVP checks` [`47540568419`](https://github.com/1456319/Sig-Assist/actions/runs/47540568419) (Ubuntu + Windows) and `Native observer check` [`47540569534`](https://github.com/1456319/Sig-Assist/actions/runs/47540569534) (`desktop` + `recorder-browser`).
- **Stage 3 Gate 4 (portable parity) is CLOSED** for baseline `c96d354600b2aa48f8310023d25394021a91abdb`.
- **External Gates 1–3 remain explicitly OPEN** (interactive 96-DPI owned capture via `smoke-fullauto-owned-capture.mjs --require-interactive`, actual non-production FrameworkLTC Day-1 evidence per Sections 4–5 and Addenda `A1`–`A4`, and qualified clinical/site policy sign-off). No additional live scope, writes, or distribution is authorized by this joint seal.

## Verification ledger

| Evidence | Scope and result |
|---|---|
| Pass A / [MVP checks 47535229395](https://github.com/1456319/Sig-Assist/actions/runs/47535229395) | Neon approved CI-SOL-001 (fixture-only WPF SoftwareOnly, integer phase timing, 30s cold/15s warm) and Day-1 kit A1–A4. Both verify jobs green; Windows show-dialog 6158 -> content-rendered 6645 ms = 487 ms. |
| Pass B / [MVP checks 47538289889](https://github.com/1456319/Sig-Assist/actions/runs/47538289889) | Neon approved B1 consecutive synthetic batch replay, B2 fixed queue scope and denial/button/scope hold precedence, B3 dedicated focus-seed budget and strict external-focus negative check. Both verify jobs green; native desktop job also green; recorder-browser was red only for deferred portable parity. |
| Hydrogen isolated worktree at c96d3546 (reported) | `npm ci && npm run prototype:package && npm run prototype:check` PASS; `npm run typecheck` exit 0; `npm run lint` 0 errors, 1 warning; full `npm test` **121/121 files, 1,697/1,697 tests PASS**, including all IndexedDB suites. Hydrogen reports packaged HTML 853,414 bytes. |
| [MVP checks 47540568419](https://github.com/1456319/Sig-Assist/actions/runs/47540568419) | Exact packaged baseline: both Ubuntu and Windows verify jobs successful; no failed steps. Independently read both job logs: **121/121 files and 1,697/1,697 tests passed on each**, lint 0 errors/1 warning, typecheck success, build identity matched and ZIP verification passed. Windows 26 workflow steps plus 3 setup/cleanup job steps (29 successful step records); DocuTrack ready 7168 ms within 30000 ms; show-dialog 4153 -> content-rendered 4689 ms = 536 ms; warm transitions 153–617 ms. Windows native and browser smokes passed. Publish-prototype skipped; no release/promotion implied. |
| [Native observer check 47540569534](https://github.com/1456319/Sig-Assist/actions/runs/47540569534) | Both desktop and recorder-browser jobs successful; checkout log confirms exact packaged SHA. Desktop synthetic native/capture checks green; recorder-browser build identity and Windows Edge pilot recorder passed. |
| Repeatability | Independently checked Windows job step conclusions for DocuTrack step 4: **5/5** consecutive cited runs (47535229395, 47537913260, 47538083709, 47538289889, 47540568419). Framework desktop step 11: **4/4** consecutive cited runs (47537913260, 47538083709, 47538289889, 47540568419). These are observed streaks, not a guarantee against future timing flakes. |

Sol Web verified the remote branch, commit file inventory, review text, manifest, build-input list, job/step statuses and relevant CI log excerpts via GitHub. Local test execution in the isolated worktree is Hydrogen's evidence, not a fresh local run by Sol Web.

## Stage 3 Gate 4 — portable parity: CLOSED

The authorized packaging commit `c96d354600b2aa48f8310023d25394021a91abdb` changes exactly `windows-demo/BUILD.json`, `windows-demo/Sig-Assist-Windows-Demo.zip` and `windows-demo/index.html`. The comparison from approved Pass B code contains only the Neon review and those three packaged files. Both exact-baseline workflows above confirm current source identity `21dfb7b82aee2199dac730200567911c392612ca812bd481deb26a11d19c7dd6` (manifest v0.1.42), matching ZIP content and recorder-browser success. This closes Gate 4 of the [Stage 3 checkpoint](STAGE-3-CHECKPOINT.md) for this baseline; historical failures remain documented. Future source changes require renewed parity verification.

The only changes in this checkpoint increment are this document and `docs/FULLAUTO-MISSING-INFO.md`; both are outside the explicit and recursive hashed input paths in `scripts/build-identity.mjs`. No source or portable package changes are made. Hydrogen should run `npm run prototype:check` on the documentation commit to confirm parity independently.

## Three remaining hardware/site external gates — OPEN

1. **Interactive owned capture.** On an isolated non-production Windows/Citrix fixture desktop at 96 DPI, run `node scripts/smoke-fullauto-owned-capture.mjs --require-interactive`. Require positive root and owned-modal PNG verification, all rejection cases and exact FOCUS rejection with non-overlapping blocker. This is the desktop-window evidence gate, not a separate CLI flag: the script dispatches native `--owned-fixture-capture` modes; `--desktop-window` is not a supported flag in this revision. Headless/non-interactive CI does not replace positive workstation proof. No patient windows.
2. **Actual non-production FrameworkLTC Day-1 evidence.** Use [collection kit sections 4–5 and addenda A1–A4](../docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md). Verify seven un-decompiled RxEntryView controls (Cycle Fill, Unit Dose, Type=PRN, Refills, Total Qty Written, Dispensed Date, Stop/DC Date), exact UIA IDs/patterns/lineage and independent reads; WPF nested AccessText and queue label inversion; tooltip/DevExpress ownership and Win32 styles; queue folder and selected message type; Facility Option 51 / StructuredSigModalView and OK-only vs Yes/No Expanded Sig Text layouts; Iguana PON/suffix, time skew and widened-query parity; explicit same/cross-facility 2/3-order sticky-batch protocol and reset baseline. Synthetic contracts and WinForms fixtures do not prove actual mappings. No speculative selectors or modal exemptions.
3. **Qualified clinical/site policy sign-off.** Confirm all five routes (morning, evening, sweeper, next_day_morning, next_day_sweeper), authoritative cutoffs and before/at/after boundaries, time source/TZ/DST, weekend/holiday/overnight cases and sticky-batch handling. Resolve Normal Saline exception, future-titration flags/DC timing (`paxit_titration_future` review class), Option 51 policy, high-alert and overlapping DOCX review classes with qualified staff. Unknown policy and evidence remain held; no quantities, clinical defaults, legal validity or route fallback inferred.

## Boundary and next action

Pre-equipment baseline approval is limited to the above exact code and package, not real-world automation readiness. No live clicks, writes, saves, submission, refusal, disposition, patient-window capture, speculative native mappings or unrestricted evidence sharing. Day-1 work requires authorized isolated non-production equipment and synthetic records; if unavailable, keep the gate blocked. The [missing-information tracker](../docs/FULLAUTO-MISSING-INFO.md) remains authoritative for open evidence. Jointly sealed (Sol Web + Neon) strictly for the pre-equipment passive/synthetic baseline and portable parity; do not promote, distribute, or enable live automation until Gates 1–3 are closed with verified non-production workstation and site sign-off evidence.
