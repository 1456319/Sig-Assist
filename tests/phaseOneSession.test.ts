// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createDesktopSession } from '../scripts/framework-desktop.mjs';

const entryWindow = { pid: 42, id: 'root', handle: 151, started: 'start' };
const queueBinding = { pon: 'SYN-1', messageId: 'SYN-A', sender: 'SYN-B', facility: 'SITE' };
const detect = { ok: true, entryWindow, queueBinding, pon: queueBinding.pon, pons: [queueBinding.pon] };
const arm = { processOnce: true, autoWindow: true };
const body = { ...queueBinding, eligibleNewRx: true, receipt: 'query', identity: { advancementHelperId: 'artifact' } };
const success = { ok: true, attempted: true, verified: true, page: 'patient_selection' };
function harness(outcome: () => Promise<unknown> = async () => success) {
  let now = 0;
  const run = vi.fn(async ({ action }: { action: string }) => action === 'process-request' ? outcome() : detect);
  const desktop = createDesktopSession({ run, now: () => now });
  const advance = (token: string, changes = {}, allowed = true) =>
    desktop('process-request', { ...body, token, ...changes }, async () => allowed);
  return { desktop, run, advance, expire: () => { now = 60000; } };
}

describe('one foreground queue transition', () => {
  it('never arms passive selection or a legacy checkbox request and ignores client handles', async () => {
    const { desktop, run } = harness();
    const passive = await desktop('detect', { ...arm, chooseWindow: true });
    expect(passive.queueReady).toBeUndefined();
    expect(desktop.noteQuery(passive.token, body.pon, 'invalid')).toBeUndefined();
    await desktop('detect', { ...arm, entryWindow: { pid: 999 } });
    expect(run.mock.calls[1][0]).toEqual({ action: 'queue-window', positionReview: false, entryWindow });
  });
  it('uses the server binding exactly once, ignores supplied UI controls and never returns selectors', async () => {
    const { desktop, run, advance } = harness();
    const initial = await desktop('detect', arm);
    expect(initial.queueReady).toBe(true);
    expect(initial.queueBinding).toBeUndefined();
    expect(run.mock.calls[0][0]).toEqual({ action: 'queue-window', positionReview: false });
    expect(desktop.noteQuery(initial.token, body.pon, 'query')).toBe('query');
    expect(await advance(initial.token, { entryWindow: { pid: 9 }, button: 'NextButton' })).toMatchObject(success);
    expect(run.mock.calls[1][0]).toEqual({ action: 'process-request', queueBinding, entryWindow, helperId: 'artifact' });
    expect((await advance(initial.token)).attempted).toBe(false);
    expect(run).toHaveBeenCalledTimes(2);
  });
  it.each(['source_matched', 'page_only', 'PRIVATE-CANARY', undefined])('limits destination evidence to confirmed source matches or page only (%s)', async evidence => {
    const { desktop, advance } = harness(async () => ({ ...success, destinationEvidence: evidence, fields: { drug: 'PRIVATE-CANARY' } }));
    const { token } = await desktop('detect', arm);
    desktop.noteQuery(token, body.pon, 'query');
    const result = await advance(token);
    expect(result.destinationEvidence).toBe(evidence === 'source_matched' ? evidence : 'page_only');
    expect(JSON.stringify(result)).not.toContain('PRIVATE-CANARY');
  });
  it.each(['matched', 'page only', 'other window', 'other page'])('issues a separate unarmed Directions binding only for a stable source (%s)', async mode => {
    const sig = { pid: entryWindow.pid, window: entryWindow.id, handle: mode === 'other window' ? 77 : entryWindow.handle,
      started: entryWindow.started, manual: false, label: 'SIG', value: 'SYN', id: 'private-editor' };
    const { desktop, advance, run } = harness(async () => ({ ...success, page: mode === 'other page' ? 'patient_orders' : 'directions',
      destinationEvidence: mode === 'page only' ? 'page_only' : 'source_matched',
      destinationPage: 'private-page', destinationGrid: 'private-grid', fields: { sig, unsafe: sig } }));
    const { token } = await desktop('detect', arm);
    desktop.noteQuery(token, body.pon, 'query');
    const result = await advance(token);
    expect(JSON.stringify(result)).not.toContain('private-');
    expect(run).toHaveBeenCalledTimes(2);
    if (mode !== 'matched') { expect(result.next).toBeUndefined(); return; }
    expect(result.next.token).not.toBe(token);
    expect(result.next.fields).toEqual({ sig: { label: 'SIG', currentValue: 'SYN' } });
    expect(desktop.noteQuery(result.next.token, body.pon, 'another')).toBeUndefined();
    expect((await advance(token)).attempted).toBe(false);
    await desktop('send', { token: result.next.token, approved: true, matched: true, field: 'sig', value: 'REVIEWED', pon: body.pon });
    expect(run.mock.calls[2][0]).toMatchObject({ action: 'send', expected: { phaseOneSource: queueBinding, fields: { sig } } });
  });
  it.each(['plain','expired','no-query','other-query','other-message','other-sender','other-site','identity','stale','other-pon','unapproved'])('holds %s', async kind => {
    const { desktop, run, advance, expire } = harness();
    const { token } = await desktop('detect', kind === 'plain' ? {} : arm);
    if (kind !== 'no-query') desktop.noteQuery(token, kind === 'other-query' ? 'SYN-10' : body.pon, 'query');
    if (kind === 'expired') expire();
    if (kind === 'stale') await desktop('detect', arm);
    const result = await advance(token, {
      pon: kind === 'other-pon' ? 'SYN-10' : body.pon,
      messageId: kind === 'other-message' ? 'SYN-C' : body.messageId,
      sender: kind === 'other-sender' ? 'SYN-C' : body.sender,
      facility: kind === 'other-site' ? 'OTHER' : body.facility,
      eligibleNewRx: kind !== 'unapproved',
    }, kind !== 'identity');
    expect(result).toMatchObject({ ok: false, attempted: false });
    expect(run.mock.calls.some(([request]) => request.action === 'process-request')).toBe(false);
  });
  it.each(['timeout','unknown','no-verification'])('never retries after %s', async mode => {
    const { desktop, run, advance } = harness(async () => {
      if (mode === 'timeout') throw Error('provider failure');
      return { ...success, page: mode === 'unknown' ? 'work_queue' : success.page, verified: mode !== 'no-verification' };
    });
    const { token } = await desktop('detect', arm);
    desktop.noteQuery(token, body.pon, 'query');
    expect(await advance(token)).toMatchObject({ uncertain: true, ok: false });
    expect((await advance(token)).attempted).toBe(false);
    expect(run).toHaveBeenCalledTimes(2);
  });
});

