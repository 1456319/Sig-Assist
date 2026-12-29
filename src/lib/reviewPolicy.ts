import { matchesOutputExclusion, rejectedOutputMatches } from './clinical/outputCodePolicy';
import { looksLikeSlidingScale } from './clinical/slidingScale';
import { isSlidingScaleSig, measureSlidingScaleBudget, separateScaleOrders, type ScaleSigMeasurement } from './clinical/slidingScaleBudget';

export interface SigExclusion {
  kind: 'code' | 'sig';
  value: string;
  replacement?: string;
}

export function finalSig(text: string): string {
  return text.trim().toUpperCase();
}

const comparable = (text: string) => finalSig(text).replace(/\s+/g, ' ');

export function excludedMatches(text: string, exclusions: SigExclusion[]): SigExclusion[] {
  const sig = comparable(text);
  return exclusions.filter(item => matchesOutputExclusion(sig, item));
}

// Approval is tied to the source context, draft, preferences and shipped build.
// Changing any of them invalidates approval, even if the rendered SIG is unchanged.
export function reviewStamp(source: string, draft: string, exclusions: SigExclusion[], policyRevision = 0): string {
  return JSON.stringify([source, finalSig(draft), exclusions, policyRevision, __SIG_ASSIST_BUILD__]);
}

type ReviewBudget = ScaleSigMeasurement & { orders?: ScaleSigMeasurement[] };

export function budgetForPart(budget: ReviewBudget | undefined, index: number) {
  return budget?.orders?.[index] ?? budget;
}

/** Source/group recognition survives edits that remove the CBS/SS prefix. */
export function currentScaleBudget(sourceDirections: string, drug: string, suggestions: readonly string[], drafts: readonly string[]): ReviewBudget | undefined {
  if (!looksLikeSlidingScale(sourceDirections, drug) && ![...suggestions, ...drafts].some(isSlidingScaleSig)) return undefined;
  if (drafts.length > 1 && suggestions.length >= drafts.length && separateScaleOrders(suggestions.slice(-drafts.length))) {
    const orders = drafts.map(text => measureSlidingScaleBudget([text]));
    const longest = orders.reduce((a, b) => Math.max(a.rawLength, a.estimatedExpandedLength) >= Math.max(b.rawLength, b.estimatedExpandedLength) ? a : b);
    return { ...longest, orders };
  }
  return measureSlidingScaleBudget(drafts);
}

export function copyBlockReason(source: string, draft: string, exclusions: SigExclusion[], approved?: string, unavailable = false, policyRevision = 0, scaleBudget?: ScaleSigMeasurement): string | undefined {
  if (unavailable) return 'This order is cancelled, its source is changing, or its message profile is unverified.';
  if (!finalSig(draft)) return 'Enter a final SIG before reviewing.';
  if (/\[VERIFY THRESHOLD\]/i.test(draft)) return 'Resolve the incomplete glucose comparison using the original directions before copying or sending.';
  const rejected = rejectedOutputMatches(draft);
  if (rejected.length) return `Remove rejected packaging code(s): ${rejected.join(', ')}.`;
  if (excludedMatches(draft, exclusions).length) return 'The final SIG matches a session exclusion. Edit it or undo the exclusion.';
  const liveBudget = scaleBudget ?? currentScaleBudget(source, '', [], [draft]);
  if (liveBudget?.overLimit) return `The current sliding-scale SIG group exceeds ${liveBudget.limit} characters (${liveBudget.rawLength} typed; ${liveBudget.estimatedExpandedLength} estimated expanded). Condense the editable parts, preserve the instructions, then review again before copying or sending.`;
  if (approved !== reviewStamp(source, draft, exclusions, policyRevision)) return 'Review the current order, directions, warnings and final SIG before copying.';
}
