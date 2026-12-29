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

it('splits compound "and or" call thresholds in ascending flanking order without repeating SS or UNIT', () => {
  const result = run(
    'Inject as per sliding scale: if 0 - 200 = 0 unit call MD/NP for BS over 400 and or below 70.; 201 - 250 = 2 unit; 251 - 300 = 4 unit; 301 - 350 = 6 unit; 351 - 400 = 8 unit, subcutaneously with meals for DM 2',
    'Insulin Lispro Injection Solution 100 UNIT/ML'
  );
  expect(result.primarySig).toBe('CBS WMTID SS <70=CALL MD/NP;0-200=0U;201-250=2U;251-300=4U;301-350=6U;351-400=8U;>400=CALL MD/NP');
  expect(result.primarySig).not.toMatch(/\bUNITS?\b/);
});

it('strips trailing ".If Blood Sugar is" clause intros so SS stays intact without &IF BLOOD SUGAR IS leaks', () => {
  const wm = run(
    'Per Sliding Scale, subcutaneous, With Meals, If Blood Sugar is 151 to 200, give 1 Units.If Blood Sugar is 201 to 250, give 2 Units.If Blood Sugar is 251 to 300, give 3 Units.If Blood Sugar is 301 to 350, give 4 Units.If Blood Sugar is 351 to 400, give 5 Units.If Blood Sugar is 401 to 450, give 6 Units.If Blood Sugar is greater than 450, call MD..',
    'Novolog FlexPen U-100 Insulin aspart 100 unit/mL (3 mL) subcutaneous'
  );
  expect(wm.primarySig).toBe('CBS WMTID SS 151-200=1U;201-250=2U;251-300=3U;301-350=4U;351-400=5U;401-450=6U;>450=CALL MD');

  const qid = run(
    'Per Sliding Scale, subcutaneous, Four Times A Day, If Blood Sugar is less than 60, call MD.If Blood Sugar is 200 to 249, give 2 Units.If Blood Sugar is 250 to 299, give 4 Units.If Blood Sugar is 300 to 349, give 6 Units.If Blood Sugar is 350 to 399, give 8 Units.If Blood Sugar is 400 to 449, give 10 Units.If Blood Sugar is 450 to 499, give 12 Units.If Blood Sugar is greater than 499, call MD..',
    'Novolog FlexPen U-100 Insulin aspart 100 unit/mL (3 mL) subcutaneous'
  );
  expect(qid.primarySig).toBe('CBS QID SS <60=CALL MD;200-249=2U;250-299=4U;300-349=6U;350-399=8U;400-449=10U;450-499=12U;>499=CALL MD');
});

it('always flanks CALL MD parameters at both ends of the scale and normalizes BS L<60 or greater than 400', () => {
  const result = run(
    'Inject as per sliding scale: if 151 - 200 = 2u; 201 - 250 = 4u; 251 - 300 = 6u; 301 - 350 = 8u; 351 - 400 = 10u; 401 - 450 = 12u Call MD if BS L<60 or greater than 400, subcutaneously three times a day for DM',
    'HumaLOG KwikPen 100 UNIT/ML Solution pen-injector'
  );
  expect(result.primarySig).toBe('CBS TID SS <60=CALL MD;151-200=2U;201-250=4U;251-300=6U;301-350=8U;351-400=10U;401-450=12U;>400=CALL MD');
});

it('removes trailing redundant "Check BS before meals" without leaving a hanging &CHECK', () => {
  const result = run(
    'Inject as per sliding scale: if 200 - 249 = 2 units <80 give 1mg Glucagon & call MD ; 250 - 299 = 4 units; 300 - 349 = 6 units; 350 - 399 = 8 units 400 and above give 10units & call MD , subcutaneously before meals and at bedtime for diabetes Check BS before meals',
    'Insulin Lispro Injection Solution 100 UNIT/ML'
  );
  expect(result.primarySig).toBe('CBS ACHS SS <80=1ML GLUCAGON IM&CALL MD;200-249=2U;250-299=4U;300-349=6U;350-399=8U;400+=10U&CALL MD');
});

