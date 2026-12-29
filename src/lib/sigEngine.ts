import { doseForSolidQuantity, doseForVolume, toMedicationUnit, volumeForDose } from './sigMath';
import { isUnknownElementalCandidate } from './formulationEquivalences';
import { translateClinicalSig } from './clinical/clinicalEngine';
import { looksLikeSlidingScale, parseSlidingScale, splitScaleRegimens } from './clinical/slidingScale';
import { namedMealQualifier, resolveFrequencyAndSchedule } from './clinical/frequencyEngine';
import { splitSupplementalDirections } from './clinical/instructionClauses';
import { evaluatePaxitPackaging } from './clinical/paxitEngine';
import { resolveDuration } from './clinical/durationEngine';

/**
 * A structured foundation for free-text SIG translation. Extraction, safety
 * validation, and rendering are deliberately independent stages.
 */
export type Route = 'PO' | 'PO/SL' | 'SL' | 'SQ' | 'TPCL' | 'TRANSDERMALLY';
export type Frequency = 'QD' | 'BID' | 'TID' | 'QID' | 'Q4H' | 'Q6H' | 'Q12H' | 'QHS' | 'QAM' | 'AC' | 'ACHS' | 'QPMDAY7';
export type DoseUnit = 'tablet' | 'capsule' | 'packet' | 'ml' | 'mg' | 'mcg' | 'gm' | 'unit' | 'patch';

export interface SigIssue { code: string; severity: 'warning' | 'blocking'; message: string; }
export interface Concentration { amount: number; unit: 'MG' | 'MCG' | 'GM' | 'UN'; volumeMl?: number; }
export interface Dose { quantity: number; unit: DoseUnit; calculatedAmount?: Concentration; }
export interface SlidingScaleBand { lower?: number; upper?: number; dose?: number; action?: string; }
export interface ParsedSigOrder {
  raw: string; normalized: string; drug: string; dose?: Dose; route?: Route; frequency?: Frequency;
  prn: boolean; durationDays?: number; maximumCourse?: string; indication?: string; slidingScale?: SlidingScaleBand[];
  hold?: { systolicBelow?: number; heartRateBelow?: number }; dateStripped: boolean; issues: SigIssue[];
  slidingScaleSig?: string;
  namedMealQualifier?: string;
  supplemental?: string;
  retainedRegimen?: string;
}
export interface SigParseOptions { drug: string; defaultSig?: string; }

const wordNumbers: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', half: '0.5', once: '1', twice: '2', thrice: '3' };
const indications: Array<[RegExp, string]> = [
  [/\bgerd\b/i, 'FGERD'], [/\bconstipation\b/i, 'FCON'], [/\b(?:dm2|type 2 diabetes)\b/i, 'FDM2'], [/\bdiabetes\b|\bdm\b/i, 'FDM'],
  [/\bbph\b/i, 'FBPH'], [/\bhypothyroidism\b/i, 'FHYT'], [/\bhtn\b/i, 'FHTN'], [/\bcough\b/i, 'FCOU'], [/\bdvt prevention\b/i, 'FDVTP'],
  [/\bcellulitis\b/i, 'FCEL'], [/\banxiety|agitation\b/i, 'FAA'], [/\bshortness of breath\b/i, 'FSOB'], [/\bpain\b/i, 'FPAIN'],
];

export function normalizeSigText(raw: string): string {
  let result = raw.toLowerCase().replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [word, digit] of Object.entries(wordNumbers)) result = result.replace(new RegExp(`\\b${word}\\b`, 'g'), digit);
  return result;
}

