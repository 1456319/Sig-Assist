# Framework desktop integration (pilot)

## Full Auto for the first screen

Open one NewRx in a Process or Sweep folder and click **Full Auto**. The connector brings the remembered Framework window forward or looks for a single visible window on first use. No checkbox or timed window click is required. If multiple windows make the target ambiguous, use **Choose entry window** once. It only reads.

Sig-Assist checks the PON, exact Iguana result and order eligibility. It verifies the foreground queue and source rows again before invoking **Process Request** once. A hold means no automatic retry. If the outcome is uncertain, inspect Framework before any further action. **Stop intake** cancels pending reads but cannot undo an invocation. The connector diagnostics record the phase and hold reason.

Starting with v0.1.56, translation findings appear with the editable SIG. They no longer prevent **Process Request** or block opening the draft after navigation. Intake still creates the draft. Confirm the directions and resolve findings before copying or sending. Full Auto never approves a draft. A cancellation, source mismatch, malformed order or unresolved Framework warning can still stop the first step.

The current boundary is the next verified wizard page. Later patient or product selection, sending drafts and final approval are still manual. A page change alone cannot verify the order. No automatic save or submission is implemented.

### Diagnosing a Phase 1 hold

Starting in v0.1.53, click **Export all logs** next to **Full Auto** while the queue page is still open. Save `sig-assist-summary-full-auto.json` before refreshing or leaving the page. The button uses data already in memory. It does not scan Framework, repeat a lookup or invoke Process Request.

The report includes the latest ten attempts with up to 32 selected events each, the available scan for each attempt, the latest manual scan, up to 80 desktop responses, and connector and trace summaries. `attemptCount` counts all attempts in this session. `olderAttemptsDropped` counts attempts outside that ten-scan history. Starting with v0.1.55, `earlierAttempts` retains up to 90 more event timelines without the scans. `attemptsWithoutHistory` counts attempts outside both lists. The trace includes up to 1,000 recent events. Elapsed times use the connector's ISO clock, with a maximum interval of seven days. For a longer session, use the connector history and the numbered attempts to check individual outcomes. A report with zero attempts cannot explain a hold from an earlier session. Review the file before sharing. Leave private exports, recordings and payload capture off for this check.

For `ROW_BINDING`, open the last attempt's `phase1.hold` event. Under `details`, check `queueRow` for the row and `cellColumn` for the label (`TITLE`) or contents (`VALUE`). `cellCheck` identifies where verification stopped. For example, `NAME_FORMAT` means the helper could not parse the cell coordinates from its name. `NAME_COORDINATES` means the parsed coordinates disagreed with the request. `ALL_MATCH` describes the visible identifiers only. It does not establish that the fresh indexed read returned the same cell.

Starting in v0.1.54, read the last `cellCheck` when the helper cannot verify grid ownership. Older builds grouped these stops under `CONTAINING_GRID`.

| Check | What stopped verification |
| --- | --- |
| `OWNER_READ` or `OWNER_ID` | Windows could not return the owner reference or its runtime identifier. |
| `OWNER_MISMATCH` | Windows returned a different owner. A matching label cannot override that conflict. |
| `OWNER_MISSING` | The owner was absent and the visible identifiers, cell state, span or coordinates could not support an independent check. |
| `OWNER_NESTED` | The path to the selected grid crossed another table or grid, or the helper could not exclude one. |
| `OWNER_RECHECK` | The selected grid or the second indexed read could not confirm the same cell. |

Starting in v0.1.55, a second grid identifier requires independent proof. The cell, both providers and the selected Work Queue page must lie on one UI Automation parent chain. For each of the three rows, the selected grid and the other provider must both return the same label and value elements at the same coordinates. The helper reads the selected grid again and requires consistent ownership across all six cells. Matching text is insufficient.

