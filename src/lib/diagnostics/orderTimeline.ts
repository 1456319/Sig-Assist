/**
 * Reconstruct one order's decision timeline from stored pilot-journal rows
 * (deidentified or private). Pure and offline: no DOM, no I/O.
 *
 * Grouping key is the opaque order alias (`orderRef`) assigned by the
 * connector, never the PON group: facilities reuse PONs, so two orders can
 * share a `ponGroup` and must stay separate timelines (Sol acceptance:
 * same-PON/different-order collision must not join). Native Framework
 * observations arrive unpaired and stay in the unpaired lane unless a
 * binding was independently verified upstream — this builder never invents
 * one from a PON match.
 */
export interface StoredOrderStage {
  stage?: string;
  orderRef?: string;
  ponGroup?: string;
  revision?: number;
  split?: boolean;
  partOrdinal?: number;
  origin?: string;
  outcome?: string;
}

export interface StoredObservation {
  kind?: string;
  code?: string;
  view?: string;
  outcome?: string;
  association?: string;
  evidence?: string;
  previewBlocked?: boolean;
  preview?: { code?: string; association?: string; evidence?: string };
  control?: string;
  phase?: string;
  category?: string;
  workQueueFolder?: string;
  workQueueMessageType?: string;
  dropped?: number;
  ponGroup?: string;
}

export interface StoredJournalEvent {
  seq?: number;
  code?: string;
  elapsedMs?: number;
  order?: StoredOrderStage;
  fields?: { count?: number };
  observation?: StoredObservation;
}

export type TimelineEntryKind = 'stage' | 'unpaired_stage' | 'unpaired_observation' | 'gap' | 'observation_gap';

export interface TimelineEntry {
  kind: TimelineEntryKind;
  seq?: number;
  elapsedMs?: number;
  stage?: string;
  partOrdinal?: number;
  origin?: string;
  outcome?: string;
  split?: boolean;
  view?: string;
  code?: string;
  control?: string;
  workQueueFolder?: string;
  workQueueMessageType?: string;
  previewCode?: string;
  previewBlocked?: boolean;
  phase?: string;
  category?: string;
  /** Missing journal sequence numbers (seq jump) or dropped-event count. */
  count?: number;
  association?: string;
}

export interface OrderTimeline {
  orderRef: string;
  ponGroup?: string;
  revision?: number;
  split?: boolean;
  entries: TimelineEntry[];
}

export interface BuiltTimelines {
  orders: OrderTimeline[];
  /** Native observations and stages without an opaque order alias. */
  unpaired: TimelineEntry[];
  /** Journal gaps: seq discontinuities and explicit stage-gap records. */
  gaps: TimelineEntry[];
}

const stageEntry = (kind: TimelineEntry['kind'], event: StoredJournalEvent): TimelineEntry => ({
  kind,
  seq: event.seq,
  elapsedMs: event.elapsedMs,
  stage: event.order?.stage,
  partOrdinal: event.order?.partOrdinal,
  origin: event.order?.origin,
  outcome: event.order?.outcome,
  split: event.order?.split,
});

export function buildOrderTimelines(events: readonly StoredJournalEvent[]): BuiltTimelines {
  // Stable chronological order: stored seq when present, input order otherwise.
  const indexed = events.map((event, index) => ({ event, index })).sort((a, b) => {
    const sa = a.event.seq ?? Number.MAX_SAFE_INTEGER;
    const sb = b.event.seq ?? Number.MAX_SAFE_INTEGER;
    return sa === sb ? a.index - b.index : sa - sb;
  });

  const orders = new Map<string, OrderTimeline>();
  const unpaired: TimelineEntry[] = [];
  const gaps: TimelineEntry[] = [];
  let previousSeq: number | undefined;

  for (const { event } of indexed) {
    if (event.seq !== undefined) {
      if (previousSeq !== undefined && event.seq > previousSeq + 1) {
        gaps.push({ kind: 'gap', seq: event.seq, elapsedMs: event.elapsedMs, count: event.seq - previousSeq - 1 });
      }
      previousSeq = event.seq;
    }

    if (event.code === 'erx.stage_gap') {
      const count = event.fields?.count;
      gaps.push({ kind: 'gap', seq: event.seq, elapsedMs: event.elapsedMs, count, stage: 'erx_stage_gap' });
      continue;
    }

    if (event.code === 'erx.stage' && event.order?.stage) {
      const ref = event.order.orderRef;
      if (!ref) {
        unpaired.push(stageEntry('unpaired_stage', event));
        continue;
      }
      let timeline = orders.get(ref);
      if (!timeline) {
        timeline = { orderRef: ref, ponGroup: event.order.ponGroup, entries: [] };
        orders.set(ref, timeline);
      }
      if (event.order.ponGroup && !timeline.ponGroup) timeline.ponGroup = event.order.ponGroup;
      if (event.order.revision !== undefined) timeline.revision = event.order.revision;
      if (event.order.split !== undefined) timeline.split = event.order.split;
      timeline.entries.push(stageEntry('stage', event));
      continue;
    }

    if (event.code === 'framework.observation' && event.observation) {
      const observation = event.observation;
      if (observation.kind === 'observation_gap' || observation.dropped) {
        gaps.push({
          kind: 'observation_gap', seq: event.seq, elapsedMs: event.elapsedMs,
          count: observation.dropped, code: observation.code,
        });
        continue;
      }
      // Native frames stay unpaired here by construction: a PON-group match
      // is a cue for a reviewer, not a verified binding.
      unpaired.push({
        kind: 'unpaired_observation', seq: event.seq, elapsedMs: event.elapsedMs,
        stage: observation.kind, view: observation.view, code: observation.code,
        outcome: observation.outcome, association: observation.association,
        control: observation.control,
        workQueueFolder: observation.workQueueFolder,
        workQueueMessageType: observation.workQueueMessageType,
        previewCode: observation.preview?.code,
        previewBlocked: observation.previewBlocked,
        phase: observation.phase,
        category: observation.category,
      });
    }
  }

  const ordered = [...orders.values()].sort((a, b) => {
    const sa = a.entries[0]?.seq ?? Number.MAX_SAFE_INTEGER;
    const sb = b.entries[0]?.seq ?? Number.MAX_SAFE_INTEGER;
    return sa - sb;
  });
  return { orders: ordered, unpaired, gaps };
}
