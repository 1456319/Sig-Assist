import { AbnormalityFinding } from './types';
import { traceLogger } from '../diagnostics/traceLogger';
import { splitSupplementalDirections } from './instructionClauses';
import { normalizeNumericDirections } from './numericDirections';
import { SIG_CODE_REFERENCE } from './sigCodeReference';
import { resolvePegPreparation } from './pegPreparation';
import { resolveCholestyraminePreparation } from './cholestyraminePreparation';

export interface DoseCalculationResult {
  readonly doseToken: string;
  readonly routeToken: string;
  readonly abnormalities: AbnormalityFinding[];
  readonly isApap: boolean;
  readonly apapLimitToken?: string;
  readonly siteToken?: string;
  readonly requiresManualTranslation?: boolean;
  readonly preparationTemplate?: string;
  readonly preparationInstructions?: string;
  readonly scheduleProse?: string;
  readonly preparationWasExplicit?: boolean;
}

const WORD_TO_NUM: Record<string, number> = {
  ONE: 1,
  TWO: 2,
  THREE: 3,
  FOUR: 4,
  FIVE: 5,
  SIX: 6,
  SEVEN: 7,
  EIGHT: 8,
  NINE: 9,
  TEN: 10,
};

const NON_ORAL_ROUTE = /\b(?:TOPICAL(?:LY)?|TPCL|BUCCAL(?:LY)?|DENTAL|SUBLINGUAL(?:LY)?|SL|SUBCUTANEOUS(?:LY)?|SQ|SC|SUBQ|INTRAVENOUS(?:LY)?|IV|INTRAMUSCULAR(?:LY)?|IM|RECTAL(?:LY)?|PR|VAGINAL(?:LY)?|PV|ENTERALLY|ETUBE|INHAL(?:E|ATION|ED)|NEB(?:ULI[ZS]ER)?|(?:PEG|G|J|NG)[ -]?TUBE)\b/;

function parseCountToken(token: string): number {
  const upper = token.trim().toUpperCase();
  if (WORD_TO_NUM[upper] !== undefined) {
    return WORD_TO_NUM[upper];
  }
  return Number(upper);
}

function enteralRouteReviewText(prose: string): string {
  const indicationAt = prose.search(/\bFOR\b/);
  if (indicationAt < 0) return prose;
  // These diagnostic qualifiers do not negate administration. Ignore them only
  // in this validation view after FOR; keep the complete source for translation.
  // Other NOT/AVOID/WITHOUT wording still requires review, including instructions
  // that occur after the diagnosis. Do not strip the whole indication tail.
  return prose.slice(0, indicationAt) + prose.slice(indicationAt)
    .replace(/\b(?:NOT ELSEWHERE CLASSIFIED|WITHOUT COMPLICATIONS?)\b/g, '');
}

function oralSolidDoseText(drug: string, prose: string): { text: string; issue?: string } {
  const original = { text: prose };
  if (!/\b(?:TABLETS?|TABS?|CAPSULES?|CAPS?)\b/.test(drug)) return original;
  const dose = prose.match(/^(\d+(?:\.\d+)?)\s*(MCG|MEQ|MG|GM|G)\s*,\s*ORAL\s*,\s*(?=\S)/);
  if (dose && NON_ORAL_ROUTE.test(prose)) return { text: prose, issue: 'Conflicting Oral Routes' };
  // Recognize only this explicit source format and one stated mass. The existing
  // strength/formulation checks still decide whether a quantity can be derived.
  // Multiple masses (e.g. a taper) keep their original manual-review path.
  if (!dose || [...prose.matchAll(/\b\d+(?:\.\d+)?\s*(?:MCG|MEQ|MG|GM|G)\b/g)].length !== 1) return original;
  const schedule = prose.slice(dose[0].length);
  // This adapter accepts the documented simple structured schedule, not arbitrary
  // prose. Unknown modifiers must remain visible in the manual-review fallback.
  if (!/^(?:EVERY \d+ HOURS?|Q\d+H|ONCE (?:A DAY|DAILY)|TWICE (?:A DAY|DAILY)|\d+ TIMES? (?:(?:A|PER) DAY|DAILY)|DAILY)(?:\s*(?:-\s*)?(?:PRN|AS NEEDED))?(?:\s+FOR\b[\s\S]*)?$/.test(schedule)) return { text: prose, issue: 'Unrecognized Oral Dose Schedule' };
  return { text: `GIVE ${dose[1]} ${dose[2]} BY MOUTH ${schedule}` };
}

function quantityFromStrength(drug: string, prose: string): { count: number; label: string; total: string } | undefined {
  if (/[-/+]/.test(drug) || !/\b(?:BY MOUTH|ORALLY|PO|ENTERALLY|ETUBE)\b|\b(?:VIA|PER|BY|THROUGH)\s+(?:THE\s+)?(?:PEG|G|J|NG)[ -]?TUBE\b/.test(prose)) return undefined;
  const normalizedDrug = drug
    .replace(/(\d+(?:\.\d+)?)\s*\([^)]*\)\s*(MCG|MEQ|MG|GM|G)\b/gi, '$1 $2')
    .replace(/\([^)]*(?:FE|IRON|CA|CALCIUM|ELEMENTAL)[^)]*\)/gi, '');
  const unitDose = prose.match(/\b(?:GIVE|TAKE|ADMINISTER)\s+(\d+(?:\.\d+)?)\s*(?:UNITS?|IU|UT)\b/);
  // Match a unit quantity explicitly printed on the product label, including
  // parenthetical dual labels. Do not infer a vitamin mass/unit conversion.
  const strengths = [...normalizedDrug.matchAll(unitDose
    ? /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:UNITS?|IU|UT)\b/g
    : /(?<![\d.])(\d+(?:\.\d+)?)\s*(MCG|MEQ|MG|GM|G)\b/g)];
  const dose = unitDose ? [unitDose[0], unitDose[1], 'UNIT'] : prose.match(/\b(?:GIVE|TAKE|ADMINISTER)\s+(\d+(?:\.\d+)?)\s*(MCG|MEQ|MG|GM|G)\b/);
  if (strengths.length !== 1 || !dose) return undefined;
  const strength = strengths[0];
  if (unitDose) strength[2] = 'UNIT';
  const factors: Record<string, number> = { MCG: 0.001, MG: 1, GM: 1000, G: 1000, MEQ: 1, UNIT: 1 };
  if ((strength[2] === 'MEQ') !== (dose[2] === 'MEQ') || Number(strength[1]) <= 0) return undefined;
  const count = Number(dose[1]) * factors[dose[2]] / (Number(strength[1]) * factors[strength[2]]);
  const fractions: Record<string, string> = { '0.25': '1/4', '0.5': '1/2', '0.75': '3/4' };
  if (count <= 0 || count > 10 || (!Number.isInteger(count) && !fractions[String(count)])) return undefined;
  return { count, label: fractions[String(count)] || String(count), total: `${Number(dose[1])}${dose[2] === 'G' ? 'GM' : dose[2]}` };
}

