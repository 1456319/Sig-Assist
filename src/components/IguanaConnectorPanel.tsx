import { recordIntakeWorkflow } from '../lib/diagnostics/orderWorkflow';
import { receivedTimeFallbackHold } from '../../scripts/framework-erx-context.mjs';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useReviewSession } from '../hooks/use-review-session';
import { ConnectorDiagnostics } from '../lib/iguana/diagnostics';
import { diagnosticPayload, parseApiQuery, parseHar, parseScriptLog } from '../lib/iguana/payload';
import { ingestScriptEvents, type IntakeSummary } from '../lib/iguana/intake';
import { recoverReceivedSearch } from '../lib/iguana/receivedSearch';
import { nextAfter, queryIguana } from '../lib/iguana/client';
import { daysAgoMidnight, initialConnectorConfig, yesterdayMidnight } from '../lib/iguana/config';
import { buildReceivedTimeWindow, rankReceivedCandidates, type ReceivedCandidate, type ReceivedTimeWindow } from '../lib/iguana/timeWindow';
import type { ConnectorConfig, IguanaLog } from '../lib/iguana/types';
import { verifyEdcDispositions, type EdcDispositionEvidence } from '../lib/iguana/edcDisposition';
import type { EdcDocument } from '../lib/docutrackQueue';
import { translateClinicalSig } from '../lib/clinical/clinicalEngine';
import { orderKey } from '../lib/orderQueue';
import { matchesOrderQuery } from '../lib/orderSearch';
import { reviewButtonClass, reviewInputClass } from './SigReviewPanel';
import { FrameworkDetect } from './FrameworkDesktop';
import type { FrameworkDetection } from '../lib/frameworkDesktop';

