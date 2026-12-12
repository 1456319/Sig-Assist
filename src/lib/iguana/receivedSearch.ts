import type { IguanaLog } from './types';
import { buildReceivedTimeWindow, type ReceivedTimeWindow } from './timeWindow';

type Page = { logs: IguanaLog[]; saturated: boolean };
type Range = Pick<ReceivedTimeWindow, 'after' | 'before'>;

// Only collapse copies across requests. Preserve the highest multiplicity
// in any one page, and never treat a SCRIPT ID as a unique log identity.
function mergePages(pages: Page[]) {
  const logs: IguanaLog[] = [];
  const maximum = new Map<string, number>();
  let overlaps = 0;
  for (const page of pages) {
    const counts = new Map<string, number>();
    for (const log of page.logs) {
      if (!log.logId && !log.position && !log.timestamp) { logs.push(log); continue; }
      const key = JSON.stringify([log.channel, log.logType, log.logId, log.refLogId, log.position, log.logDate, log.timestamp, log.formatted]) + log.payload;
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      if (count <= (maximum.get(key) ?? 0)) { overlaps++; continue; }
      maximum.set(key, count);
      logs.push(log);
    }
  }
  return { logs, overlaps };
}

/** A full oldest-first page can miss Received even after narrowing to ±2 min.
 * Probe the center first, then the adjacent bands. Never imply the original
 * search is complete, or advance a polling cursor from these partial reads. */
export async function recoverReceivedSearch(
  first: Page, received: string, read: (range: Range, label: string) => Promise<Page>, current: () => boolean,
) {
  const pages = [first];
  const started = performance.now();
  let requests = 1, cappedPages = Number(first.saturated), retryFailed = false, budgetReached = false;
  let characters = first.logs.reduce((n, log) => n + log.payload.length, 0);
  async function request(range: Range, label: string) {
    if (!current()) return;
    // Limit additional work even if the bridge ignores the narrower windows.
    if (performance.now() - started >= 12000 || characters >= 48 * 1024 * 1024) {
      budgetReached = true;
      return;
    }
    requests++;
    try {
      const page = await read({ after: range.after, before: range.before }, label);
      if (!current()) return;
      pages.push(page);
      if (page.saturated) cappedPages++;
      characters += page.logs.reduce((n, log) => n + log.payload.length, 0);
      return page;
    } catch {
      retryFailed = true;
    }
  }

  const wide = buildReceivedTimeWindow(received, 2);
  const center = buildReceivedTimeWindow(received, 10 / 60);
  const second = buildReceivedTimeWindow(received, 1 / 60);
  const edge = buildReceivedTimeWindow(received, 9 / 60);
  if (first.saturated && wide && center && second && edge && (await request(wide, 'two minutes either side of Received'))?.saturated) {
    const middle = await request(center, 'ten seconds either side of Received');
    if (middle) {
      if (middle.saturated) await request(second, 'one second either side of Received');
      // Overlap the center by one second in case the server excludes endpoints.
      // In a very dense center, split again at Received so early logs
      // cannot crowd out the entire later side.
      const after = middle.saturated ? center.center : edge.before;
      const before = middle.saturated ? center.center : edge.after;
      if (!retryFailed && await request({ after, before: wide.before }, 'just after Received')) {
        await request({ after: wide.after, before }, 'just before Received');
      }
    }
  }
  if (!current()) return;
  const { logs, overlaps } = mergePages(pages);
  return { logs, stats: { requests, cappedPages, overlaps, retryFailed, budgetReached } };
}