function unit(value: string): Concentration['unit'] { return toMedicationUnit(value) ?? 'MG'; }
function drugStrength(drug: string): Concentration | undefined {
  const concentration = drug.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|gm|g|u)\s*\/\s*(\d+(?:\.\d+)?)\s*ml/i);
  if (concentration) return { amount: Number(concentration[1]), unit: unit(concentration[2]), volumeMl: Number(concentration[3]) };
  const strength = drug.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|gm|g)\b/i);
  return strength ? { amount: Number(strength[1]), unit: unit(strength[2]) } : undefined;
}
function parseDose(text: string, strength?: Concentration): Dose | undefined {
  const match = text.match(/(?:\b(?:give|take|inject|apply|administer|adm)\s+)?(?<![\w./])(\d+\/\d+|\d+(?:\.\d+)?)\s*(tablets?|capsules?|packets?|milliliters?|ml|mg|mcg|grams?|gm|units?|patch(?:es)?)\b/i);
  if (!match) return undefined;
  const quantity = match[1].includes('/') ? Number(match[1].split('/')[0]) / Number(match[1].split('/')[1]) : Number(match[1]);
  if (!Number.isFinite(quantity)) return undefined;
  const label = match[2].toLowerCase();
  const doseUnit: DoseUnit = label.startsWith('tablet') ? 'tablet' : label.startsWith('capsule') ? 'capsule' : label.startsWith('packet') ? 'packet' : label.startsWith('mill') || label === 'ml' ? 'ml' : label === 'mg' ? 'mg' : label === 'mcg' ? 'mcg' : label.startsWith('gram') || label === 'gm' ? 'gm' : label.startsWith('unit') ? 'unit' : 'patch';
  const requestedUnit = doseUnit === 'mg' ? 'MG' : doseUnit === 'mcg' ? 'MCG' : doseUnit === 'gm' ? 'GM' : undefined;
  if (strength?.volumeMl && requestedUnit) {
    const concentration = { ...strength, volumeMl: strength.volumeMl };
    const volume = volumeForDose({ amount: quantity, unit: requestedUnit }, concentration);
    if (volume !== undefined) return { quantity: volume, unit: 'ml', calculatedAmount: { amount: quantity, unit: requestedUnit } };
  }
  const calculatedAmount = strength?.volumeMl && doseUnit === 'ml' ? doseForVolume(quantity, { ...strength, volumeMl: strength.volumeMl }) : strength && !strength.volumeMl && (doseUnit === 'tablet' || doseUnit === 'capsule') && quantity !== 1 ? doseForSolidQuantity(quantity, strength) : undefined;
  return { quantity, unit: doseUnit, calculatedAmount };
}
function route(text: string): Route | undefined {
  if (/(?:by mouth|oral).*(?:under the tongue|sublingual)|(?:under the tongue|sublingual).*(?:by mouth|oral)/.test(text)) return 'PO/SL';
  if (/under the tongue|sublingual/.test(text)) return 'SL'; if (/subcutaneously|subcutaneous/.test(text)) return 'SQ';
  if (/transdermally/.test(text)) return 'TRANSDERMALLY'; if (/topically/.test(text)) return 'TPCL'; if (/by mouth|oral/.test(text)) return 'PO';
  return undefined;
}
function frequency(text: string): Frequency | undefined {
  if (/before meals and at bedtime/.test(text)) return 'ACHS'; if (/before meals/.test(text)) return 'AC'; if (/every\s+(?:sun|sunday)/.test(text)) return 'QPMDAY7';
  if (/at bedtime/.test(text)) return 'QHS'; if (/every morning|in the morning/.test(text)) return 'QAM';
  // Normalization turns "twice daily" into "2 daily". Specific frequencies
  // must precede the standalone "daily" match, or BID/TID/QID become QD.
  return [[/\b(?:2 times|2 daily|bid)\b/, 'BID'], [/\b(?:3 times|3 daily|tid)\b/, 'TID'], [/\b(?:4 times|4 daily|qid)\b/, 'QID'], [/\b(?:every 4 hours|q4h)\b/, 'Q4H'], [/\b(?:every 6 hours|q6h)\b/, 'Q6H'], [/\b(?:every 12 hours|q12h)\b/, 'Q12H'], [/\b(?:1 time|daily|qd)\b/, 'QD']].find(([pattern]) => (pattern as RegExp).test(text))?.[1] as Frequency | undefined;
}
function scale(text: string, drugName?: string): SlidingScaleBand[] | undefined {
  if (!looksLikeSlidingScale(text, drugName)) return undefined;
  const parsed = parseSlidingScale(text);
  if (parsed.incomplete) return undefined;
  const bands: SlidingScaleBand[] = [];
  for (const part of parsed.bands.split(';')) {
    const range = part.match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)=(\d+(?:\.\d+)?)U(?:&(.*))?$/);
    if (range) bands.push({ lower: Number(range[1]), upper: Number(range[2]), dose: Number(range[3]), action: range[4] });
  }
  return bands.length ? bands.sort((a, b) => (a.lower ?? -Infinity) - (b.lower ?? -Infinity)) : undefined;
}
function indication(text: string): string | undefined {
  // A duration is not an indication. Remove only the already-parsed duration
  // clause from this extraction view; the original source remains unchanged.
  const withoutDuration = text.replace(/\bfor\s+(?:up\s+to\s+)?\d+\s+days?\b[.,;]?/gi, ' ');
  const value = withoutDuration.match(/(?:for|indications?:)\s+(.+?)(?:\s+until\s+\d|\s+hold\b|$)/i)?.[1]?.trim();
  return value ? indications.find(([matcher]) => matcher.test(value))?.[1] ?? `FOR ${value.toUpperCase()}` : undefined;
}
function validateScale(bands: SlidingScaleBand[], issues: SigIssue[]): void {
  const ranges = bands.filter((band) => band.lower !== undefined && band.upper !== undefined);
  for (let i = 0; i < ranges.length - 1; i += 1) if (ranges[i].upper! + 1 < ranges[i + 1].lower!) issues.push({ code: 'sliding-scale-gap', severity: 'blocking', message: `Sliding scale has no coverage for ${ranges[i].upper! + 1}-${ranges[i + 1].lower! - 1}.` });
}

