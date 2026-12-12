# Recorder and Detect review, December 11

The review branch starts at `Prototype-FullAuto` commit `4f40c3c`. Its
portable build `8d593988` remains the baseline for the installed Detect
retest. The review package is v0.1.42 build `378e15a18caa`.

## What changed

| Commit | Evidence and fix |
| --- | --- |
| `a0323da` | Before the next poll, the previous window's listener recorded a Save invocation and popup after replacement. Both same-order and different-order reproductions failed on the baseline. Detect now refreshes the recorder selection immediately. Late callbacks, read results and errors are checked against the current selection. |
| `add6c8f` | An ordinary child control could satisfy the native parent-chain check. Only owned top-level window-object events for the window itself now create lifecycle records. The Windows smoke toggles a child and an unowned window, then shows and hides a modeless owned window between snapshots. It repeats with UI Automation subscriptions disabled. |
| `f244696` | A provider advertising zero rows used to satisfy the complete-read check. The report now flags an incomplete read. The direct sweep marks its method only on the first probe and counts attempted rows separately from retries. The read budget, failure cap, scrolling and recovery order are unchanged. |

## Verification and next evidence

- Local checks passed for 1,760 tests across 125 files, typechecking, packaging and ZIP verification. Lint reported one existing hook warning in `FullAutoIncidentPanel.tsx`.
- The seven targeted suites passed 108 tests, including the HTTP de-identified export after a window replacement. The test checks the current listener's action and unpaired popup edges, and rejects stale clicks and private canary text.
- [Windows popup fixture run](https://github.com/1456319/Sig-Assist/actions/runs/48919811249) passed. Follow [native checks](https://github.com/1456319/Sig-Assist/actions/runs/48919955448) and [MVP checks](https://github.com/1456319/Sig-Assist/actions/runs/48919955423) on the packaged runtime for the final Windows results.
- Keep the installed retest separate. The previous failures advertised rows but returned no cells. The zero-advertised-row fix cannot explain those captures. On the next ordinary Detect, compare the build prefix, advertised and recovered counts, method, failure counts, stop reason and PON-found flag. Keep raw diagnostics local. See [diagnostics](../docs/FRAMEWORK-DESKTOP.md#diagnostics-and-setup).
- An owned window can disappear before the hook can check ownership. Installed popup timing and DevExpress recovery remain unverified. A lifecycle event alone cannot establish modality, order identity, a clinical action or a durable save.
