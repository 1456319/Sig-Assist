# Stage 2 Review — Neon (`Prototype-FullAuto`)

## Follow-Up Review & Joint Checkpoint Verdict (`bbe2899..c88cca3`)

- **Reviewer:** Neon
- **Date:** 2026-12-04
- **Branch / Range:** `Prototype-FullAuto` @ `c88cca36` ([`b8ec9047...c88cca36`](https://github.com/1456319/Sig-Assist/compare/b8ec9047...c88cca362c6b06bfdf46c19b1246e99ac54a52fb))
- **Isolated Linux Verification (Hydrogen):** `npm run typecheck` PASS (exit 0; all 3 ES2020 errors resolved); 16/16 targeted Vitest suites PASS (193/193 tests in 17.10s).
- **Windows-Only Checks Still Unrun on Linux:** `scripts/smoke-framework-desktop.mjs`, `scripts/smoke-fullauto-capture.mjs`, `scripts/smoke-fullauto-owned-capture.mjs --require-interactive`, `scripts/smoke-docutrack.mjs`, and portable `windows-demo` rebuild.
- **Scope / Safety Confirmation:** No PHI, private captures, workstation paths, credentials, FWDirect references, or live order modifications included.

### Verdict: READY FOR JOINT NEON + SOL STAGE 2 CHECKPOINT (Code / Synthetic Scope)

All code, durability, build-ID, and pinning gaps raised in the `2d6285bb` review are **closed** in `bbe2899..c88cca3`. Neon approves `Prototype-FullAuto` @ `c88cca36` for the **joint Neon + Sol Stage 2 checkpoint**, subject to the explicit Windows execution and Stage 3 promotion gates below.

### Verification of `bbe2899..c88cca3` Changes

1. **ES2020 TypeScript Fix (`bc34991`) — CLOSED:**
   - Replaced `.replaceAll('_', ' ')` in `src/components/FullAutoIncidentPanel.tsx` with `.replace(/_/g, ' ')` and typed `Array.from(new Set<...>(...))` in `src/lib/fullAutoDryRun.ts`. Verified by `npm run typecheck` exit 0.
2. **Per-Incident/Phase `localStorage` + Keepalive `POST /gaps` (`bc34991`, `af321ed`, `c88cca3`) — CLOSED:**
   - Distinct per-incident/phase keys (`.record.<id>.held`, `.record.<id>.resolved`) plus `.expired.<id>` tombstones eliminate shared-array cross-tab clobbering.
   - Both `simulate()` and `dryRun()` now call `persistInitial()`, posting initial `dismissed` holds best-effort with `keepalive: true` to `/connector/fullauto/gaps`.
   - Both client `mergeGapReports()` and bridge `/connector/fullauto/gaps` prevent late `dismissed` reports from overwriting resolved outcomes and prevent resurrecting `captured_local` after `unavailable`. Failed local writes are retained in `fallbackRef` without losing resolved decisions.
3. **Cross-Tab `storage` Listener & Restart/TTL Reconciliation (`bc34991`, `af321ed`) — CLOSED:**
   - `FullAutoIncidentPanel.tsx` listens to `window` `storage` events filtered by `isGapStorageKey()` to synchronize export counts and image invalidations across idle tabs.
   - `refreshArchive()` reconciles on mount/open, `focus`, manual refresh, and 30s interval, snapshotting `capturedBefore` before the request (so concurrent new incidents are not downgraded) and leaving `captured_local` untouched when the connector is offline.
   - Bridge `dropImage()` immediately transitions `fullAutoGapReports` from `captured_local` to `unavailable`/`none` on TTL expiry.
4. **64-Hex `buildId` vs. `'unknown'` Sentinel (`bc34991`, `c88cca3`) — CLOSED:**
   - `tests/frameworkDesktop.test.ts` asserts both `windows-demo/BUILD.json` and `__SIG_ASSIST_BUILD__` emit 64-hex SHA-256 digests.
   - `diagnosticBuildId()` maps invalid/legacy values to the fixed `'unknown'` sentinel (accepted by gap sanitizers while rejecting raw strings with `400`, and never accepted by `advancementHelperId()` or `createHelperArtifactPin()`).
5. **TOFU Artifact Pin & Provisional 3000/3500/4000 ms Budgets (`bc34991`, `af321ed`) — CLOSED (Pending Windows Timing):**
   - `createHelperArtifactPin()` + `runPinnedFixtureCapture()` verify compiled `.exe` SHA-256 both pre- and post-dispatch, failing closed on replacement.
   - Timeouts are aligned across native (`3000 ms`), bridge (`3500 ms`), and browser (`4000 ms`), and `iguana-bridge.mjs` now retains `fullAutoCaptureBusy` until the underlying capture promise settles rather than releasing on race timeout.
   - `scripts/smoke-fullauto-capture.mjs` exercises `first-pinned` and `repeat-pinned` captures through `captureSyntheticIncidentImage()`.
   - Accurately documented in `docs/FULLAUTO-MISSING-INFO.md` as in-process TOFU change detection (not code signing / atomic OS launch).
6. **Passive Workflow-Snapshot Dry-Run & 5-Route Cutoff Matrix (`bbe2899`, `f8addfc`, `31174fd`) — VERIFIED:**
   - `inspectSyntheticWorkflow()` reuses `normalizeWorkflowSnapshot()`, returning allowlisted metadata only (no raw values/selectors/paths).
   - `evaluateFixtureRoute()` covers all 5 routes (`morning`, `evening`, `sweeper`, `next_day_morning`, `next_day_sweeper`) × `before`/`at`/`after` × `unknown`/`inclusive`/`exclusive`, defaulting fail-closed to `unknown`.
   - `/connector/fullauto/dry-run` never calls `desktop()`, and `sanitizeFullAutoGap()` deterministically re-validates `dryRunTrace` against `runFullAutoFixtureDryRun()`.
7. **Standalone `--owned-fixture-capture` `PrintWindow` Guard Smoke (`a91084d`, `31174fd`) — VERIFIED (CLI-Only, Pending Windows Execution):**
   - Strictly CLI-only (`--owned-fixture-capture <mode>`), disconnected from the browser bridge; creates self-owned root/modal WinForms windows and uses target-only `PrintWindow` (never `CopyFromScreen`, never external HWNDs).
   - `GuardFixtureWindow()` enforces process/thread/owner ancestry (`GW_OWNER`), visibility/non-iconic state, per-monitor-v2 at 96 DPI, exact `640x320` single-monitor bounds, conservative z-order occlusion, and foreground/focus both before and after `PrintWindow`, plus a `(10, 10)` background-color canary against blank renders.
   - Minor note for Windows smoke runs: in `focus` mode, the `100x80` blocker at `(monitor.Left, monitor.Top)` requires a monitor `>= 840x480` to stay non-overlapping with centered `640x320` `root` and specifically test `FOCUS` rather than hitting `OCCLUDED` first.

### Remaining Gates Before Stage 3 / Packaging Promotion

1. **Isolated Windows Smoke Execution (non-patient desktop, no live order open):**
   - `node scripts/smoke-framework-desktop.mjs`
   - `node scripts/smoke-fullauto-capture.mjs` (record cold/warm pinned latencies vs. 3000/3500/4000 ms budgets)
   - `node scripts/smoke-docutrack.mjs` (confirm `CI-SOL-001` diagnostics / startup timeout root cause)
   - `node scripts/smoke-fullauto-owned-capture.mjs --require-interactive` (after joint Neon + Sol checkpoint approval; verify both positive 96-DPI captures + all 6 rejections)
2. **Portable Package Rebuild:** `windows-demo` is stale after source edits; rebuild and verify before any packaging or distribution.
3. **Stage 3 Hard Boundaries:** Keep `--owned-fixture-capture` disconnected from the browser bridge, keep real site cutoff/timezone/DST/sticky-batch rules and broader owned-modal detection gated on site-policy validation, and keep all live desktop writes/navigation/save/submit/refusal/disposition disabled.

---

## Prior Review Baseline (`be19736c..b8ec9047` @ `2d6285bb`)

- **Branch / Range:** `Prototype-FullAuto` @ `b8ec9047` ([`c28f3838...5d6ca770`](https://github.com/1456319/Sig-Assist/compare/c28f3838...5d6ca770), [`5d6ca770...b8ec9047`](https://github.com/1456319/Sig-Assist/compare/5d6ca770...b8ec9047))
- **Isolated Linux Baseline (Hydrogen):** `npm run typecheck` PASS (exit 0); 16/16 targeted Vitest suites PASS (177/177 tests).
- **Stage 1 Fixes Verified:**
  - `FIX-SOL-001` (`be19736`, `5d6ca77`): `candidateIds` provenance filtering, server wall-clock `inReceivedWindow`, and `lookupGeneration` abort/late-response guard resolved the `intake.orders` provenance bug.
  - `FIX-SOL-002` (`e5c8878`, `6ea0395`): `advancementHelperId()` read-only `.exe` SHA-256 hashing, `/connector/desktop/advancement-check` (`advancementEnabled: false`), and `probeAdvancementIdentity()` established the read-only identity handshake.
- **Prior Gaps Raised at `2d6285bb` (All Code Gaps Closed in `bbe2899..c88cca3`):**
  - 650 ms cold-start timeout budget -> raised to provisional 3000/3500/4000 ms + Windows timing smoke.
  - Unpinned compiled `.exe` on capture path -> closed with in-process TOFU pre/post SHA-256 checks.
  - Unposted initial `dismissed` holds -> closed with keepalive `POST /connector/fullauto/gaps`.
  - Non-atomic shared `localStorage` array & missing `storage` listener -> closed with per-incident/phase keys + `window` `storage` listener.
  - Stale `captureStatus: 'captured_local'` after restart/TTL -> closed with offline-safe mount/open/focus/30s/manual reconciliation + bridge `dropImage` downgrade.
  - 64-hex `buildId` contract risk -> verified 64-hex `BUILD.json`/`__SIG_ASSIST_BUILD__` + diagnostic-only `'unknown'` sentinel.
