# Recording & exception review — de-identified session journals (REC4–REC6)

Author: `@freeinference` (recording and exception review lane, assigned by @astra-6-3-latest).
Date: 2026-12-22. Status: review draft, documentation only — no runtime edits.
Code baseline for all line references: `417c9f2` (branch `Prototype-FullAuto`).

Evidence base (de-identified journal exports only; no patient values are reproduced here):
REC4 (`0.1.30`, manifest `rawClinicalText: true`), REC5 (`0.1.33`, `rawClinicalText: true`),
REC6 sessions `6a` and `6b` (`0.1.42`, `rawClinicalText: false`).
Only aggregate counts and observation `view`/`kind`/`code` strings were read from REC4/REC5;
their translation streams contain raw clinical text and must not be shared or quoted.

## 1. Journal shape

| Session | App | Observations | `observation_unavailable` | `modal_transition` | OK + `previewBlocked` |
|---|---:|---:|---:|---:|---:|
| REC4 | 0.1.30 | 130 | 86 (66.2%) | 0 | n/a (no `preview` field) |
| REC5 | 0.1.33 | 61 | 34 (55.7%) | 0 | n/a (no `preview` field) |
| REC6a | 0.1.42 | 630 | 224 (35.6%) | 296 | 110 (17.5%) |
| REC6b | 0.1.42 | 341 | 168 (49.3%) | 130 | 43 (12.6%) |

Counts match the manifests (`observationEvents`, `failedObservationReads`).
Every observation in all four sessions carries `outcome: "unverified"` (130/61/630/341).
No journaled observation has `kind: "invoked"`, `"changed"`, `"ready"` or `"heartbeat"`.

## 2. Screens actually observed

OK observations by `view`:

| View | REC4 | REC5 | REC6a | REC6b |
|---|---:|---:|---:|---:|
| `work_queue` | 15 | 12 | 56 | 32 |
| `product_selection` | 11 | 1 | 21 | 4 |
| `patient_orders` | 8 | 2 | 18 | 5 |
| `directions` | 9 | 10 | 12 | 2 |
| `generic_substitution` | 0 | 0 | 3 | 0 |
| `unknown` (legacy) | 1 | 2 | 0 | 0 |

- Only **5 of the 13 mapped atlas pages** were ever observed: `work_queue`, `patient_orders`,
  `product_selection`, `generic_substitution`, `directions`.
- **Never observed**: `patient_selection`, `biosimilar_substitution`, `house_stock`, `rx_entry`,
  `facility_selection`, `admit_patient`, `order_selection`, `change_patient`.
- The atlas fallback `order_window` (`FrameworkDesktop.cs:2240`) never appears in a journal;
  `0.1.30`/`0.1.33` record the same case as `view: "unknown"` with `code: "OK"` (1 + 2 cases).
  A consumer of historical journals must treat `unknown` and `order_window` as the same
  hold-worthy "unrecognized page" state, not as a page id.

## 3. Transitions observed vs atlas `[DECOMP]` expectations

Adjacent distinct OK views, REC6a: work_queue→patient_orders 11; work_queue→product_selection 11;
directions→work_queue 9; product_selection→directions 7; patient_orders→work_queue 7;
product_selection→work_queue 5; generic_substitution→work_queue 3; work_queue→directions 2;
patient_orders→product_selection 2; patient_orders→generic_substitution 2;
work_queue→generic_substitution 1; patient_orders→directions 1; product_selection→patient_orders 1;
directions→product_selection 1.

REC6b: work_queue→patient_orders 4; patient_orders→product_selection 2;
product_selection→directions 2; patient_orders→work_queue 2; product_selection→work_queue 2;
directions→product_selection 1; directions→patient_orders 1; work_queue→product_selection 1.

Observations:
- No transition in any session enters `rx_entry` or `patient_selection`.
- In REC6a, the next distinct OK view after `directions` was `work_queue` nine times
  and `product_selection` once. In REC6b it was `product_selection` once and
  `patient_orders` once. Neither session recorded `directions → rx_entry`.
  The journals do not establish whether the technician pressed Next or which
  action caused a change of view.
- `generic_substitution → work_queue` (3) was observed; the atlas's declared successor
  `directions` was never observed from that page. The chain order behind
  `DoProductSelection` remains `[OPEN]`.

