# Afternoon functionality checkpoint — 2026-11-28

**Latest runtime: v0.1.30**, build `25387d6f7fcf`. The chronological entries
below preserve earlier checkpoints. CI/remote verification is recorded in
EXCHANGE; raw clinical evidence is excluded from this report.

## Baseline and coordination

Fetched prototype at `a2b9fccd4d30d78ac5badf60e364d3ebb75e950a`, then preserved
Neon's installer assignment as `e75ea7e2b58d5a6a37f0f85149708ea68b010939`
(`MSG-C-018`). Runtime baseline was still v0.1.22 at
`7dca67e07b3c5f8cdb4dced8a77d87a1f4fe9305`.

C owns implementation and delivery. Neon is an independent reviewer, not an
approval gate. Earlier audit votes remain historical evidence. Neon should
reuse MSG-C-018 and return immutable installer references, interface contracts,
limitations and one synthetic test for supported read-only integration leads.
Kimi/Hydrogen have stepped away. No FWDirect or live pharmacy actions.

## v0.1.23: live sliding-scale draft/group budget

Implements `FIX-N-002a@r1` against the verified v0.1.22 source:

- Measure the actual editable single draft or all split parts joined with
  ordinary Framework Preview Sig's ` ; ` separator. The unified preview is
  excluded to avoid double counting.
- Copy, queue review status and direct Send use the same live group measurement:
  both typed and estimated expanded length must be at most 199.
- Recognize scales from original directions/drug or established suggestions;
  removing CBS/SS from an edited draft does not bypass the check.
- Measurement does not apply concessions, retranslate, trim or remove clinical
  instructions. Existing initial translation concessions remain unchanged.
- An under-limit edit immediately clears the current length alert/block.
  Editing still invalidates the changed draft's review stamp; the technician
  must review it again. Expanding it over budget blocks actions again.
- Static initial over-limit banners are replaced by the editable panel's live
  warning. Other clinical findings and concession history remain visible;
  engine results remain intact in diagnostics and feedback.
- Non-scale length policy is unchanged. No new concession checkbox.

Executed locally: **1,517 tests in 110 files**, lint, application typecheck,
production build, `prototype:package` and source/page/BUILD/ZIP identity checks.
The 11 added tests cover exact 199/200 boundaries, read-only measurement,
expanded-only overflow, combined split overflow, prefix removal, immediate
recovery and fresh approval, retained findings, non-scale scope and actual
queue wiring for single/split Copy and direct Send eligibility.

These are Linux/DOM/synthetic checks. They do not demonstrate a real Framework
workstation transfer or the site's live expansion dictionary. The budget uses
the existing reference/site expansion estimate; Framework Preview Sig remains
part of technician review.

## New private batch: coverage, not accepted-final accuracy

Inventoried an actual UTF-8 JSONL export: one batch header and 220 observations.
Raw evidence and extracted SIGs remain outside the public repository.

| Measure | Result |
| --- | ---: |
| Source observations replayed | 203 |
| Passive Framework observations, deliberately skipped | 17 |
| Duplicate observation identities | 0 |
| Distinct drug/source-prose pairs | 183 |
| Repeated pairs excluded from unique-case triage | 20 |
| Unique cases with any finding, including applied corrections | 61 |
| Unique cases with a review warning | 25 |
| Unique split groups | 6 |
| Parse/replay errors | 0 |
| Eligible whole-order technician-final comparisons | 0 |

Source observations came from v0.1.19/v0.1.20, all Iguana source captures.
All passive observations were explicitly unpaired. The export contained no
policy snapshots or technician-confirmed accepted finals. Replayed with shipped
default preferences; personal exclusions cannot be reconstructed from absence.
Do not treat passive text, an unrated suggestion or a copied split part as an
accepted whole-order answer.

Privately reviewed the four distinct sliding scales and five wound-care
directions against their outputs. Scale bands/doses, notification thresholds,
schedule and retained source qualifiers were preserved in those cases. Wound
sites, routine/PRN separation, shift/weekday qualifiers and dressing conditions
were retained. This focused review is not a clinical accuracy score for all
183 cases. Several wound cases still carry generic Missing Frequency warnings;
these come from the PRN branch without a stated interval, so no broad warning
suppression is justified.
Other warning categories include retained wording, additional instructions,
unverified doses/routes, conflicting durations/routes and non-scale length.

