import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReviewContext } from '../src/hooks/use-review-session';
import { OrderQueueView } from '../src/components/OrderQueueView';
import type { QueueOrder } from '../src/lib/orderQueue';
import { attributeExport, newRx } from './iguanaFixtures';

function Harness() {
  const [orders, setOrders] = useState<QueueOrder[]>([]);
  return (
    <ReviewContext.Provider value={{ ready: true, orders, setOrders, exclusions: [], policyRevision: 0, setExclusions: () => {} }}>
      <OrderQueueView />
    </ReviewContext.Provider>
  );
}

const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });

const identity = {
  protocolVersion: 1,
  connectorInstanceId: 'syn-instance',
  bridgeBuildId: 'syn-bridge',
  desktopBuildId: 'syn-desktop',
  advancementHelperId: 'a'.repeat(64),
  appVersion: __SIG_ASSIST_VERSION__,
  buildId: __SIG_ASSIST_BUILD__,
};

function healthResponse() {
  return json({
    ok: true,
    protocolVersion: 1,
    connectorInstanceId: identity.connectorInstanceId,
    bridgeBuildId: identity.bridgeBuildId,
    desktopBuildId: identity.desktopBuildId,
    advancementHelperId: identity.advancementHelperId,
    page: { ok: true, appVersion: __SIG_ASSIST_VERSION__, buildId: __SIG_ASSIST_BUILD__ },
  });
}

