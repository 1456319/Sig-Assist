// Build new objects from fixed categories, never redact a serialized copy.
// UIA names, error strings, grids, URLs, timestamps, IDs and clinical prose
// can all identify someone. Unknown values must not pass through as keys.
import { queueRecheckDetails } from '../../../scripts/framework-erx-context.mjs';
import type { PilotEvent } from '../pilotDiagnostics';
import type { DiagnosticEvent } from '../iguana/types';
import type { TraceEvent } from './traceLogger';
import type { DiscrepancyReport } from '../clinical/types';

const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const rows = (v: unknown) => Array.isArray(v) ? v.map(obj) : [];
const known = (value: unknown, allowed: readonly string[]) =>
  typeof value === 'string' && allowed.includes(value) ? value : 'other';
const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 1000000 ? n : undefined;

function header(kind: string) {
  return { format: 'sig-assist-summary-' + kind, schemaVersion: 1, redacted: true,
    appVersion: __SIG_ASSIST_VERSION__, buildId: __SIG_ASSIST_BUILD__ };
}

const classes = ['ThunderRT6MDIForm', 'MDIClient', 'ThunderRT6FormDC', 'ThunderRT6PictureBoxDC',
  'ERxWorkQueueWizardView', 'ERxWorkQueueView', 'ERxTriageManagerView', 'RxEntryView'];
const controlTypes = ['ControlType.Window', 'ControlType.Pane', 'ControlType.Custom', 'ControlType.TitleBar',
  'ControlType.Button', 'ControlType.DataGrid', 'ControlType.DataItem', 'ControlType.Edit', 'ControlType.Text'];
const markers = ['EPCSMessageTextbox', 'HL7WarningTextbox', 'BackButton', 'NextButton', 'CancelButton',
  'WorkQueueView', 'ERxWorkQueueWizardView', 'ERxGrid', 'Title', 'Value', 'CurrentFolder', 'MessageTypeTextbox', 'MessageReceivedTextbox'];
const popups = ['Modal', 'Dialog', 'MessageBox', 'ERxRefuseRequestView', 'ConfirmPrinterView', 'FrameworkEcmPopup'];

export function desktopSummary(input: unknown) {
  const windows = rows(obj(input).windows).map(w => {
    const controls = rows(w.controls).filter(c => c.hidden === false && c.offscreen === false);
    // Local ordinal numbers encode parentage only within this export.
    const indices = new Map(controls.map((c, i) => [c.id, i] as const).filter(([id]) => id != null));
    const tree = controls.map(c => {
      const marker = markers.find(m => c.automationId === m || c.name === m);
      const popup = popups.find(p => [c.className, c.automationId].some(t =>
        typeof t === 'string' && t.toLowerCase().includes(p.toLowerCase())));
      return { parent: indices.get(c.parentId) ?? null, type: known(c.type, controlTypes),
        role: known(c.className, classes), marker, popup, enabled: c.enabled === true, inErx: c.inOpenErx === true,
        hasValue: marker ? typeof c.value === 'string' && !!c.value.trim() : undefined };
    });
    const grids = rows(w.grids).map(g => ({
      columns: count(g.columnCount), advertised: count(g.rowCount), read: rows(g.rows).length,
      ponFound: g.ponFound === true, complete: g.complete === true,
      initialRows: count(g.initialRows), pages: count(g.pages), nullCells: count(g.nullCells),
      rowFailures: count(g.rowFailures), indexedRows: count(g.gridSweepRowsAttempted),
      stalePages: count(g.staleGridPages),
      stopReason: known(g.stopReason, ['received-time-lookup', 'pon-found', 'not-expanded',
        'all-rows-read-no-pon', 'provider-or-scan-limit']),
    }));
    return { openErx: w.openErx === true, incomplete: w.incomplete === true, tree, grids };
  });
  return { ...header('desktop'), windows };
}

const stages = ['phase1.begin', 'phase1.hold', 'phase1.advanced', 'phase1.uncertain', 'phase1.stopped',
  'phase1.scan', 'phase1.eligible', 'phase1.dispatch', 'query.begin', 'lookup.begin', 'transport.request',
  'api.schema', 'api.schema.messages', 'query.result', 'decode.begin', 'decode.layers', 'schema.inventory',
  'mapping.indication', 'script.mapped', 'intake.summary', 'decode.failed',
  'query.failed', 'query.cursor', 'lookup.results', 'intake.review', 'intake.duplicate', 'transport.response',
  'transport.error', 'intake.added', 'intake.revised', 'import.file', 'import.failed'];
