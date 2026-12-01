import { describe, expect, it } from 'vitest';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';
import { parseSlidingScale } from '../src/lib/clinical/slidingScale';
import { parseProseSlidingScale } from '../src/lib/clinical/slidingScaleProse';
import { measureSlidingScaleBudget } from '../src/lib/clinical/slidingScaleBudget';
import { copyBlockReason, currentScaleBudget, reviewStamp } from '../src/lib/reviewPolicy';

describe('sliding-scale parsing improvements (v0.1.35)', () => {
  it('parses compound MORE THAN / LESS THAN call-MD thresholds and diabetic indication', () => {
    const raw =
      'Inject as per sliding scale: if 180 - 240 = 2 units; 241 - 300 = 4 units; 301 - 360 = 6 units Call MD if blood sugar more than 360 or less than 65, subcutaneously before meals and at bedtime for diabetic';
    const result = translateClinicalSig({
      id: 'SYN-SS-COMPOUND-CALL',
      drugName: 'SYNTHETIC RAPID INSULIN PEN 100 UNIT/ML',
      rawProse: raw,
      sourceFormat: 'manual_text',
    });
    expect(result.primarySig).toContain('CBS ACHS SS <65=CALL MD;180-240=2U;241-300=4U;301-360=6U;>360=CALL MD');
    expect(result.abnormalities.some(a => a.id === 'incomplete_sliding_scale')).toBe(false);
    expect(result.abnormalities.some(a => a.id === 'sliding_scale_budget_exceeded')).toBe(false);
  });

  it('normalizes BELOW/ABOVE with mg/dL thresholds without mistaking glucose units for dose mass', () => {
    const raw =
      'Inject as per sliding scale: if 180 - 240 = 2 units If BS is below 65mg/dL, call MD; 241 - 300 = 4 units; 301 - 360 = 6 units if BS is above 360 call MD, subcutaneously before meals and at bedtime for DM';
    const result = translateClinicalSig({
      id: 'SYN-SS-BELOW-MGDL',
      drugName: 'SYNTHETIC RAPID INSULIN VIAL 100 UNIT/ML',
      rawProse: raw,
      sourceFormat: 'manual_text',
    });
    expect(result.primarySig).toContain('CBS ACHS SS <65=CALL MD;180-240=2U;241-300=4U;301-360=6U;>360=CALL MD');
    expect(result.abnormalities.some(a => a.id === 'incomplete_sliding_scale')).toBe(false);
  });

  it('still rejects genuine mass/volume scale doses as incomplete', () => {
    const parsed = parseSlidingScale('Sliding scale SQ TID: 151-200=2 units; 201+=4 mg/dL');
    expect(parsed.incomplete).toBe(true);
  });

  it('parses one-time-only sliding scales with redundant inline inject/subQ prose and trailing duration', () => {
    const raw =
      'Inject as per sliding scale: if 180 - 240 = 2 inject 2 units subcutaneously once.; 241 - 300 = 4 inject subQ, subcutaneously one time only for 1 Day';
    const result = translateClinicalSig({
      id: 'SYN-SS-ONE-TIME',
      drugName: 'SYNTHETIC RAPID INSULIN PEN 100 UNIT/ML',
      rawProse: raw,
      sourceFormat: 'manual_text',
    });
    expect(result.primarySig).toBe('CBS X1 ONLY SS 180-240=2U;241-300=4U X1D');
    expect(result.abnormalities.some(a => a.id === 'incomplete_sliding_scale')).toBe(false);
  });

  it('splits scheduled insulin AND sliding scale and converts MDD units to NTE U/DAY before exclusions', () => {
    const raw =
      'Inject 8 unit subcutaneously three times a day for DM If BS is less than 65mg/dl. Hold insulin and notify MD  AND  Inject as per sliding scale: if 0 - 150 = 0; 151 - 200 = 1; 201 - 250 = 2; 251+ = 3, subcutaneously three times a day for DM administer sliding scale insulin in addition to the scheduled RapidPen 8units Subcutaneously three times daily.MDD 45units';
    const result = translateClinicalSig(
      {
        id: 'SYN-SS-SCHED-AND-SCALE',
        drugName: 'SYNTHETIC RAPID INSULIN PEN 100 UNIT/ML',
        rawProse: raw,
        sourceFormat: 'manual_text',
      },
      {
        exclusions: [{ kind: 'code', value: 'MDD', replacement: 'MAJOR DEPRESSIVE DISORDER' }],
      }
    );
    expect(result.subOrders).toHaveLength(2);
    expect(result.subOrders[0].suggestedSig).toContain('INJ 8 UN SQ TID');
    expect(result.subOrders[0].suggestedSig).toContain('HOLD INSULIN AND NOTIFY MD');
    expect(result.subOrders[1].suggestedSig).toMatch(/(?:CBS|C\.B\.S\.) TID (?:SS|S\.S\.) 0-150=0U;151-200=1U;201-250=2U;251\+=3U/);
    expect(result.subOrders[1].suggestedSig).toContain('NTE 45U/DAY');
    expect(result.subOrders[1].suggestedSig).toContain('IN ADDITION TO SCHEDULED 8U DOSE');
    expect(result.primarySig).not.toContain('MAJOR DEPRESSIVE DISORDER');
    expect(result.subOrders[1].abnormalities.some(a => a.id === 'incomplete_sliding_scale')).toBe(false);
    const parts = result.subOrders.map(order => order.suggestedSig);
    const budget = measureSlidingScaleBudget(parts);
    expect(budget.overLimit).toBe(true);
    expect(result.abnormalities).toContainEqual(expect.objectContaining({ id: 'sliding_scale_budget_exceeded' }));
  });

  it('blocks a split group after a long edit and permits recovery after review', () => {
    const raw = 'Inject 3 units SQ every morning AND Inject per sliding scale SQ every morning: 150-200=1 unit;201+=2 units';
    const drug = 'SYNTHETIC RAPID INSULIN PEN';
    const result = translateClinicalSig({ id: 'SYN-GROUP-RECOVERY', drugName: drug, rawProse: raw, sourceFormat: 'manual_text' });
    const parts = result.subOrders.map(order => order.suggestedSig);
    expect(parts).toHaveLength(2);
    const budget = measureSlidingScaleBudget(parts);
    expect(budget.overLimit).toBe(false);
    expect(currentScaleBudget(raw, drug, parts, parts)).toEqual(budget);
    const edited = [`${parts[0]} ${'X'.repeat(199)}`, parts[1]];
    const approved = reviewStamp(raw, parts[1], []);
    expect(copyBlockReason(raw, parts[1], [], approved, false, 0, currentScaleBudget(raw, drug, parts, edited))).toContain('group exceeds 199');
    expect(copyBlockReason(raw, parts[1], [], undefined, false, 0, currentScaleBudget(raw, drug, parts, parts))).toContain('Review the current order');
    expect(copyBlockReason(raw, parts[1], [], approved, false, 0, currentScaleBudget(raw, drug, parts, parts))).toBeUndefined();
  });

  it('does not hoist a band-specific course to the common scale schedule', () => {
    const source = 'Inject per sliding scale SQ BID: 150-200=1 unit; 201+=2 units and recheck in 2 hours for 2 days';
    const parsed = parseProseSlidingScale(source);
    expect(parsed.incomplete).toBe(true);
    expect(parsed.schedule).not.toContain('FOR 2 DAYS');
    expect(parsed.abnormalities).toContainEqual(expect.objectContaining({ id: 'incomplete_sliding_scale', trigger: source }));
  });

  it('preserves once when it qualifies rechecking in a one-time scale', () => {
    const parsed = parseProseSlidingScale('Inject per sliding scale: 150-200=1 unit; 201+=2 units and recheck once in 2 hours, subcutaneously one time only for 1 day');
    expect(parsed.bands).toContain('RECHECK ONCE IN 2 HOURS');
  });

  it('retains an unverified scheduled-plus-scale combination for review', () => {
    const rawProse = 'Take 1 tablet by mouth daily AND Inject as per sliding scale: 150-200=1 unit;201+=2 units SQ BID';
    const result = translateClinicalSig({
      id: 'SYN-UNVERIFIED-SCALE-SPLIT',
      drugName: 'SYNTHETIC TABLET 25 MG',
      rawProse,
      sourceFormat: 'manual_text',
    });
    expect(result.subOrders).toHaveLength(1);
    expect(result.primarySig).toContain(rawProse.toUpperCase());
    expect(result.abnormalities).toContainEqual(expect.objectContaining({ id: 'unverified_scheduled_scale_regimens' }));
  });
});

