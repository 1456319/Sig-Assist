import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { buildReceivedTimeWindow, parseFrameworkTimestamp } from '../src/lib/iguana/timeWindow';
import { traceLogger } from '../src/lib/diagnostics/traceLogger';
import { extractErxContext } from '../scripts/framework-erx-context.mjs';
import { createDesktopSession } from '../scripts/framework-desktop.mjs';
import { ReviewContext } from '../src/hooks/use-review-session';
import { OrderQueueView } from '../src/components/OrderQueueView';
import type { QueueOrder } from '../src/lib/orderQueue';
import { attributeExport, newRx } from './iguanaFixtures';

function Harness() {
  const [orders, setOrders] = useState<QueueOrder[]>([]);
  return <ReviewContext.Provider value={{ ready: true, orders, setOrders, exclusions: [], policyRevision: 0, setExclusions: () => {} }}><OrderQueueView /></ReviewContext.Provider>;
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Framework WorkQueueView Received-time fallback', () => {
  it('displays the single current exact translation and clears it immediately when the next order hides its identity', async () => {
    let current = 'SYN-A';
    let queries = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.endsWith('/detect')
        ? { ok: true, pon: current || null, pons: current ? [current] : [], openErxWindows: 1 }
        : { ok: true, status: 200, body: attributeExport(++queries === 1 ? [{ payload: newRx({ pon: 'SYN-A' }) }] : []) };
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    }));
    render(<Harness />);
    const detect = screen.getByRole('button', { name: 'Detect open E-Rx' });
    fireEvent.click(detect);
    expect(await screen.findByLabelText('Final SIG · editable, uppercase')).toBeTruthy();
    expect(screen.getByText(/Time to translation.*ms/i)).toBeTruthy();
    current = '';
    fireEvent.click(detect);
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
    await screen.findByText(/its PON could not be read/i);
    expect(within(screen.getByRole('region', { name: 'Orders' })).queryAllByRole('button')).toHaveLength(0);
    current = 'SYN-A';
    fireEvent.click(detect);
    await screen.findByText(/No matching orders are loaded/i);
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Orders' })).queryAllByRole('button')).toHaveLength(0);
  });

  it('parses 24-hour PART_Editor and 12-hour AM/PM Framework timestamps without timezone drift', () => {
    expect(buildReceivedTimeWindow('12/02/2026 04:20:01', 15)).toEqual({
      after: '2026/12/02 04:05:01',
      before: '2026/12/02 04:35:01',
      center: '2026/12/02 04:20:01',
    });
    expect(buildReceivedTimeWindow('12/1/2026 8:29:29 PM', 15)).toEqual({
      after: '2026/12/01 20:14:29',
      before: '2026/12/01 20:44:29',
      center: '2026/12/01 20:29:29',
    });
    expect(buildReceivedTimeWindow('12/01/2026 23:55:00', 15)).toEqual({
      after: '2026/12/01 23:40:00',
      before: '2026/12/02 00:10:00',
      center: '2026/12/01 23:55:00',
    });
    expect(parseFrameworkTimestamp('02/30/2026 10:00:00')).toBeUndefined();
    expect(parseFrameworkTimestamp('not a date')).toBeUndefined();
  });

  it('extracts erxContext directly from FrameworkDesktop diagnostics when ERxGrid exposes zero rows', async () => {
    const session = createDesktopSession({
      run: async () => ({
        ok: true,
        pon: null,
        pons: [],
        openErxWindows: 1,
        instances: 1,
        entryWindow: { pid: 100, started: '1', id: 'w1', handle: 1, title: 'FrameworkLTC - Example Facility (DEMO-SITE)' },
        diagnostics: {
          windows: [{
            openErx: true,
            title: 'FrameworkLTC - Example Facility (DEMO-SITE)',
            controls: [
              { automationId: '', name: 'MessageReceivedTextbox', value: '12/2/2026 4:20:01 AM', inOpenErx: true, hidden: false, offscreen: false, inTriage: false },
              { automationId: 'PART_Editor', name: 'MessageReceivedTextbox', value: '12/02/2026 04:20:01', inOpenErx: true, hidden: false, offscreen: false, inTriage: false },
              { automationId: 'PART_Editor', name: 'MessageTypeTextbox', value: 'New Prescription Request', inOpenErx: true, hidden: false, offscreen: false, inTriage: false },
              { automationId: 'PART_Editor', name: 'CurrentFolder', value: 'Process - 03', inOpenErx: true, hidden: false, offscreen: false, inTriage: false },
            ],
          }],
        },
      }),
    });
    const result = await session('detect');
    expect(result.ok).toBe(true);
    expect(result.erxContext).toEqual({
      messageReceived: '12/02/2026 04:20:01',
      messageType: 'New Prescription Request',
      currentFolder: 'Process - 03',
      facilityCode: 'DEMO-SITE',
    });
  });

  it('reads a visible PART_Editor from its own named header when the wrapper has no value', () => {
    const controls = [
      { id: 'header', automationId: 'MessageReceivedTextbox', value: '' },
      { id: 'editor', parentId: 'header', automationId: 'PART_Editor', value: '12/02/2026 04:20:01' },
      { id: 'unrelated', parentId: 'other', automationId: 'PART_Editor', value: '12/03/2026 04:20:01' },
    ].map(control => ({ ...control, inOpenErx: true }));
    const extract = (list: typeof controls) => extractErxContext({ diagnostics: { windows: [{ openErx: true, controls: list }] } });
    expect(extract(controls)?.messageReceived).toBe('12/02/2026 04:20:01');
    expect(extract([...controls, { ...controls[1], id: 'conflict', value: '12/04/2026 04:20:01' }])).toEqual({ ambiguous: true });
    expect(extract(controls.slice(1))).toBeUndefined();
  });

  it('forwards sanitized erxContext through the desktop bridge session', async () => {
    const session = createDesktopSession({
      run: async () => ({
        ok: true,
        pon: null,
        pons: [],
        openErxWindows: 1,
        instances: 1,
        erxContext: {
          messageReceived: ' 12/02/2026 04:20:01 ',
          messageType: 'New Prescription Request',
          currentFolder: 'Process - 03',
          facilityCode: 'DEMO-SITE',
        },
      }),
    });
    const result = await session('detect');
    expect(result.ok).toBe(true);
    expect(result.erxContext).toEqual({
      messageReceived: '12/02/2026 04:20:01',
      messageType: 'New Prescription Request',
      currentFolder: 'Process - 03',
      facilityCode: 'DEMO-SITE',
    });
  });

  it('automatically queries Iguana around Received time when ERxGrid hides its cells, keeping technician selection mandatory', async () => {
    const payload = newRx({ pon: 'SYN-HIDDEN-GRID-1' });
    const fetcher = vi.fn().mockImplementation(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/detect')
        ? {
            ok: true,
            pon: null,
            pons: [],
            openErxWindows: 1,
            instances: 1,
            erxContext: { messageReceived: '12/02/2026 04:20:01', messageType: 'New Prescription Request', facilityCode: 'DEMO-SITE' },
          }
        : { ok: true, status: 200, body: attributeExport([{ payload, time: '2026-12-02 04:20:01.000' }]) },
    ), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));

    await screen.findByText(/Fallback time search \(±15 min around 12\/02\/2026 04:20:01 · facility DEMO-SITE\): 1 logs · 1 added · 1 matching/);
    const queryBody = JSON.parse(fetcher.mock.calls[1][1].body);
    expect(queryBody).toMatchObject({
      after: '2026/12/02 04:05:01',
      before: '2026/12/02 04:35:01',
      filter: '',
    });
    // Must not auto-select the order; technician selects it explicitly.
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
    fireEvent.click(within(screen.getByRole('region', { name: 'Orders' })).getByRole('button'));
    expect(await screen.findByLabelText('Final SIG · editable, uppercase')).toBeTruthy();
    expect(screen.getByText(/Time to translation.*ms/i)).toBeTruthy();
  });

  it('still triggers Received-time fallback when an older connector omits erxContext and returns diagnostics only', async () => {
    const payload = newRx({ pon: 'SYN-OLD-CONNECTOR-1' });
    const fetcher = vi.fn().mockImplementation(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/detect')
        ? {
            ok: true,
            pon: null,
            pons: [],
            openErxWindows: 1,
            instances: 1,
            warnings: [
              'The PON could not be read from an open E-Rx detail grid. Export desktop diagnostics if the order is missing.',
              'The entry window was found, but Framework is not exposing its E-Rx cells after automatic recovery. Close and reopen the E-Rx detail screen in that same entry window, then detect again. If it persists, download the PON detection report.',
            ],
            diagnostics: {
              windows: [{
                openErx: true,
                title: 'FrameworkLTC - Example Facility (DEMO-SITE)',
                controls: [
                  { automationId: 'PART_Editor', name: 'MessageReceivedTextbox', value: '12/01/2026 17:13:31', inOpenErx: true, hidden: false, offscreen: false, inTriage: false },
                  { automationId: 'PART_Editor', name: 'MessageTypeTextbox', value: 'New Prescription Request', inOpenErx: true, hidden: false, offscreen: false, inTriage: false },
                ],
              }],
            },
          }
        : { ok: true, status: 200, body: attributeExport([{ payload, time: '2026-12-01 17:13:31.000' }]) },
    ), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));

    await screen.findByText(/Fallback time search \(±15 min around 12\/01\/2026 17:13:31 · facility DEMO-SITE\): 1 logs · 1 added · 1 matching/);
    expect(screen.queryByText(/Close and reopen the E-Rx detail screen/)).toBeNull();
    const queryBody = JSON.parse(fetcher.mock.calls[1][1].body);
    expect(queryBody).toMatchObject({
      after: '2026/12/01 16:58:31',
      before: '2026/12/01 17:28:31',
      filter: '',
    });
  });

  it('offers one-click ±2 hour widening when the initial ±15 minute fallback window returns zero logs', async () => {
    const bodies = ['<export/>', attributeExport([{ payload: newRx({ pon: 'SYN-WIDENED-1' }), time: '2026-12-02 04:20:01.000' }])];
    const fetcher = vi.fn().mockImplementation(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/detect')
        ? {
            ok: true,
            pon: null,
            pons: [],
            openErxWindows: 1,
            instances: 1,
            erxContext: { messageReceived: '12/02/2026 04:20:01', facilityCode: 'UNMATCHED-FAC' },
          }
        : { ok: true, status: 200, body: bodies.shift() ?? '<export/>' },
    ), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));

    await screen.findByText(/No eligible E-Rx candidates were returned within ±15 minutes/);
    fireEvent.click(screen.getByRole('button', { name: 'Widen time search (±2 hours)' }));
    await screen.findByText(/Fallback time search \(±2 hr around 12\/02\/2026 04:20:01\): 1 logs · 1 added · 1 by time only/);
    expect(screen.getByText(/No result matches the Framework facility/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Widen time search (±2 hours)' })).toBeNull();
    const widenedBody = JSON.parse(fetcher.mock.calls[2][1].body);
    expect(widenedBody).toMatchObject({
      after: '2026/12/02 02:20:01',
      before: '2026/12/02 06:20:01',
      filter: '',
    });
  });
  it('excludes a saved unrelated order from an empty current lookup and restores saved browsing', async () => {
    const saved = newRx({ pon: 'SYN-SAVED-ONLY' });
    let queries = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/detect')
        ? { ok: true, pon: null, pons: [], openErxWindows: 1, instances: 1, erxContext: { messageReceived: '12/02/2026 04:20:01', facilityCode: 'DEMO-SITE' } }
        : { ok: true, status: 200, body: ++queries === 1 ? attributeExport([{ payload: saved }]) : '<export/>' },
    ), { headers: { 'content-type': 'application/json' } })));
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Load recent E-Rx' }));
    await screen.findByText('SYN-SAVED-ONLY');
    fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));
    await screen.findByText(/0 logs · 0 added · 0 matching/);
    expect(within(screen.getByRole('region', { name: 'Orders' })).queryByText('SYN-SAVED-ONLY')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all saved' }));
    expect(within(screen.getByRole('region', { name: 'Orders' })).getByText('SYN-SAVED-ONLY')).toBeTruthy();
  });

  it('ignores a late response after Stop intake even if fetch ignores abort', async () => {
    let resolveQuery!: (value: Response) => void;
    const pending = new Promise<Response>(resolve => { resolveQuery = resolve; });
    const fetcher = vi.fn(async (url: string) => url.endsWith('/detect')
      ? new Response(JSON.stringify({ ok: true, pon: null, pons: [], openErxWindows: 1, instances: 1, erxContext: { messageReceived: '12/02/2026 04:20:01', facilityCode: 'DEMO-SITE' } }), { headers: { 'content-type': 'application/json' } })
      : pending);
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));
    await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url.endsWith('/query'))).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Stop intake' }));
    await act(async () => { resolveQuery(new Response(JSON.stringify({ ok: true, status: 200, body: attributeExport([{ payload: newRx({ pon: 'SYN-LATE' }), time: '2026-12-02 04:20:01.000' }]) }), { headers: { 'content-type': 'application/json' } })); });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Detect open E-Rx' }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText('SYN-LATE')).toBeNull();
    expect(screen.getByText('Stopped')).toBeTruthy();
  });
  it('counts only in-window duplicates of the current saved revision and widens on historical replay', async () => {
    const old = newRx({ id: 'synthetic-old', pon: 'SYN-CURRENT', sentTime: '2026-10-02T04:00:00Z' });
    const current = newRx({ id: 'synthetic-current', pon: 'SYN-CURRENT', sentTime: '2026-12-02T04:00:00Z', directions: 'Give 2 tablets by mouth daily for example symptoms' });
    const bodies = [
      attributeExport([{ payload: old }, { payload: current }]),
      attributeExport([{ payload: old, time: '2026-12-02 04:20:01.000' }, { payload: current, time: '2026-12-02 04:36:00.000' }]),
      attributeExport([{ payload: current, time: '2026-12-02 04:20:01.000' }]),
    ];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/detect')
        ? { ok: true, pon: null, pons: [], openErxWindows: 1, instances: 1, erxContext: { messageReceived: '12/02/2026 04:20:01', facilityCode: 'DEMO-SITE' } }
        : { ok: true, status: 200, body: bodies.shift() ?? '<export/>' },
    ), { headers: { 'content-type': 'application/json' } })));
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Load recent E-Rx' }));
    await screen.findByText('SYN-CURRENT');
    fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));
    await screen.findByText(/2 logs · 0 added · 0 matching/);
    expect(within(screen.getByRole('region', { name: 'Orders' })).queryByText('SYN-CURRENT')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Widen time search (±2 hours)' }));
    await screen.findByText(/1 logs · 0 added · 1 matching/);
    expect(within(screen.getByRole('region', { name: 'Orders' })).getByText('SYN-CURRENT')).toBeTruthy();
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
  });
});

