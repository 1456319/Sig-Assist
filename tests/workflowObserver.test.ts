// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
// @ts-expect-error Dependency-free connector module.
import { createWorkflowObserver, nativeObservationEvent } from '../scripts/framework-observer.mjs';
// @ts-expect-error Dependency-free connector module.
import { createDesktopSession, normalizeWorkflowSnapshot } from '../scripts/framework-desktop.mjs';

type Frame = { id: number; kind: string; pon?: string; fields?: Record<string, string>; control?: string; outcome?: string };
const observers: Array<{ stop(): void }> = [];
afterEach(() => { for (const observer of observers.splice(0)) observer.stop(); vi.useRealTimers(); });
const snapshot = (pon = 'DUMMY:1', sig = '1T PO QD') => ({ ok: true, code: 'OK', pon, view: 'rx_entry', fields: { draft_sig: sig, message_sig: 'Take one tablet daily', quantity: '30' }, unavailable: [], sigMode: 'order' });
function setup(options: Record<string, unknown> = {}) {
  vi.useFakeTimers();
  const records: Frame[] = [], close = vi.fn(); let emit: (event: unknown) => void = () => {};
  const desktop = Object.assign(vi.fn(async () => snapshot()), { observationBinding: vi.fn(() => ({ pid: 123, started: '1', id: 'root', handle: 456 })) });
  const observer = createWorkflowObserver({ desktop, onRecord: async (frame: Frame) => { records.push(frame); return true; },
    subscribeNative: async (_binding: unknown, listener: typeof emit) => { emit = listener; return close; }, ...options });
  observers.push(observer); observer.start('session-1');
  return { observer, desktop, records, close, event: (event: unknown) => emit(event) };
}

it('coalesces event bursts, captures order transitions and field edits without checkpoints, and never overlaps reads', async () => {
  const { desktop, records, event, observer } = setup();
  await vi.advanceTimersByTimeAsync(500); expect(desktop).toHaveBeenCalledTimes(1);
  expect(records[0]).toMatchObject({ kind: 'order_visible', pon: 'DUMMY:1', outcome: 'unverified' });
  for (let n = 0; n < 20; n++) { event({ kind: 'changed' }); await vi.advanceTimersByTimeAsync(25); }
  desktop.mockResolvedValue(snapshot('DUMMY:2', '2T PO BID'));
  await vi.advanceTimersByTimeAsync(500); expect(desktop).toHaveBeenCalledTimes(2);
  expect(records.at(-1)).toMatchObject({ kind: 'order_changed', pon: 'DUMMY:2', fields: { draft_sig: '2T PO BID' } });
  event({ kind: 'invoked', control: 'NextButton' }); await observer.drain();
  expect(records.at(-1)).toMatchObject({ kind: 'button_invoked', control: 'NextButton', outcome: 'unverified' });
  expect(records.some(row => /saved|completed/.test(row.kind))).toBe(false);
  desktop.mockResolvedValue(snapshot('DUMMY:2', '3T PO QD'));
  await vi.advanceTimersByTimeAsync(1000);
  expect(records.at(-1)).toMatchObject({ kind: 'fields_changed', fields: { draft_sig: '3T PO QD' } });
});

it('uses bounded fallback polling without event support and backs off stalled providers', async () => {
  const { desktop, observer, records } = setup({ subscribeNative: async () => { throw new Error('not supported'); } });
  desktop.mockResolvedValue({ ok: false, code: 'READ_TIMEOUT' } as ReturnType<typeof snapshot>);
  await vi.advanceTimersByTimeAsync(500); expect(desktop).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(9000); expect(desktop).toHaveBeenCalledTimes(1);
  desktop.mockResolvedValue(snapshot());
  await vi.advanceTimersByTimeAsync(1200); expect(desktop).toHaveBeenCalledTimes(2);
  expect(observer.updates().eventSource).toBe('polling_fallback');
  expect(records.map(row => row.kind)).toEqual(['observation_unavailable', 'order_visible']);
});

