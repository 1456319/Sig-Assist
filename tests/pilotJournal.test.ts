// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Server } from 'node:http';
// @ts-expect-error Dependency-free native connector module.
import { createPilotJournal, safeBrowserEvent, safeDesktop } from '../scripts/pilot-journal.mjs';
// @ts-expect-error Dependency-free native connector module.
import { createBridge } from '../scripts/iguana-bridge.mjs';

const folders: string[] = []; const servers: Server[] = [];
afterEach(async () => { for (const server of servers.splice(0)) await new Promise<void>(resolve => server.close(() => resolve())); for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true }); });
async function root() { const folder = await mkdtemp(path.join(tmpdir(), 'sig-pilot-')); folders.push(folder); return folder; }
async function lines(directory: string) { const names = (await readdir(directory)).filter(n => n.endsWith('.jsonl') && !n.startsWith('TEMPORARY-')); return (await Promise.all(names.map(n => readFile(path.join(directory, n), 'utf8')))).flatMap(s => s.trim().split('\n').filter(Boolean).map(s => JSON.parse(s))); }

it('persists explicit local clinical observations with separate SIG roles, scoped sessions and capture-gap diagnostics', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const session = await journal.start({ observeDesktop: true });
  const frame = { id: 1, kind: 'order_visible', ok: true, code: 'OK', pon: 'SYNTHETIC:1', view: 'directions', fields: { message_sig: 'SYNTHETIC PROSE', draft_sig: '1T PO QD', password: 'DO NOT WRITE' }, patientName: 'DO NOT WRITE' };
  expect(await journal.workflow(frame, 'another-session')).toBe(false);
  expect(await journal.workflow(frame, session.sessionId)).toBe(true);
  expect(await journal.workflow({ id: 2, kind: 'observation_gap', dropped: 4 }, session.sessionId)).toBe(true);
  expect(await journal.workflow({ id: 3, kind: 'button_invoked', control: 'save', candidatePon: 'SYNTHETIC:1' }, session.sessionId)).toBe(true);
  const saved = await lines(session.directory);
  const observations = saved.filter(row => row.code === 'framework.observation').map(row => row.observation);
  expect(observations[0]).toMatchObject({ fields: { message_sig: 'SYNTHETIC PROSE', draft_sig: '1T PO QD' }, outcome: 'unverified' });
  expect(observations[2]).toMatchObject({ control: 'save', association: 'preceding_observation_only', outcome: 'unverified' });
  expect(JSON.stringify(saved)).not.toContain('DO NOT WRITE');
  expect(journal.status()).toMatchObject({ rawClinicalText: true, observationEvents: 3, observationDropped: 4 });
  expect(journal.status()).toMatchObject({ fieldSnapshots: 1, buttonEvents: 1 });
  await journal.workflow({ id: 4, kind: 'view_changed', ok: true, code: 'OK', pon: null, view: 'directions', fields: {} }, session.sessionId);
  expect(journal.status()).toMatchObject({ desktopCode: 'VIEW_ONLY', fieldSnapshots: 1, screenOnlySnapshots: 1 });
  await journal.stop();
});

it('saves more than the old 1000-event ring, rotates independent streams, acknowledges retry batches once, and bundles inside the configured folder', async () => {
  const folder = await root(); const journal = createPilotJournal({ baseDir: folder, rotateBytes: 10000, sync: false });
  const status = await journal.start({ appVersion: '0.1.7', observeDesktop: false });
  for (let i = 0; i < 6; i++) {
    const batch = { sessionId: status.sessionId, batchId: 'batch-' + i, events: Array.from({ length: 220 }, () => ({ code: 'trace', fields: { component: 'clinicalEngine', messageLength: 12, rawText: 'DO NOT WRITE', pon: 'PRIVATE-PON' } })) };
    await journal.ingest(batch); await journal.ingest(batch);
  }
  await journal.record('checkpoint', { checkpoint: 'saved', password: 'PRIVATE-PASSWORD' });
  const stopped = await journal.stop(); const saved = await lines(stopped.directory);
  expect(stopped.translationEvents).toBe(1320); expect(saved.filter(x => x.code === 'trace')).toHaveLength(1320);
  expect(saved.some(x => x.fields?.checkpoint === 'saved')).toBe(true);
  expect(JSON.stringify(saved)).not.toMatch(/DO NOT WRITE|PRIVATE-PON|PRIVATE-PASSWORD/);
  expect((await readdir(stopped.directory)).filter(n => n.startsWith('translation-')).length).toBeGreaterThan(1);
  const bundle = await journal.saveBundle(); const output = await readFile(path.join(bundle.directory, bundle.bundleFile), 'utf8');
  expect(output).toContain('TEMPORARY_INTENSIFIED_LOGGING_REMOVAL_PRIORITY_HIGH');
  expect(output).not.toContain(folder); expect(path.dirname(bundle.directory)).toBe(folder);
});

it('rejects stale browser batches without stopping the current recording and ignores snapshots from an earlier session', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false }); const first = await journal.start({});
  await expect(journal.ingest({ sessionId: 'other', batchId: 'stale', events: [] })).rejects.toThrow();
  expect(journal.status()).toMatchObject({ active: true, fileError: false });
  await journal.stop(); const next = await journal.start({});
  await journal.desktop({ ok: true, code: 'OK', controls: [] }, first.sessionId);
  expect((await lines(next.directory)).some(x => x.code === 'desktop.snapshot')).toBe(false);
});

