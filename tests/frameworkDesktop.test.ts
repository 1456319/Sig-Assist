// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { probeAdvancementIdentity } from '../src/lib/frameworkDesktop';
// @ts-expect-error Native Node module is deliberately dependency-free.
import { createDesktopSession, executeDesktopHelper, runDesktopHelper, createHelperArtifactPin, runPinnedFixtureCapture, normalizeFocusSeedStatus } from '../scripts/framework-desktop.mjs';

const detection = () => ({ ok: true, pon: 'SYNTHETIC-PON', pons: ['SYNTHETIC-PON'], fields: { sig: { id: 'edit-1', value: 'OLD', label: 'SIG' }, times: { id: 'edit-2', value: '0800', label: 'Administration times' } }, binding: { pid: 7, started: '123', window: 'window-1', pon: 'SYNTHETIC-PON' } });
describe('synthetic capture artifact pin', () => {
  it('uses full SHA-256 build fingerprints in both the Vite define and recorded portable manifest', () => {
    const manifest = JSON.parse(readFileSync(new URL('../windows-demo/BUILD.json', import.meta.url), 'utf8'));
    expect(manifest.buildId).toMatch(/^[a-f0-9]{64}$/i);
    expect(__SIG_ASSIST_BUILD__).toMatch(/^[a-f0-9]{64}$/i);
  });
  it('pins the first full digest and rejects missing or swapped executable fingerprints', () => {
    const pin = createHelperArtifactPin();
    const a = 'a'.repeat(64), b = 'b'.repeat(64);
    expect(pin('unavailable')).toBeNull();
    expect(pin(a)).toBe(a);
    expect(pin(b)).toBeNull();
    expect(pin(a)).toBe(a);
  });
  it('never dispatches a mismatched helper and discards output if the digest changes during capture', async () => {
    const a = 'a'.repeat(64), b = 'b'.repeat(64);
    const execute = vi.fn(async () => ({ ok: true, png: 'synthetic' }));
    expect(await runPinnedFixtureCapture({ expected: a, readDigest: async () => b, execute })).toBeNull();
    expect(execute).not.toHaveBeenCalled();
    const readDigest = vi.fn().mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    expect(await runPinnedFixtureCapture({ expected: a, readDigest, execute })).toBeNull();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(await runPinnedFixtureCapture({ expected: a, readDigest: async () => a, execute })).toEqual({ ok: true, png: 'synthetic' });
  });
});
describe('focus seed diagnostics', () => {
  it('retains only four fixed focus seed statuses and preserves legacy output', async () => {
    for (const focusSeedStatus of ['seeded','outside_window','budget_expired','unavailable']) {
      const observed = { ok: true, code: 'OK', controls: [], focusSeedStatus };
      expect(normalizeFocusSeedStatus(observed)).toEqual(observed);
      expect(await runDesktopHelper({ action: 'observe' }, { getExecutable: async () => 'synthetic-helper', execute: async () => JSON.stringify(observed) })).toEqual(observed);
    }
    const observed = { ok: true, code: 'OK', controls: [] };
    expect(normalizeFocusSeedStatus(observed)).toEqual(observed);
    expect(normalizeFocusSeedStatus({ ...observed, focusSeedStatus: 'PRIVATE-CANARY' })).toEqual(observed);
    expect(await runDesktopHelper({ action: 'observe' }, { getExecutable: async () => 'synthetic-helper', execute: async () => JSON.stringify({ ...observed, focusSeedStatus: 'PRIVATE-CANARY' }) })).toEqual(observed);
  });
});
describe('desktop helper failure origins', () => {
  it('classifies process timeouts, nonzero exits and startup errors before observation redaction', async () => {
    await expect(executeDesktopHelper(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], '', 25)).rejects.toMatchObject({ failureReason: 'HELPER_TIMEOUT', helperDurationMs: expect.any(Number) });
    await expect(executeDesktopHelper(process.execPath, ['-e', 'process.stderr.write("PRIVATE-NAME PRIVATE-PON"); process.exit(7)'], '')).rejects.toMatchObject({ failureReason: 'HELPER_PROCESS_EXIT', helperDurationMs: expect.any(Number) });
    await expect(executeDesktopHelper('SYNTHETIC-HELPER-DOES-NOT-EXIST', [], '')).rejects.toMatchObject({ failureReason: 'HELPER_STARTUP_FAILED', helperDurationMs: expect.any(Number) });
  });
  it.each(['PRIVATE-NAME: not JSON', 'null', '[]', '{}'])('reports invalid helper output without retaining its contents: %s', async output => {
    const run = (input: { action: string }) => runDesktopHelper(input, { getExecutable: async () => 'synthetic-helper', execute: async () => output });
    await expect(run({ action: 'observe' })).rejects.toMatchObject({ message: 'Desktop helper returned invalid output.', failureReason: 'INVALID_OUTPUT', helperDurationMs: expect.any(Number) });
    const entryWindow = { pid: 41, started: '111', id: 'root-a', handle: 401, title: 'Entry' };
    const desktop = createDesktopSession({ run: (input: { action: string }) => input.action === 'observe' ? run(input) : Promise.resolve({ ...detection(), entryWindow }) });
    await desktop('detect');
    const failed = await desktop('observe');
    expect(failed).toEqual({ ok: false, code: 'OBSERVATION_FAILED', failureReason: 'INVALID_OUTPUT', helperDurationMs: expect.any(Number) });
    expect(JSON.stringify(failed)).not.toContain('PRIVATE');
    expect(await desktop('detect')).toMatchObject({ ok: true });
  });
  it('marks helper preparation failures without using arbitrary process codes and preserves successful output', async () => {
    await expect(runDesktopHelper({ action: 'observe' }, { getExecutable: async () => { throw Object.assign(new Error('PRIVATE-PATH'), { code: 'PRIVATE-CODE' }); } })).rejects.toMatchObject({ failureReason: 'HELPER_STARTUP_FAILED', helperDurationMs: expect.any(Number) });
    const observed = { ok: true, code: 'OK', controls: [], elapsedMs: 19 };
    expect(await runDesktopHelper({ action: 'observe' }, { getExecutable: async () => 'synthetic-helper', execute: async () => JSON.stringify(observed) })).toEqual(observed);
  });
});
describe('Framework desktop transfer binding', () => {
  it.each(['HELPER_TIMEOUT', 'INVALID_OUTPUT', 'HELPER_PROCESS_EXIT', 'HELPER_STARTUP_FAILED', 'UNKNOWN_FAILURE'])('records only typed observer failure metadata and releases the lock after %s', async failureReason => {
    const entryWindow = { pid: 41, started: '111', id: 'root-a', handle: 401, title: 'Entry' };
    const run = vi.fn().mockResolvedValueOnce({ ...detection(), entryWindow })
      .mockRejectedValueOnce(Object.assign(new Error('PRIVATE-NAME PRIVATE-PON'), { failureReason, helperDurationMs: 8001.4, stdout: 'PRIVATE-XML', stderr: 'PRIVATE-PATH', code: 'PRIVATE-CODE' }))
      .mockResolvedValueOnce({ ...detection(), entryWindow });
    const desktop = createDesktopSession({ run }); await desktop('detect');
    expect(await desktop('observe', { key: 'session-key' })).toEqual({ ok: false, code: 'OBSERVATION_FAILED', failureReason, helperDurationMs: 8001 });
    expect(await desktop('detect')).toMatchObject({ ok: true, pon: 'SYNTHETIC-PON' });
  });
  it('does not classify observer failures from arbitrary error messages or codes', async () => {
    const entryWindow = { pid: 41, started: '111', id: 'root-a', handle: 401, title: 'Entry' };
    const desktop = createDesktopSession({ run: vi.fn().mockResolvedValueOnce({ ...detection(), entryWindow })
      .mockRejectedValueOnce(Object.assign(new Error('timeout PRIVATE-NAME'), { code: 'ETIMEDOUT', failureReason: 'PRIVATE-PON', helperDurationMs: Number.POSITIVE_INFINITY })) });
    await desktop('detect');
    expect(await desktop('observe')).toEqual({ ok: false, code: 'OBSERVATION_FAILED', failureReason: 'UNKNOWN_FAILURE' });
  });
  it('bounds available helper duration without changing the failure classification', async () => {
    const entryWindow = { pid: 41, started: '111', id: 'root-a', handle: 401, title: 'Entry' };
    const desktop = createDesktopSession({ run: vi.fn().mockResolvedValueOnce({ ...detection(), entryWindow })
      .mockRejectedValueOnce({ failureReason: 'HELPER_TIMEOUT', helperDurationMs: 99999999 }) });
    await desktop('detect');
    expect(await desktop('observe')).toEqual({ ok: false, code: 'OBSERVATION_FAILED', failureReason: 'HELPER_TIMEOUT', helperDurationMs: 60000 });
  });
  it('keeps unselected and busy observer statuses distinct from helper failures', async () => {
    let finish: (value: unknown) => void = () => {};
    const run = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    const desktop = createDesktopSession({ run });
    expect(await desktop('observe')).toEqual({ ok: false, code: 'SELECTION_REQUIRED' });
    const detected = desktop('detect');
    expect(await desktop('observe')).toMatchObject({ ok: false, code: 'BUSY' });
    finish(detection()); expect(await detected).toMatchObject({ ok: true });
  });
  it('owns passive scan rotation on the connector and resets it only for a different selected window', async () => {
    let entryWindow = { pid: 41, started: '111', id: 'root-a', handle: 401, title: 'Entry' };
    const run = vi.fn(async input => input.action === 'observe'
      ? { ok: true, code: 'OK', controls: [], scanOffset: input.scanOffset }
      : { ...detection(), entryWindow });
    const desktop = createDesktopSession({ run });
    await desktop('detect');
    await desktop('observe', { key: 'session-key', scanOffset: 1599, entryWindow: { pid: 99 } });
    expect(run).toHaveBeenLastCalledWith({ action: 'observe', key: 'session-key', entryWindow, scanOffset: 0 });
    await desktop('observe', { key: 'session-key', scanOffset: -1 });
    expect(run).toHaveBeenLastCalledWith({ action: 'observe', key: 'session-key', entryWindow, scanOffset: 173 });
    await desktop('detect'); await desktop('observe', { key: 'session-key' });
    expect(run).toHaveBeenLastCalledWith({ action: 'observe', key: 'session-key', entryWindow, scanOffset: 346 });
    entryWindow = { pid: 42, started: '222', id: 'root-b', handle: 402, title: 'Other entry' };
    await desktop('detect', { chooseWindow: true }); await desktop('observe', { key: 'session-key' });
    expect(run).toHaveBeenLastCalledWith({ action: 'observe', key: 'session-key', entryWindow, scanOffset: 0 });
  });
  it('waits for an in-flight passive snapshot instead of rejecting an approved transfer as busy', async () => {
    let finish: (value: unknown) => void = () => {};
    const entryWindow = { pid: 41, started: '111', id: 'root-a', handle: 401, title: 'Entry' };
    const run = vi.fn(async input => {
      if (input.action === 'observe') return await new Promise(resolve => { finish = resolve; });
      if (input.action === 'send') return { ok: true, verified: true, detected: { ...detection(), entryWindow } };
      return { ...detection(), entryWindow };
    });
    const desktop = createDesktopSession({ run }); const found = await desktop('detect');
    const observed = desktop('observe', { key: 'private-session-key' });
    const sent = desktop('send', { token: found.token, pon: found.pon, field: 'sig', value: 'APPROVED', matched: true, approved: true });
    expect(run).toHaveBeenCalledTimes(2);
    finish({ ok: true, code: 'OK', controls: [] }); await observed;
    expect(await sent).toMatchObject({ ok: true, verified: true });
    expect(run).toHaveBeenCalledTimes(3);
  });
  it('remembers the entry window beyond field-token expiry and ignores client-supplied selectors', async () => {
    let time = 0;
    const entry = { pid: 41, started: '111', id: 'root-a', handle: 401, title: 'Framework entry' };
    const run = vi.fn().mockResolvedValue({ ...detection(), entryWindow: entry, scanMode: 'remembered-entry' });
    const desktop = createDesktopSession({ run, now: () => time });
    const first = await desktop('detect');
    expect(first.entryWindow).toEqual({ pid: 41, title: 'Framework entry' });
    time = 600000;
    await desktop('detect', { entryWindow: { pid: 99, handle: 999 } });
    expect(run).toHaveBeenLastCalledWith({ action: 'detect', positionReview: false, entryWindow: entry });
    await desktop('inspect'); expect(run).toHaveBeenLastCalledWith({ action: 'inspect', entryWindow: entry });
  });
  it('keeps a missing window selected until an explicit successful window choice', async () => {
    const entry = { pid: 41, started: '111', id: 'root-a', handle: 401, title: 'Framework entry' };
    const other = { pid: 42, started: '222', id: 'root-b', handle: 402, title: 'New entry' };
    const run = vi.fn().mockResolvedValueOnce({ ...detection(), entryWindow: entry })
      .mockResolvedValueOnce({ ok: false, windowSelectionRequired: true, error: 'Entry window closed' })
      .mockResolvedValueOnce({ ok: false, error: 'No Framework window chosen' })
      .mockResolvedValueOnce({ ...detection(), entryWindow: entry })
      .mockResolvedValueOnce({ ...detection(), entryWindow: other }).mockResolvedValue({ ...detection(), entryWindow: other });
    const desktop = createDesktopSession({ run });
    await desktop('detect');
    expect(await desktop('detect')).toMatchObject({ ok: false, windowSelectionRequired: true });
    await desktop('detect', { chooseWindow: true });
    expect(run).toHaveBeenLastCalledWith({ action: 'window', positionReview: false });
    await desktop('detect'); expect(run).toHaveBeenLastCalledWith({ action: 'detect', positionReview: false, entryWindow: entry });
    const changed = await desktop('detect', { chooseWindow: true });
    expect(changed.entryWindow).toEqual({ pid: 42, title: 'New entry' });
    await desktop('detect'); expect(run).toHaveBeenLastCalledWith({ action: 'detect', positionReview: false, entryWindow: other });
  });
  it('allows an explicitly chosen send destination without changing the remembered entry window', async () => {
    const entry = { pid: 41, started: '111', id: 'root-a', handle: 401, title: 'Entry' };
    const other = { pid: 42, started: '222', id: 'root-b', handle: 402, title: 'Destination' };
    const run = vi.fn().mockResolvedValueOnce({ ...detection(), entryWindow: entry })
      .mockResolvedValueOnce({ ...detection(), entryWindow: other }).mockResolvedValue({ ...detection(), entryWindow: entry });
    const desktop = createDesktopSession({ run });
    await desktop('detect'); await desktop('target', { field: 'sig' }); await desktop('detect');
    expect(run).toHaveBeenLastCalledWith({ action: 'detect', positionReview: false, entryWindow: entry });
  });
  it('uses PON-only detection by default and positions the review section only when requested', async () => {
    const run = vi.fn().mockResolvedValue({ ...detection(), viewportStatus: 'Framework details left at RxFill Indicator / All Fill Statuses.' });
    const desktop = createDesktopSession({ run });
    await desktop('detect');
    expect(run).toHaveBeenLastCalledWith({ action: 'detect', positionReview: false });
    expect(await desktop('detect', { positionReview: true })).toMatchObject({ viewportStatus: expect.stringContaining('RxFill Indicator') });
    expect(run).toHaveBeenLastCalledWith({ action: 'detect', positionReview: true });
  });
  it('preserves multiple-instance detection status across the bridge', async () => {
    const desktop = createDesktopSession({ run: vi.fn().mockResolvedValue({ ...detection(), instances: 5, openErxWindows: 1 }) });
    expect(await desktop('detect')).toMatchObject({ instances: 5, openErxWindows: 1, pon: 'SYNTHETIC-PON' });
  });
  it('keeps selectors on the server and consumes an approved matched binding once', async () => {
    const run = vi.fn().mockResolvedValueOnce(detection()).mockResolvedValueOnce({ ok: true, verified: true, detected: detection() });
    const desktop = createDesktopSession({ run });
    const found = await desktop('detect');
    expect(found).toMatchObject({ pon: 'SYNTHETIC-PON', fields: { sig: { currentValue: 'OLD' } } });
    expect(found.binding).toBeUndefined(); expect(found.fields.sig.id).toBeUndefined();
    const body = { token: found.token, pon: found.pon, field: 'sig', value: 'REVIEWED', approved: true, matched: true, expected: { pid: 9000 } };
    expect(await desktop('send', body)).toMatchObject({ ok: true, verified: true });
    expect(run.mock.calls[1][0]).toMatchObject({ expected: detection(), pon: found.pon, value: 'REVIEWED', field: 'sig' });
    expect(await desktop('send', body)).toMatchObject({ ok: false });
    expect(run).toHaveBeenCalledTimes(2);
  });
  it.each([
    { approved: false }, { matched: false }, { pon: '' }, { field: 'other' }, { value: '' },
  ])('rejects invalid approval, identity, field or text: %j', async override => {
    const run = vi.fn().mockResolvedValue(detection()); const desktop = createDesktopSession({ run });
    const found = await desktop('detect');
    expect(await desktop('send', { token: found.token, pon: found.pon, approved: true, matched: true, field: 'sig', value: 'TEST', ...override })).toMatchObject({ ok: false });
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('expires bindings, invalidates them on a fresh detection and refuses absent targets', async () => {
    let time = 0; const run = vi.fn().mockResolvedValue(detection()); const desktop = createDesktopSession({ run, now: () => time });
    const first = await desktop('detect'); time = 300001;
    const body = { pon: first.pon, approved: true, matched: true, field: 'sig', value: 'TEST' };
    expect(await desktop('send', { ...body, token: first.token })).toMatchObject({ ok: false });
    const second = await desktop('detect'); await desktop('detect');
    expect(await desktop('send', { ...body, token: second.token })).toMatchObject({ ok: false });
    run.mockResolvedValueOnce({ ...detection(), fields: {} });
    const missing = await desktop('detect');
    expect(await desktop('send', { ...body, token: missing.token })).toMatchObject({ ok: false });
    expect(run.mock.calls.every(([arg]) => arg.action === 'detect')).toBe(true);
  });
  it.each([
    { pon: null, pons: [] },
    { pon: null, pons: ['PON-A', 'PON-B'] },
    { pon: 'PON-A', pons: ['PON-A'] },
  ])('keeps Send unavailable without one exact detected PON: %j', async identity => {
    const run = vi.fn().mockResolvedValueOnce({ ...detection(), ...identity });
    const desktop = createDesktopSession({ run });
    const found = await desktop('detect');
    const result = await desktop('send', { token: found.token, pon: 'PON-B', approved: true, matched: true, field: 'sig', value: 'REVIEWED' });
    expect(result).toMatchObject({ ok: false, uncertain: false, error: expect.stringMatching(/exact Framework PON/) });
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('withholds follow-on binding when the post-write PON changes', async () => {
    const run = vi.fn().mockResolvedValueOnce(detection())
      .mockResolvedValueOnce({ ok: true, verified: true, detected: { ...detection(), pon: 'PON-CHANGED', pons: ['PON-CHANGED'] } });
    const desktop = createDesktopSession({ run });
    const found = await desktop('detect');
    const result = await desktop('send', { token: found.token, pon: found.pon, approved: true, matched: true, field: 'sig', value: 'REVIEWED' });
    expect(result).toMatchObject({ ok: false, uncertain: true });
    expect(result).not.toHaveProperty('next');
  });
  it('binds reviewed Rx Entry values to an exact PON and forwards only the allowlisted fields', async () => {
    const entryWindow = { pid: 41, started: '111', id: 'root-a', handle: 401 };
    const visible = { ok: true, pon: 'SYNTHETIC-PON', entryWindow, draftReady: true,
      fields: { quantity: { label: 'Quantity', value: '7', id: 'qty' }, startDate: { label: 'Start Date', value: '11/24/2026', id: 'date' } },
      draft: { patientId: 'PRIVATE-FIXTURE-ID' } };
    const run = vi.fn(async input => input.action === 'fill'
      ? { ok: false, uncertain: true, completed: ['quantity'], error: 'Start Date changed' }
      : input.action === 'entry-fields' ? visible : { ...detection(), entryWindow });
    const desktop = createDesktopSession({ run });
    expect(await desktop('entry-fields')).toMatchObject({ ok: false });
    await desktop('detect');
    const read = () => desktop('entry-fields');
    const approve = { approved: true, matched: true, pon: visible.pon };
    const first = await read();
    expect(first).toMatchObject({ draftReady: true, fields: { quantity: { currentValue: '7' } } });
    expect(first.fields.quantity.id).toBeUndefined();
    expect(JSON.stringify(first)).not.toContain('PRIVATE-FIXTURE-ID');
    expect(await desktop('fill', { ...approve, token: first.token, pon: 'DIFFERENT-PON', values: { quantity: '8' } })).toMatchObject({ ok: false });
    const second = await read();
    expect(await desktop('fill', { ...approve, token: second.token, values: { quantity: '8', deliveryId: '99' } })).toMatchObject({ ok: false });
    const third = await read();
    const valid = { ...approve, token: third.token, values: { quantity: '8', startDate: '11/25/2026' } };
    expect(await desktop('fill', { ...valid, entryWindow: { pid: 999 } })).toMatchObject({ ok: false, completed: ['quantity'], uncertain: true });
    expect(run).toHaveBeenLastCalledWith({ action: 'fill', expected: visible, entryWindow, pon: visible.pon, values: valid.values });
    expect(await desktop('fill', valid)).toMatchObject({ ok: false });
    expect(run.mock.calls.filter(([input]) => input.action === 'fill')).toHaveLength(1);
  });
  it('does not report success or offer a retry after an uncertain write', async () => {
    const run = vi.fn().mockResolvedValueOnce(detection()).mockRejectedValueOnce(new Error('Timed out'));
    const desktop = createDesktopSession({ run }); const found = await desktop('detect');
    const body = { token: found.token, pon: found.pon, approved: true, matched: true, field: 'sig', value: 'TEST' };
    expect(await desktop('send', body)).toMatchObject({ ok: false, uncertain: true });
    expect(await desktop('send', body)).toMatchObject({ ok: false }); expect(run).toHaveBeenCalledTimes(2);
  });
});


describe('client advancement identity preflight', () => {
  const health = () => ({ protocolVersion: 1, connectorInstanceId: 'fixture-instance', bridgeBuildId: 'fixture-bridge',
    desktopBuildId: 'fixture-helper', advancementHelperId: 'fixture-artifact', page: { ok: true, appVersion: __SIG_ASSIST_VERSION__, buildId: __SIG_ASSIST_BUILD__ } });
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
  it('holds missing, stale or unavailable identity without dispatch', async () => {
    const h = health();
    const fetcher = vi.fn().mockResolvedValueOnce(json({ ...h, advancementHelperId: null }))
      .mockResolvedValueOnce(json({ ...h, page: { ...h.page, buildId: 'stale' } }))
      .mockResolvedValueOnce(json({ ...h, desktopBuildId: 'unavailable' }));
    vi.stubGlobal('fetch', fetcher);
    try {
      expect(await probeAdvancementIdentity()).toMatchObject({ ok: false, reason: 'IDENTITY_UNAVAILABLE' });
      expect(await probeAdvancementIdentity()).toMatchObject({ ok: false, reason: 'IDENTITY_MISMATCH' });
      expect(await probeAdvancementIdentity()).toMatchObject({ ok: false, reason: 'IDENTITY_UNAVAILABLE' });
      expect(fetcher.mock.calls.every(([url]) => url === '/connector/health')).toBe(true);
    } finally { vi.unstubAllGlobals(); }
  });
  it('holds a connector restart between health and preflight', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json(health())).mockResolvedValueOnce(json({ ok: false, reason: 'IDENTITY_MISMATCH', advancementEnabled: false }));
    vi.stubGlobal('fetch', fetcher);
    try {
      expect(await probeAdvancementIdentity()).toMatchObject({ ok: false, reason: 'IDENTITY_MISMATCH', advancementEnabled: false });
      expect(fetcher.mock.calls[1][0]).toBe('/connector/desktop/advancement-check');
    } finally { vi.unstubAllGlobals(); }
  });
});
