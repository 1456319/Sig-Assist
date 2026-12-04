import { describe, expect, it, vi } from 'vitest';
import { runSyntheticAdvancement, type SyntheticFixture, type SyntheticSnapshot } from '../src/lib/fullAutoSynthetic';
const makeSnapshot = (): SyntheticSnapshot => ({
  identity: 'fixture-only', page: 'rx_entry', ownedVisible: true, focusVerified: true,
  fields: { quantity: 'fixture-a', daysSupply: 'fixture-b' },
});
const plan = { identity: 'fixture-only', baseline: { quantity: 'fixture-a', daysSupply: 'fixture-b' },
  reviewed: { quantity: 'fixture-c', daysSupply: 'fixture-d' }, explicitlyReviewed: true };
function fixture() {
  const state = makeSnapshot();
  const adapter: SyntheticFixture = {
    kind: 'synthetic-fixture',
    read: vi.fn(async () => ({ ...state, fields: { ...state.fields } })),
    write: vi.fn(async (role, value) => { state.fields[role] = value; }),
  };
  return { state, adapter };
}
describe('fixture-only FullAuto advancement scaffold', () => {
  it('advances only reviewed draft fields, verifying after every write', async () => {
    const { adapter } = fixture();
    expect(await runSyntheticAdvancement(adapter, plan)).toEqual({ state: 'ready_for_review', verifiedRoles: ['quantity', 'daysSupply'] });
    expect(adapter.write).toHaveBeenCalledTimes(2);
    expect(adapter.read).toHaveBeenCalledTimes(6);
  });
  it('holds on an uncertain write without retrying or losing earlier verified roles', async () => {
    const { state, adapter } = fixture();
    adapter.write = vi.fn(async (role, value) => {
      state.fields[role] = value;
      if (role === 'daysSupply') throw Error('fixture-canary-not-for-report');
    });
    adapter.captureLocal = vi.fn(async () => true);
    adapter.explain = vi.fn(async () => 'request_fresh_read' as const);
    adapter.journal = vi.fn(async () => { throw Error('fixture-journal-canary'); });
    const result = await runSyntheticAdvancement(adapter, plan, { captureOptIn: true });
    expect(result).toMatchObject({ state: 'held', report: { reason: 'WRITE_UNCERTAIN', verifiedRoles: ['quantity'],
      pendingRoles: ['daysSupply'], writeUncertain: true, captureStatus: 'unavailable', technicianOutcome: 'request_fresh_read', journalStatus: 'failed' } });
    expect(adapter.write).toHaveBeenCalledTimes(2);
    expect(adapter.captureLocal).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toMatch(/fixture-canary|fixture-journal-canary|fixture-only|fixture-[abcd]/);
  });
  it('stops on focus loss or a changed order before any write', async () => {
    const { state, adapter } = fixture();
    adapter.read = vi.fn().mockResolvedValueOnce(state).mockResolvedValueOnce({ ...state, focusVerified: false });
    expect(await runSyntheticAdvancement(adapter, plan)).toMatchObject({ state: 'held', report: { reason: 'FOCUS_OR_MODAL' } });
    expect(adapter.write).not.toHaveBeenCalled();
  });
  it('keeps the explanation prompt usable even when opt-in capture fails', async () => {
    const { state, adapter } = fixture();
    state.fields.quantity = 'fixture-changed';
    adapter.captureLocal = vi.fn(async () => { throw Error('capture failure'); });
    adapter.explain = vi.fn(async () => 'inspect_manually' as const);
    expect(await runSyntheticAdvancement(adapter, plan, { captureOptIn: true })).toMatchObject({
      state: 'held', report: { reason: 'FIELD_CHANGED', captureStatus: 'failed', technicianOutcome: 'inspect_manually' }
    });
    expect(adapter.write).not.toHaveBeenCalled();
    expect(adapter.explain).toHaveBeenCalledTimes(1);
  });
  it('does not write when the plan was not explicitly reviewed', async () => {
    const { adapter } = fixture();
    expect(await runSyntheticAdvancement(adapter, { ...plan, explicitlyReviewed: false })).toMatchObject({ state: 'needs_review' });
    expect(adapter.write).not.toHaveBeenCalled();
  });
});
