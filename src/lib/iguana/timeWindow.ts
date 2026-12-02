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

export function parseFrameworkTimestamp(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return undefined;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  let hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const meridiem = match[7]?.toUpperCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return undefined;
    if (meridiem === 'AM') hour = hour === 12 ? 0 : hour;
    else hour = hour === 12 ? 12 : hour + 12;
  } else if (hour > 23) {
    return undefined;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31 || minute > 59 || second > 59) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    !Number.isFinite(date.getTime())
    || date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
    || date.getUTCHours() !== hour
    || date.getUTCMinutes() !== minute
    || date.getUTCSeconds() !== second
  ) {
    return undefined;
  }
  return date;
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