| Check | What stopped the second-provider check |
| --- | --- |
| `OWNER_STATE` | Through v0.1.56 this combined owner and cell failures. The older record cannot identify the individual property. |
| `OWNER_STATE_READ` or `CELL_STATE_READ` | Windows could not finish reading the provider or the indexed cell. |
| `OWNER_PROCESS` or `CELL_PROCESS` | The provider or cell belongs to a different process. |
| `OWNER_PROTECTED` or `CELL_PROTECTED` | The provider or cell is protected or belongs to triage. |
| `OWNER_IDENTITY` | The fresh viewport did not confirm all three identifiers. |
| `OWNER_DISABLED` or `CELL_DISABLED` | Windows reports that the provider or cell is disabled. |
| `OWNER_OFFSCREEN` or `CELL_OFFSCREEN` | Windows reports that the provider or cell is offscreen. |
| `OWNER_REFRESH` | A fresh indexed read failed or changed the cell, owner, coordinates or span. |
| `OWNER_PATH` | The helper could not place both providers on one verified path to the queue page. |
| `OWNER_SET` | The six cells did not consistently identify one provider in the same position. |
| `OWNER_PATTERN` or `OWNER_SHAPE` | The owner could not serve as a grid or its dimensions differed. |
| `OWNER_CELL` or `OWNER_REPEAT` | The two providers or the repeated read did not return the same cell with stable coordinates and ownership. |

In v0.1.57 a custom provider reporting an offscreen owner or cell can trigger one extra read of that same grid coordinate per request. The same cell and owner must become visible and enabled and pass all six checks. A persistent offscreen state still holds. This read does not invoke Process Request, switch windows or repeat the Iguana lookup.

For a disabled or offscreen hold, `ownerGrid` records whether Windows advertises the grid pattern (`YES` or `NO`). A missing value means the capability was unavailable or not checked. The path on a state hold is only a hint from walking the cell's parents. Neither hint authorizes an action.

Look in the same hold event for `ownerPath` and `ownerRole`. `OUTER` means the owner contains the selected grid. `INNER` means the owner lies between the grid and cell. `SELF`, `SEPARATE`, `EXTRA_GRID`, `NO_TARGET` and `NO_PAGE` describe rejected paths. The `ownerRole` category can identify `ERX_GRID_VIEW`, `ERX_GRID` or `ERX_TABLE_VIEW` if the provider supplies one of the known control IDs. Otherwise the report uses a general control type. Only fixed categories are exported. No provider name or runtime identifier is required.

When Windows omits the owner, the helper requires all three visible identifiers, an enabled visible single-cell result, the selected grid in its parent chain and a second matching indexed read. The helper still checks the actual labels and values, then verifies the window, queue and button again before invocation. There is no click retry.

If Full Auto reports `QUEUE_WARNING`, no automatic click was attempted at that check. A read-only Iguana lookup can still populate the review. The initial check distinguishes visible EPCS or HL7 warning fields, a dialog, an unexpected child window and a failed warning check. Even a blank warning field counts. The native helper recognizes the specific enabled Framework queue host and optional disabled background form. Other nested windows still block the action.

The separate **Capture import and diagnostics → Export connector diagnostics** option keeps only the latest automatic scan. A manual inspection leaves that scan intact. A new Full Auto attempt clears it. If acquisition fails before a scan returns, a hold may have no tree.

A `QUEUE_CHANGED` hold means the connector or helper could not verify the selection again before the click. The order may still be unchanged. Starting in v0.1.52, read the code in brackets in the status message or open the latest `phase1.hold` event in `sig-assist-summary-connector.json`.

| Field | What it records |
| --- | --- |
| `queueCheck` | The check that stopped the request. For example, `ROW_LOOKUP` means Framework could not retrieve an indexed cell, and `ROW_CONFLICT` means the indexed and visible reads disagreed. |
| `queueRow` | Which row was being checked, when available. `MESSAGE`, `SENDER` and `PON` identify row roles only. |
| `visibleIdentity` | Whether the fresh viewport already matched all three expected rows before individual cell reads. `NOT_CONFIRMED` can mean some rows were offscreen. Neither result authorizes a click. |

