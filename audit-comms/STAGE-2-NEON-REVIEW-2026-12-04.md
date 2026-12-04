# Stage 2 Review — Neon (`be19736c..b8ec9047` on `Prototype-FullAuto`)

- **Reviewer:** Neon
- **Date:** 2026-12-04
- **Branch / Range:** `Prototype-FullAuto` @ `b8ec9047` ([`c28f3838...5d6ca770`](https://github.com/1456319/Sig-Assist/compare/c28f3838...5d6ca770), [`5d6ca770...b8ec9047`](https://github.com/1456319/Sig-Assist/compare/5d6ca770...b8ec9047))
- **Isolated Linux Baseline (Hydrogen):** `npm run typecheck` PASS (exit 0); 16/16 targeted Vitest suites PASS (177/177 tests). Windows `scripts/smoke-fullauto-capture.mjs` and `scripts/smoke-docutrack.mjs` remain **unrun on Linux**.
- **Scope / Safety Confirmation:** No PHI, private captures, workstation paths, credentials, FWDirect references, or live order modifications included.

## Verdict

- **CONDITIONAL APPROVAL (Synthetic Stage 2 Scaffold):** `FIX-SOL-001`, `FIX-SOL-002`, `CI-SOL-001`, `DESIGN-SOL-003`, and the synthetic incident lab are approved for continued Stage 2 dry-run iteration on `Prototype-FullAuto`.
- **HOLD (Real Window Capture & Any Live Desktop Writes/Navigation):** Do **not** advance to real dummy-window capture or live desktop actuation until the durability/validation gaps below are closed and both Windows smoke suites pass on Windows CI.

## Stage 1 Fixes Verified

- **`FIX-SOL-001` (`be19736`, `5d6ca77`):** `candidateIds` provenance filtering (`src/lib/iguana/intake.ts`, `src/components/OrderQueueView.tsx`), server wall-clock `inReceivedWindow` check, and `lookupGeneration` abort/late-response guard (`src/components/IguanaConnectorPanel.tsx`) cleanly resolve the Stage 1 `intake.orders` provenance bug.
- **`FIX-SOL-002` (`e5c8878`, `6ea0395`):** `advancementHelperId()` read-only `.exe` SHA-256 hashing (`scripts/framework-desktop.mjs`), `/connector/desktop/advancement-check` (`advancementEnabled: false` in `scripts/iguana-bridge.mjs`), and `probeAdvancementIdentity()` (`src/lib/frameworkDesktop.ts`) cleanly establish the read-only identity handshake.

## Detailed Findings

### 1. Capture Bounds & Safety (`windows/FrameworkDesktop.cs`, `scripts/framework-desktop.mjs`, `scripts/iguana-bridge.mjs`)

**Verified safeguards:**
- `SyntheticIncidentImage` renders only an off-screen `640x320` WinForms `Panel` (`SYNTHETIC FIXTURE - NOT A LIVE SCREEN`), never copies desktop pixels, accepts no external HWND, restricts incident codes to `field_recalculated` and `route_policy_unknown`, and caps PNG size at `<= 256 KiB`.
- `scripts/iguana-bridge.mjs` enforces same-origin + JSON + non-cross-site headers, `synthetic: true`, `optIn: true`, UUIDv4 `incidentId`, single-flight `fullAutoCaptureBusy`, 800 ms race timeout, PNG magic + `IHDR` + exact `640x320` + `<= 256 KiB` validation, max 16 in-memory PNGs, 10-minute TTL, no disk retention, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`, and memory wipe on server `close`.

**Gaps to address:**
1. **650 ms helper timeout vs. cold .NET/WinForms startup:** `captureSyntheticIncidentImage` enforces a 650 ms timeout (bridge 800 ms), whereas `scripts/smoke-fullauto-capture.mjs` allows 3000 ms. Cold .NET CLR + WinForms/GDI+ initialization on Windows/Citrix may exceed 650 ms and silently degrade to `CAPTURE_UNAVAILABLE`; measure real cold/warm timings on Windows CI before locking this budget.
2. **No compiled-`.exe` hash pin on the capture path:** `captureSyntheticIncidentImage` checks source hash parity against `desktopBuildId()` and `access(exe)`, but does not verify the compiled `.exe` SHA-256 against a pinned `advancementHelperId`. Acceptable for the synthetic panel, but must be enforced before any real dummy-window capture.
3. **Synthetic-only coverage:** Does not yet exercise external HWND ownership, DPI scaling, negative/multi-monitor coordinates, focus/occlusion, or Framework/DocuTrack pixels (accurately reflected in `docs/FULLAUTO-MISSING-INFO.md`).

### 2. Cross-Tab & Bridge Durability (`src/components/FullAutoIncidentPanel.tsx`, `src/lib/fullAutoGap.ts`, `scripts/iguana-bridge.mjs`)

**Gaps to address:**
1. **Initial held (`dismissed`) report is never posted to the bridge:** `simulate()` saves the initial `dismissed` record to `localStorage`, but only `resolve()` calls `postGapReport()`. If a tab closes or reloads before a technician clicks a resolution button, the connector has zero record of the abandoned hold.
2. **Non-atomic cross-tab `localStorage` & stale React state:** `archiveReport()` merges `[...archive, ...readGapArchive()]` without a `window` `storage` event listener. Concurrent tabs can race on `localStorage`, and an idle tab's `Export synthetic gap notes (N)` count/state remains stale until that tab writes.
3. **Session-only bridge store & stale `captureStatus` after restart/TTL:** `fullAutoGapReports` (max 100) and `fullAutoImages` (max 16) are strictly in-memory in Node. After a connector restart or 10-minute TTL expiry, `localStorage` still holds `captureStatus: 'captured_local'` (no automatic reconciliation with `/connector/fullauto/gaps` on mount), leaving broken image references unless `postGapReport` re-runs.
4. **Strict 64-hex `buildId` contract risk:** Both `sanitizeGapReport` (`src/lib/fullAutoGap.ts`) and `sanitizeFullAutoGap` (`scripts/iguana-bridge.mjs`) require `/^[a-f0-9]{64}$/i` for `buildId`. Verify that packaged `windows-demo/BUILD.json` and Vite `__SIG_ASSIST_BUILD__` always emit a full 64-char hex digest (earlier builds emitted 12-char short hashes; if `< 64` chars, `sanitizeGapReport` returns `undefined` and strands the incident open with `"Report did not meet the synthetic export contract"`).

### 3. Synthetic E-Rx Route / Cutoff Holes (`src/lib/fullAutoSynthetic.ts`, `src/components/FullAutoIncidentPanel.tsx`, `docs/FULLAUTO-MISSING-INFO.md`)

- `runSyntheticAdvancement` currently models only a single `routePolicyKnown?: boolean` flag on `rx_entry` with 4 fields (`quantity`, `daysSupply`, `startDate`, `deliveryDate`).
- Still missing before Stage 3 / live-adjacent validation (aligned with `docs/FULLAUTO-MISSING-INFO.md`):
  - Full 5-route matrix (morning, evening/regular PM, Paxit sweeper, next-day morning, next-day sweeper).
  - Before/at/after cutoff boundary cases with explicit wall-clock, timezone, and DST handling.
  - Consecutive cross-route sticky-selection carry-over behavior.
  - `Dispensed Date`, batch, delivery ID, product, and substitution-page state transitions.
  - Passive open-E-Rx detection wiring.

### 4. Windows CI Fixture Needs (`scripts/smoke-docutrack.mjs`, `tests/fixtures/DocuTrackQueueFixture.ps1`, `scripts/smoke-fullauto-capture.mjs`)

- **`CI-SOL-001` (`6685df6`):** Cleanly adds bounded phase markers (`script-start`..`ready-written`/`marker-write-failed`) and `watchFixture` spawn/exit/signal diagnostics to `scripts/smoke-docutrack.mjs` without weakening assertions, but the intermittent Windows startup timeout root cause remains unverified until executed on Windows CI.
- **`scripts/smoke-fullauto-capture.mjs`:** Clean and isolated, but not yet wired into a Windows CI job and not yet executed on Windows. Must run on Windows CI to confirm `csc.exe` compilation with the newly added `System.Drawing.dll` / `System.Windows.Forms.dll` references, off-screen PNG rendering, and cold-start latency vs. the 650 ms bridge timeout.
