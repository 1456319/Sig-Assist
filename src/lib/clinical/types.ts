import type { IguanaOrderMetadata } from '../iguana/types';
import type { TranslationFeedbackData } from '../translationFeedbackModel';

export interface InboundOrder {
  readonly id: string;
  readonly pon: string;
  readonly drugName: string;
  readonly rawProse: string;
  readonly defaultSigTemplate?: string;
  readonly indication?: string;
  readonly primaryDiagnosisDescription?: string | null;
  readonly structuredSig?: IguanaOrderMetadata['structuredSig'];
  readonly sourceFormat: 'ncpdp_xml' | 'manual_text' | 'hl7';
  readonly traceId?: string;
}

export type AbnormalityTier = 'uncorrected_gap' | 'applied_correction' | 'potential_error';

export interface AbnormalityFinding {
  readonly id: string;
  readonly tier: AbnormalityTier;
  readonly title: string;
  readonly message: string;
  readonly correction?: string;
  readonly trigger?: string;
}

export interface SubOrderResult {
  readonly id: string;
  readonly label: string;
  readonly suggestedSig: string;
  readonly abnormalities: AbnormalityFinding[];
}

export interface ClinicalSigResult {
  readonly primarySig: string;
  readonly subOrders: SubOrderResult[];
  readonly abnormalities: AbnormalityFinding[];
  readonly traceId?: string;
}

export interface DiscrepancyReport {
  readonly translationFeedback?: TranslationFeedbackData;
  readonly storageUpdatedAt?: string;
  readonly archivedAt?: string;
  readonly id: string;
  readonly timestamp: string;
  readonly pon: string;
  readonly drugName: string;
  readonly rawProse: string;
  readonly generatedSig: string;
  readonly technicianSig: string;
  readonly notes: string;
  readonly flaggedForRph: boolean;
  readonly appVersion?: string;
  readonly buildId?: string;
  readonly context?: {
    readonly source: 'queue' | 'workbench';
    readonly traceId?: string;
    readonly defaultSigTemplate?: string;
    readonly revision?: number;
    readonly policyRevision?: number;
    readonly exclusions?: SigExclusionPreference[];
    readonly abnormalities?: readonly AbnormalityFinding[];
    readonly subOrders?: readonly { id: string; label: string; suggestedSig: string; draftSig?: string }[];
    readonly iguana?: IguanaOrderMetadata;
    readonly diagnostics?: Record<string, unknown>;
  };
}

export interface SigExclusionPreference {
  readonly kind: 'code' | 'sig';
  readonly value: string;
  readonly replacement?: string;
}

export interface TechnicianPreferences {
  readonly version: 1;
  readonly drugCodeOverrides: Record<string, string>;
  readonly defaultAdminTimes: Record<string, string>;
  readonly exclusions?: SigExclusionPreference[];
  readonly policyRevision?: number;
  readonly defaultExclusionsVersion?: number;
}
