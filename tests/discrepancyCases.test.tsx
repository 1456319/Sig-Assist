import React from 'react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReviewSession } from '../src/components/ReviewSession';
import { OrderQueueView } from '../src/components/OrderQueueView';
import { DiscrepancyPanel } from '../src/components/DiscrepancyPanel';
import { DiscrepancyArchive } from '../src/components/DiscrepancyArchive';
import { WorkbenchView } from '../src/components/WorkbenchView';
import { getCitrixStorageAdapter, _resetCitrixStorageAdapterForTesting } from '../src/lib/citrixStorage';
import { exportDiscrepancyCases } from '../src/lib/discrepancyCases';

beforeEach(() => {
  localStorage.clear();
  _resetCitrixStorageAdapterForTesting();
});
afterEach(() => {
  cleanup();
  _resetCitrixStorageAdapterForTesting();
  vi.restoreAllMocks();
});

it('does not pull focus from Notes back into the corrected SIG after opening', () => {
  vi.useFakeTimers();
  try {
    render(<DiscrepancyPanel pon="SYN" drugName="Synthetic" rawProse="Source" generatedSig="DRAFT" currentDraft="DRAFT" onDiscrepancySaved={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Flag Discrepancy/ }));
    const notes = screen.getByLabelText('Notes / Rationale:');
    notes.focus();
    vi.advanceTimersByTime(100);
    expect(document.activeElement === notes).toBe(true);
    expect((screen.getByLabelText('Technician Preferred / Corrected SIG:') as HTMLTextAreaElement).value).toBe('DRAFT');
  } finally {
    vi.useRealTimers();
  }
});

