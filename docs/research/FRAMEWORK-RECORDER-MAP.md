# FrameworkLTC E-Rx recorder map

Use FrameworkLTC 3.3.363 installer evidence from [`eval-merged-prs-with-installers` at `54492b1d`](https://github.com/1456319/Sig-Assist/tree/54492b1d148ae844aa6442c98480e029ba3a57de/installers)
to map the visible workflow to Sig-Assist's existing recorder. The runtime
baseline is `Prototype-FullAuto` at `834b9bc`. The installer establishes
candidate controls and behavior. Installed DevExpress accessibility behavior
still needs workstation evidence.

| Technician step | Installer evidence | What the recorder needs to preserve |
| --- | --- | --- |
| Select a queue folder and open a message | `CurrentFolder` displays `CurrentFolder.Display`. `MessageTypeTextbox` shows `MessageTypeDisplay`. Both SCRIPT NewRx and an HL7 path display “New Prescription Request.” [Queue controls](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueView.xaml#L21-L37) · [Folder selector](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueView.xaml#L110-L130) · [SCRIPT](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueViewModel.cs#L509-L524) · [HL7](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueViewModel.cs#L620-L624) | Record folder and displayed message type from the current queue scope. Require independent source evidence for SCRIPT NewRx. Keep changes when the view and PON stay the same. |
| Review and choose the dispensing product | `DoProductSelection` follows the patient step. The wizard has product and substitution views. Directions shows the selected NDC or compound ID and drug. [Dispatch](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueViewModel.cs#L849-L874) · [Wizard views](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueWizardView.xaml#L115-L205) · [Selected drug](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsViewModel.cs#L521-L531) | Preserve the incoming and selected roles separately. Record visible candidate counts or selection only where the provider exposes them with verified scope. Show substitution and navigation boundaries, including Back. |
| Choose directions, edit a split, append default or pick a batch | Directions has distinct message, linked, default, structured and editable SIG controls. `AppendDefaultButton` invokes `AppendDefaultCommand`, which adds default directions to the active split. `NewBatchLookupEdit` binds the selected batch. [Controls](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsView.xaml#L443-L479) · [Append behavior](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsViewModel.cs#L291-L303) | Keep the action and the next stable field observation separately. Record the active part only when established. Distinguish existing-batch selection from creating a new batch. |
| Preview, encounter a hold or leave the wizard | Ordinary Preview Sig opens an OK message box titled “Expanded Sig Text”. The alternate path opens `StructuredSigModalView`. Directions validation may stop navigation. Wizard close has a separate saved-order check. [Preview branches](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsViewModel.cs#L259-L289) · [Validation](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueDirectionsViewModel.cs#L434-L459) · [Wizard close](https://github.com/1456319/Sig-Assist/blob/54492b1d148ae844aa6442c98480e029ba3a57de/installers/ERxWorkQueueWizardViewModel.cs#L353-L375) | Record visible modal transitions and the observed outcome. Preserve button invocation, a successful field read-back and verified prescription completion as separate evidence. An ordinary preview remains unpaired until identity can be proved. |

## First recorder changes

1. **Keep queue context changes.** A synthetic same-PON queue snapshot changed
   from Inbound/NewRx to Change/ChangeRx. Both snapshots reached
   `normalizeWorkflowSnapshot`, and the recorder persisted only the first
   one. The [publish condition](../../scripts/framework-observer.mjs)
   ignores changes in normalized queue folder and message type. Track both
   through the existing journal and export. Add current-folder and
   displayed-type reads from the installer-backed controls after Windows
   fixture validation. Use the read result or an explicit unavailable state.
2. **Keep Append Default recognizable.** The native listener and
   `nativeObservationEvent` currently reduce the action to `button`.
   Carry the verified identifier through both allowlists and record any
   subsequent SIG change as a separate observation. Unknown labels should
   continue to collapse to the generic action.
3. **Preserve short-lived transitions.** The recorder coalesces generic
   change notifications before taking a snapshot. Prototype bounded,
   owner-scoped notices for short-lived modal open/close transitions using
   the existing event channel. Record the transition even if no readable
   snapshot survives. Keep background reads below foreground actions and
   report missing frames. Validate any finer modal identity with fixtures.

Acceptance starts with a synthetic queue transition with unchanged PON and
fields, Append Default followed by a stable SIG edit, an unknown control
label, and a transient owned modal. Readable values are confined to the
existing opt-in private recording. The shareable export uses approved labels,
change flags and session-local aliases. The existing recorder's baseline suites
passed on Linux (71 tests). The queue-transition and Append Default gaps were
reproduced separately with synthetic input. Real installed UI and new runtime
behavior remain unverified.