it('uses only the supplied roots, falls back to the configured mapped root, and never silently relocates a failed writer', async () => {
  const folder = await root(); const missing = path.join(folder, 'missing-root');
  const journal = createPilotJournal({ baseDirs: [missing, folder], sync: false }); const started = await journal.start({});
  expect(path.dirname(started.directory)).toBe(folder); expect(await readdir(folder)).not.toContain('missing-root');
  await rm(started.directory, { recursive: true });
  await expect(journal.record('checkpoint', { checkpoint: 'saved' })).rejects.toThrow('could not write');
  expect(journal.status()).toMatchObject({ active: false, fileError: true, directory: started.directory });
  expect(await readdir(folder)).toEqual([]);
  await expect(createPilotJournal({ baseDirs: [missing] }).start({})).rejects.toThrow();
  expect(createPilotJournal().status()).toMatchObject({ active: false, configured: false });
});

it('continues saving both streams past the old shift limit across a backward wall-clock change', async () => {
  const folder = await root();
  let wall = 1700000000000;
  let elapsed = 0;
  const journal = createPilotJournal({ baseDir: folder, rotateBytes: 600, now: () => wall, monotonic: () => elapsed, sync: false });
  const session = await journal.start({});
  const batch = { sessionId: session.sessionId, batchId: 'initial', events: [{ code: 'trace' }] };
  await journal.ingest(batch);
  wall -= 10000;
  elapsed = 9 * 60 * 60 * 1000;
  await journal.record('recorder.heartbeat');
  expect(await journal.ingest(batch)).toMatchObject({ duplicate: true });
  await journal.ingest({ ...batch, batchId: 'later' });
  expect(journal.status()).toMatchObject({ active: true, droppedTranslation: 0, droppedWorkflow: 0 });
  const saved = await lines(session.directory);
  expect(saved.filter(row => row.code === 'trace')).toHaveLength(2);
  expect(saved.some(row => row.code === 'recorder.heartbeat' && row.elapsedMs === elapsed)).toBe(true);
  expect(await journal.stop()).toMatchObject({ active: false, stopReason: 'TECHNICIAN_STOPPED' });
});

it('allowlists hostile browser/provider data, records field changes as keyed tokens, and omits unknown labels and raw errors', async () => {
  const raw = { code: 'trace', clientRef: 'a'.repeat(32), at: 'not a date', fields: { component: 'PRIVATE-NAME', messageLength: 4, rawXml: 'PRIVATE-XML', password: 'PRIVATE-SECRET', traceRef: 'PRIVATE-PON', outcome: 'ok' } };
  expect(safeBrowserEvent(raw)).toEqual({ code: 'trace', clientRef: 'a'.repeat(32), fields: { messageLength: 4, outcome: 'ok' } });
  expect(safeBrowserEvent({ code: 'trace', fields: null })).toEqual({ code: 'trace', fields: {} });
  const c = { token: 'a'.repeat(32), parent: 'b'.repeat(32), automationId: 'RxEntryPrescription_QtyEdit', type: 'ControlType.Edit', label: 'quantity', x: -10, y: 15, width: 50, height: 20, valueToken: 'c'.repeat(32), valueLength: 3, name: 'PRIVATE-NAME', value: 'PRIVATE-VALUE', password: 'PRIVATE-SECRET' };
  const journal = createPilotJournal({ baseDir: await root(), sync: false }); const status = await journal.start({});
  await journal.desktop({ ok: true, code: 'OK', controls: [c], errors: 0, scanOffset: 173, cacheReads: 42, prioritySeeds: 2 });
  await journal.desktop({ ok: true, code: 'OK', controls: [c], errors: 0 });
  await journal.desktop({ ok: true, code: 'OK', controls: [{ ...c, valueToken: 'd'.repeat(32) }], error: 'PRIVATE-ERROR' });
  const snapshots = (await lines(status.directory)).filter(x => x.code === 'desktop.snapshot');
  expect(snapshots[0].changed).toHaveLength(1); expect(snapshots[1].changed).toHaveLength(0); expect(snapshots[2].changed[0].valueToken).toBe('d'.repeat(32));
  expect(snapshots[0].changed[0]).toMatchObject({ label: 'quantity', x: -10, y: 15, width: 50, height: 20 });
  expect(snapshots[0].summary).toMatchObject({ scanOffset: 173, cacheReads: 42, prioritySeeds: 2 });
  const invalidCounters = safeDesktop({ code: 'OK', scanOffset: 'PRIVATE', cacheReads: -1, prioritySeeds: Number.POSITIVE_INFINITY });
  for (const counter of ['scanOffset', 'cacheReads', 'prioritySeeds']) expect(invalidCounters).not.toHaveProperty(counter);
  await journal.desktop({ ok: true, code: 'OK', controls: [], partial: true });
  await journal.desktop({ ok: false, code: 'BUSY' });
  const partial = (await lines(status.directory)).filter(x => x.code === 'desktop.snapshot').slice(-2);
  expect(partial.every(x => x.removed.length === 0)).toBe(true);
  expect(JSON.stringify(snapshots)).not.toMatch(/PRIVATE/);
  expect(safeDesktop({ code: 'PRIVATE', controls: [{ token: 'a'.repeat(32), automationId: 'PRIVATE-NAME', type: 'PRIVATE-TYPE' }] }).controls[0]).toEqual({ token: 'a'.repeat(32) });
});

