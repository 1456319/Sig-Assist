# FullAuto continuation handoff

Work resumed from `b1c2fc38` with synthetic connector and browser fixtures. The sealed Stage 4 pre-equipment checkpoint remains the historical baseline. Day-1 workstation, actual Iguana and site approval gates remain open.

## Operator clarification

- Receipt at or before that route's cutoff is part of the current processing day. Strictly later receipt moves to the following day. The receipt clock, actual route cutoffs, and calendar exceptions still require confirmation. See the [evidence tracker](../docs/FULLAUTO-MISSING-INFO.md).
- An end-to-end dummy E-Rx feed is unavailable for the needed scenarios. Replay synthetic connector responses locally, using fixture IDs. This tests software behavior without patient creation or a test feed. See the [workstation kit](../docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md) for remaining external evidence.

## Review and reconciliation

- **LOV-C-001 reproduced** through the directory-reconnect callback. An approved local row replaced a same-revision folder row carrying an intake hold. The merge now carries holds across the same revision, preserves drafts, and clears single/split approval and copy state. Same-revision source conflicts hold for investigation. Older revision holds do not carry into a newer resolved revision.
- **LOV-C-005 reproduced** by replaying exact-message diagnosis enrichment at the same revision while the rendered split text stayed identical. Intake cleared approvals but the mounted split card kept its old local approval. The cards now reset on source identity, preserve the technician's persisted draft and require fresh review. Tests cover re-approval.

- **LOV-C-002 reproduced** through the mocked desktop bridge and the normal Detect open E-Rx UI. Conflicting visible Received values could pick the first editor, and explicit CancelRx/refill context still launched a time query. The bridge and browser now share context extraction. They reject conflicting readings while accepting equivalent 12-hour and 24-hour representations. The UI blocks automatic time lookup for explicit unsupported message types or folders, and still allows manual search and exact-PON lookup. Missing type/folder alone remains compatible with older partial snapshots. Verify deployed folder labels and the source of Received time with site evidence.

## Next reviewer passes

1. Review the exact approval changes and Receive-time guard on branch HEAD. Compare the shared extraction rules with approved workstation observations if they become available. Look for unsupported real labels and ensure they remain manual until mapped.
2. Design and review a fix for LOV-C-004 (reproduced below), then continue the remaining [Phase 1 findings](https://sigassistbackup.slack.com/archives/C0CNDMCJK6G/p1796583015772039). Findings outside the three reproduced above still need their own evidence.
3. Verify current Windows CI and portable ZIP parity. Offline passing results don't establish deployed Framework behavior or authorize live navigation.

Regression files: `tests/reviewSessionReconnect.test.tsx`, `tests/splitApprovalSource.test.tsx`, and `tests/erxTimeFallback.test.tsx`.

## Verification

- Baseline failures observed for all three findings before their fixes. The approval patch and Received-time patch were checkpointed separately.
- Final Linux verification: typecheck and build passed, ESLint reported zero errors and one existing warning, and the full suite passed 1,708 tests across 123 files.
- Rebuilt portable package v0.1.42 (`98d494a18b6f`), verified the packaged HTML, manifest and ZIP contents. The shared context module is shipped in the connector ZIP and copied by the bootstrap smoke.
- Exact package and code commit: [`4d16373d`](https://github.com/1456319/Sig-Assist/commit/4d16373d7731e00317c762ba16878fe75a96fb88). See [MVP checks](https://github.com/1456319/Sig-Assist/actions/runs/48458102756) and [native observer checks](https://github.com/1456319/Sig-Assist/actions/runs/48458102856) for platform status. No real order feed, Framework workstation, or site policy was exercised.

## LOV-C-004 follow-up: reproduced, fix open

In a temporary jsdom test on the packaged code, the existing synthetic NewRx fixture supplied directions without an indication and a separate primary diagnosis. The normal translator included the diagnosis, and `orderDatasetInput` omitted the description. Replaying matching synthetic `source_received` and accepted `technician_confirmed` rows without that context translated the order without the diagnosis and scored `literalFinalMatch: false`. This is a replay-input gap, not a change to the technician-reviewed instructions. No production export was used.

Acceptance for a future fix: distinguish older exports with unknown context from cases with known absence; exclude cases whose required context cannot be reconstructed from the match denominator. Review a bounded provenance signal before considering any expansion of exported data. Preserve current translation behavior and old export readability.

## De-identified workflow monitor

The recorder now has a separate de-identified mode for troubleshooting. The
[operator instructions](../docs/TEMPORARY-INTENSIFIED-LOGGING.md) identify the
specific JSONL bundle to review and share. The connector projects allowlisted
metadata before writing, supplies session-scoped fictional aliases, and keeps
both raw clinical values and identity lookup keys out of the bundle. Native PON
grouping is a candidate relationship, separate from verified patient/order
identity. Browser order stages, native workflow and failure/gap records remain
distinguishable. The private recorder and earlier artifacts are separate. All
validation used synthetic evidence. Validate real Framework coverage and review
disclosure requirements before relying on a site export.