const reasons = ['QUEUE_WARNING', 'QUEUE_LAYOUT', 'QUEUE_FOLDER', 'QUEUE_BUTTONS', 'QUEUE_GRID', 'QUEUE_IDENTITY',
  'QUEUE_HEADER', 'QUEUE_CHANGED', 'NOT_NEWRX', 'FOCUS_REQUIRED', 'WINDOW_CHANGED', 'WINDOW_UNAVAILABLE',
  'QUEUE_NOT_ARMED', 'PON_UNAVAILABLE', 'ORDER_INELIGIBLE', 'ORDER_NOT_UNIQUE', 'DETECTION_EXPIRED',
  'NO_LOOKUP_RECEIPT', 'LOG_LIMIT_REACHED', 'MALFORMED_MESSAGE', 'CANCEL_NOTICE_RECEIVED', 'DOCUTRACK_EDC_WARNING',
  'TRANSLATION_UNAVAILABLE', 'LOOKUP_FAILED', 'CHECK_FRAMEWORK', 'BUILD_MISMATCH', 'IDENTITY_CHANGED',
  'IDENTITY_UNAVAILABLE', 'IDENTITY_MISMATCH', 'INVALID_ORIGIN', 'BUSY', 'HELPER_CHANGED'];
const warnings = ['EPCS_WARNING', 'HL7_WARNING', 'DIALOG', 'NESTED_WINDOW', 'CHECK_FAILED'];
const pages = ['patient_selection', 'patient_orders', 'product_selection', 'generic_substitution',
  'biosimilar_substitution', 'house_stock', 'directions'];

// Only accept timestamps shaped like the connector's ISO clock. Date.parse
// alone can also interpret unrelated strings with digits as dates.
function eventTime(timestamp?: string) {
  return typeof timestamp === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(timestamp)
    ? Date.parse(timestamp) : NaN;
}

function projectEvent(e: DiagnosticEvent, start: number) {
  const d = obj(e.details);
  const details = { ...(e.stage === 'phase1.hold' ? queueRecheckDetails(d) : {}),
    reason: d.reason || d.code ? known(d.reason ?? d.code, reasons) : undefined,
    warning: d.warning ? known(d.warning, warnings) : undefined, page: d.page ? known(d.page, pages) : undefined,
    destinationEvidence: d.destinationEvidence ? known(d.destinationEvidence, ['source_matched', 'page_only']) : undefined,
    requests: count(d.requests), cappedPages: count(d.cappedPages), overlaps: count(d.overlaps),
    logs: count(d.logs), unreadableMessages: count(d.unreadableMessages), quarantined: count(d.quarantined),
    otherHolds: count(d.otherHolds), duplicates: count(d.duplicates), upstreamMs: count(d.upstreamMs),
    queueReady: typeof d.queueReady === 'boolean' ? d.queueReady : undefined,
    candidates: count(d.candidates), status: count(d.status), saturated: typeof d.saturated === 'boolean' ? d.saturated : undefined };
  // Relative durations can exceed the general counter limit in a long session.
  const elapsed = eventTime(e.timestamp) - start;
  return { elapsedMs: Number.isSafeInteger(elapsed) && elapsed >= 0 && elapsed <= 7 * 86400000 ? elapsed : undefined, stage: known(e.stage, stages),
    level: known(e.level, ['info', 'debug', 'warn', 'error']), details };
}

export function connectorSummary(events: DiagnosticEvent[], dropped: number, unreadable?: number, latestFullAutoScan?: ReturnType<typeof desktopSummary>) {
  const start = eventTime(events[0]?.timestamp);
  return { ...header('connector'), latestFullAutoScan, droppedEvents: count(dropped), summary: { unreadableMessages: count(unreadable) },
    events: events.map(e => projectEvent(e, start)) };
}

export function traceSummary(events: TraceEvent[]) {
  return { ...header('trace'), eventCount: events.length, events: events.map(e => ({
    layer: known(e.layer, ['intake', 'clinical', 'packaging', 'assembly', 'storage', 'ui']),
    level: known(e.level, ['DEBUG', 'INFO', 'WARN', 'ERROR']), stage: known(e.details?.stage, stages), hasError: !!e.error,
  })) };
}

