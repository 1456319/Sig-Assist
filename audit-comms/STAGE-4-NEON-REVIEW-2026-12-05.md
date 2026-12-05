# Stage 3 Checkpoint Confirmation, Stage 4 Collection Kit Review & `CI-SOL-001` Root-Cause Assessment (Neon — 2026-12-05)

- **Reviewer:** Neon (`2026-12-05T10:12:00-05:00`)
- **Reviewed Commit on `Prototype-FullAuto`:** `3d950323865b3be472df5c5f8af5a4fb235c1046` (*Seal Stage 3 limited checkpoint and prepare Stage 4 workstation collection kit*)
- **Reviewed Files:** `audit-comms/STAGE-3-CHECKPOINT.md`, `docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md`, `docs/FULLAUTO-MISSING-INFO.md`, `scripts/smoke-docutrack.mjs`, `tests/fixtures/DocuTrackQueueFixture.ps1`
- **`CI-SOL-001` Diagnostic Evidence:** GitHub Actions `MVP checks` run `47532647477` (on `334cd605`)
- **Scope & Safety Boundary:** Read-only documentation, CI diagnostics, and pre-workstation planning review. No PHI, no live workstation paths, no credentials, and **FWDirect strictly excluded**.

---

## 1. `audit-comms/STAGE-3-CHECKPOINT.md` Verification

**CONFIRMED & ACCURATE.**

- Faithfully reflects Neon's `334cd605` sign-off and Sol Web's bounded concurrence on the exact approved code revision `5ac7ef665beb8c68e30b82818fb858a5876c71c7` (properly distinguishing Sol Web's authorized vote from CLI Sol).
- Accurately records Hydrogen's Linux `228/228` targeted Vitest + `typecheck` pass, `MVP checks 47530879614` green across both `ubuntu-latest` and all 24 `windows-latest` steps, and `Native observer check 47530726001` (`desktop` green on `9151876`, `recorder-browser` red on checked-in `build-identity.mjs` — explicitly marked as not an overall green workflow).
- Preserves all 4 external gates (interactive 96-DPI owned capture, actual non-production FrameworkLTC UIA evidence, qualified site policy sign-off, and fresh portable `windows-demo` rebuild) with zero overclaiming.

---

## 2. `docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md` Review & 4 Missing Day-1 Checks

The collection kit is exceptionally disciplined and source-verified: it enforces strict non-production/synthetic boundaries, avoids inventing CLI flags, accurately documents the real `scripts/framework-desktop.mjs` exports and `windows/FrameworkDesktop.cs` stdin actions (explicitly warning that `window`/`inspect` are non-writing but not strictly passive because they may scroll/focus/recover UIA), and keeps raw diagnostics/PNGs/PHI out of shared channels.

### Recommended Day-1 Collection Kit Additions (4 Gaps)

1. **E-Rx Work-Queue Folder Tree & Selected Message-Type Controls (`ERxWorkQueueView.xaml`):**
   - Section 4B covers `BackButton`/`NextButton`/`CancelButton` and Denial on `work_queue`, but omits collection rows for `FolderTreeView`, `WorkQueueGridControl`, `TableView`, the selected folder (`All`, `Inbound`, `Refills`, `Change`, `Cancel`, `Processed`, `Problem`, `Pending`, `WaitingForClarification`), and the selected row's message type (`NewRx` vs `RenewalRequest` / `ChangeRx` / `CancelRx` / `Denial`).
   - **Why needed:** Before any Stage 4 automation gate, passive snapshots need verified read-only proof that the highlighted queue item is an `Inbound` `NewRx` rather than a `WaitingForClarification` renewal or `CancelRx`.
2. **Iguana Connector Lookup Parity & Fallback Window Check (`FIX-SOL-001@r1` / `erxTimeFallback`):**
   - Add a non-production Day-1 check confirming: (a) dummy `NewRx` PON format/suffixing parity between Iguana intake and Framework `DatasetPons` read-back, (b) workstation clock vs. Iguana received-time skew, and (c) empty/widened-window fallback behavior on synthetic records.
3. **Explicit Sequential 2-Order / 3-Order Sticky-Batch Test Protocol (`frmMainMenu.ERxBatch`):**
   - Section 5 C2 captures the right outcomes, but should specify the exact **consecutive dummy order sequence** to prove live carry-over: (1) technician prepares synthetic Order 1 for Facility X with Batch A, (2) opens synthetic Order 2 for the *same* Facility X (different category or Profile Only) and checks whether `NewBatchLookupEdit` opens pre-populated with Batch A before technician input, and (3) opens synthetic Order 3 for a *different* Facility Y sharing the same batch ID string (testing `ERxBatchIfInList` cross-facility carry-over).
4. **Facility Option `51` (`StructuredSigModalView`) & Dual `"Expanded Sig Text"` Modal Distinction:**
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

### Verdict: **YES — Land `CI-SOL-001` as the First Stage 4 Hygiene Fix**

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