Replayed the complete batch again with v0.1.23: all 220 row outcomes compared,
**zero translation or finding-content changes** from v0.1.22 (generated finding
IDs varied; compare clinical content separately). This repair changes review
and transfer eligibility, not translated instructions. Private outputs retain
provenance and repeated observations; unique-case extraction is a separate view.

Cross-batch comparison against the preceding two exports found that all 142
earlier drug/prose pairs recur in this batch. There are **41 genuinely new
pairs**, bringing the union to **183**, rather than 577 independent cases.
The combined replay covers 557 source observations, three earlier technician
confirmation records and 17 passive observations: 577 unique observation
identities, two earlier policy snapshots, zero parse/replay errors and still
zero eligible whole-order accepted-final comparisons. Retain build-specific
observation history while counting corpus growth separately.

An additional independent field check covered **71 observations / 62 distinct
pairs** with an explicit numeric tablet/capsule count, oral route and one of six
simple literal routine frequencies. All compared dose-count/form, PO route and
frequency fields matched. Conditional, weekday, meal, PRN, split and extra-action
directions were excluded; indications and other clinical details were outside
this check. A chewable tablet was checked against the root `1CHT = CHEW 1
TABLET` reference. An independent band comparison also matched all **15 ordered
lower-bound/upper-bound/unit-dose triples across four scales**. These are bounded
semantic checks, not an accepted-final accuracy denominator.

Private triage of the 25 unique cases with review warnings produced three
separately reproduced functional improvement candidates. See `C-DATA-001` to
`C-DATA-003` in FINDINGS. Their current fallback preserves source directions;
they are not part of the v0.1.23 repair. Other flagged supplemental, conflicting,
unsupported and over-length instructions remain visible for technician review.

## Delivery verification at 1:49 p.m. Eastern