function calculateDoseAndVolumeInternal(drugName: string, rawProse: string): DoseCalculationResult {
  const upperDrug = drugName.toUpperCase();
  const fullProse = normalizeNumericDirections(rawProse);
  const primaryProse = normalizeNumericDirections(splitSupplementalDirections(rawProse).primary);
  const doseProse = oralSolidDoseText(upperDrug, primaryProse);
  const upperProse = doseProse.text;
  const abnormalities: AbnormalityFinding[] = [];

  if (!rawProse.trim()) {
    abnormalities.push({
      id: `abn_dose_empty_${Date.now()}`,
      tier: 'potential_error',
      title: 'Missing Directions',
      message: 'Original directions are empty or missing. Dosing calculation cannot proceed.',
      trigger: 'Empty directions'
    });
    return {
      doseToken: '',
      routeToken: '',
      abnormalities,
      isApap: false
    };
  }

  const isApap = /\b(?:APAP|ACETAMINOPHEN|TYLENOL)\b/.test(`${upperDrug} ${fullProse}`);
  let apapLimitToken: string | undefined;
  if (isApap) {
    const explicitLimit = fullProse.match(/\b(?:DO\s+NOT\s+EXCEED|NOT\s+TO\s+EXCEED|MAX(?:IMUM)?(?:\s+(?:DAILY\s+)?DOSE)?(?:\s+OF)?)\s*(?:MORE\s+THAN\s*)?(\d[\d,]*(?:\.\d+)?)\s*(MG|GMS?|GRAMS?|G)\b/);
    if (explicitLimit) {
      const amount = Number(explicitLimit[1].replace(/,/g, ''));
      const milligrams = explicitLimit[2] === 'MG' ? amount : amount * 1000;
      // 3GME is a daily APAP limit; never substitute it for another amount/time period.
      if ((milligrams === 3000 || milligrams === 4000) && /(?:\bPER\s+DAY|\bDAILY|(?:\bIN|\bPER|\/)\s+(?:A\s+)?24\s*(?:HOURS?|HRS?|HR|H)\b|\/24H\b)/.test(fullProse.slice(explicitLimit.index))) apapLimitToken = milligrams === 3000 ? '3GME' : 'NTE4';
    } else apapLimitToken = '3GM';
  }

  const manualResult = (title: string): DoseCalculationResult => ({
    doseToken: '', routeToken: '', isApap, apapLimitToken, requiresManualTranslation: true,
    abnormalities: [...abnormalities, { id: `abn_manual_${Date.now()}`, tier: 'uncorrected_gap', title,
      message: 'Dose or formulation needs review. Recognized directions may be abbreviated; unrecognized wording is retained without guessing a dose or dosage form.', trigger: rawProse.trim() }],
  });
  if (doseProse.issue) return manualResult(doseProse.issue);
  if (/^(?:(?:GIVE|TAKE|ADMINISTER|INSTILL|INSERT|APPLY|INHALE|USE)\s+)?-\s*\d/.test(upperProse)) return manualResult('Invalid Negative Dose');

  // ORAL GEL is a product label, not a topical application. Support only an
  // explicit measured oral dose, then reuse the existing liquid calculation.
  // Never infer swallowing, a package quantity, or a tube/buccal/dental route.
  const oralGel = /\bORAL\s+GEL\b/.test(upperDrug);
  if (oralGel) {
    const measuredOralDose = /^(?:GIVE|TAKE|ADMINISTER)\s+\d+(?:\.\d+)?\s*(?:ML|MILLILITERS?)\s+(?:BY MOUTH|ORALLY|PO)\b/.test(upperProse);
    const otherRoute = NON_ORAL_ROUTE.test(upperProse);
    if (!measuredOralDose || otherRoute || /\b(?:TOPICAL|BUCCAL|DENTAL|INJECTABLE)\b/.test(upperDrug)) return manualResult('Unverified Oral Gel Dose or Route');
  }

  // A measured liquid is not necessarily oral. Resolve explicit inhalation first.
  const inhaled = /\bINHAL(?:E|ATION|ED)\b/.test(upperProse);
  const inhaler = /\b(?:HFA|AEROSOL|INHALER|DISKUS)\b|\/ACT\b/.test(upperDrug);
  const nebulizerProduct = !inhaler && (/\b(?:NEB|NEBU|NEBULI[ZS]ATION|NEBULI[ZS]ER|DUONEB)\b/.test(upperDrug)
    || /\bIPRATROPIUM\b/.test(upperDrug) && /\bALBUTEROL\b/.test(upperDrug) && /\bSOLUTION\b/.test(upperDrug)
    || /\b(?:INHALATION|INH)\b/.test(upperDrug) && /\b(?:SOLUTION|SUSPENSION|SOLN|SUSP)\b/.test(upperDrug));
  const namedRoute = /\b(?:NEB|NEBULI[ZS](?:ER|E|ED|ATION))\b/.test(upperProse);
  const nebulizer = namedRoute || nebulizerProduct;
  const inhaledVolume = inhaled && /\b\d+(?:\.\d+)?\s*(?:ML|MILLILITERS?)\b/.test(upperProse);
  if (nebulizer || inhaledVolume) {
    if (!nebulizer || inhaler || /\b(?:DO\s+NOT|NOT\s+TO|AVOID|WITHOUT)\b[^.;]{0,35}\bNEB\w*\b/.test(upperProse)
        || /\b(?:INJECT|PUFFS?|NASAL|TOPICAL(?:LY)?|TUBE|SWALLOW)\b/.test(upperProse)
        || (!inhaled && /\b(?:BY MOUTH|PO|ORALLY)\b/.test(upperProse))) return manualResult('Unverified Nebulizer Route');
    // Work on one administration at a time. Do not let the old global
    // "3ML -> 1V" preference override a range, dilution, or explicit count.
    // Count only explicit quantities. Never infer a dose from a denominator
    // (e.g. a strength written as mg/3 mL) or from a frequency or duration.
    const volumes = [...upperProse.matchAll(/(?<![\d.,/-])\b(\d+(?:\.\d+)?)\s*(?:ML|CC|MILLILIT(?:ER|RE)S?)\b/g)];
    const masses = [...upperProse.matchAll(/(?<![\d.,/-])\b(\d+(?:\.\d+)?)\s*(MCG|MG)\b/g)];
    const counts = [...upperProse.matchAll(/(?<![\d.,/-])\b(\d+(?:\.\d+)?|A|ONE|SINGLE)\s*(VIALS?|V|UNIT[ -]DOSES?|DOSES?|AMPO?ULES?|RESPULES?)\b/g)];
    if (volumes.length > 1 || masses.length > 1 || counts.length > 1
        || counts.some(m => !/^(?:1(?:\.0+)?|A|ONE|SINGLE)$/.test(m[1]))
        || /\b\d+(?:\.\d+)?\s*(?:[-–—]|TO|OR|\/)\s*\d+(?:\.\d+)?\s*(?:ML|CC|MILLILIT(?:ER|RE)S?|VIALS?|V|MCG|MG|(?:UNIT[ -])?DOSES?|AMPO?ULES?|RESPULES?)\b/.test(upperProse)
        || /\b(?:MIX(?:ED)?|DILUT\w*|ADD|HALF|PARTIAL|QUARTER|FRACTION|DIVIDE|DISCARD|MULTI[ -]?DOSE|BOTTLE|CONCENTRATE[D]?)\b/.test(fullProse)
        || /\d\s*\/\s*\d|\d,\d|(?:MCG|MG|ML)\s*(?:\/|\bPER\b)\s*(?:\d|ML)/.test(upperProse)
        || (/\b(?:VIALS?|AMPO?ULES?|RESPULES?)\b/.test(upperProse) && !counts.length))
      return manualResult('Variable Nebulizer Dose or Preparation');
    const volume = volumes[0];
    const mass = masses[0];
    const oneVial = counts.length === 1 && !/^DOSES?$/.test(counts[0][2]);
    const concentrate = /\b(?:CONCENTRATE[D]?|MULTI[- ]?DOSE)\b/.test(upperDrug)
      || (/\bALBUTEROL\b/.test(upperDrug) && /\b0\.5\s*%/.test(upperDrug));
    const label = upperDrug.match(/(?:\/|\bPER\s+)\s*(\d+(?:\.\d+)?)\s*ML\b/);
    const strengths = [...upperDrug.matchAll(/(?<![\d.,-])\b(\d+(?:\.\d+)?)\s*(MCG|MG)\b/g)];
    if (mass && (Number(mass[1]) <= 0 || strengths.length > 1
        || (strengths[0] && (Number(strengths[0][1]) !== Number(mass[1]) || strengths[0][2] !== mass[2]))
        || /(?:MCG|MG)\s*\/\s*ML\b/.test(upperDrug)))
      return manualResult('Verify Nebulizer Strength and Dose');
    if (!volume && !mass && !counts.length) return manualResult('Unverified Nebulizer Vial Quantity');
    if (!volume && concentrate) return manualResult('Verify Nebulizer Preparation');
    const verifiedCombinationVial = /\b(?:47335075649|47335075652|47335-756-(?:49|52))\b/.test(upperDrug)
      && /\bIPRATROPIUM\b/.test(upperDrug) && /\bALBUTEROL\b/.test(upperDrug);
    const albuterolUnitDose = /\bALBUTEROL\b/.test(upperDrug) && /\b(?:INH|INHALATION|NEBULI[ZS]ATION)\b/.test(upperDrug)
      && /(?<![\d.])0\.083\s*%/.test(upperDrug) && !/\b(?:IPRATROPIUM|WITH|AND)\b|\+/.test(upperDrug);
    const reportedCombinationVial = /\bIPRATROPIUM\b/.test(upperDrug) && /\bALBUTEROL\b/.test(upperDrug)
      && /0\.5\s*-\s*2\.5\s*\(3\)\s*MG\s*\/\s*3\s*ML\b/.test(upperDrug);
    const verified3mlVial = verifiedCombinationVial || albuterolUnitDose || reportedCombinationVial;
    if (volume && Number(volume[1]) === 3 && verified3mlVial && !concentrate && (!label || Number(label[1]) === 3) && !mass) {
      abnormalities.push({ id: 'nebulizer_vial_conversion', tier: 'applied_correction', title: 'Nebulizer Vial Quantity Calculated',
        message: 'The source volume was converted to one vial using the verified product presentation. Verify the selected NDC before copying.',
        correction: '3ML = 1V; route NEB', trigger: albuterolUnitDose ? 'Albuterol 0.083%: reported 3 mL unit-dose presentation; verify selected product' : reportedCombinationVial ? 'Reported ipratropium-albuterol 0.5-2.5 (3) MG/3ML unit-dose presentation' : 'NDC 47335-756-49/52: 3 mL unit-dose vial for nebulizer use' });
      return { doseToken: '1V', routeToken: 'NEB', abnormalities, isApap, apapLimitToken };
    }
    if (volume) {
      const amount = Number(volume[1]);
      if (amount <= 0) return manualResult('Invalid Nebulizer Volume');
      const conflict = (verified3mlVial && amount !== 3) || (label && Number(label[1]) !== amount) || concentrate;
      if (conflict || (amount < 1 && !label && !oneVial)) {
        if (mass || oneVial) return manualResult('Conflicting Nebulizer Quantities');
        abnormalities.push({ id: 'nebulizer_volume_retained', tier: 'uncorrected_gap', title: 'Nebulizer Volume Retained',
          message: 'Check the prescribed volume against the presentation before using a vial count.', trigger: volume[0] });
        return { doseToken: 'ADM ' + amount + 'ML', routeToken: 'NEB', abnormalities, isApap, apapLimitToken };
      }
    }
    // 1V is a site draft format. A volume, mass or generic dose alone does
    // not establish package size. Keep the source visible and require review.
    if (!oneVial || mass) {
      const source = [volume && Number(volume[1]) + ' ML', mass?.[0]].filter(Boolean).join(' / ') || counts[0][0];
      abnormalities.push({ id: 'nebulizer_vial_review', tier: 'uncorrected_gap', title: 'Verify One Nebulizer Vial',
        message: 'Source dose ' + source + '. Confirm one full vial supplies this dose before approving 1V. Otherwise correct the draft.',
        trigger: source });
    }
    return { doseToken: '1V', routeToken: 'NEB', abnormalities, isApap, apapLimitToken };
  }

  // Eye drops require an explicit eye destination. Never infer an oral solid,
  // eye laterality, quantity range, or schedule from an unknown product name.
  if (/\b(?:DROPS?|GTT)\b/.test(upperProse)) {
    const count = upperProse.match(/(?<![\d./-])(\d+|ONE|TWO)\s*(?:DROPS?|GTT)\b/);
    const eye = upperProse.match(/\b(LEFT|RIGHT|BOTH|EACH)\s+(EYES?|EARS?)\b|\b(OS|OD|OU|AL|AD|AU)\b/);
    const conflictingRoute = /\b(?:NOSE|NASAL|BY\s+MOUTH|ORALLY|PO)\b/.test(upperProse);
    const ambiguous = /\b\d+\s*(?:-|TO|\/|OR)\s*\d+\s*DROPS?\b|\b(?:DO\s+NOT|NOT\s+IN|EXCEPT)\b/.test(upperProse)
      || [...upperProse.matchAll(/\b(?:LEFT|RIGHT|BOTH|EACH)\s+(?:EYES?|EARS?)\b|\b(?:OS|OD|OU|AL|AD|AU)\b/g)].length > 1;
    if (!count || !eye || conflictingRoute || ambiguous || parseCountToken(count[1]) <= 0) return manualResult('Unverified Eye Drop Dose or Site');
    const quantity = parseCountToken(count[1]);
    const routes: Record<string, string> = eye[2]?.startsWith('EAR')
      ? { LEFT: 'AL', RIGHT: 'AD', BOTH: 'AU', EACH: 'AU' } : { LEFT: 'OS', RIGHT: 'OD', BOTH: 'OU', EACH: 'OU' };
    return { doseToken: quantity <= 2 || SIG_CODE_REFERENCE[`${quantity}G`] ? `${quantity}G` : `INSTILL ${quantity} DROPS`,
      routeToken: eye[3] || routes[eye[1]], abnormalities, isApap, apapLimitToken };
  }

  // Explicit routes outrank product-name words such as Oral Tablet or Vaginal Cream.
  const sublingual = /\b(?:SUBLINGUAL(?:LY)?|SL)\b/.test(upperProse);
  const oral = /\b(?:BY\s+MOUTH|ORALLY|PO)\b/.test(upperProse);
  if (sublingual && oral && !/\b(?:BY MOUTH|ORALLY|PO)\s+(?:OR|\/)\s*(?:SUBLINGUALLY|SL)\b|\bPO\/SL\b/.test(upperProse)) return manualResult('Conflicting Oral and Sublingual Routes');
  const tubeMatches = [...upperProse.matchAll(/\b(?:VIA|PER|BY|THROUGH)\s+(?:THE\s+)?(PEG|G|J|NG)[ -]?TUBE\b/g)];
  const tubeRoutes: Record<string, string> = { PEG: 'PEGT', G: 'GT', J: 'JT', NG: 'NG' };
  const tubeRoute = tubeMatches[0] ? tubeRoutes[tubeMatches[0][1]] : /\b(?:ENTERALLY|ETUBE)\b/.test(upperProse) ? 'ETUBE' : undefined;
  if (tubeRoute && (oral || sublingual || new Set(tubeMatches.map(m => m[1])).size > 1 || /\b(?:NOT|AVOID|WITHOUT)\b/.test(enteralRouteReviewText(upperProse)))) return manualResult('Conflicting Enteral Routes');
  const enteralRoute = tubeRoute || 'PO';
  const solidRoute = tubeRoute || (sublingual ? oral ? 'PO/SL' : 'SL' : 'PO');
  const cholestyramine = resolveCholestyraminePreparation(upperDrug, fullProse, oral && !sublingual && !tubeRoute ? 'PO' : '');
  if (cholestyramine) return { doseToken: '1PKT', routeToken: 'PO', abnormalities, isApap, apapLimitToken, ...cholestyramine };
  const peg = resolvePegPreparation(upperDrug, fullProse, oral || !!tubeRoute ? enteralRoute : undefined);
  if (peg) return { doseToken: peg.preparationTemplate.includes('PACKET') ? '1PKT' : 'ADM 17GM', routeToken: enteralRoute, abnormalities, isApap, apapLimitToken, ...peg };

  if (/\bPATCH(?:ES)?\b/.test(upperDrug) && /\b(?:TRANSDERMALLY|TRANSDERMAL)\b/.test(upperProse)) {
    const count = upperProse.match(/^(?:APPLY|ADMINISTER)\s+(\d+)\s+PATCH(?:ES)?\b/);
    if (!count || Number(count[1]) <= 0) return manualResult('Unverified Patch Quantity');
    return { doseToken: `${Number(count[1])}PA`, routeToken: 'TRANSDERMALLY', abnormalities, isApap, apapLimitToken };
  }

  // Explicit rectal/ophthalmic instructions outrank a product's generic CREAM
  // or OINTMENT label. They must not fall through to generic topical dosing.
  if (/\bRECTALLY\b|\bPR\b/.test(upperProse) && /\bAPPLICATOR(?:FUL)?S?\b/.test(upperProse)) {
    const count = upperProse.match(/^(?:INSERT|APPLY|ADMINISTER)\s+(\d+)\s+(APPLICATOR(?:FUL)?S?)\b/);
    if (!count || Number(count[1]) <= 0 || oral) return manualResult('Unverified Rectal Applicator Dose');
    return { doseToken: `INSERT ${count[1]} ${count[2]}`, routeToken: 'PR', abnormalities, isApap, apapLimitToken };
  }
  if (/\bOINTMENT\b/.test(upperDrug) && /\bEYES?\b/.test(upperProse)) {
    const eye = upperProse.match(/\b(LEFT|RIGHT|BOTH|EACH)\s+EYES?\b/);
    const amount = upperProse.match(/^INSTILL\s+(0\.25|0\.5|1\/4|1\/2|1)\s+(INCH|APPLICATION)\b/);
    if (!eye || !amount || oral) return manualResult('Unverified Eye Ointment Dose or Site');
    const side = /BOTH|EACH/.test(eye[1]) ? 'BOTH EYES' : `${eye[1] === 'LEFT' ? 'LT' : 'RT'} EYE`;
    const doseToken = amount[2] === 'APPLICATION' ? `INSTILL ${amount[1]} APPLICATION TO EYELID MARGIN OF ${side}`
      : ['0.25', '1/4'].includes(amount[1]) ? `AP1/4 OF ${side}`
        : `INSTILL ${['0.5', '1/2'].includes(amount[1]) ? 'A HALF-INCH' : 'A 1-INCH'} RIBBON TO EYELID MARGINS OF ${side}`;
    return { doseToken, routeToken: '', abnormalities, isApap, apapLimitToken };
  }

  if (/\b(?:VAGINALLY|PV)\b/.test(upperProse)) {
    const amount = upperProse.match(/^INSERT\s+(\d+(?:\.\d+)?)\s*(?:GRAMS?|GMS?|G)\b/);
    if (!amount || Number(amount[1]) <= 0 || oral || /\b(?:TOPICALLY|RECTALLY)\b/.test(upperProse)) return manualResult('Unverified Vaginal Dose or Route');
    return { doseToken: `INSERT ${Number(amount[1])}GM`, routeToken: 'PV', abnormalities, isApap, apapLimitToken };
  }
  if (/\bSUPPOSITOR(?:Y|IES)\b/.test(upperProse)) {
    const count = upperProse.match(/^(?:INSERT|GIVE|ADMINISTER)\s+(\d+)\s+SUPPOSITOR(?:Y|IES)\b/);
    if (!count || Number(count[1]) <= 0 || !/\b(?:RECTALLY|PR)\b/.test(upperProse) || oral) return manualResult('Unverified Suppository Dose or Route');
    const code = `${Number(count[1])}RS`;
    return { doseToken: SIG_CODE_REFERENCE[code] ? code : `INSERT ${count[1]} SUPPOSITORIES`,
      routeToken: SIG_CODE_REFERENCE[code] ? '' : 'PR', abnormalities, isApap, apapLimitToken };
  }
  if (/\bLOZENGES?\b/.test(upperProse)) {
    const count = upperProse.match(/^(?:GIVE|TAKE|DISSOLVE)\s+(\d+)\s+LOZENGES?\b/);
    if (!count || Number(count[1]) <= 0 || !oral) return manualResult('Unverified Lozenge Dose or Route');
    return { doseToken: count[1] === '1' ? '1LOZ' : `ADMINISTER ${count[1]} LOZENGES`, routeToken: 'PO', abnormalities, isApap, apapLimitToken };
  }

  const topicalAmount = upperProse.match(/\b(?:APPLY|AP)\s+(?:TO\s+)?(\d+(?:\.\d+)?)\s*(?:GMS?|GRAMS?|G)\b/);
  const siteProse = topicalAmount ? upperProse.slice(topicalAmount.index! + topicalAmount[0].length) : upperProse;
  const topicalSite = siteProse.match(/\bTO\s+(?:THE\s+)?([\s\S]+?)(?=\s+(?:TOPICALLY|TPCL|EVERY|EACH|DAILY|TWICE|THREE|FOUR|\d+\s+TIMES|BID|TID|QID|QD|FOR|AS\s+NEEDED)\b|[.;]|$)/);
  const siteToken = topicalSite ? `TO ${topicalSite[1].trim().replace(/^1 APPLICATION TO\s+/, '').replace(/\bLEFT\b/g, 'LT').replace(/\bRIGHT\b/g, 'RT')}` : undefined;

  // Existing institutional diclofenac 1% defaults remain visible as additions.
  // Explicit quantities always win; preserve the complete anatomical site.
  if (/\bDICLOFENAC\b/.test(upperDrug) && /\bGEL\b/.test(upperDrug) && /(?<![\d.])\b1\s*%/.test(upperDrug)) {
    if (/\b(?:BY\s+MOUTH|PO|ORALLY)\b/.test(upperProse)) return manualResult('Conflicting Topical Route');
    const site = siteToken || upperProse;
    const isLower = /\b(?:LEGS?|KNEES?|ANKLES?|FOOT|FEET)\b/.test(site);
    const isUpper = /\b(?:SHOULDERS?|ARMS?|HANDS?|WRISTS?|ELBOWS?|BACK)\b/.test(site);
    const inferredDose = isLower && !isUpper ? 'AP4GM' : 'AP 2GM';
    if (!topicalAmount) {
      abnormalities.push({ id: `abn_diclo_${Date.now()}`, tier: 'applied_correction', title: 'Diclofenac Dose Default Applied',
        message: 'The generated Sig CONTAINS A CORRECTION. Verify the added quantity before copying.',
        correction: `Added institutional dose default: ${inferredDose}`,
        trigger: siteToken || 'Unspecified anatomical site for topical application' });
    }
    if (!siteToken || /\b(?:NECK|EARS?|BACK|SHOULDERS?|LEGS?|ARMS?)\b/.test(site)
      || (!isLower && !isUpper) || (isLower && isUpper)) {
      abnormalities.push({ id: 'diclofenac_unverified_site', tier: 'potential_error', title: 'Diclofenac Site/Dose Requires Verification',
        message: `The application site is outside a single verified diclofenac dose category. Have the pharmacist verify the amount for each site. ${topicalAmount ? 'The source amount was kept.' : 'The institutional dose default is a proposal requiring review.'} No per-site amount was invented.`,
        trigger: siteToken || 'Missing application site' });
    }
    return { doseToken: topicalAmount ? (Number(topicalAmount[1]) === 4 ? 'AP4GM' : `AP ${topicalAmount[1]}GM`) : inferredDose, routeToken: 'TPCL', siteToken, abnormalities, isApap, apapLimitToken };
  }

  // Generic topical products keep application/site and never fall through to oral tablets.
  const isTopical = /\b(?:TOPICAL(?:LY)?|TPCL)\b/.test(upperProse) || !oralGel && /\b(?:SHAMPOO|CREAM|CRM|OINTMENT|OINT|LOTION|GEL)\b/.test(upperDrug);
  if (isTopical) {
    if (/\b(?:BY\s+MOUTH|PO|ORALLY)\b/.test(upperProse)) return manualResult('Conflicting Topical Route');
    if (!topicalAmount && /\b(?:SMALL AMOUNT|THIN LAYER|SPARINGLY|PEA[- ]SIZED|FINGERTIP)\b/.test(upperProse)) return manualResult('Topical Amount Retained');
    return { doseToken: topicalAmount ? `AP ${topicalAmount[1]}GM` : 'AP', routeToken: 'TPCL',
      siteToken, abnormalities, isApap, apapLimitToken };
  }

  if (/\bSPRAYS?\b/.test(upperProse)) {
    const spray = upperProse.match(/^(?:ADMINISTER\s+|USE\s+|GIVE\s+)?([12])\s+SPRAYS?\s+(?:IN|INTO)\s+(?:(BOTH|EACH|LEFT|RIGHT)\s+)?NOSTRILS?\b/);
    if (!spray || oral || /\b(?:NOT|EXCEPT|AVOID)\b/.test(upperProse)) return manualResult('Unverified Nasal Spray Dose or Site');
    return { doseToken: `${spray[1]}SP`, routeToken: /BOTH|EACH/.test(spray[2] || '') ? 'ENOS' : `IN ${spray[2] ? spray[2] + ' ' : ''}NOSTRIL`, abnormalities, isApap, apapLimitToken };
  }

  // Unsupported explicit non-oral instructions must be retained, not forced into the oral fallback.
  if (/\b(?:INSTILL|INSERT|APPLY|DROPS?|OPHTHALMIC|OTIC|NASAL|RECTAL(?:LY)?|VAGINAL(?:LY)?|SUPPOSITORY)\b/.test(`${upperDrug} ${upperProse}`)) {
    return manualResult('Unsupported Non-oral Formulation');
  }

  // Morphine Concentrate 20mg/ml bracketed rule
  if (upperDrug.includes('MORPHINE') && upperDrug.includes('20MG/ML')) {
    const volMatch = upperProse.match(/(\d+(?:\.\d+)?)\s*(?:ML|MILLILITER)/);
    if (volMatch) {
      const vol = parseFloat(volMatch[1]);
      const mg = Math.round(vol * 20);
      return {
        doseToken: `[ROX${mg}MG]`,
        routeToken: 'PO',
        abnormalities,
        isApap,
        apapLimitToken
      };
    }
  }

  const inhalerProduct = /\b(?:DISKUS|INHALERS?|HFA)\b|\b(?:INHALATION|INH)\s+(?:AEROSOL|POWDER)\b/.test(upperDrug);
  if (inhalerProduct && /\b(?:PUFFS?|INHALATIONS?)\b/.test(upperProse)) {
    const puffs = /^(?:(?:INHALE|USE|GIVE|ADMINISTER)\s+)?([1-9]\d*)\s*(?:PUFFS?|INHALATIONS?)\b/.exec(upperProse);
    if (!puffs || /\b(?:DO NOT|NOT TO|AVOID|SWALLOW|TABLETS?|CAPSULES?)\b/.test(upperProse)) {
      return manualResult('Unverified Inhaler Puff Dose');
    }
    abnormalities.push({
      id: 'site_inhaler_puff_code',
      tier: 'applied_correction',
      title: 'Site Inhaler Code Applied',
      message: 'This site uses PO with the puff code for oral inhalers. Compare Framework Preview Sig with the source inhalation directions before copying.',
      correction: `${puffs[1]}P PO`,
      trigger: rawProse,
    });
    return { doseToken: `${puffs[1]}P`, routeToken: 'PO', abnormalities, isApap, apapLimitToken };
  }

  // Legacy inhaler / Diskus "take 1 capsule" correction rule.
  if (inhalerProduct || upperDrug.includes('AER')) {
    if (upperProse.includes('CAPSULE') || upperProse.includes('TABLET')) {
      abnormalities.push({
        id: `abn_inhaler_${Date.now()}`,
        tier: 'applied_correction',
        title: 'Inhaler Formulation Correction',
        message: 'The generated Sig CONTAINS A CORRECTION.',
        correction: 'Corrected capsule/tablet wording to puff (1P)',
        trigger: 'Oral solid wording on dry powder/aerosol inhaler order'
      });
    }
    const countMatch = upperProse.match(/(\d+)\s*(?:PUFF|INH|INHALATION|CAPSULE)/);
    const count = countMatch ? countMatch[1] : '1';
    return {
      doseToken: `${count}P`,
      routeToken: oral && !inhaled && !/\b(?:PUFFS?|INHALATIONS?)\b/.test(upperProse) ? 'PO' : 'BY INHALATION',
      abnormalities,
      isApap,
      apapLimitToken
    };
  }

  // Injectable volume and target dose calculation
  if (upperDrug.includes('INJ') || upperProse.includes('INJECT') || upperProse.includes('SUBCUTANEOUS')) {
    const units = upperProse.match(/^INJECT\s+(\d+(?:\.\d+)?)\s+UNITS?\b/);
    if (units && Number(units[1]) > 0 && /\bSUBCUTANEOUS(?:LY)?\b/.test(upperProse)) {
      return { doseToken: `INJ ${Number(units[1])} UN`, routeToken: 'SQ', abnormalities, isApap, apapLimitToken };
    }

    const strengthMatch = upperDrug.match(/(\d+(?:\.\d+)?)\s*MG\s*\/\s*(\d+(?:\.\d+)?)?\s*ML/);
    const mgMatch = upperProse.match(/(\d+(?:\.\d+)?)\s*MG/);
    const mlMatch = upperProse.match(/(\d+(?:\.\d+)?)\s*ML/);

    let vol = 0;
    let mg = 0;

    if (strengthMatch) {
      const concMg = parseFloat(strengthMatch[1]);
      const concMl = parseFloat(strengthMatch[2] || '1');
      if (concMg <= 0 || concMl <= 0) return manualResult('Invalid Injectable Concentration');
      if (mgMatch) {
        mg = parseFloat(mgMatch[1]);
        vol = (mg * concMl) / concMg;
      } else if (mlMatch) {
        vol = parseFloat(mlMatch[1]);
        mg = (vol * concMg) / concMl;
      }
    } else {
      if (mlMatch) vol = parseFloat(mlMatch[1]);
      if (mgMatch) mg = parseFloat(mgMatch[1]);
    }

    const volStr = vol > 0 ? (Number.isInteger(vol) ? `${vol}ML` : `${parseFloat(vol.toFixed(3))}ML`) : (mlMatch ? `${mlMatch[1]}ML` : '');
    const mgStr = mg > 0 ? (Number.isInteger(mg) ? `${mg}MG` : `${parseFloat(mg.toFixed(3))}MG`) : '';
    const doseToken = volStr && mgStr ? `INJ ${volStr} (${mgStr})` : (volStr ? `INJ ${volStr}` : `INJ ${mgStr}`);

    return {
      doseToken,
      routeToken: /\b(?:INTRAMUSCULAR(?:LY)?|IM)\b/i.test(upperProse) ? 'IM' : /\b(?:INTRAVENOUS(?:LY)?|IV)\b/.test(upperProse) ? 'IV' : 'SQ',
      abnormalities,
      isApap,
      apapLimitToken
    };
  }

  // Transdermal patch
  if (upperDrug.includes('PATCH') || upperProse.includes('PATCH') || upperProse.includes('TRANSDERMAL')) {
    const countMatch = upperProse.match(/(\d+)\s*PATCH/);
    const count = countMatch ? countMatch[1] : '1';
    return {
      doseToken: `${count}PA`,
      routeToken: 'TRANSDERMALLY',
      abnormalities,
      isApap,
      apapLimitToken
    };
  }

  // Powder packets precede liquid detection so mixing volumes cannot become
  // an oral liquid dose. Explicit preparation remains intact for manual review.
  if (/\b(?:PACKETS?|PKT)\b/.test(`${upperDrug} ${upperProse}`)) {
    if (/\b(?:MIX(?:ED|ING)?|DISSOLV(?:E|ED|ING)|RECONSTITUT(?:E|ED|ION)|STIR(?:RED)?|WATER|JUICE|BEVERAGE|OZ|OUNCES?|ML|MILLILITERS?)\b/.test(upperProse)) return manualResult('Explicit Packet Preparation Requires Review');
    const countMatch = upperProse.match(/(?<![\d./-])(\d+|ONE|TWO|THREE)\s*(?:PACKETS?|PKT)\b/);
    const calculated = !countMatch ? quantityFromStrength(upperDrug, upperProse) : undefined;
    if ((!countMatch && (!calculated || !Number.isInteger(calculated.count))) || /\b\d+\s*(?:-|TO|\/)\s*\d+\s*PACKETS?\b/.test(upperProse) || !/\b(?:ORALLY|BY\s+MOUTH|PO)\b/.test(upperProse)) return manualResult('Unspecified Packet Dose or Route');
    const count = countMatch ? parseCountToken(countMatch[1]) : calculated!.count;
    if (count <= 0) return manualResult('Invalid Packet Dose');
    if (calculated) abnormalities.push({ id: 'packet_quantity_from_strength', tier: 'applied_correction', title: 'Packet Quantity Calculated',
      message: 'Packet quantity was calculated from the stated product strength and prescribed dose. Verify the product before copying.', correction: `${calculated.total} = ${count} packet(s)`, trigger: drugName });
    const isPeg17g = /\b(?:POLYETH\s+GLYC|POLYETHYLENE\s+GLYCOL|MIRALAX)\b/.test(upperDrug)
      && /\b17(?:\.0+)?\s*(?:GM|GRAMS?|G)\b/.test(upperDrug)
      && !/\b(?:ELECTROLYTES?|SODIUM|POTASSIUM|SULFATE|CHLORIDE|ASCORBIC|WITH|AND)\b|[-+/]/.test(upperDrug);
    return { doseToken: `${count}PKT`, routeToken: 'PO', abnormalities, isApap, apapLimitToken,
      preparationTemplate: isPeg17g && count === 1 && !/\b(?:MIX|DISSOLVE|STIR|LIQUID|FLUID|WATER|OZ|ML)\b/.test(fullProse) ? 'MIX 17 GM (1 PACKET) IN 8OZ OF WATER AND GIVE PO' : undefined };
  }

  // Bulk powder quantities are mass, never a tablet count. Preserve source preparation.
  if (/\b(?:POWDER|PWD)\b/.test(upperDrug) || (/\b\d+(?:\.\d+)?\s*(?:GRAMS?|GMS?)\b/.test(upperProse)
      && !/\b(?:TABLETS?|TABS?|CAPSULES?|CAPS?)\b/.test(upperDrug))) {
    const amount = upperProse.match(/^(?:GIVE|TAKE|ADMINISTER)\s+(\d+(?:\.\d+)?)\s*(?:GRAMS?|GMS?|G)\b/);
    if (!amount || Number(amount[1]) <= 0 || !oral) return manualResult('Unverified Powder Dose or Route');
    if (/\b(?:MIX|DISSOLVE|STIR|WATER|JUICE|BEVERAGE|OZ|OUNCES?|ML)\b/.test(fullProse)) return manualResult('Explicit Powder Preparation Requires Review');
    const peg = /\b(?:GLYCOLAX|MIRALAX|POLYETH\s+GLYC|POLYETHYLENE\s+GLYCOL)\b/.test(upperDrug)
      && !/\b(?:ELECTROLYTES?|SODIUM|POTASSIUM|SULFATE|CHLORIDE|ASCORBIC|WITH|AND)\b|[-+/]/.test(upperDrug);
    return { doseToken: `ADM ${Number(amount[1])}GM`, routeToken: 'PO', abnormalities, isApap, apapLimitToken,
      preparationTemplate: peg && Number(amount[1]) === 17 ? 'MIX 17 GM (SEE INSIDE CAP) IN 8OZ OF WATER AND GIVE PO' : undefined };
  }

  // Oral liquid / syrup / elixir / solution / suspension
  const isLiquid = /\b(?:SYR(?:UP)?|SOLN|SOLUTION|ELIX(?:IR)?|LIQ(?:UID)?|SUSP(?:ENSION)?|CONCENTRATE)\b/.test(upperDrug) ||
    /\b\d+(?:\.\d+)?\s*ML\b/i.test(upperProse) ||
    upperProse.includes('MILLILITER');

  if (isLiquid) {
    const mlMatch = upperProse.match(/(?<![\d./-])\b(\d+(?:\.\d+)?)\s*(?:ML|MILLILITERS?)\b/);
    if (!tubeRoute && !/\b(?:BY\s+MOUTH|PO|ORALLY|ORAL)\b/.test(upperProse)) return manualResult('Unspecified Liquid Dose or Route');
    const strengthMatch = upperDrug.match(/(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?\s*(MEQ|MG|GM|MCG)\s*\/\s*(\d+(?:\.\d+)?)?\s*ML/);

    const drugWithoutConc = upperDrug.replace(/\/\s*\d*(?:\.\d+)?\s*ML.*/, '');
    const isMultiIngredient = upperDrug.includes('-') || (upperDrug.match(/\//g) || []).length > 1 || drugWithoutConc.includes('/') || Boolean(strengthMatch?.[2]);
    const mass = upperProse.match(/^(?:GIVE|TAKE|ADMINISTER)\s+(\d+(?:\.\d+)?)\s*(MEQ|MG|GM|MCG)\b/);
    const vol = mlMatch ? Number(mlMatch[1]) : mass && strengthMatch && mass[2] === strengthMatch[3] && !isMultiIngredient
      && Number(strengthMatch[1]) > 0 ? Number(mass[1]) * Number(strengthMatch[4] || 1) / Number(strengthMatch[1]) : 0;
    if (!mlMatch && !vol) return manualResult('Unspecified Liquid Dose or Concentration');
    if (vol <= 0 || /\b\d+(?:\.\d+)?\s*(?:-|TO|OR)\s*\d+(?:\.\d+)?\s*(?:ML|MG|MCG|GM|MEQ)\b/.test(upperProse)) return manualResult('Invalid or Variable Liquid Dose');
    const volumeText = String(Number(vol.toFixed(6)));

    const swishSwallow = /\bSWISH\s+AND\s+SWALLOW\b/.test(fullProse);
    const swishSpit = /\bSWISH\s+AND\s+SPIT\b/.test(fullProse);
    if (swishSwallow && swishSpit) return manualResult('Conflicting Oral Rinse Instructions');
    const action = swishSwallow ? 'SSW' : swishSpit ? 'SSP' : 'ADM';
    let doseToken = `${action} ${volumeText}ML`;
    if (strengthMatch && vol > 0 && !isMultiIngredient) {
      const concVal = parseFloat(strengthMatch[1]);
      const unit = strengthMatch[3];
      const concMl = parseFloat(strengthMatch[4] || '1');
      if (concVal <= 0 || concMl <= 0) return manualResult('Invalid Liquid Concentration');
      const calculatedDose = (vol * concVal) / concMl;
      const roundedDose = Number.isInteger(calculatedDose) ? calculatedDose.toString() : parseFloat(calculatedDose.toFixed(3)).toString();
      doseToken = `${action} ${volumeText}ML (${roundedDose}${unit})`;
      if (action === 'ADM' && /\bLORAZEPAM\b/.test(upperDrug) && unit === 'MG') {
        const code = `LOR${roundedDose}MG`;
        if (SIG_CODE_REFERENCE[code] === `ADMINISTER ${volumeText} ML (${roundedDose} MG)`) doseToken = code;
      }
    }
    if (!strengthMatch && /\bMAGNESIUM HYDROXIDE\b/.test(upperDrug)) abnormalities.push({
      id: 'missing_liquid_concentration', tier: 'uncorrected_gap', title: 'Liquid Concentration Missing',
      message: 'The prescribed mL dose was translated. Add or verify product strength to calculate mg; magnesium hydroxide concentrations differ.', trigger: drugName });

    return {
      doseToken,
      routeToken: enteralRoute,
      abnormalities,
      isApap,
      apapLimitToken
    };
  }

  // Oral solids (Tablets vs Capsules)
  const isCapsule = /\b(?:CAPS?|CAPSULES?)\b/.test(`${upperDrug} ${upperProse}`);
  const unitChar = isCapsule ? 'C' : 'T';
  const explicitSolid = /\b(?:TABLETS?|TABS?|CPLT|CAPLETS?|CAPS?|CAPSULES?)\b/.test(`${upperDrug} ${upperProse}`);
  if (!explicitSolid) return manualResult('Unrecognized Formulation');
  if (/\b\d+(?:\.\d+)?\s*(?:TO|OR|-)\s*\d+(?:\.\d+)?\s*(?:TABLETS?|TABS?|CAPSULES?|CAPS?)\b/.test(upperProse)) return manualResult('Dose Range Requires Review');

  if (/\b(?:TABLETS?|TABS?|CPLT|CAPLETS?|CAPS?|CAPSULES?)\b/.test(upperDrug)
      && /\b(?:GIVE|TAKE|ADMINISTER)\s+\d+(?:\.\d+)?\s*(?:MCG|MEQ|MG|GM|G|UNITS?|IU|UT)\b/.test(upperProse)) {
    const calculated = quantityFromStrength(upperDrug, upperProse);
    if (!calculated || (isCapsule && !Number.isInteger(calculated.count)) || (!Number.isInteger(calculated.count) && /\b(?:ER|DR|EC)\b/.test(upperDrug))) return manualResult('Unverified Oral Solid Quantity');
    abnormalities.push({ id: 'solid_quantity_from_strength', tier: 'applied_correction', title: 'Oral Solid Quantity Calculated',
      message: 'Dose quantity was calculated from the stated product strength. Verify the product and quantity before copying.', correction: `${calculated.total} = ${calculated.label}${unitChar}`, trigger: drugName });
    return { doseToken: `${calculated.label}${unitChar}${calculated.count === 1 ? '' : ` (${calculated.total})`}`, routeToken: solidRoute, abnormalities, isApap, apapLimitToken };
  }

  const strengthMatch = upperDrug.match(/(\d+(?:\.\d+)?)\s*(MG|MCG|GM|MEQ)\b/);
  const getTargetDose = (multiplier: number): string => {
    if (multiplier <= 0) return '';
    if (strengthMatch && !upperDrug.includes('/') && !upperDrug.includes('-')) {
      const singleVal = parseFloat(strengthMatch[1]);
      const unit = strengthMatch[2];
      const totalVal = singleVal * multiplier;
      const roundedTotal = Number.isInteger(totalVal) ? totalVal.toString() : parseFloat(totalVal.toFixed(3)).toString();
      return ` (${roundedTotal}${unit})`;
    }
    return '';
  };

  // 1. Fractions & mixed numbers (e.g. 1/2, 3/4, 1/4, 1 1/2, HALF)
  const fractionMatch = upperProse.match(/\b(?:(HALF)|(\d+)\s*[- ]\s*(\d+)\/(\d+)|(\d+)\/(\d+))\s*(?:TABLETS?|TABS?|CAPSULES?|CAPS?)\b/);
  if (fractionMatch) {
    let multiplier = 0.5;
    let label = '1/2';
    if (fractionMatch[1]) {
      // HALF
      multiplier = 0.5;
      label = '1/2';
    } else if (fractionMatch[2]) {
      // Mixed number e.g. 1 1/2
      const whole = parseInt(fractionMatch[2], 10);
      const num = parseInt(fractionMatch[3], 10);
      const den = parseInt(fractionMatch[4], 10);
      if (den === 0) {
        abnormalities.push({
          id: `abn_fraction_zero_den_${Date.now()}`,
          tier: 'potential_error',
          title: 'Invalid Fraction Denominator',
          message: `Dose expression '${fractionMatch[0]}' contains a zero denominator, resulting in an undefined dose quantity.`,
          trigger: fractionMatch[0]
        });
        return {
          doseToken: '',
          routeToken: solidRoute,
          abnormalities,
          isApap,
          apapLimitToken
        };
      } else {
        multiplier = whole + num / den;
        label = `${whole}-${num}/${den}`;
      }
    } else if (fractionMatch[5]) {
      // Fraction e.g. 1/2, 3/4
      const num = parseInt(fractionMatch[5], 10);
      const den = parseInt(fractionMatch[6], 10);
      label = `${num}/${den}`;
      if (den === 0) {
        abnormalities.push({
          id: `abn_fraction_zero_den_${Date.now()}`,
          tier: 'potential_error',
          title: 'Invalid Fraction Denominator',
          message: `Dose expression '${fractionMatch[0]}' contains a zero denominator, resulting in an undefined dose quantity.`,
          trigger: fractionMatch[0]
        });
        return {
          doseToken: '',
          routeToken: solidRoute,
          abnormalities,
          isApap,
          apapLimitToken
        };
      } else {
        multiplier = num / den;
      }
    }
    if (multiplier <= 0) return manualResult('Invalid Dose Quantity');
    const targetDoseStr = getTargetDose(multiplier);
    return {
      doseToken: `${label}${unitChar}${targetDoseStr}`,
      routeToken: solidRoute,
      abnormalities,
      isApap,
      apapLimitToken
    };
  }

  // 2. Decimals (e.g. 1.5, 0.5, 2.5)
  const decimalMatch = upperProse.match(/\b(\d+\.\d+)\s*(?:TABLETS?|TABS?|CAPSULES?|CAPS?)\b/);
  if (decimalMatch) {
    const decVal = parseFloat(decimalMatch[1]);
    if (decVal <= 0) return manualResult('Invalid Dose Quantity');
    const multiplier = decVal;
    const label = decVal === 0.5 ? '1/2' : decVal.toString();
    const targetDoseStr = getTargetDose(multiplier);
    return {
      doseToken: `${label}${unitChar}${targetDoseStr}`,
      routeToken: solidRoute,
      abnormalities,
      isApap,
      apapLimitToken
    };
  }

  // 3. Whole integers and number words
  // Pattern A: Explicit tablet/capsule keywords
  const explicitCountMatch = upperProse.match(
    /(?<![\d./])(\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)(?!\s*[\d./])\s*(?:TABLETS?|TABS?|CAPSULES?|CAPS?)\b/
  );

  // Pattern B: Preceded by action verb (e.g. TAKE 2 BY MOUTH, GIVE 2 PO, ADM 2)
  const verbCountMatch = !explicitCountMatch
    ? upperProse.match(
        /\b(?:TAKE|GIVE|ADM(?:INISTER)?|INGEST)\s+(\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)\b(?=\s*(?:BY\s+MOUTH|PO|ORALLY|SUBLINGUALLY|SL|DAILY|EVERY|Q\d+H|QD|BID|TID|QID|AT\s+BEDTIME)\b|$)/
      )
    : null;

  // Pattern C: Followed by oral route indicators (e.g. 2 PO, 2 BY MOUTH)
  const routeCountMatch = (!explicitCountMatch && !verbCountMatch)
    ? upperProse.match(
        /(?<![\d./])(\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)\s*(?:PO|BY\s+MOUTH|ORALLY)\b/
      )
    : null;

  const countRaw = explicitCountMatch?.[1] || verbCountMatch?.[1] || routeCountMatch?.[1];
  if (!countRaw) return manualResult('Unspecified Dose Quantity');
  const count = parseCountToken(countRaw);
  if (count <= 0) return manualResult('Invalid Dose Quantity');

  if (count > 1) {
    const targetDoseStr = getTargetDose(count);
    return {
      doseToken: `${count}${unitChar}${targetDoseStr}`,
      routeToken: solidRoute,
      abnormalities,
      isApap,
      apapLimitToken,
    };
  }

  return {
    doseToken: `1${unitChar}`,
    routeToken: solidRoute,
    abnormalities,
    isApap,
    apapLimitToken,
  };
}

export function calculateDoseAndVolume(drugName: string, rawProse: string): DoseCalculationResult {
  let result = calculateDoseAndVolumeInternal(drugName, rawProse);
  if (/\bCHEWABLE\b/i.test(drugName) && result.routeToken === 'PO') {
    result = { ...result, doseToken: result.doseToken.replace(/^([12])T\b/, '$1CHT') };
  }
  if (/\b(?:ODT|ORALLY DISINTEGRATING|TABLET DISINTEGRATING)\b/i.test(drugName) && result.routeToken === 'PO' && /^\d+(?:\/\d+)?T\b/.test(result.doseToken)) {
    result = { ...result, doseToken: `DIS ${result.doseToken}` };
  }
  traceLogger.debug('clinical', 'doseCalculator', 'Calculated dose and route tokens', {
    drugName,
    doseToken: result.doseToken,
    routeToken: result.routeToken,
    isApap: result.isApap,
    apapLimitToken: result.apapLimitToken,
    abnormalitiesCount: result.abnormalities.length
  });
  return result;
}