`IDENTITY_MISMATCH` concerns the running software. Close older Sig-Assist tabs and restart the connector from one extracted build. Check the version and build ID in that page before testing. An uncertain outcome (`CHECK_FRAMEWORK`) requires inspecting Framework before taking further action because a click might have occurred. Never use another attempt to determine whether a previous one succeeded.

## Manual workflow

1. Extract the complete current ZIP. Start `Start-Iguana-Connector.bat` **inside the same Windows/Citrix session as Framework**. A connector on a local PC cannot inspect fields inside a remote Citrix application.
2. Open the E-Rx in Framework and click **Detect open E-Rx**. Multiple Framework instances can remain open. On first use, bring the Framework window used for E-Rx entry forward before returning to Sig-Assist. Discovery searches frontmost-first and stops at the first entry wizard (or a legacy labelled PON). Sig-Assist remembers that top-level window while the connector stays open. Repeat detections and diagnostic reads address it directly and do not inspect the other Framework instances, even when an unrelated E-Rx is open there. Hidden wizard-page subtrees are also skipped. **Choose entry window** lets you select or switch the window explicitly: click it, then click inside the intended Framework window within eight seconds. The selected window title is displayed. If it closes, is replaced or is minimized, restore it or choose the entry window again; Sig-Assist does not automatically switch to another instance. It reads only as far as needed to find the entry window's PON, scrolling when necessary. Iguana then supplies the source SIG, administration times and other order details; reading them from the desktop is not required. The scan leaves the details where it stopped. Under detection help, the optional **Also position Framework at the SIG/admin-times section** setting scrolls to the bottom and then slowly up until the exact **RxFill Indicator / All Fill Statuses** pair is visible, falling back to the bottom if it cannot read that pair. This is off by default and does not gate lookup or sending. Keep the order open during detection. One exposed PON fills the search automatically. **Two or more PONs within the selected entry window show a warning and a choice of PON to find. Direct Send requires one exact matching PON in the destination order.** Choose the matching patient, drug and order from the results. If no PON is exposed, normal lookup still works.
3. Read the prominent **E-Rx administration times** panel beside the translation. These are exact incoming structured values. An absent time is not inferred. **Copy incoming times** is also available.
4. Correct the final SIG and check its review box. In **Send to Framework**, confirm the intended patient, drug, PON and destination. Click **Send approved SIG to Framework**. For split orders, choose the reviewed order part to send.
5. If the SIG field was not identified automatically, use **Choose Framework SIG field**. Click directly inside the SIG text box in Framework within eight seconds, then return to Sig-Assist. Selection only reads the field; check its displayed current text and click Send separately. Sending with an absent or expired target starts this same selection step.
6. The helper fills that exact field and reads back its text. Verify Framework Preview Sig, administration schedule, quantity and days' supply. **You save the prescription in Framework.** Manual transfer does not invoke save, submit, dispensing or queue processing.
7. **Transfer administration times** provides an editable times draft with separate technician approval. Choose a times text field in the same way if necessary. Grid/multi-row schedule editors need a screen-specific mapping or manual entry.

## When the details grid hides the PON

Detect tries the middle of each measured page before its edges. If the scrollbar advances but the grid keeps returning previously read rows, Detect probes the new page directly. The three consecutive misses limit and overall time budget still apply.

When the PON stays hidden and the selected E-Rx has an eligible Received time, Detect searches Iguana automatically.

1. Start with 15 minutes on either side of Received. A full response triggers a two-minute search on either side.
2. If that fills too, check ten seconds on each side, then one second if needed. Check the nearby time bands as well. Detect makes at most six requests including the first. It stops starting retries after 12 seconds of additional work or roughly 50 million characters of log payload. **Stop intake** discards the pending search.
3. Combine the results before checking for conflicts and cancellations. Overlapping copies of the same log count once. The list remains marked incomplete if the first request reached the limit. The original time range can contain unseen messages.

The server limit remains configurable under **Live connection settings** and defaults to 1,000 per request. Automatic retries apply to searches around Received, including **Widen time search**. Polling still pauses on a full page without advancing its cursor.

