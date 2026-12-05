import { useEffect, useRef, useState } from 'react';
import { runSyntheticAdvancement, type SyntheticFixture, type SyntheticSnapshot, type UnexpectedStateReport } from '../lib/fullAutoSynthetic';
import { gapExplanations, readGapArchive, saveGapRecord, mergeGapReports, isGapStorageKey, fetchGapState, invalidateGapCapture, diagnosticBuildId, sanitizeGapReport, postGapReport, captureLocalFixtureImage, type GapExplanation, type GapReport } from '../lib/fullAutoGap';
import { dryRunRoutes, dryRunClocks, dryRunPolicies, dryRunFaults, dryRunOrderClasses, dryRunPatientBranches, dryRunSubstitutions, dryRunBatchCases, runFixtureDryRun, dryRunHold, type DryRunInput, type DryRunTrace } from '../lib/fullAutoDryRun';
import { reviewButtonClass } from './SigReviewPanel';

const scenarios = [
  ['unmapped_screen', 'Unmapped screen'], ['unexpected_modal', 'Unexpected modal'],
  ['route_policy_unknown', 'Unknown cutoff rule'], ['write_uncertain', 'Uncertain write'],
  ['field_recalculated', 'Field recalculation'], ['focus_changed', 'Focus loss'],
] as const;
type Scenario = typeof scenarios[number][0];
function makeFixture(scenario: Scenario): SyntheticFixture {
  const snapshot: SyntheticSnapshot = {
    identity: 'fixture-only', page: scenario === 'unmapped_screen' ? 'unknown' : scenario === 'unexpected_modal' ? 'modal' : 'rx_entry',
    ownedVisible: true, focusVerified: scenario !== 'focus_changed', routePolicyKnown: scenario !== 'route_policy_unknown',
    fields: { quantity: scenario === 'field_recalculated' ? 'fixture-changed' : 'fixture-before' },
  };
  return { kind: 'synthetic-fixture', read: async () => ({ ...snapshot, fields: { ...snapshot.fields } }),
    captureLocal: (incidentId, signal) => captureLocalFixtureImage(incidentId, scenario, signal),
    write: async (role, value) => {
      snapshot.fields[role] = value;
      if (scenario === 'write_uncertain') throw new Error('Synthetic failure');
    } };
}