export function caseSummary(reports: DiscrepancyReport[]) {
  return { ...header('cases'), caseCount: reports.length,
    withOriginal: reports.filter(r => r.rawProse?.trim()).length,
    withDraft: reports.filter(r => r.generatedSig?.trim()).length,
    withCorrection: reports.filter(r => r.technicianSig?.trim()).length,
    withComment: reports.filter(r => r.notes?.trim()).length,
    changed: reports.filter(r => r.technicianSig?.trim() && r.generatedSig !== r.technicianSig).length };
}

type Scan = ReturnType<typeof desktopSummary>;
type Attempt = {
  number: number;
  scan?: Scan;
  events: ReturnType<typeof projectEvent>[];
};
const retainedStages = new Set(['phase1.begin', 'phase1.scan', 'phase1.eligible', 'phase1.dispatch',
  'phase1.advanced', 'phase1.uncertain', 'phase1.hold', 'phase1.stopped', 'lookup.results', 'transport.response', 'intake.review']);

// Keep a small, already-projected history independent of the general intake ring.
// High-volume lookups can evict their own start before the helper returns.
export class FullAutoLogs {
  private attempts: Attempt[] = [];
  private earlier: Pick<Attempt, 'number' | 'events'>[] = [];
  private total = 0;
  private started = 0;
  private collecting = false;
  private manualScan?: Scan;
  private operations: Array<{ operation: string; durationMs?: number; outcome: string; uncertain?: boolean; verified?: boolean }> = [];

  get latestScan() { return this.attempts[this.attempts.length - 1]?.scan; }

  record(event: DiagnosticEvent) {
    const { stage } = event;
    if (!retainedStages.has(stage)) return;
    if (stage === 'phase1.begin') {
      this.started = eventTime(event.timestamp);
      this.attempts.push({ number: ++this.total, events: [] });
      if (this.attempts.length > 10) {
        const previous = this.attempts.shift();
        if (previous) this.earlier.push({ number: previous.number, events: previous.events });
        if (this.earlier.length > 90) this.earlier.shift();
      }
      this.collecting = true;
    }
    const attempt = this.attempts[this.attempts.length - 1];
    // A successful transition can still have its subsequent handoff held.
    if (!this.collecting && !(stage === 'phase1.hold' && attempt?.events[attempt.events.length - 1]?.stage === 'phase1.advanced')) return;
    // Keep the start and the latest events if a transport retries repeatedly.
    if (attempt.events.length >= 32) attempt.events.splice(1, 1);
    attempt.events.push(projectEvent(event, this.started));
    if (['phase1.hold', 'phase1.stopped', 'phase1.uncertain', 'phase1.advanced'].includes(stage)) this.collecting = false;
  }

  scan(automatic: boolean, evidence: unknown) {
    const summary = evidence ? desktopSummary(evidence) : undefined;
    if (!automatic) this.manualScan = summary;
    else if (this.collecting) this.attempts[this.attempts.length - 1].scan = summary;
  }

  desktopResponse(event: PilotEvent) {
    const d = event.fields;
    if (event.code !== 'desktop.response' || !['detect', 'inspect', 'process-request'].includes(d.operation ?? '')) return;
    this.operations.push({ operation: known(d.operation, ['detect', 'inspect', 'process-request']),
      outcome: known(d.outcome, ['ok', 'failed', 'unknown', 'unavailable']), durationMs: count(d.durationMs),
      uncertain: typeof d.uncertain === 'boolean' ? d.uncertain : undefined,
      verified: typeof d.verified === 'boolean' ? d.verified : undefined });
    if (this.operations.length > 80) this.operations.shift();
  }

  bundle(events: DiagnosticEvent[], dropped: number, traces: TraceEvent[], unreadable?: number) {
    return { ...header('full-auto'), attemptCount: this.total, olderAttemptsDropped: this.total - this.attempts.length,
      earlierAttempts: this.earlier, attemptsWithoutHistory: this.total - this.attempts.length - this.earlier.length,
      attempts: this.attempts, latestManualScan: this.manualScan, desktopResponses: this.operations,
      connector: connectorSummary(events, dropped, unreadable), trace: traceSummary(traces) };
  }
}

export function downloadSummary(summary: ReturnType<FullAutoLogs['bundle']> | ReturnType<typeof desktopSummary | typeof connectorSummary | typeof traceSummary | typeof caseSummary>) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(summary, null, 2)], { type: 'application/json' }));
  link.download = summary.format + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