it('discards reads from replaced bindings and releases subscriptions on stop', async () => {
  let resolve: (data: unknown) => void = () => {};
  const { desktop, records, close, observer } = setup();
  desktop.mockImplementationOnce(() => new Promise(r => { resolve = r; }) as Promise<ReturnType<typeof snapshot>>);
  await vi.advanceTimersByTimeAsync(500);
  desktop.observationBinding.mockReturnValue({ pid: 123, started: '1', id: 'replacement', handle: 456 });
  resolve(snapshot()); await vi.advanceTimersByTimeAsync(1); expect(records).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(5000); expect(records).toHaveLength(1); expect(close).toHaveBeenCalledTimes(1);
  await observer.finish(); expect(close).toHaveBeenCalledTimes(2);
  const calls = desktop.mock.calls.length; await vi.advanceTimersByTimeAsync(20000); expect(desktop).toHaveBeenCalledTimes(calls);
});

it('only exposes acknowledged frames, reports ring gaps, preserves queued writes on finish, and stops on local write failure', async () => {
  let release: (value: boolean) => void = () => {};
  const onRecord = vi.fn(() => new Promise<boolean>(resolve => { release = resolve; }));
  const { observer, event } = setup({ onRecord, ringLimit: 2 });
  await vi.advanceTimersByTimeAsync(500); expect(observer.updates().frames).toHaveLength(0);
  release(true); await observer.drain(); expect(observer.updates().frames).toHaveLength(1);
  onRecord.mockResolvedValue(true);
  event({ kind: 'invoked', control: 'save' }); event({ kind: 'invoked', control: 'back' });
  await observer.finish();
  expect(observer.updates().frames).toHaveLength(2); expect(observer.updates(0, 'session-1').gaps).toBe(1);
  expect(onRecord.mock.calls.length).toBe(3);
  observer.start('session-2'); onRecord.mockResolvedValue(false); await vi.advanceTimersByTimeAsync(500);
  await observer.drain(); expect(observer.active()).toBe(false); expect(observer.updates().status).toBe('LOCAL_WRITE_STOPPED');
});

it('keeps unrecognized event names and snapshot diagnostics out of the observation contract', () => {
  expect(nativeObservationEvent({ kind: 'invoked', control: 'PRIVATE PATIENT NAME', password: 'secret' })).toEqual({ kind: 'invoked', control: 'button', suppressed: 0 });
  expect(nativeObservationEvent({ kind: 'private event' })).toBeNull();
  expect(nativeObservationEvent({ kind: 'invoked', control: 'done' })).toMatchObject({ kind: 'invoked', control: 'done' });
  expect(normalizeWorkflowSnapshot({ ...snapshot(), fields: { draft_sig: 'VALID SIG', password: 'SECRET' }, patientName: 'DO NOT RETURN' })).toMatchObject({ fields: { draft_sig: 'VALID SIG' } });
  expect(JSON.stringify(normalizeWorkflowSnapshot({ ...snapshot(), partial: true }))).not.toContain('VALID');
});

it('reports readable screens with no fields as partial capability instead of useful field capture', async () => {
  const { observer, desktop } = setup();
  desktop.mockResolvedValue({ ...snapshot(), pon: null, fields: {} } as unknown as ReturnType<typeof snapshot>);
  await vi.advanceTimersByTimeAsync(500); expect(observer.updates().status).toBe('VIEW_ONLY');
  desktop.mockResolvedValue({ ...snapshot(), fields: {} }); observer.request();
  await vi.advanceTimersByTimeAsync(1000); expect(observer.updates().status).toBe('IDENTITY_ONLY');
  desktop.mockResolvedValue(snapshot()); observer.request();
  await vi.advanceTimersByTimeAsync(1000); expect(observer.updates().status).toBe('OBSERVING');
});

it('reconnects a failed event listener after backoff and ignores callbacks from its old subscription', async () => {
  const listeners: Array<(event: unknown) => void> = [];
  const close = vi.fn();
  const { observer, records } = setup({ subscribeNative: async (_: unknown, emit: (event: unknown) => void) => { listeners.push(emit); return close; } });
  await vi.advanceTimersByTimeAsync(500); listeners[0]({ kind: 'provider_unavailable' });
  await vi.advanceTimersByTimeAsync(29000); expect(listeners).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(5500); expect(listeners).toHaveLength(2);
  const count = records.length;
  listeners[0]({ kind: 'invoked', control: 'save' }); await observer.drain(); expect(records).toHaveLength(count);
  listeners[1]({ kind: 'invoked', control: 'next' }); await observer.drain(); expect(records.at(-1)?.control).toBe('next');
});

