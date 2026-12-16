import { useEffect, useState, type ReactNode, type Dispatch, type SetStateAction } from 'react';
import { sourceStamp, type QueueOrder } from '../lib/orderQueue';
import type { SigExclusion } from '../lib/reviewPolicy';
import { ReviewContext } from '../hooks/use-review-session';
import { getCitrixStorageAdapter, StoredQueueOrder } from '../lib/citrixStorage';
import { getCachedClinicalSig } from '../lib/clinical/clinicalEngine';
import { DEFAULT_EXCLUSIONS_VERSION, mergeDefaultExclusions } from '../lib/defaultExclusions';
import { toast } from 'sonner';

export function ReviewSession({ children }: { children: ReactNode }) {
  const [orders, setOrders] = useState<QueueOrder[]>([]);
  const [policy, setPolicy] = useState<{ exclusions: SigExclusion[]; revision: number; defaultExclusionsVersion?: number }>({
    exclusions: [],
    revision: 0,
  });
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    Promise.all([
      getCitrixStorageAdapter().readQueue(),
      getCitrixStorageAdapter().readPreferences(),
    ]).then(([stored, prefs]) => {
      if (stored && stored.length > 0) {
        setOrders(stored.map(o => ({
          ...o,
          facility: o.facility || 'UNKNOWN',
          patientRef: o.patientRef || 'UNKNOWN',
          directions: o.rawProse,
          drug: o.drugName,
          revision: o.revision || 1,
          previousSources: o.previousSources || [],
          cancelled: o.cancelled || false,
          draft: o.draftSig,
          approved: o.approved,
          copied: o.copied,
          defaultSig: o.defaultSig,
          subOrderDrafts: o.subOrderDrafts,
          subOrderApprovals: o.subOrderApprovals,
          subOrderCopied: o.subOrderCopied,
        } as QueueOrder)));
      }
      if (prefs) {
        const merged = mergeDefaultExclusions(prefs);
        setPolicy({
          exclusions: merged.exclusions,
          revision: prefs.policyRevision || 0,
          defaultExclusionsVersion: DEFAULT_EXCLUSIONS_VERSION,
        });
      }
      setIsHydrated(true);
    }).catch(err => {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to initialize session storage: ${msg}`);
      setIsHydrated(true);
    });
  }, []);

  useEffect(() => {
    const reconcileStorage = async () => {
      try {
        const [stored, prefs] = await Promise.all([
          getCitrixStorageAdapter().readQueue({ bypassPending: true }),
          getCitrixStorageAdapter().readPreferences({ bypassPending: true }),
        ]);
        if (stored && stored.length > 0) {
          setOrders(currentOrders => {
            const orderMap = new Map<string, QueueOrder>();
            stored.forEach(o => {
              orderMap.set(o.id, {
                ...o,
                facility: o.facility || 'UNKNOWN',
                patientRef: o.patientRef || 'UNKNOWN',
                directions: o.rawProse,
                drug: o.drugName,
                revision: o.revision || 1,
                previousSources: o.previousSources || [],
                cancelled: o.cancelled || false,
                draft: o.draftSig,
                approved: o.approved,
                copied: o.copied,
                defaultSig: o.defaultSig,
                subOrderDrafts: o.subOrderDrafts,
                subOrderApprovals: o.subOrderApprovals,
                subOrderCopied: o.subOrderCopied,
              } as QueueOrder);
            });
            currentOrders.forEach(local => {
              const remote = orderMap.get(local.id);
              if (!remote) {
                orderMap.set(local.id, local);
              } else {
                // Cancellation precedence: cancellation is a terminal lifecycle state
                const flags = {
                  cancelRxReceived: Boolean(remote.cancelRxReceived || local.cancelRxReceived),
                  manualCancellation: Boolean(remote.manualCancellation || local.manualCancellation),
                  legacyReleased: Boolean(remote.legacyReleased || local.legacyReleased),
                };
                const isCancelled = flags.manualCancellation || (!flags.legacyReleased && Boolean(remote.cancelled || local.cancelled));
                const sameRevision = local.revision === remote.revision;
                const hasLocalReview = Boolean(
                  local.approved || local.copied || local.draft !== remote.draft ||
                  Object.keys(local.subOrderDrafts ?? {}).length ||
                  Object.keys(local.subOrderApprovals ?? {}).length ||
                  Object.keys(local.subOrderCopied ?? {}).length
                );
                const preferred = local.revision > remote.revision || (sameRevision && hasLocalReview) ? local : remote;
                const differentSource = sameRevision && sourceStamp(local) !== sourceStamp(remote);
                const intakeHold = sameRevision
                  ? remote.intakeHold || local.intakeHold ||
                    (differentSource ? 'Saved copies have different source data for this revision. Investigate source, then use Revise source to resolve.' : undefined)
                  : preferred.intakeHold;
                // Preserve drafts for review, but never restore an approval across
                // a hold, cancellation, or a newly reconciled CancelRx notice.
                const clearReview = intakeHold || isCancelled || (flags.cancelRxReceived && !preferred.cancelRxReceived);
                orderMap.set(local.id, {
                  ...preferred, ...flags, cancelled: isCancelled, intakeHold,
                  ...(clearReview ? { approved: undefined, copied: undefined, subOrderApprovals: undefined, subOrderCopied: undefined } : {}),
                });
              }
            });
            return Array.from(orderMap.values());
          });
        }
        if (prefs && (prefs.exclusions || prefs.policyRevision !== undefined || prefs.defaultExclusionsVersion !== undefined)) {
          const merged = mergeDefaultExclusions(prefs);
          setPolicy(prev => ({
            exclusions: merged.exclusions,
            revision: Math.max(prefs.policyRevision || 0, prev.revision),
            defaultExclusionsVersion: DEFAULT_EXCLUSIONS_VERSION,
          }));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(`Storage reconciliation error: ${msg}`);
      }
    };

    const unsub = getCitrixStorageAdapter().onDirectoryConnected?.(reconcileStorage);
    return () => {
      unsub?.();
    };
  }, []);

  useEffect(() => {
    if (!isHydrated) return;
    getCitrixStorageAdapter().readPreferences().then(prefs => {
      getCitrixStorageAdapter().writePreferences({
        ...prefs,
        exclusions: policy.exclusions,
        policyRevision: policy.revision,
        defaultExclusionsVersion: policy.defaultExclusionsVersion ?? DEFAULT_EXCLUSIONS_VERSION,
      }).catch(err => {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(`Failed to save preferences to storage: ${msg}`);
      });
    }).catch(err => {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to read preferences from storage: ${msg}`);
    });
  }, [policy, isHydrated]);

  useEffect(() => {
    if (!isHydrated) return;
    const storedOrders: StoredQueueOrder[] = orders.map(o => {
      let isReviewed = Boolean(o.approved);
      let isCompleted = Boolean(o.copied);

      // Pending rows need no clinical evaluation just to persist pending status.
      // Keep validation for all reviewed/copied split parts and the active order.
      if (o.approved || o.copied || Object.values(o.subOrderApprovals || {}).some(Boolean) || Object.values(o.subOrderCopied || {}).some(Boolean)) {
        try {
          const clinical = getCachedClinicalSig({
            id: o.id,
            pon: o.pon,
            drugName: o.drug,
            rawProse: o.directions,
            defaultSigTemplate: o.defaultSig,
            primaryDiagnosisDescription: o.iguana?.primaryDiagnosisDescription,
            structuredSig: o.iguana?.structuredSig,
            sourceFormat: 'manual_text',
          }, { exclusions: policy.exclusions });
          if (clinical.subOrders.length > 1) {
            const allApproved = clinical.subOrders.every(sub => Boolean(o.subOrderApprovals?.[sub.id]));
            const allCopied = allApproved && clinical.subOrders.every(sub => Boolean(o.subOrderCopied?.[sub.id]));
            isReviewed = allApproved;
            isCompleted = allCopied;
          }
        } catch {
          const subOrderDraftKeys = o.subOrderDrafts ? Object.keys(o.subOrderDrafts) : [];
          const subOrderApprovalKeys = o.subOrderApprovals ? Object.keys(o.subOrderApprovals) : [];
          const subOrderCopiedKeys = o.subOrderCopied ? Object.keys(o.subOrderCopied) : [];

          if (subOrderDraftKeys.length > 1 || subOrderApprovalKeys.length > 1 || subOrderCopiedKeys.length > 1) {
            const allIds = Array.from(new Set([...subOrderDraftKeys, ...subOrderApprovalKeys, ...subOrderCopiedKeys]));
            if (allIds.length > 0) {
              const allApproved = allIds.every(id => Boolean(o.subOrderApprovals?.[id]));
              const allCopied = allApproved && allIds.every(id => Boolean(o.subOrderCopied?.[id]));
              isReviewed = allApproved;
              isCompleted = allCopied;
            }
          }
        }
      }

      const status: 'pending' | 'completed' | 'skipped' = o.cancelled ? 'skipped' : (isCompleted ? 'completed' : 'pending');

      return {
        id: o.id,
        pon: o.pon,
        drugName: o.drug,
        rawProse: o.directions,
        suggestedSig: o.draft,
        draftSig: o.draft,
        isReviewed,
        status,
        facility: o.facility,
        patientRef: o.patientRef,
        revision: o.revision,
        previousSources: o.previousSources,
        cancelled: o.cancelled,
        manualCancellation: o.manualCancellation, cancelRxReceived: o.cancelRxReceived, legacyReleased: o.legacyReleased,
        intakeHold: o.intakeHold,
        approved: o.approved,
        copied: o.copied,
        defaultSig: o.defaultSig,
        iguana: o.iguana,
        subOrderDrafts: o.subOrderDrafts,
        subOrderApprovals: o.subOrderApprovals,
        subOrderCopied: o.subOrderCopied,
      };
    });

    getCitrixStorageAdapter().writeQueue(storedOrders).catch(err => {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to save order queue to storage: ${msg}`);
    });
  }, [orders, isHydrated, policy.exclusions]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (orders.length > 0) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [orders.length]);

  const setExclusions: Dispatch<SetStateAction<SigExclusion[]>> = action => setPolicy(previous => ({
    ...previous,
    exclusions: typeof action === 'function' ? action(previous.exclusions) : action,
    revision: previous.revision + 1,
    defaultExclusionsVersion: DEFAULT_EXCLUSIONS_VERSION,
  }));
  return <ReviewContext.Provider value={{ ready: isHydrated, orders, setOrders, exclusions: policy.exclusions, policyRevision: policy.revision, setExclusions }}>{children}</ReviewContext.Provider>;
}