function enablePhaseOne() {
  fireEvent.click(screen.getByRole('switch', { name: /Auto Process E-Rx \(Phase 1\)/i }));
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Phase 1 Auto Process E-Rx UI and automatic holds', () => {
  it('advances once after armed detect, exact Iguana lookup, translation, and identity preflight', async () => {
    const pon = 'SYN-PHASE1-OK';
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>().mockImplementation(async url => {
      if (url.endsWith('/detect')) {
        return json({ ok: true, queueReady: true, token: 'phase1-token', expiresAt: Date.now() + 60000, pon, pons: [pon] });
      }
      if (url === '/connector/query') {
        return json({ ok: true, status: 200, receipt: 'req-exact-1', body: attributeExport([{ payload: newRx({ id: 'msg-p1', pon }) }]) });
      }
      if (url === '/connector/health') return healthResponse();
      if (url === '/connector/desktop/advancement-check') return json({ ok: true, identity, advancementEnabled: false });
      if (url === '/connector/desktop/process-request') {
        return json({ ok: true, attempted: true, verified: true, code: 'ADVANCED', page: 'patient_selection' });
      }
      return json({ ok: false });
    });
    vi.stubGlobal('fetch', fetcher);

    render(<Harness />);
    enablePhaseOne();
    fireEvent.click(screen.getByRole('button', { name: 'Auto Process E-Rx' }));

    await screen.findByText(/Phase 1 complete: Process Request invoked once; Framework advanced to Patient Selection/i, { selector: '[role="status"]' });
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ positionReview: false, chooseWindow: true, processOnce: true });
    expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toMatchObject({ filter: pon, phaseToken: 'phase1-token', before: '' });
    const processCalls = fetcher.mock.calls.filter(([url]) => url === '/connector/desktop/process-request');
    expect(processCalls).toHaveLength(1);
    expect(JSON.parse(String(processCalls[0][1]?.body))).toEqual({
      token: 'phase1-token',
      pon,
      messageId: 'msg-p1',
      sender: 'DEMO-SENDER',
      facility: 'DEMO-SITE',
      eligibleNewRx: true,
      receipt: 'req-exact-1',
      identity,
    });
  });

  it('holds automatically when a DocuTrack discontinuation warning is visible for the PON', async () => {
    const pon = 'SYN-PHASE1-EDC';
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>().mockImplementation(async url => {
      if (url.endsWith('/docutrack')) {
        return json({ ok: true, capture: { headers: ['Document Type', 'Text 3', 'Document #'], rows: [['E-DC Order', pon, '009911']], unreadable: 0 } });
      }
      if (url.endsWith('/detect')) {
        return json({ ok: true, queueReady: true, token: 'phase1-edc-token', expiresAt: Date.now() + 60000, pon, pons: [pon] });
      }
      if (url === '/connector/query') {
        return json({ ok: true, status: 200, receipt: 'req-edc-1', body: attributeExport([{ payload: newRx({ id: 'msg-edc', pon }) }]) });
      }
      return json({ ok: true, status: 200, body: '<export/>' });
    });
    vi.stubGlobal('fetch', fetcher);

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Show E-DC PONs' }));
    await screen.findByText(/1 E-DC documents with a PON/);

    enablePhaseOne();
    fireEvent.click(screen.getByRole('button', { name: 'Auto Process E-Rx' }));

    await screen.findByText(/Phase 1 hold: a DocuTrack E-DC discontinuation warning/i, { selector: '[role="status"]' });
    expect(fetcher.mock.calls.some(([url]) => url === '/connector/desktop/process-request')).toBe(false);
  });

  it.each([
    ['duplicate SigText element', (xml: string) => xml.replace('</SigText>', '</SigText><SigText>Conflicting SIG</SigText>')],
    ['trailing unclosed NewRx fragment', (xml: string) => `${xml}<Message><Body><NewRx>truncated`],
    ['missing Header/SentTime', (xml: string) => xml.replace(/<SentTime>[^<]+<\/SentTime>/, '')],
    ['multiple Body transactions', (xml: string) => xml.replace('</NewRx></Body>', '</NewRx><CancelRx/></Body>')],
    ['ambiguous structured SIG XML', (xml: string) => xml.replace('</Instruction>', '</Instruction><Instruction/>')],
  ])('holds automatically on malformed message: %s', async (_label, corrupt) => {
    const pon = 'SYN-PHASE1-BAD';
    const payload = corrupt(newRx({ id: 'msg-bad', pon }));
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>().mockImplementation(async url => {
      if (url.endsWith('/detect')) {
        return json({ ok: true, queueReady: true, token: 'phase1-bad-token', expiresAt: Date.now() + 60000, pon, pons: [pon] });
      }
      if (url === '/connector/query') {
        return json({ ok: true, status: 200, receipt: 'req-bad-1', body: attributeExport([{ payload }]) });
      }
      return json({ ok: false });
    });
    vi.stubGlobal('fetch', fetcher);

    render(<Harness />);
    enablePhaseOne();
    fireEvent.click(screen.getByRole('button', { name: 'Auto Process E-Rx' }));

    await screen.findByText(/Phase 1 hold:/i, { selector: '[role="status"]' });
    expect(fetcher.mock.calls.some(([url]) => url === '/connector/desktop/process-request')).toBe(false);
  });

  it('enables Stop intake during the initial 8-second window selection and cancels late responses', async () => {
    let resolveDetect!: (response: Response) => void;
    let detectSignal: AbortSignal | undefined;
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>().mockImplementation(async (url, init) => {
      if (url.endsWith('/detect')) {
        detectSignal = init?.signal ?? undefined;
        return new Promise<Response>(resolve => { resolveDetect = resolve; });
      }
      return json({ ok: false });
    });
    vi.stubGlobal('fetch', fetcher);

    render(<Harness />);
    enablePhaseOne();
    const stopButton = screen.getByRole('button', { name: 'Stop intake' }) as HTMLButtonElement;
    expect(stopButton.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Auto Process E-Rx' }));
    await waitFor(() => expect(stopButton.disabled).toBe(false));
    expect(screen.getByText(/click inside the Framework Work Queue window within 8 seconds/i)).toBeTruthy();

    fireEvent.click(stopButton);
    expect(detectSignal?.aborted).toBe(true);
    expect(screen.getByText('Stopped')).toBeTruthy();

    await act(async () => {
      resolveDetect(json({ ok: true, queueReady: true, token: 'late-token', expiresAt: Date.now() + 60000, pon: 'SYN-LATE', pons: ['SYN-LATE'] }));
    });
    expect(fetcher.mock.calls.some(([url]) => url === '/connector/query')).toBe(false);
    expect(fetcher.mock.calls.some(([url]) => url === '/connector/desktop/process-request')).toBe(false);
  });

  it('reports uncertain without retrying when Process Request cannot verify the destination', async () => {
    const pon = 'SYN-PHASE1-UNCERTAIN';
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>().mockImplementation(async url => {
      if (url.endsWith('/detect')) {
        return json({ ok: true, queueReady: true, token: 'phase1-unc-token', expiresAt: Date.now() + 60000, pon, pons: [pon] });
      }
      if (url === '/connector/query') {
        return json({ ok: true, status: 200, receipt: 'req-unc-1', body: attributeExport([{ payload: newRx({ id: 'msg-unc', pon }) }]) });
      }
      if (url === '/connector/health') return healthResponse();
      if (url === '/connector/desktop/advancement-check') return json({ ok: true, identity, advancementEnabled: false });
      if (url === '/connector/desktop/process-request') {
        return json({ ok: false, attempted: true, uncertain: true, code: 'CHECK_FRAMEWORK' });
      }
      return json({ ok: false });
    });
    vi.stubGlobal('fetch', fetcher);

    render(<Harness />);
    enablePhaseOne();
    fireEvent.click(screen.getByRole('button', { name: 'Auto Process E-Rx' }));

    await screen.findByText(/Phase 1 uncertain \(CHECK_FRAMEWORK\)/i, { selector: '[role="status"]' });
    expect(fetcher.mock.calls.filter(([url]) => url === '/connector/desktop/process-request')).toHaveLength(1);
  });
});
