import { describe, expect, it } from 'vitest';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';

function translate(drugName: string, rawProse: string) {
  return translateClinicalSig({ id: 'synthetic-workstation', pon: 'MANUAL_ENTRY', drugName, rawProse, sourceFormat: 'manual_text' });
}

describe('workstation SIG discrepancy regressions', () => {
  it('keeps the interval and shift together in a device direction requiring review', () => {
    const result = translate('EXAMPLE SENSOR DEVICE', 'Use one device during care every day shift every 10 day(s) for monitoring.');
    expect(result.primarySig).toContain('QDQ10D (DURING DAY SHIFT)');
    expect(result.primarySig).not.toMatch(/\bQD SHIFT\b|\bSQ\b/);
    expect(result.primarySig).toContain('FOR MONITORING');
    expect(result.abnormalities.some(f => f.tier === 'uncorrected_gap')).toBe(true);
  });

  it('retains an unsupported shift interval without abbreviating day shift as daily', () => {
    const result = translate('EXAMPLE CARE DEVICE', 'Use one device every day shift every 39 days unless directed otherwise.');
    expect(result.primarySig).toContain('EVERY DAY SHIFT EVERY 39 DAYS UNLESS DIRECTED OTHERWISE');
    expect(result.primarySig).not.toContain('QD SHIFT');
  });

  it('uses one equivalent APAP limit code for a standalone 24-hour instruction', () => {
    const result = translate('ACETAMINOPHEN TAB 325MG', 'Take one tablet by mouth every 8 hours as needed for headache. Please do not exceed 3 grams in 24 hours.');
    expect(result.primarySig).toContain('3GME');
    expect(result.primarySig).not.toMatch(/PLEASE|DO NOT EXCEED/);
  });

  it('leaves an unnamed limit in place for a combination product', () => {
    const result = translate('APAP TAB 325MG WITH CODEINE', 'Take one tablet by mouth every 8 hours as needed for headache. Do not exceed 3 grams in 24 hours.');
    expect(result.primarySig).toContain('DO NOT EXCEED 3 GRAMS IN 24 HOURS');
  });

  it.each([
    ['Do not exceed 3 grams in 48 hours.', 'DO NOT EXCEED 3 GRAMS IN 48 HOURS'],
    ['Do not exceed 2 grams in 24 hours.', 'DO NOT EXCEED 2 GRAMS IN 24 HOURS'],
    ['Do not exceed 3 grams in 24 hours if taking other products.', 'DO NOT EXCEED 3 GRAMS IN 24 HOURS IF TAKING OTHER PRODUCTS'],
  ])('keeps a cap with a different amount, period, or condition: %s', (limit, wording) => {
    const result = translate('ACETAMINOPHEN TAB 325MG', `Take one tablet by mouth every 8 hours as needed for headache. ${limit}`);
    expect(result.primarySig).toContain(wording);
  });
});
