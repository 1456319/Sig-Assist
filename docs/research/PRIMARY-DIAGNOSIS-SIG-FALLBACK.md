# Primary diagnosis in the SIG draft

v0.1.39 reads the first `MedicationPrescribed/Diagnosis/Primary/Description`
from the same incoming NewRx as `SigText`. This uses the matched Iguana
record and adds no Windows accessibility scans. The SCRIPT 2017071 examples
show separate Primary and Secondary diagnosis elements with a Description.
The installer branch's `installers/NEWRXRequest.cs` also selects the first
medication diagnosis for the Framework association.

The whole source SIG takes precedence, including indication codes and reasons
in later clauses. The compiled draft is checked too. A course of therapy alone
does not count as an indication. Blank, code-only and placeholder descriptions
are skipped. The reported coronary diagnosis uses the site's `FCAD` code.
Other descriptions use the existing indication dictionary or retain their
wording. The original directions stay visible and the technician reviews the
draft before use.

Exact re-imports can fill in the missing field on older queue entries when all
previously recorded clinical fields agree. Untouched drafts can pick up the
new suggestion. Technician edits are retained and approvals are rechecked
when source metadata changes.

Synthetic browser coverage verifies `1T PO BID FCAD` and the existing
`1T PO BID FPAIN` for the same medication with an inline pain indication.
Intake tests cover old queue entries, changed content and unrelated diagnosis
fields. Workstation follow-up should compare an incoming Iguana description
with the Framework detail row on a dummy order. If the description is only
visible in Framework, this build leaves the SIG as received.

v0.1.40 also restores the workstation profile as the source of the prefilled
Iguana URL and channel. The portable bridge serves those two display defaults
to the browser. It keeps authentication in the bridge. The live browser smoke
test uses a distinct loopback-backed site profile and checks the fallback draft.

[SCRIPT implementation recommendations](https://ncpdp.org/NCPDP/media/pdf/SCRIPT-Implementation-Recommendations.pdf#page=23)
