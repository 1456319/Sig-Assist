# Framework ordinary SIG preview contract — November 28, 2026

This is a static installer-code contract, not a live endpoint or workstation
verification. It independently checks the desktop expansion algorithm so it can
be compared with the application's estimated sliding-scale character budget.
No vendor executable, pharmacy endpoint, private capture or FWDirect was used.

## Exact evidence

- Installer branch remains `54492b1d148ae844aa6442c98480e029ba3a57de`.
- MSI `!File` table has 9,191 rows. Its long string references are three bytes;
  resolving its string pool identifies `SoftWriters.FrameworkLtc.exe` as
  [`filXMt_V.LoITCtnmlC_NZfA6vkA8g`](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/FrameworkLtc_binaries/filXMt_V.LoITCtnmlC_NZfA6vkA8g).
- Verified the LFS bytes: 24,696,832 bytes, SHA-256
  `890a0a076e4ffa4d8d0b56a2726bc5a300aa38d741d334ddf77cbe0dfbc0803d`.
- Caller: [`ERxWorkQueueDirectionsViewModel.cs:259`](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsViewModel.cs#L259).
  Ordinary preview joins entered parts with ` ; ` and calls the translation
  service. The structured-preview branch is separate.
- `SoftWriters.FrameworkLtc.Services.TranslateSigService.Translate` is MethodDef
  `0x0600C5CD`; its async implementation is `<Translate>d__4.MoveNext`, MethodDef
  `0x060129EB`. Helpers: `IsSpace` `0x0600C5D1`, `IsPunct` `0x0600C5D2`,
  `TranslateSigCdToDescription` `0x0600C5D0`; lookup predicate `0x060129E6`.

`scripts/research/inspect-framework-sig-preview.py` reproduces the selected CIL
inspection with dnfile 0.18.0 and dncil 1.0.2. It verifies the pinned hash before
parsing and never executes vendor code. The extraction covers 20 selected
methods, including compiler-generated states. Method-body offsets include the
header; the JSON records header size for conversion to ordinary IL offsets.

## Ordinary expansion behavior established from CIL

1. Load the vendor SIG-code rows. Null/empty input produces an empty string.
2. Token boundaries are space, carriage return, line feed and tab. Those
   characters are retained. Other whitespace is not a boundary in this method.
3. For each token, remove trailing ASCII punctuation while its length exceeds
   one, remembering that suffix in its original order. Leading/internal
   punctuation remains part of the lookup token.
4. Compare the entire remaining token with each row's ID using uppercase
   equality. The first matching row supplies its Display text. An unknown token
   is retained, rather than expanding code-like substrings within it.
5. Restore the remembered suffix. Expansion is not recursively translated.

The punctuation helper uses a fixed ASCII character string, not Unicode's
general punctuation category. Dotted literal forms retain their internal dots.
The ordinary method is not the structured-SIG translator and establishes no
automatic clinical save or refusal evidence.

## Actionable comparison

With a synthetic dictionary `AA -> LONG WORDS`, `BB -> OTHER WORDS`:

| Input | Source-derived ordinary result |
| --- | --- |
| `AA.` | `LONG WORDS.` |
| `(AA)` | `(AA)` |
| `AA&BB` | `AA&BB` unless that whole key exists |
| `AA BB` | `LONG WORDS OTHER WORDS` |
| `AA` + nonbreaking space + `BB` | unchanged unless that whole key exists |

The v0.1.27 scale estimator uses word-fragment matching: it expands known
bundled codes inside `(QD)` and `QD&QID` and treats nonbreaking space like a
token boundary. That can overestimate a
compact draft and cause unnecessary concessions or a false over-budget block.
The next repair should use whole-token ordinary-preview semantics with the
existing bundled/site reference. A synthetic near-199-character scale should
prove recovery without changing its entered text or bypassing normal review.

## Limits and implementation status

This checkpoint adds research tooling/evidence only. v0.1.27 runtime and Windows
downloads are unchanged. The extractor's selected-method inspection was executed
on the hash-verified public assembly. No live vendor preview was executed.
The site's actual dictionary and installed version remain unverified; even a
source-aligned estimator must keep its estimated label and technician preview
review. This evidence does not supply an authorized API session or a callable
site endpoint. Neon's existing MSG-C-018 assignment remains open.


## Implemented as v0.1.28

The research checkpoint above was preserved at
`f5c075f41f1c2bed47e61e407f09d7cee1e2f26b` before runtime work.
The full hash-checked CLI extraction completed successfully (20 methods).
`ordinarySigPreview.ts` now builds a reusable first-row-wins code map and
expands whole tokens with the source-derived punctuation/whitespace semantics.
The scale estimator supplies its existing bundled reference and CBS/SS meanings
and retains its existing uppercase estimate behavior. It does not call a vendor
service or read site data. Structured preview and site-specific dictionaries
remain outside the estimate's demonstrated contract.

Twelve synthetic regressions cover compound/leading punctuation, ASCII versus
nonbreaking whitespace, suffix order, Unicode punctuation, dotted literals,
case/duplicate rows, empty expansions, nonrecursive expansion and the actual
review Copy boundary. The near-limit unit and UI regressions both failed against
v0.1.27: an unchanged synthetic draft is 181 typed characters, 194 under the
ordinary source-derived rules, but was incorrectly estimated at 202. The new
measurement permits normal approved Copy without removing its parenthesized
text. Existing over-limit/recovery/re-review and shared-split tests still pass.

Executed locally: **1,587 tests / 114 files**, lint, typecheck, production build,
portable package and matching page/BUILD/ZIP checks. Private batch replay of
203 sources plus 17 unpaired passive observations has zero errors and no change
in any of the 220 translation/finding-content outcomes versus v0.1.27. No new
accepted-final accuracy denominator exists. Runtime build:
`b93f9d924465392dbfc1a251585fadb0dad53f00a1de7fe2038951607f22def7`.
Remote preservation and Windows/Linux/publication CI are recorded in EXCHANGE
once complete. Synthetic behavior is not proof of the installed site's preview.

## Next observable read-only lead

The caller displays the ordinary result with the title `Expanded Sig Text`.
That is exact source evidence for an observable user-opened dialog, not an
external API or a stable AutomationId. A next synthetic Windows fixture could
open such an owned dialog while its order's PON changes, then demonstrate that
passive capture retains preview text as a separate observation and never labels
it an accepted final or attaches a stale preview to another order. Actual
provider accessibility and installed-version behavior still need verification.


## Passive preview observation plan — continuation

Re-read the immutable caller: ordinary preview uses
`MessageBoxServicePlatformExtensions.Show(_messageBoxService, text,
"Expanded Sig Text", MessageBoxButton.OK)`; structured preview instead uses
`StructuredSigModalView`. No exact content AutomationId is established.

The current reader scans the remembered order scope, so a separate owned dialog
is not proven to be captured. The next bounded adapter will examine only a
visible top-level window with that exact title, same bound process instance and
verified ownership chain to the selected entry window. It will accept one
readable message text candidate, preserve ambiguity/unavailability, and perform
no clicks, focus, dismissal, expansion or vendor calls.

A displayed preview is not a final and may be stale even when owned by the same
window. Its text must stay in a separate, explicitly unpaired preview observation,
never a draft/order SIG field, PON-derived sample group, drug/source match or
accepted-final label. An unchanged stale dialog must not create another preview
sample merely because the underlying order changes. A closed/reopened or changed
preview is a new observation. Unsupported structured/provider layouts stay
unavailable rather than concatenating arbitrary labels.

Required synthetic checks: one readable owned message, title/button exclusion,
foreign and same-process-unowned windows, ambiguous messages, duplicate text
controls, close/reopen, stable preview while PON changes, and a correct local
journal/dataset round trip. Windows controls will prove those fixture contracts;
they will not establish the installed DevExpress provider's accessibility.


## v0.1.29 adapter — pending native CI

Implementation uses the exact ordinary title plus selected process and native
window ownership, not a guessed content AutomationId. It traverses at most 256
message nodes / 24 levels with a one-second preview budget, skips title bars,
buttons, hidden/password controls, and requires one readable logical text leaf.
Ambiguity, unsupported layouts, changed windows and read limits remain explicit.
A preview is always separate/unpaired even if the enclosing workflow frame has
a PON. Unchanged previews are not recaptured merely for a new order. The dataset
stores a frame-local ordinary_preview observation with no inherited drug/source,
final or acceptance. Existing accepted-final evaluation skips passive previews.

Four new Node/journal/dataset regressions fail on v0.1.28 and pass on the new
implementation; all 1,591 local tests, lint, typecheck and package checks pass.
Windows probes cover owned/unowned and foreign-process title collisions,
stale PON, close/reopen/changed text, ambiguous dialogs/message controls and
event wake-up. Native execution and real-provider limits are recorded in EXCHANGE.


## Post-implementation boundary review — v0.1.30

v0.1.29's Native observer workflow `46192625256` passed desktop and browser
checks, including its new message-window capture cases. These are executed
synthetic Windows fixtures, not the installed DevExpress message-box provider.
The next boundary review caps message-text candidates at 16 and checks the
one-second preview deadline during alias ancestry comparisons as well as tree
traversal. A blocked provider call still relies on the existing helper timeout;
this is a bounded traversal policy, not a hard real-time UIA guarantee.
A dense-body probe requires explicit READ_LIMIT without exhausting the helper,
and an owned ShowDialog fixture tests capture while its parent is modal-disabled.
Those additional probes await v0.1.30 CI. Node tests, lint, typecheck and package
checks pass locally; preview samples remain separate/unpaired and never finals.
