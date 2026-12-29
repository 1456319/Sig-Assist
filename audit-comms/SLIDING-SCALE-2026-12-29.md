# Sliding-scale and discrepancy handoff · December 29, 2026

The `Prototype-FullAuto` baseline is `9391085`. Remote checkpoints on `fix/ssi-translation-and-reports` are `49a3f17` for discrepancy drafts, `35085a6` for the table and schedule parsers and `ee1c53a79528c6b1253cd6f09d68d9a5f2a91552` for independent label review and archive corrections. The Windows package at the last checkpoint is v0.1.48, build `bc4ee6d1ebbd`. Do not use the earlier intermediate builds.

## Reproduction

Use `node scripts/replay-discrepancies.mjs recent.json archive.json` with local exports outside the checkout. It restores saved exclusions, template and available structured evidence, deduplicates report IDs, and prints aggregate counts. Treat matching technician text as a diagnostic only. Some reports correct earlier submissions, preserve the original failed draft, or place the correction in comments. Never commit exports or patient-specific fixtures.

- The 28 recent IDs also occur in the 258-report archive. With recorded settings the baseline returned two empty suggestions. The current engine produced 258 nonempty drafts. Exact technician text matched 67, up from 62. The remaining differences have not all been adjudicated.
- Across 19 scale reports with 15 distinct direction strings, whole-source fallbacks went from eight to zero. All 19 now have dose bands. One malformed comparison retains a blocking placeholder with the source fragment in the review finding. A broken repeated dose never supplies a number. Gaps and overlaps still require source review.
- The confirmed example measures 229 estimated expanded characters. The provisional scale budget is 230. The independent meal and bedtime cards measure 217 and 200 individually. A fixed dose with a correction scale retains the shared check. See [format and test cases](../docs/SLIDING-SCALE-FORMAT.md).
- Queue and Workbench exports retain source directions, generated suggestion, corrected draft and optional comments. Empty comments in historical reports cannot be recovered.

## Checks and remaining work

Local Vitest passed 1,943 tests across 131 files. TypeScript, reference lookup, build and ZIP integrity passed. Lint reported the existing FullAutoIncidentPanel hook warning. The HTTP browser workflow replayed 62 synthetic regression cases, including archive export. Packaged connector and Iguana smoke checks passed. The extracted HTML reproduced the example and separate card limits. Direct-file clipboard confirmation timed out in the local headless browser without pre-granted clipboard permissions. With those permissions, all 62 direct-file browser cases passed against the extracted ZIP.

Check the PR's Windows Edge and Ubuntu runs before promotion. Verify actual printed expansion and label capacity with an approved test case. The estimated length is not a verified vendor maximum. Review medically ambiguous fragments against the original directions. No live workstation, printer or patient order was used.

## Follow-up audit of v0.1.50 · PR #64

This section supersedes the earlier placeholder and replay counts. Baseline
`819af1474440c1de02d0b6d844c44e7a5d160513` already includes the earlier PR
and Neon's recovery. GitHub branch `fix/v50-scale-audit` checkpoints
`b9c0c03b2617e4990c52021c715e5cd2eb0fb482` and
`83810d59cc2afb311f9ab2979d6a5f7de4d34c8f` contain the runtime fixes.
The site clarification is in `a6a58cf34f0eeaa34b8cdfb4f871535a541d5bfe`,
which ships v0.1.50 build `200d6b1ffbbe`. Extract the review ZIP
separately because an equal version should never replace another review build.

- The new regression cases catch a tenfold decimal error with misspelled units,
  dropped fixed-dose prefixes, bedtime call leakage, unique companion doses
  conceded under budget pressure and overly broad removal of stray numbers.
  The approved malformed comparison is a visible best-effort suggestion.
  Conflicting numeric fragments and alternative actions still require review.
- The technician confirmed the standard emergency kit IM default. In an
  unqualified low-band rescue the parser keeps 1MG or 1ML as written, uses
  1ML when absent and IM when absent, and displays which details came from
  the site default. Explicit different amounts, routes or alternative
  formulations do not receive this default. Verified all three paths through
  the direct-file Workbench and confirmed the input stayed unchanged.
- Both checkout shortcuts still delegate to one launcher. When local rebuilding
  fails, extract the paired helpers and HTML from the matching ZIP into a fresh
  temporary folder. Reject an older release and fail visibly on mismatched
  package metadata. The Windows smoke exercise uses a synthetic probe.
- Replay of the two private exports deduplicated 28 repeated reports.
  All 258 returned a draft, 67 matched the saved correction literally and
  ten historical notes were empty. There were 19 scale reports with 15 distinct
  directions, 19 drafts with bands, zero source fallbacks, one noise warning,
  zero unresolved markers and zero over-budget drafts. Five matched the saved
  technician text exactly. All 100 explicit numeric condition/dose pairs with
  equals signs were found in output, including repetitions. This count cannot
  check prose-only actions, schedule association or the correctness of a
  historical correction. Do not train on superseded submissions.
- Local checks passed for 1,976 tests across 131 files, TypeScript and build,
  all 388 reference codes, package integrity, synthetic Iguana and HTTP
  Chromium replay including the noisy source fixture. Direct file mode in
  headless Linux timed out on clipboard write without an up-front permission
  grant and passed with it. The Windows Edge test still checks the user gesture without pregranting clipboard access. Lint has
  the existing FullAutoIncidentPanel hook warning. Windows no-npm recovery
  passed on 83810d5. Its 1,320-event journal test timed out at five seconds,
  then passed unchanged on c831d4b and locally with the default timeout.
  Check the latest CI runs and real label preview with approved synthetic
  directions before promotion. No live orders were used.
