import { expect, it } from 'vitest';
import { copyBlockReason, reviewStamp } from '../src/lib/reviewPolicy';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';
import { translateFreeTextSig } from '../src/lib/sigEngine';
import { fitSlidingScaleBudget, measureSlidingScaleBudget } from '../src/lib/clinical/slidingScaleBudget';

const drug = 'Synthetic insulin';
const run = (rawProse: string) => translateClinicalSig({
  id: 'test', pon: 'test', rawProse, drugName: drug, sourceFormat: 'manual_text', primaryDiagnosisDescription: 'Diabetes mellitus',
});

it('produces the complete site example including zero, a call-only band, and the purpose of the call', () => {
  const raw = 'Sliding scale: 70 - 200 = 0 units less than 70 notify MD; 201-250 = 2 units give 2 units; 251-300=4U administer 4 units; 301 - 350 = 6 units give 6 units; 351-400 = 10 units; 401-1000 = 0 units call MD for further medical orders, SQ before meals and at bedtime for diabetes sliding scale';
  const expected = 'CBS ACHS SS <70=CALL MD;70-200=0U;201-250=2U;251-300=4U;301-350=6U;351-400=10U;401-1000=0U&CALL MD FOR FURTHER MEDICAL ORDERS';
  expect(run(raw).primarySig).toBe(expected);
  expect(translateFreeTextSig(raw, { drug }).sig).toBe(expected);
  expect(measureSlidingScaleBudget([expected])).toMatchObject({ estimatedExpandedLength: 229, overLimit: false });
});

it('retains a paired recipient when it fits and shortens only under pressure', () => {
  const raw = 'Sliding scale SQ BID: 10-100=0 units; if BG above 100 please give 1.5 units and notify MD / NP';
  const expected = 'CBS BID SS 10-100=0U;>100=1.5U&CALL MD/NP';
  expect(run(raw).primarySig).toBe(expected);
  const compact = fitSlidingScaleBudget([expected], measureSlidingScaleBudget([expected]).estimatedExpandedLength - 1);
  expect(compact.concessions).toEqual(['recipient']);
  expect(compact.parts[0]).toBe(expected.replace('/NP', ''));
});

it('separates two independent schedules without sharing doses or losing low actions', () => {
  const table = (dose: number, schedule: string) => 'Inject per sliding scale: 65-100=0 units for BS <65 follow hypoglycemic protocol and call MD; 101+=' + dose + ' units, SQ ' + schedule + ' for DM';
  const raw = table(2, 'before meals') + ' AND ' + table(1, 'at bedtime');
  const result = run(raw);
  expect(result.subOrders).toHaveLength(2);
  expect(result.subOrders[0].suggestedSig).toMatch(/ AC .*<65=HYPOGLYCEMIC PROTOCOL&CALL MD;65-100=0U;101\+=2U$/);
  expect(result.subOrders[1].suggestedSig).toMatch(/ QHS .*<65=HYPOGLYCEMIC PROTOCOL&CALL MD;65-100=0U;101\+=1U$/);
  expect(translateFreeTextSig(raw, { drug }).sig).toBe(result.primarySig);
});

it('separates a following scheduled dose from a scale without changing a glucose boundary', () => {
  const result = run('Inject per sliding scale: 110-159=1; 160+=2 units, SQ before meals AND inject 5 units SQ at bedtime');
  expect(result.subOrders[0].suggestedSig).toBe('CBS AC SS 110-159=1U;160+=2U');
  expect(result.subOrders[1].suggestedSig).toMatch(/5 ?UN? SQ QHS/);
});

it('keeps a delayed conditional call separate from the common recheck', () => {
  const result = run('Sliding scale: 90-160=0 units;161+=2 units notify MD in two hours if blood sugar has not improved, SQ daily. Recheck blood sugar two hours after any intervention');
  expect(result.primarySig).toContain('161+=2U&CALL MD IN 2H IF BS NOT IMPROVED. RECHECK BS 2H AFTER ANY INTERVENTION');
});

it('does not discard a conflicting repeated amount', () => {
  const result = run('Sliding scale SQ BID: 90-160=0 units;161+=2 units give 3 units');
  expect(result.abnormalities.map(a => a.id)).toContain('incomplete_sliding_scale');
  expect(result.primarySig).toContain('GIVE 3 UNITS');
});

it('respects structured AND evidence for two explicit tables and keeps conflicting evidence under review', () => {
  const input = { id: 'pair', pon: 'test', drugName: drug, sourceFormat: 'ncpdp_xml' as const,
    rawProse: 'Sliding scale SQ AC: 90-150=0 units;151+=2 units AND inject per sliding scale SQ QHS: 90-150=0 units;151+=1 unit' };
  const structuredSig = { instructionCount: 2, relationship: 'AND' as const };
  const result = translateClinicalSig({ ...input, structuredSig });
  expect(result.primarySig).toBe('CBS AC SS 90-150=0U;151+=2U **SPLIT** CBS QHS SS 90-150=0U;151+=1U');
  for (const evidence of [{ ...structuredSig, instructionCount: 3 }, { ...structuredSig, relationship: 'OR' as const },
    { ...structuredSig, relationship: 'THEN' as const }, { instructionCount: 1, relationship: 'single' as const }]) {
    expect(translateClinicalSig({ ...input, structuredSig: evidence }).abnormalities[0].id).toBe('structured_sig_split_review');
  }
});

