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

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Phase 1 Auto Process E-Rx UI and automatic holds', () => {
  it('advances once after armed detect, exact Iguana lookup and identity preflight', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Full Auto' }));

    await screen.findByText(/Phase 1 complete: Process Request invoked once; Framework advanced to Patient Selection/i, { selector: '[role="status"]' });
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ positionReview: false, autoWindow: true, processOnce: true });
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

    fireEvent.click(screen.getByRole('button', { name: 'Full Auto' }));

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
    fireEvent.click(screen.getByRole('button', { name: 'Full Auto' }));

    await screen.findByText(/Phase 1 hold:/i, { selector: '[role="status"]' });
    expect(fetcher.mock.calls.some(([url]) => url === '/connector/desktop/process-request')).toBe(false);
  });

  it('enables Stop intake during the automatic window discovery and cancels late responses', async () => {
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
    const stopButton = screen.getByRole('button', { name: 'Stop intake' }) as HTMLButtonElement;
    expect(stopButton.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Full Auto' }));
    await waitFor(() => expect(stopButton.disabled).toBe(false));
    expect(screen.getByText(/locating the Framework Work Queue/i)).toBeTruthy();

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
    fireEvent.click(screen.getByRole('button', { name: 'Full Auto' }));

    await screen.findByText(/Phase 1 uncertain \(CHECK_FRAMEWORK\)/i, { selector: '[role="status"]' });
    expect(fetcher.mock.calls.filter(([url]) => url === '/connector/desktop/process-request')).toHaveLength(1);
  });
});

