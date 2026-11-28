import { describe, expect, it } from 'vitest';
import { calculateDoseAndVolume } from '../src/lib/clinical/doseCalculator';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';

const drug = 'Synthetic Oral Gel 20 GM/40ML';

describe('explicitly labeled oral gels with measured oral doses', () => {
  it.each(['Give 10 ml by mouth', 'Take 10 milliliters orally', 'Administer ten milliliters PO'])('uses the existing volume/concentration calculation for %s', dose => {
    expect(calculateDoseAndVolume(drug, `${dose} every 6 hours as needed for condition`))
      .toMatchObject({ doseToken: 'ADM 10ML (5GM)', routeToken: 'PO' });
  });

  it('retains frequency, PRN indication, course and later instructions', () => {
    const rawProse = 'Give 10 ml by mouth every 6 hours as needed for condition for 4 days. Notify provider if symptoms persist.';
    const result = translateClinicalSig({ id: 'synthetic-oral-gel', pon: 'SYNTHETIC', drugName: drug, rawProse, sourceFormat: 'manual_text' });
    expect(result.primarySig).toContain('ADM 10ML (5GM) PO Q6H PRN');
    expect(result.primarySig).toContain('X4D');
    expect(result.primarySig).toContain('FOR CONDITION');
    expect(result.primarySig).toContain('NOTIFY PROVIDER IF SYMPTOMS PERSIST');
    expect(result.abnormalities.some(finding => finding.title === 'Conflicting Topical Route')).toBe(false);
  });

  it.each([
    'Apply 10 ml topically daily',
    'Give 10 ml via G-Tube daily',
    'Give 10 ml sublingually daily',
    'Give 10 ml by mouth subcutaneously daily',
    'Give 10 ml by mouth rectally daily',
    'Give 10 ml by mouth by inhalation daily',
    'Give 10 ml by mouth buccally daily',
    'Give 1 tube by mouth daily',
    'Give by mouth daily',
    'Give 10-20 ml by mouth daily',
    'Give 0 ml by mouth daily',
    'Give -10 ml by mouth daily',
  ])('retains review for missing/variable doses or unsupported routes: %s', source => {
    expect(calculateDoseAndVolume(drug, source).requiresManualTranslation).toBe(true);
  });

  it('keeps an unspecified gel topical and does not infer it is an oral product', () => {
    expect(calculateDoseAndVolume('Synthetic Gel 2 %', 'Apply to left knee topically daily'))
      .toMatchObject({ doseToken: 'AP', routeToken: 'TPCL' });
    expect(calculateDoseAndVolume('Synthetic Gel 2 %', 'Give 10 ml by mouth daily').requiresManualTranslation).toBe(true);
  });

  it('does not resolve contradictory oral/topical product labeling', () => {
    expect(calculateDoseAndVolume('Synthetic Topical Oral Gel 20 GM/40ML', 'Give 10 ml by mouth daily').requiresManualTranslation).toBe(true);
  });
});