it('keeps working Windows event hooks when only UIA subscriptions are unavailable', async () => {
  const { observer, records, event, close, desktop } = setup();
  await vi.advanceTimersByTimeAsync(500);
  event({ kind: 'uia_unavailable', uia: false });
  expect(close).not.toHaveBeenCalled();
  expect(observer.updates().eventSource).toBe('windows_events');
  desktop.mockResolvedValue(snapshot('DUMMY:2', '2T PO QD'));
  event({ kind: 'changed' }); await vi.advanceTimersByTimeAsync(1000);
  expect(records.at(-1)).toMatchObject({ kind: 'order_changed', pon: 'DUMMY:2' });
});

it('ignores unknown sidecar events without retiring the working listener', async () => {
  const { observer, records, event, close } = setup();
  await vi.advanceTimersByTimeAsync(500);
  event({ kind: 'future_diagnostic', control: 'PRIVATE TEXT' });
  expect(close).not.toHaveBeenCalled();
  event({ kind: 'invoked', control: 'next' }); await observer.drain();
  expect(records.at(-1)?.control).toBe('next');
  expect(JSON.stringify(records)).not.toContain('PRIVATE TEXT');
});

it('bounds the native write backlog and persists an explicit overflow gap', async () => {
  let release: (saved: boolean) => void = () => {};
  const records: Frame[] = [];
  const onRecord = vi.fn(async (frame: Frame) => { records.push(frame); if (records.length === 1) return new Promise<boolean>(resolve => { release = resolve; }); return true; });
  const { observer, event } = setup({ onRecord });
  await vi.advanceTimersByTimeAsync(500);
  for (let n = 0; n < 150; n++) event({ kind: 'invoked', control: 'button' });
  expect(observer.updates().dropped).toBeGreaterThan(0);
  release(true); await observer.finish();
  expect(records.length).toBeLessThanOrEqual(102);
  expect(records.some(row => row.kind === 'observation_gap')).toBe(true);
});

it('gives queued technician work priority and sanitizes the new passive action', async () => {
  let release: (data: unknown) => void = () => {};
  const entry = { pid: 123, started: '1', id: 'root', handle: 456 };
  const run = vi.fn(async (input: { action: string }) => input.action === 'detect' ? { ok: true, entryWindow: entry } : snapshot());
  const desktop = createDesktopSession({ run }); await desktop('detect');
  expect(desktop.observationBinding()).toEqual(entry);
  run.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }) as ReturnType<typeof run>);
  const passive = desktop('workflow-snapshot'), clinical = desktop('inspect');
  expect((await desktop('workflow-snapshot')).code).toBe('BUSY');
  release(snapshot()); expect((await passive).ok).toBe(true); await clinical;
  expect(run.mock.calls.at(-1)?.[0].action).toBe('inspect');
});

it('captures preview-only changes and close/reopen without treating a stale preview as a new-order match', async () => {
  const preview = { code: 'OK', text: 'SYNTHETIC PREVIEW', dialogId: 'owned-1', association: 'unpaired' };
  const { desktop, records, observer } = setup();
  await vi.advanceTimersByTimeAsync(500);
  desktop.mockResolvedValue({ ...snapshot(), preview } as ReturnType<typeof snapshot>);
  observer.request(); await vi.advanceTimersByTimeAsync(1000);
  expect(records.at(-1)).toMatchObject({ kind: 'fields_changed', preview, previewChanged: true, changed: [] });
  const count = records.length;
  observer.request(); await vi.advanceTimersByTimeAsync(1000); expect(records).toHaveLength(count);
  desktop.mockResolvedValue({ ...snapshot('NEXT-PON'), preview } as ReturnType<typeof snapshot>);
  observer.request(); await vi.advanceTimersByTimeAsync(1000);
  expect(records.at(-1)).toMatchObject({ kind: 'order_changed', pon: 'NEXT-PON', previewChanged: false, preview: { association: 'unpaired' } });
  desktop.mockResolvedValue({ ...snapshot('NEXT-PON'), preview: { code: 'NONE' } } as ReturnType<typeof snapshot>);
  observer.request(); await vi.advanceTimersByTimeAsync(1000);
  expect(records.at(-1)).toMatchObject({ preview: { code: 'NONE' }, previewChanged: true });
  desktop.mockResolvedValue({ ...snapshot('NEXT-PON'), preview } as ReturnType<typeof snapshot>);
  observer.request(); await vi.advanceTimersByTimeAsync(1000);
  expect(records.at(-1)).toMatchObject({ preview, previewChanged: true });
});