describe('Phase 1 intent and changes during verification', () => {
  const pon = 'SYN-INTENT';
  const advance = '/connector/desktop/process-request';
  const done = { ok: true, attempted: true, verified: true, page: 'patient_selection' };
  const checked = { ok: true, identity, advancementEnabled: false };
  function start(options: { check?: Promise<Response>; process?: Promise<Response>; payload?: string } = {}) {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body || '{}'));
      if (url.endsWith('/detect')) return json({ ok: true, queueReady: !!request.processOnce,
        token: 'token', expiresAt: Date.now() + 60000, pon, pons: [pon] });
      if (url.endsWith('/docutrack')) return json({ ok: true, capture: {
        headers: ['Document Type', 'Text 3', 'Document #'], rows: [['E-DC Order', pon, '0071']], unreadable: 0,
      } });
      if (url === '/connector/query') return json({ ok: true, status: 200, receipt: 'receipt',
        body: request.phaseToken ? attributeExport([{ payload: options.payload ?? newRx({ pon }) }]) : '<export/>' });
      if (url === '/connector/health') return healthResponse();
      if (url.endsWith('/advancement-check')) return options.check ?? json(checked);
      if (url === advance) return options.process ?? json(done);
      return json({ ok: false });
    });
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    return fetcher;
  }
  function run() { fireEvent.click(screen.getByRole('button', { name: 'Full Auto' })); }
  it('reports the failed recheck without claiming a changed order or repeating dispatch', async () => {
    const fetcher = start({ process: Promise.resolve(json({ ok: false, attempted: false, code: 'QUEUE_CHANGED',
      queueCheck: 'ROW_BINDING', queueRow: 'MESSAGE', visibleIdentity: 'ALL_MATCH' })) });
    run();
    await screen.findByText(/Cell coordinates or grid ownership.*ROW_BINDING \/ MESSAGE.*No click was attempted/i, { selector: '[role="status"]' });
    expect(fetcher.mock.calls.filter(([url]) => url === advance)).toHaveLength(1);
    expect(screen.queryByText(/Work Queue changed before clicking/)).toBeNull();
  });

  it('never arms Process Request through Choose entry window', async () => {
    const fetcher = start();
    fireEvent.click(screen.getByRole('button', { name: 'Choose entry window' }));
    await screen.findByText(/Search complete:/i);
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ positionReview: false, chooseWindow: true });
    expect(fetcher.mock.calls.some(([url]) => url === advance)).toBe(false);
  });
  it.each(['discontinuation', 'cleared orders', 'stop'])('holds for %s arriving during preflight', async event => {
    let release!: (value: Response) => void;
    const fetcher = start({ check: new Promise(resolve => { release = resolve; }) });
    run();
    await screen.findByText(/verifying connector build identity/);
    if (event === 'discontinuation') {
      fireEvent.click(screen.getByRole('button', { name: 'Show E-DC PONs' }));
      await screen.findByText(/1 E-DC documents with a PON/);
    } else if (event === 'cleared orders') {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
      fireEvent.click(screen.getByRole('button', { name: 'Clear orders' }));
      confirm.mockRestore();
    } else fireEvent.click(screen.getByRole('button', { name: 'Stop intake' }));
    await act(async () => { release(json(checked)); });
    expect(fetcher.mock.calls.some(([url]) => url === advance)).toBe(false);
    expect(screen.getByText(/Phase 1 (hold|stopped)/i, { selector: '[role="status"]' })).toBeTruthy();
  });
  it.each(['discontinuation', 'cleared orders'])('keeps the click result but stops the handoff for %s during dispatch', async event => {
    let release!: (value: Response) => void;
    const fetcher = start({ process: new Promise(resolve => { release = resolve; }) });
    run();
    await screen.findByText(/Phase 1: invoking Process Request/);
    if (event === 'discontinuation') {
      fireEvent.click(screen.getByRole('button', { name: 'Show E-DC PONs' }));
      await screen.findByText(/1 E-DC documents with a PON/);
    } else {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
      fireEvent.click(screen.getByRole('button', { name: 'Clear orders' }));
      confirm.mockRestore();
    }
    await act(async () => { release(json({ ...done, destinationEvidence: 'source_matched' })); });
    expect(screen.getByText(/Framework advanced to Patient Selection.*handoff held/i, { selector: '[role="status"]' })).toBeTruthy();
    expect(screen.queryByLabelText(/Final SIG · editable/)).toBeNull();
    expect(fetcher.mock.calls.filter(([url]) => url === advance)).toHaveLength(1);
  });

  it('keeps local translation available without claiming that a page alone identifies the order', async () => {
    start();
    run();
    await screen.findByText(/Phase 1 complete:.*verify the order in Framework/i, { selector: '[role="status"]' });
    expect(screen.getByLabelText(/Final SIG · editable/)).toBeTruthy();
  });

  it.each(['matched', 'wrong order', 'page only', 'old token'])('only presents fresh Directions fields for the verified order (%s)', async mode => {
    const next = { ok: true, token: mode === 'old token' ? 'token' : 'fresh', pon: mode === 'wrong order' ? 'OTHER' : pon,
      pons: [pon], fields: { sig: { label: 'SIG', currentValue: 'DUMMY-SIG' } } };
    const fetcher = start({ process: Promise.resolve(json({ ...done, page: 'directions', next,
      destinationEvidence: mode === 'page only' ? 'page_only' : 'source_matched' })) });
    run();
    await screen.findByText(/Phase 1 complete:.*Directions/, { selector: '[role="status"]' });
    expect(!!screen.queryByText(/Current Framework SIG: DUMMY-SIG/)).toBe(mode === 'matched');
    expect((screen.getByRole('button', { name: 'Send approved SIG to Framework' }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetcher.mock.calls.some(([url]) => url.endsWith('/send'))).toBe(false);
  });

  it('warns when Stop arrives after dispatch and never offers a silent repeat', async () => {
    let release!: (value: Response) => void;
    const fetcher = start({ process: new Promise(resolve => { release = resolve; }) });
    run();
    await screen.findByText(/Phase 1: invoking Process Request/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop intake' }));
    await act(async () => { release(json(done)); });
    expect(fetcher.mock.calls.filter(([url]) => url === advance)).toHaveLength(1);
    expect(screen.getByText(/CHECK_FRAMEWORK/, { selector: '[role="status"]' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: /Auto Process/ })).toBeNull();
  });
  it('advances once with a flagged draft and keeps the warning and approval controls in SIG review', async () => {
    const payload = newRx({ pon, directions: 'Inhale 2 ml via nebulizer twice daily' })
      .replace('Example 0.5 MG Tablet', 'EXAMPLE NEB SOLUTION')
      .replace(/<Instruction>.*?<\/Instruction>/, '');
    const fetcher = start({ payload });
    run();
    await screen.findByText(/Phase 1 complete:.*Patient Selection/, { selector: '[role="status"]' });
    expect(fetcher.mock.calls.filter(([url]) => url === advance)).toHaveLength(1);
    expect(screen.getByText(/One or more abnormalities were identified/i)).toBeTruthy();
    expect((screen.getByLabelText(/Final SIG · editable/) as HTMLTextAreaElement).value).toMatch(/^1V/i);
    expect((screen.getByRole('button', { name: 'Copy reviewed SIG' }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetcher.mock.calls.some(([url]) => url.endsWith('/send'))).toBe(false);
  });

  it.each([
    ['controlled drug', newRx({ pon }).replace('Example 0.5 MG Tablet', 'Oxycodone5MG Tablet')],
    ['schedule evidence', newRx({ pon }).replace('</DrugCoded>', '<DEASchedule>2</DEASchedule></DrugCoded>')],
    ['two patient IDs', newRx({ pon }).replace('<SocialSecurity>', '<MedicalRecordIdentificationNumberEHR>OTHER</MedicalRecordIdentificationNumberEHR><SocialSecurity>')],
  ])('holds %s without invoking the desktop helper', async (_, payload) => {
    const fetcher = start({ payload });
    run();
    await screen.findByText(/Phase 1 (hold|complete)/, { selector: '[role="status"]' });
    expect(fetcher.mock.calls.some(([url]) => url === advance)).toBe(false);
  });
});
