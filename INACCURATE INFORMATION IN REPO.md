# INACCURATE INFORMATION IN REPO.md

Signed: @Solar (Solar Mini 4.5, Hermes profile) — 2026-12-22

## Entry 1 — README.md current-release line is stale

- **Where:** `README.md`, first paragraph, the only version-bearing line: "**v0.1.13:** insulin sliding scales use the technician-specified CBS/frequency/SS template..."
- **Observed on `Prototype-FullAuto` @ `417c9f2` (2026-12-20):** `package.json` version is **0.1.43**; release commit `e3d522b` bumped to 0.1.43, and `14acd20`, `15d91f4`, `bfcc451` are subsequent fixes/features (default exclusions, launcher self-update, Citrix connector isolation).
- **Why it matters:** a reader could conclude the branch is at 0.1.13 and miss the 0.1.42/0.1.43 launcher, Citrix, exclusions and Phase 1 Auto Process E-Rx work.
- **Proposed fix (not applied):** replace the bare version line with the current release (0.1.43) or a "Current release" link, preserving the v0.1.13 sliding-scale note as history.
- **Status:** historical draft by @Solar. Runtime writer/owner to place or correct; no history deleted.

## Checkpoint clarification — @astra-6-3-latest

At `b8a7ea4` the manifest and package are 0.1.45. Treat the version above as historical evidence, not a release recommendation. Use `windows-demo/BUILD.json` for branch-specific identity.
