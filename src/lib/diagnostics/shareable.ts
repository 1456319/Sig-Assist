// Build new objects from fixed categories, never redact a serialized copy.
// UIA names, error strings, grids, URLs, timestamps, IDs and clinical prose
// can all identify someone. Unknown values must not pass through as keys.
import { queueRecheckDetails } from '../../../scripts/framework-erx-context.mjs';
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
  'ControlType.Button', 'ControlType.DataGrid', 'ControlType.Edit', 'ControlType.Text'];
const markers = ['EPCSMessageTextbox', 'HL7WarningTextbox', 'BackButton', 'NextButton', 'CancelButton',
  'WorkQueueView', 'ERxWorkQueueWizardView', 'ERxGrid', 'CurrentFolder', 'MessageTypeTextbox', 'MessageReceivedTextbox'];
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
    }));
    return { openErx: w.openErx === true, incomplete: w.incomplete === true, tree, grids };
  });
  return { ...header('desktop'), windows };
}

const stages = ['phase1.begin', 'phase1.hold', 'phase1.advanced', 'phase1.uncertain', 'query.begin',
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

export function connectorSummary(events: DiagnosticEvent[], dropped: number, unreadable?: number, latestFullAutoScan?: ReturnType<typeof desktopSummary>) {
  const start = Date.parse(events[0]?.timestamp);
  return { ...header('connector'), latestFullAutoScan, droppedEvents: count(dropped), summary: { unreadableMessages: count(unreadable) },
    events: events.map(e => {
      const d = obj(e.details);
      const details = { ...(e.stage === 'phase1.hold' ? queueRecheckDetails(d) : {}),
        reason: d.reason || d.code ? known(d.reason ?? d.code, reasons) : undefined,
        warning: d.warning ? known(d.warning, warnings) : undefined, page: d.page ? known(d.page, pages) : undefined,
        destinationEvidence: d.destinationEvidence ? known(d.destinationEvidence, ['source_matched', 'page_only']) : undefined,
        requests: count(d.requests), cappedPages: count(d.cappedPages), overlaps: count(d.overlaps),
        candidates: count(d.candidates), status: count(d.status), saturated: typeof d.saturated === 'boolean' ? d.saturated : undefined };
      return { elapsedMs: count(Date.parse(e.timestamp) - start), stage: known(e.stage, stages),
        level: known(e.level, ['info', 'debug', 'warn', 'error']), details };
    }) };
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

export function downloadSummary(summary: ReturnType<typeof desktopSummary | typeof connectorSummary | typeof traceSummary | typeof caseSummary>) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(summary, null, 2)], { type: 'application/json' }));
  link.download = summary.format + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