it('captures the original and edited Queue SIG separately, persists after reload, and exports all cases without changing review', async () => {
  const ui = <ReviewSession><OrderQueueView /></ReviewSession>;
  let host = render(ui);
  await screen.findByText('0 saved discrepancy reports');
  fireEvent.click(screen.getByText('Add an order manually (optional)'));
  fireEvent.click(screen.getByRole('button', { name: 'Fill synthetic example' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add to review queue' }));
  const draft = screen.getByLabelText('Final SIG · editable, uppercase');
  fireEvent.change(draft, { target: { value: '1t po bid x7d with food' } });
  fireEvent.click(screen.getByRole('button', { name: /Flag Discrepancy/ }));
  expect((screen.getByLabelText('Technician Preferred / Corrected SIG:') as HTMLTextAreaElement).value).toBe('1T PO BID X7D WITH FOOD');
  fireEvent.change(screen.getByLabelText('Notes / Rationale:'), { target: { value: 'Synthetic comparison case.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
  await screen.findByText('1 saved discrepancy reports');
  expect((screen.getByRole('button', { name: 'Copy reviewed SIG' }) as HTMLButtonElement).disabled).toBe(true);
  const [report] = await getCitrixStorageAdapter().readDiscrepancies();
  expect(report.notes).toBe('Synthetic comparison case.');
  expect(report.generatedSig).toBe('1T PO BID X7D');
  expect(report.technicianSig).toBe('1T PO BID X7D WITH FOOD');
  expect(report.rawProse).toBe('Take 1 tablet by mouth twice daily for 7 days.');
  expect(report.context?.source).toBe('queue');
  expect(report.context?.revision).toBe(1);
  expect(report.buildId).toMatch(/^[a-f0-9]{64}$/);
  await getCitrixStorageAdapter().flushPendingWrites();
  host.unmount();
  _resetCitrixStorageAdapterForTesting();
  host = render(ui);
  await screen.findByText('1 saved discrepancy reports');
  const bundle = await exportDiscrepancyCases();
  expect(bundle.caseCount).toBe(1);
  expect(bundle.redacted).toBe(false);
  expect(bundle.reports).toEqual([report]);
  // Removing orders must not remove the separate case archive.
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'Clear orders' }));
  await getCitrixStorageAdapter().flushPendingWrites();
  expect((await exportDiscrepancyCases()).reports).toEqual([report]);
});

it('never reports success on a storage failure and retains the correction for retry', async () => {
  const adapter = getCitrixStorageAdapter();
  const save = vi.spyOn(adapter, 'appendDiscrepancy').mockRejectedValueOnce(new Error('storage full'));
  const onSaved = vi.fn();
  render(<><DiscrepancyArchive /><DiscrepancyPanel pon="CASE-FAIL" drugName="Synthetic drug" rawProse="Original directions" generatedSig="DRAFT" isOpen onDiscrepancySaved={onSaved} /></>);
  fireEvent.change(screen.getByLabelText('Technician Preferred / Corrected SIG:'), { target: { value: 'corrected' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect((await screen.findByRole('alert')).textContent).toContain('storage full');
  await waitFor(() => expect((screen.getByRole('button', { name: 'Save Discrepancy Report' }) as HTMLButtonElement).disabled).toBe(false));
  expect(screen.queryByText('Discrepancy saved locally')).toBeNull();
  expect((screen.getByLabelText('Technician Preferred / Corrected SIG:') as HTMLTextAreaElement).value).toBe('CORRECTED');
  expect(await adapter.readDiscrepancies()).toEqual([]);
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
  await screen.findByText('1 saved discrepancy reports');
  expect((await adapter.readDiscrepancies())[0].technicianSig).toBe('CORRECTED');
});

it('rejects an empty report, permits notes-only cases and includes older reports in the export', async () => {
  const saved = vi.fn();
  render(<DiscrepancyPanel pon="CASE-NOTES" drugName="Synthetic drug" rawProse="Ambiguous directions" generatedSig="DRAFT" isOpen onDiscrepancySaved={saved} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
  expect(screen.getByRole('alert').textContent).toMatch(/corrected SIG or notes/);
  expect(await getCitrixStorageAdapter().readDiscrepancies()).toEqual([]);
  await expect(exportDiscrepancyCases()).rejects.toThrow('No discrepancy reports');
  fireEvent.change(screen.getByLabelText('Notes / Rationale:'), { target: { value: 'Needs investigation; expected SIG not established.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
  await screen.findByText('Discrepancy saved locally');
  const oldReport = { id: 'legacy', timestamp: '2026-09-18', pon: 'OLD', drugName: 'Synthetic', rawProse: 'Original', generatedSig: 'DRAFT', technicianSig: 'EXPECTED', notes: '', flaggedForRph: false };
  await getCitrixStorageAdapter().appendDiscrepancy(oldReport, { immediate: true });
  const bundle = await exportDiscrepancyCases();
  expect(bundle.caseCount).toBe(2);
  expect(bundle.reports[0].technicianSig).toBe('');
  expect(bundle.reports[1]).toEqual(oldReport);
});

it('saves distinct reports on HTTP workstations without randomUUID', async () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  try {
    const props = { pon: 'SYN', drugName: '', rawProse: 'Synthetic instructions', generatedSig: 'DRAFT', isOpen: true, onDiscrepancySaved: vi.fn() };
    for (const note of ['First correction', 'Second correction']) {
      const panel = render(<DiscrepancyPanel {...props} />);
      fireEvent.change(screen.getByLabelText('Notes / Rationale:'), { target: { value: note } });
      fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
      await screen.findByText('Discrepancy saved locally');
      panel.unmount();
    }
    _resetCitrixStorageAdapterForTesting();
    const { reports } = await exportDiscrepancyCases();
    expect(reports.map(report => report.notes)).toEqual(['First correction', 'Second correction']);
    expect(new Set(reports.map(report => report.id)).size).toBe(2);
  } finally { vi.unstubAllGlobals(); }
});

it('clears every Workbench entry and draft while retaining the saved discrepancy archive', async () => {
  render(<ReviewSession><WorkbenchView /></ReviewSession>);
  await screen.findByText('0 saved discrepancy reports');
  const drug = screen.getByPlaceholderText('e.g. Lisinopril 10mg');
  const template = screen.getByPlaceholderText('e.g. Take 1 tablet daily');
  const directions = screen.getByPlaceholderText(/Enter free text SIG/);
  fireEvent.change(drug, { target: { value: 'PANTOPRAZOLE PWD PACKET 40MG' } });
  fireEvent.change(template, { target: { value: 'GIVE 1 PACKET PO' } });
  fireEvent.change(directions, { target: { value: 'Give 40 mg by mouth twice daily for GERD' } });
  const final = await screen.findByLabelText('Final SIG · editable, uppercase') as HTMLTextAreaElement;
  const generatedSig = final.value;
  fireEvent.click(screen.getByRole('button', { name: /Flag Discrepancy/ }));
  fireEvent.change(final, { target: { value: '1 PACKET PO BID' } });
  fireEvent.change(screen.getByLabelText('Notes / Rationale:'), { target: { value: 'Synthetic clear-fields regression.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
  await screen.findByText('1 saved discrepancy reports');
  const before = await exportDiscrepancyCases();
  expect(before.reports[0]).toMatchObject({ rawProse: 'Give 40 mg by mouth twice daily for GERD',
    generatedSig, technicianSig: '1 PACKET PO BID', notes: 'Synthetic clear-fields regression.' });
  fireEvent.click(screen.getByRole('button', { name: 'Clear all fields' }));
  for (const field of [drug, template, directions]) expect((field as HTMLInputElement).value).toBe('');
  expect(screen.queryByLabelText('Final SIG · editable, uppercase')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Copy reviewed SIG' })).toBeNull();
  expect((await exportDiscrepancyCases()).reports).toEqual(before.reports);
});

const archivalCase = (id: string) => ({ id, timestamp: '2026-10-04', pon: 'MANUAL_ENTRY', drugName: 'Synthetic', rawProse: 'Original directions', generatedSig: 'DRAFT', technicianSig: 'CORRECTED', notes: 'Preserve this evidence', flaggedForRph: false });

it('archives the current list, keeps a fresh active export and restores original reports after reload', async () => {
  const adapter = getCitrixStorageAdapter();
  const old = archivalCase('old');
  await adapter.appendDiscrepancy(old, { immediate: true });
  const host = render(<DiscrepancyArchive />);
  await screen.findByText('1 saved discrepancy reports');
  fireEvent.click(screen.getByRole('button', { name: 'Archive current reports' }));
  await screen.findByText('0 saved discrepancy reports');
  await screen.findByText('1 archived reports');
  expect((await exportDiscrepancyCases('archived')).reports[0]).toMatchObject({ ...old, archivedAt: expect.any(String) });
  await expect(exportDiscrepancyCases()).rejects.toThrow('No discrepancy reports');
  host.unmount();
  _resetCitrixStorageAdapterForTesting();
  const fresh = archivalCase('fresh');
  await getCitrixStorageAdapter().appendDiscrepancy(fresh, { immediate: true });
  expect((await exportDiscrepancyCases()).reports).toEqual([fresh]);
  render(<DiscrepancyArchive />);
  await screen.findByText('1 archived reports');
  fireEvent.click(screen.getByRole('button', { name: 'Restore archived reports' }));
  await screen.findByText('2 saved discrepancy reports');
  expect((await exportDiscrepancyCases()).reports).toEqual([{ ...old, storageUpdatedAt: expect.any(String) }, fresh]);
});

it('serializes concurrent saves and archives without losing or archiving new reports', async () => {
  const adapter = getCitrixStorageAdapter();
  const old = archivalCase('old'); const fresh = archivalCase('fresh');
  await adapter.appendDiscrepancy(old, { immediate: true });
  await Promise.all([
    adapter.appendDiscrepancy(fresh, { immediate: true }),
    adapter.setDiscrepanciesArchived(['old'], true),
  ]);
  expect((await exportDiscrepancyCases()).reports).toEqual([fresh]);
  expect((await exportDiscrepancyCases('all')).caseCount).toBe(2);
});

it('does not clear the list or lose report evidence when an archive write fails', async () => {
  const adapter = getCitrixStorageAdapter();
  const old = archivalCase('old');
  await adapter.appendDiscrepancy(old, { immediate: true });
  render(<DiscrepancyArchive />);
  await screen.findByText('1 saved discrepancy reports');
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage full'); });
  fireEvent.click(screen.getByRole('button', { name: 'Archive current reports' }));
  await waitFor(() => expect(write).toHaveBeenCalled());
  await waitFor(() => expect((screen.getByRole('button', { name: 'Archive current reports' }) as HTMLButtonElement).disabled).toBe(false));
  expect(screen.queryByText('1 archived reports')).toBeNull();
  expect((await adapter.readDiscrepancies())).toEqual([old]);
});

it('downloads an unsaved report with its correction and retains the same identity when retrying', async () => {
  const adapter = getCitrixStorageAdapter();
  const save = vi.spyOn(adapter, 'appendDiscrepancy').mockRejectedValueOnce(new Error('all stores unavailable'));
  let downloaded: Blob | undefined;
  vi.stubGlobal('URL', { createObjectURL: (blob: Blob) => { downloaded = blob; return 'blob:synthetic'; }, revokeObjectURL: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  try {
    render(<DiscrepancyPanel pon="SYNTHETIC" drugName="Test" rawProse="Original" generatedSig="DRAFT" isOpen onDiscrepancySaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Technician Preferred / Corrected SIG:'), { target: { value: 'corrected' } });
    fireEvent.change(screen.getByLabelText('Notes / Rationale:'), { target: { value: 'keep this note' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Download this report' }));
    expect(click).toHaveBeenCalledTimes(1);
    // FileReader works in jsdom as well as in the browser.
    const text = await new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(downloaded!); });
    const bundle = JSON.parse(text);
    expect(bundle).toMatchObject({ format: 'sig-assist-discrepancy-cases', redacted: false, caseCount: 1 });
    expect(bundle.reports[0]).toMatchObject({ id: save.mock.calls[0][0].id, rawProse: 'Original', technicianSig: 'CORRECTED', notes: 'keep this note' });
    expect(screen.getByRole('status').textContent).toContain('does not add the report');
    expect(await adapter.readDiscrepancies()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
    await screen.findByText('Discrepancy saved locally');
    expect((await adapter.readDiscrepancies())[0].id).toBe(bundle.reports[0].id);
  } finally { vi.unstubAllGlobals(); }
});

it('saves Workbench split edits in source order without UI labels and respects an explicit report correction', async () => {
  render(<ReviewSession><WorkbenchView /></ReviewSession>);
  await screen.findByText('0 saved discrepancy reports');
  const rawProse = 'Inject 4 units SQ every morning AND Inject per sliding scale SQ TID: 101-180=1 unit;181+=2 units';
  fireEvent.change(screen.getByPlaceholderText('e.g. Lisinopril 10mg'), { target: { value: 'Synthetic insulin' } });
  fireEvent.change(screen.getByPlaceholderText(/Enter free text SIG/), { target: { value: rawProse } });
  const parts = await screen.findAllByLabelText(/Draft SIG \(Order/) as HTMLTextAreaElement[];
  const generatedSig = parts.map(p => p.value).join(' **SPLIT** ');
  fireEvent.change(parts[1], { target: { value: 'EDITED SCALE' } });
  fireEvent.click(screen.getByRole('button', { name: /Flag Discrepancy/ }));
  const correction = screen.getByLabelText('Technician Preferred / Corrected SIG:') as HTMLTextAreaElement;
  expect(correction.value).toBe(parts[0].value + ' **SPLIT** EDITED SCALE');
  fireEvent.change(correction, { target: { value: 'FINAL CORRECTION' } });
  fireEvent.change(parts[0], { target: { value: 'EDITED BASE' } });
  fireEvent.change(screen.getByLabelText('Notes / Rationale:'), { target: { value: 'Keep this comment.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Discrepancy Report' }));
  await screen.findByText('1 saved discrepancy reports');
  expect((await exportDiscrepancyCases()).reports[0]).toMatchObject({
    rawProse, generatedSig, technicianSig: 'FINAL CORRECTION', notes: 'Keep this comment.',
    context: { subOrders: [{ draftSig: 'EDITED BASE' }, { draftSig: 'EDITED SCALE' }] },
  });
});
