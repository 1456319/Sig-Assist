# Local SIG refinement dataset

The collector is designed for incremental collection toward10,000–50,000+ source/processed SIG examples. It stores observations individually in a separate local IndexedDB database, not in the queue, diagnostic outbox, or localStorage. No dataset text is uploaded automatically. SIG text and optional comments may contain sensitive information; local collection is not automatic deidentification.

## Collection

The **SIG dataset** controls are available beneath the app header. Incoming queue sources collect automatically while collection is enabled; known demo rows are skipped. Successful reviewed copies and exact read-back transfers record their own stages with the source, drug/strength context, generated and presented suggestions, final text and applied exclusion policy. Copying or transferring does not establish that Framework saved a prescription.

Workbench reviewed copies collect their manual source/context as well, including split parts. The same final-SIG confirmation section is available there after processing; it accepts an actual Framework correction without treating an earlier clipboard copy as a prescription save.

To include orders processed entirely in Framework, start the localhost connector in the same Windows/Citrix session, choose the entry window once through Find E-Rx, then choose **Start passive Framework SIG collection**. The collector polls every five seconds after each request finishes, without active Detect, scrolling, recovery, selection or writes. It accepts only a unique PON and semantically labeled SIG in one visible entry view, rereads the PON around the SIG, and refuses ambiguous/incomplete reads. A unique PON can suggest a source in the loaded queue or Iguana. Source lookup checks the full seven-day window before returning a candidate. A candidate still requires independent confirmation of patient, facility, revision and split.

This produces **framework_observed** records. Field observations save immediately. Slow Iguana lookup runs separately and can enrich only the latest observation while its field and queue context remain current. Previously saved observations survive discarded lookups. Candidate orders are never cached for reuse under the same PON. A source revision triggers a new candidate observation even if the visible SIG stays identical. Polling can miss short-lived edits, and the snapshot has no split identifier.

New passive records carry `sourceMatch`. `pon_candidate` identifies a possible source requiring confirmation. `unpaired` identifies an observation with unavailable or ambiguous source evidence. Exports label older passive rows lacking this field `legacy_unverified`, while preserving the stored rows. Already downloaded batches may lack the field and require the same treatment. Use these labels when selecting examples for evaluation. The collector preserves local salted identity hashing for every label.

After Framework finishes saving, open the selected order's **Finished in Framework?** section. Correct the actual final SIG if it changed there, optionally answer Yes/No and comment, then choose **Saved in Framework — record final SIG**. This labels a **technician_confirmed** example. The technician remains the source of that completion claim. It does not process or refuse an order. Controlled-order examples are observation data only; no controlled-substance processing is automated.

## Data and export

Every record identifies its capture stage, source kind, application version and full build ID. Original source prose, the drug/strength context, default SIG template, generated draft, presented suggestion and human final remain distinct. Reviewed examples retain stable finding categories/titles rather than identity-bearing finding IDs. Patient/facility names and plaintext PON/order identities are not copied into structured dataset fields; local identity inputs are salted hashes. Clinical prose itself is retained verbatim and may still identify someone. Repeated exclusion snapshots are stored once and referenced by policy ID.

Identical complete observations deduplicate across page reloads, while changed final SIGs, comments, ratings, source/context or exclusion policies are retained. Observation counts are not unique-order counts or a translator success rate. Use technician-confirmed pairs for accepted-output evaluation; sources alone and passive observations belong to separate evaluation cohorts.

Choose **Download next 1,000 samples** to export bounded JSONL batches. Each batch includes metadata and the exclusion policy records it references. The export position is saved in IndexedDB and resumes across sessions; new rows remain available after earlier exports. No export deletes stored records. A download request cannot prove that the browser saved the file: check the download before closing. **Reset export position** durably returns to the beginning for downloading earlier batches again. A failed position write leaves the previous position intact and reports an error; retrying may download the same batch again.

