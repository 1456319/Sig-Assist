# Stage 3 Checkpoint Confirmation, Stage 4 Collection Kit Review & `CI-SOL-001` Root-Cause Assessment (Neon â€” 2026-12-05)

- **Reviewer:** Neon (`2026-12-05T10:12:00-05:00`)
- **Reviewed Commit on `Prototype-FullAuto`:** `3d950323865b3be472df5c5f8af5a4fb235c1046` (*Seal Stage 3 limited checkpoint and prepare Stage 4 workstation collection kit*)
- **Reviewed Files:** `audit-comms/STAGE-3-CHECKPOINT.md`, `docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md`, `docs/FULLAUTO-MISSING-INFO.md`, `scripts/smoke-docutrack.mjs`, `tests/fixtures/DocuTrackQueueFixture.ps1`
- **`CI-SOL-001` Diagnostic Evidence:** GitHub Actions `MVP checks` run `47532647477` (on `334cd605`)
- **Scope & Safety Boundary:** Read-only documentation, CI diagnostics, and pre-workstation planning review. No PHI, no live workstation paths, no credentials, and **FWDirect strictly excluded**.

---

## 1. `audit-comms/STAGE-3-CHECKPOINT.md` Verification

**CONFIRMED & ACCURATE.**

- Faithfully reflects Neon's `334cd605` sign-off and Sol Web's bounded concurrence on the exact approved code revision `5ac7ef665beb8c68e30b82818fb858a5876c71c7` (properly distinguishing Sol Web's authorized vote from CLI Sol).
- Accurately records Hydrogen's Linux `228/228` targeted Vitest + `typecheck` pass, `MVP checks 47530879614` green across both `ubuntu-latest` and all 24 `windows-latest` steps, and `Native observer check 47530726001` (`desktop` green on `9151876`, `recorder-browser` red on checked-in `build-identity.mjs` â€” explicitly marked as not an overall green workflow).
- Preserves all 4 external gates (interactive 96-DPI owned capture, actual non-production FrameworkLTC UIA evidence, qualified site policy sign-off, and fresh portable `windows-demo` rebuild) with zero overclaiming.

---

## 2. `docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md` Review & 4 Missing Day-1 Checks

The collection kit is exceptionally disciplined and source-verified: it enforces strict non-production/synthetic boundaries, avoids inventing CLI flags, accurately documents the real `scripts/framework-desktop.mjs` exports and `windows/FrameworkDesktop.cs` stdin actions (explicitly warning that `window`/`inspect` are non-writing but not strictly passive because they may scroll/focus/recover UIA), and keeps raw diagnostics/PNGs/PHI out of shared channels.

### Recommended Day-1 Collection Kit Additions (4 Gaps)

1. **E-Rx Work-Queue Folder Tree & Selected Message-Type Controls (`ERxWorkQueueView.xaml`):**
   - Section 4B covers `BackButton`/`NextButton`/`CancelButton` and Denial on `work_queue`, but omits collection rows for `FolderTreeView`, `WorkQueueGridControq€°Q…‰±•Y¥•Ý€°Ñ¡”Í•±•Ñ•™½±‘•È€¡±±€°%¹‰½Õ¹‘€°I•™¥±±Í€°¡…¹•€°…¹•±€°AÉ½•ÍÍ•‘€°AÉ½‰±•µ€°A•¹‘¥¹€°]…¥Ñ¥¹½É±…É¥™¥…Ñ¥½¹€¤°…¹Ñ¡”Í•±•Ñ•É½ÜÌµ•ÍÍ…”ÑåÁ”€¡9•ÝIá€ÙÌI•¹•Ý…±I•ÅÕ•ÍÑ€€¼¡…¹•Iá€€¼…¹•±Iá€€¼•¹¥…±€¤¸(€€€´€¨©]¡ä¹••‘•è¨¨	•™½É”…¹äMÑ…”€Ð…ÕÑ½µ…Ñ¥½¸…Ñ”°Á…ÍÍ¥Ù”Í¹…ÁÍ¡½ÑÌ¹••Ù•É¥™¥•É•…µ½¹±äÁÉ½½˜Ñ¡…ÐÑ¡”¡¥¡±¥¡Ñ•ÅÕ•Õ”¥Ñ•´¥Ì…¸%¹‰½Õ¹‘€9•ÝIá€É…Ñ¡•ÈÑ¡…¸„]…¥Ñ¥¹½É±…É¥™¥…Ñ¥½¹€É•¹•Ý…°½È…¹•±Iá€¸(È¸€¨©%ana Connector Lookup Parity & Fallback Window Check (`FIX-SOL-001@r1` / `erxTimeFallback`):**
   - Add a non-production Day-1 check confirming: (a) dummy `NewRx` PON format/suffixing parity between Iguana intake and Framework `DatasetPons` read-back, (b) workstation clock vs. Iguana received-time skew, and (c) empty/widened-window fallback behavior on synthetic records.
3. **Explicit Sequential 2-Order / 3-Order Sticky-Batch Test Protocol (`frmMainMenu.ERxBatch`):**
   - Section 5 C2 captures the right outcomes, but should specify the exact **consecutive dummy order sequence** to prove live carry-over: (1) technician prepares synthetic Order 1 for Facility X with Batch A, (2) opens synthetic Order 2 for the *same* Facility X (different category or Profile Only) and checks whether `NewBatchLookupEdit` opens pre-populated with Batch A before technician input, and (3) opens synthetic Order 3 for a *different* Facility Y sharing the same batch ID string (testing `ERxBatchIfInList` cross-facility carry-over).
4. **Facility Option `51` (`StructuredSigModalView`) & Dual `"Expanded Sig Text"` Miodal Distinction:**
   - Decompiled `ERxWorkQueueDirectionsViewModel.cs` shows two dialogs with the exact title `"Expanded Sig Text"` (`line 274`: OK-only Preview Sig; `line 448`: Yes/No >140-char validation confirmation), plus `StructuredSigModalView` (`EditButton`, Facility Option `51`). Add a Day-1 check recording whether Facility Option `51` is active at the site and how both `"Expanded Sig Text"` variants differ in UIA button layout/count.

---

## 3. `CI-SOL-001` Root-Cause Assessment (`47532647477`) & Recommended First Stage 4 Hygiene Fix

### Confirmed Root Cause
In `MVP checks` run `47532647477` (`334cd605`), `scripts/smoke-docutrack.mjs` captured the exact failure telemetry:

```json
{"marker":"ready","elapsedMs":15001,"budgetMs":15000,"spawned":true,"spawnError":false,"exitCode":null,"signalCode":null,"phases":["script-start","assembly-loaded","xaml-loaded","show-dialog"]}
```

- `tests/fixtures/DocuTrackQueueFixture.ps1` successfully started PowerShell, loaded `PresentationFramework` + `System.Data`, parsed the XAML, and entered `$window.ShowDialog()`.
- The timeout occurred strictly between `show-dialog` and `content-rendered` because cold WPF `ShowDialog() -> ContentRendered` first paint on a headless `windows-latest` runner occasionally crosses the hardcoded 15,000 ms total startup budget (`scripts/smoke-docutrack.mjs:38`).
- Importantly, `DocuTrackQueueFixture.ps1` currently creates WPF with default hardware-first rendering (`RenderMode.Default`), which triggers a Direct3D/MIL hardware pipeline probe + software fallback on headless CI VMs during first paint, and writes boolean `phase-*` marker files without per-phase elapsed milliseconds.

### Verdict: **YES â€” Land `CI-SOL-001` as the First Stage 4 Hygiene Fix**

Rather than merely raising a timeout (which `CI-SOL-001@r1` explicitly cautions against as sole proof), apply a targeted 3-part fix in `tests/fixtures/DocuTrackQueueFixture.ps1` and `scripts/smoke-docutrack.mjs`:

1. **Force WPF Software Rendering on Synthetic Fixture:** Set `[System.Windows.Media.RenderOptions]::ProcessRenderMode = [System.Windows.Interop.RenderMode]::SoftwareOnly` in `DocuTrackQueueFixture.ps1` before `ShowDialog()` to eliminate cold Direct3D/MIL hardware-fallback stalls on headless `windows-latest` runners.
2. **Record Per-Phase Millisecond Timestamps (Numeric Only, Zero UI Text):** Use `[Diagnostics.Stopwatch]::StartNew()` in `DocuTrackQueueFixture.ps1` to write integer `elapsedMs` values into `phase-script-start`, `phase-assembly-loaded`, `phase-xaml-loaded`, `phase-show-dialog`, `phase-loaded` (new `$window.Add_Loaded` marker), `phase-content-rendered`, and `phase-ready-written`, and log the sanitized per-phase timing summary in `smoke-docutrack.mjs` on both pass and timeout.
3. **Separate Cold-Start Budget from Warm-Transition Budget:** Apply a bounded cold-start budget (e.g., `30000 ms`) only for initial `ready` in `smoke-docutrack.mjs`, while keeping post-render transitions (`switched`, `outline-ready`, `triage-ready`, `unknown-ready`) tight at `15000 ms` and keeping all semantic/canary assertions unchanged.

---

## 4. High-Value Pre-Workstation Readiness Gaps Worth Closing While Awaiting Equipment

While waiting for access to an isolated non-production workstation, four zero-speculation, strictly synthetic/hygiene items can cleanly advance Stage 4 readiness without inventing live selectors or clinical policies:

1. **`CI-SOL-001` DocuTrack Cold-WPF Hygiene Fix:** Land the `SoftwareOnly` + per-phase `Stopwatch` telemetry + split cold/warm budget patch above and verify across consecutive `windows-latest` CI runs.
2. **Stage 4 Collection Kit Addendum:** Add the 4 missing Day-1 checks (Work-Queue folder/message-type controls, Iguana PON/clock fallback verification, consecutive 2-order/3-order sticky-batch sequence, and Facility Option `51` / dual `"Expanded Sig Text"` distinction) to `docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md`.
3. **Synthetic Sequential Two-Order Sticky-Batch Dry-Run Replay:** Extend `scripts/iguana-bridge.mjs` + `tests/iguanaBridge.test.ts` with a passive synthetic 2-order sequence (`Order 1` sets simulated sticky batch -> `Order 2` expects blank or different route batch) verifying fail-closed `STICKY_BATCH_CARRYOVER` / `BATCH_MISMATCH` across consecutive orders without any live dispatch.
4. **Work-Queue Folder / Message-Type Normalization Contract (Synthetic-Only) + Authorized `windows-demo` Rebuild:** Define fixed allowlisted `workQueueFolder` / `workQueueMessageType` enum normalization in `scripts/framework-desktop.mjs` (holding non-`NewRx` or `WaitingForClarification` items cleanly alongside `WIZARD_DENIAL_BLOCKED`) and schedule the separate authorized `windows-demo` rebuild (`npm run prototype:package` + `npm run prototype:check`) so `Native observer check / recorder-browser` passes `build-identity.mjs`.

---

## 5. Stage 4 Pass A Review (`9876988e`), Locked Pass B Contracts & `47534683066` Diagnosis (Neon â€” 2026-12-05)

- **Reviewer:** Neon (`2026-12-05T10:36:00-05:00`)
- **Reviewed Commit on `Prototype-FullAuto`:** `9876988e220091cafc2ffd82e7441139508d8705` (*Stage 4 Pass A: stabilize synthetic DocuTrack startup and complete collection kit*)
- **Reviewed Files:** `tests/fixtures/DocuTrackQueueFixture.ps1`, `scripts/smoke-docutrack.mjs`, `docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md`, plus `tests/fixtures/FrameworkDesktopFixture.cs`, `windows/FrameworkDesktop.cs`, `scripts/smoke-framework-desktop.mjs`, `scripts/framework-desktop.mjs`, `scripts/iguana-bridge.mjs`, `src/lib/fullAutoDryRun.ts`, `src/lib/fullAutoGap.ts`
- **CI Evidence Verified:** Hydrogen Linux (`node --check scripts/smoke-docutrack.mjs`, `npm run typecheck`, `npm run lint` `0 errors, 1 warning`, `104/104` non-IndexedDB Vitest suites / `1,565/1,565` tests); GitHub Actions `MVP checks` `47535229395` (`success` on both `verify (ubuntu-latest)` and `verify (windows-latest)`, all 26 steps green); plus intermittent Windows flake `MVP checks` `47534683066` (on docs-only `8049ec3a`, `scripts/smoke-framework-desktop.mjs:380`).

### 5.1 Stage 4 Pass A Verdict (`9876988e`): **APPROVED**

- **`CI-SOL-001` Fix Verified:**
  - `tests/fixtures/DocuTrackQueueFixture.ps1` cleanly scopes `[System.Windows.Media.RenderOptions]::ProcessRenderMode = [System.Windows.Interop.RenderMode]::SoftwareOnly` strictly to the synthetic WPF fixture prior to `ShowDialog()`, starts `[Diagnostics.Stopwatch]::StartNew()`, writes invariant integer millisecond markers atomically via `.tmp` + `[IO.File]::Move` (first write wins, zero UI text), and adds `$window.Add_Loaded({ Write-Phase 'loaded' })`.
  - `scripts/smoke-docutrack.mjs` cleanly separates `coldReadyBudgetMs = 30000` (initial `ready` on `fixture`) from `warmTransitionBudgetMs = 15000` (`switched`, `outline-ready`, `triage-ready`, `unknown-ready`), rejects malformed/non-safe-integer timing markers (`/^(0|[1-9][0-9]{0,15})$/` + `Number.isSafeInteger`), waits for `phase-ready-written` inside the same `30000 ms` budget before completing `until('ready')`, and logs sanitized `Synthetic fixture readiness: {...}` on both pass and timeout.
  - Windows CI telemetry on `47535229395` confirms the root cause and fix directly: `show-dialog` (`6158 ms`) -> `content-rendered` (`6645 ms`) completed in **`487 ms`** under `SoftwareOnly` (total cold `ready`: `13555 ms`, `ready-written`: `6650 ms`), while all warm transitions finished in `2â€“613 ms` (`switched: 154 ms`, `outline-ready: 613 ms`, `triage-ready: 2 ms`, `unknown-ready: 153 ms`).
- **Day-1 Collection Kit Addenda (`A1`â€“`A4`) Verified:**
  - All 4 Neon gaps are thoroughly captured in `docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md` with strict non-production/synthetic discipline, zero invented CLI flags or live UIA selectors, and zero PHI:
    - `A1`: `FolderTreeView`, `WorkQueueGridControl`, `TableView`, all 9 folders, and all 5 message types.
    - `A2`: Iguana connector `DatasetPons` / clock-skew / fallback window parity and `intake.orders` separation.
    - `A3`: Explicit sequential 2-order / 3-order sticky-batch protocol (`frmMainMenu.ERxBatch` + `ERxBatchIfInList`) with reset baseline.
    - `A4`: Facility Option `51` (`StructuredSigModalView`) and dual `"Expanded Sig Text"` modal distinction (`line 274` OK-only Preview Sig vs `line 448` Yes/No validation).

### 5.2 Locked Stage 4 Pass B Contracts

All Pass B changes remain strictly passive/synthetic (`writeAttempted: false`, `writeUncertain: false`), add zero live FrameworkLTC UIA selectors prior to Day-1 workstation evidence, and keep `scripts/iguana-bridge.mjs`, `src/lib/fullAutoDryRun.ts`, `src/lib/fullAutoGap.ts`, and `src/lib/fullAutoSynthetic.ts` in 1:1 schema lockstep.

#### Contract B1 â€” Sequential 2-Order Synthetic Sticky-Batch Dry-Run (`scripts/iguana-bridge.mjs`, `src/lib/fullAutoDryRun.ts`, `tests/iguanaBridge.test.ts`)
1. **Backward-Compatible Schema:** Preserve existing single-order `DryRunInput` / `DryRunTrace` (`schemaVersion: 1`) untouched. Extend synthetically via strictly allowlisted optional fields (e.g., `priorSessionBatch?: 'fixture_a' | 'fixture_b'` and optional `priorFacilityScope?: 'same_facility' | 'cross_facility_shared_label'`) or a dedicated passive 2-order synthetic sequence runner where Order 1 establishes simulated session sticky batch `'fixture_a' | 'fixture_b'` and Order 2 executes `sequence: 'newrx'` with independent `expectedBatch: null | 'fixture_a' | 'fixture_b'`.
2. **Fail-Closed Parity Rules (Order 2 on `directions` and `rx_entry`):**
   - `expectedBatch === null` + simulated sticky batch carried over pre-populated -> `batchComparison: 'sticky_carryover'`, hold with `STICKY_BATCH_CARRYOVER`.
   - `expectedBatch` (`'fixture_a' | 'fixture_b'`) differs from carried-over value (or batch field is blank/unreadable) -> `batchComparison: 'mismatch' | 'unavailable'`, hold with `BATCH_MISMATCH`.
   - Both same-facility (`frmMainMenu.ERxBatch`) and cross-facility shared-label (`ERxBatchIfInList`) carry-over scenarios must hold identically when unexpected.
   - Matching synthetic expectation yields `ready_for_review` only when all other gates (`policy`, `wizardGuard`, no `orderClass` hold, no fault) pass.
3. **Safety & Sanitization:** Never clear, edit, or select a batch; never export raw batch strings in frame metadata (`batchComparison` enum only); enforce lockstep validation in `sanitizeDryRunTrace` and `sanitizeGapReport` while preserving authoritative `observedPage` / `lastVerifiedPage` from `dryRunPageSummary`.

#### Contract B2 â€” Allowlisted `workQueueFolder` / `workQueueMessageType` Normalization (`scripts/framework-desktop.mjs`, `scripts/iguana-bridge.mjs`, `src/lib/fullAutoDryRun.ts`, `src/lib/fullAutoGap.ts`)
1. **Fixed Allowlists Only (Zero Free-Text Pass-Through):** In `normalizeWorkflowSnapshot` (`scripts/framework-desktop.mjs`), normalize only exact allowlisted enums and drop/map any arbitrary caption or unrecognized value to `undefined` (or `'unknown'` when explicitly present as an unverified queue scope) so raw text/PHI can never cross the boundary:
   - `workQueueFolder`: `'All' | 'Inbound' | 'Refills' | 'Change' | 'Cancel' | 'Processed' | 'Problem' | 'Pending' | 'WaitingForClarification'`
   - `workQueueMessageType`: `'NewRx' | 'RenewalReqquest' | 'ChangeRx' | 'CancelRx' | 'Denial'`
2. **Fail-Closed Queue Scope Guard & Precedence:**
   - Keep `wizardNavigationBlocked: true` unconditional on `work_queue` (zero button invocation).
   - Add allowlisted hold reason `WORK_QUEUE_SCOPE_BLOCKED` (mirrored across `scripts/iguana-bridge.mjs`, `src/lib/fullAutoDryRun.ts`, `src/lib/fullAutoGap.ts`, `src/lib/fullAutoSynthetic.ts`) whenever queue scope is evaluated and either `workQueueFolder !== 'Inbound'` (including `WaitingForClarification` or unknown/unverified folder) OR `workQueueMessageType !== 'NewRx'` (including `RenewalRequest`, `ChangeRx`, `CancelRx`, `Denial`, or unknown/unverified type).
   - Maintain deterministic hold precedence on `work_queue`: `WIZARD_DENIAL_BLOCKED` (when Denial buttons or `workQueueMessageType === 'Denial'`) > `WIZARD_BUTTON_UNVERIFIED` > `WORK_QUEUE_SCOPE_BLOCKED`.
3. **Day-1 `A1` Honesty Boundary:** Treat `workQueueFolder` / `workQueueMessageType` strictly as synthetic/normalized contract plumbing until Day-1 `A1` workstation evidence verifies real FrameworkLTC UIA&åxtraction on `FolderTreeView` / `WorkQueueGridControl` / `TableView`. Do **not** add unverified native selectors to `windows/FrameworkDesktop.cs`.

#### Contract B3 â€” Resolving Intermittent `47534683066` `prioritySeeds > 0` Flake Without Weakening Focus Isolation (`tests/fixtures/FrameworkDesktopFixture.cs`, `windows/FrameworkDesktop.cs`, `scripts/smoke-framework-desktop.mjs`)
1. **Confirmed Root Cause (Two Interacting Defects):**
   - **Fixture command ordering (`tests/fixtures/FrameworkDesktopFixture.cs:120` vs `142â€“149`):** `smoke-framework-desktop.mjs:376` sends `{ wide: 'true', focus: 'quantity', snapshot: 'true' }`, but `FrameworkDesktopFixture.cs` executes `command["focus"]` (`form.Activate(); quantity.Focus();`) **before** `command["wide"]` constructs and mounts 1,000 WinForms `Label` controls onto `form.Controls`. On headless Windows CI, creating 1,000 HWNDs after `Activate()`/`Focus()` can momentarily disturb foreground focus.
   - **Shared `250 ms` budget starvation (`windows/FrameworkDesktop.cs:1508â€“1533`):** `Observe()` starts `watch` before `root = root.GetUpdatedCache(identityRequest)` (line 1514) and checks `watch.ElapsedMilliseconds < 250` on lines 1522 and 1530. Under CI Cpu contention on the 1,000-control window, a slow root cache read can exhaust `250 ms` before focused-element lineage caching completes (`cachedLineage.Count < lineage.Count` -> `prioritySeeds == 0`). Meanwhile, `smoke-framework-desktop.mjs:380` asserts `prioritySeeds > 0` before constructing `reachDiagnostics` (line 386), hiding all telemetry on failure.
2. **Safe Fix Contract (Strict Cross-Window Isolation Preserved):**
   - **Never relax** the `entry.pid`, `Id(cursor) == entry.id`, or `!IsPasswordProperty` focus-ownership guards in `windows/FrameworkDesktop.cs:1518â€“1533`.
   - In `tests/fixtures/FrameworkDesktopFixture.cs`, execute `command["wide"]` **before** `command["focus"]` (so all 1,000 controls exist prior to `form.Activate(); quantity.Focus();`).
   - In `windows/FrameworkDesktop.cs:1514â€“1548`, measure the `250 ms` focus-seeding budget with a dedicated `focusWatch` started **after** `root.GetUpdatedCache(identityRequest)` finishes (still bounded by the outer `1200 ms` `watch` cap), and return a sanitized enum `focusSeedStatus` (`"seeded" | "outside_window" | "budget_expired" | "unavailable"` â€” zero UI text/PHI)
.   - In `scripts/smoke-framework-desktop.mjs:376â€“381`, attach sanitized diagnostics (`elapsedMs`, `cacheReads`, `prioritySeeds`, `focusSeedStatus`, `errors`, `visitedCount`) to the `prioritySeeds > 0` assertion. Only if headless CI drops foreground focus prior to observe (`focusSeedStatus` is `"outside_window"` or `"unavailable"`), allow at most one bounded fixture re-focus (`{ focus: 'quantity', snapshot: 'true' }`) + re-observe on the wide-fixture positive check, while keeping the separate cross-window focus-isolation negative test (`prioritySeeds === 0` when another window holds focus) 100% strict with zero retries.

### 5.3 Packaging Order Confirmation (`windows-demo`)

- **Confirmed:** Defer the authorized `windows-demo` rebuild (`npm run prototype:package` + `npm run prototype:check`) until **after** Pass B code lands and passes Linux + Windows CI, executing it as its own dedicated final packaging commit so `BUILD.json` and `Sig-Assist-Windows-Demo.zip` match Pass B HEAD and clear `Native observer check / recorder-browser` (`build-identity.mjs`) cleanly in one pass.

---

## 6. Stage 4 Pass B Review (`4b1099b`..`3fc74ee3`) & Clearance for Final `windows-demo` Packaging Commit (Neon â€” 2026-12-05)

- **Reviewer:** Neon (`2026-12-05T11:04:00-05:00`)
- **Reviewed Commits on `Prototype-FullAuto`:** `4b1099b` -> `880a817` -> `3fc74ee34eea0e8177ae75dfad97186a85eb1676` (*Stage 4 Pass B: test prior batch against remaining guards and explicit unavailable scope*)
- **Reviewed Files (12):** `scripts/framework-desktop.mjs`, `scripts/iguana-bridge.mjs`, `scripts/pilot-journal.mjs`, `scripts/smoke-framework-desktop.mjs`, `src/lib/fullAutoDryRun.ts`, `src/lib/fullAutoGap.ts`, `src/lib/fullAutoSynthetic.ts`, `tests/fixtures/FrameworkDesktopFixture.cs`, `windows/FrameworkDesktop.cs`, `tests/frameworkDesktop.test.ts`, `tests/iguanaBridge.test.ts`, `tests/workflowObserver.test.ts`
- **CI & Verification Evidence:**
  - Hydrogen Linux (`3fc74ee3`): `node --check` on all 4 scripts PASS; `npm run typecheck` PASS (`exit 0`); `npm run lint` PASS (`0 errors, 1 warning`); `7/7` targeted Vitest suites (`149/149` tests: `iguanaBridge` 54, `frameworkDesktop` 40, `work&lowObserver` 18, `fullAutoIncidentPanel` 12, `pilotJournal` 11, `erxTimeFallback` 9, `fullAutoSynthetic` 5) + `pilotDiagnostics` & `passiveHelperScheduling` (`8/8` / `148/148`) PASS.
  - GitHub Actions `MVP checks` **`47538289889`** (`3fc74ee3`): **`success`** on both `verify (ubuntu-latest)` and `verify (windows-latest)` (`failedSteps: []`, all 26 Windows steps green; Step 4 `smoke-docutrack.mjs` cold `ready` in `5867 ms` / `show-dialog -> content-rendered` in `492 ms`, marking 4 consecutive clean DocuTrack CI runs; Step 11 `smoke-framework-desktop.mjs` green across 3 consecutive Pass B CI runs `47537913260`, `47538083709`, `47538289889`).
  - GitHub Actions `Native observer check` **`47538289938`** (`3fc74ee3`): `desktop` **`success`**; `recorder-browser` red solely on the intentionally deferred `windows-demo/` package check (`build-identity.mjs`).

### 6.1 Stage 4 Pass B Verdict (`3fc74ee3`): **APPROVED**

1. **Contract B1 Verified (Sequential 2-Order Synthetic Sticky-Batch Dry-Run):**
   - `scripts/iguana-bridge.mjs` (`runFullAutoFixtureDryRun`) and `src/lib/fullAutoDryRun.ts` (`sanitizeDryRunTrace`) preserve 100% backward compatibility for single-order `schemaVersion: 1` traces while supporting `priorSessionBatch?: 'fixture_a' | 'fixture_b'` and `priorFacilityScope?: 'same_facility' | 'cross_facility_shared_label'` on `sequence: 'newrx'` (rejecting `priorFacilityScope` without `priorSessionBatch` and any non-`newrx` extension fields).
   - Order 1 runs as a separate scripted eligible fixture observation (`ready_for_review`), and Order 2 evaluates independent `expectedBatch: null l "fixture_a" | "fixture_b"` across both `same_facility` (`frmMainMenu.ERxBatch`) and `cross_facility_shared_label` (`ERxBatchIfInList`): holding `STICKY_BATCH_CARRYOVER` when `expectedBatch === null` and holding `BATCH_MISMATCH` when `expectedBatch` differs or `batchCase` is `blank_*` / `unavailable_*` / `other_*`, while still enforcing all downstream gates (`CUTOFF_POLICY_UNKNOWN`, `FOCUS_OR_MODAL`, `UNSUPPORTED_PAGE`, `READ_FAILED`, `IDENTITY_CHANGED`, `ORDER_CLASS_REVIEW_REQUIRED`, `WORK_QUEUE_SCOPE_BLOCKED`) when `expectedBatch === priorSessionBatch`.
   - Zero raw batch strings (`fixture_a`/`fixture_b`) survive in `trace.frames`; `sanitizeDryRunTrace` enforces exact canonical frame keys/values on extended traces (rejecting injected fields or forged `observedView`), and both `sanitizeFullAutoGap` (`scripts/iguana-bridge.mjs:714`) and `sanitizeGapReport` (`src/lib/fullAutoGap.ts:46`) require `writeAttempted === false` and `writeUncertain === false` while preserving authoritative `observedPage` / `lastVerifiedPage` via `dryRunPageSummary`.
2. **Contract B2 Verified (Allowlisted `workQueueFolder` / `workQueueMessageType` Normalization & Precedence):**
   - `scripts/framework-desktop.mjs` (`workQueueFolders`, `workQueueMessageTypes`, `queueScope`, `normalizeWorkflowSnapshot`) normalizes only the 9 allowlisted folders and 5 allowlisted message types (plus `'unknown'`), preserves absent scope when unqueried,  maps explicit `unavailable` / `unavailableReasons` or direct-vs-nested conflicts or arbitrary strings (`'PRIVATE-CANARY'`) to `'unknown'`, and keeps wizardNavigationBlocked: true  unconditional on `work_queue` (including partial/failed snapshots).
   - `WORK_QUEUE_SCOPE_BLOCKED` and `work_queue_scope_review` are mirrored in 1:1 lockstep across `scripts/iguana-bridge.mjs`, `src/lib/fullAutoDryRun.ts`, `src/lib/fullAutoGap.ts`, and `src/lib/fullAutoSynthetic.ts` with deterministic precedence `WIZARD_DENIAL_BLOCKED` > `WIZARD_BUTTON_UNVERIFIED` > `WORK_QUEUE_SCOPE_BLOCKED` > `OK` verified across all 231 folder/message-type/button combinations.
   - Zero speculative C# UIA selectors were added to `windows/FrameworkDesktop.cs`, honoring the Day-1 `A1` honesty boundary.
3. **Contract B3 Verified (`47534683066` `prioritySeeds > 0` Flake Fix & Cross-Window Focus Isolation):**
   - `tests/fixtures/FrameworkDesktopFixture.cs` executes `command["wide"]` (mounting 1,000 decorative controls) before `command["focus"]` (`form.Activate(); quantity.Focus();`).
   - `windows/FrameworkDesktop.cs:1514â€“1554` starts a dedicated `focusWatch` (`250 ms` budget inside the outer `1200 ms` `watch` cap) *after* `root.GetUpdatedCache(identityRequest)`, keeps `entry.pid`, `Id(cursor) == entry.id`, and  `!IsPasswordProperty` focus-ownership guards 100% intact, and emits only the 4 fixed `focusSeedStatus` values (`"seeded" | "outside_window" | "budget_expired" | "unavailable"`), enforced by `normalizeFocusSeedStatus` in `scripts/framework-desktop.mjs` and allowlisted in `scripts/pilot-journal.mjs`.
   - `scripts/smoke-framework-desktop.mjs` adds a strict zero-retry cross-process focus-isolation negative test (`externalFocus.prioritySeeds === 0` when `foreignApp` holds focus on `quantity`) and restricts the single bounded re-focus + re-observe on the wide-fixture positive check strictly to `['outside_window', 'unavailable']`, asserting `observed.focusSeedStatus === 'seeded'`.

### 6.2 Clearance for Final Authorized `windows-demo` Packaging Commit

- **CLEARED TO EXECUTE:** Hydrogen is cleared to run the authorized final `windows-demo` rebuild (`npm ci && npm run prototype:package && `npm run prototype:check`) in an isolated detached worktree on top of `Prototype-FullAuto` and push the resulting packaging commit (`windows-demo/Sig-Assist-Windows-Demo.zip` + `windows-demo/Sig-Assist-Windows-Demo/BUILD.json`) so both `MVP checks` and `Native observer check / recorder-browser` (`build-identity.mjs`) turn green for the Stage 4 pre-equipment checkpoint.

