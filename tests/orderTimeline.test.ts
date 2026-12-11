// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createPilotDeidentification } from '../scripts/pilot-deidentification.mjs';
import { buildOrderTimelines, type StoredJournalEvent } from '../src/lib/diagnostics/orderTimeline';

const stage = (seq: number, order: StoredJournalEvent['order']): StoredJournalEvent =>
  ({ seq, elapsedMs: seq * 1000, code: 'erx.stage', order });

describe('deidentification projection (decision-journal slice 1)', () => {
  const projection = createPilotDeidentification({ orderKeyForPon: (pon: string) => pon, roles: new Set<string>() });
  const raw = { stage: 'draft_edited', facility: 'SYNTH-SITE', patientRef: 'SYNTH-PATIENT', pon: 'SYNTH-PON', revision: 2, split: true };

  it('passes through allowlisted ordinal/origin/outcome only', () => {
    expect(projection.orderEvent({ ...raw, partOrdinal: 2, origin: 'technician_edit', outcome: 'read_back_matched' }))
      .toMatchObject({ partOrdinal: 2, origin: 'technician_edit', outcome: 'read_back_matched' });
    expect(projection.orderEvent({ ...raw, partOrdinal: 1, origin: 'app_reset' })).toMatchObject({ origin: 'app_reset' });
  });

  it('drops unknown enums, bad ordinals and any free-text smuggling attempt', () => {
    const projected = projection.orderEvent({
      ...raw, partOrdinal: 0, origin: 'PRIVATE FREE TEXT', outcome: 'saved everything',
    }) as Record<string, unknown>;
    expect(projected).not.toHaveProperty('origin');
    expect(projected).not.toHaveProperty('outcome');
    expect(projected).not.toHaveProperty('partOrdinal');
    expect(JSON.stringify(projected)).not.toContain('PRIVATE');
    expect(JSON.stringify(projected)).not.toContain('SYNTH-PON');
  });
});

