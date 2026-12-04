import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FullAutoIncidentPanel } from '../src/components/FullAutoIncidentPanel';
import { readGapArchive, sanitizeGapReport } from '../src/lib/fullAutoGap';

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('FullAuto synthetic incident panel', () => {
  it('holds an unknown cutoff, records a structured explanation and rereads without retry', async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({ ok: true, report: JSON.parse(String(init?.body)) })));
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
    expect(fetcher.mock.calls).toHaveLength(1);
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
      url.endsWith('/fixture-image') ? { ok: false, code: 'CAPTURE_UNAVAILABLE' } : { ok: true, report: JSON.parse(String(init?.body)) })));
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    fireEvent.click(screen.getByText('FullAuto Stage 2 · synthetic incident lab'));
    fireEvent.change(screen.getByLabelText('Synthetic scenario'), { target: { value: 'field_recalculated' } });
    fireEvent.click(screen.getByLabelText(/Opt in to local synthetic fixture image/));
    fireEvent.click(screen.getByRole('button', { name: 'Run synthetic incident' }));
    await screen.findByText(/Capture: unavailable/);
    expect(fetcher.mock.calls[0][0]).toBe('/connector/fullauto/fixture-image');
    expect(screen.queryByText('View local synthetic fixture rendering')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue manually' }));
    await screen.findByText(/Manual workflow remains separate/);
    expect(readGapArchive()[0]).toMatchObject({ captureStatus: 'unavailable', technicianOutcome: 'inspect_manually' });
  });
  it('never requests an image for a modal or uncertain write, even with opt-in', async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify({ ok: true, report: JSON.parse(String(init?.body)) })));
    vi.stubGlobal('fetch', fetcher);
    render(<FullAutoIncidentPanel />);
    fireEvent.click(screen.getByText('FullAuto Stage 2 · synthetic incident lab'));
    fireEvent.change(screen.getByLabelText('Synthetic scenario'), { target: { value: 'unexpected_modal' } });
    fireEvent.click(screen.getByLabelText(/Opt in to local synthetic fixture image/));
    fireEvent.click(screen.getByRole('button', { name: 'Run synthetic incident' }));
    await screen.findByText(/Capture: unavailable/);
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Stop and save gap' }));
    await screen.findByText(/Connector recorded the gap/);
    expect(fetcher.mock.calls.every(([url]) => url === '/connector/fullauto/gap')).toBe(true);
  });
});
