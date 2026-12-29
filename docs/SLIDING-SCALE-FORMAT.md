# Site sliding-scale format, December 29, 2026

Keep the incoming directions unchanged in the review and discrepancy report. The generated SIG is an editable draft.

- Start with `CBS <frequency> SS`. SS supplies the injection and subcutaneous route. Order bands by glucose boundary, preserving comparison operators and inclusive bounds.
- Use `lower-upper=nU;next=...` in the site's compact entry field. Keep zero doses distinct from notification-only actions. Never assume a dose for an absent band. Flag gaps, overlaps and unverified actions.
- Omit diagnosis from the scale, including a separate primary diagnosis. Retain the schedule, course, dose limits, holds, rechecks, conditional calls, rescue actions and monitoring instructions.
- Preserve `CALL MD/NP` if it fits. Keep explicit final parameters such as `FOR FURTHER MEDICAL ORDERS`. A repeated numeric dose in a single cell can be consolidated only if it agrees. A caret never supplies a number.
- Keep an independently scheduled dose or second scale on its own card with its own timing. Confirm both regimens against the original. Ambiguous, alternative and sequential structured instructions still require review.
- Check the actual expanded label in Framework Preview Sig. The local estimate cannot establish what a specific printer or site dictionary will display. The compact site entry must not be presumed to be a suitable administration label.

## Character budget

The app uses a provisional **230-character** budget for sliding scales. The technician confirmed that a scale estimated here at 229 expanded characters fits on the label. Above the earlier 199-character estimate, check the preview. Other order types retain their own limits.

Two independently scheduled scales appear together with `**SPLIT**`. Each order has its own budget, editable draft and review. The technician may preview and apply shorter wording on an over-budget card without changing its companion.

For a shared regimen, including a fixed dose and its correction scale, measure both typed and estimated expanded text across the entered parts, including separators. Count each part once. Apply spacing and diagnosis rules before shortening `CALL MD/NP` to `CALL MD`, then try literal `S.S.` and `C.B.S.` only if necessary. Do not apply shortening concessions to an unparsed source. Preserve the entire draft if it still exceeds the budget. Copy and transfer require the edited group to fit and be reviewed again.

## Regression coverage

See [scale corrections](../tests/insulinScaleCorrections.test.ts), [integrity](../tests/slidingScaleIntegrity.test.ts), [review](../tests/siteScaleReview.test.tsx), [queue](../tests/siteScaleQueue.test.tsx) and [discrepancy exports](../tests/discrepancyCases.test.tsx). Keep private exports out of source control.
