import { describe, expect, it } from 'vitest';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';
import { cloneDefaultExclusions } from '../src/lib/defaultExclusions';
import { excludedMatches } from '../src/lib/reviewPolicy';

function translate(rawProse: string, drugName = 'EXAMPLE NEB SOLUTION', defaultSigTemplate?: string, seeded = true) {
  return translateClinicalSig({ id: 'SYN', pon: 'SYN', drugName, rawProse, defaultSigTemplate, sourceFormat: 'ncpdp_xml' },
    { exclusions: seeded ? cloneDefaultExclusions() : [] });
}

describe('nebulizer site format', () => {
  it.each([
    ['2 ml via nebulizer twice daily', '1V NEB BID'],
    ['Inhale 3ml every 6 hours as needed for wheezing', '1V NEB Q6H PRN FWHZ'],
    ['2.5 milliliters inhale orally via nebulizer daily', '1V NEB QD'],
    ['Use 4 mL via nebuliser daily', '1V NEB QD'],
    ['Use one vial daily', '1V NEB QD'],
    ['3 mL daily', '1V NEB QD'],
    ['Inhale 1 unit dose by nebulizer every 8 hours', '1V NEB Q8H'],
    ['Nebulize 2 mL daily', '1V NEB QD'],
    ['1V NEB BID', '1V NEB BID'],
  ])('starts with the vial count and keeps the source schedule for %s', (prose, expected) => {
    for (const seeded of [true, false]) {
      const r = translate(prose, undefined, undefined, seeded);
      expect(r.primarySig).toBe(expected);
      expect(r.subOrders.map(o => o.suggestedSig)).toEqual([expected]);
    }
  });
  it('keeps the source volume visible for comparison and marks an unverified vial size', () => {
    const r = translate('Inhale 2 ml via nebulizer daily', 'UNKNOWN DRUG');
    expect(r.primarySig).toBe('1V NEB QD');
    expect(r.abnormalities).toContainEqual(expect.objectContaining({
      id: 'nebulizer_vial_review', tier: 'uncorrected_gap', message: expect.stringContaining('2 ML'),
    }));
  });
  it('uses the source schedule over an old default NEB dose template', () => {
    expect(translate('Inhale 2 ml via nebulizer twice daily', undefined, 'ADM 2ML NEB QD').primarySig).toBe('1V NEB BID');
  });
  it('formats both routine and PRN doses independently', () => {
    const r = translate('Inhale 2 mL via nebulizer twice daily AND inhale 2 ml via nebulizer every 6 hours as needed for wheezing');
    expect(r.subOrders.map(o => o.suggestedSig)).toEqual(['1V NEB BID', '1V NEB Q6H PRN FWHZ']);
    expect(r.primarySig).toBe('1V NEB BID **SPLIT** 1V NEB Q6H PRN FWHZ');
  });
  it.each(['Inhale 1/2 vial', 'Use half of one vial', 'Inhale 2 vials', 'Use 2 vials (3 mL)', 'Mix 2 mL with 3 mL',
    'Use 1 to 3 ml', 'Inhale 0.3 mL', 'Inhale 0 ml', 'Use 1 vial or 2 vials', 'Inhale 1-2 vials',
    'Inhale 1 ml or 2 ml', 'Inhale 1 vial and dilute in 3 ml', 'Use 1 vial (2mL) or 3mL'])('leaves %s for manual review, even with saved exclusions', prose => {
    const r = translate(prose + ' via nebulizer daily');
    expect(r.primarySig).not.toMatch(/\b1V\b/);
    expect(r.abnormalities.some(a => a.tier === 'uncorrected_gap')).toBe(true);
    expect(excludedMatches(r.primarySig, cloneDefaultExclusions())).toEqual([]);
  });
  it('preserves an amount inconsistent with the labeled volume', () => {
    expect(translate('Inhale 2.5 ml via nebulizer daily', 'EXAMPLE NEB SOLUTION 1 MG/3 ML').primarySig).toBe('ADM 2.5ML NEB QD');
  });
  it('keeps a metered inhaler distinct even when the word inhale is in the defaults', () => {
    expect(translate('Inhale 2 puffs twice daily', 'EXAMPLE HFA INHALER').primarySig).toBe('2P PO BID');
  });
});

describe('source dosage forms and amounts', () => {
  it.each([
    ['EXAMPLE INHALATION SOLUTION', 'Inhale 3 ml twice daily'],
    ['EXAMPLE INH SOLN', 'Inhale one ampule twice daily'],
    ['EXAMPLE NEB SOLN 2.5 MG/3 ML', 'Inhale 2.5 mg twice daily'],
    ['EXAMPLE NEB SOLN', '2.5 mg neb twice daily'],
    ['EXAMPLE NEB SOLN', 'Use 1 dose twice daily'],
    ['EXAMPLE NEB SOLN', 'Inhale contents of one vial twice daily'],
    ['EXAMPLE NEB SOLN', 'Inhale a unit dose twice daily'],
    ['EXAMPLE NEB SOLN', 'Inhale 2 cc twice daily'],
  ])('renders one routine administration for %s / %s', (drug, prose) => {
    expect(translate(prose, drug).primarySig).toBe('1V NEB BID');
  });

  it.each([
    ['EXAMPLE NEB SOLN 2.5 MG/3 ML', 'Inhale 1.25 mg twice daily'],
    ['EXAMPLE NEB SOLN', 'Inhale 2.5 mg/3 ml twice daily'],
    ['EXAMPLE NEB SOLN', 'Inhale 2 vials of 2.5 mg twice daily'],
    ['EXAMPLE NEB SOLN', 'Inhale 1 or 2 doses twice daily'],
    ['EXAMPLE NEB SOLN', 'Use 2 cc to 3 cc twice daily'],
    ['EXAMPLE NEB SOLN', 'Use 3 ml from a multidose bottle twice daily'],
    ['ALBUTEROL 0.083% INHALATION SOLUTION 2.5MG/3ML', 'Inhale 1.25 mg (3 ml) twice daily'],
    ['EXAMPLE NEB SOLN', 'Inhale 2 ml with 1 ml of diluent twice daily'],
  ])('retains conflicting, partial or ambiguous amounts for %s / %s', (drug, prose) => {
    const r = translate(prose, drug);
    expect(r.primarySig).not.toMatch(/^1V\b/);
    expect(r.abnormalities.some(a => a.tier !== 'applied_correction')).toBe(true);
  });
});

it.each(['3ML', 'Inhale 2 ml via nebulizer', 'Use one vial', '1V NEB'])('formats %s without inventing a frequency', prose => {
  const r = translate(prose, 'EXAMPLE NEBU');
  expect(r.primarySig).toBe('1V NEB');
  expect(r.abnormalities.some(a => a.title === 'Missing Frequency')).toBe(true);
});
it('retains unfamiliar timing for manual translation', () => {
  expect(translate('Use 2 ml via nebulizer on odd days only').primarySig).toContain('ODD DAYS ONLY');
});
