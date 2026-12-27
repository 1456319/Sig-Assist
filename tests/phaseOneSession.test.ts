// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createDesktopSession } from '../scripts/framework-desktop.mjs';

const entryWindow = { pid: 42, id: 'root', handle: 151, started: 'start' };
const queueBinding = { pon: 'SYN-1', messageId: 'SYN-A', sender: 'SYN-B', facility: 'SITE' };
const detect = { ok: true, entryWindow, queueBinding, pon: queueBinding.pon, pons: [queueBinding.pon] };
const arm = { processOnce: true, chooseWindow: true };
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
  it('uses the server binding exactly once, ignores supplied UI controls and never returns selectors', async () => {
    const { desktop, run, advance } = harness();
    const initial = await desktop('detect', arm);
    expect(initial.queueReady).toBe(true);
    expect(initial.queueBinding).toBeUndefined();
    expect(run.mock.calls[0][0]).toEqual({ action: 'window', armQueue: true, positionReview: false });
    expect(desktop.noteQuery(initial.token, body.pon, 'query')).toBe('query');
    expect(await advance(initial.token, { entryWindow: { pid: 9 }, button: 'NextButton' })).toMatchObject(success);
    expect(run.mock.calls[1][0]).toEqual({ action: 'process-request', queueBinding, entryWindow, helperId: 'artifact' });
    expect((await advance(initial.token)).attempted).toBe(false);
    expect(run).toHaveBeenCalledTimes(2);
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
