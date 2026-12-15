# Recorder and Detect review, December 11

The review branch starts at `Prototype-FullAuto` commit `4f40c3c`. Its
portable build `8d593988` remains the baseline for the installed Detect
retest. The current review package is v0.1.42 build `fe5f37171643`.
It supersedes `655d145f6c8a` and the recorder-only build `378e15a18caa`.

## December 12 follow-up for Ember

The [recovery checkpoint](https://github.com/1456319/Sig-Assist/commit/2a4baa68e48f063a711a28a8c5a920d208de7a0b)
adds bounded retries, a persistent review breakdown and a direct probe when
scrolling exposes no new row indices. The follow-up package labels an
unmatched facility as **by time only** and offers a wider search. Ember
retains integration on [PR #49](https://github.com/1456319/Sig-Assist/pull/49).

- Two new reports advertised 94 rows and returned zero. Another grid
  repeatedly exposed just the first 30 of 122. On Windows, the synthetic
  stale-grid test recovered row 40 after scrolling. The native checks
  [passed](https://github.com/1456319/Sig-Assist/actions/runs/48937025181).
  Recovery on the installed provider remains unverified.
- In a synthetic replay, 1,250 earlier logs filled both original windows.
  Build `655d145f6c8a` missed the target. Build `fe5f37171643` found it on
  request three and ranked it first of eight with no automatic selection.
  The real reports do not prove that a limit caused every miss.
- The rolling trace retained 24 unmatched cancellation notices and eight
  decode failures. It cannot account for the full reported 37. The separate
  indication warnings do not contribute to that total. New reports record
  per-batch review counts and per-search request and overlap counts. Keep
  raw exports private. See [the retest guide](../docs/FRAMEWORK-DESKTOP.md#when-the-details-grid-hides-the-pon).
- Local verification passed 1,770 tests plus four bounds tests, typechecking,
  ZIP comparison and the packaged browser exercise. The latter verified
  2,000 overlapping copies and one unreadable message counted once. Lint
  has one existing hook warning. Follow [the latest Windows and Ubuntu
  checks](https://github.com/1456319/Sig-Assist/pull/49/checks) for this
  package. The earlier [push](https://github.com/1456319/Sig-Assist/actions/runs/48937025132)
  and [PR](https://github.com/1456319/Sig-Assist/actions/runs/48937028691)
  passed both Windows grid steps and the Ubuntu jobs at checkpoint time.
- On the next ordinary failure, distinguish direct PON recovery from finding
  the correct candidate. Record the build prefix, advertised and read row
  counts, stale pages, number of requests, capped pages, overlaps, warning
  breakdown and whether the target was listed. A time match leaves Send
  blocked. The read budget and the per-request limit are unchanged.

## Earlier hidden E-Rx grid recovery on 655d145f

Four earlier failed reports advertised 101 or 127 rows, exposed no cells and
still had a consistent visible Received time. These reports cannot establish
whether an interior cell was readable or an Iguana response hit its limit.

- `fd23a24` starts each indexed page near the center. Previously two offscreen
  probes and one unreadable edge could consume all three misses. An empty
  read also triggers a fresh request for the grid pattern on the same element.
  The [Windows grid test](https://github.com/1456319/Sig-Assist/actions/runs/48922190172)
  recovered the synthetic PON at row 64 of 127 with each page's first three
  rows unavailable. [Native checks](https://github.com/1456319/Sig-Assist/actions/runs/48922190206) passed.
- [`e85c4a7`](https://github.com/1456319/Sig-Assist/commit/e85c4a709ce9c00d8682dbdc0273bff73c50fa54)
  retries a capped 15-minute search once within two minutes of Received on
  either side. Both sets go through intake together. Only eligible current
  revisions appear, in order of server log proximity. Facility matching uses
  the facility field alone. A match never selects an order or authorizes Send.

In a browser replay of the two committed ZIPs, the baseline showed an
unrelated order whose PON contained the facility code and missed the nearest
one. The new package listed the nearest first, retained the other eligible
order and excluded the unrelated one. Both left selection pending.
The packaged-page regression in `scripts/smoke-iguana.mjs` also passed locally
through the connector with synthetic desktop and upstream responses.

Local verification passed all 1,766 tests across 125 files, typechecking and
ZIP comparison. Lint has one existing hook warning. At handoff the runtime
[push](https://github.com/1456319/Sig-Assist/actions/runs/48922733671) and
[PR](https://github.com/1456319/Sig-Assist/actions/runs/48922737941) checks
had passed Ubuntu and were still running on Windows. Follow the latest
[PR checks](https://github.com/1456319/Sig-Assist/pull/49/checks) for the added browser regression.

Ember retains integration. Record the build prefix for each ordinary retest.
Keep the installed baseline separate from this review ZIP. Compare direct
PON recovery, attempted rows, stop reason and whether the correct order was
available in the chooser. A useful time match is a separate outcome from
direct cell recovery. Keep raw reports on the workstation.

## Original recorder and diagnostics changes

| Commit | Evidence and fix |
| --- | --- |
| `a0323da` | Before the next poll, the previous window's listener recorded a Save invocation and popup after replacement. Both same-order and different-order reproductions failed on the baseline. Detect now refreshes the recorder selection immediately. Late callbacks, read results and errors are checked against the current selection. |
| `add6c8f` | An ordinary child control could satisfy the native parent-chain check. Only owned top-level window-object events for the window itself now create lifecycle records. The Windows smoke toggles a child and an unowned window, then shows and hides a modeless owned window between snapshots. It repeats with UI Automation subscriptions disabled. |
| `f244696` | A provider advertising zero rows used to satisfy the complete-read check. The report now flags an incomplete read. The direct sweep marks its method only on the first probe and counts attempted rows separately from retries. The read budget, failure cap, scrolling and recovery order are unchanged. |

## Original recorder verification and next evidence

- Local checks passed for 1,760 tests across 125 files, typechecking, packaging and ZIP verification. Lint reported one existing hook warning in `FullAutoIncidentPanel.tsx`.
- The seven targeted suites passed 108 tests, including the HTTP de-identified export after a window replacement. The test checks the current listener's action and unpaired popup edges, and rejects stale clicks and private canary text.
- [Windows popup fixture run](https://github.com/1456319/Sig-Assist/actions/runs/48919811249) passed. Follow [native checks](https://github.com/1456319/Sig-Assist/actions/runs/48919955448) and [MVP checks](https://github.com/1456319/Sig-Assist/actions/runs/48919955423) on the packaged runtime for the final Windows results.
- Keep the installed retest separate. The previous failures advertised rows but returned no cells. The zero-advertised-row fix cannot explain those captures. On the next ordinary Detect, compare the build prefix, advertised and recovered counts, method, failure counts, stop reason and PON-found flag. Keep raw diagnostics local. See [diagnostics](../docs/FRAMEWORK-DESKTOP.md#diagnostics-and-setup).
- An owned window can disappear before the hook can check ownership. Installed popup timing and DevExpress recovery remain unverified. A lifecycle event alone cannot establish modality, order identity, a clinical action or a durable save.
