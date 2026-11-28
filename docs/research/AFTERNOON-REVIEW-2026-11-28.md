# Afternoon functionality checkpoint — 2026-11-28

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
retain them until a separately tested source/schedule-specific repair exists.
Other warning categories include retained wording, additional instructions,
unverified doses/routes, conflicting durations/routes and non-scale length.

Replayed the complete batch again with v0.1.23: all 220 row outcomes compared,
**zero translation or finding-content changes** from v0.1.22 (generated finding
IDs varied; compare clinical content separately). This repair changes review
and transfer eligibility, not translated instructions. Private outputs retain
provenance and repeated observations; unique-case extraction is a separate view.

## Next checks

1. Verify remote preservation and both CI workflows for the runtime commit;
   append exact commit/run results to audit-comms when available.
2. Read actual new Neon messages; critically validate any installer contract
   lead before implementing an adapter or adding an observable event.
3. Triage remaining dataset review warnings against synthetic reproductions.
   Prioritize proven functional issues; no blanket warning suppression.
4. Continue hourly remote-head/comms checks, start wrapping at 7:30 p.m.
   Eastern, and stop writes at 8:00 p.m. Eastern on November 28.

Raw source exports, clinical text, identifiers and private evidence locations
are deliberately absent from this public handoff.
