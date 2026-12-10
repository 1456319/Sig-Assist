# FullAuto continuation handoff

Work resumed from `b1c2fc38` with synthetic connector and browser fixtures. The sealed Stage 4 pre-equipment checkpoint remains the historical baseline. Day-1 workstation, actual Iguana and site approval gates remain open.

## Operator clarification

- Receipt at or before that route's cutoff is part of the current processing day. Strictly later receipt moves to the following day. The receipt clock, actual route cutoffs, and calendar exceptions still require confirmation. See the [evidence tracker](../docs/FULLAUTO-MISSING-INFO.md).
- An end-to-end dummy E-Rx feed is unavailable for the needed scenarios. Replay synthetic connector responses locally, using fixture IDs. This tests software behavior without patient creation or a test feed. See the [workstation kit](../docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md) for remaining external evidence.

## Review and reconciliation

- **LOV-C-001 reproduced** through the directory-reconnect callback. An approved local row replaced a same-revision folder row carrying an intake hold. The merge now carries holds across the same revision, preserves drafts, and clears single/split approval and copy state. Same-revision source conflicts hold for investigation. Older revision holds do not carry into a newer resolved revision.
- **LOV-C-005 reproduced** by replaying exact-message diagnosis enrichment at the same revision while the rendered split text stayed identical. Intake cleared approvals but the mounted split card kept its old local approval. The cards now reset on source identity, preserve the technician's persisted draft and require fresh review. Tests cover re-approval.

Continue with LOV-C-002 (conflicting Received reads and non-NewRx context), then LOV-C-004 (dataset diagnosis provenance). See [Phase 1 findings](https://sigassistbackup.slack.com/archives/C0CNDMCJK6G/p1796583015772039). Preserve the distinction between an offline result and real-workstation evidence.
