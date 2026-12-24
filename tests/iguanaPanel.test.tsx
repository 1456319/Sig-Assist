import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFile } from 'node:fs/promises';
import { ReviewContext } from '../src/hooks/use-review-session';
import { OrderQueueView } from '../src/components/OrderQueueView';
import type { QueueOrder } from '../src/lib/orderQueue';
import { attributeExport, fourLogHar, newRx, escapeXml, twoInstructionNewRx } from './iguanaFixtures';
import { daysAgoMidnight, yesterdayMidnight } from '../src/lib/iguana/config';

function Harness() {
  const [orders, setOrders] = useState<QueueOrder[]>([]);
  return <ReviewContext.Provider value={{ ready: true, orders, setOrders, exclusions: [], policyRevision: 0, setExclusions: () => {} }}><OrderQueueView /></ReviewContext.Provider>;
}
function upload(text: string) {
  const file = new File([text], 'capture.har', { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) });
  fireEvent.change(screen.getByLabelText('Import Iguana capture'), { target: { files: [file] } });
}
beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('connector through queue UI', () => {
  it.each([
    ['Give 1 tablet by mouth twice daily', '1T PO BID FCAD', true],
    ['Give 1 tablet by mouth twice daily for pain', '1T PO BID FPAIN', false],
  ])('uses the matched NewRx diagnosis only for directions without an indication: %s', async (directions, expected, added) => {
    const pon = 'SYN-DIAGNOSIS';
    const payload = newRx({ pon, directions, primaryDiagnosis: 'Atherosclerotic heart disease of native coronary artery without angina pectoris' });
    const fetcher = vi.fn().mockImplementation(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/detect') ? { ok: true, pon } : { ok: true, status: 200, body: attributeExport([{ payload }]) }
    ), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));
    await screen.findByText('Search complete: 1 logs · 1 added · 1 matching. Choose a matching E‑Rx below.');
    fireEvent.click(within(screen.getByRole('region', { name: 'Orders' })).getByRole('button'));
    const draft = await screen.findByLabelText('Final SIG · editable, uppercase') as HTMLTextAreaElement;
    expect(draft.value).toBe(expected);
    expect(screen.getAllByText(directions).length).toBeGreaterThan(0);
    expect(!!screen.queryByText(/\[Primary Diagnosis Added to SIG\]/)).toBe(added);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('shows a verified structured split after Iguana lookup and requires separate part approvals', async () => {
    const payload = twoInstructionNewRx().replace('</MedicationPrescribed>',
      '<Quantity><Value>90</Value></Quantity><DaysSupply>30</DaysSupply></MedicationPrescribed>');
    const fetcher = vi.fn().mockImplementation(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/entry-fields') ? { ok: true, pon: 'DEMO-PON-1', token: 'local-fixture',
        draftReady: true, fields: { quantity: { label: 'Quantity', currentValue: '' }, daysSupply: { label: 'Days supply', currentValue: '' } } }
      : { ok: true, status: 200, body: attributeExport([{ payload }]) },
    ), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    const search = screen.getByLabelText('PON, patient reference, facility or drug');
    fireEvent.change(search, { target: { value: 'DEMO-PON-1' } });
    fireEvent.submit(search.closest('form')!);
    await screen.findByText('Search complete: 1 logs · 1 added · 1 matching. Choose a matching E‑Rx below.');
    fireEvent.click(within(screen.getByRole('region', { name: 'Orders' })).getByRole('button'));

    expect(screen.getByText(/Split Suggested from E-Rx Instructions/)).toBeTruthy();
    const drafts = screen.getAllByRole('textbox', { name: /Draft SIG/ }) as HTMLTextAreaElement[];
    expect(drafts.map(draft => draft.value)).toEqual(['1T PO QAM', '2T (1MG) PO QD IN THE AFTERNOON']);
    const buttons = screen.getAllByRole('button', { name: /Copy reviewed SIG/i }) as HTMLButtonElement[];
    expect(buttons.map(button => button.disabled)).toEqual([true, true]);
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Reviewed and approved for FrameworkLTC' })[0]);
    expect(buttons.map(button => button.disabled)).toEqual([false, true]);
    fireEvent.click(screen.getByRole('button', { name: 'Read Rx Entry fields' }));
    await screen.findByText('Enter only the values you want to replace.');
    expect(screen.queryByRole('button', { name: 'Load incoming E-Rx values' })).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('preserves a compound PON through detection, lookup, review and approved transfer', async () => {
    const pon = '123456789:0000123456';
    const detected = { ok: true, pon, token: 'opaque-test-token', expiresAt: Date.now() + 300000, fields: { sig: { label: 'SIG', currentValue: 'OLD' } } };
    const fetcher = vi.fn().mockImplementation(async (url: string) => new Response(JSON.stringify(
      url.endsWith('/detect') ? detected : url.endsWith('/send') ? { ok: true, verified: true, next: { ...detected, token: 'new-token' } }
      : { ok: true, status: 200, body: attributeExport([{ payload: newRx({ pon }) }]) }
    ), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Detect open E-Rx' }));
    await screen.findByText('Search complete: 1 logs · 1 added · 1 matching. Choose a matching E‑Rx below.');
    expect((screen.getByLabelText('PON, patient reference, facility or drug') as HTMLInputElement).value).toBe(pon);
    expect(JSON.parse(fetcher.mock.calls[1][1].body).filter).toBe(pon);
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
    fireEvent.click(within(screen.getByRole('region', { name: 'Orders' })).getByRole('button'));
    const schedule = screen.getByRole('complementary', { name: 'Incoming E-Rx administration times' });
    expect(within(schedule).getByText('0900, 2100')).toBeTruthy();
    expect(schedule.closest('details')).toBeNull();
    const send = screen.getByRole('button', { name: 'Send approved SIG to Framework' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('I matched this patient, drug and PON with the intended Framework order and destination.'));
    expect(send.disabled).toBe(true);
    const review = screen.getByRole('checkbox', { name: /I matched the order and checked/ });
    fireEvent.click(review); expect(send.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Final SIG · editable, uppercase'), { target: { value: 'TECH REVIEWED SIG' } });
    expect(send.disabled).toBe(true);
    fireEvent.click(review); fireEvent.click(send);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ token: 'opaque-test-token', pon, field: 'sig', value: 'TECH REVIEWED SIG', approved: true, matched: true });
  });
  it('finds by one field and requires a choice between the same PON for different residents', async () => {
    const first = newRx({ pon: '12345' });
    const second = newRx({ id: 'synthetic-msg-2', pon: '12345', directions: 'Give 2 tablets by mouth daily' })
      .replace('DEMO-RESIDENT', 'DEMO-RESIDENT-2').replace('Example 0.5 MG Tablet', 'Other example tablet');
    const body = attributeExport([{ payload: first }, { payload: second }]);
    const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ ok: true, status: 200, body }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    const search = screen.getByLabelText('PON, patient reference, facility or drug');
    expect(screen.getByText('Add an order manually (optional)').closest('details')?.open).toBe(false);
    expect(screen.getByText('Live connection settings').closest('details')?.open).toBe(false);
    fireEvent.change(search, { target: { value: ' 12345 ' } });
    fireEvent.submit(search.closest('form')!);
    await screen.findByText('Search complete: 2 logs · 2 added · 2 matching. Choose a matching E‑Rx below.');
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ filter: '12345', serverUrl: 'http://iguanabalt01v:6543/', after: yesterdayMidnight(), before: '' });
    const candidates = within(screen.getByRole('region', { name: 'Orders' }));
    expect(candidates.getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
    fireEvent.click(candidates.getByRole('button', { name: /Other example tablet/ }));
    expect((screen.getByLabelText('Final SIG · editable, uppercase') as HTMLTextAreaElement).value).toBe('2T PO QD');
    expect(screen.getByText('DEMO-SITE · DEMO-RESIDENT-2 · Other example tablet')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Copy reviewed SIG' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(search, { target: { value: 'other example' } });
    expect(candidates.getAllByRole('button')).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
  });
  it('offers an older search without requesting another field and never moves the polling cursor for a lookup', async () => {
    const bodies = ['<export/>', attributeExport([{ payload: newRx() }]), '<export/>'];
    const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ ok: true, status: 200, body: bodies.shift() }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('PON, patient reference, facility or drug'), { target: { value: 'DEMO-PON-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find E-Rx', exact: true }));
    await screen.findByText('No matching orders are loaded for the current time window.');
    fireEvent.click(screen.getByRole('button', { name: 'Search the last 7 days' }));
    await screen.findByText('Search complete: 1 logs · 1 added · 1 matching. Choose a matching E‑Rx below.');
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ after: daysAgoMidnight(7), filter: 'DEMO-PON-1', before: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Start polling' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toMatchObject({ after: yesterdayMidnight(), filter: '' });
    expect((screen.getByLabelText('PON, patient reference, facility or drug') as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Stop intake' }));
  });
  it('keeps the active order and its draft when a background fetch adds another E-Rx', async () => {
    const bodies = [attributeExport([{ payload: newRx() }]), attributeExport([{ payload: newRx({ id: 'another-msg', pon: 'ANOTHER-PON' }) }])];
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ ok: true, status: 200, body: bodies.shift() }), { headers: { 'content-type': 'application/json' } })));
    render(<Harness />);
    fireEvent.click(screen.getByText('Live connection settings'));
    fireEvent.click(screen.getByRole('button', { name: 'Fetch once', exact: true }));
    const draft = await screen.findByLabelText('Final SIG · editable, uppercase') as HTMLTextAreaElement;
    fireEvent.change(draft, { target: { value: 'TECHNICIAN DRAFT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fetch once', exact: true }));
    await screen.findByText('ANOTHER-PON');
    expect(screen.getByRole('heading', { name: 'PON DEMO-PON-1 · revision 1' })).toBeTruthy();
    expect(draft.value).toBe('TECHNICIAN DRAFT');
  });
  it('fetches attribute-based live logs with the prefilled settings and preserves the edited draft on a repeat fetch', async () => {
    const body = attributeExport([{ type: 'Message', payload: '' }, { payload: newRx() }]);
    const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ ok: true, status: 200, body }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    fireEvent.click(screen.getByText('Live connection settings'));
    expect((screen.getByLabelText('After · Iguana server time') as HTMLInputElement).value).toBe(yesterdayMidnight());
    expect((screen.getByLabelText('Iguana base URL') as HTMLInputElement).value).toBe('http://iguanabalt01v:6543/');
    expect((screen.getByLabelText('Authentication mode') as HTMLSelectElement).value).toBe('login-page');
    expect((screen.getByLabelText('Username') as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByLabelText('Password') as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Fetch once', exact: true }));
    await screen.findByText('Last fetch: 2 logs · 1 added · 0 need investigation');
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ serverUrl: 'http://iguanabalt01v:6543/', username: 'admin', password: 'password', authMode: 'login-page', after: yesterdayMidnight(), before: '' });
    const draft = screen.getByLabelText('Final SIG · editable, uppercase') as HTMLTextAreaElement;
    fireEvent.change(draft, { target: { value: 'TECHNICIAN CORRECTION' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fetch once', exact: true }));
    await screen.findByText('Last fetch: 2 logs · 0 added · 0 need investigation');
    expect(draft.value).toBe('TECHNICIAN CORRECTION');
    fireEvent.change(screen.getByLabelText('After · Iguana server time'), { target: { value: '2020/01/01 12:00:00' } });
    fireEvent.change(screen.getByLabelText('Before · optional server time'), { target: { value: '2020/01/02 12:00:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use yesterday’s midnight' }));
    expect((screen.getByLabelText('After · Iguana server time') as HTMLInputElement).value).toBe(yesterdayMidnight());
    expect((screen.getByLabelText('Before · optional server time') as HTMLInputElement).value).toBe('');
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'tech-user' } });
    expect((screen.getByLabelText('Authentication mode') as HTMLSelectElement).value).toBe('parameters');
    expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('tech-user');
  });
  it('preserves the autofilled Iguana base URL when the connector meta tag is empty', () => {
    const serverMeta = document.createElement('meta');
    serverMeta.setAttribute('name', 'sig-assist-iguana-server');
    serverMeta.setAttribute('content', '');
    const channelMeta = document.createElement('meta');
    channelMeta.setAttribute('name', 'sig-assist-iguana-channel');
    channelMeta.setAttribute('content', '   ');
    document.head.append(serverMeta, channelMeta);
    try {
      render(<Harness />);
      fireEvent.click(screen.getByText('Live connection settings'));
      expect((screen.getByLabelText('Iguana base URL') as HTMLInputElement).value).toBe('http://iguanabalt01v:6543/');
      expect((screen.getByLabelText('Username') as HTMLInputElement).value).toBe('admin');
      expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('password');
      expect((screen.getByLabelText('Channel') as HTMLInputElement).value).toBe('MessageBroker');
    } finally {
      serverMeta.remove();
      channelMeta.remove();
    }
  });
    it('populates the queue from four HAR details and preserves a technician correction on reimport', async () => {
    // Local optional validation reads the authorized capture without copying it into the repo.
    const text = process.env.SIG_ASSIST_HAR_CHECK ? await readFile(process.env.SIG_ASSIST_HAR_CHECK, 'utf8') : JSON.stringify(fourLogHar());
    render(<Harness />); upload(text);
    await screen.findByText('Capture imported: 4 logs · 1 added · 1 duplicates · 0 need investigation');
    expect(screen.getByText('0900, 2100')).toBeTruthy();
    const draft = screen.getByLabelText('Final SIG · editable, uppercase') as HTMLTextAreaElement;
    fireEvent.change(draft, { target: { value: 'TECHNICIAN CORRECTION' } });
    upload(text);
    await screen.findByText('Capture imported: 4 logs · 0 added · 2 duplicates · 0 need investigation');
    expect(draft.value).toBe('TECHNICIAN CORRECTION');
  });
  it('fetches through the local bridge and pauses a saturated polling query visibly', async () => {
    const body = `<export><message source="MessageBroker" type="Info" time="2026/10/02 01:00:00"><data>${escapeXml(newRx())}</data></message></export>`;
    const fetcher = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ ok: true, status: 200, body }), { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    render(<Harness />);
    fireEvent.click(screen.getByText('Live connection settings'));
    fireEvent.change(screen.getByLabelText('Iguana base URL'), { target: { value: 'http://example.invalid:6543' } });
    fireEvent.change(screen.getByLabelText('After · Iguana server time'), { target: { value: '2026/10/02 00:00:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fetch once', exact: true }));
    await screen.findByText('Last fetch: 1 logs · 1 added · 0 need investigation');
    expect(fetcher.mock.calls[0][0]).toBe('/connector/query');
    fireEvent.change(screen.getByLabelText('Log limit · 1–5000'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start polling', exact: true }));
    await screen.findByText('Paused: log query limit reached. Narrow the time window or increase the limit.');
    expect((screen.getByRole('button', { name: 'Start polling', exact: true }) as HTMLButtonElement).disabled).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('reports undecodable SCRIPT and does not add a default tablet order', async () => {
    render(<Harness />);
    const file = new File(['<Message><Body><NewRx>broken'], 'broken.xml');
    Object.defineProperty(file, 'text', { value: () => Promise.resolve('<Message><Body><NewRx>broken') });
    fireEvent.change(screen.getByLabelText('Import Iguana capture'), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText('Capture imported: 1 logs · 0 added · 0 duplicates · 1 need investigation')).toBeTruthy());
    expect(screen.getByText('No orders to display.')).toBeTruthy();
  });
});