it('preserves fixed observer failure reasons and bounded duration in saved snapshots without raw exception data', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false }); const status = await journal.start({});
  const reasons = ['HELPER_TIMEOUT', 'INVALID_OUTPUT', 'HELPER_PROCESS_EXIT', 'HELPER_STARTUP_FAILED', 'UNKNOWN_FAILURE'];
  for (const failureReason of reasons) await journal.desktop({ ok: false, code: 'OBSERVATION_FAILED', failureReason, helperDurationMs: 8002.4, message: 'PRIVATE-NAME', stdout: 'PRIVATE-PON', stderr: 'PRIVATE-PATH', errorCode: 'PRIVATE-CODE' });
  const snapshots = (await lines(status.directory)).filter(x => x.code === 'desktop.snapshot');
  expect(snapshots.map(x => x.summary.failureReason)).toEqual(reasons);
  expect(snapshots.every(x => x.summary.helperDurationMs === 8002 && x.summary.code === 'OBSERVATION_FAILED')).toBe(true);
  expect(JSON.stringify(snapshots)).not.toContain('PRIVATE');
  expect(safeDesktop({ code: 'OBSERVATION_FAILED', failureReason: 'PRIVATE-NAME', helperDurationMs: 1e12 })).toEqual({ code: 'OBSERVATION_FAILED', ok: false, partial: false, helperDurationMs: 60000, controls: [] });
  for (const helperDurationMs of [-1, Number.POSITIVE_INFINITY, Number.NaN, 'PRIVATE']) expect(safeDesktop({ helperDurationMs })).not.toHaveProperty('helperDurationMs');
  for (const code of ['BUSY', 'SELECTION_REQUIRED', 'OK']) expect(safeDesktop({ code }).code).toBe(code);
});

