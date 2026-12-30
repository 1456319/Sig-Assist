import { subscribePilotEvents } from '../lib/pilotDiagnostics';
import { traceLogger } from '../lib/diagnostics/traceLogger';
import { connectorSummary, FullAutoLogs, downloadSummary } from '../lib/diagnostics/shareable';
import { recordIntakeWorkflow } from '../lib/diagnostics/orderWorkflow';
import { receivedTimeFallbackHold, queueRecheckDetails, queueRecheckMessage } from '../../scripts/framework-erx-context.mjs';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useReviewSession } from '../hooks/use-review-session';
import { ConnectorDiagnostics } from '../lib/iguana/diagnostics';
import { diagnosticPayload, parseApiQuery, parseHar, parseScriptLog } from '../lib/iguana/payload';
import { ingestScriptEvents, type IntakeSummary } from '../lib/iguana/intake';
import { recoverReceivedSearch } from '../lib/iguana/receivedSearch';
import { nextAfter, queryIguana } from '../lib/iguana/client';
import { daysAgoMidnight, initialConnectorConfig, yesterdayMidnight } from '../lib/iguana/config';
import { buildReceivedTimeWindow, rankReceivedCandidates, type LookupCandidate, type ReceivedTimeWindow } from '../lib/iguana/timeWindow';
import type { ConnectorConfig, IguanaLog } from '../lib/iguana/types';
import { verifyEdcDispositions, type EdcDispositionEvidence } from '../lib/iguana/edcDisposition';
import type { EdcDocument, EdcSnapshot } from '../lib/docutrackQueue';
import { translateClinicalSig } from '../lib/clinical/clinicalEngine';
import { orderKey } from '../lib/orderQueue';
import { matchesOrderQuery } from '../lib/orderSearch';
import { reviewButtonClass, reviewInputClass } from './SigReviewPanel';
import { FrameworkDetect } from './FrameworkDesktop';
import { frameworkDesktop, probeAdvancementIdentity, type FrameworkDetection } from '../lib/frameworkDesktop';
import { evaluatePhaseOneAdvancement, phaseOneDestinationLabel, PHASE_ONE_DESTINATIONS } from '../lib/phaseOneAdvancement';

type DetectionAttempt = { started: number; singlePon: boolean; hasPonList: boolean; facilityCode?: string };

function facilityConflict(hint: string | undefined, facility: string) {
  return !!hint?.trim() && hint.trim().toUpperCase() !== facility.trim().toUpperCase();
}

