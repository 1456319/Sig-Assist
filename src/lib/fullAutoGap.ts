import { workflowReportPages, type UnexpectedStateReport } from './fullAutoSynthetic';
import { sanitizeDryRunTrace, dryRunPageSummary, type DryRunTrace } from './fullAutoDryRun';

export const gapExplanations = [
  ['unmapped_screen', 'An unmapped screen appeared'],
  ['unexpected_modal', 'An unexpected modal appeared'],
  ['route_policy_unknown', 'The cutoff or route rule is unknown'],
  ['focus_changed', 'Focus or the active window changed'],
  ['field_recalculated', 'A field changed or recalculated'],
  ['write_uncertain', 'A write could not be confirmed'],
  ['order_class_review', 'Order classification or required evidence needs review'],
  ['sticky_batch_review', 'Batch selection differs from the expected fixture batch'],
  ['wizard_button_review', 'Wizard button meaning or enabled state is unverified'],
  ['work_queue_scope_review', 'Queue folder or selected message type needs review'],
  ['other_or_unsure', 'Other / not sure'],
] as const;
export type GapExplanation = typeof gapExplanations[number][0];
export type GapReport = Omit<UnexpectedStateReport, 'journalStatus'> & {
  synthetic: true; dryRunTrace?: DryRunTrace; captureKind: 'synthetic_fixture_render' | 'none'; explanation: GapExplanation; rereadStatus: 'not_requested' | 'observed' | 'unavailable';
};

