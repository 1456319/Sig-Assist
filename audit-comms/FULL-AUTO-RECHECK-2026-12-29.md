# Full Auto recheck handoff · 2026-12-29

[PR 66](https://github.com/1456319/Sig-Assist/pull/66) targets `Prototype-FullAuto` after PR 65 at `1b253a2c`.
[Runtime ee62327a](https://github.com/1456319/Sig-Assist/commit/ee62327a967dbe503b897f1e1269063ef01870a7)
and [test update bea866c1](https://github.com/1456319/Sig-Assist/commit/bea866c114c63058273ac8f43c28ba1b18289360)
contain the same v0.1.52 package, build `60c76df99f3b`.
The ZIP SHA-256 is `83e5c71e5485f141cd34cf3f11a9c8d22a3eb70dc6157b3a34a56f66b8fc2eed`.

## What is known

The v0.1.51 connector summary and detailed export describe the same two attempts. Both cleared the initial queue warning check, obtained an exact lookup candidate and ended in a pre-click `QUEUE_CHANGED` hold. Neither reached a verified destination. Other exports came from a previous page version. A later software identity hold from that page cannot explain the two v0.1.51 attempts. The steps recording covered a separate interval.

A PON-first scan can end before all rows are read. An incomplete grid by itself does not identify the failed check. The old result grouped bridge validation, focus, window checks, fresh reads and final binding under one code. There is insufficient evidence to bypass any of them.

## How to continue

1. Use one matching page and connector in a controlled workstation test. Follow [the hold guide](../docs/FRAMEWORK-DESKTOP.md#diagnosing-a-phase-1-hold). Export the connector summary immediately after the attempt. No recording or private payload is required to identify the check.
2. Compare the latest `phase1.begin` and terminal event. Review `queueCheck`, `queueRow` and `visibleIdentity` when present. The stored scan is the initial detection. The new fields describe the later verification. A visible match cannot substitute for the required fresh indexed read.
3. For a grid issue, extend `tests/fixtures/FrameworkGridFixture.cs` and `scripts/smoke-framework-grid.mjs` with a synthetic provider reproducing the specific behavior. Keep tests for mismatched rows, hidden cells, late warnings and a single invocation. For a session or source mismatch, isolate it in `tests/phaseOneSession.test.ts`. Never retry or convert ambiguous outcomes into a confirmed no-click result.
4. The helper reports only fixed labels. Keep new labels in `scripts/framework-erx-context.mjs` so the connector and summary use the same allowlist. Never include identifiers, window titles, exception text or recordings in GitHub.

## Validation

- Local tests and [Linux CI](https://github.com/1456319/Sig-Assist/actions/runs/52676610898) passed all 1,994 tests in 132 suites. The first test revision found both the status and event history. The follow-up scoped the assertion to the status and passed. Changed-file lint, build type checking, prototype package verification and the packaged Chromium connector check passed. A local comparison found matching summary and status labels for all 46 fixed check codes.
- The [Windows grid step](https://github.com/1456319/Sig-Assist/actions/runs/52676451643/job/163019811895) on the runtime revision passed, including the synthetic missing indexed cell scenario. [Both native observer jobs](https://github.com/1456319/Sig-Assist/actions/runs/52676451619) passed. The complete Windows workflow on the updated tests and documentation-only CI were pending when recorded.
- No live order was acted on. The specific reason for the original recheck failure remains unknown until a controlled attempt provides the new fields. This is a diagnostic release.