Runtime and matching downloads are preserved at
[`6177c5e897f6b5b04583af31b0e383e3b2bc5929`](https://github.com/1456319/Sig-Assist/commit/6177c5e897f6b5b04583af31b0e383e3b2bc5929),
build `a8cf009579a28cca9317839152042e07e5bc7b8a00ff168518ea5c8144df7f1e`.
All intended Git blobs were verified after fetching the remote commit.
[MVP run 46177112590](https://github.com/1456319/Sig-Assist/actions/runs/46177112590)
passed **Windows, Linux and prototype publication**. This includes Windows
synthetic DocuTrack/Framework controls, DOM tests, desktop transfer fixtures,
Edge/server/direct-file workflows, launcher and passive-recorder checks.
It does not establish pharmacy-workstation compatibility or an accepted-final
clinical accuracy percentage. The subsequent coordination/coverage update has
no runtime or download changes and receives its own normal CI run.

## Next scheduled run

### 2:30 p.m. continuation — v0.1.24

Fetched `a9bbed7be667b17f3e6d0168b3d01a6ad2459bdd`; its normal CI passed.
There was no new Neon response. Reused MSG-C-018 and continued independently.

Implemented C-DATA-003's reproduced tube-route false conflict for two known
diagnostic qualifiers after FOR. This is a validation-only view of the source:
`NOT ELSEWHERE CLASSIFIED` and `WITHOUT COMPLICATION(S)` no longer prevent
recognition of an explicit enteral route. Source/translated qualifiers remain
intact. Unknown negations and actual route conflicts remain in manual review.
No broad negation parser, warning suppression or live-action feature was added.

Eighteen synthetic regressions exercise G/PEG/J/NG/enteral routes, preserved
qualifiers, pre-indication negation, unresolved negation, conflicting routes,
and later negative instructions. Eight failed before the change and all pass
afterward. Full local suite: **1,535 tests / 111 files**, with lint, TypeScript
production build and matching Windows package checks passing. New runtime build
is `98e3295e350a` (v0.1.24).

Re-materialized the authorized private export and compared v0.1.23 with the
repair, using separate source worktrees. All 220 rows replayed; exactly one
source observation changed translation/finding content. Its original diagnostic
qualifier remains in the translated result. Remaining rows, including the
sliding-scale and treatment cases, retained their content. No parse/replay
errors. No new accepted-final accuracy denominator is available. Full replay
outputs remain private. The previous corpus growth/coverage counts still apply.

Remote preservation and Windows/Linux/publication CI are recorded in EXCHANGE
when complete. Native code was not changed; Windows fixture results are not
evidence of a real pharmacy-workstation test. C-DATA-001/002 remain separate
functional follow-ups. Neon's installer assignment remains open.

### Oral-gel continuation — v0.1.25

Preserved v0.1.24 at `ff1ee5cb48ccba98d31ef2fe8a03ba79af48e0cb` before
starting this separate repair. Implemented C-DATA-002 for explicit ORAL GEL
labeling and an explicitly measured oral mL dose. This reuses the existing
liquid volume/concentration calculation. Unsupported/mixed routes, ambiguous
labeling and missing/variable quantities require review. Ordinary unspecified
gels keep their topical classification; no package quantity is inferred.

Eighteen synthetic regressions were executed: seven failed before the change,
all pass afterward. They cover volume/concentration, written quantities,
frequency, PRN, course and supplemental-instruction retention, plus topical
and unsupported-route controls. Full local suite: **1,553 tests / 112 files**;
lint, application typecheck, production build, package and page/BUILD/ZIP checks
pass. Runtime: **v0.1.25**, build
`11a9c6a5e345f000cf4c33d6bb1e9e6b9e009f8aa05043d3352fd92268c9c656`.

Private comparison with v0.1.24 changed exactly one source observation. The
entered volume, oral route, PRN, course and indication were checked and retained;
its missing-PRN-interval warning remains appropriate. Compared with v0.1.23,
the two repairs change two source observations in total. All other 218 row
outcomes retain translation/finding content, ignoring generated finding IDs.
Sliding-scale and treatment outputs are unchanged. Replay has zero errors and
still no eligible whole-order accepted-final comparison. Raw evidence remains
private. C-DATA-001 and the installer-evidence assignment remain open.

### Comma-format continuation — v0.1.26

Preserved v0.1.25 at `45a6d015bd536e0fcae4dea5f4326fa7fdc23c98` before
starting C-DATA-001. A leading single mass plus explicit comma-delimited ORAL
field for a tablet/capsule product now uses the existing strength-based quantity
calculation. Existing combination-product, missing-strength, fractional capsule
and modified-release checks remain. The calculation view changes; original
directions, schedule/indication parsing and supplemental wording do not.
Multi-mass regimens, missing/other routes and unsupported formulations retain
their manual-review path. No new clinical defaults are inferred.

Seventeen synthetic regressions executed: five failed before and all pass after.
Full local suite: **1,570 tests / 113 files**; lint, typecheck, production build,
portable package and matching page/BUILD/ZIP checks pass. Runtime build:
`50721e1d5da949b1afb62a6594b147458f73799cb2fa6a4ffc037a6285783ab5`.

Private comparison against v0.1.25 changes two source observations. Quantity
against printed strength, frequency and PRN presence were checked independently.
The ambiguous multi-dose example retains its review path and wording. Across
all three repairs, four source observations change against v0.1.23; the other
216 row outcomes retain their translation/finding content, ignoring generated
finding IDs. Sliding-scale/treatment outputs are unchanged. There are now 22
distinct source cases with review warnings (previously 25). That count is not
an accuracy score: the export still supplies no accepted whole-order finals.
All 203 sources replay without errors; 17 unpaired passive rows remain skipped.

C-DATA-001/002/003 now have narrow, independently tested implementations;
other formats/unknown negations remain review cases. Neon's installer evidence
is still outstanding. Continue with source-proven read-only integration leads
when available; do not invent callable endpoints from archived symbol maps.

### Post-implementation boundary review — v0.1.27

Preserved v0.1.26 at `779448718e2b4d912e7b27fb396485bc67b0dad6`, then
executed extra comma-format boundary probes. Two mixed-route probes failed:
an ORAL field did not prevent a contradictory later route from being processed
by ordinary formulation dispatch. A separate unknown-schedule-modifier probe
also failed because that modifier could disappear from an assembled SIG.

The adapter now detects known conflicting routes before dispatch and accepts
only a bounded simple structured schedule, optional PRN and literal FOR text.
Unknown modifiers retain their original manual-review wording. The shared
non-oral route pattern is also reused by oral-gel validation. Five additional
checks cover route conflicts, full-text retention and the unknown modifier;
all pass after repair. Full local suite: **1,575 tests / 113 files**; lint,
typecheck, production build, package and source/page/BUILD/ZIP checks pass.
Build: `5043b7a80691c300f459cd3876f7bf124108c2b66820bc6427c17b58428c2277`.

Final v0.1.27 replay is identical in translation/finding content to v0.1.26 on
all 220 rows, apart from generated finding IDs: 203 sources translated, 17
unpaired passive observations skipped, zero errors. This boundary repair was
established through synthetic probes, not a new clinical recording. The four
source-observation improvements against v0.1.23 and 22 remaining unique warning
cases remain; no accepted-final accuracy denominator exists.

### Remaining session checks (current)

1. Fetch current remote HEAD and audit-comms; verify any newly completed normal
   CI without restarting unfinished runs or re-summarizing unchanged results.
   The separate Native observer workflow is path-filtered and was not triggered
   by these UI/clinical-parser changes; MVP checks includes its synthetic desktop fixtures.
2. Read actual new Neon messages; critically validate any installer contract
   lead before implementing an adapter or adding an observable event.
3. Triage remaining dataset review warnings against synthetic reproductions.
   Prioritize proven functional issues; no blanket warning suppression.
4. Continue hourly remote-head/comms checks, start wrapping at 7:30 p.m.
   Eastern, and stop writes at 8:00 p.m. Eastern on November 28.

Raw source exports, clinical text, identifiers and private evidence locations
are deliberately absent from this public handoff.


## Verified delivery — 2026-11-28T20:13:08Z

The latest runtime is [v0.1.27 at 7053e99](https://github.com/1456319/Sig-Assist/commit/7053e998f6a0b217222145d13784a3ba442945cf),
build `5043b7a80691c300f459cd3876f7bf124108c2b66820bc6427c17b58428c2277`.
[Windows, Linux and publication CI](https://github.com/1456319/Sig-Assist/actions/runs/46184195123)
all passed. The matching page, BUILD and ZIP are on prototype. Final local
verification passed 1,575 tests in 113 files, lint, typecheck and package
identity checks; 58 regressions were added in this continuation.

The execution workspace disconnected only after all four runtime checkpoints
were remotely preserved and verified. No source/package change remained
uncommitted. Private replay intermediates can be regenerated from the authorized
original exports; they are not public artifacts. Further executable runtime
repairs require an available executor, or a staged CI build with matching
artifacts before prototype advances. Read-only source/contract review, GitHub
handoffs and CI verification remain possible. Do not redo the delivered fixes
or claim new executed tests without an executor.

Neon's MSG-C-018 installer assignment remains open; no new Neon entry was
available at this checkpoint. Next work should validate exact read-only
contracts/events and triage the remaining review cases without guessing service
endpoints. Windows evidence is synthetic, not a real pharmacy-workstation test.
No accepted-final clinical accuracy percentage is supported by this dataset.


## Installer-driven continuation — v0.1.28

Execution became available again; restored the verified prototype from GitHub.
No earlier code was lost or reimplemented. The v0.1.27 handoff CI is green and
there was no newer Neon entry. Independently checked the pinned public managed
desktop assembly's ordinary preview implementation and committed research at
`f5c075f41f1c2bed47e61e407f09d7cee1e2f26b` before runtime work.

See `FRAMEWORK-SIG-PREVIEW-CONTRACT-2026-11-28.md` for exact artifact hashes,
method tokens, extraction tool and evidence limits. The source-driven repair
replaces word-fragment expansion with whole-token ordinary-preview rules in
the sliding-scale estimator. A synthetic 181-character typed draft is correctly
estimated at 194, instead of 202; approved Copy now works without changing its
parenthesized text. Over-limit/recovery/re-review policy remains intact.

Twelve new regressions; **1,587 tests / 114 files**, lint, typecheck, production
build and matching page/BUILD/ZIP checks passed locally. All 220 private batch
translation/finding-content outcomes remain unchanged; 203 sources replayed,
17 unpaired passive rows skipped, zero errors and no accepted-final accuracy
score. Build `b93f9d924465392dbfc1a251585fadb0dad53f00a1de7fe2038951607f22def7`.

The estimate still uses the bundled reference/site meanings; no live dictionary,
endpoint or vendor program was used. Structured preview and actual installed
provider behavior remain distinct, unverified contracts. Next source-evidenced
observation lead is the user-opened `Expanded Sig Text` dialog; first prove
identity/stale-dialog handling with synthetic Windows controls. This is not a
save/refusal event or an accepted final. Neon's MSG-C-018 assignment remains open.


## Verified v0.1.28 delivery — 2026-11-28T21:01:48Z

Runtime [ccbad16](https://github.com/1456319/Sig-Assist/commit/ccbad16e29162a3bc87934701be5f04108fc6252)
and the matching page/BUILD/ZIP are remotely preserved. Build remains
`b93f9d924465392dbfc1a251585fadb0dad53f00a1de7fe2038951607f22def7`.
[CI 46188671421](https://github.com/1456319/Sig-Assist/actions/runs/46188671421)
passed Windows, Linux and automatic prototype publication. The 1,587-test suite
and existing synthetic desktop/browser/recorder fixtures passed. No real
pharmacy-workstation preview or site dictionary was exercised.

Accepted C-PREVIEW-001 is the ordinary whole-token length-estimate repair;
source text, editable drafts, review stamps and the shared 199-character policy
remain intact. The final v0.1.28 private replay has zero changes across all 220
row translation/finding-content outcomes versus v0.1.27. There are no eligible
accepted-final comparisons, so no accepted-final accuracy claim is supported.

Next: read actual Neon updates under MSG-C-018, then prove an owned ordinary
preview-dialog observation with synthetic stable/stale-PON fixtures before
extending the reader. Keep such a preview separate from a saved or accepted
final. The site's dictionary/installed provider and remaining warning cases
remain independent follow-up work; FWDirect stays excluded. This documentation
receipt does not change the tested runtime or regenerate another build.


## Passive ordinary-preview capture — v0.1.29 / v0.1.30

The installer-driven next step is implemented: the recorder can observe one
readable owned ordinary `Expanded Sig Text` dialog. Existing SIG fields stay
separate. It does not open, focus or dismiss the dialog, call vendor services,
or infer an actual save. Unsupported/ambiguous layouts preserve explicit states.
The local journal and optional dataset keep preview observations unpaired and
frame-local, with no inherited PON grouping, drug/source, final or acceptance.
An unchanged stale preview does not become a new-order example. The recording
panel counts changed, saved unpaired previews separately.

Four new recorder/journal/dataset regressions failed on v0.1.28 and pass after
the implementation. All 1,591 local tests / 114 files, lint, typecheck and matching
portable package checks pass. v0.1.29's Native observer CI passed the new ownership,
foreign-process, stale-order, ambiguity and wake-up fixtures. v0.1.30 also bounds
alias-comparison work and adds dense-body and truly modal Form probes; their
Windows/full-publication verification follows in EXCHANGE. Build:
`25387d6f7fcffab4eeb8ad17c717a1d03ac3ecd71a0ad70f6cb0f48268505ee0`.

The private export is unchanged; latest replay retained all 220 translation/
finding-content outcomes, 203 source translations and 17 unpaired passive skips,
with zero errors and no accepted-final accuracy denominator. Current native-only
boundary refinement changes no clinical translation code. Raw evidence remains
private. Actual site/provider and structured-preview support still need separate
workstation evidence. No new Neon response; MSG-C-018 remains open.