describe('Received-time lookup scope', () => {
  const firstReceived = '12/02/2026 04:20:01';
  const secondReceived = '12/02/2026 06:40:01';
  const control = (name: string, value: string) => ({ automationId: 'PART_Editor', name, value, inOpenErx: true });
  const diagnostics = {
    windows: [{ openErx: true, controls: [
      control('MessageReceivedTextbox', firstReceived),
      control('MessageReceivedTextbox', secondReceived),
    ] }],
  };

  it('uses a unique labelled facility in a partial open grid and leaves conflicting hints unfiltered', () => {
    const grid = { expanded: true, columnCount: 2, rows: [
      { title: 'Facility ID', value: 'SITE-A' }, { title: 'Facility ID History', value: 'IGNORED' },
    ] };
    const win = { openErx: true, title: 'Synthetic (ROUTE)', grids: [grid], controls: [control('MessageReceivedTextbox', firstReceived)] };
    const result = { diagnostics: { windows: [win] } };
    expect(extractErxContext(result)?.facilityCode).toBe('SITE-A');
    expect(extractErxContext({ ...result, pon: 'SYN' })?.facilityCode).toBe('SITE-A');
    grid.rows.push({ title: 'facility id', value: 'SITE-B' });
    expect(extractErxContext(result)).toEqual({ messageReceived: firstReceived });
    expect(extractErxContext({ ...result, pon: 'SYN' })).toEqual({ ambiguous: true });
    expect(extractErxContext({ ...result, pons: ['SYN'], diagnostics: { windows: [{ ...win, grids: [] }] } }))
      .toEqual({ messageReceived: firstReceived });
    win.title = 'Synthetic';
    grid.rows.pop();
    grid.expanded = false;
    expect(extractErxContext(result)?.facilityCode).toBeUndefined();
  });

  it('preserves conflicting Received context through the bridge', async () => {
    const session = createDesktopSession({ run: async () => ({ ok: true, pons: [], openErxWindows: 1, diagnostics }) });
    expect(await session('detect')).toMatchObject({ erxContext: { ambiguous: true } });
  });

  it.each([
    ['conflicting legacy diagnostics', { erxContext: { messageReceived: firstReceived }, diagnostics }, /conflicting E-Rx context/],
    ['wrong message type', { erxContext: { messageReceived: firstReceived, messageType: 'CancelRx' } }, /is not a new prescription/],
    ['wrong folder', { erxContext: { messageReceived: firstReceived, messageType: 'NewRx', currentFolder: 'Refills' } }, /folder is outside/],
  ])('leaves %s to manual lookup', async (_scenario, evidence, reason) => {
    const fetcher = vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith('/detect')
      ? { ok: true, pons: [], openErxWindows: 1, ...evidence }
      : { ok: true, body: '<export/>', status: 200 })));
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));
    await screen.findByText(reason);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['/connector/desktop/detect']);

    fireEvent.change(screen.getByRole('textbox', { name: /PON, patient reference/ }), { target: { value: 'SYN-LOOKUP' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find E-Rx' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  });
});

describe('Hidden grid recovery with many possible orders', () => {
  function prepare(bodies: (string | Promise<string>)[], facilityCode = 'DEMO-SITE') {
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => new Response(JSON.stringify(
      url.endsWith('/detect')
        ? { ok: true, pon: null, pons: [], openErxWindows: 1,
            erxContext: { messageReceived: '12/02/2026 04:20:01', messageType: 'New Prescription Request', currentFolder: 'Sweep - 03', facilityCode } }
        : { ok: true, status: 200, body: await bodies.shift() ?? '<export/>' },
    ), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    return fetcher;
  }

  const near = { payload: newRx({ id: 'msg-near', pon: 'SYN-NEAR' }), time: '2026-12-02 04:20:00.750' };
  const far = { payload: newRx({ id: 'msg-far', pon: 'SYN-FAR' }), time: '2026-12-02 04:26:00.000' };
  const wrong = { payload: newRx({ id: 'msg-false', pon: 'DEMO-SITE-IN-PON' }).replace('>DEMO-SITE<', '>OTHER-SITE<'), time: '2026-12-02 04:20:01.000' };
  const detect = () => fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));
  const list = () => within(screen.getByRole('region', { name: 'Orders' }));

  it('ranks current log times and never treats a facility substring in the PON as a facility match', async () => {
    prepare([attributeExport([near, far, wrong])]);
    detect();
    await screen.findByText('SYN-NEAR');
    expect(list().queryByText('DEMO-SITE-IN-PON')).toBeNull();
    expect(screen.queryByText(/No result matches the Framework facility/)).toBeNull();
    expect(list().getAllByRole('button')[0].textContent).toContain('SYN-NEAR');
    expect(list().getAllByRole('button')[0].textContent).toContain('04:20:00.750');
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
  });

  it('keeps all eligible orders when the facility hint only matched another field', async () => {
    prepare([attributeExport([near, far]), attributeExport([{ ...near, payload: near.payload.replace('>DEMO-SITE<', '>FAR<').replace('msg-near', 'msg-found').replace('SYN-NEAR', 'SYN-FOUND') }])], 'FAR');
    detect();
    await screen.findByText('SYN-FAR');
    expect(screen.getByText(/No result matches the Framework facility/)).toBeTruthy();
    expect(list().getByText(/Facility mismatch/)).toBeTruthy();
    expect(list().getByText(/2 by time only/)).toBeTruthy();
    expect(list().getAllByRole('button')).toHaveLength(2);
    expect(list().getAllByRole('button')[0].textContent).toContain('SYN-NEAR');
    fireEvent.click(screen.getByRole('button', { name: 'Widen time search (±2 hours)' }));
    await screen.findByText('SYN-FOUND');
    expect(screen.queryByText(/No result matches the Framework facility/)).toBeNull();
    expect(list().queryByText(/Facility mismatch/)).toBeNull();
    expect(list().getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
  });

  it('makes one centered retry when the first page fills before Received, preserving both responses', async () => {
    const fetcher = prepare([attributeExport([{ ...far, time: '2026-12-02 04:09:00.000' }, wrong]), attributeExport([near])]);
    fireEvent.change(screen.getByLabelText(/Log limit/), { target: { value: '2' } });
    detect();
    await screen.findByText('SYN-NEAR');
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toMatchObject({
      after: '2026/12/02 04:18:01', before: '2026/12/02 04:22:01', limit: 2, filter: '',
    });
    expect(list().getAllByRole('button')).toHaveLength(2);
    expect(screen.getByText(/results may be incomplete/i)).toBeTruthy();
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
  });

  const cancel = (id: string, reference: string) => ({
    payload: `<Message><Header><From>DEMO-SENDER</From><MessageID>${id}</MessageID><RelatesToMessageID>${reference}</RelatesToMessageID></Header><Body><CancelRx/></Body></Message>`,
    time: '2026-12-02 04:20:04.000',
  });
  const unreadable = { payload: '<Message><Body><NewRx>', time: '2026-12-02 04:19:56.000' };

  it('reaches the center despite three full pages and counts repeated unreadable logs only once', async () => {
    const full = attributeExport([unreadable, { payload: 'status' }]);
    const fetcher = prepare([full, full, full, attributeExport([near]), '<export/>', full]);
    fireEvent.change(screen.getByLabelText(/Log limit/), { target: { value: '2' } });
    detect();
    await screen.findByText('SYN-NEAR');
    const windows = fetcher.mock.calls.slice(1).map(([, init]) => JSON.parse(String(init?.body)));
    expect(windows.map(({ after, before }) => [after.slice(-8), before.slice(-8)])).toEqual([
      ['04:05:01', '04:35:01'], ['04:18:01', '04:22:01'], ['04:19:51', '04:20:11'],
      ['04:20:00', '04:20:02'], ['04:20:01', '04:22:01'], ['04:18:01', '04:20:01'],
    ]);
    expect(windows.every(w => w.limit === 2 && !w.filter)).toBe(true);
    expect(screen.getByText(/Unreadable messages 1 · Other holds 0/)).toBeTruthy();
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
    expect(traceLogger.getEvents().filter(e => e.details?.stage === 'lookup.results').slice(-1)[0].details)
      .toEqual({ stage: 'lookup.results', candidates: 1, logs: 3, facilityMismatch: false, saturated: true, requests: 6, cappedPages: 4, overlaps: 6, retryFailed: false, budgetReached: false });
  });

  it('applies a cancellation even when its source arrives in a later response without comparable timestamps', async () => {
    prepare([attributeExport([cancel('notice', 'msg-near')]), attributeExport([near])]);
    fireEvent.change(screen.getByLabelText(/Log limit/), { target: { value: '1' } });
    detect();
    await screen.findByText(/Results may be incomplete.*0 matching/);
    expect(list().queryByText('SYN-NEAR')).toBeNull();
    expect(screen.getByText(/CancelRx notices 1/)).toBeTruthy();
  });

  it('keeps an investigation breakdown for the entire batch even after the individual log entries roll off', async () => {
    prepare([attributeExport([
      ...Array.from({ length: 24 }, (_, i) => cancel('notice-' + i, 'missing-' + i)),
      ...Array.from({ length: 13 }, () => unreadable), near,
      ...Array.from({ length: 700 }, () => ({ payload: 'synthetic status' })),
    ])]);
    detect();
    await screen.findByText(/37 intake events need investigation across the last batch/);
    expect(screen.getByText(/Unmatched cancellations 24 · Unreadable messages 13 · Other holds 0/)).toBeTruthy();
    expect(list().getByText('SYN-NEAR')).toBeTruthy();
    expect(traceLogger.getEvents().filter(e => e.details?.stage === 'intake.review').slice(-1)[0].details)
      .toEqual({ stage: 'intake.review', quarantined: 37, unmatchedCancellations: 24, unreadableMessages: 13, otherHolds: 0 });
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
  });

  it('quarantines conflicting content across the two responses before presenting any candidate', async () => {
    const conflict = newRx({ id: 'msg-near', pon: 'SYN-NEAR', directions: 'Synthetic conflicting directions' });
    prepare([attributeExport([near]), attributeExport([{ ...near, payload: conflict }])]);
    fireEvent.change(screen.getByLabelText(/Log limit/), { target: { value: '1' } });
    detect();
    await screen.findByText(/0 matching.*need investigation/i);
    expect(list().queryAllByRole('button')).toHaveLength(0);
  });

  it('retains eligible first-page results and warns if the second request fails', async () => {
    const fetcher = prepare([attributeExport([near])]);
    const original = fetcher.getMockImplementation()!;
    fetcher.mockImplementationOnce(original).mockImplementationOnce(original).mockRejectedValueOnce(new Error('unavailable'));
    fireEvent.change(screen.getByLabelText(/Log limit/), { target: { value: '1' } });
    detect();
    await screen.findByText(/results may be incomplete.*narrower lookup failed/i);
    expect(list().getByText('SYN-NEAR')).toBeTruthy();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('does not ingest either batch if stopped while waiting for the narrower search', async () => {
    let resolve!: (xml: string) => void;
    const pending = new Promise<string>(done => { resolve = done; });
    prepare([attributeExport([far]), pending]);
    fireEvent.change(screen.getByLabelText(/Log limit/), { target: { value: '1' } });
    detect();
    await screen.findByText(/Checking two minutes/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop intake' }));
    await act(async () => { resolve(attributeExport([near])); });
    await screen.findByText('Stopped');
    expect(list().getByText(/0 saved orders/)).toBeTruthy();
  });
});

it('does not label an exact PON from another facility as a time-only search', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const body = url.endsWith('/detect')
      ? { ok: true, pon: 'SYN-A', pons: ['SYN-A'], erxContext: { facilityCode: 'OTHER' } }
      : { ok: true, status: 200, body: attributeExport([{ payload: newRx({ pon: 'SYN-A' }) }]) };
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  }));
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));
  await screen.findByText(/Search complete:/);
  expect(screen.queryByText(/Nearby times at other facilities/)).toBeNull();
  expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
  expect(screen.getByText(/Facility mismatch/)).toBeTruthy();
});