it('serves recording controls only to same-origin JSON, never queries upstream for recording, and saves the bundle to its session root', async () => {
  const folder = await root(); const calls: unknown[] = [];
  const journal = createPilotJournal({ baseDir: folder, sync: false });
  const server: Server = createBridge({ journal, desktop: async (action: string) => { calls.push(action); return { ok: false, code: 'SELECTION_REQUIRED' }; }, fetchImpl: () => { throw new Error('NO UPSTREAM'); }, observationIntervalMs: 20, observerOptions: { settleMs: 0, minReadMs: 0 } });
  servers.push(server); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number }; const base = `http://127.0.0.1:${address.port}`;
  const post = (action: string, body = {}, origin = base) => fetch(`${base}/connector/pilot/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) });
  expect((await post('start', {}, 'https://other.example')).status).toBe(403);
  expect((await post('start', { appVersion: '0.1.7' })).ok).toBe(true);
  const frames = await vi.waitFor(async () => {
    const observed = await (await post('observations')).json();
    expect(observed.frames.length).toBeGreaterThan(0);
    return observed;
  }, { timeout: 3000, interval: 20 });
  const status = await (await post('status')).json(); expect(status.active).toBe(true); expect(calls).toContain('workflow-snapshot');
  expect(frames.sessionId).toBe(status.sessionId);
  expect((await post('stop')).ok).toBe(true);
  const bundle = await (await post('bundle')).json(); expect(path.dirname(bundle.directory)).toBe(folder);
  expect(await readFile(path.join(bundle.directory, bundle.bundleFile), 'utf8')).toContain('SELECTION_REQUIRED');
  const exported = await post('export'); expect(exported.headers.get('content-type')).toBe('application/x-ndjson'); expect(await exported.text()).not.toContain(folder);
  const second = await (await post('start', { observeDesktop: false })).json();
  const metadataOnly = await (await post('observations', { sessionId: status.sessionId })).json();
  expect(metadataOnly).toMatchObject({ sessionId: second.sessionId, active: false, frames: [], status: 'DESKTOP_OBSERVATION_OFF' });
  await post('stop');
});

it('keeps cumulative browser drops in the manifest without counting retries or repeated counters twice', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const status = await journal.start({});
  const ingest = (batchId: string, clientRef: string, dropped: number) => journal.ingest({ sessionId: status.sessionId, batchId, events: [{ code: 'browser.overflow', clientRef, fields: { droppedWorkflow: 0, droppedTranslation: dropped } }] });
  await ingest('first', 'a'.repeat(32), 8); await ingest('first', 'a'.repeat(32), 8);
  await ingest('repeat', 'a'.repeat(32), 8); await ingest('later', 'a'.repeat(32), 12);
  await ingest('other', 'b'.repeat(32), 3);
  const manifest = JSON.parse(await readFile(path.join(status.directory, 'manifest.json'), 'utf8'));
  expect(manifest).toMatchObject({ droppedTranslation: 0, browserDroppedTranslation: 15, browserDroppedWorkflow: 0 });
  expect(manifest.browserDrops).toBeUndefined();
});

it('durably retains changed previews as unpaired observations, without final or PON attribution', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const session = await journal.start({ observeDesktop: true });
  const frame = { id: 1, kind: 'fields_changed', ok: true, code: 'OK', pon: 'SYNTHETIC:1', view: 'directions', fields: {},
    previewChanged: true, preview: { code: 'OK', dialogId: 'owned-1', text: 'SYNTHETIC PREVIEW', association: 'pon_observed', final: true, privateExtra: 'DO NOT RETAIN' } };
  expect(await journal.workflow(frame, session.sessionId)).toBe(true);
  expect(await journal.workflow({ ...frame, id: 2, pon: 'SYNTHETIC:NEXT', previewChanged: false }, session.sessionId)).toBe(true);
  expect(journal.status()).toMatchObject({ previewSnapshots: 1, observationEvents: 2 });
  const observations = (await lines(session.directory)).filter(row => row.code === 'framework.observation').map(row => row.observation);
  expect(observations[0]).toMatchObject({ outcome: 'unverified', previewChanged: true,
    preview: { code: 'OK', text: 'SYNTHETIC PREVIEW', association: 'unpaired', evidence: 'owned_dialog_text' } });
  expect(observations[1]).not.toHaveProperty('previewChanged');
  expect(observations[1].preview).toEqual(observations[0].preview);
  expect(JSON.stringify(observations)).not.toContain('DO NOT RETAIN');
  expect(observations[0].preview).not.toHaveProperty('final');
  await journal.stop();
});

it('saves the preview and read phase while discarding incomplete order fields', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const session = await journal.start({ observeDesktop: true });
  await journal.workflow({ id: 1, kind: 'observation_unavailable', code: 'READ_LIMIT', readPhase: 'scope_discovery',
    pon: 'SYNTHETIC-PON', fields: { draft_sig: 'INCOMPLETE ORDER FIELD' }, previewChanged: true,
    preview: { code: 'OK', dialogId: 'owned-1', text: 'SYNTHETIC PREVIEW' },
  }, session.sessionId);
  const record = (await lines(session.directory)).find(row => row.code === 'framework.observation').observation;
  expect(record).toMatchObject({ code: 'READ_LIMIT', readPhase: 'scope_discovery', previewChanged: true,
    preview: { text: 'SYNTHETIC PREVIEW', association: 'unpaired' }, outcome: 'unverified' });
  expect(record).not.toHaveProperty('fields');
  expect(record).not.toHaveProperty('pon');
  expect(journal.status()).toMatchObject({ failedObservationReads: 1, previewSnapshots: 1 });
  await journal.stop();
});

it('writes only shareable workflow structure, separates duplicate PONs, and forgets identity across sessions', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false, now: () => Date.UTC(2026, 11, 9) });
  const session = await journal.start({ recordingMode: 'deidentified', observeDesktop: true });
  const identity = { facility: 'PRIVATE-SITE', patientRef: 'PRIVATE-PATIENT', pon: 'PRIVATE-PON', revision: 1 };
  const orderEvent = (other = {}) => ({ ...identity, stage: 'intake_added', name: 'PRIVATE-PATIENT-NAME', ...other });
  await journal.orderEvents({ sessionId: session.sessionId, events: [
    orderEvent(), orderEvent({ stage: 'sig_reviewed', split: true }), orderEvent({ pon: 'PRIVATE-SECOND' }),
    orderEvent({ patientRef: 'PRIVATE-OTHER-PATIENT' }), orderEvent({ facility: 'PRIVATE-OTHER-SITE' }),
    orderEvent({ stage: 'PRIVATE-CUSTOM-EVENT' }), orderEvent({ patientRef: 'UNKNOWN' }),
  ], dropped: 2 });
  const snap = { id: 1, kind: 'fields_changed', ok: true, code: 'OK', pon: identity.pon, view: 'directions',
    fields: { message_sig: 'PRIVATE-SIG-NARRATIVE', draft_sig: 'PRIVATE-DRAFT', start_date: 'PRIVATE-DATE',
      drug: 'PRIVATE-DRUG', quantity: '42', writtenDrug: 'PRIVATE-PRODUCT', password: 'PRIVATE-PASSWORD' },
    changed: ['draft_sig', 'PRIVATE-ROLE'], removed: ['drug'], observedAt: '2026-12-09T11:22:33Z', readDurationMs: 123,
    unavailable: ['batch'], previewChanged: true, preview: { code: 'OK', text: 'PRIVATE-PREVIEW', dialogId: 'PRIVATE-DIALOG' } };
  await journal.workflow(snap, session.sessionId);
  await journal.workflow({ id: 2, kind: 'button_invoked', control: 'save', candidatePon: identity.pon }, session.sessionId);
  await journal.record('desktop.end', { operation: 'detect', orderRef: journal.pseudonym(identity.pon) });
  await journal.ingest({ sessionId: session.sessionId, batchId: 'PRIVATE-BATCH', events: [{ code: 'trace',
    clientRef: 'b'.repeat(32), at: '2026-12-09T11:22:33Z',
    fields: { traceRef: 'trace-123456', component: 'clinicalEngine', rawProseLength: 21, rawText: 'PRIVATE-TRACE' } }] });
  await journal.stop();
  const status = await journal.saveBundle();
  expect(status).toMatchObject({ rawClinicalText: false, orderEventDrops: 2 });
  expect(status.bundleFile).toMatch(/^SIG-ASSIST-DEIDENTIFIED-/);
  expect(path.basename(status.directory)).toMatch(/^deidentified-/);
  const output = await readFile(path.join(status.directory, status.bundleFile), 'utf8');
  expect(output).not.toMatch(/PRIVATE|2026-12-09|11:22:33|trace-123456|"quantity":"42"|bbbbbbbb|timezoneOffset|"sessionId"/);
  const manifestText = await readFile(path.join(status.directory, 'manifest.json'), 'utf8');
  expect(manifestText).not.toMatch(/PRIVATE|2026-12-09|"directory"|"sessionId"|startedAt/);
  const events = output.trim().split('\n').map(row => JSON.parse(row));
  expect(events.slice(1).map(row => row.seq)).toEqual(events.slice(1).map((_, i) => i + 1));
  const stages = events.filter(row => row.code === 'erx.stage').map(row => row.order);
  expect(stages).toHaveLength(6);
  expect(stages[5]).not.toHaveProperty('patient');
  expect(stages[5]).not.toHaveProperty('orderRef');
  expect(stages[0].patient.name).toMatch(/^[A-Za-z]+ [A-Za-z]+ \(DEIDENTIFIED\)$/);
  expect(stages[1]).toMatchObject({ patient: stages[0].patient, orderRef: stages[0].orderRef, split: true });
  expect(stages[2].patient).toEqual(stages[0].patient);
  expect(stages[2].orderRef).not.toBe(stages[0].orderRef);
  for (const other of stages.slice(3, 5)) {
    expect(other.orderRef).not.toBe(stages[0].orderRef);
    expect(other.patient.name).not.toBe(stages[0].patient.name);
    expect(other.ponGroup).toBe(stages[0].ponGroup);
  }
  const [frame, button] = events.filter(row => row.code === 'framework.observation').map(row => row.observation);
  expect(frame).toMatchObject({ ponGroup: stages[0].ponGroup, view: 'directions', outcome: 'unverified',
    changed: ['draft_sig'], removed: ['drug'], unavailable: ['batch'],
    preview: { code: 'OK', association: 'unpaired' }, readDurationMs: 100 });
  expect(frame.present).toContain('draft_sig');
  expect(frame).not.toHaveProperty('fields');
  expect(button).toMatchObject({ control: 'save', ponGroup: stages[0].ponGroup, association: 'preceding_observation_only', outcome: 'unverified' });
  expect(events.find(row => row.code === 'desktop.end').ponGroup).toBe(stages[0].ponGroup);
  expect(journal.pseudonym(identity.pon)).toBeUndefined();

  const next = await journal.start({ recordingMode: 'deidentified' });
  await expect(journal.orderEvents({ sessionId: session.sessionId, events: [orderEvent()] })).rejects.toThrow();
  await journal.orderEvents({ sessionId: next.sessionId, events: [orderEvent()] });
  const newOrder = (await lines(next.directory)).find(row => row.code === 'erx.stage').order;
  expect(newOrder.ponGroup).not.toBe(stages[0].ponGroup);
  expect(newOrder.patient.id).not.toBe(stages[0].patient.id);
  await journal.stop();
});

it('keeps native value frames and private IDs out of the de-identified HTTP export', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const field = { ok: true, code: 'OK', view: 'rx_entry', pon: 'PRIVATE-HTTP-PON', fields: { draft_sig: 'PRIVATE-HTTP-SIG' } };
  const server: Server = createBridge({ journal, desktop: async () => field,
    fetchImpl: () => { throw new Error('NO UPSTREAM'); }, observerOptions: { settleMs: 0, minReadMs: 0 } });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const post = (action: string, body = {}, origin = base) => fetch(`${base}/connector/pilot/${action}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body),
  });
  const session = await (await post('start', { recordingMode: 'deidentified' })).json();
  const payload = { sessionId: session.sessionId, events: [{ stage: 'queue_selected', facility: 'PRIVATE-HTTP-SITE', patientRef: 'PRIVATE-HTTP-ID', pon: field.pon }] };
  expect((await post('order-events', payload, 'https://other.example')).status).toBe(403);
  expect((await post('order-events', { ...payload, sessionId: 'stale' })).status).toBe(400);
  expect((await post('order-events', payload)).status).toBe(200);
  await vi.waitFor(async () => {
    expect((await (await post('status')).json()).observationEvents).toBeGreaterThan(0);
  });
  expect(await (await post('observations')).json()).toMatchObject({ active: true, frames: [] });
  const stopped = await post('stop');
  expect(stopped.ok).toBe(true);
  const exportResponse = await post('export');
  expect(exportResponse.headers.get('content-disposition')).toMatch(/SIG-ASSIST-DEIDENTIFIED-/);
  const output = await exportResponse.text();
  const [manifest, ...entries] = output.trim().split('\n').map(line => JSON.parse(line));
  expect(manifest).toMatchObject({ rawClinicalText: false, recordingMode: 'deidentified' });
  expect(entries.some(row => row.observation?.present?.includes('draft_sig'))).toBe(true);
  expect(output).toContain('(DEIDENTIFIED)');
  expect(output).not.toMatch(/PRIVATE-HTTP|directory|startedAt|stoppedAt/);
});

