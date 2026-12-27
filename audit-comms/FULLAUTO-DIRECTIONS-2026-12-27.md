# FullAuto Directions and recorder handoff · 27 December 2026

The review branch `fix/fullauto-recovery-dec27` starts at `Prototype-FullAuto` commit `b8a7ea4`. The last runtime commit is [f02e8f2](https://github.com/1456319/Sig-Assist/commit/f02e8f2eade2d77df3f53c1c08325b36c251fa21). The packaged build is **0.1.46** with build ID `0e7fcd706176cd166e036e2e0c425ab00e2954f6371fd698852443cbeab59c9b`. The ZIP SHA-256 is `a6f53661a2d6018ecc500feb83e68126a7aef056e6892703e4e294bfff7fb200`.

## What the technician sees

After an opted-in Process Request, the next page and source evidence are reported separately. A page-only result opens local review with a reminder to verify the order. It carries no field mapping. Contradictory identity or a blocked confirmation requires inspection in Framework. Stop after dispatch cannot retract the click.

When the next screen is Directions, the helper uses both existing scans. Exactly one two-column detail grid must belong to the successor, with one matching PON, Message ID and Sender ID. Rows in a retained Work Queue shell are insufficient. Only unique, visible, writable SIG or administration-times fields whose identity and contents agree across reads can be offered. A duplicate SIG does not suppress an independently identified times field. There is no extra discovery call, scrolling or automatic field write.

A fresh token is limited to the reviewed transfer path. It cannot invoke Process Request. A later approved Send rechecks the source, wizard, page, grid, field and prior text, then checks the result. If a discontinuation warning, unresolved refresh, changed local order or policy invalidates the handoff while Framework is processing, preserve the navigation result and stop automatic selection. Inspect the current state before proceeding.

## Recovery and evidence

- `41a063a` reproduces five failures on the baseline. `aa95a2d` serializes bridge Start, Stop, status and observation reads with observer shutdown and journal startup. A duplicate start returns `created: false`. A retired writer or pending finish cannot stop the next generation. Forced retirement exposes unreported queue drops.
- `16ea1ba` adds native destination checks, a fresh Directions mapping, and the post-click eligibility check. The previous UI could report an ordinary handoff after a queue clear or E-DC arrived during dispatch.
- `f02e8f2` scopes bridge events to the session in which the request began. A delayed completion previously appeared in a replacement journal. The deidentified desktop result now includes allowed page and evidence codes plus attempted, verified and uncertain flags. No editor contents or native selectors are added to that record. A stopped session can have a begin event without an end event. Never infer that a missing outcome permits a retry.

## Reproduction and remaining checks

Local Linux checks passed with Node 24. `npm test -- --maxWorkers=4 --minWorkers=1` ran 1,917 tests in 131 files. Type checking and `npm run prototype:package` passed. Lint has the existing hook dependency warning in FullAutoIncidentPanel. The source lookup matched all 388 codes. The packaged Iguana and recorder workflows passed in Chromium, as did all 62 HTTP clipboard replays. Opening the HTML file directly in the Linux headless browser produced the same clipboard permission prompt on 0.1.45 and 0.1.46. The direct-file smoke test timed out waiting for a successful copy. A separate check confirmed the fallback selected the correct draft and displayed the Ctrl+C instruction on both builds. Check the direct-file Edge job independently.

Ubuntu and both native observer jobs passed on the runtime commit. The Windows matrix was still running at handoff. Review the [Windows and Ubuntu matrix](https://github.com/1456319/Sig-Assist/actions/runs/52079567791) and [native observer jobs](https://github.com/1456319/Sig-Assist/actions/runs/52079567806) before merging. Windows runs `node scripts/smoke-framework-grid.mjs` with a synthetic WPF provider. The Directions cases check duplicate editors, stale message rejection, reviewed transfer and a single BackButton invocation. No production workstation or patient record was used.

For the next supervised observation, count page-only versus source-matched results by destination. Verify that the installed Directions layout actually exposes all three identifiers under that page. If it does not, investigate its control hierarchy without relaxing identity checks. Keep other wizard transitions and final sign-off with the technician. Crash recovery across connector restarts and unattended multi-order processing remain open.
