# Full Auto queue hold and export handoff · 2026-12-29

[PR 65](https://github.com/1456319/Sig-Assist/pull/65) targets `Prototype-FullAuto` at base `2b36c660`.
Native checkpoint `5661e685` introduced the window checks. Use runtime checkpoint
[7b23e192](https://github.com/1456319/Sig-Assist/commit/7b23e192a6b9049cc1114b1edad02dd5dd6a417f)
for both native changes and the default diagnostic summaries.
The portable v0.1.51 build starts with `07dc0253e408`. ZIP SHA-256 is
`13154a27751068da9988a568eef76aa47b88daa57397685205f91aa1d84264c2`.

## Finding and scope

The previous rule classified every visible child Window as a blocker.
The active VB6 form containing the WPF wizard and a disabled sibling can
both meet that rule. A later desktop snapshot can reproduce the condition
but cannot rule out a transient warning during an earlier attempt.

`windows/FrameworkDesktop.cs` checks for warning fields and popup classes
first. A blank EPCS or HL7 warning field still holds. The narrow host
exception needs the visible root, client, enabled wizard host and matching
direct children. The optional disabled form must contain only two disabled
leaf picture panes. Unexpected windows, duplicate node IDs in this layout,
a changed wizard parent and ambiguous bindings are grounds to stop.
The check does not select orders or authorize an action on its own.
Keep focus, queue scope, exact source matching, eligibility, one-use
receipts and native revalidation intact. There is no auto-save or submission.

## What to collect

1. For a controlled test with a synthetic NewRx, confirm the build in the
   running page. Start the connector from the extracted package in the same
   Windows session. Use Full Auto once and observe the next screen or hold.
2. Before retrying or leaving Order Queue, use **Capture import and diagnostics
   → Export connector diagnostics**. The latest automatic scan replaces its
   predecessor. Manual Inspect does not overwrite this projected tree. Check
   the last Phase 1 event and the warning category. A failed acquisition can
   have no scan.
3. If the category is `NESTED_WINDOW`, compare the tree with
   `tests/fixtures/QueueGuardFixture.cs`. Reproduce any new layout using
   synthetic nodes and negative tests. Do not widen the exception by caption
   or ignore disabled windows globally. For an uncertain transition, inspect
   the destination before any further action.

Connector and desktop summaries use fixed categories, counts and local
ordinals. Trace downloads and clipboard output omit free text. A case
summary reports counts only. Private exports retain the originals and must
remain in approved storage. Treat private backups, shared log writes, dataset
exports, feedback, screenshots and screen recordings as potentially sensitive.
Never attach source captures or order data to GitHub.

## Verification

- At the runtime checkpoint, [Linux checks and Windows queue fixture](https://github.com/1456319/Sig-Assist/actions/runs/52670167261) passed, including all 1,981 Linux tests across 132 suites. Both [native observer jobs](https://github.com/1456319/Sig-Assist/actions/runs/52670167241) passed. Full Windows workflow and final documentation/test commit CI were still pending at handoff.
- Local typecheck, prototype packaging and ZIP comparison, 51 focused Phase 1 tests and the packaged Chromium checks passed. Those checks covered 62 Workbench replays, the pilot recorder, the connector, a no-click hold, single invocation and the private and default export paths. The last commit adds desktop and trace download assertions to the browser check without changing the shipped runtime. Lint reported an existing effect dependency warning in `FullAutoIncidentPanel.tsx`.
- No live Framework actions were performed. The next verification is a controlled workstation check. This change covers the first transition only.
- The full local run had one timeout in the 10,000-record dataset test alongside other jobs. The unchanged dataset suite passed 13/13 in isolation, including the stress case in 25.2 seconds. The same suite passed in Linux CI.