The closest Iguana log times appear first. An exact Facility ID from the detail grid can narrow the list. A code found in a PON or patient reference does not count. If no facility matches, results are marked **by time only**. Check the patient, facility, medication and order before choosing. Use the wider search when offered or enter the PON manually. **Show all saved** leaves the time search. A time match cannot authorize Send.

### Intake warnings

The count covers the entire last batch. It includes unmatched cancellation notices, messages the connector could not decode and other holds such as source conflicts. Multiple notices may concern one order. Verify the current order and cancellation status in Framework.

The general diagnostics bundle includes the build ID and limited numeric or boolean search and review fields. Use **Capture import and diagnostics → Export connector diagnostics** for the default summary. Keep detailed private exports in approved private storage. Payload capture is unnecessary for the counts.

## Technician authority

As requested, the technician decides which order receives the approved text. A missing, different or ambiguous detected PON blocks direct Send. If the destination cannot be verified after a write attempt, inspect Framework before retrying. Reviewed Copy remains available for manual entry. Missing accessible patient/facility/drug metadata does not prevent transfer. A changed destination's current contents may be replaced by the approved text; a warning reports that change. The application still requires review of the exact current SIG, respect for saved exclusions/cancellation/source revisions, and explicit destination confirmation.

Technical failures still need correction: a closed/replaced window, a removed control, an inaccessible/read-only field or a different Windows session cannot accept a transfer. These are not order-identity vetoes. The helper never sends keystrokes or pastes into an arbitrary focused window. A technician-selected field is bound by process start time, window and control runtime ID. An uncertain write/read-back result is reported without automatic retry or rollback.

## Installer findings and compatibility

The Framework 3.3.363 installer was inspected statically; no vendor application code was executed. Its integration assemblies contain `LoadScreen`, `OpenLiteralOrder` and `ProcessQueueMessage`. Those are inbound operations, not a verified selected-order notification or SIG setter. `Vb6ObjectProxy` is an internal bridge. This implementation does not call them.

The managed UI contains `ERxWorkQueueDirectionsView`, its `OrderSigTextBox` and `LinkedSigTextBox`, and `RxEntryView` / `PrescriptionTabDirectionsView`. These names do not establish a public integration contract or prove runtime accessibility. Order/linked-directions editors are not automatically treated as the prescription SIG destination.

The separate .NET Framework helper uses Microsoft's Windows UI Automation. It inspects only `FrameworkLTC` and `SoftWriters.FrameworkLtc` processes in the current session. PON detection accepts exact labels, labelled PON text and paired Title/Value detail rows. Compound identifiers containing colons are preserved verbatim, including suffixes and leading zeros, through lookup and approved transfer. Known `ERxWorkQueueWizardView` / `ERxWorkQueueView` controls identify the opened E-Rx; visibility is inherited through the control hierarchy so hidden pages cannot supply stale order data. The visible wizard's `ERxGrid` is read through `GridPattern.GetItem`, with a bounded retry for null cells and `VirtualizedItemPattern.Realize` when supported. Control-view snapshots are refreshed in bulk using UI Automation caching. Empty reads fall back to raw-view snapshots scoped to that same grid, including layout/cell peers omitted from control view. Each scroll settles before reading, with two additional 400ms retries when row text is temporarily unavailable. Grid cells are paired by row/column coordinates, not traversal order. If the provider advertises rows but exposes no children, indexed reads are retried in each viewport after scrolling; a null offscreen cell no longer prevents retrying it when visible. Recovery probes only the estimated visible range, waits 500ms and refreshes peers before retrying a missing cell, and stops after three consecutive failures. Indexed requests may themselves scroll the provider, including on a null result; the scanner restores the current scan page before point reads or advancing to the next page. It does not treat that implicit jump as successful page traversal. A further bounded fallback uses Windows UI Automation hit testing within the current grid bounds. It requests foreground activation of the selected window once, without clicking or typing. Only cells whose ancestor chain reaches that exact grid are accepted; another window or overlay cannot supply a PON. Bounds are refreshed per viewport to accommodate moves and resizes. If Windows denies activation, use Choose entry window and keep Framework in front until reading finishes.