it('normalizes ordinary preview provenance and drops unknown, ambiguous or invalid text', () => {
  const preview = { code: 'OK', text: 'SYNTHETIC PREVIEW', dialogId: 'owned-1', association: 'pon_observed', final: true, patient: 'DO NOT RETAIN' };
  expect(normalizeWorkflowSnapshot({ ...snapshot(), preview }).preview).toEqual({ code: 'OK', text: preview.text, dialogId: preview.dialogId, association: 'unpaired', evidence: 'owned_dialog_text' });
  expect(normalizeWorkflowSnapshot({ ...snapshot(), preview: { ...preview, text: 'X'.repeat(4001) } }).preview).toEqual({ code: 'TEXT_UNAVAILABLE' });
  expect(normalizeWorkflowSnapshot({ ...snapshot(), preview: { ...preview, text: 'bad\u0000value' } }).preview).toEqual({ code: 'TEXT_UNAVAILABLE' });
  expect(normalizeWorkflowSnapshot({ ...snapshot(), preview: { code: 'AMBIGUOUS_DIALOGS', text: 'DO NOT RETAIN' } }).preview).toEqual({ code: 'AMBIGUOUS_DIALOGS' });
  expect(normalizeWorkflowSnapshot({ ...snapshot(), preview: { code: 'FUTURE', text: 'DO NOT RETAIN' } }).preview).toEqual({ code: 'TEXT_UNAVAILABLE' });
});

it('preserves a new owned preview across read limits without duplicating it on order recovery', async () => {
  const { desktop, observer, records } = setup();
  const preview = { code: 'OK', dialogId: 'DIALOG:1', text: 'SYNTHETIC PREVIEW' };
  desktop.mockResolvedValue({ ok: false, code: 'READ_LIMIT', readPhase: 'field_traversal', preview, partial: true } as unknown as ReturnType<typeof snapshot>);
  await vi.advanceTimersByTimeAsync(500);
  expect(records[0]).toMatchObject({ kind: 'observation_unavailable', code: 'READ_LIMIT', readPhase: 'field_traversal',
    previewChanged: true, preview: { ...preview, association: 'unpaired' } });
  expect(records[0]).not.toHaveProperty('pon');
  observer.request(); await vi.advanceTimersByTimeAsync(1000);
  expect(records).toHaveLength(1);
  desktop.mockResolvedValue({ ...snapshot('DUMMY:2'), preview });
  observer.request(); await vi.advanceTimersByTimeAsync(1000);
  expect(records.at(-1)).toMatchObject({ pon: 'DUMMY:2', previewChanged: false });
  desktop.mockResolvedValue({ ...snapshot('DUMMY:2'), preview: { ...preview, text: 'UPDATED PREVIEW' } });
  observer.request(); await vi.advanceTimersByTimeAsync(1000);
  expect(records.at(-1)).toMatchObject({ previewChanged: true, preview: { text: 'UPDATED PREVIEW' } });
});


