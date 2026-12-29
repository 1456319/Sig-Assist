import { describe, expect, it } from 'vitest';
import { applyOutputCodePolicy, rejectedOutputMatches } from '../src/lib/clinical/outputCodePolicy';
import { translateClinicalSig, getCachedClinicalSig } from '../src/lib/clinical/clinicalEngine';
import { copyBlockReason, reviewStamp } from '../src/lib/reviewPolicy';
const inbound = { id: 'test', pon: 'MANUAL_ENTRY', drugName: 'EXAMPLE TAB', rawProse: 'Give 1 tablet by mouth daily', sourceFormat: 'manual_text' as const };

describe('packaging restrictions across generation and review', () => {
  it.each(['INH', 'FNA', 'FVOM', 'Q23H', 'PNA'])('rejects %s even in a manually approved draft', code => {
    const draft = `1T PO QD (${code});`;
    expect(copyBlockReason('source', draft, [], reviewStamp('source', draft, []))).toContain('rejected packaging code');
    expect(rejectedOutputMatches(applyOutputCodePolicy(draft).sig)).toEqual([]);
  });
  it('matches punctuation and slash-separated rejected tokens without damaging longer words/codes', () => {
    expect(rejectedOutputMatches('INHALE FNAU FPNE INH/FVOM')).toEqual(['INH', 'FVOM']);
    expect(applyOutputCodePolicy('FNAU FPNE INHALER').sig).toBe('FNAU FPNE INHALER');
  });
  it('uses known expansions during generation and keys the cache by exclusions', () => {
    const excluded = { exclusions: [{ kind: 'code' as const, value: 'QD' }] };
    expect(getCachedClinicalSig(inbound).primarySig).toBe('1T PO QD');
    const result = getCachedClinicalSig(inbound, excluded);
    expect(result.primarySig).toBe('1T PO ONE TIME A DAY');
    expect(result.subOrders[0].suggestedSig).toBe(result.primarySig);
    expect(getCachedClinicalSig(inbound).primarySig).toBe('1T PO QD');
  });
  it('applies exclusions to retained instructions, templates and every split card', () => {
    const tail = translateClinicalSig({ ...inbound, rawProse: inbound.rawProse + '. May give for PNA or FVOM' });
    expect(tail.primarySig).toContain('PNEUMONIA OR FOR VOMITING');
    const template = translateClinicalSig({ ...inbound, defaultSigTemplate: 'CUSTOM INH Q23H' });
    expect(template.primarySig).toBe('CUSTOM BY INHALATION EVERY 2 TO 3 HOURS');
    const split = translateClinicalSig({ ...inbound, drugName: 'EXAMPLE TAB 5MG', rawProse: 'Give 1.5 tablets by mouth daily for PNA' }, { exclusions: [{ kind: 'code', value: 'PO' }] });
    expect(split.subOrders).toHaveLength(2);
    split.subOrders.forEach(card => { expect(card.suggestedSig).toContain('BY MOUTH'); expect(card.suggestedSig).not.toMatch(/\b(?:PO|PNA)\b/); });
  });
  it('supports new reported codes with replacements, but never overrides built-in restrictions', () => {
    expect(applyOutputCodePolicy('ZZZ', [{ kind: 'code', value: 'ZZZ', replacement: 'AS DIRECTED' }]).sig).toBe('AS DIRECTED');
    expect(applyOutputCodePolicy('Q23H', [{ kind: 'code', value: 'Q23H', replacement: 'EVERY 23 HOURS' }]).sig).toBe('EVERY 2 TO 3 HOURS');
  });
  it('withholds an unknown or cyclic excluded suggestion without deleting its clinical clause', () => {
    expect(applyOutputCodePolicy('1T PO QD ZZZ', [{ kind: 'code', value: 'ZZZ' }])).toMatchObject({ sig: '', unresolved: ['ZZZ'] });
    expect(applyOutputCodePolicy('AAA', [{ kind: 'code', value: 'AAA', replacement: 'BBB' }, { kind: 'code', value: 'BBB', replacement: 'AAA' }]).sig).toBe('');
    const r = translateClinicalSig(inbound, { exclusions: [{ kind: 'sig', value: '1T PO QD' }] });
    expect(r.primarySig).toBe('');
    expect(r.abnormalities.some(a => a.id === 'unresolved_output_exclusion')).toBe(true);
  });
  it('keeps custom route exclusions atomic for established PO/SL combined codes', () => {
    expect(applyOutputCodePolicy('1T PO/SL QD', [{ kind: 'code', value: 'PO' }]).sig).toBe('1T PO/SL QD');
  });
  it('supports multi-word exclusions with spaces (e.g. 3 ML -> 1 VIAL)', () => {
    const result = applyOutputCodePolicy('GIVE 3 ML PO QD', [
      { kind: 'code', value: '3 ML', replacement: '1 VIAL' },
    ]);
    expect(result.sig).toBe('GIVE 1 VIAL PO QD');
    expect(result.changes).toContain('3 ML → 1 VIAL');
  });
  it('reuses compiled patterns without carrying match state between calls', () => {
    for (let i = 0; i < 5; i++) {
      expect(rejectedOutputMatches(' inh / fvom  PNA ')).toEqual(['INH', 'FVOM', 'PNA']);
      expect(applyOutputCodePolicy('INH INH/FVOM').sig).toBe('BY INHALATION BY INHALATION/FOR VOMITING');
    }
  });
  it('escapes literal custom codes and remains correct after cache eviction', () => {
    const exclusion = [{ kind: 'code' as const, value: 'A+B', replacement: 'AS DIRECTED' }];
    expect(applyOutputCodePolicy('A+B AAB', exclusion).sig).toBe('AS DIRECTED AAB');
    for (let i = 0; i < 300; i++) {
      expect(applyOutputCodePolicy(`CUSTOM${i}`, [{ kind: 'code', value: `CUSTOM${i}`, replacement: 'QD' }]).sig).toBe('QD');
    }
    expect(applyOutputCodePolicy('A+B AAB', exclusion).sig).toBe('AS DIRECTED AAB');
    expect(rejectedOutputMatches('INH')).toEqual(['INH']);
  });
});

