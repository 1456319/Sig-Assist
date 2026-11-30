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