it('preserves AppendDefaultButton and queue-scope transitions through the journal allowlists', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const session = await journal.start({ observeDesktop: true });
  expect(await journal.workflow({ id: 1, kind: 'button_invoked', control: 'AppendDefaultButton', candidatePon: null }, session.sessionId)).toBe(true);
  expect(await journal.workflow({ id: 2, kind: 'button_invoked', control: 'PRIVATE-CANARY', candidatePon: null }, session.sessionId)).toBe(true);
  expect(await journal.workflow({ id: 3, kind: 'queue_scope_changed', ok: true, code: 'OK', pon: 'SYNTHETIC:9', view: 'work_queue',
    fields: { draft_sig: '1T PO QD' }, unavailable: [], sigMode: 'order', workQueueFolder: 'Change', workQueueMessageType: 'ChangeRx',
    observedAt: '2026-12-09T11:22:33Z' }, session.sessionId)).toBe(true);
  const saved = await lines(session.directory);
  const observations = saved.filter(row => row.code === 'framework.observation').map(row => row.observation);
  expect(observations[0]).toMatchObject({ control: 'AppendDefaultButton' });
  expect(observations[1]).toMatchObject({ control: 'button' });
  expect(observations[2]).toMatchObject({ kind: 'queue_scope_changed', workQueueFolder: 'Change', workQueueMessageType: 'ChangeRx' });
  expect(JSON.stringify(saved)).not.toContain('PRIVATE-CANARY');
  await journal.stop();
});