const enums = {
  phase: ['observe', 'preflight', 'write', 'readback', 'final'],
  reason: ['INVALID_PLAN', 'IDENTITY_CHANGED', 'UNSUPPORTED_PAGE', 'FOCUS_OR_MODAL', 'FIELD_CHANGED', 'READ_FAILED', 'WRITE_UNCERTAIN', 'READBACK_FAILED', 'BUDGET_EXPIRED', 'CUTOFF_POLICY_UNKNOWN', 'ORDER_CLASS_REVIEW_REQUIRED', 'STICKY_BATCH_CARRYOVER', 'BATCH_MISMATCH', 'WIZARD_BUTTON_UNVERIFIED', 'WIZARD_DENIAL_BLOCKED', 'WORK_QUEUE_SCOPE_BLOCKED'],
  observedPage: workflowReportPages, lastVerifiedPage: workflowReportPages,
  identityStatus: ['verified', 'changed', 'unknown'],
  captureStatus: ['not_requested', 'unavailable', 'failed', 'captured_local'],
  technicianOutcome: ['inspect_manually', 'abandon', 'request_fresh_read', 'dismissed'],
  explanation: gapExplanations.map(([code]) => code), rereadStatus: ['not_requested', 'observed', 'unavailable'],
};
const roles = ['quantity', 'daysSupply', 'startDate', 'deliveryDate'];
export function sanitizeGapReport(input: unknown): GapReport | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const r = input as Record<string, unknown>;
  if (r.schemaVersion !== 1 || r.synthetic !== true || typeof r.incidentId !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(r.incidentId) ||
      typeof r.appVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(r.appVersion) ||
      typeof r.buildId !== 'string' || !(r.buildId === 'unknown' || /^[a-f0-9]{64}$/i.test(r.buildId)) ||
      Object.entries(enums).some(([key, values]) => typeof r[key] !== 'string' || !values.includes(r[key] as never)) ||
      typeof r.writeAttempted !== 'boolean' || typeof r.writeUncertain !== 'boolean' ||
      typeof r.elapsedMs !== 'number' || !Number.isFinite(r.elapsedMs) || r.elapsedMs < 0 ||
      typeof r.budgetMs !== 'number' || !Number.isFinite(r.budgetMs) || r.budgetMs < 1 || r.budgetMs > 30000) return undefined;
  const list = (v: unknown): v is string[] => Array.isArray(v) && v.length <= roles.length && v.every(role => roles.includes(role));
  if (!list(r.verifiedRoles) || !list(r.pendingRoles) || r.verifiedRoles.some(role => (r.pendingRoles as string[]).includes(role))) return undefined;
  const dryRunTrace = r.dryRunTrace === undefined ? undefined : sanitizeDryRunTrace(r.dryRunTrace);
  if (r.dryRunTrace !== undefined && (!dryRunTrace || dryRunTrace.state !== 'held' || dryRunTrace.reason !== r.reason || r.writeAttempted !== false || r.writeUncertain !== false)) return undefined;
  return { schemaVersion: 1, synthetic: true, ...(dryRunTrace ? { dryRunTrace } : {}), incidentId: r.incidentId, appVersion: r.appVersion, buildId: r.buildId,
    expectedPage: 'rx_entry', captureKind: r.captureStatus === 'captured_local' ? 'synthetic_fixture_render' : 'none', ...Object.fromEntries(Object.keys(enums).map(key => [key, r[key]])), ...(dryRunTrace ? dryRunPageSummary(dryRunTrace) : {}),
    elapsedMs: Math.min(60000, Math.round(r.elapsedMs)), budgetMs: Math.round(r.budgetMs),
    verifiedRoles: [...new Set(r.verifiedRoles)], pendingRoles: [...new Set(r.pendingRoles)],
    writeAttempted: r.writeAttempted, writeUncertain: r.writeUncertain } as GapReport;
}
// Distinct incident/phase keys avoid read-modify-write loss across tabs.
export const gapArchiveKey = 'sig-assist.fullauto.synthetic-gaps.v1';
const recordPrefix = gapArchiveKey + '.record.';
const stalePrefix = gapArchiveKey + '.expired.';
export const isGapStorageKey = (key: string | null) => key === null || key === gapArchiveKey || key.startsWith(recordPrefix) || key.startsWith(stalePrefix);
export function diagnosticBuildId(value: unknown): string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) ? value : 'unknown';
}
export function mergeGapReports(...groups: GapReport[][]): GapReport[] {
  const merged = new Map<string, GapReport>();
  for (const group of groups) for (const raw of group) {
    const item = sanitizeGapReport(raw);
    if (!item) continue;
    const previous = merged.get(item.incidentId);
    // A late dismissed report cannot undo a technician's decision. A known
    // lost image cannot be resurrected by an older tab or connector response.
    let next = previous && previous.technicianOutcome !== 'dismissed' && item.technicianOutcome === 'dismissed' ? previous : item;
    if (previous && (previous.captureStatus === 'unavailable' && item.captureStatus === 'captured_local' ||
        previous.captureStatus === 'captured_local' && item.captureStatus === 'unavailable')) {
      next = { ...next, captureStatus: 'unavailable', captureKind: 'none' };
    }
    merged.set(item.incidentId, next);
  }
  return Array.from(merged.values()).slice(-100);
}
type StoredGap = { at: number; report: GapReport };
function readStored(): { records: StoredGap[]; keys: string[] } {
  const records: StoredGap[] = [], keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(recordPrefix)) continue;
    try {
      const raw = JSON.parse(localStorage.getItem(key) ?? 'null');
      const report = sanitizeGapReport(raw?.report);
      if (report && Number.isFinite(raw.at) && key === recordKey(report)) {
        records.push({ at: raw.at, report }); keys.push(key);
      }
    } catch { /* malformed record is never exported */ }
  }
  records.sort((a, b) => a.at - b.at || a.report.incidentId.localeCompare(b.report.incidentId));
  return { records, keys };
}
function recordKey(report: GapReport) {
  return recordPrefix + report.incidentId + (report.technicianOutcome === 'dismissed' ? '.held' : '.resolved');
}
export function readGapArchive(): GapReport[] {
  try {
    let legacy: unknown;
    try { legacy = JSON.parse(localStorage.getItem(gapArchiveKey) ?? '[]'); } catch { legacy = []; }
    const old = Array.isArray(legacy) ? legacy.slice(-100).map(sanitizeGapReport).filter((r): r is GapReport => !!r) : [];
    const { records } = readStored();
    return mergeGapReports(old, records.map(item => item.report)).map(report =>
      localStorage.getItem(stalePrefix + report.incidentId) === '1' && report.captureStatus === 'captured_local'
        ? { ...report, captureStatus: 'unavailable', captureKind: 'none' } : report);
  } catch { return []; }
}
export function saveGapRecord(raw: GapReport): boolean {
  const report = sanitizeGapReport(raw);
  if (!report) return false;
  try {
    const key = recordKey(report);
    let previous;
    try { previous = JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { previous = null; }
    const old = sanitizeGapReport(previous?.report);
    const next = mergeGapReports(old ? [old] : [], [report])[0];
    localStorage.setItem(key, JSON.stringify({ at: Number.isFinite(previous?.at) ? previous.at : Date.now(), report: next }));
    if (next.captureStatus === 'unavailable' && old?.captureStatus === 'captured_local') localStorage.setItem(stalePrefix + next.incidentId, '1');
    // Keep a bounded archive. Prune only complete, older incident IDs from
    // the observed snapshot; never rewrite an array containing another tab's records.
    const { records, keys } = readStored();
    const ids = Array.from(new Set(records.map(item => item.report.incidentId)));
    const oldIds = new Set(ids.slice(0, Math.max(0, ids.length - 100)));
    for (const id of oldIds) {
      for (const suffix of ['.held', '.resolved']) {
        const oldKey = recordPrefix + id + suffix;
        if (keys.includes(oldKey)) localStorage.removeItem(oldKey);
      }
      localStorage.removeItem(stalePrefix + id);
    }
    return true;
  } catch { return false; }
}
export function saveGapArchive(reports: GapReport[]): boolean {
  return reports.slice(-100).map(saveGapRecord).every(Boolean);
}
export function invalidateGapCapture(report: GapReport): GapReport {
  const next: GapReport = { ...report, captureStatus: 'unavailable', captureKind: 'none' };
  try { localStorage.setItem(stalePrefix + report.incidentId, '1'); } catch { /* in-memory fallback */ }
  saveGapRecord(next);
  return next;
}
export async function postGapReport(report: GapReport, initial = false): Promise<GapReport | undefined> {
  try {
    const response = await fetch(initial ? '/connector/fullauto/gaps' : '/connector/fullauto/gap', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(initial ? { report } : report), keepalive: initial, signal: AbortSignal.timeout(3000) });
    if (!response.ok) return undefined;
    const result = await response.json();
    return result?.ok === true ? sanitizeGapReport(result.report) : undefined;
  } catch { return undefined; }
}
export async function fetchGapState(): Promise<{ reports: GapReport[]; imageIds: string[] } | undefined> {
  try {
    const response = await fetch('/connector/fullauto/gaps', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: '{}', signal: AbortSignal.timeout(3000) });
    if (!response.ok) return undefined;
    const result = await response.json();
    if (result?.ok !== true || !Array.isArray(result.reports) || !Array.isArray(result.imageIds)) return undefined;
    return { reports: result.reports.slice(-100).map(sanitizeGapReport).filter((r: GapReport | undefined): r is GapReport => !!r),
      imageIds: result.imageIds.slice(0, 16).filter((id: unknown): id is string => typeof id === 'string' &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)) };
  } catch { return undefined; }
}

export async function captureLocalFixtureImage(incidentId: string, scenario: string, signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch('/connector/fullauto/fixture-image', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ incidentId, scenario, synthetic: true, optIn: true }), signal });
    if (!response.ok || signal.aborted) return false;
    const result = await response.json();
    return !signal.aborted && result?.ok === true && result.code === 'SYNTHETIC_FIXTURE_RENDER';
  } catch { return false; }
}
