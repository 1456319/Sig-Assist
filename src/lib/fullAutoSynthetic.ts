// Stage 2 scaffold. Never connect this fixture-only runner to native desktop
// dispatch. No navigation, save, submission, refusal, or disposition exists here.
export const syntheticDraftRoles = ['quantity', 'daysSupply', 'startDate', 'deliveryDate'] as const;
export type SyntheticDraftRole = typeof syntheticDraftRoles[number];
type Page = 'rx_entry' | 'modal' | 'unknown';
export const workflowReportPages = ["rx_entry","modal","unknown","work_queue","patient_selection","patient_orders","facility_selection","admit_patient","order_selection","change_patient","product_selection","generic_substitution","biosimilar_substitution","house_stock","directions"] as const;
type ReportPage = typeof workflowReportPages[number];
type Outcome = 'inspect_manually' | 'abandon' | 'request_fresh_read' | 'dismissed';
type Reason = 'INVALID_PLAN' | 'IDENTITY_CHANGED' | 'UNSUPPORTED_PAGE' | 'FOCUS_OR_MODAL' |
  'FIELD_CHANGED' | 'READ_FAILED' | 'WRITE_UNCERTAIN' | 'READBACK_FAILED' | 'BUDGET_EXPIRED' | 'CUTOFF_POLICY_UNKNOWN' | 'ORDER_CLASS_REVIEW_REQUIRED' | 'STICKY_BATCH_CARRYOVER' | 'BATCH_MISMATCH' | 'WIZARD_BUTTON_UNVERIFIED' | 'WIZARD_DENIAL_BLOCKED' | 'WORK_QUEUE_SCOPE_BLOCKED';
type Phase = 'observe' | 'preflight' | 'write' | 'readback' | 'final';
type Fields = Partial<Record<SyntheticDraftRole, string>>;
export interface SyntheticSnapshot {
  identity: string; page: Page; ownedVisible: boolean; focusVerified: boolean;
  fields: Fields;
  routePolicyKnown?: boolean;
}
export interface UnexpectedStateReport {
  schemaVersion: 1; incidentId: string; appVersion: string; buildId: string;
  phase: Phase; reason: Reason; expectedPage: 'rx_entry'; observedPage: ReportPage;
  lastVerifiedPage: ReportPage; elapsedMs: number; budgetMs: number;
  identityStatus: 'verified' | 'changed' | 'unknown';
  verifiedRoles: SyntheticDraftRole[]; pendingRoles: SyntheticDraftRole[];
  writeAttempted: boolean; writeUncertain: boolean;
  captureStatus: 'not_requested' | 'unavailable' | 'failed' | 'captured_local';
  technicianOutcome: Outcome; journalStatus: 'not_requested' | 'written' | 'failed';
}
export interface SyntheticFixture {
  kind: 'synthetic-fixture';
  read(signal: AbortSignal): Promise<SyntheticSnapshot>;
  write(role: SyntheticDraftRole, value: string, signal: AbortSignal): Promise<void>;
  // Test adapter must independently verify ownership/visibility at capture time.
  // No path, pixel data or raw explanation returns to the report.
  captureLocal?(incidentId: string, signal: AbortSignal): Promise<boolean>;
  journal?(report: UnexpectedStateReport, signal: AbortSignal): Promise<void>;
  explain?(prompt: string, signal: AbortSignal): Promise<Outcome>;
}
export type SyntheticResult =
  | { state: 'ready_for_review'; verifiedRoles: SyntheticDraftRole[] }
  | { state: 'held' | 'needs_review'; report: UnexpectedStateReport };
type Plan = { identity: string; baseline: Fields; reviewed: Fields; explicitlyReviewed: boolean };
const allowed = (role: string): role is SyntheticDraftRole => (syntheticDraftRoles as readonly string[]).includes(role);
const pageOf = (value: unknown): Page => value === 'rx_entry' || value === 'modal' ? value : 'unknown';
const choiceOf = (value: unknown): Outcome =>
  value === 'inspect_manually' || value === 'abandon' || value === 'request_fresh_read' ? value : 'dismissed';

class Held extends Error {
  constructor(readonly reason: Reason) { super(reason); }
}
async function bounded<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  if (ms <= 0) throw new Held('BUDGET_EXPIRED');
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(() => fn(controller.signal)),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Held('BUDGET_EXPIRED')); }, ms); }),
    ]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

