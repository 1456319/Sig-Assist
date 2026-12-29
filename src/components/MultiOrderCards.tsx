import React, { useRef, useState } from 'react';
import { SubOrderResult } from '../lib/clinical/types';
import { AbnormalityBanner } from './AbnormalityBanner';
import { Copy, Check } from 'lucide-react';
import { toast } from 'sonner';
import { useReviewSession } from '../hooks/use-review-session';
import { fitSlidingScaleBudget } from '../lib/clinical/slidingScaleBudget';
import { budgetForPart, copyBlockReason, currentScaleBudget, reviewStamp } from '../lib/reviewPolicy';
import { traceLogger } from '../lib/diagnostics/traceLogger';
import { TranslationRating, captureFeedbackCorrection } from './TranslationRating';
import type { TranslationFeedbackSnapshot } from '../lib/translationFeedbackModel';

export interface MultiOrderCardsProps {
  ratingSource?: Omit<TranslationFeedbackSnapshot, 'presentedSig' | 'currentDraft' | 'partId'>;
  primarySig?: string;
  originalDirections?: string;
  drugName?: string;
  subOrders: SubOrderResult[];
  unavailable?: boolean;
  traceId?: string;
  initialDrafts?: Record<string, string>;
  initialApprovals?: Record<string, string>;
  onDraftChange?: (subOrderId: string, draftSig: string) => void;
  onApprovalChange?: (subOrderId: string, approvedStamp: string | undefined) => void;
  onCopySubOrder?: (subOrder: SubOrderResult, draftSig: string, stamp?: string) => void;
}