describe('recording 5 clinical translation fixes (v0.1.35)', () => {
  it('preserves PRN indication continuation and hospice context after an inline duration', () => {
    const mapped = translateClinicalSig({
      id: 'SYN-PRN-SPLIT-IND-MAPPED',
      drugName: 'SYNTHETIC ANXIOLYTIC TABLET 0.5 MG',
      rawProse: 'Give 1 tablet by mouth every 2 hours as needed for Anxiety for 7 Days or agitation, hospice patient',
      sourceFormat: 'manual_text',
    });
    expect(mapped.primarySig).toBe('1T PO Q2H PRN FANX OR FAGT (HOSPICE) X7D');

    const unmapped = translateClinicalSig({
      id: 'SYN-PRN-SPLIT-IND-UNMAPPED',
      drugName: 'SYNTHETIC ANXIOLYTIC TABLET 0.5 MG',
      rawProse: 'Give 1 tablet by mouth every 2 hours as needed for Anxiety for 7 Days or paranoia, hospice patient',
      sourceFormat: 'manual_text',
    });
    expect(unmapped.primarySig).toBe('1T PO Q2H PRN FANX OR PARANOIA (HOSPICE) X7D');
  });

  it('keeps ordinary indication + duration unchanged', () => {
    const result = translateClinicalSig({
      id: 'SYN-PRN-ORDINARY',
      drugName: 'SYNTHETIC ANXIOLYTIC TABLET 0.5 MG',
      rawProse: 'Give 1 tablet by mouth every 4 hours as needed for Anxiety for 7 Days',
      sourceFormat: 'manual_text',
    });
    expect(result.primarySig).toBe('1T PO Q4H PRN FANX X7D');
  });

  it('applies the 12ON lidocaine patch template to 4% Salonpas patches', () => {
    const result = translateClinicalSig({
      id: 'SYN-SALONPAS-4',
      drugName: 'Salonpas Lidocaine Pain Relieving Topical Patch 4 %',
      rawProse: 'Apply to right shoulder topically one time a day for Pain remove in the pm',
      sourceFormat: 'manual_text',
    });
    expect(result.primarySig).toContain('1PA TPCL TO RIGHT SHOULDER QD');
    expect(result.primarySig).toContain('12ON');
  });

  it.each(['Salonpas Pain Relieving Topical Patch', 'Salonpas Menthol Topical Patch 4 %'])('does not infer lidocaine from the Salonpas brand: %s', drugName => {
    const result = translateClinicalSig({
      id: 'SYN-SALONPAS-MENTHOL',
      drugName,
      rawProse: 'Apply to right shoulder topically one time a day for Pain',
      sourceFormat: 'manual_text',
    });
    expect(result.primarySig).not.toContain('12ON');
  });

  it('retains the source directions when a 4% Salonpas patch lacks an active ingredient', () => {
    const rawProse = 'Apply one patch topically daily and remove at bedtime.';
    const result = translateClinicalSig({
      id: 'SYN-SALONPAS-UNVERIFIED',
      drugName: 'Salonpas Pain Relieving Topical Patch 4 %',
      rawProse,
      sourceFormat: 'manual_text',
    });
    expect(result.primarySig).toBe(rawProse.toUpperCase());
    expect(result.abnormalities).toContainEqual(expect.objectContaining({ id: 'unverified_patch_ingredient' }));
  });

  it('deduplicates repeated patch application sentences on lidocaine 4% patches', () => {
    const result = translateClinicalSig({
      id: 'SYN-LIDOCAINE-DUP',
      drugName: 'Lidocaine Topical Patch 4 %',
      rawProse: 'Apply to upper back topically every 24 hours as needed for Back pain apply 1 patch every 24 hours as needed for back pain. remove after 12 hours',
      sourceFormat: 'manual_text',
    });
    expect(result.primarySig).toBe('1PA TPCL TO UPPER BACK Q24H PRN FOR BACK PAIN 12ON');
  });

  it.each([
    'apply 2 patches every 24 hours as needed for back pain',
    'apply 1 patch to lower back topically every 24 hours as needed for back pain',
    'apply 1 patch every 24 hours as needed for back pain then stop',
  ])('retains second patch directions that change an instruction: %s', additional => {
    const result = translateClinicalSig({
      id: 'SYN-LIDOCAINE-NON-DUP',
      drugName: 'Lidocaine Topical Patch 4 %',
      rawProse: `Apply to upper back topically every 24 hours as needed for back pain. ${additional}. Remove after 12 hours.`,
      sourceFormat: 'manual_text',
    });
    expect(result.primarySig).toContain(additional.toUpperCase());
  });
});
