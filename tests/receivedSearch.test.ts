import { describe, expect, it, vi } from 'vitest';
import { recoverReceivedSearch } from '../src/lib/iguana/receivedSearch';

const received = '01/01/2027 12:00:02 AM';
const firstLog = { logId: 'a', timestamp: '2026-12-31 23:59:59.500', payload: 'synthetic' };
const first = { logs: [firstLog], saturated: true };

describe('Received-time search bounds', () => {
  it('keeps distinct same-second records, changed payloads and in-page multiplicity', async () => {
    const otherId = { ...firstLog, logId: 'b' };
    const changed = { ...firstLog, payload: 'changed' };
    const read = vi.fn(async () => ({ logs: [firstLog, firstLog, otherId, changed], saturated: false }));
    const result = await recoverReceivedSearch(first, received, read, () => true);
    expect(result?.logs).toEqual([firstLog, firstLog, otherId, changed]);
    expect(result?.stats).toMatchObject({ requests: 2, cappedPages: 1, overlaps: 1 });
    expect(read).toHaveBeenCalledWith({ after: '2026/12/31 23:58:02', before: '2027/01/01 00:02:02' }, expect.any(String));
  });

  it('stops after six requests even if the server returns the identical full page forever', async () => {
    const read = vi.fn(async () => first);
    const result = await recoverReceivedSearch(first, received, read, () => true);
    expect(result?.stats).toMatchObject({ requests: 6, cappedPages: 6, overlaps: 5 });
    expect(read).toHaveBeenCalledTimes(5);
    expect(result?.logs).toEqual([firstLog]);
  });

  it('never starts another request after the retry budget is spent', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      const read = vi.fn(async () => { clock.mockReturnValue(12000); return first; });
      const result = await recoverReceivedSearch(first, received, read, () => true);
      expect(result?.stats).toMatchObject({ requests: 2, cappedPages: 2, budgetReached: true });
      expect(read).toHaveBeenCalledTimes(1);
    } finally { clock.mockRestore(); }
  });

  it('discards the whole lookup when a later response is superseded', async () => {
    let active = true;
    let calls = 0;
    const read = async () => { if (++calls === 3) active = false; return first; };
    expect(await recoverReceivedSearch(first, received, read, () => active)).toBeUndefined();
    expect(calls).toBe(3);
  });
});