export const MultiOrderCards: React.FC<MultiOrderCardsProps> = ({
  primarySig,
  originalDirections = '',
  drugName = '',
  subOrders,
  unavailable = false,
  traceId,
  initialDrafts,
  initialApprovals,
  onDraftChange,
  onApprovalChange,
  onCopySubOrder,
  ratingSource,
}) => {
  const [drafts, setDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    subOrders.forEach((o) => {
      initial[o.id] = initialDrafts?.[o.id] ?? o.suggestedSig;
    });
    return initial;
  });

  const [approvals, setApprovals] = useState<Record<string, string>>(() => {
    return initialApprovals ? { ...initialApprovals } : {};
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const draftRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const selectDraft = (id: string) => {
    draftRefs.current[id]?.focus();
    draftRefs.current[id]?.select();
  };

  const { exclusions, policyRevision } = useReviewSession();
  const enteredParts = subOrders.map(sub => drafts[sub.id] ?? sub.suggestedSig);
  const budget = currentScaleBudget(originalDirections, drugName, [primarySig || '', ...subOrders.map(sub => sub.suggestedSig)], enteredParts);

  React.useEffect(() => {
    if (unavailable) {
      setApprovals({});
      setCopiedId(null);
    }
  }, [unavailable]);

  const handleDraftChange = (id: string, value: string) => {
    if (unavailable) return;
    const upperVal = value.toUpperCase();
    traceLogger.debug('ui', 'MultiOrderCards', 'Technician edited draft Sig', { subOrderId: id, length: value.length }, undefined, traceId);
    setDrafts((prev) => ({ ...prev, [id]: upperVal }));
    setApprovals((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    onDraftChange?.(id, upperVal);
    onApprovalChange?.(id, undefined);
  };

  const handleReviewToggle = (id: string, checked: boolean) => {
    if (unavailable) return;
    traceLogger.info('ui', 'MultiOrderCards', 'Technician updated review checkbox', { subOrderId: id, reviewed: checked }, undefined, traceId);
    const subOrder = subOrders.find((s) => s.id === id);
    const draftSig = drafts[id] ?? subOrder?.suggestedSig ?? '';
    if (checked && subOrder && draftSig.trim()) {
      const stamp = reviewStamp(subOrder.suggestedSig, draftSig, exclusions, policyRevision);
      setApprovals((prev) => ({ ...prev, [id]: stamp }));
      onApprovalChange?.(id, stamp);
    } else {
      setApprovals((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      onApprovalChange?.(id, undefined);
    }
  };

  const handleCopy = async (subOrder: SubOrderResult) => {
    if (unavailable) {
      toast.error('This order is cancelled, its source is changing, or its message profile is unverified.');
      return;
    }

    const draftSig = drafts[subOrder.id] ?? subOrder.suggestedSig;
    const approvedStamp = approvals[subOrder.id];
    if (!approvedStamp || !draftSig.trim()) return;

    const blockReason = copyBlockReason(subOrder.suggestedSig, draftSig, exclusions, approvedStamp, unavailable, policyRevision, budgetForPart(budget, subOrders.indexOf(subOrder)));
    if (blockReason) {
      traceLogger.warn('ui', 'MultiOrderCards', 'Clipboard copy blocked by review policy', { subOrderId: subOrder.id, blockReason }, undefined, traceId);
      toast.error(blockReason);
      return;
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(draftSig);
        if (ratingSource) captureFeedbackCorrection({ ...ratingSource, partId: subOrder.id, presentedSig: subOrder.suggestedSig, currentDraft: draftSig }, draftSig);
        traceLogger.info('ui', 'MultiOrderCards', 'Copied sub-order Sig to clipboard', {
          subOrderId: subOrder.id,
          label: subOrder.label,
          draftSig
        }, undefined, traceId);
        toast.success(`Copied ${subOrder.label} SIG to clipboard`);
        setCopiedId(subOrder.id);
        if (onCopySubOrder) {
          onCopySubOrder(subOrder, draftSig, approvedStamp);
        }
        setTimeout(() => {
          setCopiedId(null);
        }, 2000);
      } else {
        traceLogger.warn('ui', 'MultiOrderCards', 'Clipboard API unavailable or denied', { subOrderId: subOrder.id }, undefined, traceId);
        selectDraft(subOrder.id);
        toast.error('Clipboard unavailable. The final SIG is selected; press Ctrl+C to copy it.');
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      traceLogger.error('ui', 'MultiOrderCards', 'Clipboard copy failed', { subOrderId: subOrder.id }, { name: 'ClipboardError', message: errMsg }, traceId);
      selectDraft(subOrder.id);
      toast.error('Clipboard unavailable. The final SIG is selected; press Ctrl+C to copy it.');
    }
  };

  return (
    <div className="space-y-4">
      {primarySig && (
        <div data-testid="unified-primary-sig-card" className="rounded-lg border border-primary/30 bg-primary/5 p-3.5 space-y-1.5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-primary uppercase tracking-wider">
              Unified Prescription Regimen (Primary Clinical Record)
            </span>
          </div>
          <p className="font-mono text-sm font-semibold text-foreground break-words tracking-tight">{primarySig}</p>
        </div>
      )}

      {unavailable && (
        <div data-testid="multi-order-unavailable-banner" className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive font-medium">
          This order is cancelled or its directions are currently being revised. Review and clipboard copy actions are disabled until saved.
        </div>
      )}

      {budget?.orders ? <p className="text-sm font-semibold">Separate sliding scales. Review each order against its own label preview.</p> : budget ? <div className="rounded-md border border-amber-400 p-3 text-sm" role={budget.overLimit ? 'alert' : 'status'}>
        <strong>Shared sliding-scale SIG budget: {budget.estimatedExpandedLength} / {budget.limit} estimated expanded characters ({budget.rawLength} typed).</strong>
        <p>All entered SIG parts count together. The unified preview is not counted twice. {budget.overLimit ? 'The current group exceeds the budget. Condense the editable parts without losing instructions, then review again.' : 'Review every part together in Framework Preview Sig before entry.'}</p>
      </div> : <div className="rounded-md border border-amber-200 bg-amber-50/50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <p className="mt-0.5 text-slate-600 dark:text-slate-400">
          Review and copy each of the {subOrders.length} order cards individually. Match each card to its intended entry in FrameworkLTC.
        </p>
      </div>}

      {subOrders.map((subOrder, index) => {
        const draftSig = drafts[subOrder.id] ?? subOrder.suggestedSig;
        const approved = approvals[subOrder.id];
        const partBudget = budgetForPart(budget, index);
        const separate = budget?.orders?.[index];
        const shorter = separate?.overLimit && draftSig === subOrder.suggestedSig
          ? fitSlidingScaleBudget([draftSig]).parts[0] : undefined;
        const blockReason = copyBlockReason(subOrder.suggestedSig, draftSig, exclusions, approved, unavailable, policyRevision, partBudget);
        const isReviewed = Boolean(approved && !blockReason);
        const isCopied = copiedId === subOrder.id;

        return (
          <div
            key={subOrder.id}
            data-testid={`sub-order-card-${subOrder.id}`}
            className="rounded-lg border border-border bg-card p-4 shadow-sm space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                {subOrder.label}
              </span>
              {isReviewed && !unavailable && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" /> Reviewed
                </span>
              )}
            </div>

            {subOrder.abnormalities && subOrder.abnormalities.length > 0 && (
              <AbnormalityBanner findings={subOrder.abnormalities} liveScaleBudget={!!budget} />
            )}

            <div>
              <label
                htmlFor={`draft-sig-${subOrder.id}`}
                className="block text-xs font-medium text-muted-foreground mb-1"
              >
                {`Draft SIG (${subOrder.label}) · editable, uppercase`}
              </label>
              <textarea
                ref={(element) => { draftRefs.current[subOrder.id] = element; }}
                id={`draft-sig-${subOrder.id}`}
                rows={2}
                disabled={unavailable}
                className="w-full rounded-md border border-border bg-background p-2 font-mono text-sm uppercase focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed"
                value={draftSig}
                onChange={(e) => handleDraftChange(subOrder.id, e.target.value)}
              />
              {separate ? <>
                <p role={separate.overLimit ? 'alert' : 'status'} className="mt-1 text-xs">
                  {separate.rawLength} typed · {separate.estimatedExpandedLength} / {separate.limit} estimated expanded characters
                  {separate.overLimit ? ' · shorten this order before transfer' : separate.estimatedExpandedLength > 199 ? ' · verify the complete label in Framework Preview Sig' : ''}
                </p>
                {shorter && shorter !== draftSig && <details className="mt-2 text-xs">
                  <summary className="cursor-pointer">Preview shorter wording</summary>
                  <p className="font-mono break-words">{shorter}</p>
                  <button type="button" disabled={unavailable} className="mt-1 rounded border px-2 py-1" onClick={() => handleDraftChange(subOrder.id, shorter)}>Use shorter wording for this order</button>
                </details>}
              </> : <p className="mt-1 text-xs text-muted-foreground">{draftSig.length} / {budget?.limit ?? 199} characters
                {draftSig.length > (budget?.limit ?? 199) && <strong className="text-destructive"> · over the SIG limit, edit before sending</strong>}</p>}
              {ratingSource && <TranslationRating input={{ ...ratingSource, partId: subOrder.id, presentedSig: subOrder.suggestedSig, currentDraft: draftSig }} disabled={unavailable} />}
              <button type="button" className="mt-1 text-xs underline disabled:opacity-40" disabled={unavailable || !draftSig.trim()} onClick={() => selectDraft(subOrder.id)}>Select final SIG ({subOrder.label})</button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id={`review-check-${subOrder.id}`}
                checked={isReviewed && !unavailable}
                disabled={unavailable || partBudget?.overLimit}
                onChange={(e) => handleReviewToggle(subOrder.id, e.target.checked)}
                className="rounded border-border disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <label
                htmlFor={`review-check-${subOrder.id}`}
                className={`text-xs font-medium select-none ${unavailable ? 'text-muted-foreground cursor-not-allowed' : 'text-foreground cursor-pointer'}`}
              >
                Reviewed and approved for FrameworkLTC
              </label>
            </div>

            <div>
              {blockReason && (
                <p className="text-xs text-destructive mb-2">{blockReason}</p>
              )}
              <button
                type="button"
                disabled={unavailable || !isReviewed || !draftSig.trim() || !!blockReason}
                onClick={() => handleCopy(subOrder)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
              >
                {isCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>{`Copy Reviewed SIG (${subOrder.label})`}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