describe('buildOrderTimelines synthetic replay', () => {
  it('distinguishes technician edit from app reset and preserves chronology', () => {
    const events = [
      stage(4, { stage: 'draft_edited', orderRef: 'order-A', ponGroup: 'pon-1', revision: 2, split: true, partOrdinal: 1, origin: 'app_reset' }),
      stage(1, { stage: 'intake_added', orderRef: 'order-A', ponGroup: 'pon-1', revision: 2 }),
      stage(3, { stage: 'draft_edited', orderRef: 'order-A', ponGroup: 'pon-1', revision: 2, split: true, partOrdinal: 2, origin: 'technician_edit' }),
      stage(2, { stage: 'queue_selected', orderRef: 'order-A', ponGroup: 'pon-1', revision: 2 }),
      stage(5, { stage: 'sig_reviewed', orderRef: 'order-A', ponGroup: 'pon-1', revision: 2, split: true, partOrdinal: 2 }),
      stage(6, { stage: 'sig_transferred', orderRef: 'order-A', ponGroup: 'pon-1', revision: 2, split: true, partOrdinal: 2, outcome: 'read_back_matched' }),
    ];
    const { orders, gaps } = buildOrderTimelines(events);
    expect(orders).toHaveLength(1);
    expect(orders[0].entries.map(entry => [entry.seq, entry.stage, entry.origin, entry.partOrdinal])).toEqual([
      [1, 'intake_added', undefined, undefined],
      [2, 'queue_selected', undefined, undefined],
      [3, 'draft_edited', 'technician_edit', 2],
      [4, 'draft_edited', 'app_reset', 1],
      [5, 'sig_reviewed', undefined, 2],
      [6, 'sig_transferred', undefined, 2],
    ]);
    expect(orders[0].entries[5].outcome).toBe('read_back_matched');
    expect(gaps).toEqual([]);
  });

  it('keeps same-PON-group orders separate (collision never joins)', () => {
    const events = [
      stage(1, { stage: 'queue_selected', orderRef: 'order-A', ponGroup: 'pon-shared', revision: 1 }),
      stage(2, { stage: 'queue_selected', orderRef: 'order-B', ponGroup: 'pon-shared', revision: 1 }),
      stage(3, { stage: 'draft_edited', orderRef: 'order-A', ponGroup: 'pon-shared', revision: 1, origin: 'technician_edit' }),
      stage(4, { stage: 'sig_reviewed', orderRef: 'order-B', ponGroup: 'pon-shared', revision: 1 }),
    ];
    const { orders } = buildOrderTimelines(events);
    expect(orders.map(order => order.orderRef)).toEqual(['order-A', 'order-B']);
    expect(orders[0].entries.map(entry => entry.stage)).toEqual(['queue_selected', 'draft_edited']);
    expect(orders[1].entries.map(entry => entry.stage)).toEqual(['queue_selected', 'sig_reviewed']);
    expect(orders.every(order => order.ponGroup === 'pon-shared')).toBe(true);
  });

  it('records seq jumps and explicit stage gaps without inventing events', () => {
    const events = [
      stage(1, { stage: 'intake_added', orderRef: 'order-A', revision: 1 }),
      stage(5, { stage: 'queue_selected', orderRef: 'order-A', revision: 1 }),
      { seq: 6, code: 'erx.stage_gap', fields: { count: 3 } } as StoredJournalEvent,
    ];
    const { orders, gaps } = buildOrderTimelines(events);
    expect(orders[0].entries.map(entry => entry.stage)).toEqual(['intake_added', 'queue_selected']);
    expect(gaps).toEqual([
      { kind: 'gap', seq: 5, elapsedMs: 5000, count: 3 },
      { kind: 'gap', seq: 6, elapsedMs: undefined, count: 3, stage: 'erx_stage_gap' },
    ]);
  });

  it('never merges native observations or alias-less stages into an order timeline', () => {
    const events = [
      stage(1, { stage: 'queue_selected', orderRef: 'order-A', ponGroup: 'pon-1', revision: 1 }),
      stage(2, { stage: 'draft_edited', ponGroup: 'pon-1', revision: 1, origin: 'technician_edit' }),
      {
        seq: 3, code: 'framework.observation',
        observation: { kind: 'order_visible', code: 'OK', view: 'directions', outcome: 'unverified', association: 'unpaired', ponGroup: 'pon-1' },
      } as StoredJournalEvent,
      {
        seq: 4, code: 'framework.observation',
        observation: { kind: 'observation_gap', code: 'READ_LIMIT', dropped: 7 },
      } as StoredJournalEvent,
    ];
    const { orders, unpaired, gaps } = buildOrderTimelines(events);
    expect(orders).toHaveLength(1);
    expect(orders[0].entries).toHaveLength(1);
    expect(unpaired.map(entry => entry.kind)).toEqual(['unpaired_stage', 'unpaired_observation']);
    expect(unpaired[1]).toMatchObject({ view: 'directions', association: 'unpaired' });
    expect(gaps).toEqual([
      { kind: 'observation_gap', seq: 4, elapsedMs: undefined, count: 7, code: 'READ_LIMIT' },
    ]);
  });

  it('preserves recorder-tuning details in unpaired timeline entries (Kimi K-RM-MATRIX-2/2 #7)', () => {
    const observation = (seq: number, observation: StoredJournalEvent['observation']): StoredJournalEvent =>
      ({ seq, elapsedMs: seq * 1000, code: 'framework.observation', observation } as StoredJournalEvent);
    const events = [
      stage(1, { stage: 'queue_selected', orderRef: 'order-A', ponGroup: 'pon-1', revision: 1 }),
      observation(2, { kind: 'queue_scope_changed', code: 'OK', view: 'work_queue', outcome: 'unverified', association: 'unpaired', workQueueFolder: 'Change', workQueueMessageType: 'ChangeRx', ponGroup: 'pon-1' }),
      observation(3, { kind: 'button_invoked', outcome: 'unverified', association: 'preceding_observation_only', control: 'AppendDefaultButton', ponGroup: 'pon-1' }),
      observation(4, { kind: 'fields_changed', code: 'OK', view: 'directions', outcome: 'unverified', association: 'unpaired', previewBlocked: true, preview: { code: 'BLOCKING_ERROR_MODAL', association: 'unpaired' }, ponGroup: 'pon-1' }),
      observation(5, { kind: 'fields_changed', code: 'OK', view: 'directions', outcome: 'unverified', association: 'unpaired', previewBlocked: false, preview: { code: 'NONE' }, ponGroup: 'pon-1' }),
    ];
    const { orders, unpaired } = buildOrderTimelines(events);
    // Same ponGroup never joins native observations into the order timeline.
    expect(orders).toHaveLength(1);
    expect(orders[0].entries).toHaveLength(1);
    expect(unpaired).toHaveLength(4);
    expect(unpaired[0]).toMatchObject({ stage: 'queue_scope_changed', workQueueFolder: 'Change', workQueueMessageType: 'ChangeRx' });
    expect(unpaired[1]).toMatchObject({ stage: 'button_invoked', control: 'AppendDefaultButton' });
    expect(unpaired[2]).toMatchObject({ previewCode: 'BLOCKING_ERROR_MODAL', previewBlocked: true });
    expect(unpaired[3]).toMatchObject({ previewCode: 'NONE', previewBlocked: false });
    // Owner-verified lifecycle-only modal (no snapshot survived): phase and
    // unknown category survive in the unpaired lane, never joined to the order.
    const lifecycle = buildOrderTimelines([
      stage(1, { stage: 'queue_selected', orderRef: 'order-A', ponGroup: 'pon-1', revision: 1 }),
      observation(2, { kind: 'modal_transition', phase: 'open', category: 'unknown', evidence: 'owned_lifecycle', outcome: 'unverified', association: 'unpaired', ponGroup: 'pon-1' }),
      observation(3, { kind: 'modal_transition', phase: 'close', category: 'unknown', evidence: 'owned_lifecycle', outcome: 'unverified', association: 'unpaired' }),
    ]);
    expect(lifecycle.orders[0].entries).toHaveLength(1);
    expect(lifecycle.unpaired).toHaveLength(2);
    expect(lifecycle.unpaired[0]).toMatchObject({ stage: 'modal_transition', phase: 'open', category: 'unknown' });
    expect(lifecycle.unpaired[1]).toMatchObject({ stage: 'modal_transition', phase: 'close', category: 'unknown' });
  });
});