it('handles an older exclusion of a trailing diagnosis qualifier without suppressing doses', () => {
  const rules = [{ kind: 'code' as const, value: 'UNSPECIFIED' }];
  expect(applyOutputCodePolicy('1C PO QAM FBPH, UNSPECIFIED', rules).sig).toBe('1C PO QAM FBPH');
  expect(applyOutputCodePolicy('DOSE, UNSPECIFIED', rules).unresolved).toContain('UNSPECIFIED');
});

it('keeps a wrapped self-administration instruction through generation and review', () => {
  const rules = [{ kind: 'code' as const, value: 'UNSUPERVISED SELF-ADMINISTRATION', replacement: '(UNSUPERVISED SELF-ADMINISTRATION)' }];
  const result = translateClinicalSig({ ...inbound, drugName: 'Synthetic oral spray', rawProse: 'Use 2 sprays by mouth as needed for dry mouth unsupervised self-administration as directed by product packaging' }, { exclusions: rules });
  const expected = '2SP PO PRN FOR DRY MOUTH AS DIRECTED BY PRODUCT PACKAGING (UNSUPERVISED SELF-ADMINISTRATION)';
  expect(result.primarySig).toBe(expected);
  expect(applyOutputCodePolicy(expected, rules).sig).toBe(expected);
  expect(copyBlockReason('source', expected, rules, reviewStamp('source', expected, rules))).toBeUndefined();
  expect(copyBlockReason('source', expected + ' UNSUPERVISED SELF-ADMINISTRATION', rules)).toContain('session exclusion');
});
