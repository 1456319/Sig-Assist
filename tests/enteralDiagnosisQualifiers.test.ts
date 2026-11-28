import { describe, expect, it } from 'vitest';
import { calculateDoseAndVolume } from '../src/lib/clinical/doseCalculator';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';

const drug = 'Synthetic Oral Tablet 8 MG';
const translate = (rawProse: string) => translateClinicalSig({
  id: 'synthetic-enteral', pon: 'SYNTHETIC', drugName: drug, rawProse, sourceFormat: 'manual_text',
});

describe('diagnostic qualifiers do not negate the explicitly ordered enteral route', () => {
  it.each([
    ['via G-Tube', 'GT'], ['via PEG-Tube', 'PEGT'], ['through J tube', 'JT'],
    ['per the NG tube', 'NG'], ['enterally', 'ETUBE'],
  ])('keeps the stated route %s when the diagnosis is not elsewhere classified', (wording, route) => {
    const source = `Give 8 mg ${wording} once daily for condition not elsewhere classified`;
    const result = calculateDoseAndVolume(drug, source);
    expect(result.doseToken).toBe('1T');
    expect(result.routeToken).toBe(route);
    expect(result.requiresManualTranslation).not.toBe(true);
    const complete = translate(source);
    expect(complete.primarySig).toContain(`1T ${route} QD`);
    expect(complete.primarySig).toContain('NOT ELSEWHERE CLASSIFIED');
    expect(complete.abnormalities.some(finding => finding.title === 'Conflicting Enteral Routes')).toBe(false);
  });

  it.each(['without complications', 'without complication'])('keeps the complete diagnosis qualifier %s', qualifier => {
    const source = `Give 8 mg via G-Tube once daily for condition ${qualifier}`;
    expect(calculateDoseAndVolume(drug, source)).toMatchObject({ doseToken: '1T', routeToken: 'GT' });
    expect(translate(source).primarySig).toContain(qualifier.toUpperCase());
  });

  it.each([
    'Give 8 mg not via G-Tube daily for condition',
    'Give 8 mg via G-Tube daily for condition; avoid using the tube',
    'Give 8 mg via G-Tube without water daily for condition',
    'Give 8 mg by mouth via G-Tube once daily for condition not elsewhere classified',
    'Give 8 mg sublingually via G-Tube once daily for condition without complications',
    'Give 8 mg via G-Tube and via J-Tube once daily for condition without complications',
    'Give 8 mg via G-Tube once daily for condition without complications, not via the tube',
    'Give 8 mg via G-Tube once daily for condition not elsewhere classified without dilution',
    'Give 8 mg via G-Tube once daily for condition not otherwise specified',
    'Give 8 mg via G-Tube not elsewhere classified once daily',
  ])('retains manual review for actual route conflicts or unresolved negation: %s', source => {
    const result = calculateDoseAndVolume(drug, source);
    expect(result.requiresManualTranslation).toBe(true);
    expect(result.doseToken).toBe('');
    expect(result.routeToken).toBe('');
    expect(result.abnormalities.some(finding => finding.title === 'Conflicting Enteral Routes')).toBe(true);
  });

  it('retains a negative administration instruction in the full translation', () => {
    const source = 'Give 8 mg via G-Tube once daily for condition not elsewhere classified. Do not crush.';
    const result = translate(source);
    expect(result.primarySig).toContain('NOT ELSEWHERE CLASSIFIED');
    expect(result.primarySig).toContain('DO NOT CRUSH');
    expect(result.abnormalities.some(finding => finding.title === 'Additional Instructions Require Review')).toBe(true);
  });
});
