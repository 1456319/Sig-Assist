import { REJECTED_OUTPUT_CODES, rejectedOutputMatches } from '../lib/clinical/outputCodePolicy';
import { useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { copyBlockReason, currentScaleBudget, excludedMatches, finalSig, reviewStamp, type SigExclusion } from '../lib/reviewPolicy';
import { useReviewSession } from '../hooks/use-review-session';
import { TranslationRating, captureFeedbackCorrection } from './TranslationRating';
import type { TranslationFeedbackSnapshot } from '../lib/translationFeedbackModel';

export const reviewInputClass = 'w-full rounded-md border border-border bg-background p-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary';
export const reviewButtonClass = 'rounded-md border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed';

interface Props {
  ratingSource?: Omit<TranslationFeedbackSnapshot, 'presentedSig' | 'currentDraft'>;
  source: string;
  originalDirections?: string;
  drugName?: string;
  suggestion: string;
  draft: string;
  approved?: string;
  unavailable?: boolean;
  warnings: string[];
  onEdit: (draft: string) => void;
  onApprove: (stamp?: string) => void;
  onCopied?: (stamp: string) => void;
  onResetSuggestion?: () => void;
}

export function SigReviewPanel({ source, originalDirections, drugName = '', suggestion, draft, approved, unavailable = false, warnings, onEdit, onApprove, onCopied, onResetSuggestion, ratingSource }: Props) {
  const { exclusions, setExclusions, policyRevision } = useReviewSession();
  const [code, setCode] = useState('');
  const [replacement, setReplacement] = useState('');
  const [copying, setCopying] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const stamp = reviewStamp(source, draft, exclusions, policyRevision);
  const reviewed = approved === stamp;
  const budget = currentScaleBudget(originalDirections ?? source, drugName, [suggestion], [draft]);
  const reason = copyBlockReason(source, draft, exclusions, approved, unavailable, policyRevision, budget);
  const suggestionExcluded = excludedMatches(suggestion, exclusions).length > 0;
  const limit = budget?.limit ?? 199;
  const tooLong = budget?.overLimit ?? draft.length > limit;

  function exclude(exclusion: SigExclusion) {
    const value = finalSig(exclusion.value).replace(/\s+/g, ' ');
    if (!value) return;
    setExclusions(items => items.some(item => item.kind === exclusion.kind && item.value === value)
      ? items : [...items, { ...exclusion, value }]);
    onApprove(undefined);
    setCode('');
    setReplacement('');
  }

  async function copy() {
    // Recheck at the clipboard boundary; the disabled button is not the policy.
    if (copyBlockReason(source, draft, exclusions, approved, unavailable, policyRevision, budget)) return;
    setCopying(true);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable in this context.');
      }
      await navigator.clipboard.writeText(finalSig(draft));
      if (ratingSource) captureFeedbackCorrection({ ...ratingSource, presentedSig: suggestion, currentDraft: draft }, finalSig(draft));
      onCopied?.(stamp);
      toast.success('Reviewed SIG copied. Match the PON and preview it in Framework.');
    } catch {
      draftRef.current?.focus();
      draftRef.current?.select();
      toast.error('Clipboard unavailable. The final SIG is selected; press Ctrl+C to copy it.');
    } finally {
      setCopying(false);
    }
  }

  return <div className="space-y-4">
    <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
      <h3 className="text-sm font-semibold">Draft suggestion · review required</h3>
      <p className="font-mono text-sm whitespace-pre-wrap">{suggestionExcluded ? 'Suggestion excluded for this session.' : finalSig(suggestion) || 'No complete suggestion. Enter a corrected SIG below.'}</p>
      {ratingSource && <TranslationRating input={{ ...ratingSource, presentedSig: suggestion, currentDraft: draft }} disabled={unavailable} />}
      <p className="text-xs text-muted-foreground">Compare every source clause. The parser can omit instructions; a suggestion is not a verified prescription.</p>
      {warnings.length > 0 && <ul className="list-disc pl-5 text-sm text-amber-600 dark:text-amber-400">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
    </div>
    <div>
      <label htmlFor={`${id}-draft`} className="block text-sm font-medium mb-1">Final SIG · editable, uppercase</label>
      <textarea ref={draftRef} id={`${id}-draft`} rows={4} className={`${reviewInputClass} font-mono`} value={draft} disabled={unavailable} onChange={event => onEdit(event.target.value.toUpperCase())} />
      <p className={`mt-1 text-xs ${tooLong ? 'text-destructive font-semibold' : 'text-muted-foreground'}`}>
        {budget ? `${draft.length} typed · ${budget.estimatedExpandedLength} / ${limit} estimated expanded characters` : `${draft.length} / ${limit} characters`}
        {!budget && tooLong && ' · over the Framework SIG limit, edit before sending'}
      </p>
      {budget && !tooLong && Math.max(budget.rawLength, budget.estimatedExpandedLength) > 199 &&
        <p className="text-xs font-semibold text-amber-800">Above the previous 199-character estimate. Verify the full label in Framework Preview Sig.</p>}
      {budget?.overLimit && <p role="alert" className="text-sm font-semibold text-destructive">The current sliding-scale draft exceeds the {limit}-character budget. Condense the editable SIG without losing instructions, then review again.</p>}
    </div>
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={reviewed} disabled={unavailable || budget?.overLimit || !draft.trim() || excludedMatches(draft, exclusions).length > 0 || rejectedOutputMatches(draft).length > 0} onChange={event => onApprove(event.target.checked ? stamp : undefined)} />
      I matched the order and checked all original directions, warnings and the final SIG. I will verify Framework Preview Sig and its quantity, schedule and days’ supply effects.
    </label>
    <div className="flex flex-wrap gap-2">
      <button className={`${reviewButtonClass} bg-primary text-primary-foreground`} disabled={!!reason || copying} onClick={copy}>Copy reviewed SIG</button>
      <button type="button" className={reviewButtonClass} disabled={unavailable || !draft.trim()} onClick={() => { draftRef.current?.focus(); draftRef.current?.select(); }}>Select final SIG</button>
      {onResetSuggestion && suggestion && finalSig(draft) !== finalSig(suggestion) && (
        <button type="button" className={reviewButtonClass} onClick={onResetSuggestion}>Use calculated suggestion</button>
      )}
      <button className={reviewButtonClass} disabled={!draft.trim()} onClick={() => exclude({ kind: 'sig', value: draft })}>Never use this SIG</button>
    </div>
    {reason && <p className="text-xs text-muted-foreground" role="status">{reason}</p>}
    <details className="rounded-lg border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">Saved exclusions ({exclusions.length})</summary>
      <p className="text-xs text-muted-foreground my-2">Preferences are shared by the queue and workbench and saved in browser cache or your connected folder. Suggestions replace excluded codes with your replacement or their verified dictionary expansion. Unknown codes need a replacement or manual translation. Existing edited drafts are retained for review. Use Undo to remove a saved exclusion.</p>
      <p className="text-xs my-2">Built-in packaging restrictions (always enforced): {Object.keys(REJECTED_OUTPUT_CODES).join(", ")}. These are the restrictions reported so far, not a complete vendor list.</p>
      <div className="flex flex-wrap gap-2">
        <input aria-label="SIG code to exclude" value={code} onChange={event => setCode(event.target.value.toUpperCase())} className={reviewInputClass} placeholder="Code or phrase, e.g. QD, 3 ML" />
        <input aria-label="Replacement for excluded code" value={replacement} onChange={event => setReplacement(event.target.value.toUpperCase())} className={reviewInputClass} placeholder="Replacement (e.g. 1 VIAL or dictionary code)" />
        <button className={reviewButtonClass} disabled={!code.trim()} onClick={() => exclude({ kind: 'code', value: code, replacement: replacement.trim() || undefined })}>Exclude code</button>
      </div>
      <ul className="mt-2 space-y-2">{exclusions.map((item, index) => <li key={`${item.kind}:${item.value}`} className="flex items-center justify-between gap-3 text-sm">
        <span className="break-all">{item.kind === 'code' ? 'Code' : 'SIG'}: {item.value}{item.replacement ? ` → ${item.replacement}` : ''}</span>
        <button className={reviewButtonClass} onClick={() => setExclusions(items => items.filter((_, position) => position !== index))}>Undo</button>
      </li>)}</ul>
    </details>
  </div>;
}
