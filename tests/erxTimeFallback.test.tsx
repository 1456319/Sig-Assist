import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { buildReceivedTimeWindow, parseFrameworkTimestamp } from '../src/lib/iguana/timeWindow';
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
        : { ok: true, status: 200, body: attributeExport([{ payload }]) },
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
        : { ok: true, status: 200, body: attributeExport([{ payload }]) },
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
    const bodies = ['<export/>', attributeExport([{ payload: newRx({ pon: 'SYN-WIDENED-1' }) }])];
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

    await screen.findByText(/No Iguana logs were returned within ±15 minutes/);
    fireEvent.click(screen.getByRole('button', { name: 'Widen time search (±2 hours)' }));
    await screen.findByText(/Fallback time search \(±2 hr around 12\/02\/2026 04:20:01\): 1 logs · 1 added · 1 matching/);
    const widenedBody = JSON.parse(fetcher.mock.calls[2][1].body);
    expect(widenedBody).toMatchObject({
      after: '2026/12/02 02:20:01',
      before: '2026/12/02 06:20:01',
      filter: '',
    });
  });
});