it('classifies owned blocking dialogs without leaking captions or body text, preserving legacy expanded preview', () => {
  for (const code of ['BLOCKING_ERROR_MODAL', 'DC_ORDER_CONFIRMATION_MODAL', 'ABORT_PROCESSING_MODAL', 'SESSION_TIMEOUT_MODAL', 'CONFIRMATION_MODAL', 'UNEXPECTED_OWNED_MODAL', 'EXPANDED_SIG_TEXT']) {
    const result = normalizeWorkflowSnapshot({ ...snapshot(), preview: { code, text: 'PRIVATE-CANARY', caption: 'PRIVATE-CANARY' } });
    expect(result.preview).toEqual({ code });
    expect(result.previewBlocked).toBe(true);
    expect(JSON.stringify(result)).not.toContain('PRIVATE-CANARY');
  }
  expect(normalizeWorkflowSnapshot({ ...snapshot(), preview: { code: 'NONE' } }).previewBlocked).toBe(false);
  expect(normalizeWorkflowSnapshot({ ...snapshot(), preview: { code: 'FUTURE' } })).toMatchObject({ preview: { code: 'TEXT_UNAVAILABLE' }, previewBlocked: true });
});
it('preserves read-only wizard pages, fixed labels and toggle states without treating a button as an action', () => {
  for (const view of ['patient_selection', 'facility_selection', 'admit_patient', 'order_selection', 'change_patient', 'generic_substitution', 'biosimilar_substitution', 'house_stock']) {
    expect(normalizeWorkflowSnapshot({ ...snapshot(), view }).view).toBe(view);
  }
  const result = normalizeWorkflowSnapshot({ ...snapshot(), view: 'work_queue', fields: { backButtonText: '_Process Request', nextButtonText: '_Refuse Request',
    cancelButtonText: '_Quit', backButtonEnabled: 'true', nextButtonEnabled: 'false', cancelButtonEnabled: 'true',
    profileOnly: 'On', writtenDrug: 'FIXTURE-A', selectedDrug: 'FIXTURE-B', ndc: 'FIXTURE-NDC' } });
  expect(result.fields).toMatchObject({ backButtonText: '_Process Request', nextButtonText: '_Refuse Request', nextButtonEnabled: 'false',
    profileOnly: 'On', writtenDrug: 'FIXTURE-A', selectedDrug: 'FIXTURE-B', ndc: 'FIXTURE-NDC' });
  expect(normalizeWorkflowSnapshot({ ...snapshot(), fields: { nextButtonText: 'PRIVATE-CANARY', nextButtonEnabled: 'PRIVATE-CANARY', profileOnly: 'PRIVATE-CANARY' } }).fields).toEqual({});
});


it('recognizes a documented denial selection without permitting a wizard action', () => {
  const result = normalizeWorkflowSnapshot({ ...snapshot(), view: 'work_queue', fields: {
    backButtonText: '_Process Denial', backButtonEnabled: 'true', nextButtonText: '_Refuse Request',
    nextButtonEnabled: 'false', cancelButtonText: '_Quit', cancelButtonEnabled: 'true' } });
  expect(result.fields.backButtonText).toBe('_Process Denial');
  expect(result).toMatchObject({ wizardButtonInversion: 'PROCESS_DENIAL', wizardNavigationBlocked: true });
});


it('normalizes only fixed work queue folder and message type enums, preserving absent scope', () => {
  const raw = { ...snapshot(), view: 'work_queue' };
  for (const workQueueFolder of ["All","Inbound","Refills","Change","Cancel","Processed","Problem","Pending","WaitingForClarification","unknown"]) expect(normalizeWorkflowSnapshot({ ...raw, workQueueFolder }).workQueueFolder).toBe(workQueueFolder);
  for (const workQueueMessageType of ["NewRx","RenewalRequest","ChangeRx","CancelRx","Denial","unknown"]) expect(normalizeWorkflowSnapshot({ ...raw, workQueueMessageType }).workQueueMessageType).toBe(workQueueMessageType);
  expect(normalizeWorkflowSnapshot(raw)).not.toHaveProperty('workQueueFolder');
  expect(normalizeWorkflowSnapshot(raw)).not.toHaveProperty('workQueueMessageType');
  const unknown = normalizeWorkflowSnapshot({ ...raw, workQueueFolder: 'PRIVATE-CANARY', workQueueMessageType: 'PRIVATE-CANARY', fields: { workQueueFolder: 'PRIVATE-CANARY' } });
  expect(unknown).toMatchObject({ workQueueFolder: 'unknown', workQueueMessageType: 'unknown', wizardNavigationBlocked: true });
  expect(JSON.stringify(unknown)).not.toContain('PRIVATE-CANARY');
  expect(normalizeWorkflowSnapshot({ ...raw, workQueueFolder: 'Inbound', unavailable: ['workQueueFolder'] }).workQueueFolder).toBe('unknown');
  expect(normalizeWorkflowSnapshot({ ...raw, unavailable: ['workQueueFolder'] }).workQueueFolder).toBe('unknown');
  expect(normalizeWorkflowSnapshot({ ...raw, unavailableReasons: { workQueueMessageType: 'TEXT_OR_LINEAGE_UNAVAILABLE' } }).workQueueMessageType).toBe('unknown');
  expect(normalizeWorkflowSnapshot({ ...raw, workQueueFolder: 'Inbound', fields: { workQueueFolder: 'Refills' } }).workQueueFolder).toBe('unknown');
  expect(normalizeWorkflowSnapshot({ ...raw, workQueueMessageType: 'Denial' })).toMatchObject({ wizardButtonInversion: 'PROCESS_DENIAL', wizardNavigationBlocked: true });
});

