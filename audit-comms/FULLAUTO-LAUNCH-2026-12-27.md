# Full Auto startup and repository handoff

Launcher checkpoint `3c3905d395786f786211dc8de78d668aac7d22a9` on
`fix/fullauto-launch-and-recovery` is included in [PR 61](https://github.com/1456319/Sig-Assist/pull/61).
Use the updated 0.1.47 download (build `b9c2da6f4fba`). Target branch is `Prototype-FullAuto`.

## Where to work

- The old root BAT forwarded to windows-demo. No independent UI was present.
  History at `57b94e7` added a switch that changed the Detect label.
  Both checkout shortcuts now call `windows/launch-connector.cmd`.
  Local source verification runs before checkout startup, and the ZIP maps the
  same implementation to the existing BAT name. Only a strictly newer release
  version replaces a local ZIP. Bump the patch version for distributed updates.
- PR 60 through `9017c07` is incorporated. Use this combined branch for review.
  The generator uses the later document in docs, with 5,900 matching table rows
  and unchanged generated mappings. The two titration documents have different
  content. Historical expectations are linked from the discrepancy folder.
- Development and preview share `windows/launch-vite.cmd`. The PowerShell
  preview serves the single page by default. Its legacy wrapper requests app/
  assets. Neither preview launches the desktop connector.
- Use tests/unit for the relocated suites. Keep tests/partialTranslation.test.ts
  as the combined regression set. Eleven additional phrase pairs survived
  comparison with the deleted suite. The moved parser test must preserve
  the article outside the matched token. All ten moved test bodies now match
  their originals apart from imports.

## Automation boundary

Full Auto initiates one attempt. Only the trusted session supplies a remembered
window. Otherwise automatic discovery needs one visible root. The previous
timed selection remains available for manual switching. The queue must be
foreground and unobstructed. Only Process or Sweep with a bounded route suffix,
New Prescription Request, the expected wizard controls, one PON, exact
message and sender, and all source and eligibility checks can advance.
Title mnemonics are search hints only when the order number is absent.
Conflicting labelled IDs still block automation. Watch connector diagnostics
for phase1.begin, phase1.hold, phase1.advanced and phase1.uncertain.

Stop at the next screen. Never retry an uncertain invocation. Before adding
another transition, reproduce each possible successor in a synthetic fixture,
prove its source identity and selection, and require verified readback.
A page name alone is insufficient. Save and final submission remain manual.

## Verification at checkpoint

- Portable manifest, every ZIP member, dictionary generation and the packaged
  browser flow passed. No exact duplicate file groups remained after newline
  normalization. Synthetic Windows tests cover Sweep, unsupported folders,
  blocked controls and stale identity. First-use and checkout tests are in CI.
- The first full run after incorporating PR 60 exposed one changed parser
  expectation. Its corrected suite passed 13/13. See the combined PR checks
  for the full rerun and final Windows results. No live processing was tested.

- Corrected checkpoint `d053911` passed 1,927 local tests with the extended
  timeout and Ubuntu CI. Windows passed first-use discovery and launcher
  checks. An earlier Windows run exposed a delayed focus change that could
  insert report notes into the corrected SIG. The new regression reproduced
  it before the fix. All ten discrepancy tests passed after focusing only on
  mount. Rebuilt and verified the ZIP. Use the latest PR checks for results
  including the added focus regression.
