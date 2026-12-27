import { isControlledSubstance } from './clinical/paxitEngine';
import type { ClinicalSigResult } from './clinical/types';
import { edcMatch, type EdcSnapshot } from './docutrackQueue';
import type { FrameworkDetection } from './frameworkDesktop';
import type { IntakeSummary } from './iguana/intake';
import type { ScriptEvent } from './iguana/types';
import type { QueueOrder } from './orderQueue';

export const PHASE_ONE_DESTINATIONS: Record<string, string> = {
  patient_selection: 'Patient Selection',
  patient_orders: 'Patient Orders',
  product_selection: 'Product Selection',
  generic_substitution: 'Generic Substitution',
  biosimilar_substitution: 'Biosimilar Substitution',
  house_stock: 'House Stock',
  directions: 'Directions',
};

export function phaseOneDestinationLabel(page?: string): string {
  if (!page) return 'unknown screen';
  return PHASE_ONE_DESTINATIONS[page] ?? page;
}

export type PhaseOneHoldReason =
  | 'QUEUE_NOT_ARMED'
  | 'DETECTION_EXPIRED'
  | 'NO_LOOKUP_RECEIPT'
  | 'LOG_LIMIT_REACHED'
  | 'MALFORMED_MESSAGE'
  | 'CANCEL_NOTICE_RECEIVED'
  | 'DOCUTRACK_EDC_WARNING'
  | 'ORDER_NOT_UNIQUE'
  | 'ORDER_INELIGIBLE'
  | 'TRANSLATION_UNAVAILABLE';

export type PhaseOneEvaluation =
  | { eligible: true; order: QueueOrder; translation: ClinicalSigResult; receipt: string }
  | { eligible: false; reason: PhaseOneHoldReason; message: string };

export interface PhaseOneInput {
  detected: FrameworkDetection;
  receipt?: string;
  saturated: boolean;
  schemaExtraCount: number;
  channelMismatchCount: number;
  events: ScriptEvent[];
  intakeSummary: IntakeSummary;
  orders: QueueOrder[];
  candidateIds: string[];
  edcs?: EdcSnapshot;
  translate: (order: QueueOrder) => ClinicalSigResult;
  now?: number;
}

/**
 * Fail-closed gate before Phase 1 invokes Process Request (BackButton) once.
 * Any ambiguity, DocuTrack E-DC warning, malformed SCRIPT payload, or lookup
 * anomaly holds for technician review without attempting a click.
 */