it('combined deidentified export: queue transition, shared caption, invocation-then-edit, unknown control, modal open/close stay distinct and shareable', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false, now: () => Date.UTC(2026, 11, 9) });
  const session = await journal.start({ recordingMode: 'deidentified', observeDesktop: true });
  const pon = 'PRIVATE-PON-9';
  const queueFrame = (id: number, kind: string, workQueueFolder: string, workQueueMessageType: string, extra = {}) => ({
    id, kind, ok: true, code: 'OK', pon, view: 'work_queue',
    fields: { draft_sig: 'PRIVATE-DRAFT-9', message_sig: 'PRIVATE-SOURCE-9' },
    unavailable: [], sigMode: 'order', workQueueFolder, workQueueMessageType,
    observedAt: '2026-12-09T11:22:33Z', readDurationMs: 100, ...extra,
  });
  // 1) Queue transition, same PON and fields (Kimi case 1).
  expect(await journal.workflow(queueFrame(1, 'order_visible', 'Inbound', 'NewRx'), session.sessionId)).toBe(true);
  expect(await journal.workflow(queueFrame(2, 'queue_scope_changed', 'Change', 'ChangeRx', { changed: [] }), session.sessionId)).toBe(true);
  // 2) Shared SCRIPT/HL7 caption: identical displayed class, injected sourceType must drop (Kimi case 2).
  expect(await journal.workflow(queueFrame(3, 'view_changed', 'Change', 'NewRx', { sourceType: 'PRIVATE-SCRIPT-CANARY' }), session.sessionId)).toBe(true);
  expect(await journal.workflow(queueFrame(4, 'view_changed', 'Change', 'NewRx', { sourceType: 'PRIVATE-HL7-CANARY' }), session.sessionId)).toBe(true);
  // Raw unmapped caption text never becomes a proven type: normalizes to unknown.
  expect(await journal.workflow(queueFrame(5, 'view_changed', 'Change', 'New Prescription Request'), session.sessionId)).toBe(true);
  // 3) Append Default invocation, THEN a separate field observation (Kimi case 3).
  expect(await journal.workflow({ id: 6, kind: 'button_invoked', control: 'AppendDefaultButton', candidatePon: pon }, session.sessionId)).toBe(true);
  expect(await journal.workflow({ id: 7, kind: 'fields_changed', ok: true, code: 'OK', pon, view: 'directions',
    fields: { draft_sig: 'PRIVATE-EDITED-9', message_sig: 'PRIVATE-SOURCE-9' }, changed: ['draft_sig'], removed: [],
    unavailable: [], sigMode: 'order', observedAt: '2026-12-09T11:22:34Z' }, session.sessionId)).toBe(true);
  // 4) Unknown control collapses to generic (Kimi case 4).
  expect(await journal.workflow({ id: 8, kind: 'button_invoked', control: 'PRIVATE-CONTROL-CANARY', candidatePon: pon }, session.sessionId)).toBe(true);
  // 5) Modal open, then observed close (Kimi case 5).
  expect(await journal.workflow({ id: 9, kind: 'fields_changed', ok: true, code: 'OK', pon, view: 'directions',
    fields: { draft_sig: 'PRIVATE-EDITED-9' }, changed: [], removed: [], unavailable: [], sigMode: 'order',
    preview: { code: 'BLOCKING_ERROR_MODAL', text: 'PRIVATE-MODAL-CANARY', dialogId: 'PRIVATE-DIALOG' },
    observedAt: '2026-12-09T11:22:35Z' }, session.sessionId)).toBe(true);
  expect(await journal.workflow({ id: 10, kind: 'fields_changed', ok: true, code: 'OK', pon, view: 'directions',
    fields: { draft_sig: 'PRIVATE-EDITED-9' }, changed: [], removed: [], unavailable: [], sigMode: 'order',
    preview: { code: 'NONE' }, observedAt: '2026-12-09T11:22:36Z' }, session.sessionId)).toBe(true);
  await journal.stop();
  const status = await journal.saveBundle();
  expect(status).toMatchObject({ rawClinicalText: false });
  const output = await readFile(path.join(status.directory, status.bundleFile), 'utf8');
  const events = output.trim().split('\n').map(row => JSON.parse(row));
  const observations = events.filter(row => row.code === 'framework.observation').map(row => row.observation);
  expect(observations).toHaveLength(10);
  // Chronology preserved in bundle seq order.
  expect(observations.map(row => row.kind)).toEqual([
    'order_visible', 'queue_scope_changed', 'view_changed', 'view_changed', 'view_changed',
    'button_invoked', 'fields_changed', 'button_invoked', 'fields_changed', 'fields_changed',
  ]);
  expect(observations[0]).toMatchObject({ kind: 'order_visible', workQueueFolder: 'Inbound', workQueueMessageType: 'NewRx', outcome: 'unverified' });
  expect(observations[1].ponGroup).toBe(observations[0].ponGroup);
  expect(observations[1]).toMatchObject({ kind: 'queue_scope_changed', workQueueFolder: 'Change', workQueueMessageType: 'ChangeRx', changed: [] });
  expect(observations[2]).toMatchObject({ workQueueMessageType: 'NewRx' });
  expect(observations[3]).toMatchObject({ workQueueMessageType: 'NewRx' });
  expect(observations[4]).toMatchObject({ workQueueMessageType: 'unknown' });
  // Invocation and later field change are separate claims; nothing inferred.
  expect(observations[5]).toMatchObject({ kind: 'button_invoked', control: 'AppendDefaultButton', association: 'preceding_observation_only', outcome: 'unverified' });
  expect(observations[6]).toMatchObject({ kind: 'fields_changed', changed: ['draft_sig'], outcome: 'unverified' });
  expect(observations[6]).not.toHaveProperty('origin');
  expect(observations[6]).not.toHaveProperty('partOrdinal');
  expect(observations[7]).toMatchObject({ kind: 'button_invoked', control: 'button' });
  expect(observations[8]).toMatchObject({ previewBlocked: true, preview: { code: 'BLOCKING_ERROR_MODAL' }, outcome: 'unverified' });
  expect(observations[9]).toMatchObject({ preview: { code: 'NONE' } });
  expect(observations[9].previewBlocked).not.toBe(true);
  // Shareable bundle contains only allowlisted structure: no canary of any kind.
  expect(output).not.toMatch(/PRIVATE-PON-9|PRIVATE-DRAFT-9|PRIVATE-EDITED-9|PRIVATE-SOURCE-9|PRIVATE-SCRIPT-CANARY|PRIVATE-HL7-CANARY|PRIVATE-CONTROL-CANARY|PRIVATE-MODAL-CANARY|PRIVATE-DIALOG|sourceType|"pon":|"fields":/);
  expect(output).not.toMatch(/saved|completed/i);
});

