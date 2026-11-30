# Workstation follow-up for November 29, 2026

The browser export and dataset identify v0.1.30, build `25387d6f7fcf`.
The recording stopped normally and reported no dropped journal or browser events.
The manifest recorded 130 desktop observations. Of these, 44 were readable
order snapshots (9 with readable fields and 35 without), and 86 were failed
reads. 72 returned READ_LIMIT in 3.23–3.36 seconds, consistent with the
three-second order-tree budget. The remaining 14 were busy or unavailable.
No ordinary preview and no native button invocation was retained. The 382 PSR
action records had no explicit Preview Sig action in their metadata. This
session does not settle whether the installed preview provider is readable.
The journal recorded 11 successful discrepancy saves to browser storage.

Private replay accepted one batch with one saved exclusion policy and 71 unique
observations. It translated 52 sources and one technician-confirmed row, and
skipped 18 unpaired passive snapshots. It found 50 distinct source/drug pairs
and zero errors. There were zero eligible whole-order accepted-final comparisons.
These counts describe replay coverage. Raw records and PSR files remain private.

## Recorder repair in v0.1.31

v0.1.30 ran the preview reader only after a successful order scan. The recorder
now checks the independent, owned ordinary preview first and can retain it when
the order scan fails. The preview remains unpaired. Incomplete order fields
and PONs are discarded. The journal records which phase hit the limit, and the
same visible preview is not counted again merely because order reading recovers.

The order walk reuses each node's UI Automation cache rather than rereading
cached metadata or loading a separate cache for nodes already visited. It uses
cached labels where possible and retains the same scope, identity and traversal
limits. Workstation performance has yet to be measured on the new build.
Synthetic coverage exercises an owned preview beside a dense, over-limit order.
Prototype package and Windows CI verification follow separately.

The v0.1.31 Native observer run
[46356352634](https://github.com/1456319/Sig-Assist/actions/runs/46356352634)
passed the Windows desktop and recorder-browser jobs. It exercised preview
capture during a bounded, incomplete order read. The build remains to be
checked on the pharmacy workstation.

## Translation repair in v0.1.32

Two discrepancy patterns reproduced with synthetic directions. Partial
translation previously abbreviated the beginning of a day-shift clause as
QD. The supported single-shift and day-interval form now keeps the interval
and explicit shift together. An unknown interval stays in plain language,
and a device without a verified route still requires review. No route is
inferred from the product.

A standalone APAP limit already represented by the matching 24-hour limit
code appeared again in the supplemental text. The translator now recognizes
that exact amount and period, including an unnamed cap for a recognizable
single-ingredient APAP product. Different amounts, periods, conditional
wording and unnamed caps for combination products retain their source wording.

Seven synthetic checks cover these boundaries. Private replay changed two
intended rows out of 71, with 53 translated, 18 passive skips, and zero
errors or eligible accepted-final comparisons. The report archive also
contains unresolved scale, formulation and product-specific dosing cases.
Those require separate reproductions before their translation rules change.
The Windows package is v0.1.32, build `c42555e0927d`.

Full v0.1.32 [Windows, Linux and publication checks](https://github.com/1456319/Sig-Assist/actions/runs/46356717273)
passed on `d900c888559ed809082031da11c421ee38c7d896`, including 1,601 tests
and synthetic Windows desktop and browser workflows.

## Continuous text recording in v0.1.33

Removed the automatic eight-hour, 64 MiB-per-stream and total batch cutoffs.
Both streams still rotate files, preserving all recorded parts. The recorder
runs until the technician stops it, the connector closes or the destination
cannot accept a write. Per-read and transient queue bounds protect the live
workflow while the local journal can grow across rotations. A synthetic
nine-hour session crosses the old time limit, handles a backwards wall-clock
change and retains both later events and batch retry deduplication.

PSR can pause independently during calls or breaks. Its missing actions
should not be interpreted as a recorder outage. For the next workstation
sample, leave an ordinary Preview Sig dialog visible for about ten seconds
on a dummy order. Check whether the separate unpaired preview count rises,
and look at the order read phase if the recorder reports READ_LIMIT.

Verified v0.1.33 runtime `676f884b307eade341100cc0f984944e3fb0ab95`, build
`4c5e0dfc4fd99eca4fdc18b3bcebae979449053d3018ca6ea807ca70abd42e4e`.
The page, manifest and ZIP match. [Full CI](https://github.com/1456319/Sig-Assist/actions/runs/46358015830)
passed Windows, Linux and publication. [Native observer CI](https://github.com/1456319/Sig-Assist/actions/runs/46358015862)
passed both synthetic desktop and recorder-browser jobs. The 1,601-test suite,
lint, typecheck and package verification passed. A separate local stress check
saved 1,200 synthetic observations (71,120,589 bytes across 35 parts) at a
simulated nine hours without drops. All 71 private replay outcomes matched
v0.1.32. Workstation timing and actual preview availability remain open.