Keep the same browser and localhost address while collecting. A different origin, clearing browser data, browser storage eviction or workstation disk failure can make local data unavailable. Export batches regularly. Clearing the order queue does not delete the separate dataset. On a failed write, the UI does not report success: samples remain pending for retry or emergency download, and the final-text/comment form remains intact. Keep the page open until pending samples are saved or downloaded.

## First workstation check

Use a few dummy orders first. Verify the original text, actual Framework SIG, stage and exported JSONL agree; include a manual Framework edit and an order processed without using Detect again. Check that ambiguous/hidden/unreadable screens show an unavailable status instead of an unrelated SIG. Then expand collection incrementally. Collecting a large number of unlabeled drafts alone will not establish correct translations.

## Automatic recorder input (v0.1.15)

Starting automatic recording also feeds saved Framework field observations into
the local dataset without a second collector button. Source/message, editable
order, draft, linked, default and structured SIG roles retain separate provenance.
The sample records session/frame, view, role, observation time, directions mode
and readable non-SIG order fields. PON equality alone does not verify source
identity, an observed draft does not establish an actual save, and these samples
remain unpaired and unrated. The dedicated five-second dataset reader pauses
while the recorder is active. Pausing dataset collection does not stop the
connector's local recording. Native capture gaps and browser replay gaps are
reported separately; review the local recording files alongside dataset exports.

## Offline batch replay

From a source checkout with dependencies installed, run:

```sh
npm run dataset:replay -- --out ../private/replay.jsonl ../private/sig-dataset-1-1000.jsonl
```

Supply additional batch filenames to combine incremental or overlapping exports.
Omit `--out` for aggregate console results only. The explicit output file retains
clinical text and must stay outside Git and external audit labs. Existing output
files are never overwritten. The command uses the current clinical engine without
starting the app, opening a listener, uploading data or changing collector storage.

The reader separates batch headers, saved exclusion policies and observations;
accepts UTF-8 BOM/CRLF; detects truncated, malformed and unordered batches; and
deduplicates overlapping observations by their opaque dedup keys. Sequence
numbers from independent browser databases do not imply identical samples.
Missing/conflicting policies or conflicting observations are reported rather
than replayed with a guessed policy. Any parse issue or translator exception
returns a nonzero exit status; inspect issues before using partial results.
Use complete regular batch exports, not the distinct emergency unsaved format.

Counts describe observations, distinct drug/prose pairs and finding categories,
not translation accuracy. Passive Framework observations remain a separate skipped
cohort. Literal comparisons require an explicitly accepted technician confirmation,
a matching source sample/revision/drug/prose, and a current single-part result.
Split-card finals, unpaired finals and unrated examples are not whole-order
answers. Even eligible literal agreement is a formatting check, not a clinical
correctness determination. Original input/context and final text stay distinct.
Only the latest confirmation per salted sample/revision can be compared; earlier
confirmations remain in history. Collector sequence determines that order, so
reversed downloads or a workstation clock change cannot restore an older answer.
A newer rejection or unrated confirmation also supersedes an older acceptance.

## Ordinary preview observations (v0.1.29)

Automatic recording can read one visible, owned `Expanded Sig Text` dialog when
its provider exposes one unambiguous message text. This is the ordinary preview
branch established by the installer, not the separate structured preview. No
preview is opened or dismissed by the recorder. Unsupported/ambiguous layouts
retain an unavailable reason; the recorder never concatenates arbitrary labels.

Preview text has the `ordinary_preview` role, its own frame-local identity and
`unpaired` provenance. It does not inherit the underlying PON's sample group,
drug, source, draft, final or acceptance. A stale preview surviving an order
change does not create another preview sample. Changed/reopened previews can
produce new observations; repeated unchanged polls do not. The local recording
retains the separate preview and the recording panel counts changed, saved
unpaired previews. These observations are skipped by accepted-final replay.
Actual workstation/provider support still needs verification with dummy orders.