it('carries active-path READ_LIMIT diagnostics (reason/counts) and drops bogus reasons', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const session = await journal.start({ observeDesktop: true });
  expect(await journal.workflow({ id: 1, kind: 'observation_unavailable', ok: false, code: 'READ_LIMIT', readPhase: 'field_traversal',
    limitedReason: 'nodes', visitedCount: 641, elapsedMs: 2900, preview: { code: 'BLOCKING_ERROR_MODAL' } }, session.sessionId)).toBe(true);
  expect(await journal.workflow({ id: 2, kind: 'observation_unavailable', ok: false, code: 'READ_LIMIT', readPhase: 'scope_discovery',
    limitedReason: 'PRIVATE-CANARY', visitedCount: -5, elapsedMs: 'PRIVATE' }, session.sessionId)).toBe(true);
  const saved = await lines(session.directory);
  const observations = saved.filter(row => row.code === 'framework.observation').map(row => row.observation);
  expect(observations[0]).toMatchObject({ code: 'READ_LIMIT', readPhase: 'field_traversal', limitedReason: 'nodes', visitedCount: 641, elapsedMs: 2900, previewBlocked: true });
  expect(observations[1]).toMatchObject({ code: 'READ_LIMIT', readPhase: 'scope_discovery' });
  expect(observations[1]).not.toHaveProperty('limitedReason');
  expect(observations[1]).not.toHaveProperty('visitedCount');
  expect(JSON.stringify(saved)).not.toContain('PRIVATE-CANARY');
  await journal.stop();
});

it('records modal lifecycle edges with unknown category and no outcome inflation', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const session = await journal.start({ observeDesktop: true });
  expect(await journal.workflow({ id: 1, kind: 'modal_transition', phase: 'open', category: 'PRIVATE-CANARY', control: 'PRIVATE-CANARY' }, session.sessionId)).toBe(true);
  expect(await journal.workflow({ id: 2, kind: 'modal_transition', phase: 'close' }, session.sessionId)).toBe(true);
  const saved = await lines(session.directory);
  const observations = saved.filter(row => row.code === 'framework.observation').map(row => row.observation);
  expect(observations[0]).toMatchObject({ kind: 'modal_transition', phase: 'open', category: 'unknown', evidence: 'owned_lifecycle', outcome: 'unverified', association: 'unpaired' });
  expect(observations[1]).toMatchObject({ kind: 'modal_transition', phase: 'close', category: 'unknown' });
  expect(JSON.stringify(saved)).not.toContain('PRIVATE-CANARY');
  expect(journal.status()).toMatchObject({ observationEvents: 2 });
  await journal.stop();
});

it('rebinds on Detect before the next poll and exports only the current listener’s actions', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const listeners: Array<(event: unknown) => void> = [];
  const close = vi.fn();
  let handle = 456;
  const desktop = Object.assign(async (action: string) => {
    if (action === 'detect') { handle = 789; return { ok: true }; }
    return { ok: true, code: 'OK', view: 'rx_entry', pon: 'PRIVATE-HTTP-PON', fields: { draft_sig: 'PRIVATE-HTTP-SIG' } };
  }, { observationBinding: () => ({ pid: 123, started: '1', id: 'root', handle }) });
  const server: Server = createBridge({ journal, desktop, observationIntervalMs: 60000,
    fetchImpl: () => { throw new Error('NO UPSTREAM'); },
    observerOptions: { settleMs: 0, minReadMs: 0,
      subscribeNative: async (_: unknown, listener: (event: unknown) => void) => { listeners.push(listener); return close; } } });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const post = (route: string, body = {}) => fetch(base + '/connector/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(body),
  });
  expect((await post('pilot/start', { recordingMode: 'deidentified' })).ok).toBe(true);
  await vi.waitFor(() => expect(journal.status().observationEvents).toBe(1));
  expect((await post('desktop/detect', { chooseWindow: true })).ok).toBe(true);
  expect(close).toHaveBeenCalledTimes(1);
  expect(listeners).toHaveLength(2);
  await vi.waitFor(() => expect(journal.status().observationEvents).toBe(2));
  listeners[0]({ kind: 'invoked', control: 'save' });
  listeners[0]({ kind: 'modal_transition', phase: 'open' });
  listeners[1]({ kind: 'invoked', control: 'NextButton' });
  listeners[1]({ kind: 'modal_transition', phase: 'open' });
  listeners[1]({ kind: 'modal_transition', phase: 'close' });
  expect((await post('pilot/stop')).ok).toBe(true);
  const output = await (await post('pilot/export')).text();
  const frames = output.trim().split('\n').map(line => JSON.parse(line).observation).filter(Boolean);
  expect(frames.map(frame => frame.kind)).toEqual([
    'order_visible', 'order_visible', 'button_invoked', 'modal_transition', 'modal_transition',
  ]);
  expect(frames[2]).toMatchObject({ control: 'NextButton', outcome: 'unverified' });
  expect(frames.slice(3).map(frame => frame.phase)).toEqual(['open', 'close']);
  for (const frame of frames.slice(3)) {
    expect(frame).toMatchObject({ category: 'unknown', association: 'unpaired', outcome: 'unverified' });
    expect(frame).not.toHaveProperty('ponGroup');
  }
  expect(output).not.toContain('PRIVATE-HTTP');
});

