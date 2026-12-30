# Full Auto diagnostic export · v0.1.53

[Runtime and package ac6e0e5c](https://github.com/1456319/Sig-Assist/commit/ac6e0e5c2dfefe522e203d27b6301674bb1dd813) target `Prototype-FullAuto` at `ff23ae1a`. Build ID starts with `091448798ebf`. ZIP SHA-256 is `b91bdecf6db9809cf7b418c1f3ae89011533a919a2e00b36aac7d54f9cf43f8b`.

## Evidence

The v0.1.52 hold reported `ROW_BINDING / MESSAGE / ALL_MATCH`. The visible identifiers agreed, but the helper could not confirm that an indexed Message ID cell belonged to the selected row and grid. That build did not distinguish the two columns or the specific check. The new fields describe the failure and leave the verification requirements in place.

- [Windows and Linux](https://github.com/1456319/Sig-Assist/actions/runs/52678656980) each passed 1,997 tests in 133 files, lint, type checks and package checks. [Native observer checks](https://github.com/1456319/Sig-Assist/actions/runs/52678657035) passed.
- The Windows fixture deliberately returned the wrong value cell. The helper held with `VALUE / NAME_COORDINATES` and no invocation. This is a synthetic example. The live failure could have a different cause.
- The packaged Edge test exported five attempts without another desktop action or lookup. A separate check of the ZIP export code with synthetic data verified an empty export, ten of twelve retained attempts, 80 of 81 desktop responses, a 4,976 ms hold after 25,000 unrelated events and removal of test strings.

## Next workstation check

Use a matching page and connector in a controlled test. Follow [the hold guide](../docs/FRAMEWORK-DESKTOP.md#diagnosing-a-phase-1-hold) before leaving Order Queue. If a binding hold recurs, compare `queueRow`, `cellColumn`, `cellCheck` and `visibleIdentity` in the same event. Reproduce the observed behavior in `tests/fixtures/FrameworkGridFixture.cs` and `scripts/smoke-framework-grid.mjs` before changing the helper. Preserve the wrong-cell no-click test. No live Framework verification was performed for this handoff. Keep private captures out of GitHub.