/** One explicitly reviewed fixture step at a time. Never retry or merge writes. */
export async function runSyntheticAdvancement(fixture: SyntheticFixture, plan: Plan, options: {
  budgetMs?: number; captureOptIn?: boolean;
} = {}): Promise<SyntheticResult> {
  const budgetMs = Number.isFinite(options.budgetMs) ? Math.max(1, Math.min(30000, Math.floor(options.budgetMs!))) : 5000;
  const start = performance.now();
  const remaining = () => Math.max(0, budgetMs - (performance.now() - start));
  const roles = syntheticDraftRoles.filter(role => Object.prototype.hasOwnProperty.call(plan.reviewed, role));
  const verifiedRoles: SyntheticDraftRole[] = [];
  let phase: Phase = 'observe', observedPage: Page = 'unknown', lastVerifiedPage: Page = 'unknown';
  let identityStatus: UnexpectedStateReport['identityStatus'] = 'unknown';
  let writeAttempted = false, writeUncertain = false, captureEligible = false;
  const observedExpected: Fields = { ...plan.baseline };
  const read = async (failure: Reason) => {
    captureEligible = false;
    let snapshot: SyntheticSnapshot;
    try { snapshot = await bounded(signal => fixture.read(signal), remaining()); }
    catch (error) { identityStatus = 'unknown'; throw error instanceof Held ? error : new Held(failure); }
    observedPage = pageOf(snapshot?.page);
    identityStatus = snapshot?.identity === plan.identity ? 'verified' : 'changed';
    if (identityStatus !== 'verified') throw new Held('IDENTITY_CHANGED');
    if (observedPage !== 'rx_entry') throw new Held('UNSUPPORTED_PAGE');
    if (snapshot.ownedVisible !== true || snapshot.focusVerified !== true) throw new Held('FOCUS_OR_MODAL');
    captureEligible = true;
    if (snapshot.routePolicyKnown === false) throw new Held('CUTOFF_POLICY_UNKNOWN');
    for (const role of roles) {
      if (snapshot.fields?.[role] !== observedExpected[role]) throw new Held(failure === 'READBACK_FAILED' ? failure : 'FIELD_CHANGED');
    }
    lastVerifiedPage = observedPage;
  };
  try {
    if (fixture.kind !== 'synthetic-fixture' || !plan.explicitlyReviewed || !plan.identity ||
      !roles.length || Object.keys(plan.reviewed).some(role => !allowed(role)) ||
      roles.some(role => typeof plan.reviewed[role] !== 'string' || typeof plan.baseline[role] !== 'string'))
      throw new Held('INVALID_PLAN');
    await read('READ_FAILED');
    for (const role of roles) {
      phase = 'preflight'; await read('READ_FAILED');
      const value = plan.reviewed[role]!;
      if (observedExpected[role] !== value) {
        phase = 'write'; captureEligible = false; writeAttempted = true; writeUncertain = true;
        try { await bounded(signal => fixture.write(role, value, signal), remaining()); }
        catch { throw new Held('WRITE_UNCERTAIN'); }
        observedExpected[role] = value;
        phase = 'readback'; await read('READBACK_FAILED');
        writeUncertain = false;
      }
      verifiedRoles.push(role);
    }
    phase = 'final'; await read('READBACK_FAILED');
    return { state: 'ready_for_review', verifiedRoles };
  } catch (error) {
    const reason: Reason = error instanceof Held ? error.reason : 'READ_FAILED';
    const report: UnexpectedStateReport = {
      schemaVersion: 1, incidentId: crypto.randomUUID(), appVersion: __SIG_ASSIST_VERSION__, buildId: __SIG_ASSIST_BUILD__,
      phase, reason, expectedPage: 'rx_entry', observedPage, lastVerifiedPage,
      elapsedMs: Math.round(performance.now() - start), budgetMs, identityStatus,
      verifiedRoles: [...verifiedRoles], pendingRoles: roles.filter(role => !verifiedRoles.includes(role)),
      writeAttempted, writeUncertain, captureStatus: options.captureOptIn ? 'unavailable' : 'not_requested',
      technicianOutcome: 'dismissed', journalStatus: fixture.journal ? 'failed' : 'not_requested',
    };
    // Text evidence remains useful even if local capture or journal fails.
    // A timed-out write may still be in flight; never capture or retry it.
    if (fixture.kind === 'synthetic-fixture' && options.captureOptIn && captureEligible && !writeUncertain && fixture.captureLocal) {
      try { report.captureStatus = await bounded(signal => fixture.captureLocal!(report.incidentId, signal), 4000) ? 'captured_local' : 'unavailable'; }
      catch { report.captureStatus = 'failed'; }
    }
    if (fixture.kind === 'synthetic-fixture' && fixture.explain) {
      try { report.technicianOutcome = choiceOf(await bounded(signal => fixture.explain!('Unexpected synthetic state. Inspect or abandon the draft; a fresh review is required before any retry.', signal), 5000)); }
      catch { /* dismissal or explanation failure never resumes work */ }
    }
    if (fixture.kind === 'synthetic-fixture' && fixture.journal) {
      try {
        await bounded(signal => fixture.journal!({ ...report, journalStatus: 'written' }, signal), 1000);
        report.journalStatus = 'written';
      } catch { report.journalStatus = 'failed'; }
    }
    return { state: reason === 'INVALID_PLAN' || reason === 'UNSUPPORTED_PAGE' || reason === 'CUTOFF_POLICY_UNKNOWN' ? 'needs_review' : 'held', report };
  }
}