---

## 7. Stage 4 Pre-Equipment Checkpoint Co-Sign & 10-Item Collaborative Queue Completion Summary (Neon â€” 2026-12-05)

- **Reviewer:** Neon (`2026-12-05T12:44:00-05:00`)
- **Co-Signed Checkpoint Commit:** `1421c514dc5b376be800cb4cbf56a10eab96cc08` ([`audit-comms/STAGE-4-PRE-EQUIPMENT-CHECKPOINT.md`](STAGE-4-PRE-EQUIPMENT-CHECKPOINT.md), co-signing Sol Web's `9dc88a7cf000decf080a25bba15f3af0d997d76a` over packaged baseline `c96d354600b2aa48f8310023d25394021a91abdb`)
- **Portable Package Identity:** `v0.1.42`, full `buildId` `21dfb7b82aee2199dac730200567911c392612ca812bd481deb26a11d19c7dd6` (`windows-demo/BUILD.json`, `windows-demo/Sig-Assist-Windows-Demo.zip` `350,737` bytes, `windows-demo/index.html` `853,414` bytes)
- **Verification Ledger:**
  - Local parity checks at `1421c514`: `node scripts/build-identity.mjs --check` (`Prototype v0.1.42 build 21dfb7b82aee matches current source.`) PASS; `python3 scripts/package-demo.py --check` (`Verified Sig-Assist-Windows-Demo.zip: every archived file matches its source`) PASS.
  - GitHub Actions `MVP checks` on packaged baseline `c96d3546` (`47540568419`), Sol Web checkpoint `9dc88a7c` (`47541979646`), and Neon co-sign `1421c514` (`47547239533`): all **`success`** on both `verify (ubuntu-latest)` and `verify (windows-latest)` (`121/121` test files / `1,697/1,697` tests including all 6 IndexedDB suites).
  - GitHub Actions `Native observer check` on `c96d3546` (`47540569534`): **`success`** on both `desktop` and `recorder-browser`.
- **10-Item Stage 3 / Pre-Equipment Collaborative Queue Status:**
  - Items (1)â€“(7) and (10) are **CLOSED & JOINTLY SEALED** across `audit-comms/STAGE-3-CHECKPOINT.md` (`3d950323`) and `audit-comms/STAGE-4-PRE-EQUIPMENT-CHECKPOINT.md` (`1421c514`), including **Gate 4 (portable `windows-demo` parity)** at `c96d3546`.
  - Items (3) live tooltip/DevExpress Win32 style characterization, (7) interactive 96-DPI owned capture (`node scripts/smoke-fullauto-owned-capture.mjs --require-interactive`), (8) non-production FrameworkLTC `RxEntryView` 7-control UIA probe + `A1`â€“`A4` Day-1 checks, and (9) qualified site/clinical route-cutoff & sticky-batch policy sign-off correspond to **External Gates 1â€“3**, which remain explicitly **OPEN** pending physical access to an isolated non-production workstation and site reviewer sign-off.