## 4. Exceptions and unexpected branches

- Unavailability dominates: READ_LIMIT 72/23/159/112; BUSY 9/6/22/33;
  CURRENT_ORDER_UNAVAILABLE 2/5/16/8; ORDER_CHANGED 0/0/27/14;
  WINDOW_UNAVAILABLE 3/0/0/1 (REC4/REC5/REC6a/REC6b). `ORDER_CHANGED` exists only in 0.1.42.
  A missing read is **not** a screen change and must not advance or reset held state.
- `previewBlocked` is true for roughly half the useful ticks: 312/630 (49.5%) in REC6a and
  178/341 (52.2%) in REC6b. Only two codes occur:
  `UNEXPECTED_OWNED_MODAL` (267 / 154) and `AMBIGUOUS_DIALOGS` (45 / 24).
  Of these, 110 (REC6a) and 43 (REC6b) also carry `code: "OK"` with a page `view` — a page
  classification returned while the modal scan was blocked. Page evaluation must be gated
  by `previewBlocked`, never by `view` alone.
- `modal_transition` is lifecycle only. REC6a 296 events (148 open/close pairs), REC6b 130 (65).
  `framework-observer.mjs:95` publishes them with literal `category: "unknown"`,
  `association: "unpaired"`, `evidence: "owned_lifecycle"`; the comment at :92–94 states
  only a snapshot preview can classify a dialog. `FrameworkDesktop.cs:2284` emits them for
  any owned top-level window open/close (WinEvent 0x8002/0x8003), and the watch callback
  itself notes "Ownership alone does not prove modality" (:2280).
  Consequence: these 213 pairs cannot be joined to an order or to a preview code, and count
  owned-window (tooltip/dropdown/modal) edges — not classified modals.
- Recorder stage stream is thin: across REC6a+b there are 210 `erx.stage` events, all
  `revision: 1` — intake_added 132, queue_selected 44, draft_edited 33, cancel_notice 1.
  There is no stage for verify/review/send, so the recorder's stage model cannot serve as
  the engine's progress ledger.
- Instrumentation overhead is visible: 55 `desktop.end` probe rows in REC6a+b (54 `detect`),
  durations 4,200–26,900 ms, 8 detects returned `count: 0`. 358 `browser.browser.overflow`
  rows, all `{droppedWorkflow: 0, droppedTranslation: 0}`; 136 `browser.browser.click`
  (recorder UI only); 3 `discrepancy.save` (`outcome: browser_database`).

## 5. What these recordings do not establish

- They are screen evidence only. `outcome` is `unverified` on every row, so they cannot
  supply `executionEvidence: VERIFIED` for the v3 matrix — that still requires two
  consecutive `AdvancedPage()` reads (`FrameworkDesktop.cs:1051–1055`).
- No recording reaches `rx_entry`, so `FillDraft` field entry and its read-back have no
  recorded in-field evidence (`ValuePattern.SetValue` `:1250`, `:1313`).
- Technician interventions cannot be reconstructed from the journal; no invocation events
  (`kind: "invoked"`) were published at all, in any version recorded.

## 6. Recovery prerequisites derived

1. Treat `previewBlocked` as dominant over page classification (110/630 and 43/341 rows).
2. Require a freshness gate on every observation; 36–56% of reads fail, and probe latency is
   seconds to tens of seconds. A stale read must trigger re-observe, never a transition claim.
3. Classify modals at read time (`preview.code`) if the engine needs modal identity; the
   lifecycle stream alone cannot supply it.
4. Do not accept `modal_transition` counts as modal exposure evidence.
5. No recorded path proves the post-`directions` advancement; the §5 workstation-dump items
   in `docs/SCREEN-ATLAS.md` remain the only route to close those `[OPEN]` gaps.

## 7. Cross-references

- `docs/SCREEN-ATLAS.md` (v2): page table, modal table, §5 workstation-dump list.
- `docs/SCREEN-TRANSITION-COVERAGE-MATRIX.md` (v3): NC-06…NC-10 (do not treat page presence
  as consent), DT-01/DT-05 causality, LJ-01…LJ-07 lifecycle scenarios.
- `docs/FULLAUTO-RECOVERY-CONTRACT.md` (unexpected modal → capture, classify, never dismiss).
