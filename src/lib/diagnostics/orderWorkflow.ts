import type { QueueOrder } from '../orderQueue';

type Stage = 'intake_added' | 'intake_revised' | 'intake_held' | 'cancel_notice' |
  'queue_selected' | 'draft_edited' | 'sig_reviewed' | 'review_cleared' | 'sig_copied' | 'sig_transferred';
export type DraftOrigin = 'technician_edit' | 'app_reset' | 'app_default';
export type TransferOutcome = 'read_back_matched' | 'invoked_unverified';
export interface OrderWorkflowDetail {
  partOrdinal?: number;
  origin?: DraftOrigin;
  outcome?: TransferOutcome;
}
export type OrderWorkflowEvent = Pick<QueueOrder, 'facility' | 'patientRef' | 'pon' | 'revision'> & {
  stage: Stage;
  split?: boolean;
  partOrdinal?: number;
  origin?: DraftOrigin;
  outcome?: TransferOutcome;
};

const listeners = new Set<(event: OrderWorkflowEvent) => void>();
export function subscribeOrderWorkflow(listener: (event: OrderWorkflowEvent) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const origins: ReadonlySet<string> = new Set(['technician_edit', 'app_reset', 'app_default']);
const outcomes: ReadonlySet<string> = new Set(['read_back_matched', 'invoked_unverified']);

export function recordOrderWorkflow(stage: Stage, order: QueueOrder, split?: boolean, detail?: OrderWorkflowDetail) {
  if (!listeners.size) return;
  // This event goes only to the live local connector. It must never be
  // added to the persisted diagnostic outbox or to an export. The connector
  // projection allowlists stage/partOrdinal/origin/outcome only; no field
  // values, hashes or free text ride along (see pilot-deidentification.mjs).
  const { facility, patientRef, pon, revision } = order;
  const partOrdinal = detail?.partOrdinal !== undefined && Number.isSafeInteger(detail.partOrdinal)
    && detail.partOrdinal > 0 && detail.partOrdinal <= 1000 ? detail.partOrdinal : undefined;
  const origin = detail?.origin && origins.has(detail.origin) ? detail.origin : undefined;
  const outcome = detail?.outcome && outcomes.has(detail.outcome) ? detail.outcome : undefined;
  const event: OrderWorkflowEvent = { stage, facility, patientRef, pon, revision, split, partOrdinal, origin, outcome };
  for (const listener of listeners) {
    try { listener(event); } catch { /* Observation must not interrupt processing. */ }
  }
}

export function recordIntakeWorkflow(before: QueueOrder[], after: QueueOrder[]) {
  if (!listeners.size) return;
  const prior = new Map(before.map(order => [order.id, order]));
  for (const order of after) {
    const previous = prior.get(order.id);
    if (previous === order) continue;
    if (!previous) recordOrderWorkflow('intake_added', order);
    else if (previous.revision !== order.revision || previous.iguana?.primaryDiagnosisDescription !== order.iguana?.primaryDiagnosisDescription
        || JSON.stringify(previous.iguana?.structuredSig) !== JSON.stringify(order.iguana?.structuredSig)) {
      recordOrderWorkflow('intake_revised', order);
    }
    if (order.intakeHold && !previous?.intakeHold) recordOrderWorkflow('intake_held', order);
    if (order.cancelRxReceived && !previous?.cancelRxReceived) recordOrderWorkflow('cancel_notice', order);
  }
}