it('distinguishes duplicate starts from new recording sessions', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const first = await journal.start({});
  expect(first.created).toBe(true);
  expect(await journal.start({})).toMatchObject({ created: false, sessionId: first.sessionId });
  await journal.stop();
});

// FullAuto RC-04 / LJ-01..04. Hold an observation before it enters the
// journal's own queue, where serialization of journal calls alone cannot help.
it('drains pending writes before acknowledging a restart and retires both intervals', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  const persist = journal.workflow;
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  journal.workflow = vi.fn(async (frame: unknown, id: string) => {
    await blocked;
    return persist(frame, id);
  });
  const unsubscribed = vi.fn();
  const desktop = Object.assign(async () => ({ ok: true, code: 'OK', view: 'directions', fields: {} }),
    { observationBinding: () => ({ pid: 123, started: '1', id: 'root', handle: 456 }) });
  const server: Server = createBridge({ journal, desktop, observationIntervalMs: 60000,
    observerOptions: { settleMs: 0, subscribeNative: async () => unsubscribed } });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const post = async (action: string) => {
    const response = await fetch(base + '/connector/pilot/' + action, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: '{}',
    });
    expect(response.status).toBe(200);
    return response.json();
  };
  try {
    const first = await post('start');
    await vi.waitFor(() => expect(journal.workflow).toHaveBeenCalledOnce());
    const stopping = post('stop');
    await vi.waitFor(() => expect(unsubscribed).toHaveBeenCalledOnce());
    // Wait for the second HTTP request to be parsed before unblocking the writer.
    const received = new Promise<void>(resolve => server.once('request', request => request.once('end', resolve)));
    const restarting = post('start');
    await received;
    await new Promise(resolve => setImmediate(resolve));
    release();
    const [old, current] = await Promise.all([stopping, restarting]);
    expect(old).toMatchObject({ active: false, sessionId: first.sessionId, observationEvents: 1 });
    expect(current.sessionId).not.toBe(first.sessionId);
    expect(current).toMatchObject({ active: true, created: true });
    expect(await post('start')).toMatchObject({ sessionId: current.sessionId, created: false });
    expect(await post('status')).toMatchObject({ active: true, sessionId: current.sessionId });
    await vi.waitFor(() => expect(journal.status().observationEvents).toBe(1));
    expect(await post('observations')).toMatchObject({ active: true, sessionId: current.sessionId,
      frames: [{ id: 1, sessionId: current.sessionId }] });
    expect(vi.getTimerCount()).toBe(2); // One heartbeat and one fallback poll.
    await post('stop');
    expect(vi.getTimerCount()).toBe(0);
    const rows = await lines(current.directory);
    expect(rows.filter(row => row.code === 'framework.observation')).toMatchObject([{ sessionId: current.sessionId }]);
  } finally {
    release();
    vi.useRealTimers();
  }
});

it('keeps a delayed Process Request outcome out of the next session and records only fixed handoff metadata', async () => {
  const journal = createPilotJournal({ baseDir: await root(), sync: false });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const desktop = vi.fn(async () => {
    await pending;
    return { ok: true, attempted: true, verified: true, page: 'directions', destinationEvidence: 'source_matched',
      next: { fields: { sig: { currentValue: 'PRIVATE-TEXT' } } } };
  });
  const server: Server = createBridge({ journal, desktop });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const post = (route: string, body = {}) => fetch(base + '/connector/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, 'Sec-Fetch-Site': 'same-origin' },
    body: JSON.stringify(body),
  });
  const start = () => post('pilot/start', { recordingMode: 'deidentified', observeDesktop: false });
  await start();
  const first = post('desktop/process-request');
  try {
    await vi.waitFor(() => expect(desktop).toHaveBeenCalledOnce());
    await post('pilot/stop');
    await start();
  } finally { release(); }
  expect((await first).ok).toBe(true);
  expect((await post('desktop/process-request')).ok).toBe(true);
  await journal.record('desktop.end', { operation: 'detect', destinationEvidence: 'PRIVATE-CANARY', destinationPage: 'PRIVATE-CANARY' });
  await post('pilot/stop');
  const output = await (await post('pilot/export')).text();
  const results = output.trim().split('\n').map(line => JSON.parse(line))
    .filter(row => row.code === 'desktop.end' && row.fields?.operation === 'process-request');
  expect(results).toMatchObject([{ fields: { attempted: true, verified: true, destinationPage: 'directions', destinationEvidence: 'source_matched' } }]);
  expect(output).not.toContain('PRIVATE-');
});
