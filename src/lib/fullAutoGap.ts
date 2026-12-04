import type { UnexpectedStateReport } from './fullAutoSynthetic';
import { sanitizeDryRunTrace, type DryRunTrace } from './fullAutoDryRun';

export const gapExplanations = [
  ['unmapped_screen', 'An unmapped screen appeared'],
  ['unexpected_modal', 'An unexpected modal appeared'],
  ['route_policy_unknown', 'The cutoff or route rule is unknown'],
  ['focus_changed', 'Focus or the active window changed'],
  ['field_recalculated', 'A field changed or recalculated'],
  ['write_uncertain', 'A write could not be confirmed'],
  ['other_or_unsure', 'Other / not sure'],
] as const;
export type GapExplanation = typeof gapExplanations[number][0];
export type GapReport = Omit<UnexpectedStateReport, 'journalStatus'> & {
  synthetic: true; dryRunTrace?: DryRunTrace; captureKind: 'synthetic_fixture_render' | 'none'; explanation: GapExplanation; rereadStatus: 'not_requested' | 'observed' | 'unavailable';
};

const enums = {
  phase: ['observe', 'preflight', 'write', 'readback', 'final'],
  reason: ['INVALID_PLAN', 'IDENTITY_CHANGED', 'UNSUPPORTED_PAGE', 'FOCUS_OR_MODAL', 'FIELD_CHANGED', 'READ_FAILED', 'WRITE_UNCERTAIN', 'READBACK_FAILED', 'BUDGET_EXPIRED', 'CUTOFF_POLICY_UNKNOWN'],
  observedPage: ['rx_entry', 'modal', 'unknown'], lastVerifiedPage: ['rx_entry', 'modal', 'unknown'],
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
      typeof r.buildId !== 'string' || !/^[a-f0-9]{64}$/i.test(r.buildId) ||
      Object.entries(enums).some(([key, values]) => typeof r[key] !== 'string' || !values.includes(r[key] as never)) ||
      typeof r.writeAttempted !== 'boolean' || typeof r.writeUncertain !== 'boolean' ||
      typeof r.elapsedMs !== 'number' || !Number.isFinite(r.elapsedMs) || r.elapsedMs < 0 ||
      typeof r.budgetMs !== 'number' || !Number.isFinite(r.budgetMs) || r.budgetMs < 1 || r.budgetMs > 30000) return undefined;
  const list = (v: unknown): v is string[] => Array.isArray(v) && v.length <= roles.length && v.every(role => roles.includes(role));
  if (!list(r.verifiedRoles) || !list(r.pendingRoles) || r.verifiedRoles.some(role => (r.pendingRoles as string[]).includes(role))) return undefined;
  const dryRunTrace = r.dryRunTrace === undefined ? undefined : sanitizeDryRunTrace(r.dryRunTrace);
  if (r.dryRunTrace !== undefined && (!dryRunTrace || dryRunTrace.state !== 'held' || dryRunTrace.reason !== r.reason || r.writeAttempted !== false)) return undefined;
  return { schemaVersion: 1, synthetic: true, ...(dryRunTrace ? { dryRunTrace } : {}), incidentId: r.incidentId, appVersion: r.appVersion, buildId: r.buildId,
    expectedPage: 'rx_entry', captureKind: r.captureStatus === 'captured_local' ? 'synthetic_fixture_render' : 'none', ...Object.fromEntries(Object.keys(enums).map(key => [key, r[key]])),
    elapsedMs: Math.min(60000, Math.round(r.elapsedMs)), budgetMs: Math.round(r.budgetMs),
    verifiedRoles: [...new Set(r.verifiedRoles)], pendingRoles: [...new Set(r.pendingRoles)],
    writeAttempted: r.writeAttempted, writeUncertain: r.writeUncertain } as GapReport;
}
const storageKey = 'sig-assist.fullauto.synthetic-gaps.v1';
export function readGapArchive(): GapReport[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(data) ? data.slice(-100).map(sanitizeGapReport).filter((r): r is GapReport => !!r) : [];
  } catch { return []; }
}
export function saveGapArchive(reports: GapReport[]): boolean {
  try { localStorage.setItem(storageKey, JSON.stringify(reports.slice(-100).map(sanitizeGapReport).filter(Boolean))); return true; }
  catch { return false; }
}
export async function postGapReport(report: GapReport): Promise<GapReport | undefined> {
  try {
    const response = await fetch('/connector/fullauto/gap', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report), signal: AbortSignal.timeout(3000) });
    if (!response.ok) return undefined;
    const result = await response.json();
    return result?.ok === true ? sanitizeGapReport(result.report) : undefined;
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