Scanning stops as soon as a valid labelled PON is found in the selected entry window's grid. Unrelated windows no longer contribute PON candidates or warnings. Multiple PONs exposed within the selected entry window still generate a warning. A successful PON read is not reported as a failure merely because the remaining rows were intentionally skipped. The optional review positioning is separate from PON acquisition, defaults off, and never changes whether lookup or technician-approved sending is available. The starting scroll position is not restored at the end; only unintended movement during cell recovery is corrected so pages are not skipped. No queue rows are selected. Limits are 512 detail rows, 40 pages, a 22-second per-grid reading budget (26 seconds shared across grids) and up to 34 seconds including optional positioning. The detection/diagnostic helper timeout is 45 seconds; explicit entry-window selection allows 55 seconds including its eight-second countdown. The page allows 65 seconds including first-use compilation. Target selection and sending do not expand or scroll grids.

Automatic destination matching requires exactly one visible, enabled, writable Edit control labelled `SIG`, `Prescription SIG`, or `SIG code` within the open wizard when identified; times use `Administration times` or `Admin times`. The technician's explicit field selection still supports editable text controls in any Framework instance with other labels. Field selection reads only the window containing that focused field, and sending/read-back inspect only the saved destination window. Choosing a send destination does not change the remembered detection window; **Choose entry window** does. Clipboard contents, database rows and OCR are not used.

When the selected grid advertises rows but exposes no cells, detection automatically retries with temporary Windows accessibility support. DevExpress documents that it may discard automation peers unless the screen-reader parameter is active. Sig-Assist requests that parameter only for this empty-grid recovery, reacquires the visible detail grid inside the same entry window, requests grid focus when supported, and retries its normal reads. It does not start Narrator, persist a Windows setting, click a queue row or scan other Framework instances. A separate short-lived helper owns the temporary setting, preserves an already-enabled parameter, and restores a setting it enabled on completion, provider failure, reader-process exit or a 40-second lease limit. These Windows parameters affect the current desktop while active; restoration status is included in diagnostics. If the cells remain unavailable, close and reopen the **E-Rx detail screen in the same entry window**, then detect again. Choosing the same window cannot repair an empty provider. Download the PON detection report if it persists. See [the recovery notes](DESKTOP-RECOVERY-2026-10-04.md) for evidence and limitations.

**Actual Framework screen compatibility needs an on-site check.** Windows tests use synthetic controls to exercise detection, read-back, missing, mismatched and ambiguous PON blocks, edited destinations, read-only controls and explicit target selection. A separate five-process WPF fixture reproduces an open wizard, a triage queue, hidden stale pages, and an 80-row detail grid exposing only 30 rows at once, with its PON at row 67. It tests early stopping at the PON, optional review positioning, provider failures, and continued use of the remembered entry window when another E-Rx opens in a different instance. Diagnostics and sending must ignore that other instance too. Closed/replaced-window tests verify no automatic fallback; a separate native test exercises explicit entry-window selection. Tests cover blocking a direct send when multiple PONs are present within one window. A 106-row fixture reproduces null indexed cells and delayed rows available only through raw view; separate cases cover visible-only indexed access, cells materialized by point queries in normal/narrow windows, an unrelated same-process overlay, and an empty provider without invented PONs or success claims. Additional regressions cover a compound PON on row 113 of 114, compound labelled and inline values, delayed cells after indexed scrolling, and null-returning indexed requests that move a 139-row grid. A 95-row fixture starts readable, then discards cells in the same remembered entry window until accessibility support is active. It verifies repeated recovery, preservation of an unrelated instance, cleanup after provider failure, an already-enabled parameter, a permanently empty provider, and restoration when the reader process dies with its pipe still open. These tests do not establish compatibility with every Framework screen or verify its clinical effects. UI Automation is not a transactional vendor API; do not switch orders while sending.

## Diagnostics and setup