it('persists a queue folder/message-type transition with unchanged PON and fields', async () => {
  const { desktop, records, event } = setup();
  const queue = (workQueueFolder: string, workQueueMessageType: string) => ({
    ok: true, code: 'OK', pon: 'DUMMY:1', view: 'work_queue',
    fields: { draft_sig: '1T PO QD', message_sig: 'Take one tablet daily' }, unavailable: [], sigMode: 'order',
    workQueueFolder, workQueueMessageType,
  });
  desktop.mockResolvedValue(queue('Inbound', 'NewRx') as unknown as ReturnType<typeof snapshot>);
  await vi.advanceTimersByTimeAsync(500);
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({ kind: 'order_visible', workQueueFolder: 'Inbound', workQueueMessageType: 'NewRx' });
  desktop.mockResolvedValue(queue('Change', 'ChangeRx') as unknown as ReturnType<typeof snapshot>);
  event({ kind: 'changed' });
  await vi.advanceTimersByTimeAsync(1500);
  expect(records).toHaveLength(2);
  expect(records[1]).toMatchObject({ kind: 'queue_scope_changed', pon: 'DUMMY:1', workQueueFolder: 'Change', workQueueMessageType: 'ChangeRx', changed: [] });
});

it('keeps AppendDefaultButton recognizable while unknown controls collapse to button', async () => {
  expect(nativeObservationEvent({ kind: 'invoked', control: 'AppendDefaultButton' })).toMatchObject({ control: 'AppendDefaultButton' });
  expect(nativeObservationEvent({ kind: 'invoked', control: 'PRIVATE-CANARY' })).toMatchObject({ control: 'button' });
  const { records, event, observer } = setup();
  await vi.advanceTimersByTimeAsync(500);
  event({ kind: 'invoked', control: 'AppendDefaultButton' });
  await observer.drain();
  expect(records.at(-1)).toMatchObject({ kind: 'button_invoked', control: 'AppendDefaultButton', outcome: 'unverified' });
});

it('expedites the read on an invocation edge so a short-lived modal is captured while open', async () => {
  const { desktop, records, event } = setup();
  await vi.advanceTimersByTimeAsync(500);
  expect(desktop).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1500);
  desktop.mockResolvedValue({ ...snapshot(), preview: { code: 'BLOCKING_ERROR_MODAL' } } as unknown as ReturnType<typeof snapshot>);
  event({ kind: 'invoked', control: 'PreviewSigButton' });
  await vi.advanceTimersByTimeAsync(10);
  expect(desktop).toHaveBeenCalledTimes(2);
  expect(records.at(-1)).toMatchObject({ preview: { code: 'BLOCKING_ERROR_MODAL' }, previewBlocked: true });
});