it('consumes a Process Request rejected while DocuTrack is busy', async () => {
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const run = vi.fn(async ({ action }: { action: string }) => {
    if (action === 'docutrack') await gate;
    return action === 'process-request' ? success : detect;
  });
  const desktop = createDesktopSession({ run });
  const { token } = await desktop('detect', arm);
  desktop.noteQuery(token, body.pon, 'query');
  const scan = desktop('docutrack');
  const send = () => desktop('process-request', { ...body, token }, async () => true);
  const busy = await send();
  finish();
  await scan;
  expect(busy.code).toBe('BUSY');
  expect((await send()).attempted).toBe(false);
  expect(run.mock.calls.some(([request]) => request.action === 'process-request')).toBe(false);
});

it('reports only fixed warning categories on a held automatic scan and creates no receipt', async () => {
  for (const warning of ['HL7_WARNING', 'NESTED_WINDOW', 'EPCS_WARNING', 'DIALOG', 'CHECK_FAILED', 'untrusted value']) {
    const desktop = createDesktopSession({ run: async () => ({ ...detect, queueBinding: undefined, queueHold: 'QUEUE_WARNING', queueWarning: warning }) });
    const result = await desktop('detect', arm);
    expect(result.queueReady).toBe(false);
    expect(result.queueWarning).toBe(warning === 'untrusted value' ? undefined : warning);
    expect(desktop.noteQuery(result.token, body.pon, 'receipt')).toBeUndefined();
    expect((await desktop('detect', {})).queueWarning).toBeUndefined();
  }
});

describe('Phase 1 recheck details', () => {
  it.each([
    [{ pon: 'other' }, 'PON'], [{ messageId: 'other' }, 'MESSAGE'], [{ sender: 'other' }, 'SENDER'],
    [{ facility: 'other' }, 'FACILITY'], [{ facility: '  ' }, 'FACILITY'], [{ receipt: 'other' }, 'RECEIPT'],
  ])('holds on %o and consumes the selection before any native action', async (changes, reason) => {
    const { desktop, run, advance } = harness();
    const { token } = await desktop('detect', arm);
    desktop.noteQuery(token, body.pon, 'query');
    expect(await advance(token, changes)).toMatchObject({ attempted: false, code: 'QUEUE_CHANGED', queueCheck: reason });
    expect(await advance(token)).toMatchObject({ attempted: false, queueCheck: 'SESSION' });
    expect(run).toHaveBeenCalledTimes(1);
  });
  it.each(['ROW_LOOKUP', 'FINAL_WARNING', 'private-error', '__proto__'])('filters native %s before responding', async queueCheck => {
    const { desktop, advance } = harness(async () => ({ ok: false, attempted: false, queueCheck,
      queueRow: 'MESSAGE', visibleIdentity: 'ALL_MATCH', message: 'private-error', value: 'private-error' }));
    const { token } = await desktop('detect', arm);
    desktop.noteQuery(token, body.pon, 'query');
    const result = await advance(token);
    expect(result).toEqual({ ok: false, attempted: false, code: 'QUEUE_CHANGED',
      ...(queueCheck === 'ROW_LOOKUP' ? { queueCheck, queueRow: 'MESSAGE', visibleIdentity: 'ALL_MATCH' }
        : queueCheck === 'FINAL_WARNING' ? { queueCheck, visibleIdentity: 'ALL_MATCH' } : {}) });
  });
  it('keeps timeouts and uncertain responses out of the confirmed no-click path', async () => {
    const { desktop, advance } = harness(async () => ({ ok: false, attempted: false, uncertain: true, queueCheck: 'ROW_READ' }));
    const { token } = await desktop('detect', arm);
    desktop.noteQuery(token, body.pon, 'query');
    expect(await advance(token)).toEqual({ ok: false, attempted: true, uncertain: true, code: 'CHECK_FRAMEWORK' });
  });
});