export function FullAutoIncidentPanel() {
  const [dryInput, setDryInput] = useState<DryRunInput>({ route: 'morning', clock: 'before', policy: 'unknown', fault: 'none', sequence: 'newrx', patientBranch: 'direct', substitution: 'none', expectedBatch: null, batchCase: 'matching', wizardButtons: 'inverted' });
  const [dryTrace, setDryTrace] = useState<DryRunTrace>();
  const [dryPending, setDryPending] = useState(false);
  const [scenario, setScenario] = useState<Scenario>('unmapped_screen');
  const [captureOptIn, setCaptureOptIn] = useState(false);
  const [pending, setPending] = useState<UnexpectedStateReport>();
  const [explanation, setExplanation] = useState<GapExplanation>('other_or_unsure');
  const [archive, setArchive] = useState<GapReport[]>(readGapArchive);
  const archiveRef = useRef(archive);
  const fallbackRef = useRef<GapReport[]>([]);
  const labRef = useRef<HTMLDetailsElement>(null);
  const refreshBusy = useRef(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const fixtureRef = useRef<SyntheticFixture>();
  const active = useRef(false);

  function updateArchive(...groups: GapReport[][]) {
    const next = mergeGapReports(fallbackRef.current, ...groups, readGapArchive());
    archiveRef.current = next;
    setArchive(next);
  }

  function archiveReport(report: GapReport): boolean {
    const saved = saveGapRecord(report);
    if (!saved) fallbackRef.current = mergeGapReports(fallbackRef.current, [report]);
    else fallbackRef.current = fallbackRef.current.filter(item => item.incidentId !== report.incidentId ||
      item.technicianOutcome !== 'dismissed' && report.technicianOutcome === 'dismissed');
    updateArchive([report]);
    return saved;
  }

  function persistInitial(report: GapReport): boolean {
    const saved = archiveReport(report);
    // Start the best-effort keepalive POST before waiting for a decision.
    // Never block the prompt on connector availability or overwrite a resolution.
    void postGapReport(report, true).then(canonical => {
      if (canonical?.incidentId === report.incidentId) {
        archiveReport(canonical);
        if (canonical.captureStatus === 'unavailable') setPending(previous => previous?.incidentId === canonical.incidentId && previous.captureStatus === 'captured_local'
          ? { ...previous, captureStatus: 'unavailable' } : previous);
      }
    });
    return saved;
  }

  async function refreshArchive() {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    const capturedBefore = new Set(mergeGapReports(archiveRef.current, readGapArchive())
      .filter(report => report.captureStatus === 'captured_local').map(report => report.incidentId));
    try {
      const state = await fetchGapState();
      if (!state) return; // Offline is not evidence that the connector lost an image.
      for (const report of state.reports) {
        if (!saveGapRecord(report)) fallbackRef.current = mergeGapReports(fallbackRef.current, [report]);
      }
      const missing = new Set(Array.from(capturedBefore).filter(id => !state.imageIds.includes(id)));
      const updated = mergeGapReports(archiveRef.current, state.reports, readGapArchive()).map(report => {
        if (!missing.has(report.incidentId) || report.captureStatus !== 'captured_local') return report;
        const unavailable = invalidateGapCapture(report);
        if (!readGapArchive().some(item => item.incidentId === report.incidentId && item.captureStatus === 'unavailable')) {
          fallbackRef.current = mergeGapReports(fallbackRef.current, [unavailable]);
        }
        return unavailable;
      });
      // Only reconcile captures that existed when this query began; a new
      // incident created while the request was in flight must not be downgraded.
      updateArchive(updated);
      setPending(previous => previous && missing.has(previous.incidentId) && previous.captureStatus === 'captured_local'
        ? { ...previous, captureStatus: 'unavailable' } : previous);
    } finally { refreshBusy.current = false; }
  }

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (!isGapStorageKey(event.key)) return;
      updateArchive();
      setPending(previous => previous?.captureStatus === 'captured_local' && archiveRef.current.some(item => item.incidentId === previous.incidentId && item.captureStatus === 'unavailable')
        ? { ...previous, captureStatus: 'unavailable' } : previous);
    };
    const onFocus = () => { if (labRef.current?.open || archiveRef.current.length) void refreshArchive(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(onFocus, 30000);
    onFocus();
    return () => { window.removeEventListener('storage', onStorage); window.removeEventListener('focus', onFocus); window.clearInterval(timer); };
  }, []);

  async function simulate() {
    if (active.current || pending) return;
    active.current = true; setBusy(true); setStatus(''); setDryPending(false); setDryTrace(undefined);
    try {
      const fixture = makeFixture(scenario); fixtureRef.current = fixture;
      const result = await runSyntheticAdvancement(fixture, { identity: 'fixture-only', baseline: { quantity: 'fixture-before' },
        reviewed: { quantity: 'fixture-after' }, explicitlyReviewed: true }, { captureOptIn });
      if (result.state === 'ready_for_review') { setStatus('Synthetic fixture ready for review. No real order was changed.'); return; }
      setExplanation('other_or_unsure'); setPending(result.report);
      const held = sanitizeGapReport({ ...result.report, buildId: diagnosticBuildId(result.report.buildId), synthetic: true, explanation: 'other_or_unsure',
        technicianOutcome: 'dismissed', rereadStatus: 'not_requested' });
      const saved = !!held && persistInitial(held);
      setStatus('Held. Explain what happened before closing this synthetic incident.' +
        (saved ? ' Initial held report saved.' : ' Local storage unavailable; export before leaving.'));
    } catch { setStatus('Synthetic incident could not be prepared. No production action was attempted.'); }
    finally { active.current = false; setBusy(false); }
  }

  async function dryRun() {
    if (active.current || pending) return;
    active.current = true; setBusy(true); setStatus(''); setDryTrace(undefined);
    try {
      const trace = await runFixtureDryRun(dryInput);
      setDryTrace(trace);
      if (trace?.state === 'ready_for_review') {
        setStatus('Scripted screens observed: ready for synthetic review only. No navigation or writes dispatched.');
        return;
      }
      const report = dryRunHold(trace);
      setDryPending(true); setPending(report); setExplanation('other_or_unsure');
      const held = sanitizeGapReport({ ...report, buildId: diagnosticBuildId(report.buildId), synthetic: true, dryRunTrace: trace, explanation: 'other_or_unsure',
        technicianOutcome: 'dismissed', rereadStatus: 'not_requested' });
      const saved = !!held && persistInitial(held);
      setStatus('Dry-run held. Explain what happened.' + (saved ? ' Initial held report saved.' : ' Export before leaving.'));
    } catch { setStatus('Dry-run unavailable; no production operation attempted.'); }
    finally { active.current = false; setBusy(false); }
  }

  async function resolve(outcome: UnexpectedStateReport['technicianOutcome']) {
    if (active.current || !pending) return;
    active.current = true; setBusy(true);
    try {
      let rereadStatus: GapReport['rereadStatus'] = 'not_requested';
      if (outcome === 'request_fresh_read') {
        try {
          if (dryPending) {
            // Replays the fixed passive fixture only; not a new native action.
            if (!await runFixtureDryRun(dryInput)) throw new Error();
          } else {
            if (!fixtureRef.current) throw new Error();
            await fixtureRef.current.read(AbortSignal.timeout(1000));
          }
          rereadStatus = 'observed';
        } catch { rereadStatus = 'unavailable'; }
      }
      const report = sanitizeGapReport({ ...pending, buildId: diagnosticBuildId(pending.buildId), synthetic: true, dryRunTrace: dryPending ? dryTrace : undefined, explanation, technicianOutcome: outcome, rereadStatus });
      if (!report) { setStatus('Report did not meet the synthetic export contract. Incident remains open.'); return; }
      const local = archiveReport(report);
      const bridge = await postGapReport(report);
      if (bridge && bridge.incidentId === report.incidentId) archiveReport(bridge);
      setPending(undefined); setDryPending(false); fixtureRef.current = undefined;
      setStatus((local ? 'Gap saved in this browser.' : 'Browser storage unavailable; export the in-memory archive before leaving.') +
        (bridge ? ' Connector recorded the gap.' : ' Connector record unavailable.') +
        (outcome === 'request_fresh_read' ? ' Read-only fixture observation completed or unavailable; no write retried.' :
          outcome === 'inspect_manually' ? ' Manual workflow remains separate.' : ' Synthetic attempt stopped.'));
    } finally { active.current = false; setBusy(false); }
  }

  function exportGaps() {
    const records = mergeGapReports(archiveRef.current, readGapArchive());
    const url = URL.createObjectURL(new Blob([JSON.stringify({ schemaVersion: 1, synthetic: true, reports: records, latestDryRun: dryTrace }, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'sig-assist-synthetic-gap-notes.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <details ref={labRef} onToggle={event => { if (event.currentTarget.open) void refreshArchive(); }} className="rounded-lg border p-3 space-y-3">
    <summary className="cursor-pointer font-semibold">FullAuto Stage 2 · synthetic incident lab</summary>
    <section aria-label="Synthetic FullAuto incident lab" className="space-y-3">
      <p className="text-sm">Synthetic fixtures only. This panel never reads or writes a real prescription, advances Framework, or saves/submits an order.</p>
      <fieldset className="space-y-2 rounded border p-2" disabled={busy || !!pending}>
        <legend className="font-semibold text-sm">Passive workflow-snapshot dry-run</legend>
        <p className="text-xs">Scripted observations only. Cutoff choices are fictional test rules, not pharmacy policy. No live workflow scan, route selection or UI action occurs.</p>
        <label className="block text-sm">Fixture route <select aria-label="Fixture route" value={dryInput.route} onChange={e => setDryInput(v => ({ ...v, route: e.target.value as DryRunInput['route'] }))}>{dryRunRoutes.map(v => <option key={v} value={v}>{v.replace(/_/g, ' ')}</option>)}</select></label>
        <label className="block text-sm">Fixture clock <select aria-label="Fixture clock" value={dryInput.clock} onChange={e => setDryInput(v => ({ ...v, clock: e.target.value as DryRunInput['clock'] }))}>{dryRunClocks.map(v => <option key={v}>{v}</option>)}</select></label>
        <label className="block text-sm">Fixture cutoff rule <select aria-label="Fixture cutoff rule" value={dryInput.policy} onChange={e => setDryInput(v => ({ ...v, policy: e.target.value as DryRunInput['policy'] }))}>{dryRunPolicies.map(v => <option key={v}>{v}</option>)}</select></label>
        <label className="block text-sm">Fixture order class <select aria-label="Fixture order class" value={dryInput.orderClass ?? ''} onChange={e => setDryInput(v => ({ ...v, orderClass: (e.target.value || undefined) as DryRunInput['orderClass'] }))}>
          <option value="">Generic Stage 2 fixture</option>{dryRunOrderClasses.map(v => <option key={v} value={v}>{v.replace(/_/g, ' ')}</option>)}</select></label>
        <p className="text-xs">Documented order classes identify evidence gaps only; no dispensing recommendation or live action. Site cutoffs remain unknown.</p>
        <label className="block text-sm">Fixture sequence <select aria-label="Fixture sequence" value={dryInput.sequence ?? 'legacy'} onChange={e => setDryInput(v => e.target.value === 'newrx'
          ? { ...v, sequence: 'newrx', patientBranch: 'direct', substitution: 'none', expectedBatch: null, batchCase: 'matching', wizardButtons: 'inverted' }
          : { route: v.route, clock: v.clock, policy: v.policy, fault: v.fault, orderClass: v.orderClass })}>
          <option value="legacy">Legacy Stage 2 fixture (not actual wizard order)</option><option value="newrx">NewRx documented wizard sequence</option></select></label>
        {dryInput.sequence === 'newrx' && <>
          <p className="text-xs">Work queue Back = Process Request; Next = Refuse Request. Neither is ever invoked. Batch choices are dummy labels only, not route IDs.</p>
          <label className="block text-sm">Patient branch <select aria-label="Patient branch" value={dryInput.patientBranch} onChange={e => setDryInput(v => ({ ...v, patientBranch: e.target.value as DryRunInput['patientBranch'] }))}>{dryRunPatientBranches.map(v => <option key={v}>{v}</option>)}</select></label>
          <label className="block text-sm">Substitution fixture <select aria-label="Substitution fixture" value={dryInput.substitution} onChange={e => setDryInput(v => ({ ...v, substitution: e.target.value as DryRunInput['substitution'] }))}>{dryRunSubstitutions.map(v => <option key={v}>{v}</option>)}</select></label>
          <label className="block text-sm">Expected fixture batch <select aria-label="Expected fixture batch" value={dryInput.expectedBatch ?? 'blank'} onChange={e => setDryInput(v => ({ ...v, expectedBatch: e.target.value === 'blank' ? null : e.target.value as DryRunInput['expectedBatch'] }))}><option value="blank">Blank (explicit fixture expectation)</option><option value="fixture_a">Fixture A</option><option value="fixture_b">Fixture B</option></select></label>
          <label className="block text-sm">Batch fixture <select aria-label="Batch fixture" value={dryInput.batchCase} onChange={e => setDryInput(v => ({ ...v, batchCase: e.target.value as DryRunInput['batchCase'] }))}>{dryRunBatchCases.map(v => <option key={v}>{v}</option>)}</select></label>
          <label className="block text-sm">Wizard button fixture <select aria-label="Wizard button fixture" value={dryInput.wizardButtons} onChange={e => setDryInput(v => ({ ...v, wizardButtons: e.target.value as DryRunInput['wizardButtons'] }))}><option value="inverted">Documented Process/Refuse inversion</option><option value="unverified">Unverified buttons (hold)</option><option value="denial">Process Denial (hold)</option></select></label>
        </>}
        <label className="block text-sm">Fixture fault <select aria-label="Fixture fault" value={dryInput.fault} onChange={e => setDryInput(v => ({ ...v, fault: e.target.value as DryRunInput['fault'] }))}>{dryRunFaults.map(v => <option key={v}>{v}</option>)}</select></label>
        <button type="button" className={reviewButtonClass} onClick={() => void dryRun()}>Run passive fixture dry-run</button>
      </fieldset>
      {dryTrace && <section aria-label="Dry-run state log" className="text-xs space-y-1">
        <h4 className="font-semibold">Dry-run state log</h4>
        <p>{dryTrace.route} · cutoff {dryTrace.policyOutcome} · {dryTrace.state} · {dryTrace.elapsedMs} ms</p>
        <ol>{dryTrace.frames.map((frame, i) => <li key={i}>Expected {frame.expectedView}; observed {frame.observedView}; {frame.snapshotCode}; identity {frame.identity}; modal {frame.preview}; roles {frame.roles.join(', ') || 'none'}; unavailable {frame.unavailable.join(', ') || 'none'}; {frame.reason}{frame.batchComparison ? '; batch ' + frame.batchComparison : ''}{frame.wizardGuard ? '; wizard ' + frame.wizardGuard : ''}</li>)}</ol>
        {dryTrace.classification && <p>Order class {dryTrace.orderClass} · review required. Evidence not established: {dryTrace.classification.requiredEvidence.join(', ')}.</p>}
        <p>No writes attempted.</p>
      </section>}
      <label className="block text-sm">Synthetic scenario <select aria-label="Synthetic scenario" value={scenario} disabled={busy || !!pending} onChange={e => setScenario(e.target.value as Scenario)}>
        {scenarios.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
      </select></label>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={captureOptIn} disabled={busy || !!pending} onChange={e => setCaptureOptIn(e.target.checked)} />Opt in to local synthetic fixture image (never real desktop pixels)</label>
      <button type="button" className={reviewButtonClass} disabled={busy || !!pending} onClick={() => void simulate()}>Run synthetic incident</button>
      {pending && <div role="alert" className="rounded border border-amber-500 p-3 space-y-2">
        <h4 className="font-semibold">Explain what happened</h4>
        <p>Observed page: {pending.observedPage}. Last verified page: {pending.lastVerifiedPage}.</p>
        <p>Reason: {pending.reason}. {pending.writeUncertain ? 'Write outcome unknown. Do not retry.' : 'No further writes will occur.'} Capture: {pending.captureStatus}.</p>
        {pending.captureStatus === 'captured_local' && <p className="text-xs"><a className="underline" href={'/connector/fullauto/fixture-image/' + pending.incidentId} target="_blank" rel="noreferrer">View local synthetic fixture rendering</a> · expires after 10 minutes or connector shutdown. Not an actual incident screenshot.</p>}
        <label className="block text-sm">Gap explanation <select aria-label="Gap explanation" value={explanation} disabled={busy} onChange={e => setExplanation(e.target.value as GapExplanation)}>
          {gapExplanations.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select></label>
        <p className="text-xs">Use the structured explanation only. No names, identifiers, directions, free text, or workstation details are collected.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={reviewButtonClass} disabled={busy} onClick={() => void resolve('request_fresh_read')}>Re-read fixture (no retry)</button>
          <button type="button" className={reviewButtonClass} disabled={busy} onClick={() => void resolve('inspect_manually')}>Continue manually</button>
          <button type="button" className={reviewButtonClass} disabled={busy} onClick={() => void resolve('abandon')}>Stop and save gap</button>
        </div>
      </div>}
      <p role="status" className="text-sm">{status}</p>
      <button type="button" className={reviewButtonClass} onClick={() => void refreshArchive()}>Refresh synthetic gap archive</button>
      <button type="button" className={reviewButtonClass} disabled={(!archive.length && !dryTrace) || busy} onClick={exportGaps}>Export synthetic gap notes ({archive.length})</button>
    </section>
  </details>;
}