it('formats critical high-glucose recheck parameters and normalizes "notify the physician" to CALL MD', () => {
  const recheck = run(
    'Inject as per sliding scale: if 0 - 149 = 0; 150 - 199 = 2 units; 200 - 249 = 4 units; 250 - 299 = 6 units; 300 - 349 = 8 units; 350 - 399 = 10 units; 400+ Greater than or equal to 400.  Glucose still above 300 after 2 hours notify provider., subcutaneously four times a day',
    'NovoLOG FlexPen Subcutaneous Solution Pen-injector 100 UNIT/ML'
  );
  expect(recheck.primarySig).toBe('CBS QID SS 0-149=0U;150-199=2U;200-249=4U;250-299=6U;300-349=8U;350-399=10U;400+=RECHECK IN 2HOURS. IF STILL >300, CALL MD');

  const physician = run(
    'Inject as per sliding scale: if 201 - 250 = 2 units; 251 - 300 = 4 units; 301 - 350 = 6 units; 351 - 400 = 8 units above 400 inject 10 units notify the physician , subcutaneously before meals for DM',
    'Insulin Lispro Injection Solution 100 UNIT/ML'
  );
  expect(physician.primarySig).toBe('CBS AC SS 201-250=2U;251-300=4U;301-350=6U;351-400=8U;>400=10U&CALL MD');
});

it('concedes FOR BLOOD GLUCOSE first and only drops TAKE WITH NU DOSE as a last-line concession', () => {
  const split = run(
    'Inject 8 unit subcutaneously before meals for blood glucose  AND  Inject as per sliding scale: if 151 - 200 = 2 units; 201 - 250 = 4 units; 251 - 300 = 6 units; 301 - 350 = 8 units; 351 - 400 = 10 units, subcutaneously before meals for blood glucose take with 8 units',
    'NovoLOG FlexPen Subcutaneous Solution Pen-injector 100 UNIT/ML'
  );
  expect(split.primarySig).toBe('INJ 8U SQ TIDAC **SPLIT** CBS AC S.S. 151-200=2U;201-250=4U;251-300=6U;301-350=8U;351-400=10U. TAKE WITH 8U DOSE');

  // When still over budget even after C.B.S., TAKE WITH 8U DOSE is conceded last.
  const tight = fitSlidingScaleBudget(
    ['INJ 8U SQ TIDAC FOR BLOOD GLUCOSE', 'CBS AC SS 151-200=2U;201-250=4U;251-300=6U;301-350=8U;351-400=10U. TAKE WITH 8U DOSE'],
    160
  );
  expect(tight.concessions).toContain('diagnosis');
  expect(tight.concessions[tight.concessions.length - 1]).toBe('companion_note');
  expect(tight.parts[1]).not.toContain('TAKE WITH 8U DOSE');
});

it('preserves ACHS when written as "AC and HS" and handles slash-separated bands cleanly', () => {
  const acAndHs = run(
    'Check blood sugar AC and HS. If BS <150 hold insulin; 150-200 give 2 units; 201-250 give 4 units; 251-300 give 6 units; >300 give 8 units and call MD.',
    'Insulin Lispro 100 UNIT/ML'
  );
  expect(acAndHs.primarySig).toBe('CBS ACHS SS <150=HOLD;150-200=2U;201-250=4U;251-300=6U;>300=8U&CALL MD');

  const slashed = run(
    'Inject SQ ACHS per sliding scale: BS 150-200: 2u / BS 201-250: 4u / BS 251-300: 6u / BS 301-350: 8u / BS >350: 10u & call MD',
    'HumaLOG 100 UNIT/ML'
  );
  expect(slashed.primarySig).toBe('CBS ACHS SS 150-200=2U;201-250=4U;251-300=6U;301-350=8U;>350=10U&CALL MD');
});

it('parses reversed dose-before-range sliding scales without leaking UNITS prose', () => {
  const reversed = run(
    'Inject SQ before meals: Give 2 units for BS 151-200; Give 4 units for BS 201-250; Give 6 units for BS 251-300; Give 8 units for BS 301-350; Call MD if BS <70 or >350.',
    'HumaLOG 100 UNIT/ML'
  );
  expect(reversed.primarySig).toBe('CBS AC SS <70=CALL MD;151-200=2U;201-250=4U;251-300=6U;301-350=8U;>350=CALL MD');
});

it('splits dual-frequency mealtime and bedtime scales and carries shared CALL MD guardrails', () => {
  const dual = run(
    'Before meals: 150-200=2u; 201-250=4u; 251-300=6u; >300=8u. At bedtime: 200-250=2u; 251-300=4u; >300=6u. Call MD if <70 or >400.',
    'NovoLOG 100 UNIT/ML'
  );
  expect(dual.primarySig).toBe(
    'CBS AC SS <70=CALL MD;150-200=2U;201-250=4U;251-300=6U;>300=8U;>400=CALL MD **SPLIT** CBS QHS SS <70=CALL MD;200-250=2U;251-300=4U;>300=6U;>400=CALL MD'
  );
});