it('only uses an explicitly written dose when a broken repetition has the identical threshold', () => {
  const raw = 'Sliding scale: 110-159=1 unit;160+=3 units 160 and higher give ^ units, SQ TID';
  const result = run(raw);
  expect(result.primarySig).toBe('CBS TID SS 110-159=1U;160+=3U');
  expect(result.abnormalities).toContainEqual(expect.objectContaining({ id: 'unresolved_scale_echo', tier: 'uncorrected_gap', trigger: '160 AND HIGHER GIVE ^ UNITS' }));
  expect(run(raw.replace('160 and', '170 and')).abnormalities.map(a => a.id)).toContain('incomplete_sliding_scale');
});

it('recovers a clear low-glucose rescue band with stray zero noise as a best-effort warning without blocking', () => {
  const raw = 'Sliding scale SQ QID: 150-199=1 unit 70 < call MD and follow hypoglycemic protocol150 < 0;200-249=2 unites;250-299=4 units;300-349=5 units;350+=6 unites Call MD';
  const result = run(raw);
  expect(result.primarySig).toBe('CBS QID SS <70=HYPOGLYCEMIC PROTOCOL&CALL MD;150-199=1U;200-249=2U;250-299=4U;300-349=5U;350+=6U&CALL MD');
  expect(result.abnormalities).toContainEqual(expect.objectContaining({
    id: 'sliding_scale_noise_removed',
    tier: 'uncorrected_gap',
    trigger: '70 < CALL MD AND FOLLOW HYPOGLYCEMIC PROTOCOL150 < 0',
  }));
  expect(result.abnormalities.map(a => a.id)).not.toContain('unresolved_scale_threshold');
  expect(copyBlockReason(raw, result.primarySig, [], reviewStamp(raw, result.primarySig, []))).toBeUndefined();
});

it('retains clear cells and blocks when stray text could be a real dose, threshold, or ambiguous comparison', () => {
  const cases = [
    // Unrecognized generic protocol wording
    {
      raw: 'Sliding scale SQ TID: 130-179=1 unit 65 < call MD and follow protocol130 < 0;180-229=2 units;230+=4 units',
      trigger: '65 < CALL MD AND FOLLOW PROTOCOL130 < 0',
    },
    // Stray non-zero number could be a real dose
    {
      raw: 'Sliding scale SQ TID: 130-179=1 unit 65 < call MD and follow hypoglycemic protocol130 < 2;180-229=2 units;230+=4 units',
      trigger: '65 < CALL MD AND FOLLOW HYPOGLYCEMIC PROTOCOL130 < 2',
    },
    // Stray text could be another range/threshold
    {
      raw: 'Sliding scale SQ TID: 130-179=1 unit 65 < call MD and follow hypoglycemic protocol 100-129=0;180-229=2 units;230+=4 units',
      trigger: '65 < CALL MD AND FOLLOW HYPOGLYCEMIC PROTOCOL 100-129=0',
    },
    // Opposite comparator direction is ambiguous
    {
      raw: 'Sliding scale SQ TID: 130-179=1 unit 65 > call MD and follow hypoglycemic protocol130 < 0;180-229=2 units;230+=4 units',
      trigger: '65 > CALL MD AND FOLLOW HYPOGLYCEMIC PROTOCOL130 < 0',
    },
    // Threshold not below the adjacent dose band
    {
      raw: 'Sliding scale SQ TID: 130-179=1 unit 140 < call MD and follow hypoglycemic protocol130 < 0;180-229=2 units;230+=4 units',
      trigger: '140 < CALL MD AND FOLLOW HYPOGLYCEMIC PROTOCOL130 < 0',
    },
  ];
  for (const { raw, trigger } of cases) {
    const result = run(raw);
    expect(result.primarySig).toBe('CBS TID SS [VERIFY THRESHOLD] 130-179=1U;180-229=2U;230+=4U');
    expect(result.abnormalities).toContainEqual(expect.objectContaining({ id: 'unresolved_scale_threshold', trigger }));
    expect(copyBlockReason(raw, result.primarySig, [], reviewStamp(raw, result.primarySig, []))).toContain('incomplete glucose comparison');
  }
});

it('keeps the stricter call condition without a second copy of an overlapping high dose', () => {
  const result = run('Sliding scale SQ TID: 100-179=1 unit;180+=2 units over 180 give 2 units and call provider');
  expect(result.primarySig).toBe('CBS TID SS 100-179=1U;180+=2U;>180=CALL MD');
  expect(result.abnormalities.map(a => a.id)).toContain('sliding_scale_overlap');
});

it('retains a decimal dose and never drops a course as a diagnosis concession', () => {
  expect(run('Sliding scale SQ TID: 100-179=.5 units;180+=1 unit').primarySig).toBe('CBS TID SS 100-179=0.5U;180+=1U');
  expect(fitSlidingScaleBudget(['CBS TID SS 100-179=0.5U;180+=1U X7D'], 20).parts[0]).toContain(' X7D');
});
