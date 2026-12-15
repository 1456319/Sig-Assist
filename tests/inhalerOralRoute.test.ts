import { expect, it } from 'vitest';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';

it.each([
  'Inhale 3 puffs orally twice daily.',
  '3 puff inhale orally twice daily.',
  'Use 3 inhalations by mouth twice daily.',
])('uses the site PO code for an identified inhaler with an explicit puff count: %s', rawProse => {
  const result = translateClinicalSig({ id: 'SYN-ORAL-INHALATION', pon: 'SYN-ORAL-INHALATION', drugName: 'SYNTHETIC HFA INHALER', rawProse, sourceFormat: 'manual_text' });
  expect(result.primarySig).toBe('3P PO BID');
  expect(result.abnormalities).toContainEqual(expect.objectContaining({ id: 'site_inhaler_puff_code', trigger: rawProse }));
});

it.each([
  ['SYNTHETIC NEBULIZER SOLUTION', 'Inhale 1 vial via nebulizer twice daily.', '1V NEB BID'],
  ['SYNTHETIC NASAL SPRAY', 'Use 2 sprays in each nostril twice daily.', '2SP ENOS BID'],
])('keeps each non-inhaler product on its own route: %s', (drugName, rawProse, expected) => {
  const result = translateClinicalSig({ id: 'SYN-OTHER-ROUTE', drugName, rawProse, sourceFormat: 'manual_text' });
  expect(result.primarySig).toBe(expected);
});

it('keeps a genuine oral tablet route unchanged', () => {
  expect(translateClinicalSig({ id: 'SYN-ORAL', pon: 'SYN-ORAL', drugName: 'SYNTHETIC TABLET 25 MG', rawProse: 'Take 3 tablets orally twice daily.', sourceFormat: 'manual_text' }).primarySig).toBe('3T (75MG) PO BID');
});

it('retains a puff range for review instead of picking an endpoint', () => {
  const rawProse = 'Inhale 1 to 2 puffs twice daily.';
  const result = translateClinicalSig({ id: 'SYN-PUFF-RANGE', drugName: 'SYNTHETIC HFA INHALER', rawProse, sourceFormat: 'manual_text' });
  expect(result.primarySig).toMatch(/1 (?:TO|-) 2 PUFFS/);
  expect(result.abnormalities).toContainEqual(expect.objectContaining({ tier: 'uncorrected_gap' }));
});
