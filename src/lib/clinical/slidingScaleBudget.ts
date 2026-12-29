import { SIG_CODE_REFERENCE } from './sigCodeReference';
import type { AbnormalityFinding } from './types';
import { createOrdinarySigExpander } from './ordinarySigPreview';

// Local estimate only. A technician-confirmed printable scale measures 229
// here. Other SIG types retain their own limits. Check the actual preview.
export const SCALE_SIG_LIMIT = 230;
// Framework ordinary PreviewSig joins StructuredSigDocuments with this delimiter.
export const FRAMEWORK_SPLIT_SEPARATOR = ' ; ';
// Site meanings supplied by the technician; these two codes are absent from
// the bundled reference. This is an estimate, not a live Framework preview.
const siteExpansions: Record<string, string> = {
  CBS: 'CHECK BLOOD SUGAR',
  SS: 'AND INJECT SUBCUTANEOUSLY ACCORDING TO SLIDING SCALE',
};
const expandScaleSig = createOrdinarySigExpander(Object.entries({ ...SIG_CODE_REFERENCE, ...siteExpansions }));
export type ScaleConcession = 'spacing' | 'diagnosis' | 'recipient' | 'literal_ss' | 'literal_cbs' | 'companion_note';
export interface ScaleSigMeasurement {
  rawLength: number;
  estimatedExpandedLength: number;
  limit: number;
  overLimit: boolean;
}
export interface ScaleSigBudget extends ScaleSigMeasurement {
  parts: string[];
  concessions: ScaleConcession[];
}
export const isSlidingScaleSig = (sig: string) => /^(?:CBS|C\.B\.S\.)\s+.+?\s+(?:SS|S\.S\.)(?:\s|(?=[<>\d]))/i.test(sig.trim());

// Determine independence from the original rendered cards. Editing a prefix
// must never merge the counters or grant extra space to a shared regimen.
export function separateScaleOrders(parts: readonly string[]): boolean {
  return parts.length > 1 && parts.every(isSlidingScaleSig);
}

export function estimateScaleExpansion(sig: string): string {
  return expandScaleSig(sig.toUpperCase());
}

/** Measure the actual editable parts without changing spacing, codes or instructions. */
export function measureSlidingScaleBudget(parts: readonly string[], limit = SCALE_SIG_LIMIT): ScaleSigMeasurement {
  const entered = parts.filter(Boolean);
  const rawLength = entered.join(FRAMEWORK_SPLIT_SEPARATOR).length;
  const estimatedExpandedLength = entered.map(estimateScaleExpansion).join(FRAMEWORK_SPLIT_SEPARATOR).length;
  return { rawLength, estimatedExpandedLength, limit, overLimit: Math.max(rawLength, estimatedExpandedLength) > limit };
}

export function compactScaleSpacing(sig: string): string {
  return sig.toUpperCase().replace(/\s+/g, ' ').trim()
    .replace(/\s*([;=&<>])\s*/g, '$1')
    .replace(/(\d)\s*-\s*(?=\d)/g, '$1-')
    .replace(/(\d)\s+(U|ML|H)\b/g, '$1$2')
    .replace(/\s+([).,;])/g, '$1').replace(/\(\s+/g, '(')
    .replace(/\.\s+(?=PLUS\d)/g, '.')
    // A code/scale delimiter is essential for SS to expand normally.
    .replace(/\b(SS|S\.S\.)(?=[<>\d])/g, '$1 ')
    .replace(/\b(STILL)(?=[<>]\d)/g, '$1 ');
}

const diagnosisCodes = new Set(Object.entries(SIG_CODE_REFERENCE).filter(([, text]) => text.startsWith('FOR ') && !/^FOR \d/.test(text)).map(([code]) => code));
function omitDiagnosis(sig: string): string {
  return sig.replace(/\b[A-Z][A-Z0-9/]*\b/g, token => diagnosisCodes.has(token) ? '' : token)
    .replace(/\bFOR (?:(?:TYPE [12] )?DIABETES(?: MELLITUS)?(?: TYPE [12])?|DM[12]?|(?:HIGH )?BLOOD (?:GLUCOSE|SUGAR)|HYPERGLYCEMIA)\b/g, '').replace(/\s+/g, ' ').trim();
}

/** Apply concessions to the whole entered group, not independently per card. */
export function fitSlidingScaleBudget(input: readonly string[], limit = SCALE_SIG_LIMIT, options?: { untranslated?: boolean }): ScaleSigBudget {
  let parts = input.map(compactScaleSpacing);
  // Never abbreviate or delete content to force an unparsed order to fit.
  if (options?.untranslated) return { parts, ...measureSlidingScaleBudget(parts, limit), concessions: [] };
  const concessions: ScaleConcession[] = parts.some((part, index) => part !== input[index]) ? ['spacing'] : [];
  const measure = () => measureSlidingScaleBudget(parts, limit);
  const stages: Array<[ScaleConcession, (sig: string) => string]> = [
    ['diagnosis', omitDiagnosis],
    ['recipient', sig => sig.replace(/\bCALL MD\/NP\b/g, 'CALL MD')],
    ['literal_ss', sig => sig.replace(/\bSS\b/g, 'S.S.')],
    ['literal_cbs', sig => sig.replace(/\bCBS\b/g, 'C.B.S.')],
    // Only a duplicate of the separate scheduled dose can be conceded.
    ['companion_note', sig => parts.length === 2 && parts[1] === sig ? sig.replace(/(?:\.\s*|\s+)TAKE WITH (\d+(?:\.\d+)?)U DOSE$/g,
      (note, amount: string) => parts[0].startsWith('INJ ' + amount + 'U SQ ') ? '' : note).trim() : sig],
  ];
  for (const [step, transform] of stages) {
    if (!measure().overLimit) break;
    const next = parts.map(transform).map(compactScaleSpacing);
    if (next.some((part, index) => part !== parts[index])) concessions.push(step);
    parts = next;
  }
  return { parts, ...measure(), limit, concessions };
}

export function scaleBudgetFindings(budget: ScaleSigBudget): AbnormalityFinding[] {
  const descriptions: Record<ScaleConcession, string> = {
    spacing: 'unnecessary spacing removed', diagnosis: 'diagnosis omitted',
    recipient: 'CALL MD/NP shortened to CALL MD', literal_ss: 'SS changed to literal S.S.', literal_cbs: 'CBS changed to literal C.B.S.',
    companion_note: 'companion dose note omitted',
  };
  const applied = budget.concessions.map(step => descriptions[step]).join('; ');
  return [
    ...(applied ? [{ id: 'sliding_scale_concessions', tier: 'applied_correction' as const, title: 'Sliding-Scale Concessions Applied',
      message: `${applied}. Typed: ${budget.rawLength}; estimated expanded: ${budget.estimatedExpandedLength}/${budget.limit} characters across the entered SIG parts. Verify Framework Preview Sig.`, correction: applied }] : []),
    ...(budget.overLimit ? [{ id: 'sliding_scale_budget_exceeded', tier: 'uncorrected_gap' as const, title: `Sliding Scale Exceeds ${budget.limit} Characters`,
      message: `Best effort is ${budget.estimatedExpandedLength} estimated expanded characters (${budget.rawLength} typed), shared across all SIG parts. Adjust the editable draft; doses and instructions were not truncated.` }] : []),
  ];
}
