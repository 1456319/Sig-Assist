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