it('normalizes active-path read-limit diagnostics and drops bogus reasons/counts', () => {
  const failed = normalizeWorkflowSnapshot({ ok: false, code: 'READ_LIMIT', partial: true, readPhase: 'field_traversal',
    limitedReason: 'siblings', visitedCount: 641, elapsedMs: 2990, preview: { code: 'BLOCKING_ERROR_MODAL' } });
  expect(failed).toMatchObject({ ok: false, code: 'READ_LIMIT', readPhase: 'field_traversal', limitedReason: 'siblings', visitedCount: 641, elapsedMs: 2990 });
  expect(failed.preview).toMatchObject({ code: 'BLOCKING_ERROR_MODAL' });
  const bogus = normalizeWorkflowSnapshot({ ok: false, code: 'READ_LIMIT', partial: true, limitedReason: 'PRIVATE-CANARY', visitedCount: -1, elapsedMs: 'PRIVATE' });
  expect(bogus).not.toHaveProperty('limitedReason');
  expect(bogus).not.toHaveProperty('visitedCount');
  expect(bogus).not.toHaveProperty('elapsedMs');
  const ok = normalizeWorkflowSnapshot({ ...snapshot(), visitedCount: 120, elapsedMs: 450 });
  expect(ok).toMatchObject({ visitedCount: 120, elapsedMs: 450 });
});

it('publishes owner-verified modal lifecycle edges immediately, category unknown, even with no snapshot', async () => {
  expect(nativeObservationEvent({ kind: 'modal_transition', phase: 'open' })).toMatchObject({ kind: 'modal_transition', phase: 'open' });
  expect(nativeObservationEvent({ kind: 'modal_transition', phase: 'PRIVATE-CANARY' })).toBeNull();
  const { desktop, records, event, observer } = setup();
  await vi.advanceTimersByTimeAsync(500);
  expect(desktop).toHaveBeenCalledTimes(1);
  event({ kind: 'modal_transition', phase: 'open' });
  event({ kind: 'modal_transition', phase: 'close' });
  await observer.drain();
  expect(records.at(-2)).toMatchObject({ kind: 'modal_transition', phase: 'open', category: 'unknown', evidence: 'owned_lifecycle', outcome: 'unverified', association: 'unpaired' });
  expect(records.at(-1)).toMatchObject({ kind: 'modal_transition', phase: 'close', category: 'unknown' });
});

it('marks identity loss/restoration explicitly instead of false order_changed transitions (Kimi K-LIFE #1)', async () => {
  const { desktop, records, event } = setup();
  await vi.advanceTimersByTimeAsync(500);
  expect(records.at(-1)).toMatchObject({ kind: 'order_visible', pon: 'DUMMY:1' });
  desktop.mockResolvedValue(snapshot(''));
  event({ kind: 'changed' });
  await vi.advanceTimersByTimeAsync(1500);
  expect(records.at(-1)).toMatchObject({ kind: 'identity_unavailable', pon: null, association: 'unpaired' });
  desktop.mockResolvedValue(snapshot('DUMMY:1'));
  event({ kind: 'changed' });
  await vi.advanceTimersByTimeAsync(1500);
  expect(records.at(-1)).toMatchObject({ kind: 'identity_restored', pon: 'DUMMY:1' });
  expect(records.some(row => row.kind === 'order_changed')).toBe(false);
});

it.each(['DUMMY:1', 'DUMMY:2'])('rejects old events and pending reads when a replacement opens %s', async pon => {
  const listeners: Array<(event: unknown) => void> = [];
  const close = vi.fn();
  const { desktop, observer, records } = setup({
    subscribeNative: async (_: unknown, emit: (event: unknown) => void) => { listeners.push(emit); return close; },
  });
  await vi.advanceTimersByTimeAsync(500);
  let finish!: (data: ReturnType<typeof snapshot>) => void;
  desktop.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  observer.request();
  await vi.advanceTimersByTimeAsync(1000);
  desktop.observationBinding.mockReturnValue({ pid: 123, started: '1', id: 'replacement', handle: 789 });
  desktop.mockResolvedValue(snapshot(pon));
  // The old sidecar can deliver events before the next fallback refresh.
  listeners[0]({ kind: 'invoked', control: 'save' });
  listeners[0]({ kind: 'modal_transition', phase: 'open' });
  finish(snapshot('DUMMY:STALE'));
  await vi.advanceTimersByTimeAsync(5500);
  expect(records.map(row => [row.kind, row.pon])).toEqual([['order_visible', 'DUMMY:1'], ['order_visible', pon]]);
  expect(close).toHaveBeenCalledTimes(1);
  listeners[0]({ kind: 'invoked', control: 'save' });
  listeners[1]({ kind: 'invoked', control: 'NextButton' });
  await observer.drain();
  expect(records.filter(row => row.kind === 'button_invoked').map(row => row.control)).toEqual(['NextButton']);
});

