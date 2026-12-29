import { recordOrderWorkflow } from '../lib/diagnostics/orderWorkflow';
import type { LookupCandidate } from '../lib/iguana/timeWindow';
import { formatIguanaDateForFramework } from '../lib/iguana/types';
import { useCallback, useLayoutEffect, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { translateFreeTextSig } from '../lib/sigEngine';
import { cancelOrder, editDraft, orderKey, saveOrder, sourceStamp, type OrderSource, type QueueOrder } from '../lib/orderQueue';
import { budgetForPart, copyBlockReason, currentScaleBudget, finalSig, reviewStamp } from '../lib/reviewPolicy';
import { useReviewSession } from '../hooks/use-review-session';
import { SigReviewPanel, reviewButtonClass, reviewInputClass } from './SigReviewPanel';
import { parseInboundOrder } from '../lib/clinical/inboundParser';
import { HL7_SAMPLE } from '../lib/clinical/fixtures';
import { getCachedClinicalSig, translateClinicalSig } from '../lib/clinical/clinicalEngine';
import type { ClinicalSigResult } from '../lib/clinical/types';
import { AbnormalityBanner } from './AbnormalityBanner';
import { MultiOrderCards } from './MultiOrderCards';
import { traceLogger } from '../lib/diagnostics/traceLogger';
import { addDemoOrders, DEMO_ORDERS } from '../lib/demoOrders';
import { DiscrepancyPanel } from './DiscrepancyPanel';
import { DiscrepancyArchive } from './DiscrepancyArchive';
import { IguanaConnectorPanel } from './IguanaConnectorPanel';
import { matchesOrderQuery } from '../lib/orderSearch';
import { AdministrationTimes, FrameworkTransfer } from './FrameworkDesktop';
import { FullAutoIncidentPanel } from './FullAutoIncidentPanel';
import type { FrameworkDetection } from '../lib/frameworkDesktop';
import { orderDatasetInput, queueSigSample } from '../lib/sigDatasetCapture';
import { SigDatasetConfirmation } from './SigDatasetPanel';
import { captureFeedbackCorrection } from '../lib/translationFeedback';
import type { TranslationFeedbackSnapshot } from '../lib/translationFeedbackModel';

import { DocuTrackQueue, EdcWarning } from './DocuTrackQueue';
import { edcMatch, type EdcSnapshot } from '../lib/docutrackQueue';
import { edcEvidenceKey, type EdcDispositionEvidence } from '../lib/iguana/edcDisposition';

const emptySource: OrderSource = { facility: '', patientRef: '', pon: '', drug: '', directions: '' };
const sample: OrderSource = { facility: 'DEMO-FACILITY', patientRef: 'DEMO-RESIDENT', pon: 'DEMO-PON-001', drug: 'Example medication 10 mg tablet', directions: 'Take 1 tablet by mouth twice daily for 7 days.' };

function orderScaleBudget(order: QueueOrder, clinical?: ClinicalSigResult) {
  const parts = clinical?.subOrders ?? [];
  return currentScaleBudget(order.directions, order.drug, [clinical?.primarySig || '', ...parts.map(part => part.suggestedSig)],
    parts.length > 1 ? parts.map(part => order.subOrderDrafts?.[part.id] ?? part.suggestedSig) : [order.draft]);
}

export function OrderQueueView() {
  const { orders, setOrders, exclusions, policyRevision } = useReviewSession();
  const [form, setForm] = useState<OrderSource>(emptySource);
  const [selectedId, setSelectedId] = useState<string>();
  const [reviseId, setReviseId] = useState<string>();
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<LookupCandidate[]>();
  const pendingTranslation = useRef<{ started: number; matches: LookupCandidate[] }>();
  const [translationTime, setTranslationTime] = useState<{ id: string; revision: number; ms: number }>();
  const updateCandidates = useCallback((value: LookupCandidate[] | undefined) => {
    pendingTranslation.current = undefined;
    setTranslationTime(undefined);
    setCandidates(value);
  }, []);
  const onDetectionMatches = useCallback((started: number, matches: LookupCandidate[], openId?: string) => {
    pendingTranslation.current = { started, matches };
    if (openId) setSelectedId(openId);
  }, []);
  const [desktop, setDesktop] = useState<FrameworkDetection>();
  const [edcs, setEdcs] = useState<EdcSnapshot>();
  // A refresh clears the old snapshot before the replacement read finishes.
  // A failed/incomplete read must not silently remove an existing veto.
  const [edcRefreshPending, setEdcRefreshPending] = useState(false);
  const [edcEvidence, setEdcEvidence] = useState<Record<string, EdcDispositionEvidence>>({});
  const selected = orders.find(order => order.id === selectedId);
  const selectedEdc = edcs && selected && edcMatch(edcs.documents, selected, orders);
  const lookupEdc = edcs && !selected && query.trim() && edcMatch(edcs.documents, { pon: query }, orders);
  const edcPons = useMemo(() => new Set(edcs?.documents.map(doc => doc.pon)), [edcs]);
  const selectedDirections = selected?.directions;
  const selectedDrug = selected?.drug;
  const selectedDefaultSig = selected?.defaultSig;
  const selectedDiagnosis = selected?.iguana?.primaryDiagnosisDescription;
  const selectedStructuredSig = selected?.iguana?.structuredSig;
  const parsed = useMemo(() => selectedDirections === undefined ? undefined : translateFreeTextSig(selectedDirections, { drug: selectedDrug ?? '', defaultSig: selectedDefaultSig }), [selectedDirections, selectedDrug, selectedDefaultSig]);
  function getOrderTraceId(order: QueueOrder): string {
    return `ORD_${order.id}_R${order.revision}`;
  }

  const clinicalResult = useMemo(() => {
    if (!selected) return undefined;
    const traceId = getOrderTraceId(selected);
    return getCachedClinicalSig({
      id: selected.id,
      pon: selected.pon,
      drugName: selected.drug,
      rawProse: selected.directions,
      defaultSigTemplate: selected.defaultSig,
      primaryDiagnosisDescription: selectedDiagnosis,
      structuredSig: selectedStructuredSig,
      sourceFormat: 'manual_text',
      traceId
    }, { exclusions });
  }, [selected, selectedDiagnosis, selectedStructuredSig, exclusions]);
  useLayoutEffect(() => {
    const attempt = pendingTranslation.current;
    if (!attempt || !clinicalResult?.primarySig || !selected?.iguana || !attempt.matches.some(match =>
      match.id === selected.id && match.sender === selected.iguana?.sender && match.messageId === selected.iguana?.messageId)) return;
    pendingTranslation.current = undefined;
    const elapsedMs = Math.round(performance.now() - attempt.started);
    setTranslationTime({ id: selected.id, revision: selected.revision, ms: elapsedMs });
    traceLogger.log('intake', 'INFO', 'IguanaConnector', 'Time to translation', { elapsedMs });
  }, [clinicalResult, selected]);
  const structuredSplit = selectedStructuredSig?.relationship === 'AND' && (clinicalResult?.subOrders.length ?? 0) > 1;
  const selectedScaleBudget = selected ? orderScaleBudget(selected, clinicalResult) : undefined;
  const baselineSig = useMemo(() => selectedDirections === undefined ? undefined : getCachedClinicalSig({
    id: selected?.id || 'dataset-baseline', pon: selected?.pon || '', drugName: selectedDrug || '', rawProse: selectedDirections,
    defaultSigTemplate: selectedDefaultSig, primaryDiagnosisDescription: selectedDiagnosis, structuredSig: selectedStructuredSig, sourceFormat: 'manual_text',
  }).primarySig, [selectedDirections, selectedDrug, selectedDefaultSig, selectedDiagnosis, selectedStructuredSig, selected?.id, selected?.pon]);
  // Titles/categories are stable; finding IDs may contain source identities or
  // timestamps and therefore do not belong in the refinement export.
  const datasetWarnings = clinicalResult?.abnormalities.map(finding => `${finding.tier}: ${finding.title}`);
  const ratingSource: Omit<TranslationFeedbackSnapshot, 'presentedSig' | 'currentDraft'> | undefined = selected ? {
    orderKey: selected.id, pon: selected.pon, drugName: selected.drug, rawProse: selected.directions,
    generatedSig: baselineSig || '', preferences: { exclusions, policyRevision },
    context: { source: 'queue', revision: selected.revision, exclusions, policyRevision, defaultSigTemplate: selected.defaultSig,
      iguana: selected.iguana, abnormalities: clinicalResult?.abnormalities,
      diagnostics: { facility: selected.facility, patientRef: selected.patientRef },
      subOrders: clinicalResult?.subOrders.map(sub => ({ id: sub.id, label: sub.label, suggestedSig: sub.suggestedSig })) },
  } : undefined;

  const lastObservedSelection = useRef<string>();
  useEffect(() => {
    const key = selected ? JSON.stringify([selected.id, selected.revision]) : undefined;
    if (selected && key !== lastObservedSelection.current) recordOrderWorkflow('queue_selected', selected);
    lastObservedSelection.current = key;
    if (selected) {
      traceLogger.info('ui', 'OrderQueueView', 'Selected queue order evaluated', {
        id: selected.id,
        pon: selected.pon,
        drug: selected.drug,
        revision: selected.revision
      }, undefined, getOrderTraceId(selected));
    }
  }, [selected]);

  const byId = useMemo(() => new Map(orders.map(order => [order.id, order])), [orders]);
  const filtered = candidates === undefined
    ? orders.filter(order => matchesOrderQuery(order, query)).map(order => ({ order, logTime: undefined }))
    : candidates.flatMap(({ id, messageId, sender, logTime }) => {
        const order = byId.get(id);
        if (!order?.iguana || order.iguana.sender !== sender || order.iguana.messageId !== messageId ||
            order.cancelled || order.cancelRxReceived || order.intakeHold) return [];
        return [{ order, logTime }];
      });

  const facilityHint = desktop?.erxContext?.facilityCode?.trim().toLowerCase();
  const facilityMismatch = !!facilityHint && !!candidates?.length && !candidates.some(c => c.facility.trim().toLowerCase() === facilityHint);
  const timeOnly = facilityMismatch && candidates.some(c => c.logTime);

  function submit(event: FormEvent) {
    event.preventDefault();
    try {
      const orderId = orderKey(form);
      const traceId = `ORD_${orderId}_R${reviseId ? 'REV' : '1'}`;
      const clinical = translateClinicalSig({
        id: orderId,
        pon: form.pon,
        drugName: form.drug,
        rawProse: form.directions,
        defaultSigTemplate: form.defaultSig,
        primaryDiagnosisDescription: form.iguana?.primaryDiagnosisDescription,
        structuredSig: form.iguana?.structuredSig,
        sourceFormat: 'manual_text',
        traceId
      }, { exclusions });
      const sig = clinical.primarySig;
      const next = saveOrder(orders, form, sig, reviseId);
      setOrders(next);
      setSelectedId(orderKey(form));
      setForm(emptySource);
      setReviseId(undefined);
      traceLogger.info('ui', 'OrderQueueView', 'Order saved for review in queue', { pon: form.pon, drug: form.drug, sig }, undefined, traceId);
      toast.success(next === orders ? 'This exact order is already in the queue.' : 'Order saved for review.');
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      traceLogger.error('ui', 'OrderQueueView', 'Failed to save order to queue', { pon: form.pon }, { name: err.name, message: err.message });
      toast.error(err.message || 'Unable to save the order.');
    }
  }

  function updateSelected(update: (order: QueueOrder) => QueueOrder) {
    setOrders(items => items.map(order => order.id === selectedId ? update(order) : order));
  }

  const orderStatusMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const order of orders) {
      if (order.intakeHold) { map.set(order.id, 'Intake needs investigation'); continue; }
      if (order.cancelled) {
        map.set(order.id, 'Cancelled');
        continue;
      }
      // Unapproved orders always need review. Translating every waiting row just
      // to rediscover that status thrashes the clinical cache on large queues.
      // The selected order is still translated; approved parts are revalidated below.
      if (!order.approved && !Object.values(order.subOrderApprovals || {}).some(Boolean)) {
        map.set(order.id, 'Needs review');
        continue;
      }
      try {
        const clinical = getCachedClinicalSig({
          id: order.id,
          pon: order.pon,
          drugName: order.drug,
          rawProse: order.directions,
          defaultSigTemplate: order.defaultSig,
          primaryDiagnosisDescription: order.iguana?.primaryDiagnosisDescription,
          structuredSig: order.iguana?.structuredSig,
          sourceFormat: 'manual_text',
          traceId: getOrderTraceId(order),
        }, { exclusions });
        const scaleBudget = orderScaleBudget(order, clinical);
        if (clinical.subOrders.length > 1) {
          let allApproved = true;
          let allCopied = true;
          for (const [index, sub] of clinical.subOrders.entries()) {
            const draftSig = order.subOrderDrafts?.[sub.id] ?? sub.suggestedSig;
            const approval = order.subOrderApprovals?.[sub.id];
            if (!approval) {
              allApproved = false;
              allCopied = false;
              break;
            }
            const block = copyBlockReason(sub.suggestedSig, draftSig, exclusions, approval, false, policyRevision, budgetForPart(scaleBudget, index));
            if (block) {
              allApproved = false;
              allCopied = false;
              break;
            }
            if (!order.subOrderCopied?.[sub.id] || order.subOrderCopied[sub.id] !== approval) {
              allCopied = false;
            }
          }
          if (!allApproved) {
            map.set(order.id, 'Needs review');
          } else {
            map.set(order.id, allCopied ? 'Copied' : 'Reviewed');
          }
          continue;
        }
      } catch {
        // fallback to single order logic
      }

      const stamp = reviewStamp(sourceStamp(order), order.draft, exclusions, policyRevision);
      if (copyBlockReason(sourceStamp(order), order.draft, exclusions, order.approved, false, policyRevision, orderScaleBudget(order))) {
        map.set(order.id, 'Needs review');
      } else {
        map.set(order.id, order.copied === stamp ? 'Copied' : 'Reviewed');
      }
    }
    return map;
  }, [orders, exclusions, policyRevision]);

  const status = (order: QueueOrder) => orderStatusMap.get(order.id) ?? 'Needs review';

  return <div className="p-4 md:p-6 space-y-5 max-w-[1500px] mx-auto">
    <div className="flex flex-wrap justify-between items-start gap-3">
      <div>
        <h2 className="text-xl font-semibold">Order review queue <small className="text-xs text-muted-foreground">v{__SIG_ASSIST_VERSION__}</small></h2>
        <p className="text-sm text-muted-foreground mt-1">Detect or find the incoming E‑Rx, review its SIG and administration times, then copy or send to Framework.</p>
        <p className="text-xs text-muted-foreground mt-1">Orders are saved in browser cache or your connected folder and restored after reload. Clear orders removes the saved queue.</p>
      </div>
      <button className={reviewButtonClass} disabled={!orders.length} onClick={() => {
        if (!window.confirm('Clear all orders and review history from this tab and its saved queue?')) return;
        setOrders([]); setCandidates(undefined); setSelectedId(undefined); setReviseId(undefined); setForm(emptySource);
      }}>Clear orders</button>
    </div>
    <IguanaConnectorPanel searchQuery={query} edcs={edcs} edcRefreshPending={edcRefreshPending} onCandidatesChange={updateCandidates} onDetectionMatches={onDetectionMatches} renderQueueTools={(find, verify) => <>
      <DocuTrackQueue snapshot={edcs} onCapture={snapshot => { setEdcs(snapshot); setEdcRefreshPending(!snapshot); }} onFind={find} onVerify={verify} evidence={edcEvidence} onEvidenceChange={setEdcEvidence} />
      {lookupEdc && edcs && <EdcWarning match={lookupEdc} snapshot={edcs} evidence={edcEvidence} />}
    </>}
      onDesktopDetected={setDesktop}
      onSearchChange={value => { setQuery(value); setSelectedId(undefined); setReviseId(undefined); setForm(emptySource); }}
      onLookupStart={() => { setSelectedId(undefined); setReviseId(undefined); setForm(emptySource); }}
      onSelect={id => { if (!query.trim()) setSelectedId(current => current ?? id); }} />
    <FullAutoIncidentPanel />
    <div className="grid lg:grid-cols-[280px_minmax(0,1fr)] gap-5">
      <section aria-label="Orders" className="space-y-3">
        <h3 className="font-semibold">{timeOnly ? 'Nearby times at other facilities' : 'Choose the matching E‑Rx'}</h3>
        <p className="text-xs text-muted-foreground">{filtered.length} {timeOnly ? 'by time only' : 'matching'} · {orders.length} saved orders · {orders.filter(order => status(order) === 'Needs review').length} need review</p>
        {facilityMismatch && <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Facility mismatch. Confirm the PON in Framework before choosing.</p>}
        {candidates?.some(candidate => candidate.logTime) && !timeOnly && <p className="text-xs">Closest Iguana log times first. Verify the patient, facility and order before choosing.</p>}
        <ul className="space-y-2">{filtered.map(({ order, logTime }) => <li key={order.id}><button onClick={() => setSelectedId(order.id)} aria-pressed={selectedId === order.id} className={`w-full text-left rounded-lg border p-3 ${selectedId === order.id ? 'border-primary bg-primary/10' : 'border-border bg-card'}`}>
          <span className="block font-semibold">{order.drug || 'Drug not supplied'}</span>
          <span className="block font-mono font-semibold break-all">{order.pon}</span>
          <span className="block text-xs text-muted-foreground break-all">{order.facility} · {order.patientRef}</span>
          <span className="block text-sm line-clamp-2 mt-1">{order.directions}</span>
          {logTime && <span className="block text-xs font-semibold mt-1">Iguana log · {logTime}</span>}
          {order.iguana?.sentTime && <span className="block text-xs text-muted-foreground mt-1">Source: {order.iguana.sentTime}</span>}
          <span className="block text-xs mt-2">Revision {order.revision} · {status(order)}</span>
          {edcPons.has(order.pon) && <strong className="block text-red-600">DocuTrack E-DC · check PON{edcs?.documents.some(doc => doc.pon === order.pon && !!edcEvidence[edcEvidenceKey(doc)]?.outboundSeen) ? ' · outbound activity requires review' : ''}</strong>}
          {order.cancelRxReceived && <strong className="block text-amber-600">Iguana CancelRx received</strong>}
        </button></li>)}</ul>
        {!filtered.length && <p className="text-sm text-muted-foreground">No orders to display.</p>}
      </section>
      <section aria-label="Selected order review" className="min-w-0 rounded-lg border border-border bg-card p-4 md:p-5 space-y-4">
        {selected ? <>
          {translationTime?.id === selected.id && translationTime.revision === selected.revision && <p className="text-xs text-muted-foreground">Time to translation (TTT) · {translationTime.ms} ms</p>}
          <div className="flex justify-between flex-wrap gap-2">
            <h3 className="font-semibold break-all">PON {selected.pon} · revision {selected.revision}</h3>
            <span className="text-sm">{status(selected)}</span>
          </div>
          <p className="text-sm break-all">{selected.facility} · {selected.patientRef} · {selected.drug || 'Drug not supplied'}</p>
          {selectedEdc && edcs && <EdcWarning match={selectedEdc} snapshot={edcs} evidence={edcEvidence} />}
          {selected.cancelRxReceived && <p role="alert" className="border-2 border-amber-500 rounded-md p-3 font-semibold">Iguana received a CancelRx for this order. Check Richmond Process for the E-DC and confirm the NewRx is still pending in Framework.</p>}
          {selected.cancelled && selected.iguana && !selected.manualCancellation && <button className={reviewButtonClass} onClick={() => {
            if (window.confirm('This older order has a saved cancellation of unknown origin. Resume local review after checking both systems?')) updateSelected(o => ({ ...o, legacyReleased: true, cancelled: false, approved: undefined, copied: undefined, subOrderApprovals: undefined, subOrderCopied: undefined }));
          }}>Resume review of legacy cancellation</button>}
          {selected.intakeHold && <p role="alert" className="text-sm text-amber-400">{selected.intakeHold}</p>}
          {selected.iguana && <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">Incoming prescription fields</summary>
            <dl className="grid sm:grid-cols-2 gap-2 text-sm mt-2">
              <div><dt className="text-muted-foreground">NDC / strength</dt><dd>{selected.iguana.ndc || 'Not supplied'} / {selected.iguana.strength || 'Not supplied'}</dd></div>
              <div><dt className="text-muted-foreground">Dose / route / frequency</dt><dd>{[selected.iguana.dose, selected.iguana.doseUnit, selected.iguana.route, selected.iguana.frequency].filter(Boolean).join(' · ') || 'Not supplied'}</dd></div>
              <div><dt className="text-muted-foreground">Quantity / Days supply</dt><dd>{selected.iguana.quantity ? [selected.iguana.quantity, selected.iguana.quantityUom].filter(Boolean).join(' ') : 'Not supplied'} / {selected.iguana.daysSupply ? `${selected.iguana.daysSupply}d` : 'Not supplied'}</dd></div>
              <div><dt className="text-muted-foreground">Start / effective / stop date</dt><dd>{selected.iguana.startDate || 'Not supplied'} / {selected.iguana.effectiveDate || 'Not supplied'} / {selected.iguana.stopDate || 'Not supplied'}</dd></div>
              {(selected.iguana.refills || selected.iguana.daw || selected.iguana.writtenDate) && <div><dt className="text-muted-foreground">Written / refills / DAW</dt><dd>{selected.iguana.writtenDate || 'Not supplied'} · Refills: {selected.iguana.refills ?? 'Not supplied'} · DAW: {selected.iguana.daw ?? 'Not supplied'}</dd></div>}
              {(selected.iguana.prescriberName || selected.iguana.prescriberNpi || selected.iguana.facilityUnit || selected.iguana.facilityRoom || selected.iguana.facilityBed) && <div><dt className="text-muted-foreground">Prescriber / unit</dt><dd>{[selected.iguana.prescriberName, selected.iguana.prescriberNpi ? `NPI ${selected.iguana.prescriberNpi}` : undefined, [selected.iguana.facilityUnit, selected.iguana.facilityRoom, selected.iguana.facilityBed].filter(Boolean).join('-') || undefined].filter(Boolean).join(' · ')}</dd></div>}
              {selected.iguana.notes && <div className="sm:col-span-2"><dt className="text-muted-foreground">Prescriber note</dt><dd className="whitespace-pre-wrap">{selected.iguana.notes}</dd></div>}
              <div><dt className="text-muted-foreground">Resident reference field</dt><dd>{selected.iguana.patientRefType}</dd></div>
              <div><dt className="text-muted-foreground">SCRIPT MessageID / source</dt><dd className="break-all">{selected.iguana.messageId} · {selected.iguana.channel || selected.iguana.sender}</dd></div>
            </dl>
          </details>}
          <div className="rounded-md border border-border p-3">
            <h4 className="text-xs text-muted-foreground mb-2">Original directions · unchanged</h4>
            <p className="whitespace-pre-wrap break-words">{selected.directions}</p>
          </div>
          <div className="flex gap-2">
            <button className={reviewButtonClass} disabled={selected.cancelled || reviseId === selected.id} onClick={() => {
              setReviseId(selected.id);
              setForm({ facility: selected.facility, patientRef: selected.patientRef, pon: selected.pon, drug: selected.drug, directions: selected.directions, defaultSig: selected.defaultSig, iguana: selected.iguana });
              updateSelected(order => ({
                ...order,
                approved: undefined,
                copied: undefined,
                subOrderApprovals: undefined,
                subOrderCopied: undefined
              }));
              traceLogger.info('ui', 'OrderQueueView', 'Technician started source revision', { id: selected.id, pon: selected.pon }, undefined, getOrderTraceId(selected));
            }}>Revise source</button>
            <button className={reviewButtonClass} disabled={selected.cancelled} onClick={() => {
              if (window.confirm('Mark this order cancelled? Copying will be disabled.')) {
                updateSelected(cancelOrder);
                if (reviseId === selected.id) { setReviseId(undefined); setForm(emptySource); }
                traceLogger.warn('ui', 'OrderQueueView', 'Technician marked order cancelled', { id: selected.id, pon: selected.pon }, undefined, getOrderTraceId(selected));
              }
            }}>Cancel order</button>
          </div>

          {clinicalResult && clinicalResult.abnormalities.length > 0 && (
            <AbnormalityBanner findings={clinicalResult.abnormalities} liveScaleBudget={!!selectedScaleBudget} />
          )}
          <AdministrationTimes times={selected.iguana?.administrationTimes ?? []} />
          {clinicalResult && clinicalResult.subOrders.length > 1 ? (
            <MultiOrderCards
              ratingSource={ratingSource}
              key={sourceStamp(selected)}
              primarySig={clinicalResult.primarySig}
              originalDirections={selected.directions}
              drugName={selected.drug}
              subOrders={clinicalResult.subOrders}
              unavailable={selected.cancelled || !!selected.intakeHold || reviseId === selected.id}
              traceId={getOrderTraceId(selected)}
              initialDrafts={selected.subOrderDrafts}
              initialApprovals={selected.subOrderApprovals}
              onDraftChange={(subOrderId, draftSig) => {
                const ordinal = clinicalResult.subOrders.findIndex(sub => sub.id === subOrderId) + 1;
                recordOrderWorkflow('draft_edited', selected, true, { partOrdinal: ordinal > 0 ? ordinal : undefined, origin: 'technician_edit' });
                updateSelected(order => {
                  const nextApprovals = { ...(order.subOrderApprovals || {}) };
                  delete nextApprovals[subOrderId];
                  return {
                    ...order,
                    subOrderDrafts: { ...(order.subOrderDrafts || {}), [subOrderId]: draftSig },
                    subOrderApprovals: nextApprovals
                  };
                });
              }}
              onApprovalChange={(subOrderId, stamp) => {
                const ordinal = clinicalResult.subOrders.findIndex(sub => sub.id === subOrderId) + 1;
                recordOrderWorkflow(stamp ? 'sig_reviewed' : 'review_cleared', selected, true, { partOrdinal: ordinal > 0 ? ordinal : undefined });
                updateSelected(order => {
                  const nextApprovals = { ...(order.subOrderApprovals || {}) };
                  if (stamp) nextApprovals[subOrderId] = stamp;
                  else delete nextApprovals[subOrderId];
                  return { ...order, subOrderApprovals: nextApprovals };
                });
              }}
              onCopySubOrder={(subOrder, draftSig, stamp) => {
                if (selected.cancelled || selected.intakeHold || reviseId === selected.id) return;
                const ordinal = clinicalResult.subOrders.findIndex(sub => sub.id === subOrder.id) + 1;
                recordOrderWorkflow('sig_copied', selected, true, { partOrdinal: ordinal > 0 ? ordinal : undefined });
                const effectiveStamp = stamp || reviewStamp(subOrder.suggestedSig, draftSig, exclusions, policyRevision);
                void queueSigSample(orderDatasetInput(selected, 'reviewed_copy', { suggestion: subOrder.suggestedSig, generatedSig: baselineSig, finalSig: draftSig, partId: subOrder.id, exclusions, warnings: datasetWarnings }));
                updateSelected(order => ({
                  ...order,
                  subOrderCopied: { ...(order.subOrderCopied || {}), [subOrder.id]: effectiveStamp }
                }));
              }}
            />
          ) : (
            <SigReviewPanel key={`${selected.id}:${selected.revision}`} source={sourceStamp(selected)} originalDirections={selected.directions} drugName={selected.drug} suggestion={clinicalResult?.primarySig || parsed?.sig || selected.draft}
              ratingSource={ratingSource}
              draft={selected.draft} approved={selected.approved} unavailable={selected.cancelled || !!selected.intakeHold || reviseId === selected.id}
              warnings={parsed?.order.issues.map(issue => `${issue.severity.toUpperCase()}: ${issue.message}`) || []}
              onEdit={draft => {
                recordOrderWorkflow('draft_edited', selected, false, { origin: 'technician_edit' });
                updateSelected(order => editDraft(order, draft));
              }}
              onResetSuggestion={() => {
                recordOrderWorkflow('draft_edited', selected, false, { origin: 'app_reset' });
                updateSelected(order => editDraft(order, clinicalResult?.primarySig || parsed?.sig || selected.draft));
              }}
              onApprove={approved => {
                recordOrderWorkflow(approved ? 'sig_reviewed' : 'review_cleared', selected, false);
                updateSelected(order => ({ ...order, approved, copied: undefined }));
              }}
              onCopied={stamp => {
                if (selected.approved !== stamp || reviewStamp(sourceStamp(selected), selected.draft, exclusions, policyRevision) !== stamp) return;
                recordOrderWorkflow('sig_copied', selected, false);
                void queueSigSample(orderDatasetInput(selected, 'reviewed_copy', { suggestion: clinicalResult?.primarySig || parsed?.sig, generatedSig: baselineSig, finalSig: finalSig(selected.draft), exclusions, warnings: datasetWarnings }));
                updateSelected(order => order.approved === stamp && reviewStamp(sourceStamp(selected), order.draft, exclusions, policyRevision) === stamp ? { ...order, copied: stamp } : order);
              }} />
          )}
          <FrameworkTransfer key={`${sourceStamp(selected)}:${desktop?.token}`} detected={desktop}
            pon={selected.pon} sig={finalSig(selected.draft)} times={selected.iguana?.administrationTimes ?? []}
            suggestedEntryValues={selected.iguana && !structuredSplit ? {
              ...(selected.iguana.quantity ? { quantity: selected.iguana.quantity } : {}),
              ...(selected.iguana.daysSupply ? { daysSupply: selected.iguana.daysSupply } : {}),
              ...(formatIguanaDateForFramework(selected.iguana.startDate ?? selected.iguana.effectiveDate) ? { startDate: formatIguanaDateForFramework(selected.iguana.startDate ?? selected.iguana.effectiveDate) } : {}),
            } : undefined}
            parts={(clinicalResult?.subOrders.length ?? 0) > 1 ? clinicalResult!.subOrders.map((sub, index) => {
              const draft = selected.subOrderDrafts?.[sub.id] ?? sub.suggestedSig;
              return { id: sub.id, label: sub.label, sig: finalSig(draft), blocked: copyBlockReason(sub.suggestedSig, draft, exclusions, selected.subOrderApprovals?.[sub.id], selected.cancelled || !!selected.intakeHold || reviseId === selected.id, policyRevision, budgetForPart(selectedScaleBudget, index)) };
            }) : []}
            blocked={copyBlockReason(sourceStamp(selected), selected.draft, exclusions, selected.approved, selected.cancelled || !!selected.intakeHold || reviseId === selected.id, policyRevision, selectedScaleBudget)}
            onDetected={setDesktop}
            onVerifiedSig={(sig, partId) => {
              const ordinal = partId ? clinicalResult!.subOrders.findIndex(sub => sub.id === partId) + 1 : 0;
              recordOrderWorkflow('sig_transferred', selected, Boolean(partId), { partOrdinal: ordinal > 0 ? ordinal : undefined, outcome: 'read_back_matched' });
              if (ratingSource) captureFeedbackCorrection({ ...ratingSource, partId,
                presentedSig: (partId ? clinicalResult?.subOrders.find(sub => sub.id === partId)?.suggestedSig : clinicalResult?.primarySig || parsed?.sig) || '', currentDraft: sig }, sig, true);
              void queueSigSample(orderDatasetInput(selected, 'verified_transfer', { suggestion: partId ? clinicalResult?.subOrders.find(sub => sub.id === partId)?.suggestedSig : (clinicalResult?.primarySig || parsed?.sig), generatedSig: baselineSig, finalSig: sig, partId, exclusions, warnings: datasetWarnings })); }} />
          {!selected.cancelled && !selected.intakeHold && reviseId !== selected.id && <SigDatasetConfirmation
            key={`dataset:${selected.id}:${selected.revision}`} order={selected} suggestion={clinicalResult?.primarySig || parsed?.sig || ''} generatedSig={baselineSig} exclusions={exclusions} warnings={datasetWarnings}
            parts={(clinicalResult?.subOrders.length || 0) > 1 ? clinicalResult!.subOrders.map(sub => ({ id: sub.id, label: sub.label, suggestion: sub.suggestedSig, sig: selected.subOrderDrafts?.[sub.id] ?? sub.suggestedSig })) : []} />}
          <DiscrepancyPanel key={`report:${selected.id}:${selected.revision}`}
            pon={selected.pon} drugName={selected.drug} rawProse={selected.directions}
            generatedSig={clinicalResult?.primarySig || parsed?.sig || ''}
            currentDraft={clinicalResult && clinicalResult.subOrders.length > 1
              ? clinicalResult.subOrders.map(sub => selected.subOrderDrafts?.[sub.id] ?? sub.suggestedSig).join(' **SPLIT** ')
              : selected.draft}
            context={{ source: 'queue', traceId: getOrderTraceId(selected), revision: selected.revision,
              iguana: selected.iguana,
              defaultSigTemplate: selected.defaultSig, policyRevision, exclusions,
              abnormalities: clinicalResult?.abnormalities,
              subOrders: clinicalResult?.subOrders.map(sub => ({ id: sub.id, label: sub.label,
                suggestedSig: sub.suggestedSig, draftSig: clinicalResult.subOrders.length > 1 ? selected.subOrderDrafts?.[sub.id] ?? sub.suggestedSig : selected.draft })) }}
            onDiscrepancySaved={() => toast.success('Discrepancy report recorded')} />
          {selected.previousSources.length > 0 && <details><summary className="cursor-pointer text-sm">Previous source revisions ({selected.previousSources.length})</summary>
            {selected.previousSources.map((source, index) => <div key={index} className="border-t border-border mt-2 pt-2 text-sm"><p>Revision {index + 1} · {source.drug}</p><p className="whitespace-pre-wrap">{source.directions}</p></div>)}
          </details>}
        </> : <div className="py-12 text-center text-muted-foreground"><p>Select an order to compare, correct and review its SIG.</p><p className="text-sm mt-2">Its incoming details fill automatically. No manual order form is needed.</p></div>}
      </section>
    </div>
    <DiscrepancyArchive />
    <details className="rounded-lg border border-border bg-card p-4" open={!!reviseId}>
      <summary className="cursor-pointer font-medium">{reviseId ? 'Revise original directions' : 'Add an order manually (optional)'}</summary>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <div className="grid sm:grid-cols-3 gap-3">
          {(['facility', 'patientRef', 'pon'] as const).map(field => <label key={field} className="text-sm space-y-1">
            <span>{field === 'patientRef' ? 'Patient reference' : field === 'pon' ? 'PON from Framework' : 'Facility / source'}</span>
            <input required readOnly={!!reviseId} className={reviewInputClass} value={form[field]} onChange={event => setForm(value => ({ ...value, [field]: event.target.value }))} />
          </label>)}
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block text-sm space-y-1"><span>Drug / strength as ordered</span><input className={reviewInputClass} value={form.drug} onChange={event => setForm(value => ({ ...value, drug: event.target.value }))} /></label>
          <label className="block text-sm space-y-1"><span>Default SIG template (optional blending)</span><input className={reviewInputClass} placeholder="e.g. DISSOLVE 1 PACKET IN 8 OZ WATER AND GIVE PO QD" value={form.defaultSig ?? ''} onChange={event => setForm(value => ({ ...value, defaultSig: event.target.value }))} /></label>
        </div>
        <label className="block text-sm space-y-1"><span>Original nurse directions</span><textarea required rows={3} className={reviewInputClass} value={form.directions} onChange={event => setForm(value => ({ ...value, directions: event.target.value }))} /></label>
        <div className="flex gap-2 flex-wrap">
          <button type="submit" className={`${reviewButtonClass} bg-primary text-primary-foreground`}>{reviseId ? 'Save new revision' : 'Add to review queue'}</button>
          <button type="button" className={reviewButtonClass} onClick={() => { setReviseId(undefined); setForm({ ...sample }); }}>Fill synthetic example</button>
          <button type="button" className={reviewButtonClass} onClick={() => {
            const parsed = parseInboundOrder(HL7_SAMPLE);
            setReviseId(undefined);
            setForm({
              facility: 'HL7-FACILITY',
              patientRef: 'HL7-PATIENT',
              pon: parsed.pon,
              drug: parsed.drugName,
              directions: parsed.rawProse,
              defaultSig: parsed.defaultSigTemplate || '',
            });
          }}>Fill from HL7 fixture</button>
          {reviseId && <button type="button" className={reviewButtonClass} onClick={() => { setReviseId(undefined); setForm(emptySource); }}>Discard source edit</button>}
        </div>
      </form>
    </details>
    <section className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-2" aria-label="Demo workflow">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div><h3 className="font-semibold text-sm">Try the demonstration</h3><p className="text-sm text-muted-foreground">Five synthetic orders: scheduled dosing, morning/bedtime split, taper, PRN, and hold parameters.</p></div>
        <button className={`${reviewButtonClass} bg-primary text-primary-foreground`} onClick={() => {
          setOrders(current => addDemoOrders(current));
          setSelectedId(orderKey(DEMO_ORDERS[0]));
          setReviseId(undefined); setForm(emptySource); setQuery('');
          toast.success('Demo queue loaded. Select an order, compare directions, edit, review and copy.');
        }}>Load demo queue</button>
      </div>
      <p className="text-xs text-muted-foreground">Suggestions require human review. Match the PON in Framework before copying.</p>
    </section>
  </div>;
}
