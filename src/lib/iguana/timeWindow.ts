import { parseFrameworkTimestamp } from '../../../scripts/framework-erx-context.mjs';

export { parseFrameworkTimestamp };

/**
 * Wall-clock timestamp parsing and bounded Iguana search windows for
 * FrameworkLTC's WorkQueueView MessageReceivedTextbox fallback.
 *
 * Uses pure UTC calendar arithmetic so browser timezone never shifts
 * server wall-clock strings (YYYY/MM/DD HH:MM:SS).
 */
export interface ReceivedTimeWindow {
  after: string;
  before: string;
  center: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatUtcWallClock(date: Date): string {
  return `${date.getUTCFullYear()}/${pad2(date.getUTCMonth() + 1)}/${pad2(date.getUTCDate())} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`;
}

export function buildReceivedTimeWindow(messageReceived: string | undefined, halfWindowMinutes = 15): ReceivedTimeWindow | undefined {
  const center = parseFrameworkTimestamp(messageReceived);
  if (!center || !Number.isFinite(halfWindowMinutes) || halfWindowMinutes <= 0) return undefined;
  const deltaMs = Math.round(halfWindowMinutes * 60 * 1000);
  return {
    after: formatUtcWallClock(new Date(center.getTime() - deltaMs)),
    before: formatUtcWallClock(new Date(center.getTime() + deltaMs)),
    center: formatUtcWallClock(center),
  };
}
