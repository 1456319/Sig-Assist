import type { QueueOrder } from '../orderQueue';
import type { ScriptEvent } from './types';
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

/** Transient lookup evidence. A time match never authorizes a transfer. */
export interface LookupCandidate {
  id: string;
  facility: string;
  sender: string;
  messageId: string;
  logTime?: string;
}

export interface ReceivedCandidate extends LookupCandidate {
  logTime: string;
  distance: number;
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

// Compare Iguana server wall-clock log times, not SCRIPT sent time or
// this browser's timezone. Missing or malformed timestamps are not evidence.
function inReceivedWindow(raw: string | undefined, window: { after: string; before: string }): boolean {
  const normalized = raw?.replace(/^(\d{4})-(\d{2})-(\d{2}) /, '$1/$2/$3 ');
  if (!normalized || !/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(normalized)) return false;
  const second = normalized.slice(0, 19);
  const iso = second.replace(/\//g, '-').replace(' ', 'T');
  const date = new Date(iso + 'Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== iso) return false;
  // Preserve the exact end boundary, including fractional seconds.
  return second >= window.after && (second < window.before || second === window.before && !/[1-9]/.test(normalized.slice(20)));
}

export function rankReceivedCandidates(
  events: readonly ScriptEvent[], orders: readonly QueueOrder[], candidateIds: readonly string[], window: ReceivedTimeWindow,
): ReceivedCandidate[] {
  const candidates: ReceivedCandidate[] = [];
  // A repeated import may retain older metadata. Rank only the current
  // query's accepted NewRx revision, taking one log per sender/message.
  const wallMs = (stamp: string) => Date.parse(stamp.replace(/\//g, '-').replace(' ', 'T') + 'Z');
  const center = wallMs(window.center);
  const messages = new Map<string, { logTime: string; distance: number }>();
  for (const event of events) {
    const stamp = event.log.timestamp;
    if (event.kind.toLowerCase() !== 'newrx' || !stamp || !inReceivedWindow(stamp, window)) continue;
    const key = JSON.stringify([event.sender, event.messageId]);
    const distance = Math.abs(wallMs(stamp) - center);
    if (distance < (messages.get(key)?.distance ?? Infinity)) messages.set(key, { logTime: stamp, distance });
  }
  const eligible = new Set(candidateIds);
  for (const order of orders) {
    if (!eligible.has(order.id) || !order.iguana) continue;
    const { sender, messageId } = order.iguana;
    const match = messages.get(JSON.stringify([sender, messageId]));
    if (match) candidates.push({ id: order.id, facility: order.facility, sender, messageId, ...match });
  }
  return candidates.sort((a, b) => a.distance - b.distance);
}