export function IguanaConnectorPanel({ onSelect, searchQuery, onSearchChange, onLookupStart, onDesktopDetected, renderQueueTools, onCandidatesChange, onDetectionMatches, edcs, edcRefreshPending }: {
  renderQueueTools?: (find: (pon: string) => void, verify: (documents: EdcDocument[], signal: AbortSignal, onResult: (document: EdcDocument, evidence: EdcDispositionEvidence) => void) => Promise<void>) => ReactNode;
  onSelect: (id: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onLookupStart: () => void;
  onCandidatesChange?: (candidates: LookupCandidate[] | undefined) => void;
  onDesktopDetected?: (result?: FrameworkDetection) => void;
  onDetectionMatches?: (started: number, candidates: LookupCandidate[], openId?: string) => void;
  edcs?: EdcSnapshot;
  edcRefreshPending?: boolean;
}) {
  const { orders, setOrders, ready, exclusions, policyRevision } = useReviewSession();
  const latestPolicy = useRef(policyRevision); latestPolicy.current = policyRevision;
  const latestOrders = useRef(orders); latestOrders.current = orders;
  const latestEdcs = useRef(edcs); latestEdcs.current = edcs;
  const edcUnavailable = useRef(false);
  edcUnavailable.current = !!edcRefreshPending || !!edcs?.unresolved;
  const phaseInFlight = useRef<'idle' | 'reading' | 'dispatched'>('idle');
  const select = useRef(onSelect); select.current = onSelect;
  const [diagnostics] = useState(() => new ConnectorDiagnostics());
  const [, redraw] = useState(0);
  // A missing/blank meta value must not erase the packaged URL or channel.
  // The fields below are for manual overrides. Automatic login stays in the bridge.
  const [config, setConfig] = useState(() => {
    const defaults = initialConnectorConfig();
    const metaServerUrl = document.querySelector<HTMLMetaElement>('meta[name="sig-assist-iguana-server"]')?.content?.trim();
    const metaChannel = document.querySelector<HTMLMetaElement>('meta[name="sig-assist-iguana-channel"]')?.content?.trim();
    return {
      ...defaults,
      serverUrl: metaServerUrl || defaults.serverUrl,
      channel: metaChannel || defaults.channel,
    };
  });
  const [polling, setPolling] = useState(false);
  const [busy, setBusy] = useState(false);
  const [desktopBusy, setDesktopBusy] = useState(false);
  const [autoLogs] = useState(() => new FullAutoLogs());
  const [phaseOneStatus, setPhaseOneStatus] = useState('');
  const [status, setStatus] = useState('Enter a PON and find the E‑Rx, or load recent orders. Choose the correct order below.');
  // Detected and DocuTrack PONs identify one order; retain that mode on retry.
  const [emptyLookup, setEmptyLookup] = useState<{ query: string; exactPon: boolean; detection?: DetectionAttempt }>();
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
  const detectStarted = useRef<number>();
  const desktopAbort = useRef<AbortController>();
  const cursor = useRef('');
  const failures = useRef(0);

  useEffect(() => diagnostics.subscribe(() => {
    const event = diagnostics.events[diagnostics.events.length - 1];
    if (event) autoLogs.record(event);
    redraw(value => value + 1);
  }), [diagnostics, autoLogs]);
  useEffect(() => subscribePilotEvents(event => autoLogs.desktopResponse(event)), [autoLogs]);
  useEffect(() => () => { abort.current?.abort(); desktopAbort.current?.abort(); }, []);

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
    return { ...result, candidates, events };
  }, [capture, diagnostics, setOrders, exclusions]);

  function stopIntake() {
    clearCandidates();
    setPolling(false);
    abort.current?.abort();
    desktopAbort.current?.abort();
    if (phaseInFlight.current === 'dispatched') {
      // Aborting fetch cannot retract an invocation already handed to Windows.
      const warning = 'Phase 1 uncertain (CHECK_FRAMEWORK): stop requested after dispatch. Inspect Framework before retrying.';
      diagnostics.emit('error', 'phase1.uncertain', warning);
      setPhaseOneStatus(warning);
      setStatus('Stopped waiting for Framework.');
    } else {
      if (phaseInFlight.current === 'reading') {
        diagnostics.emit('info', 'phase1.stopped', 'Stopped before dispatch');
        setPhaseOneStatus('Phase 1 stopped by operator.');
      }
      setStatus('Stopped');
    }
    phaseInFlight.current = 'idle';
  }

  const runQuery = useCallback(async (lookup?: {
    query: string;
    days?: number;
    exactPon?: boolean;
    timeFallback?: ReceivedTimeWindow & { messageReceived: string; facilityCode?: string; halfWindowMinutes: number };
    detection?: DetectionAttempt;
    phaseOne?: { detected: FrameworkDetection };
  }) => {
    if (active.current) return;
    phaseInFlight.current = lookup?.phaseOne ? 'reading' : 'idle';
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
      const phaseToken = lookup?.phaseOne && lookup.exactPon && !effective.before && lookup.phaseOne.detected.queueReady === true
        ? lookup.phaseOne.detected.token
        : undefined;
      if (lookup) diagnostics.emit('info', 'lookup.begin', tf ? 'Finding E-Rx candidates around Framework Received time; technician selects the matching order' : 'Finding E-Rx candidates; technician selects the matching order', { query: lookup.query, exactPon: !!lookup.exactPon, after: effective.after, ...(tf ? { before: tf.before, messageReceived: tf.messageReceived, facilityCode: tf.facilityCode, halfWindowMinutes: tf.halfWindowMinutes } : {}) });
      const current = () => !controller.signal.aborted && generation === lookupGeneration.current;
      const schemaExtraBefore = diagnostics.counts['api.schema.extra'] ?? 0;
      const fetchLogs = (request: typeof effective, token?: string) => queryIguana(request, diagnostics.emit, controller.signal, body => {
        if (current()) capture(body, { source: 'api_query_response' });
      }, token);
      const result = await fetchLogs(effective, phaseToken);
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
      const schemaExtraCount = (diagnostics.counts['api.schema.extra'] ?? 0) - schemaExtraBefore;
      const intake = applyLogs(result.logs, !!lookup, tf);
      let matching = 0;
      let detectionCandidates: LookupCandidate[] = [];
      let openId: string | undefined;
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
        detectionCandidates = facilityMatches ? facilityCandidates : candidates;
        onCandidatesChange?.(detectionCandidates);
        setEmptyLookup(undefined);
        facilityMismatch = !!facilityCode && matching > 0 && !facilityMatches;
        setTimeSearchHelp(!matching || facilityMismatch ? {
          messageReceived: tf.messageReceived, facilityCode: tf.facilityCode, halfWindowMinutes: tf.halfWindowMinutes, facilityMismatch,
        } : undefined);
        diagnostics.emit('info', 'lookup.results', 'Fallback time-window candidates are ready for selection', { messageReceived: tf.messageReceived, facilityCode: appliedFacilityFilter || undefined, halfWindowMinutes: tf.halfWindowMinutes, candidates: matching, logs: result.logs.length, saturated: result.saturated, facilityMismatch, ...recovery?.stats });
      } else if (lookup) {
        setTimeSearchHelp(undefined);
        const matches = intake.orders.filter(order => lookup.exactPon ? order.pon.trim() === lookup.query : matchesOrderQuery(order, lookup.query));
        matching = matches.length;
        if (lookup.detection) {
          const currentIds = new Set(intake.candidateIds);
          detectionCandidates = matches.flatMap(order => currentIds.has(order.id) && order.iguana
            ? [{ id: order.id, facility: order.facility, sender: order.iguana.sender, messageId: order.iguana.messageId }] : []);
          // Earlier bridges returned only pon. Keep their manual saved-order chooser.
          if (lookup.detection.hasPonList) {
            matching = detectionCandidates.length;
            onCandidatesChange?.(detectionCandidates);
          }
          // Opening the local review does not approve, advance, copy, or write.
          if (lookup.detection.singlePon && !lookup.phaseOne && matches.length === 1 && detectionCandidates.length === 1 &&
              !facilityConflict(lookup.detection.facilityCode, matches[0].facility) &&
              !matches[0].cancelled && !matches[0].cancelRxReceived && !matches[0].intakeHold &&
              !result.saturated && !result.channelMismatches && !schemaExtraCount && !intake.summary.quarantined &&
              !intake.events.some(event => event.warnings.length || event.kind.toLowerCase() !== 'newrx')) {
            openId = detectionCandidates[0].id;
          }
        }
        setEmptyLookup(matching || !lookup.query ? undefined : { query: lookup.query, exactPon: !!lookup.exactPon, detection: lookup.detection });
        diagnostics.emit('info', 'lookup.results', 'Order lookup completed', { query: lookup.query, exactPon: !!lookup.exactPon, candidates: matching, logs: result.logs.length, saturated: result.saturated });
      }
      if (lookup?.detection) onDetectionMatches?.(lookup.detection.started, detectionCandidates, openId);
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
            ? `Search complete: ${result.logs.length} logs · ${intake.summary.added} added · ${matching} matching. ${openId ? 'Translation opened for review.' : 'Choose a matching E‑Rx below.'}`
            : `Last fetch: ${result.logs.length} logs · ${intake.summary.added} added · ${intake.summary.quarantined} need investigation`);
      }

      if (lookup?.phaseOne && current()) {
        const detected = lookup.phaseOne.detected;
        const evaluate = () => evaluatePhaseOneAdvancement({
          detected,
          receipt: result.receipt,
          saturated: result.saturated,
          schemaExtraCount,
          channelMismatchCount: result.channelMismatches,
          events: intake.events,
          intakeSummary: intake.summary,
          orders: latestOrders.current,
          candidateIds: intake.candidateIds,
          edcs: latestEdcs.current,
          translate: order => translateClinicalSig({
            id: order.id,
            pon: order.pon,
            drugName: order.drug,
            rawProse: order.directions,
            defaultSigTemplate: order.defaultSig,
            primaryDiagnosisDescription: order.iguana?.primaryDiagnosisDescription,
            structuredSig: order.iguana?.structuredSig,
            sourceFormat: 'ncpdp_xml',
            traceId: `PHASE1_${order.iguana?.messageId ?? order.pon}`,
          }, { exclusions }),
        });
        const evaluation = evaluate();
        if (!evaluation.eligible) {
          diagnostics.emit('warn', 'phase1.hold', evaluation.message, { reason: evaluation.reason });
          setPhaseOneStatus(evaluation.message);
          return;
        }
        diagnostics.emit('info', 'phase1.eligible', 'Eligible for build and final order verification');
        setPhaseOneStatus('Phase 1: verifying connector build identity before invoking Process Request…');
        const preflight = await probeAdvancementIdentity();
        if (!current()) return;
        if (!preflight.ok) {
          const message = `Phase 1 hold (${preflight.reason}): connector/helper build identity could not be verified. Close old Sig-Assist tabs and restart the connector from the current ZIP.`;
          diagnostics.emit('warn', 'phase1.hold', message, { reason: preflight.reason });
          setPhaseOneStatus(message);
          return;
        }
        // Preflight crosses two network waits. A DocuTrack snapshot, order
        // cancellation, source revision or policy change can land in between.
        // Recheck immediately before dispatch, with no intervening await.
        const final = evaluate();
        if (!final.eligible || edcUnavailable.current || final.order !== evaluation.order ||
            policyRevision !== latestPolicy.current ||
            facilityConflict(detected.erxContext?.facilityCode, final.order.facility) ||
            detected.erxContext?.ambiguous) {
          const message = !final.eligible ? final.message : 'Phase 1 hold: order, policy, facility or DocuTrack evidence changed or is incomplete. Check before retrying.';
          diagnostics.emit('warn', 'phase1.hold', message, { reason: final.eligible ? 'ORDER_INELIGIBLE' : final.reason });
          setPhaseOneStatus(message);
          return;
        }
        // The bridge consumes the Work Queue token even on a rejected call.
        onDesktopDetected?.(undefined);
        phaseInFlight.current = 'dispatched';
        diagnostics.emit('info', 'phase1.dispatch', 'Requested a fresh queue check before Process Request');
        setPhaseOneStatus('Phase 1: invoking Process Request once in Framework…');
        try {
          const advance = await frameworkDesktop('process-request', {
            token: lookup.phaseOne.detected.token,
            pon: evaluation.order.pon,
            messageId: evaluation.order.iguana!.messageId,
            sender: evaluation.order.iguana!.sender,
            facility: evaluation.order.facility,
            eligibleNewRx: true,
            receipt: evaluation.receipt,
            identity: preflight.identity,
          }, controller.signal);
          if (!current()) return;
          if (advance.ok && advance.attempted === true && !advance.uncertain && advance.verified && advance.page &&
              Object.prototype.hasOwnProperty.call(PHASE_ONE_DESTINATIONS, advance.page)) {
            const destination = phaseOneDestinationLabel(advance.page);
            const matched = advance.destinationEvidence === 'source_matched';
            diagnostics.emit('info', 'phase1.advanced', 'Process Request invoked once and destination verified', {
              page: advance.page, destinationEvidence: matched ? 'source_matched' : 'page_only',
            });
            // A click may already have succeeded when the queue, policy or
            // discontinuation evidence changes. Never undo or repeat it.
            const handoff = evaluate();
            if (!handoff.eligible || edcUnavailable.current || handoff.order !== evaluation.order ||
                policyRevision !== latestPolicy.current) {
              const reason = !handoff.eligible ? handoff.reason : 'ORDER_INELIGIBLE';
              const message = `Framework advanced to ${destination}. Review handoff held (${reason}). Check the current order and discontinuation status. Do not repeat Process Request.`;
              diagnostics.emit('warn', 'phase1.hold', message, { reason });
              setPhaseOneStatus(message);
              return;
            }
            const next = advance.next;
            const mapped = matched && advance.page === 'directions' && next?.ok === true &&
              next.token && next.token !== detected.token && next.pon === evaluation.order.pon &&
              next.pons?.length === 1 && next.pons[0] === next.pon && (next.fields?.sig || next.fields?.times);
            if (mapped) onDesktopDetected?.(next);
            if (lookup.detection) onDetectionMatches?.(lookup.detection.started, detectionCandidates, evaluation.order.id);
            else select.current(evaluation.order.id);
            const evidence = !matched ? 'Only the screen was confirmed. Verify the order in Framework.'
              : mapped ? 'Source matched. Review the detected Directions fields before sending.' : 'Source matched.';
            setPhaseOneStatus(`Phase 1 complete: Process Request invoked once; Framework advanced to ${destination}. ${evidence} Stopped for technician review.`);
          } else if (advance.uncertain || advance.attempted !== false || advance.ok) {
            const message = 'Phase 1 uncertain (CHECK_FRAMEWORK): Process Request may have been invoked. Inspect Framework before taking any action; Sig-Assist will not retry.';
            diagnostics.emit('error', 'phase1.uncertain', message, { code: advance.code });
            setPhaseOneStatus(message);
          } else {
            const why = advance.code === 'HELPER_CHANGED' ? 'The connector or helper changed. Reopen the current build.'
              : advance.code === 'BUSY' ? 'Another desktop operation was in progress.'
              : queueRecheckMessage(advance);
            const message = `Phase 1 hold (${advance.code || 'QUEUE_CHANGED'}): ${why} No click was attempted.`;
            diagnostics.emit('warn', 'phase1.hold', message, { code: advance.code, ...queueRecheckDetails(advance) });
            setPhaseOneStatus(message);
          }
        } catch {
          const message = 'Phase 1 uncertain (CHECK_FRAMEWORK): connector failed while invoking Process Request. Inspect Framework before retrying; Sig-Assist will not retry.';
          diagnostics.emit('error', 'phase1.uncertain', message);
          setPhaseOneStatus(message);
        }
      }
    } catch (error) {
      if (controller.signal.aborted || generation !== lookupGeneration.current) return;
      else {
        if (lookup?.phaseOne) {
          setPhaseOneStatus('Full Auto stopped before dispatch. The order lookup or eligibility check failed.');
          diagnostics.emit('warn', 'phase1.hold', 'Lookup or eligibility check failed', { reason: 'LOOKUP_FAILED' });
        }
        failures.current++;
        diagnostics.emit('error', 'query.failed', 'Intake fetch failed; queue is unchanged', { error: String(error), consecutiveFailures: failures.current });
        setStatus(error instanceof Error ? error.message : String(error));
      }
    } finally { phaseInFlight.current = 'idle'; active.current = false; setBusy(false); }
  }, [applyLogs, capture, config, diagnostics, exclusions, policyRevision, onSearchChange, onCandidatesChange, onDetectionMatches, onDesktopDetected]);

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
    downloadSummary(connectorSummary(diagnostics.events, diagnostics.dropped, summary?.unreadableMessages, autoLogs.latestScan));
  }

  function exportAllLogs() {
    try {
      const bundle = autoLogs.bundle(diagnostics.events, diagnostics.dropped, traceLogger.getEvents(), summary?.unreadableMessages);
      downloadSummary(bundle);
      toast.success(bundle.attemptCount ? 'Full Auto diagnostics exported without order text or identifiers.'
        : 'Diagnostics exported. No Full Auto attempts recorded in this session.');
    } catch {
      toast.error('Could not download the logs. Keep this page open and try exporting again.');
    }
  }

  function exportPrivateBundle() {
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
  function lookup(query: string, days?: number, exactPon = false, phaseOne?: { detected: FrameworkDetection }, detection?: DetectionAttempt) {
    clearCandidates(); onLookupStart(); setEmptyLookup(undefined);
    if (detection?.hasPonList) { setCandidateView(true); onCandidatesChange?.([]); }
    void runQuery({ detection, query: query.trim(), days, exactPon, ...(phaseOne ? { phaseOne } : {}) });
  }
  function lookupByReceivedTime(messageReceived: string, facilityCode?: string, halfWindowMinutes = 15, detection?: DetectionAttempt) {
    const win = buildReceivedTimeWindow(messageReceived, halfWindowMinutes);
    if (!win) return;
    clearCandidates(); onLookupStart(); setEmptyLookup(undefined);
    // A pending or failed fallback must not present saved orders as matches.
    setCandidateView(true);
    onCandidatesChange?.([]);
    void runQuery({ detection, query: '', timeFallback: { ...win, messageReceived, facilityCode, halfWindowMinutes } });
  }
  return <>{renderQueueTools?.(pon => {
    if (busy || desktopBusy || polling) return;
    onDesktopDetected?.(undefined);
    onSearchChange(pon);
    if (canLive && ready !== false) lookup(pon, undefined, true);
  }, verifyEdcs)}<section className="rounded-lg border border-primary/40 bg-card p-4" aria-label="Find E-Rx">
    <h3 className="font-semibold">Find E‑Rx</h3>
    <div className="mt-3 space-y-3">
      <FrameworkDetect disabled={!canLive || busy || polling || ready === false}
        onExportAllLogs={exportAllLogs}
        onDiagnosticScan={(automatic, evidence) => autoLogs.scan(automatic, evidence)}
        onAutoFailure={() => {
          phaseInFlight.current = 'idle';
          diagnostics.emit('warn', 'phase1.hold', 'Full Auto could not acquire Framework', { reason: 'WINDOW_UNAVAILABLE' });
        }}
        onDesktopBusyChange={setDesktopBusy}
        desktopAbortRef={desktopAbort}
        phaseOneStatus={phaseOneStatus}
        onStart={isPhaseOne => {
          if (isPhaseOne) {
            diagnostics.emit('info', 'phase1.begin', 'Locating the active Work Queue');
          }
          phaseInFlight.current = isPhaseOne ? 'reading' : 'idle'; detectStarted.current = performance.now(); clearCandidates(); setEmptyLookup(undefined); setCandidateView(true); onCandidatesChange?.([]); onSearchChange(''); onLookupStart(); setPhaseOneStatus(''); onDesktopDetected?.(undefined); }}
        onDetected={(result, options) => {
          onDesktopDetected?.(result);
          const isPhaseOne = options?.autoProcess === true;
          if (isPhaseOne) diagnostics.emit('info', 'phase1.scan', 'Work Queue scan returned', { queueReady: result.queueReady === true });
          const detection = { facilityCode: result.erxContext?.facilityCode, started: detectStarted.current ?? performance.now(), hasPonList: Array.isArray(result.pons), singlePon: !receivedTimeFallbackHold(result.erxContext) && !!result.pon && result.pons?.length === 1 && result.pons[0] === result.pon };
          if (result.pon) {
            onSearchChange(result.pon);
            if (isPhaseOne && result.queueReady !== true) {
              const reason = result.queueHold || 'QUEUE_NOT_ARMED';
              const warning = result.queueWarning;
              const explanation = warning && ({
                EPCS_WARNING: 'Framework shows an EPCS warning field.',
                HL7_WARNING: 'Framework shows an HL7 warning field.',
                DIALOG: 'Framework shows a dialog or popup.',
                NESTED_WINDOW: 'Framework shows an unrecognized child window.',
                CHECK_FAILED: 'The Framework warning check could not finish.',
              })[warning];
              diagnostics.emit('warn', 'phase1.hold', 'Work Queue verification stopped before dispatch', { reason, warning });
              setPhaseOneStatus(`Phase 1 hold (${reason}): ${explanation || 'Framework Work Queue is not armed for automatic Process Request.'} No click attempted. Checking Iguana for manual review.`);
              lookup(result.pon, undefined, true, undefined, { ...detection, singlePon: false });
            } else {
              if (isPhaseOne) setPhaseOneStatus('Full Auto is matching the order in Iguana and checking the translation…');
              lookup(result.pon, undefined, true, isPhaseOne ? { detected: result } : undefined, detection);
            }
          } else {
            if (isPhaseOne) {
              phaseInFlight.current = 'idle';
              diagnostics.emit('warn', 'phase1.hold', 'Single PON unavailable', { reason: result.queueHold || 'PON_UNAVAILABLE' });
              setPhaseOneStatus('Phase 1 hold: verified single PON was not readable from Framework. Ambiguous or time-only matches stay with the technician.');
            }
            if (!result.pons?.length && result.erxContext?.messageReceived && !receivedTimeFallbackHold(result.erxContext)) {
              lookupByReceivedTime(result.erxContext.messageReceived, result.erxContext.facilityCode, 15, detection);
            }
          }
        }} />
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); if (canLive && !busy && !desktopBusy && !polling && ready !== false && searchQuery.trim()) lookup(searchQuery); }}>
        <label className="flex-1 min-w-56 text-sm space-y-1"><span>PON, patient reference, facility or drug</span>
          <input className={reviewInputClass} value={searchQuery} placeholder="Paste the PON from Framework…" autoComplete="off" disabled={(busy || desktopBusy) && !polling} onChange={event => { clearCandidates(); onSearchChange(event.target.value); setEmptyLookup(undefined); }} />
        </label>
        <button type="submit" className={`${reviewButtonClass} bg-primary text-primary-foreground`} disabled={!canLive || busy || desktopBusy || polling || ready === false || !searchQuery.trim()}>Find E-Rx</button>
        <button type="button" className={reviewButtonClass} disabled={!canLive || busy || desktopBusy || polling || ready === false} onClick={() => { onSearchChange(''); lookup(''); }}>Load recent E-Rx</button>
        {(searchQuery || candidateView) && <button type="button" className={reviewButtonClass} disabled={(busy || desktopBusy) && !polling} onClick={() => { clearCandidates(); onSearchChange(''); setEmptyLookup(undefined); }}>Show all saved</button>}
      </form>
      <p className="text-sm text-muted-foreground">One field is enough. Saved orders filter as you type; Find E-Rx also checks Iguana. Select the matching order to load its details and SIG.</p>
      {emptyLookup !== undefined && emptyLookup.query === searchQuery.trim() && <div className="text-sm space-y-2" role="status"><p>No matching orders are loaded for the current time window.</p><button className={reviewButtonClass} disabled={!canLive || busy || desktopBusy || polling} onClick={() => lookup(searchQuery, 7, emptyLookup.exactPon, undefined, emptyLookup.detection)}>Search the last 7 days</button></div>}
      {timeSearchHelp && <div className="text-sm space-y-2" role="status">
        {timeSearchHelp.facilityMismatch
          ? <p className="font-semibold text-amber-800 dark:text-amber-300">No result matches the Framework facility. The list shows nearby times only. Verify the facility and PON in Framework.</p>
          : <p>No eligible E-Rx candidates were returned within ±{timeSearchHelp.halfWindowMinutes >= 60 ? `${Math.round(timeSearchHelp.halfWindowMinutes / 60)} hours` : `${timeSearchHelp.halfWindowMinutes} minutes`} of Framework’s Received time ({timeSearchHelp.messageReceived}).</p>}
        <div className="flex flex-wrap gap-2">
          {timeSearchHelp.halfWindowMinutes < 120 && <button type="button" className={reviewButtonClass} disabled={!canLive || busy || desktopBusy || polling} onClick={() => lookupByReceivedTime(timeSearchHelp.messageReceived, timeSearchHelp.facilityCode, 120)}>Widen time search (±2 hours)</button>}
          <button type="button" className={reviewButtonClass} disabled={!canLive || busy || desktopBusy || polling} onClick={() => { onSearchChange(''); lookup('', 2, false); }}>Search the last 2 days</button>
        </div>
      </div>}
      <p className="text-sm" role="status">{polling ? 'Polling · ' : ''}{status}</p>
      {summary && summary.quarantined > 0 && <div role="alert" className="rounded-md border border-destructive p-3 text-sm space-y-1">
        <p className="font-semibold">{summary.quarantined} intake {summary.quarantined === 1 ? 'event needs' : 'events need'} investigation across the last batch.</p>
        <p>Unmatched cancellations {summary.unmatchedCancellations} · Unreadable messages {summary.unreadableMessages} · Other holds {summary.otherHolds}</p>
        <p>Verify the order and cancellation status in Framework. For details, open Capture import and diagnostics and choose Export connector diagnostics.</p>
      </div>}
      <div className="flex gap-2 flex-wrap">
        <button className={reviewButtonClass} disabled={!canLive || busy || desktopBusy || polling || ready === false} onClick={() => { clearCandidates(); cursor.current = ''; setEmptyLookup(undefined); setPolling(true); }}>Start polling</button>
        <button className={reviewButtonClass} disabled={!busy && !desktopBusy && !polling} onClick={stopIntake}>Stop intake</button>
      </div>
      {!canLive && <p className="text-sm">Search saved orders here, or launch Start-Iguana-Connector.bat to find live E‑Rx orders.</p>}
      <details><summary className="cursor-pointer text-sm">Capture import and diagnostics</summary>
      <div className="flex gap-3 flex-wrap items-center">
        <label className={`${reviewButtonClass} cursor-pointer`}>Import HAR / log XML
          <input aria-label="Import Iguana capture" className="hidden" type="file" accept=".har,.json,.xml,.txt" disabled={busy || desktopBusy || polling || ready === false} onChange={event => { const file = event.target.files?.[0]; if (file) void importFile(file); event.target.value = ''; }} />
        </label>
        <button className={reviewButtonClass} onClick={exportBundle}>Export connector diagnostics</button>

      </div>
      <p className="text-xs text-muted-foreground">Connector diagnostics include the latest Full Auto scan and intake events. Identifiers, order text and payloads are omitted. Export before closing this page.</p>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer">Private connector export (contains patient data)</summary>
        <p>Keep this copy local. Includes the queue, connection settings and unfiltered diagnostic events. Payload recording keeps up to 20 snapshots of 1 MB each.</p>
        <label className="text-sm flex items-center gap-2"><input type="checkbox" role="switch" checked={includePayloads} onChange={event => setIncludePayloads(event.target.checked)} />Include payload evidence</label>
        <button type="button" className={reviewButtonClass} onClick={exportPrivateBundle}>Export private connector data</button>
      </details>
      {summary && <p className="text-sm">Added {summary.added} · revised {summary.revised} · duplicates {summary.duplicates} · CancelRx notices {summary.cancelled} · status events {summary.ignored} · investigate {summary.quarantined}</p>}
      </details>
      <details>
        <summary className="cursor-pointer text-sm">Live connection settings</summary>
        <fieldset disabled={busy || desktopBusy || polling} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
          {(['serverUrl', 'username', 'password', 'channel', 'after', 'before', 'filter'] as const).map(field => <label key={field} className="text-sm space-y-1">
            <span>{{ serverUrl: 'Iguana base URL', username: 'Username', password: 'Password', channel: 'Channel', after: 'After · Iguana server time', before: 'Before · optional server time', filter: 'Text / PON filter · optional' }[field]}</span>
            <input className={reviewInputClass} type={field === 'password' ? 'password' : 'text'} autoComplete="off" value={config[field]} placeholder={field === 'serverUrl' ? 'Use site profile or enter server URL' : field === 'after' || field === 'before' ? 'YYYY/MM/DD HH:MM:SS' : undefined} onChange={event => { cursor.current = ''; const nextValue = event.target.value; setConfig(value => ({ ...value, [field]: nextValue, ...((field === 'username' || field === 'password') && nextValue && value.authMode === 'login-page' ? { authMode: 'parameters' as const } : {}) })); }} />
          </label>)}
          <div className="text-sm space-y-1"><label htmlFor="iguana-auth-mode">Authentication mode</label><select id="iguana-auth-mode" className={reviewInputClass} value={config.authMode} onChange={event => setConfig(value => ({ ...value, authMode: event.target.value as ConnectorConfig['authMode'] }))}><option value="login-page">Automatic site connection</option><option value="parameters">Enter credentials · Iguana API</option><option value="basic">Enter credentials · HTTP Basic</option></select></div>
          <label className="text-sm space-y-1"><span>Log limit · 1–5000</span><input className={reviewInputClass} type="number" min={1} max={5000} value={config.limit} onChange={event => setConfig(value => ({ ...value, limit: Number(event.target.value) }))} /></label>
        </fieldset>
        <p className="text-xs text-muted-foreground my-3">The connector checks access in the background. Use Find E-Rx or Load recent E-Rx normally. These settings are for support. After starts at yesterday’s midnight on this computer; adjust it if Iguana uses a different clock. Keep the connector window open. Polls run every 15 seconds with retry backoff. A full query pauses polling. Leaving Order Queue stops polling.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button className={reviewButtonClass} disabled={busy || desktopBusy || polling} onClick={() => { cursor.current = ''; setConfig(value => ({ ...value, after: yesterdayMidnight(), before: '' })); }}>Use yesterday’s midnight</button>
          <button className={reviewButtonClass} disabled={!canLive || busy || desktopBusy || polling || ready === false} title={!canLive ? 'Launch Start-Iguana-Connector.bat to enable live fetching (file:// cannot reach the local connector).' : undefined} onClick={() => { clearCandidates(); cursor.current = ''; void runQuery(); }}>Fetch once</button>
          {!canLive && <span className="text-xs text-amber-800 dark:text-amber-300">Offline page (file://) — launch Start-Iguana-Connector.bat to enable Fetch once.</span>}
        </div>
      </details>
      <details><summary className="cursor-pointer text-sm">Recent intake diagnostics ({diagnostics.events.length} retained · {diagnostics.dropped} dropped)</summary>
        <div className="max-h-56 overflow-auto text-xs font-mono mt-2 space-y-1">{diagnostics.events.slice(-40).reverse().map(event => <p key={event.seq} className={event.level === 'error' ? 'text-red-400' : event.level === 'warn' ? 'text-amber-400' : ''}>{event.timestamp} [{event.level}] {event.stage}: {event.message}</p>)}</div>
      </details>
    </div>
  </section></>;
}
