# Detect open E-Rx in the Framework Rx Entry screen

The v0.1.43 workstation report showed a valid remembered Framework window with a complete scan of 1,036 controls. A visible `ErxRequestView` contained an `ERxGridView` with the two-column `ERxGrid`. The initial viewport exposed 32 rows. The helper recorded zero open E-Rx windows and skipped grid extraction because it only recognized the Work Queue views.

[Runtime and portable ZIP at 5168bdb](https://github.com/1456319/Sig-Assist/commit/5168bdbf3d99a21513ee1c75cd60bb8a801cb703)

## Recognition and review

- The Windows reader checks the visible request view, grid host, and named data grid together. It uses the existing PON recovery on that grid and keeps triage and sibling Rx Entry controls outside its scope. The Windows fixture exercises initial detection, a second read of the remembered window, and a grid under an unrelated host.
- An unambiguous current exact-PON NewRx can open directly for local SIG review. Starting another detection clears the previous review. A Received-time match still requires technician selection. Selecting a review does not approve or write the order.
- TTT starts with the Detect button and ends when the selected current order's translation is rendered. It includes any time spent choosing a candidate. In seven local UI runs with immediate synthetic desktop and Iguana responses, the median was 58 ms (54–198 ms). Native UI Automation and the site's Iguana response time are outside that measurement.

## Release and workstation verification

The branch previously offered v0.1.42 through its download manifest while its source reported v0.1.43. This release packages the page, bridge and helper together as v0.1.44, build `a65a48fb1845`. The publication workflow now targets both supported branches.

All 1,812 local tests passed, including the focused detection, lookup identity and Phase 1 suites. TypeScript passed, and the package check compared every ZIP entry with source. The native Windows grid suite passed for the MDI request pane, repeat lookup, the unrelated-grid control, and hidden layout recovery. The native desktop transfer and recorder checks also passed. [Windows grid verification](https://github.com/1456319/Sig-Assist/actions/runs/51497340671/job/159147293219) · [Native desktop checks](https://github.com/1456319/Sig-Assist/actions/runs/51497340563)

The remaining site check is to run the connector in the Framework session, detect two successive orders in the reported Rx Entry screen, and verify the reviewed translations and displayed TTT for each.