export function IguanaConnectorPanel({ onSelect, searchQuery, onSearchChange, onLookupStart, onDesktopDetected, renderQueueTools, onCandidatesChange }: {
  renderQueueTools?: (find: (pon: string) => void, verify: (documents: EdcDocument[], signal: AbortSignal, onResult: (document: EdcDocument, evidence: EdcDispositionEvidence) => void) => Promise<void>) => ReactNode;
  onSelect: (id: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onLookupStart: () => void;
  onCandidatesChange?: (candidates: ReceivedCandidate[] | undefined) => void;
  onDesktopDetected?: (result?: FrameworkDetection) => void;
}) {
  const { orders, setOrders, ready, exclusions } = useReviewSession();
  const latestOrders = useRef(orders); latestOrders.current = orders;
  const select = useRef(onSelect); select.current = onSelect;
  const [diagnostics] = useState(() => new ConnectorDiagnostics());
  const [, redraw] = useState(0);
  const [config, setConfig] = useState(() => {
    const defaults = initialConnectorConfig();
    return {
      ...defaults,
      serverUrl: document.querySelector<HTMLMetaElement>('meta[name="sig-assist-iguana-server"]')?.content ?? defaults.serverUrl,
      channel: document.querySelector<HTMLMetaElement>('meta[name="sig-assist-iguana-channel"]')?.content ?? defaults.channel,
    };
  });
  const [polling, setPolling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Enter a PON and find the E‑Rx, or load recent orders. Choose the correct order below.');
  // Detected and DocuTrack PONs identify one order; retain that mode on retry.
  const [emptyLookup, setEmptyLookup] = useState<{ query: string; exactPon: boolean }>();
  const [timeSearchHelp, setTimeSearchHelp] = useState<{ messageReceived: string; facilityCode?: string; halfWindowMinutes: number; facilityMismatch: boolean }>();
  const [candidateView, setCandidateView] = useState(false);
  const lookupGeneration = useRef(0);
  const clearCandidates = useCallback(() => {
    lookupGeneration.current++; setCandidateView(false); onCandidatesChange?.(undefined); setTimeSearchHelp(undefined);
  }, [onCandidatesChange]);
  const [summary, setSummary] = useState<IntakeSummary & { unmatchedCancellations: number; unreadableMessages: number; otherHolds: number }>();
  const [includePayloads, setIncludePayloads] = useState(false);
  const captureEnabled = useRef(false); captureEnabled.current = includePayloads;
  const snapshots = useRef<{ origin: Record<string, unknown>; payload: string }[]>([]);
  const droppedSnapshots = useRef(0);
  const active = useRef(false);
  const abort = useRef<AbortController>();
  const cursor = useRef('');
  const failures = useRef(0);

  useEffect(() => diagnostics.subscribe(() => redraw(value => value + 1)), [diagnostics]);
  useEffect(() => () => { abort.current?.abort(); }, []);

  const capture = useCallback((payload: string, origin: Record<string, unknown>) => {
    if (!captureEnabled.current) return;
    snapshots.current.push({ origin: { ...origin, originalCharacters: payload.length, truncated: payload.length > 1000000 }, payload: diagnosticPayload(payload).slice(0, 1000000) });
    if (snapshots.current.length > 20) { snapshots.current.shift(); droppedSnapshots.current++; }
  }, []);

  const applyLogs = useCallback((logs: IguanaLog[], chooseResult = false, candidateWindow?: ReceivedTimeWindow) => {
    const unmatchedBefore = diagnostics.counts['intake.cancel.unmatched'] ?? 0;
    const failedBefore = diagnostics.counts['decode.failed'] ?? 0;
    const events = logs.flatMap(log => { const { payload, ...origin } = log; capture(payload, origin); return parseScriptLog(log, diagnostics.emit); });
    const before = latestOrders.current;
    const result = ingestScriptEvents(before, events, source => translateClinicalSig({
      id: orderKey(source), pon: source.pon, drugName: source.drug, rawProse: source.directions,
      primaryDiagnosisDescription: source.iguana?.primaryDiagnosisDescription,
      structuredSig: source.iguana?.structuredSig,
      sourceFormat: 'ncpdp_xml', traceId: `IGUANA_${source.iguana?.messageId}`,
    }, { exclusions }).primarySig, diagnostics.emit);
    const decodeFailures = (diagnostics.counts['decode.failed'] ?? 0) - failedBefore;
    result.summary.quarantined += decodeFailures;
    if (decodeFailures) diagnostics.emit('error', 'intake.decode.quarantine', 'Undecodable source logs need investigation', { logs: decodeFailures });
    recordIntakeWorkflow(before, result.orders);
    latestOrders.current = result.orders;
    setOrders(result.orders);
    const unmatchedCancellations = (diagnostics.counts['intake.cancel.unmatched'] ?? 0) - unmatchedBefore;
    const review = { unmatchedCancellations, unreadableMessages: decodeFailures,
      otherHolds: result.summary.quarantined - unmatchedCancellations - decodeFailures };
    setSummary({ ...result.summary, ...review });
    diagnostics.emit('info', 'intake.review', 'Review counts across the entire intake batch', { ...review, quarantined: result.summary.quarantined });
    if (!chooseResult && (result.summary.added || result.summary.revised)) {
      const changed = result.orders.find(order => !before.some(old => old.id === order.id && old.revision === order.revision));
      if (changed) select.current(changed.id);
    }
    const candidates = candidateWindow ? rankReceivedCandidates(events, result.orders, result.candidateIds, candidateWindow) : [];
    return { ...result, candidates };
  }, [capture, diagnostics, setOrders, exclusions]);

  const runQuery = useCallback(async (lookup?: { query: string; days?: number; exactPon?: boolean; timeFallback?: ReceivedTimeWindow & { messageReceived: string; facilityCode?: string; halfWindowMinutes: number } }) => {
    if (active.current) return;
    active.current = true; setBusy(true);
    const controller = new AbortController(); abort.current = controller;
    const generation = ++lookupGeneration.current;
    try {
      const tf = lookup?.timeFallback;
      const effective = tf
        ? { ...config, filter: '', after: tf.after, before: tf.before }
        : lookup
          ? { ...config, filter: lookup.query, after: lookup.days ? daysAgoMidnight(lookup.days) : config.after, before: '' }
          : { ...config, after: cursor.current || config.after };
      if (lookup) diagnostics.emit('info', 'lookup.begin', tf ? 'Finding E-Rx candidates around Framework Received time; technician selects the matching order' : 'Finding E-Rx candidates; technician selects the matching order', { query: lookup.query, exactPon: !!lookup.exactPon, after: effective.after, ...(tf ? { before: tf.before, messageReceived: tf.messageReceived, facilityCode: tf.facilityCode, halfWindowMinutes: tf.halfWindowMinutes } : {}) });
      const current = () => !controller.signal.aborted && generation === lookupGeneration.current;
      const fetchLogs = (request: typeof effective) => queryIguana(request, diagnostics.emit, controller.signal, body => {
        if (current()) capture(body, { source: 'api_query_response' });
      });
      const result = await fetchLogs(effective);
      if (!current()) return;
      let retryNote = '';
      let recovery;
      if (tf && result.saturated) {
        recovery = await recoverReceivedSearch(result, tf.messageReceived, (range, label) => {
          setStatus(`Log limit reached. Checking ${label}…`);
          return fetchLogs({ ...effective, ...range });
        }, current);
        if (!current() || !recovery) return;
        result.logs = recovery.logs;
        const { requests, retryFailed, budgetReached } = recovery.stats;
        retryNote = ` ${requests} requests around Received.`;
        if (retryFailed) retryNote += ' The narrower lookup failed.';
        if (budgetReached) retryNote += ' Automatic search budget reached.';
      }
      const intake = applyLogs(result.logs, !!lookup, tf);
      let matching = 0;
      let appliedFacilityFilter = '';
      let facilityMismatch = false;
      if (tf) {
        const facilityCode = tf.facilityCode?.trim() || '';
        const candidates = intake.candidates;
        const facilityCandidates = facilityCode ? candidates.filter(order => order.facility.trim().toLowerCase() === facilityCode.toLowerCase()) : [];
        const facilityMatches = facilityCandidates.length;
        if (facilityCode && facilityMatches > 0) {
          appliedFacilityFilter = facilityCode;
          matching = facilityMatches;
          onSearchChange(facilityCode);
        } else {
          matching = candidates.length;
          onSearchChange('');
        }
        onCandidatesChange?.(facilityMatches ? facilityCandidates : candidates);
        setEmptyLookup(undefined);
        facilityMismatch = !!facilityCode && matching > 0 && !facilityMatches;
        setTimeSearchHelp(!matching || facilityMismatch ? {
          messageReceived: tf.messageReceived, facilityCode: tf.facilityCode, halfWindowMinutes: tf.halfWindowMinutes, facilityMismatch,
        } : undefined);
        diagnostics.emit('info', 'lookup.results', 'Fallback time-window candidates are ready for selection', { messageReceived: tf.messageReceived, facilityCode: appliedFacilityFilter || undefined, halfWindowMinutes: tf.halfWindowMinutes, candidates: matching, logs: result.logs.length, saturated: result.saturated, facilityMismatch, ...recovery?.stats });
      } else if (lookup) {
        setTimeSearchHelp(undefined);
        matching = intake.orders.filter(order => lookup.exactPon ? order.pon.trim() === lookup.query : matchesOrderQuery(order, lookup.query)).length;
        setEmptyLookup(matching || !lookup.query ? undefined : { query: lookup.query, exactPon: !!lookup.exactPon });
        diagnostics.emit('info', 'lookup.results', 'Matching saved orders are ready for selection', { query: lookup.query, exactPon: !!lookup.exactPon, candidates: matching, logs: result.logs.length, saturated: result.saturated });
      }
      const matchLabel = facilityMismatch ? `${matching} by time only` : `${matching} matching`;
      failures.current = 0;
      if (tf && result.saturated) {
        setPolling(false);
        const warning = intake.summary.quarantined ? ' Some intake events also need investigation.' : '';
        setStatus(`Log limit reached. Results may be incomplete.${retryNote} ${matchLabel}. Verify the order in Framework.${warning}`);
      } else if (intake.summary.quarantined) {
        setPolling(false); setStatus(lookup ? `Search returned ${matchLabel}. Review the intake warnings below.` : 'Intake paused for review. The cursor has not advanced.');
      } else if (result.saturated) {
        setPolling(false); setStatus('Paused: log query limit reached. Narrow the time window or increase the limit.');
      } else {
        const next = nextAfter(result.logs.map(log => log.timestamp));
        if (!lookup && next && next > effective.after && !config.before) {
          cursor.current = next;
          diagnostics.emit('debug', 'query.cursor', 'Advanced server-time cursor with a two-second overlap', { after: next });
        } else if (!lookup && result.logs.length && !config.before) {
          diagnostics.emit('warn', 'query.cursor.unavailable', 'Server time format unavailable; retain the current window and deduplicate repeated orders', { after: effective.after });
        }
        const windowLabel = tf ? (tf.halfWindowMinutes >= 60 ? `±${Math.round(tf.halfWindowMinutes / 60)} hr` : `±${tf.halfWindowMinutes} min`) : '';
        const facilityNote = appliedFacilityFilter ? ` · facility ${appliedFacilityFilter}` : '';
        setStatus(tf
          ? `Fallback time search (${windowLabel} around ${tf.messageReceived}${facilityNote}): ${result.logs.length} logs · ${intake.summary.added} added · ${matchLabel}.${matching && !facilityMismatch ? ' Choose the matching E‑Rx below.' : ''}`
          : lookup
            ? `Search complete: ${result.logs.length} logs · ${intake.summary.added} added · ${matching} matching. Choose a matching E‑Rx below.`
            : `Last fetch: ${result.logs.length} logs · ${intake.summary.added} added · ${intake.summary.quarantined} need investigation`);
      }
    } catch (error) {
      if (controller.signal.aborted || generation !== lookupGeneration.current) return;
      else {
        failures.current++;
        diagnostics.emit('error', 'query.failed', 'Intake fetch failed; queue is unchanged', { error: String(error), consecutiveFailures: failures.current });
        setStatus(error instanceof Error ? error.message : String(error));
      }
    } finally { active.current = false; setBusy(false); }
  }, [applyLogs, capture, config, diagnostics, onSearchChange, onCandidatesChange]);

  useEffect(() => {
    if (!polling) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      await runQuery();
      if (!stopped) timer = setTimeout(tick, Math.min(120000, 15000 * 2 ** Math.min(failures.current, 3)));
    }
    void tick();
    return () => { stopped = true; clearTimeout(timer); abort.current?.abort(); };
  }, [polling, runQuery]);

  async function importFile(file: File) {
    if (active.current) return;
    clearCandidates(); active.current = true; setBusy(true);
    const controller = new AbortController(); abort.current = controller;
    try {
      const text = await file.text();
      if (controller.signal.aborted) { setStatus('Stopped'); return; }
      diagnostics.emit('info', 'import.file', 'Reading a local capture', { filename: file.name, bytes: file.size });
      const trimmed = text.trim();
      const logs = trimmed.startsWith('{') ? parseHar(text, diagnostics.emit) : /^(?:<\?xml[\s\S]*?\?>\s*)?<(?:[\w.-]+:)?export(?:\s|>)/i.test(trimmed) ? parseApiQuery(text, diagnostics.emit) : [{ payload: text }];
      const result = applyLogs(logs);
      setStatus(`Capture imported: ${logs.length} logs · ${result.summary.added} added · ${result.summary.duplicates} duplicates · ${result.summary.quarantined} need investigation`);
    } catch (error) {
      diagnostics.emit('error', 'import.failed', 'Local capture import failed', { error: String(error), filename: file.name });
      setStatus(String(error)); toast.error(String(error));
    } finally { active.current = false; setBusy(false); }
  }

  function exportBundle() {
    const bundle = diagnostics.export({
      buildId: __SIG_ASSIST_BUILD__, connection: { serverUrl: config.serverUrl, channel: config.channel, after: config.after, before: config.before, filter: config.filter, limit: config.limit, authMode: config.authMode, cursor: cursor.current },
      runtime: { userAgent: navigator.userAgent, pageProtocol: location.protocol, localTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, polling, status }, summary,
      queue: latestOrders.current.filter(order => order.iguana).map(order => ({ id: order.id, revision: order.revision, pon: order.pon, drug: order.drug, directions: order.directions, cancelled: order.cancelled, cancelRxReceived: order.cancelRxReceived, metadata: order.iguana })),
      payloadSnapshots: includePayloads ? snapshots.current : [], droppedSnapshots: droppedSnapshots.current,
    });
    const url = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `sig-assist-iguana-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const canLive = location.protocol === 'http:' || location.protocol === 'https:';
  const verifyEdcs = useCallback((documents: EdcDocument[], signal: AbortSignal, onResult: (document: EdcDocument, evidence: EdcDispositionEvidence) => void) => verifyEdcDispositions(documents, config, signal, onResult), [config]);
  function lookup(query: string, days?: number, exactPon = false) {
    clearCandidates(); onLookupStart(); setEmptyLookup(undefined);
    void runQuery({ query: query.trim(), days, exactPon });
  }
  function lookupByReceivedTime(messageReceived: string, facilityCode?: string, halfWindowMinutes = 15) {
    const win = buildReceivedTimeWindow(messageReceived, halfWindowMinutes);
    if (!win) return;
    clearCandidates(); onLookupStart(); setEmptyLookup(undefined);
    // A pending or failed fallback must not present saved orders as matches.
    setCandidateView(true);
    onCandidatesChange?.([]);
    void runQuery({ query: '', timeFallback: { ...win, messageReceived, facilityCode, halfWindowMinutes } });
  }
  return <>{renderQueueTools?.(pon => {
    onSearchChange(pon);
    if (canLive && !busy && !polling && ready !== false) lookup(pon, undefined, true);
  }, verifyEdcs)}<section className="rounded-lg border border-primary/40 bg-card p-4" aria-label="Find E-Rx">
    <h3 className="font-semibold">Find E‑Rx</h3>
    <div className="mt-3 space-y-3">
      <FrameworkDetect disabled={!canLive || busy || polling || ready === false}
        onStart={() => { clearCandidates(); setTimeSearchHelp(undefined); onDesktopDetected?.(undefined); }}
        onDetected={result => {
          onDesktopDetected?.(result);
          if (result.pon) {
            onSearchChange(result.pon);
            lookup(result.pon, undefined, true);
          } else if (!result.pons?.length && result.erxContext?.messageReceived && !receivedTimeFallbackHold(result.erxContext)) {
            lookupByReceivedTime(result.erxContext.messageReceived, result.erxContext.facilityCode, 15);
          }
        }} />
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); if (canLive && !busy && !polling && ready !== false && searchQuery.trim()) lookup(searchQuery); }}>
        <label className="flex-1 min-w-56 text-sm space-y-1"><span>PON, patient reference, facility or drug</span>
          <input className={reviewInputClass} value={searchQuery} placeholder="Paste the PON from Framework…" autoComplete="off" disabled={busy && !polling} onChange={event => { clearCandidates(); onSearchChange(event.target.value); setEmptyLookup(undefined); }} />
        </label>
        <button type="submit" className={`${reviewButtonClass} bg-primary text-primary-foreground`} disabled={!canLive || busy || polling || ready === false || !searchQuery.trim()}>Find E-Rx</button>
        <button type="button" className={reviewButtonClass} disabled={!canLive || busy || polling || ready === false} onClick={() => { onSearchChange(''); lookup(''); }}>Load recent E-Rx</button>
        {(searchQuery || candidateView) && <button type="button" className={reviewButtonClass} disabled={busy && !polling} onClick={() => { clearCandidates(); onSearchChange(''); setEmptyLookup(undefined); }}>Show all saved</button>}
      </form>
      <p className="text-sm text-muted-foreground">One field is enough. Saved orders filter as you type; Find E-Rx also checks Iguana. Select the matching order to load its details and SIG.</p>
      {emptyLookup !== undefined && emptyLookup.query === searchQuery.trim() && <div className="text-sm space-y-2" role="status"><p>No matching orders are loaded for the current time window.</p><button className={reviewButtonClass} disabled={!canLive || busy || polling} onClick={() => lookup(searchQuery, 7, emptyLookup.exactPon)}>Search the last 7 days</button></div>}
      {timeSearchHelp && <div className="text-sm space-y-2" role="status">
        {timeSearchHelp.facilityMismatch
          ? <p className="font-semibold text-amber-800 dark:text-amber-300">No result matches the Framework facility. The list shows nearby times only. Verify the facility and PON in Framework.</p>
          : <p>No eligible E-Rx candidates were returned within ±{timeSearchHelp.halfWindowMinutes >= 60 ? `${Math.round(timeSearchHelp.halfWindowMinutes / 60)} hours` : `${timeSearchHelp.halfWindowMinutes} minutes`} of Framework’s Received time ({timeSearchHelp.messageReceived}).</p>}
        <div className="flex flex-wrap gap-2">
          {timeSearchHelp.halfWindowMinutes < 120 && <button type="button" className={reviewButtonClass} disabled={!canLive || busy || polling} onClick={() => lookupByReceivedTime(timeSearchHelp.messageReceived, timeSearchHelp.facilityCode, 120)}>Widen time search (±2 hours)</button>}
          <button type="button" className={reviewButtonClass} disabled={!canLive || busy || polling} onClick={() => { onSearchChange(''); lookup('', 2, false); }}>Search the last 2 days</button>
        </div>
      </div>}
      <p className="text-sm" role="status">{polling ? 'Polling · ' : ''}{status}</p>
      {summary && summary.quarantined > 0 && <div role="alert" className="rounded-md border border-destructive p-3 text-sm space-y-1">
        <p className="font-semibold">{summary.quarantined} intake {summary.quarantined === 1 ? 'event needs' : 'events need'} investigation across the last batch.</p>
        <p>Unmatched cancellations {summary.unmatchedCancellations} · Unreadable messages {summary.unreadableMessages} · Other holds {summary.otherHolds}</p>
        <p>Verify the order and cancellation status in Framework. For details, open Capture import and diagnostics and choose Export connector diagnostics.</p>
      </div>}
      <div className="flex gap-2 flex-wrap">
        <button className={reviewButtonClass} disabled={!canLive || busy || polling || ready === false} onClick={() => { clearCandidates(); cursor.current = ''; setEmptyLookup(undefined); setPolling(true); }}>Start polling</button>
        <button className={reviewButtonClass} disabled={!busy && !polling} onClick={() => { clearCandidates(); setPolling(false); abort.current?.abort(); setStatus('Stopped'); }}>Stop intake</button>
      </div>
      {!canLive && <p className="text-sm">Search saved orders here, or launch Start-Iguana-Connector.bat to find live E‑Rx orders.</p>}
      <details><summary className="cursor-pointer text-sm">Capture import and diagnostics</summary>
      <div className="flex gap-3 flex-wrap items-center">
        <label className={`${reviewButtonClass} cursor-pointer`}>Import HAR / log XML
          <input aria-label="Import Iguana capture" className="hidden" type="file" accept=".har,.json,.xml,.txt" disabled={busy || polling || ready === false} onChange={event => { const file = event.target.files?.[0]; if (file) void importFile(file); event.target.value = ''; }} />
        </label>
        <button className={reviewButtonClass} onClick={exportBundle}>Export connector diagnostics</button>
        <label className="text-sm flex items-center gap-2"><input type="checkbox" role="switch" checked={includePayloads} onChange={event => setIncludePayloads(event.target.checked)} />Include payload evidence</label>
      </div>
      <p className="text-xs text-muted-foreground">Imports inspect captured responses only. Diagnostics contain exact order data and resident references. Payload evidence records up to 20 snapshots of 1 MB each while enabled; authentication fields are omitted. Export before closing this page.</p>
      {summary && <p className="text-sm">Added {summary.added} · revised {summary.revised} · duplicates {summary.duplicates} · CancelRx notices {summary.cancelled} · status events {summary.ignored} · investigate {summary.quarantined}</p>}
      </details>
      <details>
        <summary className="cursor-pointer text-sm">Live connection settings</summary>
        <fieldset disabled={busy || polling} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
          {(['serverUrl', 'username', 'password', 'channel', 'after', 'before', 'filter'] as const).map(field => <label key={field} className="text-sm space-y-1">
            <span>{{ serverUrl: 'Iguana base URL', username: 'Username', password: 'Password', channel: 'Channel', after: 'After · Iguana server time', before: 'Before · optional server time', filter: 'Text / PON filter · optional' }[field]}</span>
            <input className={reviewInputClass} type={field === 'password' ? 'password' : 'text'} autoComplete="off" value={config[field]} placeholder={field === 'serverUrl' ? 'Use site profile or enter server URL' : field === 'after' || field === 'before' ? 'YYYY/MM/DD HH:MM:SS' : undefined} onChange={event => { cursor.current = ''; const nextValue = event.target.value; setConfig(value => ({ ...value, [field]: nextValue, ...((field === 'username' || field === 'password') && nextValue && value.authMode === 'login-page' ? { authMode: 'parameters' as const } : {}) })); }} />
          </label>)}
          <div className="text-sm space-y-1"><label htmlFor="iguana-auth-mode">Authentication mode</label><select id="iguana-auth-mode" className={reviewInputClass} value={config.authMode} onChange={event => setConfig(value => ({ ...value, authMode: event.target.value as ConnectorConfig['authMode'] }))}><option value="login-page">Automatic site connection</option><option value="parameters">Enter credentials · Iguana API</option><option value="basic">Enter credentials · HTTP Basic</option></select></div>
          <label className="text-sm space-y-1"><span>Log limit · 1–5000</span><input className={reviewInputClass} type="number" min={1} max={5000} value={config.limit} onChange={event => setConfig(value => ({ ...value, limit: Number(event.target.value) }))} /></label>
        </fieldset>
        <p className="text-xs text-muted-foreground my-3">The connector checks access in the background. Use Find E-Rx or Load recent E-Rx normally. These settings are for support. After starts at yesterday’s midnight on this computer; adjust it if Iguana uses a different clock. Keep the connector window open. Polls run every 15 seconds with retry backoff. A full query pauses polling. Leaving Order Queue stops polling.</p>
        <div className="flex gap-2">
          <button className={reviewButtonClass} disabled={busy || polling} onClick={() => { cursor.current = ''; setConfig(value => ({ ...value, after: yesterdayMidnight(), before: '' })); }}>Use yesterday’s midnight</button>
          <button className={reviewButtonClass} disabled={!canLive || busy || polling || ready === false} onClick={() => { clearCandidates(); cursor.current = ''; void runQuery(); }}>Fetch once</button>
        </div>
      </details>
      <details><summary className="cursor-pointer text-sm">Recent intake diagnostics ({diagnostics.events.length} retained · {diagnostics.dropped} dropped)</summary>
        <div className="max-h-56 overflow-auto text-xs font-mono mt-2 space-y-1">{diagnostics.events.slice(-40).reverse().map(event => <p key={event.seq} className={event.level === 'error' ? 'text-red-400' : event.level === 'warn' ? 'text-amber-400' : ''}>{event.timestamp} [{event.level}] {event.stage}: {event.message}</p>)}</div>
      </details>
    </div>
  </section></>;
}