it('never double-prefixes already-abbreviated CBS ... SS inputs and normalizes general recheck clauses', () => {
  const juice = run(
    'CBS ACHS SS: <70 give 4oz orange juice, recheck in 15 min, and call MD; 150-200=2u; 201-250=4u; 251-300=6u; >300=8u and call MD.',
    'HumaLOG 100 UNIT/ML'
  );
  expect(juice.primarySig.startsWith('CBS ACHS SS <70')).toBe(true);
  expect(juice.primarySig).not.toContain('CBS ACHS SS CBS ACHS SS');

  const recheck1h = run(
    'CBS TIDAC SS: 150-200=2u; 201-250=4u; 251-300=6u; 301-350=8u; >350=10u. Recheck blood sugar in 1 hour; if still above 350 notify physician.',
    'NovoLOG 100 UNIT/ML'
  );
  expect(recheck1h.primarySig).toBe('CBS TIDAC SS 150-200=2U;201-250=4U;251-300=6U;301-350=8U;>350=10U&RECHECK IN 1HOUR. IF STILL >350, CALL MD');
});

it('flags implausible blood glucose thresholds above 1000 mg/dL for technician review', () => {
  const typo = run(
    'Inject as per sliding scale: if 0 - 150 = 0; 151 - 200 = 2; 201 - 250 = 4; 251 - 300 = 6; 301 - 350 = 8; 351 - 400 = 10; 401 - 450 = 12 >4510 call NP, subcutaneously before meals for type 2',
    'HumaLOG KwikPen Subcutaneous Solution Pen-injector 100 UNIT/ML'
  );
  expect(typo.abnormalities.some(a => a.id === 'sliding_scale_implausible_threshold')).toBe(true);
});

it.each(['.5 unites', '.50unis', '.5U', '.5 units', '.5'])('retains the leading decimal in %s', dose => {
  const raw = 'Sliding scale SQ TID: 130-179=' + dose + ';180-229=2 units;230+=4 units';
  expect(run(raw).primarySig).toBe('CBS TID SS 130-179=0.5U;180-229=2U;230+=4U');
  expect(translateFreeTextSig(raw, { drug }).sig).toBe(run(raw).primarySig);
});

it('keeps a nonmatching number or conditional rescue out of noise recovery', () => {
  for (const fragment of ['call MD and follow hypoglycemic protocol110 < 0', 'call MD or hold insulin130 < 0', 'call MD if BS130 < 0']) {
    const raw = 'Sliding scale SQ TID: 130-179=1 unit 65 < ' + fragment + ';180-229=2 units;230+=4 units';
    expect(run(raw).primarySig).toContain('[VERIFY THRESHOLD] 130-179=1U;180-229=2U;230+=4U');
    expect(translateFreeTextSig(raw, { drug }).order.issues).toContainEqual(expect.objectContaining({
      code: 'unresolved_scale_threshold', severity: 'blocking',
    }));
  }
});

it('surfaces best-effort recovery in the classic translator as a review warning', () => {
  const raw = 'Sliding scale SQ TID: 130-179=1 unit 65 < call MD and follow hypoglycemic protocol130 < 0;180-229=2 units;230+=4 units';
  const classic = translateFreeTextSig(raw, { drug });
  expect(classic.sig).toBe(run(raw).primarySig);
  expect(classic.order.issues).toContainEqual(expect.objectContaining({
    code: 'sliding_scale_noise_removed', severity: 'warning', message: expect.stringContaining('130 < 0'),
  }));
});

it('keeps a bedtime call local and refuses to discard a leading fixed dose or hold', () => {
  const raw = 'Before meals: 150-200=2u; 201+=4u. HS: 150-200=1u; 201+=3u. Call MD if >420.';
  expect(run('Sliding scale: ' + raw).primarySig).toBe('CBS AC SS 150-200=2U;201+=4U **SPLIT** CBS QHS SS 150-200=1U;201+=3U;>420=CALL MD');
  for (const prefix of ['Inject 8 units SQ daily plus sliding scale ', 'Hold if NPO. ']) {
    const result = run(prefix + raw);
    expect(result.primarySig.startsWith(prefix.toUpperCase())).toBe(true);
    expect(result.abnormalities.map(a => a.id)).toContain('unverified_scheduled_scale_regimens');
  }
});

it('never concedes a unique companion dose to fit a label', () => {
  const scale = 'CBS AC SS 151-200=2U;201+=4U. TAKE WITH 6U DOSE';
  for (const parts of [[scale], ['INJ 8U SQ TIDAC', scale]]) {
    const tight = fitSlidingScaleBudget(parts, 20);
    expect(tight.overLimit).toBe(true);
    expect(tight.parts.join(' ')).toContain('TAKE WITH 6U DOSE');
  }
});
