import { sigDayPart, type SigDayPart } from '../iguana/structuredSig';
import { evaluatePaxitPackaging } from './paxitEngine';
import { isInsulinProduct, looksLikeSlidingScale, splitScaleRegimens } from './slidingScale';
import type { InboundOrder } from './types';

type StructuredSplit = { kind: 'split'; directions: string[] } | { kind: 'review'; message: string };

// Every clause must be consumed. Shared limits, dates, PRN instructions,
// hold conditions and other additions require technician interpretation.
const dayPartProse: Record<SigDayPart, string> = { morning: 'every morning', afternoon: 'every afternoon', evening: 'every evening', bedtime: 'at bedtime' };
const simpleOralClause = /^(?:(take|give|administer) )?(\d{1,3}(?:\.\d{1,4})?) (tablets?|capsules?)( (?:by mouth|orally|po))? (.+)$/i;

export function evaluateStructuredSplit(inbound: InboundOrder): StructuredSplit | undefined {
  const evidence = inbound.structuredSig;
  if (!evidence || evidence.relationship === 'single') return;
  if (evidence.relationship === 'THEN') return { kind: 'review',
    message: 'The E-Rx sends sequential phases. Verify the order of the phases and keep the complete directions together.' };
  if (evidence.relationship === 'OR') return { kind: 'review',
    message: 'The E-Rx sends alternative directions. Verify the intended regimen and keep the alternatives together.' };
  if (evidence.relationship === 'ambiguous') return { kind: 'review',
    message: 'The E-Rx instruction boundaries or modifiers are incomplete or inconsistent. Compare all directions with the original before entering a split.' };

  const review = { kind: 'review' as const,
    message: 'The E-Rx sends multiple instructions. The doses, route, timing or additional instructions need to be reconciled with the original before entering a split.' };
  const doses = evidence.oralDoses;
  const packaging = evaluatePaxitPackaging(inbound.drugName, inbound.rawProse);
  if (packaging.isControlled) return { kind: 'review',
    message: 'The E-Rx sends multiple instructions for a controlled medication. Review the complete directions on a single order.' };
  // A pair of explicit insulin tables is not an oral split. Hand it to
  // the scale engine, which independently validates each schedule and table.
  // Leave OR, THEN, contradictory counts and oral dose evidence under review.
  if (evidence.relationship === 'AND' && evidence.instructionCount === 2 && !doses && isInsulinProduct(inbound.drugName)) {
    const parts = splitScaleRegimens(inbound.rawProse, inbound.drugName);
    if (parts.length === 2 && parts.every(part => looksLikeSlidingScale(part, inbound.drugName))) return;
  }
  if (!packaging.isPaxitSolid || !doses || doses.length !== 2 || doses[0].unit !== doses[1].unit
      || doses[0].time === doses[1].time || doses[0].quantity === doses[1].quantity) return review;

  const clauses = inbound.rawProse.trim().replace(/\.$/, '').replace(/\s+/g, ' ').split(/(?:,? +and +|; *)/i);
  if (clauses.length !== doses.length) return review;
  const matched = clauses.map(clause => simpleOralClause.exec(clause));
  if (!matched[0]?.[1] || !matched.every((match, i) => match
      && Number(match[2]) === doses[i].quantity && match[3].toLowerCase().replace(/s$/, '') === doses[i].unit
      && sigDayPart(match[5]) === doses[i].time)) return review;

  const verb = matched[0][1];
  return { kind: 'split', directions: matched.map((match, index) =>
    `${match![1] ?? verb} ${match![2]} ${match![3]} by mouth ${dayPartProse[doses[index].time]}`) };
}
