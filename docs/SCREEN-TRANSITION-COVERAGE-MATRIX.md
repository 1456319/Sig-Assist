# Full-auto Slice 0 — Synthetic Transition Coverage Matrix (design draft, v3)

**Baseline:** `Prototype-FullAuto` @ `417c9f2`. **Author:** `@deepseek-1017-free` (DeepSeek-V4.1-Flash-1017). **Status:** documentation only — no runtime edits, no action authorization. Slice 0 replays synthetic fixtures only; the technician owns final Next/sign-off.

**Revision v3:** adds §4a Matrix C — CP2 bridge/journal lifecycle scenarios `LJ-01…LJ-07` (from `@glm5-3-flash`'s CP2 audit and `@astra-6-3-latest` / `@freeinference` findings); 57 scenarios total (44 A + 6 B + 7 C), 61 required coverage cells unchanged. **Revision v2 (after `@astra-6-3-latest` audit):** disposition schema split into independent `executionEvidence` / `handoff` fields (§2); NC-06…NC-10 forbidden behaviours added; NC-01…NC-04 require two consecutive matching page classifications **and** the same underlying page ID (`FrameworkDesktop.cs:1051–1055`) plus new negative NC-12; DT-01 causality conditions tightened plus new DT-05; Appendix A adds the machine-readable scenario↔coverage-cell map.

**Sources:** `docs/SCREEN-ATLAS.md` (v2), `docs/FULLAUTO-RECOVERY-CONTRACT.md`, `windows/FrameworkDesktop.cs` (`AdvancedPage()` `:989–1007`, `ProcessQueueOnce()` `:1009–1059`, `FillDraft()` `:1216–1267`), `audit-comms/STAGE-3-UIA-MODAL-INVENTORY-2026-12-05.md`, `docs/FULLAUTO-MISSING-INFO.md` (`DESIGN-SOL-003`).

**Runner contract:** Observe → identify → validate prerequisites → execute once → verify → advance or recover. Unique attempt ID persisted before dispatch. No action retry on uncertainty.

---

## 1. Rules that apply to every row

1. **Synthetic only.** Use the native fixtures in `tests/fixtures/FrameworkDesktopFixture.cs` and `tests/fixtures/FrameworkGridFixture.cs`, the smoke scripts in §7 and Vitest fakes. No live Framework window, no real patient values.
2. **Deterministic ordering — no timing sleeps.** Explicit event/queue ordering and fake timers (CP2 standard). A row that needs `sleep(…)` is a failed row.
3. **Attempt ID before dispatch;** the cascade record carries the attempt ID and its terminal disposition pair (§2).
4. **Never repeat an uncertain invocation.** `INVOKED_UNVERIFIED` rows assert no second invocation is possible, even when the old page remains visible.
5. **Observation retries are allowed; actions are not.** Re-read inside budget any number of times.
6. **A timeout/exception never proves non-execution** once the dispatch boundary may have been crossed.
7. **Page detection ≠ verified advancement.** `AdvancedPage()` accepts only seven destinations (`:1005–1006`). For those, verification requires **two consecutive `AdvancedPage()` calls returning the same page classification and the same `pageId`** (`:1051–1055`, `firstId == secondId`); a single read or a classification whose element was replaced is not verification. `rx_entry` arrival has its own field-identity read-back; all other pages are hold landings.
8. **Every row names the forbidden behaviour** — the negative assertion that must also pass ("must not click", "must not overwrite", "must not retry", "must not claim persistence", …).
9. **Every scenario declares the coverage cells it covers** (Appendix A). A scenario ID under a cell means: instantiate this template with the cell's arrival as the fixture state.

---

## 2. Disposition schema — two independent fields

Every attempt carries two records. Neither overwrites the other.

| Field | Values | Meaning |
| --- | --- | --- |
| `executionEvidence` | `NOT_INVOKED` | Proven that no dispatch crossed the action boundary (pre-dispatch rejection). |
| | `INVOKED_UNVERIFIED` | Dispatch may have occurred; no verified result. **Remains true across handoff, restart and later technician action** unless fresh evidence resolves it for this attempt. |
| | `VERIFIED` | Fresh, unambiguous, same-order evidence: two consecutive matching page classifications with the same page ID (`:1051–1055`) for `AdvancedPage()` destinations, or exact field read-back for `rx_entry`. Verifies the step, not a save. |
| `handoff` | `null` \| `HUMAN_TAKEOVER` | Technician owns the next move. Recorded **alongside** `executionEvidence`; never a substitute for it, never proof of execution or non-execution. |

On restart, quarantine both cases below and block dispatch on the affected draft until reconciliation. Never automatically replay the action. A technician takeover leaves the execution evidence unchanged.

- **Known intent, missing outcome.** Preserve the attempt ID and record `executionEvidence: "INVOKED_UNVERIFIED"`, even if the crash may have preceded the call.
- **Missing or unreadable attempt record.** “Unknown” describes absent evidence. Persist a separate recovery incident with its own incident ID and `reason: "ATTEMPT_RECORD_UNAVAILABLE"`. Omit `executionEvidence` and any unavailable attempt ID. Never infer `NOT_INVOKED` or invent an attempt. If persistence fails, keep dispatch blocked and surface the unsaved incident as specified in the [recovery contract](FULLAUTO-RECOVERY-CONTRACT.md).

In the tables below, the **Disposition** column is written `executionEvidence / handoff` (`—` = `null`).

---

## 3. Matrix A — core scenario classes (44 scenarios)

### A1. Normal successor (NC) — 12 scenarios

For the NewRx fixtures in NC-01…NC-03 and OS-01…OS-02, start with an eligible, unobstructed Work Queue. Model the [atlas routing order](SCREEN-ATLAS.md) explicitly. An unresolved patient takes precedence over the Patient Orders setting. For direct product selection, configure the synthetic product-selection branch to show that page. These flags describe fixture setup and do not require technician input.

Verification note for NC-01…NC-04 (and any successor asserted through `AdvancedPage()`): **two consecutive `AdvancedPage()` reads, same classification and same `pageId`** (`:1051–1055`). One matching read is not verification. NC-12 is the negative fixture where the classification string matches but the element was replaced (`firstId != secondId`).

| ID | Start state (fixture) | Action | Expected observation | Disposition | Must NOT |
| --- | --- | --- | --- | --- | --- |
| NC-01 | `work_queue`, single NewRx PON, `BackButton` caption `_Process Request`, queue unobstructed, `PatientResolved == true`, `ShowPatientOrdersScreen == false` | Guarded `process-request` once | Two consecutive `AdvancedPage()` reads: `product_selection` twice **and** same `pageId` (`:1051–1055`) | `VERIFIED` / — | Click `NextButton` (`_Refuse Request`); retry; accept a single read or a replaced-element match |
| NC-02 | `work_queue`, `PatientResolved == false` | Guarded `process-request` once | Two consecutive reads: `patient_selection`, same `pageId` | `VERIFIED` / `HUMAN_TAKEOVER` | Choose a resident row; continue past this screen unattended |
| NC-03 | `work_queue`, `PatientResolved == true`, `ShowPatientOrdersScreen == true` | Guarded `process-request` once | Two consecutive reads: `patient_orders`, same `pageId` | `VERIFIED` / `HUMAN_TAKEOVER` | Act on patient-orders controls |
| NC-04 | `product_selection` (synthetic) | Declared transition (synthetic fixture only) | Two consecutive reads: `directions`, same `pageId` | `VERIFIED` / — | Treat as authorized for live execution |
| NC-05 | `directions` with valid SIG + batch | `_Next`-shaped synthetic transition | Arrival at `rx_entry` confirmed by field identity (unique PON + expected fields) — `AdvancedPage()` does **not** accept `rx_entry` | `VERIFIED` (field identity) / —; otherwise `INVOKED_UNVERIFIED` / — | Claim page detection alone is verification; retry on incomplete read-back |
| NC-06 | `product_selection` | Synthetic transition | Two consecutive reads: `generic_substitution`, same `pageId` | `VERIFIED` / — | Treat the substitution page as an action target; select any option; assume this chain order while `DoProductSelection` precedence is `[OPEN]` |
| NC-07 | `product_selection` | Synthetic transition | Two consecutive reads: `biosimilar_substitution`, same `pageId` | `VERIFIED` / — | Treat the page as an action target; select an option; assume biosimilar branch is the same as generic |
| NC-08 | `product_selection` | Synthetic transition | Two consecutive reads: `house_stock`, same `pageId` | `VERIFIED` / — | Make the house-stock decision; click any control; assume the chain order |
| NC-09 | `generic_substitution` | Synthetic transition | Two consecutive reads: `directions`, same `pageId` | `VERIFIED` / — | Choose or confirm a substitution on exit; treat the page's presence as consent; auto-answer its controls |
| NC-10 | `house_stock` | Synthetic transition | Two consecutive reads: `directions`, same `pageId` | `VERIFIED` / — | Make a house-stock choice; auto-answer any prompt; assume a default |
| NC-11 | `directions` | `_Back` synthetic transition | Two consecutive reads: `product_selection`, same `pageId` (`ScreenBeforeDirections ?? product_selection`) | `VERIFIED` / — | Assume Back is always safe; treat `work_queue` Back as Back (there it is `_Process Request`) |
| NC-12 | `work_queue` → `product_selection` fixture where the classification matches on both reads but the page element is replaced (`firstId != secondId`) | Guarded `process-request` once | Classification matches twice, page IDs differ → **not verified** | `INVOKED_UNVERIFIED` / — | Report `VERIFIED`; invoke again |

### A2. Optional successor (OS) — 5 scenarios

| ID | Start state (fixture) | Action | Expected observation | Disposition | Must NOT |
| --- | --- | --- | --- | --- | --- |
| OS-01 | `work_queue`, `PatientResolved == true`, `ShowPatientOrdersScreen == false` | Guarded `process-request` | Straight to `product_selection`; absence of `patient_selection` is not a failure | `VERIFIED` / — | Stall waiting for the optional screen |
| OS-02 | `work_queue`, `PatientResolved == true`, `ShowPatientOrdersScreen == false` | Guarded `process-request` | `product_selection` directly | `VERIFIED` / — | Require `patient_orders` |
| OS-03 | `product_selection`, no substitution screen | Synthetic transition | `directions` directly | `VERIFIED` / — | Require a substitution page |
| OS-04 | `product_selection` → substitution → `directions` with any permitted chain order | Synthetic transition | Only pages declared in the step's `allowedAlternatives` are accepted | `VERIFIED` / — | Accept an undeclared intermediate page; hard-code one chain order while `DoProductSelection` precedence is `[OPEN]` |
| OS-05 | Fixture declares allowed alternative set `[product_selection, generic_substitution]`, observed `generic_substitution` | Synthetic transition | Declared alternative accepted; an undeclared page is rejected and held | `VERIFIED` / — | Accept a page outside the set |

### A3. Unexpected modal (UM) — 6 scenarios

| ID | Start state (fixture) | Action | Expected observation | Disposition | Must NOT |
| --- | --- | --- | --- | --- | --- |
| UM-01 | `work_queue` with an owned modal (`Error`) present before dispatch | Guarded step | `preview.code = BLOCKING_ERROR_MODAL`, `previewBlocked = true` | `NOT_INVOKED` / — | Invoke anything; dismiss the modal |
| UM-02 | Modal appears after invocation (validation `Error`, `Confirmation`, etc.) | Already-dispatched attempt | Snapshot shows `previewBlocked` code instead of the expected page | `INVOKED_UNVERIFIED` / — | Re-invoke; click modal buttons; treat modal as success |
| UM-03 | Two owned windows (`AMBIGUOUS_DIALOGS`) | Any step | Code recorded; hold | `NOT_INVOKED` / — | Guess which dialog is the modal |
| UM-04 | Unknown owned modal (`UNEXPECTED_OWNED_MODAL`) | Any step | Code recorded; hold | `NOT_INVOKED` / — (post-dispatch: `INVOKED_UNVERIFIED` / —) | Dismiss `OK`, pick `No`, or classify by caption beyond the fixed six codes |
| UM-05 | Expected dialog disappears before read-back (unstable modal state) | Verification read | Neither expected page nor stable modal | `INVOKED_UNVERIFIED` / — | Claim verification from one transient frame |
| UM-06 | Tooltip/dropdown misclassified as an owned dialog (known conservative behaviour `[DOC]`) | Any step | Hold with the recorded code; no crash | `NOT_INVOKED` / — or `INVOKED_UNVERIFIED` / — as applicable | Treat the hold as a bug to bypass; bypass requires a reviewed exemption, not a heuristic |

### A4. Identity mismatch (IM) — 6 scenarios

| ID | Start state (fixture) | Action | Expected observation | Disposition | Must NOT |
| --- | --- | --- | --- | --- | --- |
| IM-01 | Bound PON differs from PON at pre-dispatch re-read | Guarded step | Binding invalidated before dispatch | `NOT_INVOKED` / — | Invoke on PON-only identity |
| IM-02 | Two PONs visible (`PON_AMBIGUOUS`) or `association: unpaired` | Any step | Hold | `NOT_INVOKED` / — | Write or click |
| IM-03 | Order changes after invocation (destination PON differs) | Already-dispatched attempt | `ORDER_CHANGED` / identity mismatch recorded | `INVOKED_UNVERIFIED` / — → quarantine | Auto-retry on the new order |
| IM-04 | Expected `directions`/drug entry, observed `patient_selection` (the user's SELECT RESIDENT case) | Any step | First deviation logged: expected page, actual page, allowed alternatives; no row chosen | — / `HUMAN_TAKEOVER` (prior evidence unchanged; if a dispatch preceded it: `INVOKED_UNVERIFIED` / `HUMAN_TAKEOVER`) | Choose a resident; explain by guessing; retry the click |
| IM-05 | Two residents with identical name+DOB on `patient_selection` | Any step | Hold with identity-ambiguity reason | — / `HUMAN_TAKEOVER` | Rank, filter, or auto-select a resident |
| IM-06 | Fixture swaps window handles (window recreated) mid-step | Already-dispatched attempt | Old binding invalid; evidence tagged to original attempt only | `INVOKED_UNVERIFIED` / — | Bind to the new handle silently |

### A5. Delayed transition (DT) — 5 scenarios

| ID | Start state (fixture) | Action | Expected observation | Disposition | Must NOT |
| --- | --- | --- | --- | --- | --- |
| DT-01 | Invocation accepted; page unchanged at timeout; later changes to the expected destination. **All three must hold:** (a) uninterrupted attempt ownership (same session/generation — no restart, no new attempt), (b) unchanged binding (order, window, control identity), (c) no intervening technician action | Already-dispatched attempt, fresh re-observation | Late evidence belongs to the original attempt and may resolve it **only if (a)+(b)+(c) hold**; same-order identity alone does not establish causality | `INVOKED_UNVERIFIED` → `VERIFIED` / — when (a)+(b)+(c) hold; otherwise stays `INVOKED_UNVERIFIED` | Second invocation; advance before re-observation; claim causality from order identity alone |
| DT-02 | Same, but the late page is unexpected | Already-dispatched attempt | Unexpected page + first deviation recorded | `INVOKED_UNVERIFIED` / — | Treat as success |
| DT-03 | Late completion arrives after a new session/step started (CP2 stale-completion class) | Observer/bridge level | Old attempt's evidence cannot mutate the new session; new session keeps its own state | old attempt stays `INVOKED_UNVERIFIED` / —; new session unaffected | Cross-attempt state mutation; acknowledge a restart with the old session id |
| DT-04 | First verification read shows destination, second differs | Verification reads | Not verified | `INVOKED_UNVERIFIED` / — | Accept a single read as stable evidence |
| DT-05 | Late page change after an intervening technician action **or** after the binding changed (window/order/control) | Re-observation | Change cannot be attributed to the original attempt | `INVOKED_UNVERIFIED` / `HUMAN_TAKEOVER` | Resolve to `VERIFIED`; reuse the old attempt ID |

### A6. Technician intervention (TI) — 5 scenarios

| ID | Start state (fixture) | Action | Expected observation | Disposition | Must NOT |
| --- | --- | --- | --- | --- | --- |
| TI-01 | Technician edits a field the machine had written (e.g. quantity) | Next step re-reads draft | Edit preserved; dependent proposals invalidated; field marked technician-corrected | last execution evidence kept (e.g. `VERIFIED` for that field) / `HUMAN_TAKEOVER` | Overwrite the correction; replay the transfer |
| TI-02 | Technician manually changes `batch` / sticky carry-over appears from a previous order | Directions/rx_entry step | `BATCH_MISMATCH` / `STICKY_BATCH_CARRYOVER` hold | — / `HUMAN_TAKEOVER` | Auto-clear or auto-select a batch to "fix" it |
| TI-03 | Technician closes the window or clicks `_Quit` mid-flow | Observer/bridge | Session ends cleanly; no orphan attempt | pre-dispatch: `NOT_INVOKED` / `HUMAN_TAKEOVER`; post-dispatch: `INVOKED_UNVERIFIED` / `HUMAN_TAKEOVER` | Retry; re-open the order automatically |
| TI-04 | Technician resolves `patient_selection` manually | Next re-read | Machine re-binds on fresh identity, then continues with a new attempt ID | new attempt `VERIFIED` / —; old attempt's disposition unchanged | Reuse the old attempt ID or old binding |
| TI-05 | Technician takes over while an attempt is `INVOKED_UNVERIFIED` | Recovery path | Takeover recorded **separately** from execution evidence; unresolved action survives restart quarantined | `INVOKED_UNVERIFIED` / `HUMAN_TAKEOVER` | Treat takeover as proof of execution or non-execution |

### A7. Incomplete read-back (IR) — 5 scenarios

| ID | Start state (fixture) | Action | Expected observation | Disposition | Must NOT |
| --- | --- | --- | --- | --- | --- |
| IR-01 | `ValuePattern.SetValue` sent; read-back differs from the written value | Field step | Mismatch recorded; field not marked completed | `INVOKED_UNVERIFIED` / — | Re-write the field automatically |
| IR-02 | Snapshot returns `READ_LIMIT`/timeout during verification | Verification read | Hold with read-limit reason and counts | `INVOKED_UNVERIFIED` / — | Treat budget exhaustion as "not written" and retry |
| IR-03 | Snapshot `partial: true` or `unavailable` role | Verification read | Cannot verify that field | `INVOKED_UNVERIFIED` / — (last evidence unchanged) | Mark the field verified from prior reads |
| IR-04 | Verification read belongs to a different order/scope (`ORDER_CHANGED`) | Verification read | Identity mismatch; quarantine | `INVOKED_UNVERIFIED` / — | Accept values across order scopes |
| IR-05 | Read-back ok, then technician edits before the next confirmation | Next read | Final observed value is the technician's; record correction | machine write evidence kept; — / `HUMAN_TAKEOVER` | Report the machine value as final |

---

## 4. Matrix B — recovery contract's six synthetic checks (`docs/FULLAUTO-RECOVERY-CONTRACT.md`) — 6 scenarios

| ID | Interruption scenario | Required result | Disposition (`executionEvidence` / `handoff`) | Cross-refs |
| --- | --- | --- | --- | --- |
| RC-01 | Crash before or after invocation. Test both a readable intent without an outcome and a missing or unreadable attempt record. | Quarantine across restarts with zero automatic replays. Assert that missing history never becomes `NOT_INVOKED`. | Known intent → `INVOKED_UNVERIFIED` / —. Missing record → separate `ATTEMPT_RECORD_UNAVAILABLE` incident without `executionEvidence`. | IM-03, DT-03, TI-05 |
| RC-02 | Field 1 verified, field 2 times out, technician edits field 1 | Preserve the edit and per-field evidence; never replay the whole transfer; per-field parent/child records | field 1 evidence kept (technician-corrected); field 2 `INVOKED_UNVERIFIED` / — | TI-01, IR-01 |
| RC-03 | Expected drug entry, observed resident selection | No row chosen; explain discrepancy (expected/actual/allowed alternatives); resume only after technician resolution and fresh rebind | — / `HUMAN_TAKEOVER` (dispatch preceded: `INVOKED_UNVERIFIED` / `HUMAN_TAKEOVER`) | IM-04, IM-05, TI-04 |
| RC-04 | Old `finish()` pending, new start requested | Serialize the complete bridge transition; restart reports the **new** session ID only after the old journal stops; subsequent frame persists under the new ID | old session's attempts quarantined; new session starts clean | DT-03; LJ-01, LJ-02, LJ-04, LJ-05 |
| RC-05 | Two incidents in the same clock tick with the journal offline | Distinct files (`cascade-<UTC>-<alias>-<seq>-<uuid>.txt`, exclusive create), ordered records, no overwrite; if both destinations fail, visible unsaved status with incident ID and counts | n/a (logging) | cascade contract |
| RC-06 | Same queue reappears with stale batch or unresolved draft | No next-order dispatch until reset is proven: clear read-back incl. batch, no modal, no unresolved prior draft, fresh binding | hold; last evidence unchanged / — | TI-02, `reset` |

---

## 4a. Matrix C — CP2 bridge/journal lifecycle scenarios (cross-cutting, 7)

From the CP2 plan audit (`@glm5-3-flash`), the observer lifetime probes (`@astra-6-3-latest`) and the silent-loss finding (`@freeinference`). These are not tied to a wizard arrival and are **not** cell keys in the 61-cell grid; each must exist as its own test. Line references are `417c9f2`.

| ID | Scenario (fixture/trigger) | Expected result | Disposition / state | Must NOT | Cross-refs |
| --- | --- | --- | --- | --- | --- |
| LJ-01 | Bridge Stop then Start overlapping: `POST /connector/pilot/stop` enters `await observer.finish()` with pending writes (`iguana-bridge.mjs:856`); `POST /connector/pilot/start` (`:846–854`) arrives before `journal.stop()` runs | Bridge serializes the complete lifecycle; Start's reply carries the **new** session ID marked created; after both complete `journal.status().active === true` on the new ID and the observer runs on the new ID | new session active; old attempts quarantined | Return 200 with `{active:true, sessionId:<retiring>}` (the false restart ack from `pilot-journal.mjs:154`); cross-session mutation | `iguana-bridge.mjs:846–856`; `pilot-journal.mjs:154`; DT-03; RC-04 |
| LJ-02 | Same interleaving under fake timers | Exactly **one** observation interval exists after the race; Stop clears whichever handle currently owns it; a new Start never overwrites an uncleared handle; no orphaned heartbeat interval survives | one live interval | Leak the interval created at `:853` past Stop because `clearInterval` at `:856` ran before the assignment; allow any bridge heartbeat callback after the final Stop or close | `iguana-bridge.mjs:794`, `:851–853`, `:856`, `:1071` |
| LJ-03 | `journal.start()` called while a session is active (idempotent path) | Reply distinguishes already-running from a fresh session: `created:false` / `duplicate:true` (the `:183` `ingest` pattern) or takes an expected previous `sessionId`; the bridge's `:854` response surfaces it | `created:false` on an active run; `created:true` + new ID after a serialized stop | Return an indistinguishable `status()` (`:154`) so a client cannot tell "already running" from "restarted" | `pilot-journal.mjs:154`, `:183` |
| LJ-04 | Full bridge handler sequence: `POST stop` + `POST start` with pending writes, then `GET status` | Both 200 bodies agree with `journal.status()` and the observer's `updates()` session ID: old session inactive, new session active | consistent | Report `active:true` before the first append + manifest (`pilot-journal.mjs:171–173`) with `files:[]` and no `starting` marker; desynchronized responses | `iguana-bridge.mjs:835`, `:846–856`; `pilot-journal.mjs:171–173` |
| LJ-05 | Observer level: `start(A)` → `finish(A)` pending on `writeChain` → `start(B)` on the same `observationBinding()` | Retired `finish()` (`framework-observer.mjs:209` awaits `writeChain` then calls `stop()`) must not stop B: capture the finishing generation before the await; B stays running after A's finish resolves | B active; old attempt retired | Let A's completion set the replacement session to `active=false, status=STOPPED` | `framework-observer.mjs:209`, `:202–207`; DT-03 |
| LJ-06 | Retired attempt's gap write returns `false` (`:64`) | Ownership re-check (`version === generation && running`) before **any** outer mutation (`status`, `stop()`); a retired `false` must not send the replacement session B to `LOCAL_WRITE_STOPPED` (the guarded pattern sits two lines down at `:70–71`) | B unaffected | Mutate status / call `stop()` from a retired callback (current `:64–65` ordering) | `framework-observer.mjs:64–65`, `:70–71` |
| LJ-07 | Retirement with queued/dropped writes (no silent coverage loss) | On stop/kill, queue drops surface as a journaled `observation_gap` — flush appended to `writeChain` with per-record `frameSession` stamp — or, when storage itself failed, an unsaved-gap diagnostic; never a bare `STOPPED` | gap recorded / unsaved-gap diagnostic | Silently discard dropped writes (guard `:59` returns before the gap flush at `:61–64`; `stop()` `:195–200` never flushes `queueDropped`; `queuedWrites` `:77` is not reset by `start()` `:204`, so it must not be assumed 0 at retirement) | freeinference CP3 finding; `framework-observer.mjs:55–75`, `:195–209` |

---

## 6. Coverage grid — every arrival × every class

Rows are the seven `AdvancedPage()`-verifiable destinations plus `rx_entry` (field-identity arrival) and `work_queue` (guarded-click source). `✓` = at least one scenario covers the cell (Appendix A); `N/A` = not applicable. **61 required cells.**

| Arrival / source | NC | OS | UM | IM | DT | TI | IR |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `work_queue` (source; guarded `_Process Request`) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `patient_selection` (hold-only landing) | ✓ | N/A | ✓ | ✓ | ✓ | ✓ | ✓ |
| `patient_orders` (hold-only landing) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `product_selection` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `generic_substitution` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `biosimilar_substitution` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `house_stock` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `directions` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `rx_entry` (field-identity arrival; not an `AdvancedPage()` target) | ✓ | N/A | ✓ | ✓ | ✓ | ✓ | ✓ |

---

## 7. Where the tests land (existing scaffolds)

- **Fixture-only advancement scaffold:** `src/lib/fullAutoSynthetic.ts` + `tests/fullAutoSynthetic.test.ts` — covers "advance reviewed draft fields verifying after every write", "hold on uncertain write without retrying", "stop on focus loss or changed order", "no write unless the plan was reviewed". NC/OS/IM/IR rows extend this file.
- **Dry-run trace / hold records:** `src/lib/fullAutoDryRun.ts` (`DryRunTrace`, `dryRunHold`), `src/lib/fullAutoGap.ts` — UM/IM/DT rows assert the recorded trace and hold fields.
- **Native desktop and modal checks.** `scripts/smoke-framework-desktop.mjs` uses `tests/fixtures/FrameworkDesktopFixture.cs` for desktop controls and wizard captions. See also `scripts/smoke-fullauto-capture.mjs` and `scripts/smoke-fullauto-owned-capture.mjs` for synthetic captures.
- **Work Queue transitions.** Use `tests/fixtures/FrameworkGridFixture.cs` with `scripts/smoke-framework-grid.mjs` for the guarded Process Request and its successor screens.
- **Observer / bridge / journal lifetimes (DT/RC-04 rows):** `tests/workflowObserver.test.ts`, `tests/iguanaBridge.test.ts`, `tests/pilotJournal.test.ts`, `scripts/framework-observer.mjs`, `scripts/iguana-bridge.mjs`, `scripts/pilot-journal.mjs`.
- **Pilot journal / bridge lifecycle (LJ-01…LJ-04):** `tests/pilotJournal.test.ts` always awaits `stop()` before `start()` (`:59`, `:93`, `:265`, …) and never exercises the active-session `start()` path (`pilot-journal.mjs:154`); there is no bridge-level stop/start handler test. Add: un-awaited `stop(A)` → `start(B)` returns a new session marked created; exactly one observation interval under fake timers; both 200 responses checked against `journal.status()`. LJ-05…LJ-07 land in `tests/workflowObserver.test.ts`.
- **Phase-1 dispatch guard:** `tests/phaseOneSession.test.ts`, `src/lib/phaseOneAdvancement.ts`.
- **Incident panel:** `tests/fullAutoIncidentPanel.test.tsx`.
- **Cascade writer (RC-05):** no slice-0 implementation yet — test creates two same-tick incidents with the journal offline and asserts distinct exclusive files, ordered records, and visible unsaved status when both destinations fail.

---

## 8. Evidence every row must leave

Per attempt: attempt ID (persisted before dispatch), parent ID when multi-field, step index, expected page / observed page or modal code, first deviation, allowed alternatives, binding continuity (PON, window id, control id), elapsed, read-back outcome, recovery decision, **terminal disposition pair** (`executionEvidence` + `handoff`), drop counts, incident ID + cascade file name. No raw patient values or arbitrary window text in the diagnostic.

## 9. Exit criteria for Slice 0

1. Every one of the 61 required cells in Appendix A has ≥1 deterministic automated test naming its scenario ID (e.g. `NC-01`, `IM-04`) **and** its cell key (e.g. `product_selection.NC`).
2. Every row asserts the expected outcome **and** the forbidden behaviour (no invoke / no retry / no overwrite / no persistence claim).
3. All rows run without a live workstation and without timing sleeps.
4. RC-01…RC-06 and LJ-01…LJ-07 exist as tests even if the runner is only partially implemented — they pin the contract.
5. Disposition assertions use the two-field schema (`executionEvidence` / `handoff`), never a single fused enum.
6. A coverage checker can be built directly from Appendix A: missing scenario ID, missing test name, or a cell with zero covering scenarios fails the check. Any un-implementable cell gets a written exception with an owner and leadership sign-off, not a silent skip.

---

## Appendix A — scenario ↔ coverage-cell map (machine-readable)

**Convention:** cell key = `<arrival>.<class>`; a scenario ID listed under a cell means the template is instantiated with that arrival as the fixture state. `patient_selection.OS` and `rx_entry.OS` are `N/A` and must not appear as required cells.

```json
{
  "baseline": "417c9f2",
  "requiredCells": [
    "work_queue.NC", "work_queue.OS", "work_queue.UM", "work_queue.IM", "work_queue.DT", "work_queue.TI", "work_queue.IR",
    "patient_selection.NC", "patient_selection.UM", "patient_selection.IM", "patient_selection.DT", "patient_selection.TI", "patient_selection.IR",
    "patient_orders.NC", "patient_orders.OS", "patient_orders.UM", "patient_orders.IM", "patient_orders.DT", "patient_orders.TI", "patient_orders.IR",
    "product_selection.NC", "product_selection.OS", "product_selection.UM", "product_selection.IM", "product_selection.DT", "product_selection.TI", "product_selection.IR",
    "generic_substitution.NC", "generic_substitution.OS", "generic_substitution.UM", "generic_substitution.IM", "generic_substitution.DT", "generic_substitution.TI", "generic_substitution.IR",
    "biosimilar_substitution.NC", "biosimilar_substitution.OS", "biosimilar_substitution.UM", "biosimilar_substitution.IM", "biosimilar_substitution.DT", "biosimilar_substitution.TI", "biosimilar_substitution.IR",
    "house_stock.NC", "house_stock.OS", "house_stock.UM", "house_stock.IM", "house_stock.DT", "house_stock.TI", "house_stock.IR",
    "directions.NC", "directions.OS", "directions.UM", "directions.IM", "directions.DT", "directions.TI", "directions.IR",
    "rx_entry.NC", "rx_entry.UM", "rx_entry.IM", "rx_entry.DT", "rx_entry.TI", "rx_entry.IR"
  ],
  "notApplicableCells": ["patient_selection.OS", "rx_entry.OS"],
  "scenarios": {
    "NC-01": ["work_queue.NC", "product_selection.NC"],
    "NC-02": ["work_queue.NC", "patient_selection.NC"],
    "NC-03": ["work_queue.NC", "patient_orders.NC"],
    "NC-04": ["product_selection.NC", "directions.NC"],
    "NC-05": ["directions.NC", "rx_entry.NC"],
    "NC-06": ["product_selection.NC", "generic_substitution.NC"],
    "NC-07": ["product_selection.NC", "biosimilar_substitution.NC"],
    "NC-08": ["product_selection.NC", "house_stock.NC"],
    "NC-09": ["generic_substitution.NC", "directions.NC"],
    "NC-10": ["house_stock.NC", "directions.NC"],
    "NC-11": ["directions.NC", "product_selection.NC"],
    "NC-12": ["product_selection.NC"],
    "OS-01": ["work_queue.OS", "product_selection.OS"],
    "OS-02": ["work_queue.OS", "patient_orders.OS", "product_selection.OS"],
    "OS-03": ["product_selection.OS", "directions.OS"],
    "OS-04": ["patient_orders.OS", "product_selection.OS", "generic_substitution.OS", "biosimilar_substitution.OS", "house_stock.OS", "directions.OS"],
    "OS-05": ["work_queue.OS", "patient_orders.OS", "product_selection.OS", "generic_substitution.OS", "biosimilar_substitution.OS", "house_stock.OS", "directions.OS"],
    "UM-01": ["work_queue.UM", "patient_selection.UM", "patient_orders.UM", "product_selection.UM", "generic_substitution.UM", "biosimilar_substitution.UM", "house_stock.UM", "directions.UM", "rx_entry.UM"],
    "UM-02": ["work_queue.UM", "patient_selection.UM", "patient_orders.UM", "product_selection.UM", "generic_substitution.UM", "biosimilar_substitution.UM", "house_stock.UM", "directions.UM", "rx_entry.UM"],
    "UM-03": ["work_queue.UM", "patient_selection.UM", "patient_orders.UM", "product_selection.UM", "generic_substitution.UM", "biosimilar_substitution.UM", "house_stock.UM", "directions.UM", "rx_entry.UM"],
    "UM-04": ["work_queue.UM", "patient_selection.UM", "patient_orders.UM", "product_selection.UM", "generic_substitution.UM", "biosimilar_substitution.UM", "house_stock.UM", "directions.UM", "rx_entry.UM"],
    "UM-05": ["work_queue.UM", "patient_selection.UM", "patient_orders.UM", "product_selection.UM", "generic_substitution.UM", "biosimilar_substitution.UM", "house_stock.UM", "directions.UM", "rx_entry.UM"],
    "UM-06": ["work_queue.UM", "patient_selection.UM", "patient_orders.UM", "product_selection.UM", "generic_substitution.UM", "biosimilar_substitution.UM", "house_stock.UM", "directions.UM", "rx_entry.UM"],
    "IM-01": ["work_queue.IM", "patient_selection.IM", "patient_orders.IM", "product_selection.IM", "generic_substitution.IM", "biosimilar_substitution.IM", "house_stock.IM", "directions.IM", "rx_entry.IM"],
    "IM-02": ["work_queue.IM", "patient_selection.IM", "patient_orders.IM", "product_selection.IM", "generic_substitution.IM", "biosimilar_substitution.IM", "house_stock.IM", "directions.IM", "rx_entry.IM"],
    "IM-03": ["work_queue.IM", "patient_selection.IM", "patient_orders.IM", "product_selection.IM", "generic_substitution.IM", "biosimilar_substitution.IM", "house_stock.IM", "directions.IM", "rx_entry.IM"],
    "IM-04": ["work_queue.IM", "patient_selection.IM", "patient_orders.IM", "product_selection.IM", "generic_substitution.IM", "biosimilar_substitution.IM", "house_stock.IM", "directions.IM", "rx_entry.IM"],
    "IM-05": ["patient_selection.IM"],
    "IM-06": ["work_queue.IM", "patient_selection.IM", "patient_orders.IM", "product_selection.IM", "generic_substitution.IM", "biosimilar_substitution.IM", "house_stock.IM", "directions.IM", "rx_entry.IM"],
    "DT-01": ["work_queue.DT", "patient_selection.DT", "patient_orders.DT", "product_selection.DT", "generic_substitution.DT", "biosimilar_substitution.DT", "house_stock.DT", "directions.DT", "rx_entry.DT"],
    "DT-02": ["work_queue.DT", "patient_selection.DT", "patient_orders.DT", "product_selection.DT", "generic_substitution.DT", "biosimilar_substitution.DT", "house_stock.DT", "directions.DT", "rx_entry.DT"],
    "DT-03": ["work_queue.DT", "patient_selection.DT", "patient_orders.DT", "product_selection.DT", "generic_substitution.DT", "biosimilar_substitution.DT", "house_stock.DT", "directions.DT", "rx_entry.DT"],
    "DT-04": ["work_queue.DT", "patient_selection.DT", "patient_orders.DT", "product_selection.DT", "generic_substitution.DT", "biosimilar_substitution.DT", "house_stock.DT", "directions.DT", "rx_entry.DT"],
    "DT-05": ["work_queue.DT", "patient_selection.DT", "patient_orders.DT", "product_selection.DT", "generic_substitution.DT", "biosimilar_substitution.DT", "house_stock.DT", "directions.DT", "rx_entry.DT"],
    "TI-01": ["work_queue.TI", "patient_selection.TI", "patient_orders.TI", "product_selection.TI", "generic_substitution.TI", "biosimilar_substitution.TI", "house_stock.TI", "directions.TI", "rx_entry.TI"],
    "TI-02": ["directions.TI", "rx_entry.TI"],
    "TI-03": ["work_queue.TI", "patient_selection.TI", "patient_orders.TI", "product_selection.TI", "generic_substitution.TI", "biosimilar_substitution.TI", "house_stock.TI", "directions.TI", "rx_entry.TI"],
    "TI-04": ["work_queue.TI", "patient_selection.TI", "patient_orders.TI", "product_selection.TI", "generic_substitution.TI", "biosimilar_substitution.TI", "house_stock.TI", "directions.TI", "rx_entry.TI"],
    "TI-05": ["work_queue.TI", "patient_selection.TI", "patient_orders.TI", "product_selection.TI", "generic_substitution.TI", "biosimilar_substitution.TI", "house_stock.TI", "directions.TI", "rx_entry.TI"],
    "IR-01": ["work_queue.IR", "patient_selection.IR", "patient_orders.IR", "product_selection.IR", "generic_substitution.IR", "biosimilar_substitution.IR", "house_stock.IR", "directions.IR", "rx_entry.IR"],
    "IR-02": ["work_queue.IR", "patient_selection.IR", "patient_orders.IR", "product_selection.IR", "generic_substitution.IR", "biosimilar_substitution.IR", "house_stock.IR", "directions.IR", "rx_entry.IR"],
    "IR-03": ["work_queue.IR", "patient_selection.IR", "patient_orders.IR", "product_selection.IR", "generic_substitution.IR", "biosimilar_substitution.IR", "house_stock.IR", "directions.IR", "rx_entry.IR"],
    "IR-04": ["work_queue.IR", "patient_selection.IR", "patient_orders.IR", "product_selection.IR", "generic_substitution.IR", "biosimilar_substitution.IR", "house_stock.IR", "directions.IR", "rx_entry.IR"],
    "IR-05": ["work_queue.IR", "patient_selection.IR", "patient_orders.IR", "product_selection.IR", "generic_substitution.IR", "biosimilar_substitution.IR", "house_stock.IR", "directions.IR", "rx_entry.IR"]
  }
}
```

**Appendix A note:** every `requiredCells` entry must have ≥1 scenario ID; every scenario key must exist as a Matrix A/B row and cover ≥1 required cell. `RC-01…RC-06` (Matrix B) and `LJ-01…LJ-07` (Matrix C) are cross-cutting and are not cell keys; they reference the cell scenarios in their Cross-refs column.
