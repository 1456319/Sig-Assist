# Joint Neon + Sol Stage 3 checkpoint — passive / synthetic code + Windows CI scope

Date: 2026-12-05. Branch: Prototype-FullAuto. Approved code revision: `5ac7ef665beb8c68e30b82818fb858a5876c71c7`. Neon review revision: `334cd60591048dce472a5db0feff77410fbd6bad`, [Stage 3 review, Section 6](STAGE-3-NEON-REVIEW-2026-12-05.md).

- Neon: explicit **APPROVE / READY FOR JOINT CHECKPOINT** at the exact code revision above, subject to the four external gates in Section 6.3.
- Sol (WebUI acting in the authorized Sol role): **APPROVE the same exact revision for passive/synthetic code and Windows CI scope**. This is Sol Web's vote, not an additional independent CLI Sol vote or a claim that CLI Sol personally reviewed the revision. The implementation, direct synthetic checks and independently reported Linux/Windows results support this bounded approval.
- Hydrogen: reports Linux typecheck exit 0 and 18/18 targeted Vitest suites (228/228 tests) at 5ac7ef66. Neon independently checked exact 34-class client/server parity, denial holds and archive screen-summary canonicalization.

## Verification evidence and closure

| Evidence | Scope and result |
|---|---|
| [MVP checks 47530879614](https://github.com/1456319/Sig-Assist/actions/runs/47530879614) | At 5ac7ef66, Ubuntu and Windows verify jobs successful; full npm test including IndexedDB, lint, typecheck, Windows native/DocuTrack/Edge/launcher smokes and demo packaging. Windows 24/24 steps green; pinned fixture render reported 129/129 ms first/repeat by Hydrogen. |
| [Native observer check 47530726001](https://github.com/1456319/Sig-Assist/actions/runs/47530726001) | desktop job successful at 9151876 (identical native code/fixtures to approved revision): pinned render 162/124 ms, root and owned modal PNG success, all six rejection cases including FOCUS. The recorder-browser job failed checked-in build-identity verification; it is NOT an overall green workflow. |
| Neon Section 6 closure matrix | Four findings and priorities 1–3 closed in the stated scope: native WinForms wizard/product fixtures, conservative popup hold documentation, denial recognition, held-page fidelity, capture CI wiring and 34 review-only classes. |

Joint agreement seals Stage 3 **only** for passive/synthetic code and Windows CI at the approved revision. This permits Stage 4 evidence collection and planning in isolated non-production environments. It does not approve actual WPF/DevExpress control mappings, site clinical policy, automated advancement, or package distribution. Subsequent source changes need their own verification.

## Four open external gates (all required; no implied approval)

1. **Interactive owned capture.** Isolated interactive non-production Windows/Citrix desktop at 96 DPI: `node scripts/smoke-fullauto-owned-capture.mjs --require-interactive`. Require positive root AND owned modal capture, non-overlapping focus blocker with exact FOCUS rejection, all unsafe cases rejected. CI non-interactive results do not replace this gate. Standalone helper remains disconnected from browser bridge; no patient windows.
2. **Actual non-production FrameworkLTC UIA evidence.** Collect exact AutomationId, ancestry, pattern/state/visibility/read-back evidence for Cycle Fill, Unit Dose, Type=PRN, Refills, Total Qty Written, Dispensed Date and Stop/DC Date. Characterize WPF AutomationProperties.Name and nested AccessText, queue inversion and denial, plus actual owned tooltip/dropdown class, Win32 extended styles, ownership and modality (WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, tooltips_class32, DevExpress LookUpEdit). No blind exemption or write-selector approval.
3. **Site policy.** Qualified site reviewer confirms authoritative cutoff and time source, timezone/DST/weekend/holiday and before/at/after behavior across morning, evening, sweeper, next_day_morning, next_day_sweeper, sticky frmMainMenu.ERxBatch / ERxBatchIfInList handling, future titration omitted flags and DC timing, Normal Saline exception, and other class overlaps. Unknown policy stays held. No clinical defaults or decisions inferred.
4. **Portable parity.** Authorized separate rebuild of windows-demo BUILD.json and Sig-Assist-Windows-Demo.zip for current source, passing build-identity.mjs and package verification; confirm recorder-browser green before promotion. CI-generated package is not proof checked-in ZIP is current. This documentation commit does not rebuild or distribute the ZIP.

Use the [Stage 4 Day-1 workstation collection kit](../docs/STAGE-4-WORKSTATION-COLLECTION-KIT.md) and [missing-information tracker](../docs/FULLAUTO-MISSING-INFO.md). No production clicks, writes, save, submit, refusal, disposition, patient capture, FWDirect or unrestricted evidence sharing. Any unresolved item remains explicitly open.