For a failed Detect, keep the raw report local. When coordinating a retest,
share only the build prefix, row counts, `ponFound` flag, `stopReason`,
`gridSweepRowsAttempted`, `staleGridPages` and whether the method includes `+ GridPattern`.
Omit all identifiers, row values, window text and screenshots.

The direct sweep counts each row once when its first `GetItem` starts,
including calls that throw. An attempt can still return null cells.
Viewport probes have separate counters. A provider advertising zero rows
cannot establish a complete read. Older builds including `8d593988` lack
the sweep counter and can include the method marker even if the deadline
or a zero row count prevented the first probe. Treat the marker alone as
evidence that the code reached the sweep block.

If detection or selection fails, keep the relevant Framework screen open and use **Framework detection help → Export desktop diagnostics**. The default summary contains visible control categories, local parent numbers, known warning markers and grid counts. **Download PON detection report** summarizes the last scan without reading the screen again.

For local troubleshooting only, **Private desktop export → Save private copy of last desktop scan** retains full detail. This private JSON captures process/window identity and accessible control IDs, parent IDs, depth, labels, types, inherited visibility, values and editability, with scan-limit/error flags. Schema version 7 records the selected top-level window, discovery/remembered/explicit selection mode, and the number of windows actually scanned. It also identifies open-wizard windows and includes detail-grid patterns, advertised row/column counts, initial and collected rows, PON-found/stop reason, null-cell and failure counts, read method, page count, completeness, and optional final review position. Per-viewport diagnostics record the read stage, control/raw/indexed/point method, retry number, elapsed time, scroll position, grid bounds, probe/rejection/null-cell counts, visible row indices, scan-limit flags and bounded control samples, including empty reads. The report also records whether a foreground request was accepted, indexed retry counts, scroll positions before/after a probe and after recovery, and each labelled PON candidate with its acceptance or rejection reason. Rejected point hits include their control shape when they belong to the selected process. The `accessibility` object records whether empty-cell recovery ran, the previous/active/restored screen-reader parameter, cleanup status, refreshed grid ID, focus result, errors and whether rows became readable. This distinguishes an intentionally incomplete PON-first scan from an accessibility provider that exposes no row text. Password controls are omitted. **The export can contain patient and order text.** It is not uploaded automatically. Keep the original on the workstation and describe the screen and intended field using generic labels.

The helper is compiled with Windows .NET Framework 4's `csc.exe` into the user's local application-data folder when first needed and cached by source hash. Node invokes it directly. No PowerShell, administrator installation or extra download is used. A missing compiler or an application-control block is reported explicitly. It does not disable or bypass application control; ordinary lookup/copy remains available.

The bridge remembers the entry window separately from field tokens, so the selection survives page reloads and token expiry while that connector process remains running. Its process ID, process start time, top-level native handle and runtime ID are validated before each direct read. A closed/replaced selection remains selected until the technician explicitly chooses another window; no unrelated instance is substituted. Window selectors come from the native helper and stay in server-owned session state. The page supplies only the request to choose a window, not a replacement selector.

The bridge holds short-lived opaque target tokens in memory. They expire after five minutes, are invalidated by a fresh detection/field selection and are consumed before sending. Successful read-back supplies a fresh token. The page cannot replace the saved process/control selectors. Local desktop endpoints require same-origin JSON and grant no cross-origin access.

Iguana access remains `GET /api_query` only. Desktop transfer is a separate local operation. `readOnly` in the legacy health response is explicitly scoped to the Iguana upstream.

Primary API references:
- https://learn.microsoft.com/en-us/dotnet/framework/ui-automation/obtaining-ui-automation-elements
- https://learn.microsoft.com/en-us/dotnet/framework/ui-automation/implementing-the-ui-automation-value-control-pattern
- https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.gridpattern.getitem
- https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.scrollpattern.setscrollpercent

- https://learn.microsoft.com/en-us/dotnet/framework/ui-automation/caching-in-ui-automation-clients
- https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.automationelement.fromhandle
- https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-gettopwindow
