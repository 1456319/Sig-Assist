import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FullAutoIncidentPanel } from '../src/components/FullAutoIncidentPanel';
import { readGapArchive, sanitizeGapReport, saveGapRecord, diagnosticBuildId, gapArchiveKey, type GapReport } from '../src/lib/fullAutoGap';

const emptyState = { ok: true, reports: [], imageIds: [] };
function gapResponse(url: string, init?: RequestInit) {
  const body = JSON.parse(String(init?.body ?? '{}'));
  return url.endsWith('/gaps') && !body.report
    ? emptyState : { ok: true, report: body.report ?? body };
}
function meaningfulCalls(calls: unknown[][]) {
  return calls.filter(([url, init]) => !(url === '/connector/fullauto/gaps' && (init as RequestInit)?.body === '{}'));
}
const heldFixture = (incidentId: string, captureStatus: GapReport['captureStatus'] = 'not_requested'): GapReport => ({
  schemaVersion: 1, synthetic: true, incidentId, appVersion: __SIG_ASSIST_VERSION__, buildId: __SIG_ASSIST_BUILD__,
  phase: 'observe', reason: 'FIELD_CHANGED', expectedPage: 'rx_entry', observedPage: 'rx_entry', lastVerifiedPage: 'unknown',
  identityStatus: 'verified', verifiedRoles: [], pendingRoles: ['quantity'], elapsedMs: 1, budgetMs: 5000,
  writeAttempted: false, writeUncertain: false, captureStatus, captureKind: captureStatus === 'captured_local' ? 'synthetic_fixture_render' : 'none',
  technicianOutcome: 'dismissed', explanation: 'other_or_unsure', rereadStatus: 'not_requested',
});
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('FullAuto synthetic incident panel', () => {
  it('holds an unknown cutoff, records a structured explanation and rereads without retry', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(gapResponse(url, init))));
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    fireEvent.click(screen.getByText('FullAuto Stage 2 · synthetic incident lab'));
    fireEvent.change(screen.getByLabelText('Synthetic scenario'), { target: { value: 'route_policy_unknown' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run synthetic incident' }));
    expect(await screen.findByText('Explain what happened')).toBeTruthy();
    expect(screen.getByText(/CUTOFF_POLICY_UNKNOWN/)).toBeTruthy();
    expect(readGapArchive()[0]).toMatchObject({ technicianOutcome: 'dismissed', explanation: 'other_or_unsure' });
    fireEvent.change(screen.getByLabelText('Gap explanation'), { target: { value: 'route_policy_unknown' } });
    fireEvent.click(screen.getByRole('button', { name: 'Re-read fixture (no retry)' }));
    await screen.findByText(/Connector recorded the gap/);
    await waitFor(() => expect(readGapArchive()[0]?.technicianOutcome).toBe('request_fresh_read'));
    expect(readGapArchive()[0]).toMatchObject({ synthetic: true, reason: 'CUTOFF_POLICY_UNKNOWN', explanation: 'route_policy_unknown',
      technicianOutcome: 'request_fresh_read', rereadStatus: 'observed', writeAttempted: false });
    expect(meaningfulCalls(fetcher.mock.calls).map(([url]) => url)).toEqual(['/connector/fullauto/gaps', '/connector/fullauto/gap']);
    expect(JSON.parse(String(meaningfulCalls(fetcher.mock.calls)[0][1] && (meaningfulCalls(fetcher.mock.calls)[0][1] as RequestInit).body)).report.technicianOutcome).toBe('dismissed');
    expect((meaningfulCalls(fetcher.mock.calls)[0][1] as RequestInit).keepalive).toBe(true);
    expect(screen.getByRole('button', { name: 'Export synthetic gap notes (1)' })).toBeTruthy();
    expect(sanitizeGapReport({ ...readGapArchive()[0], arbitrary: 'private-canary' })).not.toHaveProperty('arbitrary');
  });
  it('keeps the uncertain write held and gap export available if the bridge fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fixture failure'); }));
    render(<FullAutoIncidentPanel />);
    fireEvent.click(screen.getByText('FullAuto Stage 2 · synthetic incident lab'));
    fireEvent.change(screen.getByLabelText('Synthetic scenario'), { target: { value: 'write_uncertain' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run synthetic incident' }));
    await screen.findByText(/WRITE_UNCERTAIN/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop and save gap' }));
    await screen.findByText(/Connector record unavailable/);
    expect(readGapArchive()[0]).toMatchObject({ writeUncertain: true, technicianOutcome: 'abandon' });
  });
  it('offers opt-in fixture rendering but holds when capture is unavailable', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(
      url.endsWith('/fixture-image') ? { ok: false, code: 'CAPTURE_UNAVAILABLE' } : gapResponse(url, init))));
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    fireEvent.click(screen.getByText('FullAuto Stage 2 · synthetic incident lab'));
    fireEvent.change(screen.getByLabelText('Synthetic scenario'), { target: { value: 'field_recalculated' } });
    fireEvent.click(screen.getByLabelText(/Opt in to local synthetic fixture image/));
    fireEvent.click(screen.getByRole('button', { name: 'Run synthetic incident' }));
    await screen.findByText(/Capture: unavailable/);
    expect(meaningfulCalls(fetcher.mock.calls)[0][0]).toBe('/connector/fullauto/fixture-image');
    expect(screen.queryByText('View local synthetic fixture rendering')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue manually' }));
    await screen.findByText(/Manual workflow remains separate/);
    expect(readGapArchive()[0]).toMatchObject({ captureStatus: 'unavailable', technicianOutcome: 'inspect_manually' });
  });
  it('never requests an image for a modal or uncertain write, even with opt-in', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(gapResponse(url, init))));
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    fireEvent.click(screen.getByText('FullAuto Stage 2 · synthetic incident lab'));
    fireEvent.change(screen.getByLabelText('Synthetic scenario'), { target: { value: 'unexpected_modal' } });
    fireEvent.click(screen.getByLabelText(/Opt in to local synthetic fixture image/));
    fireEvent.click(screen.getByRole('button', { name: 'Run synthetic incident' }));
    await screen.findByText(/Capture: unavailable/);
    expect(meaningfulCalls(fetcher.mock.calls).map(([url]) => url)).toEqual(['/connector/fullauto/gaps']);
    fireEvent.click(screen.getByRole('button', { name: 'Stop and save gap' }));
    await screen.findByText(/Connector recorded the gap/);
    expect(meaningfulCalls(fetcher.mock.calls).map(([url]) => url)).toEqual(['/connector/fullauto/gaps', '/connector/fullauto/gap']);
  });
  it('shows the passive route hold, preserves the state trace and does not dispatch any write', async () => {
    const frame = { expectedView: 'directions', observedView: 'directions', snapshotCode: 'OK', identity: 'verified',
      preview: 'none', roles: ['draft_sig'], unavailable: [], reason: 'OK' };
    const trace = { schemaVersion: 1, synthetic: true, route: 'morning', clock: 'before', policy: 'unknown', fault: 'none',
      policyOutcome: 'unknown', frames: [frame], state: 'held', reason: 'CUTOFF_POLICY_UNKNOWN', elapsedMs: 2, writeAttempted: false, writeUncertain: false };
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(
      url.endsWith('/dry-run') ? { ok: true, result: { ...trace, canary: 'PRIVATE-CANARY' } } : gapResponse(url, init))));
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    fireEvent.click(screen.getByText('FullAuto Stage 2 · synthetic incident lab'));
    fireEvent.change(screen.getByLabelText('Fixture sequence'), { target: { value: 'legacy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run passive fixture dry-run' }));
    await screen.findByText('Explain what happened');
    expect(screen.getByRole('region', { name: 'Dry-run state log' })).toBeTruthy();
    expect(readGapArchive()[0]?.dryRunTrace).toEqual(trace);
    fireEvent.change(screen.getByLabelText('Gap explanation'), { target: { value: 'route_policy_unknown' } });
    fireEvent.click(screen.getByRole('button', { name: 'Re-read fixture (no retry)' }));
    await screen.findByText(/Connector recorded the gap/);
    expect(readGapArchive()[0]).toMatchObject({ dryRunTrace: trace, technicianOutcome: 'request_fresh_read', rereadStatus: 'observed', writeAttempted: false });
    expect(meaningfulCalls(fetcher.mock.calls).map(([url]) => url)).toEqual(['/connector/fullauto/dry-run', '/connector/fullauto/gaps', '/connector/fullauto/dry-run', '/connector/fullauto/gap']);
    expect(JSON.stringify(readGapArchive())).not.toContain('PRIVATE-CANARY');
  });
  it('keeps independent incident records and updates the idle tab count on storage events', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(emptyState))));
    const one = heldFixture('11111111-1111-4111-8111-111111111111');
    const two = heldFixture('22222222-2222-4222-8222-222222222222');
    expect(saveGapRecord(one)).toBe(true);
    render(<FullAutoIncidentPanel />);
    expect(screen.getByText('Export synthetic gap notes (1)')).toBeTruthy();
    act(() => {
      saveGapRecord(two);
      window.dispatchEvent(new StorageEvent('storage', { key: gapArchiveKey + '.record.' + two.incidentId + '.held' }));
    });
    expect(screen.getByText('Export synthetic gap notes (2)')).toBeTruthy();
    expect(saveGapRecord({ ...one, technicianOutcome: 'abandon' })).toBe(true);
    expect(saveGapRecord(one)).toBe(true); // delayed abandoned-hold response
    expect(readGapArchive().find(r => r.incidentId === one.incidentId)?.technicianOutcome).toBe('abandon');
    expect(readGapArchive()).toHaveLength(2);
  });
  it('downgrades stale captured images on mount without losing the resolved gap', async () => {
    const report = { ...heldFixture('33333333-3333-4333-8333-333333333333', 'captured_local'), technicianOutcome: 'abandon' as const };
    saveGapRecord(report);
    const fetcher = vi.fn(async () => new Response(JSON.stringify(emptyState)));
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    await waitFor(() => expect(readGapArchive()[0]).toMatchObject({ captureStatus: 'unavailable', captureKind: 'none', technicianOutcome: 'abandon' }));
    saveGapRecord(report);
    expect(readGapArchive()[0]?.captureStatus).toBe('unavailable');
    expect(screen.getByText('Export synthetic gap notes (1)')).toBeTruthy();
  });
  it('does not downgrade an image merely because the connector cannot be reached', async () => {
    const report = heldFixture('44444444-4444-4444-8444-444444444444', 'captured_local');
    saveGapRecord(report);
    const fetcher = vi.fn(async () => { throw Error('offline'); });
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(readGapArchive()[0]?.captureStatus).toBe('captured_local');
  });
  it('archives diagnostic-only unknown build identity without accepting raw legacy build text', () => {
    const report = heldFixture('55555555-5555-4555-8555-555555555555');
    expect(__SIG_ASSIST_BUILD__).toMatch(/^[a-f0-9]{64}$/i);
    expect(diagnosticBuildId(__SIG_ASSIST_BUILD__)).toBe(__SIG_ASSIST_BUILD__);
    expect(diagnosticBuildId('short-or-private')).toBe('unknown');
    expect(sanitizeGapReport({ ...report, buildId: 'short-or-private' })).toBeUndefined();
    expect(sanitizeGapReport({ ...report, buildId: 'unknown' })?.buildId).toBe('unknown');
  });
  it('recovers an abandoned connector hold when the lab is opened after browser storage loss', async () => {
    const report = heldFixture('66666666-6666-4666-8666-666666666666');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ...emptyState, reports: [report] }))));
    render(<FullAutoIncidentPanel />);
    // Toggle explicitly: opening the lab must reconcile even with no local records.
    const details = screen.getByText('FullAuto Stage 2 · synthetic incident lab').closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await screen.findByText('Export synthetic gap notes (1)');
    expect(readGapArchive()[0]).toMatchObject({ incidentId: report.incidentId, technicianOutcome: 'dismissed' });
    expect(screen.queryByText('Explain what happened')).toBeNull();
  });
  it('holds a documented order classification, archives only allowlisted evidence gaps and preserves cutoff uncertainty', async () => {
    const frame = { expectedView: 'directions', observedView: 'directions', snapshotCode: 'OK', identity: 'verified',
      preview: 'none', roles: ['draft_sig'], unavailable: [], reason: 'OK' };
    const trace = { schemaVersion: 1, synthetic: true, route: 'morning', clock: 'before', policy: 'unknown', fault: 'none',
      orderClass: 'paxit_profile_alf_valid', classification: { status: 'review_required', requiredEvidence: ["facility_class","cycle_fill","unit_dose","profile_only","package_type","quantity","days_supply","pharmacy_site","order_validity","total_qty_written","refills"] },
      policyOutcome: 'unknown', frames: [frame], state: 'held', reason: 'CUTOFF_POLICY_UNKNOWN', elapsedMs: 2, writeAttempted: false, writeUncertain: false };
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(
      url.endsWith('/dry-run') ? { ok: true, result: { ...trace, privateValue: 'PRIVATE-CANARY' } } : gapResponse(url, init))));
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    fireEvent.click(screen.getByText('FullAuto Stage 2 · synthetic incident lab'));
    fireEvent.change(screen.getByLabelText('Fixture order class'), { target: { value: 'paxit_profile_alf_valid' } });
    fireEvent.change(screen.getByLabelText('Fixture sequence'), { target: { value: 'legacy' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run passive fixture dry-run' }));
    await screen.findByText('Explain what happened');
    expect(screen.getByText(/Evidence not established:.*total_qty_written, refills/)).toBeTruthy();
    expect(readGapArchive()[0]?.dryRunTrace).toEqual(trace);
    expect(JSON.stringify(readGapArchive())).not.toContain('PRIVATE-CANARY');
    expect(sanitizeGapReport({ ...readGapArchive()[0], dryRunTrace: { ...trace, classification: { status: 'review_required', requiredEvidence: ['PRIVATE-CANARY'] } } })).toBeUndefined();
  });
  it('defaults to documented NewRx, holds sticky batch and persists the no-dispatch trace', async () => {
    const base = { snapshotCode: 'OK', identity: 'verified', preview: 'none', unavailable: [] };
    const trace = { schemaVersion: 1, synthetic: true, route: 'morning', clock: 'before', policy: 'inclusive', fault: 'none',
      sequence: 'newrx', patientBranch: 'direct', substitution: 'none', expectedBatch: null, batchCase: 'other_directions', wizardButtons: 'inverted',
      policyOutcome: 'eligible', state: 'held', reason: 'STICKY_BATCH_CARRYOVER', elapsedMs: 1, writeAttempted: false, writeUncertain: false,
      frames: [
        { ...base, expectedView: 'work_queue', observedView: 'work_queue', roles: [], reason: 'OK', wizardGuard: 'process_back_refuse_next_blocked' },
        { ...base, expectedView: 'product_selection', observedView: 'product_selection', roles: ['drug'], reason: 'OK' },
        { ...base, expectedView: 'directions', observedView: 'directions', roles: ['draft_sig','batch'], reason: 'STICKY_BATCH_CARRYOVER', batchComparison: 'sticky_carryover' },
      ] };
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(
      url.endsWith('/dry-run') ? { ok: true, result: trace } : gapResponse(url, init))));
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    fireEvent.click(screen.getByText('FullAuto Stage 2 · synthetic incident lab'));
    expect((screen.getByLabelText('Fixture sequence') as HTMLSelectElement).value).toBe('newrx');
    fireEvent.change(screen.getByLabelText('Fixture cutoff rule'), { target: { value: 'inclusive' } });
    fireEvent.change(screen.getByLabelText('Batch fixture'), { target: { value: 'other_directions' } });
    fireEvent.click(screen.getByRole('button', { name: 'Run passive fixture dry-run' }));
    await screen.findByText('Explain what happened');
    expect(readGapArchive()[0]?.dryRunTrace).toEqual(trace);
    expect(screen.getByText(/wizard process_back_refuse_next_blocked/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Gap explanation'), { target: { value: 'sticky_batch_review' } });
    fireEvent.click(screen.getByRole('button', { name: 'Stop and save gap' }));
    await screen.findByText(/Connector recorded the gap/);
    expect(readGapArchive()[0]).toMatchObject({ reason: 'STICKY_BATCH_CARRYOVER', observedPage: 'directions', lastVerifiedPage: 'product_selection', technicianOutcome: 'abandon', writeAttempted: false });
    expect(sanitizeGapReport({ ...readGapArchive()[0], observedPage: 'unknown', lastVerifiedPage: 'unknown' })).toMatchObject({ observedPage: 'directions', lastVerifiedPage: 'product_selection' });
    expect(meaningfulCalls(fetcher.mock.calls).map(([url]) => url)).toEqual(['/connector/fullauto/dry-run', '/connector/fullauto/gaps', '/connector/fullauto/gap']);
  });
});