export function evaluatePhaseOneAdvancement(input: PhaseOneInput): PhaseOneEvaluation {
  const {
    detected,
    receipt,
    saturated,
    schemaExtraCount,
    channelMismatchCount,
    events,
    intakeSummary,
    orders,
    candidateIds,
    edcs,
    translate,
    now = Date.now(),
  } = input;

  const hold = (reason: PhaseOneHoldReason, message: string): PhaseOneEvaluation => ({ eligible: false, reason, message });

  const pon = detected.pon?.trim() ?? '';
  if (!detected.ok || detected.queueReady !== true || !detected.token || !pon || detected.pons?.length !== 1 || detected.pons[0] !== pon) {
    return hold('QUEUE_NOT_ARMED', 'Phase 1 hold: Framework Work Queue is not armed for automatic Process Request. Verify a single NewRx PON, active window, and no blocking warnings.');
  }
  if (typeof detected.expiresAt === 'number' && detected.expiresAt <= now) {
    return hold('DETECTION_EXPIRED', 'Phase 1 hold: detection expired before Process Request could be invoked. Detect again.');
  }
  if (edcs?.documents.length && edcMatch(edcs.documents, { pon }, orders)) {
    return hold('DOCUTRACK_EDC_WARNING', 'Phase 1 hold: a DocuTrack E-DC discontinuation warning is visible for this PON. Review the E-DC before advancing.');
  }
  if (!receipt) {
    return hold('NO_LOOKUP_RECEIPT', 'Phase 1 hold: exact Iguana lookup receipt is missing. Review the order manually.');
  }
  if (saturated) {
    return hold('LOG_LIMIT_REACHED', 'Phase 1 hold: Iguana log limit was reached during lookup. Review results manually.');
  }
  if (schemaExtraCount > 0 || channelMismatchCount > 0 || intakeSummary.quarantined > 0) {
    return hold('MALFORMED_MESSAGE', 'Phase 1 hold: malformed, unreadable, or quarantined message evidence was detected in the lookup batch. Inspect before advancing.');
  }
  if (intakeSummary.cancelled > 0 || events.some(event => event.kind.toLowerCase() === 'cancelrx')) {
    return hold('CANCEL_NOTICE_RECEIVED', 'Phase 1 hold: a CancelRx notice was received in this lookup. Review cancellation status in Framework.');
  }

  const relevantEvents = events.filter(event => {
    const kind = event.kind.toLowerCase();
    return kind === 'newrx' || kind === 'cancelrx' || event.pon?.trim() === pon;
  });
  if (relevantEvents.some(event => event.warnings.length > 0)) {
    return hold('MALFORMED_MESSAGE', 'Phase 1 hold: incoming SCRIPT message had header/structure warnings (such as missing or invalid SentTime). Review manually.');
  }
  if (relevantEvents.some(event => event.kind.toLowerCase() !== 'newrx' && event.pon?.trim() === pon)) {
    return hold('ORDER_INELIGIBLE', 'Phase 1 hold: a non-NewRx transaction matched this PON. Review manually.');
  }
  if (relevantEvents.some(event => event.metadata.structuredSig?.relationship === 'ambiguous')) {
    return hold('MALFORMED_MESSAGE', 'Phase 1 hold: incoming structured SIG XML is malformed or ambiguous. Review manually.');
  }

  const candidateSet = new Set(candidateIds);
  const ponOrders = orders.filter(order => order.pon.trim() === pon);
  const currentMatches = ponOrders.filter(order => candidateSet.has(order.id));
  if (ponOrders.length !== 1 || currentMatches.length !== 1) {
    return hold('ORDER_NOT_UNIQUE', 'Phase 1 hold: exact Iguana lookup did not resolve to one unique current NewRx for this PON.');
  }

  const order = currentMatches[0];
  if (edcs?.documents.length && edcMatch(edcs.documents, order, orders)) {
    return hold('DOCUTRACK_EDC_WARNING', 'Phase 1 hold: a DocuTrack E-DC discontinuation warning matches this order. Review the E-DC before advancing.');
  }
  if (relevantEvents.some(event => event.requiresManualProcessing) ||
      isControlledSubstance(order.drug.replace(/([a-z])(?=\d)/gi, '$1 '))) {
    return hold('ORDER_INELIGIBLE', 'Phase 1 hold: possible controlled or signed prescription, or repaired source. Use manual processing.');
  }
  if (order.cancelled || order.manualCancellation || order.cancelRxReceived || order.intakeHold) {
    return hold('ORDER_INELIGIBLE', 'Phase 1 hold: order is cancelled, has a CancelRx notice, or has an active intake hold.');
  }
  if (!order.iguana?.messageId || !order.iguana?.sender || !order.facility.trim() ||
      !order.iguana.sentTime || !Number.isFinite(Date.parse(order.iguana.sentTime)) ||
      order.iguana.structuredSig?.relationship === 'ambiguous') {
    return hold('MALFORMED_MESSAGE', 'Phase 1 hold: matched order is missing verified SCRIPT identity, timestamp, or valid structured SIG metadata.');
  }

  // A saved candidate ID alone does not identify the current revision.
  const sources = relevantEvents.filter(event => event.pon === pon && event.kind.toLowerCase() === 'newrx');
  if (!sources.length || sources.some(event => event.messageId !== order.iguana?.messageId ||
      event.sender !== order.iguana?.sender || event.facility !== order.facility ||
      event.patientRef !== order.patientRef || event.directions !== order.directions || event.drug !== order.drug)) {
    return hold('ORDER_NOT_UNIQUE', 'Phase 1 hold: the source identity or directions changed. Review the current order manually.');
  }

  let translation: ClinicalSigResult;
  try {
    translation = translate(order);
  } catch {
    return hold('TRANSLATION_UNAVAILABLE', 'Phase 1 hold: prescription translation failed. Review manually.');
  }
  if (!translation.primarySig?.trim()) {
    return hold('TRANSLATION_UNAVAILABLE', 'Phase 1 hold: prescription translation returned an empty SIG. Review manually.');
  }

  if (translation.abnormalities.some(finding => finding.tier !== 'applied_correction')) {
    return hold('TRANSLATION_UNAVAILABLE', 'Phase 1 hold: the translation needs manual review before advancing.');
  }

  return { eligible: true, order, translation, receipt };
}
