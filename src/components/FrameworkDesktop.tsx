import { desktopSummary, downloadSummary } from '../lib/diagnostics/shareable';
import { receivedTimeFallbackHold } from '../../scripts/framework-erx-context.mjs';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { downloadDesktopDiagnostics, frameworkDesktop, rxEntryFields, type FrameworkDetection, type RxEntryField } from '../lib/frameworkDesktop';
import { reviewButtonClass, reviewInputClass } from './SigReviewPanel';

export function FrameworkDetect({
  disabled,
  onStart,
  onDetected,
  onAutoFailure,
  onDiagnosticScan,
  onExportAllLogs,
  onDesktopBusyChange,
  desktopAbortRef,
  phaseOneStatus,
}: {
  disabled: boolean;
  onStart: (isPhaseOne: boolean) => void;
  onDetected: (result: FrameworkDetection, options?: { autoProcess: boolean }) => void;
  onAutoFailure?: () => void;
  onDiagnosticScan?: (automatic: boolean, evidence: unknown) => void;
  onExportAllLogs?: () => void;
  onDesktopBusyChange?: (busy: boolean) => void;
  desktopAbortRef?: { current?: AbortController };
  phaseOneStatus?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Open the E-Rx in Framework, then detect it here.');
  const [evidence, setEvidence] = useState<unknown>();
  const [found, setFound] = useState<FrameworkDetection>();
  const [positionReview, setPositionReview] = useState(false);
  const localAbort = useRef<AbortController>();
  const detectGeneration = useRef(0);

  useEffect(() => () => { localAbort.current?.abort(); }, []);

  async function detect(mode: 'detect' | 'inspect' | 'choose' | 'auto' = 'detect') {
    if (localAbort.current || disabled) return;
    const inspect = mode === 'inspect';
    const chooseWindow = mode === 'choose';
    const isPhaseOne = mode === 'auto';
    const controller = new AbortController();
    localAbort.current = controller;
    if (desktopAbortRef) desktopAbortRef.current = controller;
    const generation = ++detectGeneration.current;
    setBusy(true); onDesktopBusyChange?.(true);
    setEvidence(undefined); setFound(undefined);
    if (!inspect) onStart(isPhaseOne);
    setStatus(isPhaseOne
      ? 'Full Auto is locating the Framework Work Queue and reading the open order… Use Stop intake to cancel.'
      : chooseWindow
        ? 'Click inside the Framework window you use for E-Rx entry within 8 seconds, then keep it in front until reading finishes. Sig-Assist will remember that window.'
        : 'Reading the E-Rx entry window… Framework may come forward if its grid needs a direct accessibility read.');
    try {
      const payload = inspect
        ? {}
        : isPhaseOne
          ? { positionReview: false, autoWindow: true, processOnce: true }
          : { positionReview, ...(chooseWindow ? { chooseWindow: true } : {}) };
      const result = await frameworkDesktop(inspect ? 'inspect' : 'detect', payload, controller.signal);
      if (controller.signal.aborted || generation !== detectGeneration.current) {
        setStatus('Stopped');
        return;
      }
      setEvidence(result.diagnostics);
      onDiagnosticScan?.(isPhaseOne, result.diagnostics);
      if (!result.ok) { if (isPhaseOne) onAutoFailure?.(); setStatus(result.error || 'Framework could not be detected.'); return; }
      if (inspect) { downloadSummary(desktopSummary(result.diagnostics)); setStatus('Desktop summary saved without order text or identifiers.'); }
      else {
        setFound(result);
        if (isPhaseOne) onDetected(result, { autoProcess: true });
        else onDetected(result);
        const instances = result.entryWindow ? 'Using the remembered Framework entry window. ' : result.instances === undefined ? '' : `${result.instances} Framework instance${result.instances === 1 ? '' : 's'}; ${result.openErxWindows ?? 0} open E-Rx window${result.openErxWindows === 1 ? '' : 's'}. `;
        const fallbackHold = receivedTimeFallbackHold(result.erxContext);
        let message = 'No open E-Rx with a readable PON was found. Open the E-Rx wizard and detect again, or use the search below.';
        if (result.pon) {
          message = `Detected PON ${result.pon}. Checking Iguana for the matching E-Rx.`;
        } else if (result.pons?.length) {
          message = `${result.pons.length} PONs detected. Choose which one to find; sending remains available after review.`;
        } else if (fallbackHold) {
          message = fallbackHold;
        } else if (result.openErxWindows && result.erxContext?.messageReceived) {
          const { messageReceived, facilityCode } = result.erxContext;
          message = `The open E-Rx was found, but Framework hid its grid cells. Searching Iguana around Received ${messageReceived}${facilityCode ? ` (${facilityCode})` : ''} instead. Choose the matching E-Rx below, or use Choose entry window for a full PON read.`;
        } else if (result.openErxWindows) {
          message = 'The open E-Rx was found, but its PON could not be read. Export desktop diagnostics or use the search below; sending remains available after review.';
        }
        setStatus(isPhaseOne ? '' : instances + message);
      }
    } catch (error) {
      if (controller.signal.aborted || generation !== detectGeneration.current) {
        setStatus('Stopped');
        return;
      }
      if (isPhaseOne) onAutoFailure?.();
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      if (localAbort.current === controller) localAbort.current = undefined;
      if (desktopAbortRef?.current === controller) desktopAbortRef.current = undefined;
      if (generation === detectGeneration.current) {
        setBusy(false); onDesktopBusyChange?.(false);
      }
    }
  }
  return <div className="rounded-md border border-primary/40 p-3 space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={`${reviewButtonClass} bg-primary text-primary-foreground`} disabled={disabled || busy} onClick={() => void detect()}>Detect open E-Rx</button>
      <button type="button" className={reviewButtonClass} disabled={disabled || busy} onClick={() => void detect('auto')}>Full Auto</button>
      {onExportAllLogs && <button type="button" className={reviewButtonClass}
        title="Download one redacted Full Auto report from this session. No additional desktop scan."
        onClick={onExportAllLogs}>Export all logs</button>}
      <button type="button" className={reviewButtonClass} disabled={disabled || busy} onClick={() => void detect('choose')}>Choose entry window</button>
      <span className="text-xs text-muted-foreground">Windows desktop integration · pilot</span>
    </div>
    <p className="text-xs text-muted-foreground">Full Auto checks one open NewRx and invokes Process Request once if eligible. This build stops at the next screen. Detect and Choose only read.</p>
    {status && <p className="text-sm" role="status">{status}</p>}
    {!!phaseOneStatus && <p className="text-sm font-medium rounded-md border border-primary/40 bg-primary/5 p-2" role="status">{phaseOneStatus}</p>}
    {!!evidence && !found?.pon && <button type="button" className={reviewButtonClass} disabled={busy} onClick={() => downloadSummary(desktopSummary(evidence))}>Download PON detection report</button>}
    {found?.entryWindow && <p className="text-xs text-muted-foreground">Entry window: {found.entryWindow.title}. Other Framework windows are ignored.</p>}
    {found?.viewportStatus && <p className="text-sm" role="status">{found.viewportStatus}</p>}
    {found?.warnings?.filter(warning => !warning.startsWith('Multiple PONs') && !(found?.erxContext?.messageReceived && !receivedTimeFallbackHold(found.erxContext) && !found?.pon && !found?.pons?.length && (warning.startsWith('The PON could not be read from an open E-Rx detail grid') || warning.startsWith('The entry window was found, but Framework is not exposing its E-Rx cells')))).map(warning => <p key={warning} role="status" className="text-sm text-amber-600 dark:text-amber-400">{warning}</p>)}
    {(found?.pons?.length ?? 0) > 1 && <div role="alert" className="text-sm text-amber-600 dark:text-amber-400 space-y-2"><p>Multiple PONs detected. Check the intended order.</p><div className="flex flex-wrap gap-2">{found!.pons!.map(pon => <button type="button" className={reviewButtonClass} key={pon} disabled={disabled || busy} onClick={() => onDetected({ ...found!, pon })}>Find PON {pon}</button>)}</div></div>}
    <details><summary className="text-xs cursor-pointer">Framework detection help</summary>
      <p className="text-xs text-muted-foreground my-2">Run the connector inside the same Windows/Citrix session as Framework. On the first detection, bring your E-Rx entry window forward before returning here. Sig-Assist remembers the first entry window it finds while the connector stays open. Subsequent detections and diagnostics read only that window, even when other Framework instances have E-Rxs open. Choose entry window lets you select or switch it explicitly. Detection stops at the PON; Iguana supplies the directions and administration times. If the PON cannot be read, export desktop diagnostics. The default export contains control categories and counts only.</p>
      <label className="flex gap-2 text-xs my-2"><input type="checkbox" checked={positionReview} disabled={disabled || busy} onChange={event => setPositionReview(event.target.checked)} />Also position Framework at the SIG/admin-times section (slower). It looks for RxFill Indicator / All Fill Statuses, otherwise leaves the details at the bottom.</label>
      <button type="button" className={reviewButtonClass} disabled={disabled || busy} onClick={() => void detect('inspect')}>Export desktop diagnostics</button>
      {!!evidence && <details className="mt-2 text-xs">
        <summary className="cursor-pointer">Private desktop export (contains patient data)</summary>
        <button type="button" className={reviewButtonClass} onClick={() => downloadDesktopDiagnostics(evidence)}>Save private copy of last desktop scan</button>
      </details>}
    </details>
  </div>;
}

export function AdministrationTimes({ times }: { times: string[] }) {
  const text = times.join(', ');
  return <aside aria-label="Incoming E-Rx administration times" className="rounded-lg border-2 border-primary/50 bg-primary/5 p-4 space-y-2">
    <h4 className="font-semibold">E-Rx administration times</h4>
    <p className="text-xl font-mono font-semibold whitespace-pre-wrap">{text || 'Not supplied in the E-Rx'}</p>
    <p className="text-xs text-muted-foreground">{text ? 'Exact incoming schedule. Compare it with Framework’s administration schedule when reviewing the SIG.' : 'No administration time was supplied in the structured E-Rx fields. Check the original directions; no time has been inferred.'}</p>
    {!!text && <button type="button" className={reviewButtonClass} onClick={async () => {
      try { await navigator.clipboard.writeText(text); toast.success('Incoming administration times copied.'); }
      catch { toast.error('Clipboard unavailable. Select the displayed times and copy them manually.'); }
    }}>Copy incoming times</button>}
  </aside>;
}

function RxEntryTransfer({ pon, blocked, canLive, suggestedValues }: { pon: string; blocked?: string; canLive: boolean; suggestedValues?: Partial<Record<RxEntryField, string>> }) {
  const [entry, setEntry] = useState<FrameworkDetection>();
  const [values, setValues] = useState<Partial<Record<RxEntryField, string>>>({});
  const hasSuggested = !!suggestedValues && Object.values(suggestedValues).some(value => value?.trim());
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const ready = entry?.draftReady === true && !!entry.token && entry.pon === pon;
  const hasValues = Object.values(values).some(value => value?.trim());

  async function read() {
    setBusy(true); setApproved(false); setEntry(undefined); setStatus('Reading the active Rx Entry draft…');
    try {
      const result = await frameworkDesktop('entry-fields');
      if (!result.ok) { setStatus(result.error || 'The Rx Entry window could not be read.'); return; }
      setEntry(result);
      setStatus(result.pon && result.pon !== pon ? 'The active Rx Entry PON differs from this order.'
        : result.draftReady ? 'Enter only the values you want to replace.'
          : 'The helper needs the PON, patient ID and an identified editable field in the same Rx Entry view.');
    } catch (error) { setStatus(String(error)); }
    finally { setBusy(false); }
  }
  async function fill() {
    if (busy || blocked || !approved || !ready || !hasValues) return;
    if (!entry?.expiresAt || entry.expiresAt < Date.now()) {
      setEntry(undefined); setApproved(false); setStatus('The draft reading expired. Read the Rx Entry fields again.'); return;
    }
    const changes = Object.fromEntries(rxEntryFields.flatMap(([field]) =>
      entry.fields?.[field] && values[field]?.trim() ? [[field, values[field]!.trim()]] : []));
    if (!Object.keys(changes).length) return;
    setBusy(true); setApproved(false); setEntry(undefined); setStatus('Entering the reviewed values…');
    try {
      const result = await frameworkDesktop('fill', { token: entry.token, pon, values: changes, approved: true, matched: true });
      if (result.ok && result.verified) {
        setValues({});
        setStatus('Selected fields entered and read back. Review the draft in Framework before saving.');
      } else {
        const completed = rxEntryFields.filter(([field]) => result.completed?.includes(field)).map(([, label]) => label);
        setStatus([result.error || 'Draft entry could not be verified.', completed.length ? `Read back before stopping: ${completed.join(', ')}.` : '',
          completed.length || result.uncertain ? 'Inspect the full Framework draft before retrying.' : ''].filter(Boolean).join(' '));
      }
    } catch (error) { setStatus(`${String(error)} Inspect Framework before retrying; the result is unknown.`); }
    finally { setBusy(false); }
  }
  return <details className="space-y-2">
    <summary className="cursor-pointer text-sm">Fill Rx Entry fields</summary>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={reviewButtonClass} disabled={!canLive || busy} onClick={() => void read()}>Read Rx Entry fields</button>
      {ready && hasSuggested && <button type="button" className={reviewButtonClass} disabled={busy} onClick={() => {
        setValues(previous => ({ ...previous, ...Object.fromEntries(rxEntryFields.flatMap(([field]) => entry?.fields?.[field] && suggestedValues?.[field]?.trim() ? [[field, suggestedValues[field]!.trim()]] : [])) }));
        setApproved(false);
        setStatus('Loaded incoming E-Rx values for review. Verify each field against Framework before filling.');
      }}>Load incoming E-Rx values</button>}
    </div>
    {entry && rxEntryFields.map(([field, label]) => {
      const target = entry.fields?.[field];
      return target ? <label className="block text-sm" key={field}>{label}
        <span className="ml-2 text-xs text-muted-foreground">Current: {target.currentValue || '(empty)'}</span>
        <input className={reviewInputClass} value={values[field] ?? ''} maxLength={32} disabled={!ready || busy}
          placeholder={field.endsWith('Date') ? 'MM/DD/YYYY or leave blank' : 'Leave blank to skip'} onChange={event => { setValues(previous => ({ ...previous, [field]: event.target.value })); setApproved(false); }} />
      </label> : <p key={field} className="text-xs text-muted-foreground">{label} could not be identified as an editable field.</p>;
    })}
    {ready && <>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={approved} disabled={busy || !!blocked || !hasValues}
        onChange={event => setApproved(event.target.checked)} />I matched the patient, drug and PON and reviewed these draft values in Framework’s format.</label>
      <button type="button" className={reviewButtonClass} disabled={busy || !!blocked || !approved || !hasValues} onClick={() => void fill()}>Fill reviewed Rx Entry fields</button>
    </>}
    {status && <p className="text-sm" role="status">{status}</p>}
  </details>;
}

export function FrameworkTransfer({ detected, pon, sig, blocked, parts = [], times, suggestedEntryValues, onDetected, onVerifiedSig }: {
  detected?: FrameworkDetection; pon: string; sig: string; blocked: string | undefined;
  parts?: { id: string; label: string; sig: string; blocked?: string }[]; times: string[];
  suggestedEntryValues?: Partial<Record<RxEntryField, string>>;
  onDetected: (result?: FrameworkDetection) => void;
  onVerifiedSig?: (sig: string, partId?: string) => void;
}) {
  const [matchedStamp, setMatchedStamp] = useState('');
  const [partId, setPartId] = useState('');
  const [timeEdit, setTimeEdit] = useState<{ context: string; value: string }>();
  const [approvedTimesStamp, setApprovedTimesStamp] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const part = parts.find(item => item.id === partId) ?? parts[0];
  const effectiveSig = part?.sig ?? sig;
  const context = JSON.stringify([pon, part?.id, effectiveSig, times]);
  const matchContext = JSON.stringify([pon, part?.id]);
  const matched = matchedStamp === matchContext;
  const timeDraft = timeEdit?.context === context ? timeEdit.value : part ? '' : times.join(', ');
  const timesStamp = JSON.stringify([context, timeDraft, detected?.token, detected?.fields?.times]);
  const timesApproved = approvedTimesStamp === timesStamp;
  const blockReason = part ? part.blocked : blocked;
  const canLive = ['http:', 'https:'].includes(location.protocol);
  const pons = detected?.pons ?? (detected?.pon ? [detected.pon] : []);
  const identityBlocked = !!detected?.token && (pons.length !== 1 || pons[0] !== pon);
  async function choose(field: 'sig' | 'times') {
    setBusy(true); setStatus(`Click directly inside Framework’s ${field === 'sig' ? 'SIG' : 'administration-times'} field within 8 seconds. This only identifies the field; come back here to send.`);
    try {
      const result = await frameworkDesktop('target', { field });
      if (!result.ok) { setStatus(result.error || 'The field could not be identified.'); return; }
      onDetected(result);
      toast.success('Destination identified. Check its current text, then send.');
    } catch (error) { setStatus(String(error)); }
    finally { setBusy(false); }
  }
  async function send(field: 'sig' | 'times') {
    if (busy || !matched || !!blockReason || identityBlocked || (field === 'times' && (!timesApproved || !timeDraft.trim()))) return;
    // A missing/expired mapping starts a read-only field selection. It does not
    // silently choose another window or write into the current global focus.
    if (!detected?.token || !detected.fields?.[field] || !detected.expiresAt || detected.expiresAt < Date.now()) { await choose(field); return; }
    setBusy(true); setStatus('Sending to the identified Framework field…');
    try {
      const result = await frameworkDesktop('send', { token: detected.token, pon, field, value: field === 'sig' ? effectiveSig : timeDraft, approved: true, matched });
      if (!result.ok || !result.verified) {
        onDetected(undefined);
        toast.error(`${result.error || 'Transfer could not be verified.'}${result.uncertain ? ' Inspect Framework before retrying.' : ''}`);
        return;
      }
      onDetected(result.next);
      if (field === 'sig') onVerifiedSig?.(effectiveSig, part?.id);
      toast.success(`${field === 'sig' ? 'SIG' : 'Administration times'} entered and read back. Verify Framework Preview Sig and schedule; the prescription has not been saved.`);
      for (const warning of result.warnings ?? []) toast.warning(warning);
      setStatus('Text entered and read back. Verify Framework Preview Sig and schedule before saving.');
    } catch (error) { onDetected(undefined); toast.error(`${String(error)} Inspect Framework before retrying; the result is unknown.`); }
    finally { setBusy(false); }
  }
  return <section aria-label="Send to Framework" className="rounded-lg border border-primary/40 p-3 space-y-3">
    <h4 className="font-semibold">Send to Framework</h4>
    {identityBlocked && <p role="alert" className="text-sm text-amber-600 dark:text-amber-400">Direct transfer requires one matching Framework PON. Detect the intended order or enter the reviewed text manually.</p>}
    {parts.length > 0 && <label className="block text-sm">Order part to send<select className={reviewInputClass} disabled={busy} value={part?.id ?? ''} onChange={event => { setPartId(event.target.value); setMatchedStamp(''); setApprovedTimesStamp(''); setTimeEdit(undefined); }}>{parts.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select><span className="block font-mono text-xs mt-1">{effectiveSig}</span></label>}
    <label className="flex gap-2 items-start text-sm"><input type="checkbox" role="switch" checked={matched} disabled={busy} onChange={event => setMatchedStamp(event.target.checked ? matchContext : '')} />I matched this patient, drug and PON with the intended Framework order and destination.</label>
    {detected?.fields?.sig && <p className="text-xs text-muted-foreground whitespace-pre-wrap">Destination: {detected.fields.sig.label || 'Technician-selected text field'} · Current Framework SIG: {detected.fields.sig.currentValue || '(empty)'}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={reviewButtonClass} disabled={!canLive || busy || !matched || !!blockReason || identityBlocked} onClick={() => void send('sig')}>Send approved SIG to Framework</button>
      <button type="button" className={reviewButtonClass} disabled={!canLive || busy} onClick={() => void choose('sig')}>Choose Framework SIG field</button>
    </div>
    {blockReason && <p className="text-xs text-muted-foreground">{blockReason}</p>}
    {!detected?.fields?.sig && <p className="text-xs text-muted-foreground">Sending is available after review. If the field is not identified automatically, choose it once by clicking inside Framework’s SIG field, then return here to send.</p>}
    <details><summary className="cursor-pointer text-sm">Transfer administration times</summary>
      <div className="space-y-2 mt-2">
        {detected?.fields?.times && <p className="text-xs">Current Framework times: {detected.fields.times.currentValue || '(empty)'}</p>}
        {part && <p className="text-xs">Enter the times for {part.label}.{times.length > 0 ? ` E-Rx order times for reference: ${times.join(', ')}.` : ''}</p>}
        <label className="block text-sm">Administration times to send<input className={reviewInputClass} value={timeDraft} disabled={busy} onChange={event => { setTimeEdit({ context, value: event.target.value }); setApprovedTimesStamp(''); }} /></label>
        <label className="flex gap-2 text-sm"><input type="checkbox" role="switch" checked={timesApproved} disabled={busy || !timeDraft.trim()} onChange={event => setApprovedTimesStamp(event.target.checked ? timesStamp : '')} />I checked these times against the E-Rx and Framework’s schedule format.</label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={reviewButtonClass} disabled={!canLive || busy || !matched || !!blockReason || identityBlocked || !timesApproved || !timeDraft.trim()} onClick={() => void send('times')}>Send approved times to Framework</button>
          <button type="button" className={reviewButtonClass} disabled={!canLive || busy} onClick={() => void choose('times')}>Choose Framework times field</button>
        </div>
        <p className="text-xs text-muted-foreground">Choose an editable times text field. Grid schedules may require entry in Framework.</p>
      </div>
    </details>
    <RxEntryTransfer key={context} pon={pon} blocked={blockReason} canLive={canLive} suggestedValues={suggestedEntryValues} />
    {!canLive && <p className="text-sm">Launch Start-Iguana-Connector.bat to send to Framework.</p>}
    <p className="text-xs text-muted-foreground">The technician decides which order receives the approved text. Transfer verifies the destination text; preview and save in Framework.</p>
    {!!status && <p className="text-sm" role="status">{status}</p>}
  </section>;
}