it('keeps an unavailable interval when the same E-Rx reopens unchanged', async () => {
  const { desktop, observer, records } = setup();
  await vi.advanceTimersByTimeAsync(500);
  desktop.mockResolvedValueOnce({ ok: false, code: 'WINDOW_UNAVAILABLE' } as ReturnType<typeof snapshot>);
  observer.request();
  await vi.advanceTimersByTimeAsync(1000);
  observer.request();
  await vi.advanceTimersByTimeAsync(1000);
  expect(records.map(row => row.kind)).toEqual(['order_visible', 'observation_unavailable', 'order_visible']);
  expect(records[1]).toMatchObject({ code: 'WINDOW_UNAVAILABLE', outcome: 'unverified' });
  expect(records[1]).not.toHaveProperty('pon');
  expect(records[2]).toMatchObject({ pon: 'DUMMY:1', outcome: 'unverified' });
});

it.each(['resolve', 'reject'])('ignores the first read after a fast A-B-A selection even on %s', async outcome => {
  let finish!: () => void;
  const { desktop, observer, records, close } = setup();
  const original = desktop.observationBinding();
  desktop.mockImplementationOnce(() => new Promise((resolve, reject) => {
    finish = () => outcome === 'resolve' ? resolve(snapshot('DUMMY:OLD')) : reject(new Error('old provider'));
  }));
  await vi.advanceTimersByTimeAsync(500);
  expect(observer.refreshSelection()).toBe(false);
  desktop.observationBinding.mockReturnValue({ ...original, handle: 789 });
  observer.refreshSelection();
  desktop.observationBinding.mockReturnValue(original);
  observer.refreshSelection();
  finish();
  await vi.advanceTimersByTimeAsync(1000);
  expect(close).toHaveBeenCalledTimes(2);
  expect(records.map(row => row.pon)).toEqual(['DUMMY:1']);
  expect(observer.updates().status).toBe('OBSERVING');
});

// FullAuto recovery LJ-05/06. Both sessions intentionally use the same window.
it.each(['frame', 'gap'])('does not let a retired %s write or finish stop its replacement', async mode => {
  let release!: (saved: boolean) => void;
  const pending = new Promise<boolean>(resolve => { release = resolve; });
  const saved: string[] = [];
  const { observer, event } = setup({ onRecord: async (frame: Frame, id: string) => {
    if (id === 'session-1' && (mode === 'frame' || frame.kind === 'observation_gap')) return pending;
    saved.push(id);
    return true;
  } });
  await vi.advanceTimersByTimeAsync(500);
  if (mode === 'gap') {
    for (let i = 0; i < 105; i++) event({ kind: 'invoked', control: 'button' });
    await vi.advanceTimersByTimeAsync(0);
    expect(observer.updates().dropped).toBe(5);
  }
  const finishing = observer.finish();
  observer.start('session-2');
  await vi.advanceTimersByTimeAsync(500);
  release(false);
  await finishing;
  await observer.drain();
  expect(observer.updates()).toMatchObject({ active: true, sessionId: 'session-2', dropped: 0 });
  expect(saved.at(-1)).toBe('session-2');
  expect(observer.updates().frames).toMatchObject([{ sessionId: 'session-2', id: 1 }]);
});

it('reports unpersisted overflow on a forced stop with writes still pending', async () => {
  const { observer, event } = setup();
  await vi.advanceTimersByTimeAsync(500);
  for (let i = 0; i < 107; i++) event({ kind: 'invoked', control: 'button' });
  observer.stop();
  await observer.drain();
  expect(observer.updates()).toMatchObject({ active: false, dropped: 7, unreportedDrops: 7, status: 'UNSAVED_GAP' });
});
