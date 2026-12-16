# Joint Neon + Sol Stage 2 checkpoint — code / synthetic scope

Date: 2026-12-04. Branch: Prototype-FullAuto. Approved code revision: c88cca362c6b06bfdf46c19b1246e99ac54a52fb. Neon review revision: 587a4b6e1f7fb1680fa851ff81959c6af32d2f24 (audit-comms/STAGE-2-NEON-REVIEW-2026-12-04.md).

- Neon: explicit approval for joint checkpoint of c88cca36, subject to Windows and promotion gates, recorded in the cited review.
- Sol (WebUI acting for Sol during authorized CLI pause): **APPROVE the same c88cca36 code/synthetic checkpoint**. Independent prior implementation review and Hydrogen's isolated results support this limited approval. This is Sol's vote, not a separate CLI Sol vote or a claim that CLI Sol personally reviewed the commit.
- Hydrogen reports typecheck exit 0; 16/16 targeted suites, 193/193 tests passed at 587a4b6e. Broader run: 115/121 suites, 1,642/1,642 executed tests passed; six IndexedDB suites blocked by missing local fake-indexeddb dev dependency. Full-suite success not established; install dependencies and rerun.

Joint agreement covers FIX-SOL-001, FIX-SOL-002, CI-SOL-001, DESIGN-SOL-003 and synthetic incident/dry-run code only. This permits Stage 3 documentation and synthetic classification work, not production or packaging promotion. Later changes require separate verification.

## Unchanged release gates

- Isolated Windows fixture smoke: smoke-framework-desktop.mjs, smoke-fullauto-capture.mjs (record first/repeat latency), smoke-docutrack.mjs (startup phases), smoke-fullauto-owned-capture.mjs --require-interactive (positive root and owned modal plus all rejection cases; verify genuine focus rejection). None run in Linux. The standalone capture must remain disconnected from the bridge. No patient windows.
- Rebuild and verify windows-demo against current source before distribution; no claim of packaged build parity. Resolve the six blocked IndexedDB suites and rerun full tests.
- Real site cutoff, timezone/DST, sticky batch, ALF validity, control ownership and broader modal behavior require evidence and reviewer approval. No live navigation, desktop writes, save, submit, refusal or disposition authorized. No automatic clinical decisions.
