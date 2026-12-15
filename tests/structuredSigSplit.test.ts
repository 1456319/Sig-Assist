import { describe, expect, it, vi } from 'vitest';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';
import { ingestScriptEvents } from '../src/lib/iguana/intake';
import { parseScriptLog } from '../src/lib/iguana/payload';
import { orderKey, type OrderSource } from '../src/lib/orderQueue';
import { newRx, structuredDirections, twoInstructionNewRx } from './iguanaFixtures';

const emit = vi.fn();
const parse = (payload: string) => parseScriptLog({ payload }, emit)[0];
const translate = (source: Pick<OrderSource, 'directions' | 'drug' | 'iguana'>) => translateClinicalSig({
  id: 'fixture', pon: 'DEMO-PON-1', rawProse: source.directions, drugName: source.drug,
  structuredSig: source.iguana?.structuredSig, sourceFormat: 'ncpdp_xml',
});
const suggest = (source: OrderSource) => translate(source).primarySig;

describe('Iguana NewRx structured SIG split evidence', () => {
  it('detects a missed differential schedule from sibling instructions through normal intake', () => {
    const incoming = parse(twoInstructionNewRx());
    expect(incoming.metadata.structuredSig).toEqual({ instructionCount: 2, relationship: 'AND', oralDoses: [
      { quantity: 1, unit: 'tablet', time: 'morning' },
      { quantity: 2, unit: 'tablet', time: 'afternoon' },
    ] });
    const result = ingestScriptEvents([], [incoming], suggest, emit);
    const order = result.orders[0];
    expect(result.candidateIds).toEqual([orderKey(order)]);
    expect(order.directions).toBe(structuredDirections);
    expect(translate({ ...order, iguana: undefined }).subOrders).toHaveLength(1);
    expect(translate(order).subOrders.map(part => part.suggestedSig)).toEqual(['1T PO QAM', '2T (1MG) PO QD IN THE AFTERNOON']);
    expect(order.draft).toBe('1T PO QAM **SPLIT** 2T (1MG) PO QD IN THE AFTERNOON');
  });

  it('uses the explicitly coded oral route when the complete prose leaves it implicit', () => {
    const payload = twoInstructionNewRx({ directions: 'Take 1 tablet in the morning and 2 tablets at bedtime' })
      .replace('During the afternoon', 'Bedtime').replace('255213009', '21029003');
    const [order] = ingestScriptEvents([], [parse(payload)], suggest, emit).orders;
    expect(translate(order).subOrders.map(part => part.suggestedSig)).toEqual(['1T PO QAM', '2T (1MG) PO QHS']);
  });

  it.each([
    ['sequential', twoInstructionNewRx({ modifier: 'THEN', directions: 'Give 2 tablets daily for 5 days, then take 1 tablet daily.' }), 'THEN'],
    ['alternative', twoInstructionNewRx({ modifier: 'OR', directions: 'Take 1 tablet by mouth every morning or take 2 tablets every afternoon.' }), 'OR'],
    ['missing modifier', twoInstructionNewRx({ modifier: '' }), 'ambiguous'],
    ['conflicting dose', twoInstructionNewRx({ directions: 'Give 1 tablet by mouth each morning and 3 tablets each afternoon.' }), 'AND'],
    ['conflicting route', twoInstructionNewRx({ directions: 'Give 1 tablet by mouth each morning and 2 tablets under the tongue each afternoon.' }), 'AND'],
    ['conflicting time code', twoInstructionNewRx().replace('255213009', '73775008'), 'AND'],
    ['shared limit', twoInstructionNewRx({ directions: structuredDirections.replace('.', '. Do not exceed 3 tablets daily.') }), 'AND'],
    ['shared structured constraint', twoInstructionNewRx().replace('</Sig>', '<ClarifyingFreeText>Check blood pressure.</ClarifyingFreeText></Sig>'), 'AND'],
    ['controlled', twoInstructionNewRx({ drug: 'Lorazepam 0.5 MG Tablet' }), 'AND'],
    ['flat structure disagrees with prose', newRx({ directions: 'Take 1 tablet by mouth every morning and 2 tablets by mouth at bedtime' }), 'single'],
  ])('retains the complete directions for %s', (_, payload, relationship) => {
    const incoming = parse(payload);
    expect(incoming.metadata.structuredSig?.relationship).toBe(relationship);
    const [order] = ingestScriptEvents([], [incoming], suggest, emit).orders;
    const result = translate(order);
    expect(result.subOrders).toHaveLength(1);
    expect(result.primarySig).toBe(order.directions.toUpperCase());
    expect(result.abnormalities.map(finding => finding.id)).toContain('structured_sig_split_review');
  });

  it.each([
    'Give 1 tablet by mouth twice daily with breakfast and dinner',
    'Give 1 tablet by mouth daily for pain and inflammation',
  ])('keeps one regimen for %s', directions => {
    const incoming = parse(newRx({ directions }));
    const [order] = ingestScriptEvents([], [incoming], suggest, emit).orders;
    expect(translate(order).subOrders).toHaveLength(1);
    expect(translate(order).abnormalities.map(finding => finding.id)).not.toContain('structured_sig_split_review');
  });

  it('counts one instruction when timing components repeat inside it', () => {
    const incoming = parse(newRx().replace('</TimingAndDuration>',
      '</TimingAndDuration><MultipleTimingModifier>AND</MultipleTimingModifier><TimingAndDuration><Frequency/></TimingAndDuration>'));
    expect(incoming.metadata.structuredSig).toEqual({ instructionCount: 1, relationship: 'single' });
  });

  it.each(['', '<Instruction/>'])('uses the existing prose fallback without usable structured instructions (%s)', instruction => {
    const directions = 'Take 1 tablet by mouth every morning and 2 tablets by mouth at bedtime';
    const incoming = parse(newRx({ directions }).replace(/<Instruction>.*<\/Instruction>/, instruction));
    expect(incoming.metadata.structuredSig).toBeUndefined();
    const [order] = ingestScriptEvents([], [incoming], suggest, emit).orders;
    expect(translate(order).subOrders).toHaveLength(2);
  });

  it('enriches legacy imports in place and requires review of the new split', () => {
    const incoming = parse(twoInstructionNewRx());
    const legacy = { ...incoming, metadata: { ...incoming.metadata, structuredSig: undefined } };
    const [order] = ingestScriptEvents([], [legacy], suggest, emit).orders;
    const result = ingestScriptEvents([{ ...order, approved: 'old review', copied: 'old transfer' }], [incoming], suggest, emit);
    expect(result.summary.quarantined).toBe(0);
    expect(result.orders[0]).toMatchObject({
      revision: order.revision, draft: '1T PO QAM **SPLIT** 2T (1MG) PO QD IN THE AFTERNOON',
      approved: undefined, copied: undefined,
    });
    expect(ingestScriptEvents(result.orders, [incoming], suggest, emit).orders).toBe(result.orders);
    const changedModifier = parse(twoInstructionNewRx({ modifier: 'OR' }));
    expect(ingestScriptEvents(result.orders, [changedModifier], suggest, emit).summary.quarantined).toBe(1);
  });
  it('accepts an unchanged historical replay when the old build did not capture its split metadata', () => {
    const incoming = parse(twoInstructionNewRx());
    const legacy = { ...incoming, metadata: { ...incoming.metadata, structuredSig: undefined } };
    const original = ingestScriptEvents([], [legacy], suggest, emit).orders;
    const newer = parse(newRx({ id: 'newer-fixture', directions: 'Give 1 tablet by mouth daily', sentTime: '2026-10-03T04:00:00Z' }));
    const revised = ingestScriptEvents(original, [newer], suggest, emit).orders;
    expect(revised[0].revision).toBe(2);
    const replay = ingestScriptEvents(revised, [incoming], suggest, emit);
    expect(replay.orders).toBe(revised);
    expect(replay.summary).toMatchObject({ duplicates: 1, quarantined: 0 });
  });
});