export function parseSigOrder(raw: string, options: SigParseOptions): ParsedSigOrder {
  const dateStripped = /until\s+\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2})?/i.test(raw);
  const normalized = normalizeSigText(raw).replace(/until\s+\d{1,2}\/\d{1,2}\/\d{4}(?:\s+\d{1,2}:\d{2})?/i, '').trim();
  const issues: SigIssue[] = [];
  const separateRegimens = splitScaleRegimens(raw, options.drug || '').length > 1;
  const slidingScale = separateRegimens ? undefined : scale(normalized, options.drug);
  const isScale = looksLikeSlidingScale(raw, options.drug);
  const clauses = splitSupplementalDirections(normalized, { classic: true });
  const compactHold = !isScale && clauses.supplemental?.replace(/[\s.]+$/, '').match(/^hold\s+(?:if|for)\s+(?:sbp|systolic(?: blood pressure)?)\s+(?:less than|below)\s+(\d+)\s+or\s+(?:heart rate|hr)\s+(?:less than|below)\s+(\d+)$/i);
  if (compactHold) clauses.supplemental = undefined;
  const strength = drugStrength(options.drug);
  // Every parsed field must have the same owning clause, including duration,
  // indication and holds. A later action must not supply an earlier dose's route.
  const primaryDose = !isScale && parseDose(clauses.primary, strength);
  const retainLater = !!clauses.supplemental && !!primaryDose;
  const primary = primaryDose ? clauses.primary : normalized;
  const order: ParsedSigOrder = { raw, normalized, drug: options.drug, dose: parseDose(primary, strength), route: route(primary), frequency: frequency(primary), prn: /as needed|\bprn\b/.test(primary), durationDays: Number(primary.match(/for\s+(\d+)\s+days?/)?.[1]) || undefined,
    maximumCourse: primary.match(/\bfor\s+up\s+to\s+\d+\s+days?\b/i)?.[0].toUpperCase(), indication: indication(primary), slidingScale, dateStripped, issues };
  order.namedMealQualifier = namedMealQualifier(clauses.primary);
  // A later dose/monitoring/notify clause is its own instruction: read the
  // first clause's dose and schedule, and keep the rest verbatim for review.
  if (retainLater) {
    order.supplemental = clauses.supplemental!.replace(/[\s.]+$/, '');
    issues.push({ code: 'retained-supplemental-instructions', severity: 'warning', message: 'A later instruction was kept verbatim. Review it before copying.' });
  } else if (!isScale && /\b(?:morning|qam|am)\b/.test(normalized) && /\band\b/.test(normalized)
      && /\b(?:bedtime|qhs|hs|night|evening|pm)\b/.test(normalized)
      && evaluatePaxitPackaging(options.drug, normalized).requiresSplit) {
    // The classic single-dose schema cannot represent both phases. The clinical
    // path renders split parts; keep this path's complete regimen editable.
    order.retainedRegimen = normalized.toUpperCase();
    issues.push({ code: 'multiple-dose-schedules', severity: 'warning', message: 'Different dose schedules were retained together. Use the clinical split drafts or review the complete directions.' });
  }
  const scaleWarning = (id: string) => id === 'glucagon_rescue_details' || id === 'sliding_scale_noise_removed' || id === 'unresolved_scale_echo';
  if (separateRegimens) {
    const result = translateClinicalSig({ id: 'classic-scale', pon: 'MANUAL_ENTRY', rawProse: raw, drugName: options.drug || '', sourceFormat: 'manual_text' });
    order.slidingScaleSig = result.primarySig;
    for (const finding of result.abnormalities) issues.push({ code: finding.id, severity: finding.tier === 'uncorrected_gap' && !scaleWarning(finding.id) ? 'blocking' : 'warning', message: finding.message });
  } else if (isScale) {
    const resolved = resolveFrequencyAndSchedule(raw, undefined, options.drug);
    order.slidingScaleSig = resolved.slidingScaleString || raw.replace(/\s+/g, ' ').trim().toUpperCase();
    for (const finding of resolved.abnormalities.filter(item => item.id.startsWith('unresolved_scale_') || scaleWarning(item.id))) {
      issues.push({ code: finding.id, severity: scaleWarning(finding.id) ? 'warning' : 'blocking', message: finding.message });
    }
    if (resolved.abnormalities.some(finding => finding.id === 'sliding_scale_unparsed_action')) issues.push({
      code: 'retained-sliding-scale-instructions', severity: 'warning', message: 'Additional scale instructions were retained with their qualifiers and need review against the common schedule.',
    });
    if (resolved.requiresManualTranslation || !resolved.slidingScaleString) issues.push({ code: 'incomplete-sliding-scale', severity: 'warning', message: 'The complete scale needs technician review; unresolved source wording was retained.' });
    for (const finding of resolved.abnormalities.filter(item => item.id.startsWith('sliding_scale_concession') || item.id === 'sliding_scale_budget_exceeded')) issues.push({ code: finding.id, severity: 'warning', message: finding.message });
  }
  // The classic one-course field cannot choose between different fixed or
  // bounded courses. Use the shared resolver's conflict rule and retain both.
  if (!isScale && resolveDuration(primary.toUpperCase()).abnormalities.some(finding => finding.id === 'conflicting_durations')) {
    order.retainedRegimen = normalized.toUpperCase();
    issues.push({ code: 'conflicting-durations', severity: 'warning', message: 'Conflicting fixed or maximum courses were retained together. Verify their source scope before copying.' });
  }
  if (compactHold) order.hold = { systolicBelow: Number(compactHold[1]), heartRateBelow: Number(compactHold[2]) };
  if (dateStripped) issues.push({ code: 'cut-date', severity: 'warning', message: 'A cut date was removed; verify it in the order date field.' });
  if (isUnknownElementalCandidate(options.drug)) issues.push({ code: 'unknown-elemental-equivalent', severity: 'blocking', message: 'This strength may describe an elemental equivalent, but the compound/formulation could not be verified.' });
  if (!isScale && /\b(?:insulin|humalog|novolog|lantus)\b/i.test(options.drug) && /\b(?:ml|milliliter)\b/i.test(normalized)) issues.push({ code: 'insulin-volume-input', severity: 'blocking', message: 'Insulin was entered in mL. Verify the intended unit dose before use.' });
  if (slidingScale) validateScale(slidingScale, issues); else if (!separateRegimens) { if (!order.dose) issues.push({ code: 'missing-dose', severity: 'blocking', message: 'Could not identify a dose.' }); if (!order.route) issues.push({ code: 'missing-route', severity: 'warning', message: 'Could not identify a route.' }); if (!order.frequency) issues.push({ code: 'missing-frequency', severity: 'warning', message: 'Could not identify a frequency.' }); }
  return order;
}
function number(value: number): string { return String(Number(value.toFixed(3))); }
function doseToken(dose: Dose, deliveryRoute?: Route): string {
  const quantity = dose.quantity === 0.5 && ['tablet', 'capsule'].includes(dose.unit) ? '1/2' : number(dose.quantity);
  const base: Record<DoseUnit, string> = { tablet: `${quantity}T`, capsule: `${quantity}C`, packet: `${quantity}PKT`, ml: `${deliveryRoute === 'SQ' ? 'INJ' : 'ADM'} ${quantity}ML`, mg: `INJ ${quantity}MG`, mcg: `INJ ${quantity}MCG`, gm: `ADM ${quantity}GM`, unit: `INJ ${quantity} UN`, patch: `${quantity}PA` };
  return dose.calculatedAmount ? `${base[dose.unit]} (${number(dose.calculatedAmount.amount)}${dose.calculatedAmount.unit})` : base[dose.unit];
}
export function renderSig(order: ParsedSigOrder): string {
  if (order.retainedRegimen !== undefined) return order.retainedRegimen;
  if (order.slidingScaleSig !== undefined) return order.slidingScaleSig;
  if (order.slidingScale) return `CBS ${order.frequency === 'ACHS' ? 'ACHS' : 'AC'} SS ${order.slidingScale.map((band) => band.lower === undefined ? `<${band.upper! + 1}=${band.action}` : band.upper === undefined ? `>${band.lower - 1}=${band.action ?? `${number(band.dose ?? 0)}U`}` : `${band.lower}-${band.upper}=${number(band.dose ?? 0)}U`).join(';')}`;
  const tokens: Array<string | undefined> = [order.dose && doseToken(order.dose, order.route), order.route, order.frequency, order.namedMealQualifier, order.prn ? 'PRN' : undefined];
  const course = order.maximumCourse ?? (order.durationDays ? `X${order.durationDays}D` : undefined);
  if (order.prn) tokens.push(order.indication, course); else tokens.push(course, order.indication);
  if (order.hold) tokens.push(`HR${order.hold.heartRateBelow}SBP${order.hold.systolicBelow}`);
  const sig = tokens.filter(Boolean).join(' ').toUpperCase();
  return order.supplemental ? `${sig}. ${order.supplemental.toUpperCase()}` : sig;
}
export function translateFreeTextSig(raw: string, options: SigParseOptions): { order: ParsedSigOrder; sig: string } { const order = parseSigOrder(raw, options); return { order, sig: renderSig(order) }; }
