import { describe, expect, it } from 'vitest';
import { calculateDoseAndVolume } from '../src/lib/clinical/doseCalculator';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';

const translate = (drugName: string, rawProse: string) => translateClinicalSig({
  id: 'synthetic-comma-dose', pon: 'SYNTHETIC', drugName, rawProse, sourceFormat: 'manual_text',
});

describe('single comma-delimited oral mass doses with verified solid strength', () => {
  it.each([
    ['Synthetic 75 mg capsule', '75 mg, oral, Every 6 Hours - PRN', '1C PO Q6H PRN'],
    ['Synthetic 40 mg tablet', '80 mg, oral, Every 12 Hours', '2T (80MG) PO Q12H'],
    ['Synthetic 10 mg tablet', '5 mg, oral, Once A Day', '1/2T (5MG) PO QD'],
    ['Synthetic 50 mcg tablet', '0.05 mg, oral, Once A Day', '1T PO QD'],
  ])('calculates the existing quantity for %s', (drug, source, sig) => {
    const result = translate(drug, source);
    expect(result.primarySig).toBe(sig);
    expect(result.abnormalities.some(finding => finding.id === 'solid_quantity_from_strength')).toBe(true);
  });

  it('retains the source indication, course and supplemental instruction', () => {
    const source = '75 mg, oral, Every 6 Hours - PRN for condition for 4 days. Notify provider if symptoms persist.';
    const result = translate('Synthetic 75 mg capsule', source);
    expect(result.primarySig).toContain('1C PO Q6H PRN');
    expect(result.primarySig).toContain('FOR CONDITION');
    expect(result.primarySig).toContain('X4D');
    expect(result.primarySig).toContain('NOTIFY PROVIDER IF SYMPTOMS PERSIST');
  });

  it.each([
    ['Synthetic capsule', '75 mg, oral, Every 6 Hours'],
    ['Synthetic 75 mg/25 mg capsule', '75 mg, oral, Every 6 Hours'],
    ['Synthetic 75 mg capsule', '37.5 mg, oral, Every 6 Hours'],
    ['Synthetic 10 mg ER tablet', '5 mg, oral, Once A Day'],
    ['Synthetic 75 mg capsule', '0 mg, oral, Every 6 Hours'],
    ['Synthetic 75 mg capsule', '-75 mg, oral, Every 6 Hours'],
    ['Synthetic 75 mg capsule', '75-150 mg, oral, Every 6 Hours'],
    ['Synthetic 75 mg capsule', '75 mg, intravenous, Every 6 Hours'],
    ['Synthetic 75 mg capsule', '75 mg, Every 6 Hours'],
    ['Synthetic 75 mg capsule', '75 mg, oral, Every 6 Hours via G-Tube'],
    ['Synthetic 75 mg capsule', '75 mg, oral, Every 6 Hours intravenously'],
    ['Synthetic 75 mg capsule', '75 mg, oral, Every 6 Hours subcutaneously'],
    ['Synthetic 75 mg capsule', '75 mg, oral, Every 6 Hours SL'],
    ['Synthetic 75 mg/5ml solution', '75 mg, oral, Every 6 Hours'],
  ])('does not invent a solid quantity for unsupported or conflicting input: %s / %s', (drug, source) => {
    expect(calculateDoseAndVolume(drug, source).requiresManualTranslation).toBe(true);
  });

  it('keeps a multi-dose source in manual review without guessing which mass owns the schedule', () => {
    const source = '75 mg, oral, Once A Day, 150 mg for 1 day, then 75 mg daily for 3 days';
    const dose = calculateDoseAndVolume('Synthetic 75 mg capsule', source);
    expect(dose.requiresManualTranslation).toBe(true);
    const result = translate('Synthetic 75 mg capsule', source);
    expect(result.primarySig).toContain('150 MG');
    expect(result.primarySig).toContain('75 MG');
    expect(result.primarySig).toContain('THEN');
  });

  it('keeps both conflicting routes visible in the manual-review SIG', () => {
    const result = translate('Synthetic 75 mg capsule', '75 mg, oral, Every 6 Hours intravenously');
    expect(result.primarySig).toMatch(/\b(?:ORAL|PO)\b/);
    expect(result.primarySig).toMatch(/\b(?:INTRAVENOUSLY|IV)\b/);
    expect(result.abnormalities.some(finding => finding.title === 'Conflicting Oral Routes')).toBe(true);
  });

  it('retains an unrecognized schedule qualifier rather than dropping it during quantity conversion', () => {
    const source = '75 mg, oral, Every 6 Hours on alternating days';
    expect(calculateDoseAndVolume('Synthetic 75 mg capsule', source).requiresManualTranslation).toBe(true);
    expect(translate('Synthetic 75 mg capsule', source).primarySig).toContain('ON ALTERNATING DAYS');
  });
});
