import type { UnexpectedStateReport } from './fullAutoSynthetic';

export const dryRunRoutes = ['morning', 'evening', 'sweeper', 'next_day_morning', 'next_day_sweeper'] as const;
export const dryRunClocks = ['before', 'at', 'after'] as const;
export const dryRunPolicies = ['unknown', 'inclusive', 'exclusive'] as const;
export const dryRunFaults = ['none', 'unknown_screen', 'modal', 'order_changed', 'missing_field', 'read_limit'] as const;
export const dryRunOrderClasses = ["unknown","paxit_profile_snf","paxit_profile_alf_valid","paxit_profile_alf_nonvalid","paxit_today","paxit_tomorrow","paxit_next_day","paxit_future","paxit_prn","paxit_partial","alf_fax","bulk_eye_ear","bulk_inhaler","bulk_liquid","bulk_nebulizer","bulk_nasal","bulk_patch","insulin_routine","insulin_prn","insulin_sliding_scale","injection_routine","injection_prn","weekday_schedule","monthly_schedule","every_n_days","duration_stop","paxit_titration","paxit_titration_future","split_sig_routine_prn","split_sig_insulin_sliding_scale","split_sig_treatments_multi_area","treatment_routine","treatment_prn","treatment_normal_saline"] as const;
const classificationEvidence = ["order_class","facility_class","product_identity","cycle_fill","unit_dose","profile_only","package_type","quantity","days_supply","pharmacy_site","order_validity","total_qty_written","refills","start_date","paxit_window","route_policy","facility_send_intent","order_type","strength","tablet_fraction","split_order","signature_evidence","agent_agreement","package_size","dose_count","breakable_package","label_count","concentration","admin_site","days_supply_chart","sliding_scale","schedule_pattern","admin_times","interval_anchor","stop_date","duration","inclusive_day_policy","titration_steps","separate_prescriptions","dc_time_policy","timezone","site_policy_reconciliation","bulk_only","split_sig_parts","routine_quantity_basis","combined_days_supply_basis","split_ui_behavior","treatment_area","application_order","frequency","diagnosis","treatment_code","normal_saline_exception"] as const;
type ClassificationEvidence = typeof classificationEvidence[number];
// Mirror of the bridge's fixed evidence contract, checked against every class
// in the regression suite. Only exact class evidence lists are accepted.
const expectedEvidence: Record<typeof dryRunOrderClasses[number], readonly ClassificationEvidence[]> = {
  "unknown": [
    "order_class",
    "facility_class",
    "product_identity"
  ],
  "paxit_profile_snf": [
    "facility_class",
    "cycle_fill",
    "unit_dose",
    "profile_only",
    "package_type",
    "quantity",
    "days_supply"
  ],
  "paxit_profile_alf_valid": [
    "facility_class",
    "cycle_fill",
    "unit_dose",
    "profile_only",
    "package_type",
    "quantity",
    "days_supply",
    "pharmacy_site",
    "order_validity",
    "total_qty_written",
    "refills"
  ],
  "paxit_profile_alf_nonvalid": [
    "facility_class",
    "cycle_fill",
    "unit_dose",
    "profile_only",
    "package_type",
    "quantity",
    "days_supply",
    "pharmacy_site",
    "order_validity",
    "total_qty_written"
  ],
  "paxit_today": [
    "start_date",
    "paxit_window",
    "route_policy"
  ],
  "paxit_tomorrow": [
    "start_date",
    "paxit_window",
    "route_policy"
  ],
  "paxit_next_day": [
    "start_date",
    "paxit_window",
    "route_policy"
  ],
  "paxit_future": [
    "facility_class",
    "cycle_fill",
    "unit_dose",
    "profile_only",
    "package_type",
    "quantity",
    "days_supply",
    "start_date",
    "paxit_window",
    "facility_send_intent"
  ],
  "paxit_prn": [
    "order_type",
    "unit_dose",
    "quantity",
    "days_supply",
    "paxit_window"
  ],
  "paxit_partial": [
    "strength",
    "product_identity",
    "tablet_fraction",
    "split_order"
  ],
  "alf_fax": [
    "facility_class",
    "pharmacy_site",
    "order_validity",
    "signature_evidence",
    "agent_agreement"
  ],
  "bulk_eye_ear": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply"
  ],
  "bulk_inhaler": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "dose_count"
  ],
  "bulk_liquid": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "breakable_package",
    "label_count"
  ],
  "bulk_nebulizer": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "strength",
    "breakable_package"
  ],
  "bulk_nasal": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "dose_count"
  ],
  "bulk_patch": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply"
  ],
  "insulin_routine": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site",
    "days_supply_chart"
  ],
  "insulin_prn": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site",
    "days_supply_chart"
  ],
  "insulin_sliding_scale": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site",
    "sliding_scale",
    "days_supply_chart"
  ],
  "injection_routine": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site"
  ],
  "injection_prn": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site"
  ],
  "weekday_schedule": [
    "schedule_pattern",
    "admin_times",
    "start_date"
  ],
  "monthly_schedule": [
    "schedule_pattern",
    "admin_times",
    "start_date"
  ],
  "every_n_days": [
    "schedule_pattern",
    "interval_anchor",
    "start_date"
  ],
  "duration_stop": [
    "start_date",
    "stop_date",
    "duration",
    "inclusive_day_policy"
  ],
  "paxit_titration": [
    "product_identity",
    "strength",
    "titration_steps",
    "separate_prescriptions",
    "start_date",
    "duration",
    "admin_times",
    "stop_date",
    "dc_time_policy",
    "paxit_window",
    "timezone"
  ],
  "paxit_titration_future": [
    "product_identity",
    "strength",
    "titration_steps",
    "separate_prescriptions",
    "start_date",
    "duration",
    "admin_times",
    "stop_date",
    "dc_time_policy",
    "paxit_window",
    "timezone",
    "quantity",
    "days_supply",
    "profile_only",
    "cycle_fill",
    "unit_dose",
    "package_type",
    "site_policy_reconciliation"
  ],
  "split_sig_routine_prn": [
    "product_identity",
    "bulk_only",
    "split_sig_parts",
    "order_type",
    "routine_quantity_basis",
    "combined_days_supply_basis",
    "schedule_pattern",
    "split_ui_behavior"
  ],
  "split_sig_insulin_sliding_scale": [
    "product_identity",
    "bulk_only",
    "split_sig_parts",
    "concentration",
    "sliding_scale",
    "routine_quantity_basis",
    "combined_days_supply_basis",
    "admin_times",
    "admin_site",
    "split_ui_behavior"
  ],
  "split_sig_treatments_multi_area": [
    "product_identity",
    "bulk_only",
    "split_sig_parts",
    "treatment_area",
    "routine_quantity_basis",
    "combined_days_supply_basis",
    "split_ui_behavior"
  ],
  "treatment_routine": [
    "product_identity",
    "package_size",
    "quantity",
    "order_type",
    "application_order",
    "treatment_area",
    "frequency",
    "diagnosis",
    "treatment_code",
    "normal_saline_exception"
  ],
  "treatment_prn": [
    "product_identity",
    "package_size",
    "quantity",
    "order_type",
    "application_order",
    "treatment_area",
    "frequency",
    "diagnosis",
    "treatment_code",
    "normal_saline_exception"
  ],
  "treatment_normal_saline": [
    "product_identity",
    "package_size",
    "quantity",
    "order_type",
    "application_order",
    "treatment_area",
    "frequency",
    "diagnosis",
    "treatment_code",
    "normal_saline_exception",
    "site_policy_reconciliation"
  ]
};
export const dryRunPatientBranches = ['direct', 'patient_selection', 'patient_orders', 'patient_both'] as const;
export const dryRunSubstitutions = ['none', 'generic_substitution', 'biosimilar_substitution', 'house_stock'] as const;
export const dryRunBatchCases = ['matching', 'other_directions', 'other_rx_entry', 'blank_directions', 'blank_rx_entry', 'unavailable_directions', 'unavailable_rx_entry'] as const;
export const dryRunQueueFolders = ["All","Inbound","Refills","Change","Cancel","Processed","Problem","Pending","WaitingForClarification","unknown"] as const;
export const dryRunQueueMessageTypes = ["NewRx","RenewalRequest","ChangeRx","CancelRx","Denial","unknown"] as const;
export const dryRunPriorFacilityScopes = ['same_facility', 'cross_facility_shared_label'] as const;
const priorBatchLabels = ['fixture_a', 'fixture_b'] as const;
export interface DryRunInput {
  route: typeof dryRunRoutes[number]; clock: typeof dryRunClocks[number];
  policy: typeof dryRunPolicies[number]; fault: typeof dryRunFaults[number]; orderClass?: typeof dryRunOrderClasses[number];
  sequence?: 'newrx'; patientBranch?: typeof dryRunPatientBranches[number]; substitution?: typeof dryRunSubstitutions[number];
  priorSessionBatch?: typeof priorBatchLabels[number]; priorFacilityScope?: typeof dryRunPriorFacilityScopes[number];
  workQueueFolder?: typeof dryRunQueueFolders[number]; workQueueMessageType?: typeof dryRunQueueMessageTypes[number];
  expectedBatch?: 'fixture_a' | 'fixture_b' | null; batchCase?: typeof dryRunBatchCases[number]; wizardButtons?: 'inverted' | 'unverified' | 'denial';
}
const legacyViews = ['directions', 'product_selection', 'rx_entry'] as const;
const views = [...legacyViews, 'work_queue', 'patient_selection', 'patient_orders', 'facility_selection', 'admit_patient', 'order_selection', 'change_patient', 'generic_substitution', 'biosimilar_substitution', 'house_stock'] as const;
const reasons = ['OK', 'READ_FAILED', 'IDENTITY_CHANGED', 'FOCUS_OR_MODAL', 'UNSUPPORTED_PAGE', 'FIELD_CHANGED', 'CUTOFF_POLICY_UNKNOWN', 'ORDER_CLASS_REVIEW_REQUIRED', 'STICKY_BATCH_CARRYOVER', 'BATCH_MISMATCH', 'WIZARD_BUTTON_UNVERIFIED', 'WIZARD_DENIAL_BLOCKED', 'WORK_QUEUE_SCOPE_BLOCKED'] as const;
const codes = ['OK', 'SELECTION_REQUIRED', 'BUSY', 'PASSIVE_PAUSED', 'READ_TIMEOUT', 'WINDOW_UNAVAILABLE', 'FRAMEWORK_NOT_RESPONDING', 'CURRENT_ORDER_UNAVAILABLE', 'CURRENT_ORDER_AMBIGUOUS', 'PON_AMBIGUOUS', 'ORDER_CHANGED', 'READ_LIMIT', 'WORKFLOW_SNAPSHOT_FAILED'] as const;
const roles = ['draft_sig', 'drug', 'quantity', 'days_supply', 'start_date', 'delivery_date', 'batch', 'delivery_id'] as const;
type Frame = {
  workQueueFolder?: typeof dryRunQueueFolders[number]; workQueueMessageType?: typeof dryRunQueueMessageTypes[number];
  batchComparison?: 'matching' | 'sticky_carryover' | 'mismatch' | 'unavailable';
  wizardGuard?: 'process_back_refuse_next_blocked' | 'unverified_blocked' | 'denial_blocked';
  expectedView: typeof views[number]; observedView: typeof views[number] | 'unknown';
  snapshotCode: typeof codes[number]; identity: 'verified' | 'changed' | 'unknown';
  preview: 'none' | 'present_or_unavailable' | 'unknown';
  roles: typeof roles[number][]; unavailable: typeof roles[number][]; reason: typeof reasons[number];
};
export interface DryRunTrace extends DryRunInput {
  schemaVersion: 1; synthetic: true; policyOutcome: 'not_evaluated' | 'unknown' | 'eligible' | 'cutoff_review';
  classification?: { status: 'review_required'; requiredEvidence: ClassificationEvidence[] };
  frames: Frame[]; state: 'held' | 'ready_for_review'; reason: typeof reasons[number]; elapsedMs: number;
  writeAttempted: false; writeUncertain: false;
}
function oneOf<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === 'string' && choices.includes(value as T);
}
const roleList = (v: unknown): v is typeof roles[number][] => Array.isArray(v) && v.length <= roles.length && v.every(x => oneOf(x, roles));

/** Reconstruct only allowlisted metadata; never export supplied raw snapshots. */
export function sanitizeDryRunTrace(value: unknown): DryRunTrace | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const r = value as Record<string, unknown>;
  if (r.schemaVersion !== 1 || r.synthetic !== true || r.writeAttempted !== false || r.writeUncertain !== false ||
      !oneOf(r.route, dryRunRoutes) || !oneOf(r.clock, dryRunClocks) || !oneOf(r.policy, dryRunPolicies) || !oneOf(r.fault, dryRunFaults) ||
      !oneOf(r.policyOutcome, ['not_evaluated', 'unknown', 'eligible', 'cutoff_review'] as const) ||
      !oneOf(r.state, ['held', 'ready_for_review'] as const) || !oneOf(r.reason, reasons) ||
      typeof r.elapsedMs !== 'number' || !Number.isFinite(r.elapsedMs) || r.elapsedMs < 0 ||
      !Array.isArray(r.frames) || r.frames.length < 1 || r.frames.length > 7) return undefined;
  let classification: DryRunTrace['classification'];
  if (r.orderClass !== undefined) {
    if (!oneOf(r.orderClass, dryRunOrderClasses) || !r.classification || typeof r.classification !== 'object') return undefined;
    const c = r.classification as Record<string, unknown>;
    if (c.status !== 'review_required' || !Array.isArray(c.requiredEvidence) || !c.requiredEvidence.length ||
        c.requiredEvidence.length > classificationEvidence.length || !c.requiredEvidence.every(v => oneOf(v, classificationEvidence))) return undefined;
    const expected = expectedEvidence[r.orderClass];
    if (c.requiredEvidence.length !== expected.length || !expected.every((role, index) => role === (c.requiredEvidence as unknown[])[index])) return undefined;
    classification = { status: 'review_required', requiredEvidence: Array.from(expected) };
    if (r.state !== 'held') return undefined;
  } else if (r.classification !== undefined || r.reason === 'ORDER_CLASS_REVIEW_REQUIRED') return undefined;
  let sequence: typeof views[number][] = Array.from(legacyViews);
  let sequenceFields: Partial<DryRunInput> = {};
  if (r.sequence !== undefined) {
    if (r.sequence !== 'newrx' || !oneOf(r.patientBranch, dryRunPatientBranches) || !oneOf(r.substitution, dryRunSubstitutions) ||
        !(r.expectedBatch === null || r.expectedBatch === 'fixture_a' || r.expectedBatch === 'fixture_b') ||
        !oneOf(r.batchCase, dryRunBatchCases) || !oneOf(r.wizardButtons, ['inverted', 'unverified', 'denial'] as const)) return undefined;
    sequenceFields = { sequence: 'newrx', patientBranch: r.patientBranch, substitution: r.substitution, expectedBatch: r.expectedBatch, batchCase: r.batchCase, wizardButtons: r.wizardButtons };
    sequence = ['work_queue'];
    if (r.patientBranch === 'patient_selection' || r.patientBranch === 'patient_both') sequence.push('patient_selection');
    if (r.patientBranch === 'patient_orders' || r.patientBranch === 'patient_both') sequence.push('patient_orders');
    sequence.push('product_selection');
    if (r.substitution !== 'none') sequence.push(r.substitution);
    sequence.push('directions', 'rx_entry');
  }
  const extensionPresent = r.priorSessionBatch !== undefined || r.priorFacilityScope !== undefined || r.workQueueFolder !== undefined || r.workQueueMessageType !== undefined;
  if (extensionPresent && r.sequence !== 'newrx') return undefined;
  if (r.priorSessionBatch !== undefined) {
    if (!oneOf(r.priorSessionBatch, priorBatchLabels)) return undefined;
    sequenceFields.priorSessionBatch = r.priorSessionBatch;
  }
  if (r.priorFacilityScope !== undefined) {
    if (!sequenceFields.priorSessionBatch || !oneOf(r.priorFacilityScope, dryRunPriorFacilityScopes)) return undefined;
    sequenceFields.priorFacilityScope = r.priorFacilityScope;
  }
  if (r.workQueueFolder !== undefined) {
    if (!oneOf(r.workQueueFolder, dryRunQueueFolders)) return undefined;
    sequenceFields.workQueueFolder = r.workQueueFolder;
  }
  if (r.workQueueMessageType !== undefined) {
    if (!oneOf(r.workQueueMessageType, dryRunQueueMessageTypes)) return undefined;
    sequenceFields.workQueueMessageType = r.workQueueMessageType;
  }
  const evaluateScope = r.workQueueFolder !== undefined || r.workQueueMessageType !== undefined;
  if (r.frames.length > sequence.length) return undefined;
  const frames: Frame[] = [];
  // Extended Pass B traces have deterministic scripted evidence. Check every
  // frame's metadata as well as guard precedence; older v1 archives retain
  // their existing validation contract.
  const fixtureRequired: Partial<Record<typeof views[number], readonly typeof roles[number][]>> = {
    directions: ['draft_sig'], product_selection: ['drug'],
    rx_entry: ['quantity', 'days_supply', 'start_date', 'delivery_date', 'batch', 'delivery_id'],
  };
  for (let i = 0; i < r.frames.length; i++) {
    const f = r.frames[i];
    if (!f || f.expectedView !== sequence[i] || !oneOf(f.observedView, [...views, 'unknown'] as const) ||
        !oneOf(f.snapshotCode, codes) || !oneOf(f.identity, ['verified', 'changed', 'unknown'] as const) ||
        !oneOf(f.preview, ['none', 'present_or_unavailable', 'unknown'] as const) || !roleList(f.roles) || !roleList(f.unavailable) ||
        !oneOf(f.reason, reasons) || (i < r.frames.length - 1 && f.reason !== 'OK')) return undefined;
    const checkBatch = r.sequence === 'newrx' && ['directions','rx_entry'].includes(sequence[i]);
    const checkWizard = r.sequence === 'newrx' && sequence[i] === 'work_queue';
    if (checkBatch ? !oneOf(f.batchComparison, ['matching', 'sticky_carryover', 'mismatch', 'unavailable'] as const) : f.batchComparison !== undefined) return undefined;
    if (checkWizard ? !oneOf(f.wizardGuard, ['process_back_refuse_next_blocked', 'unverified_blocked', 'denial_blocked'] as const) : f.wizardGuard !== undefined) return undefined;
    if (f.reason === 'OK' && (checkBatch && f.batchComparison !== 'matching' || checkWizard && f.wizardGuard !== 'process_back_refuse_next_blocked')) return undefined;
    if (f.reason === 'STICKY_BATCH_CARRYOVER' && (!checkBatch || f.batchComparison !== 'sticky_carryover' || r.expectedBatch !== null)) return undefined;
    if (f.reason === 'BATCH_MISMATCH' && (!checkBatch || !['mismatch','unavailable'].includes(f.batchComparison))) return undefined;
    if (f.reason === 'WIZARD_BUTTON_UNVERIFIED' && (!checkWizard || f.wizardGuard !== 'unverified_blocked')) return undefined;
    const denial = r.wizardButtons === 'denial' || evaluateScope && r.workQueueMessageType === 'Denial';
    if (f.reason === 'WIZARD_DENIAL_BLOCKED' && (!checkWizard || f.wizardGuard !== 'denial_blocked' || !denial)) return undefined;
    if (checkWizard && f.wizardGuard === 'denial_blocked' && !denial) return undefined;
    const scopeChecked = checkWizard && evaluateScope;
    const expectedFolder = sequenceFields.workQueueFolder ?? 'unknown';
    const expectedType = sequenceFields.workQueueMessageType ?? 'unknown';
    if (scopeChecked ? f.workQueueFolder !== expectedFolder || f.workQueueMessageType !== expectedType
      : f.workQueueFolder !== undefined || f.workQueueMessageType !== undefined) return undefined;
    const scopeBlocked = scopeChecked && (expectedFolder !== 'Inbound' || expectedType !== 'NewRx');
    if (f.reason === 'WORK_QUEUE_SCOPE_BLOCKED' && (!scopeBlocked || f.wizardGuard !== 'process_back_refuse_next_blocked')) return undefined;
    if (extensionPresent && checkWizard) {
      const guard = denial ? 'denial_blocked' : r.wizardButtons === 'unverified' ? 'unverified_blocked' : 'process_back_refuse_next_blocked';
      const reason = denial ? 'WIZARD_DENIAL_BLOCKED' : guard === 'unverified_blocked' ? 'WIZARD_BUTTON_UNVERIFIED' : scopeBlocked ? 'WORK_QUEUE_SCOPE_BLOCKED' : 'OK';
      if (f.wizardGuard !== guard || f.reason !== reason) return undefined;
    }
    let expectedBatchComparison: Frame['batchComparison'];
    let expectedBatchPresent = false;
    let expectedBatchUnavailable = false;
    if (extensionPresent && checkBatch) {
      const page = sequence[i];
      let actual = sequenceFields.priorSessionBatch ?? sequenceFields.expectedBatch ?? '';
      let unreadable = false;
      // expectedBatch lives in sequenceFields even when explicitly null.
      if (sequenceFields.batchCase === 'other_' + page) actual = sequenceFields.expectedBatch === 'fixture_b' ? 'fixture_a' : 'fixture_b';
      if (sequenceFields.batchCase === 'blank_' + page) actual = '';
      if (sequenceFields.batchCase === 'unavailable_' + page || page === 'rx_entry' && r.fault === 'missing_field') unreadable = true;
      expectedBatchPresent = !unreadable && actual !== '';
      expectedBatchUnavailable = unreadable;
      const expected = sequenceFields.expectedBatch ?? '';
      const comparison = unreadable ? 'unavailable' : actual === expected ? 'matching' : actual && !expected ? 'sticky_carryover' : 'mismatch';
      const reason = comparison === 'sticky_carryover' ? 'STICKY_BATCH_CARRYOVER' : comparison !== 'matching' ? 'BATCH_MISMATCH' : page === 'rx_entry' && classification ? 'ORDER_CLASS_REVIEW_REQUIRED' : 'OK';
      if (f.batchComparison !== comparison || f.reason !== reason) return undefined;
      expectedBatchComparison = comparison;
    }
    if (extensionPresent) {
      const page = sequence[i];
      const productFault = page === 'product_selection' ? r.fault : 'none';
      const readFailed = productFault === 'read_limit';
      const observedView = readFailed || productFault === 'unknown_screen' ? 'unknown' : page;
      const identity = readFailed ? 'unknown' : productFault === 'order_changed' ? 'changed' : 'verified';
      const preview = readFailed ? 'unknown' : productFault === 'modal' ? 'present_or_unavailable' : 'none';
      const expectedRoles = readFailed ? [] : roles.filter(role => role === 'batch' && checkBatch
        ? expectedBatchPresent : (fixtureRequired[page] ?? []).includes(role));
      const expectedUnavailable = expectedBatchUnavailable ? ['batch'] : [];
      const expectedReason = readFailed ? 'READ_FAILED' : productFault === 'order_changed' ? 'IDENTITY_CHANGED'
        : productFault === 'modal' ? 'FOCUS_OR_MODAL' : productFault === 'unknown_screen' ? 'UNSUPPORTED_PAGE'
        : checkWizard ? denial ? 'WIZARD_DENIAL_BLOCKED' : r.wizardButtons === 'unverified' ? 'WIZARD_BUTTON_UNVERIFIED' : scopeBlocked ? 'WORK_QUEUE_SCOPE_BLOCKED' : 'OK'
        : expectedBatchComparison === 'sticky_carryover' ? 'STICKY_BATCH_CARRYOVER'
        : expectedBatchComparison === 'mismatch' || expectedBatchComparison === 'unavailable' ? 'BATCH_MISMATCH'
        : page === 'rx_entry' && classification ? 'ORDER_CLASS_REVIEW_REQUIRED' : 'OK';
      if (f.observedView !== observedView || f.identity !== identity || f.preview !== preview ||
          f.snapshotCode !== (readFailed ? 'READ_LIMIT' : 'OK') || f.reason !== expectedReason ||
          JSON.stringify(f.roles) !== JSON.stringify(expectedRoles) || JSON.stringify(f.unavailable) !== JSON.stringify(expectedUnavailable)) return undefined;
    }
    const canonical: Frame = { expectedView: sequence[i], observedView: f.observedView, snapshotCode: f.snapshotCode,
      identity: f.identity, preview: f.preview, roles: Array.from(new Set<Frame['roles'][number]>(f.roles)), unavailable: Array.from(new Set<Frame['unavailable'][number]>(f.unavailable)), reason: f.reason,
      ...(checkBatch ? { batchComparison: f.batchComparison as Frame['batchComparison'] } : {}), ...(checkWizard ? { wizardGuard: f.wizardGuard as Frame['wizardGuard'] } : {}),
      ...(scopeChecked ? { workQueueFolder: expectedFolder, workQueueMessageType: expectedType } : {}) };
    // Match the bridge's exact deterministic frame contract for new fixtures.
    // No arbitrary extra frame fields (including raw batch text) survive.
    if (extensionPresent && (Object.keys(f).length !== Object.keys(canonical).length ||
        Object.keys(canonical).some(key => JSON.stringify(f[key]) !== JSON.stringify(canonical[key as keyof Frame])))) return undefined;
    frames.push(canonical);
  }
  const final = frames[frames.length - 1];
  if (extensionPresent) {
    const outcome = frames[0].reason !== 'OK' ? 'not_evaluated' : r.policy === 'unknown' ? 'unknown'
      : r.clock === 'before' || r.clock === 'at' && r.policy === 'inclusive' ? 'eligible' : 'cutoff_review';
    if (r.policyOutcome !== outcome || outcome !== 'eligible' && frames.length !== 1) return undefined;
  }
  if (r.reason === 'ORDER_CLASS_REVIEW_REQUIRED' && (!classification || frames.length !== sequence.length || r.policyOutcome !== 'eligible')) return undefined;
  if (r.state === 'ready_for_review' && (r.reason !== 'OK' || r.policyOutcome !== 'eligible' || frames.length !== sequence.length || frames.some(f => f.reason !== 'OK'))) return undefined;
  if (r.state === 'held' && (r.reason === 'OK' || (r.reason === 'CUTOFF_POLICY_UNKNOWN'
    ? frames.length !== 1 || final.reason !== 'OK' || !['unknown', 'cutoff_review'].includes(r.policyOutcome)
    : final.reason !== r.reason))) return undefined;
  return { schemaVersion: 1, synthetic: true, route: r.route, clock: r.clock, policy: r.policy, fault: r.fault,
    policyOutcome: r.policyOutcome, ...sequenceFields, ...(classification ? { orderClass: r.orderClass as DryRunInput['orderClass'], classification } : {}), frames, state: r.state, reason: r.reason, elapsedMs: Math.min(60000, Math.round(r.elapsedMs)),
    writeAttempted: false, writeUncertain: false };
}

export async function runFixtureDryRun(input: DryRunInput): Promise<DryRunTrace | undefined> {
  try {
    const response = await fetch('/connector/fullauto/dry-run', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, synthetic: true }), signal: AbortSignal.timeout(3000) });
    if (!response.ok) return undefined;
    const result = await response.json();
    const trace = result?.ok === true ? sanitizeDryRunTrace(result.result) : undefined;
    return trace && Object.entries(input).every(([key, value]) => trace[key as keyof DryRunInput] === value) ? trace : undefined;
  } catch { return undefined; }
}

// The final frame is authoritative for the actual page at the hold. Old
// summaries may have used unknown or modal even when the frame knew the page.
export function dryRunPageSummary(trace: DryRunTrace | undefined): Pick<UnexpectedStateReport, 'observedPage' | 'lastVerifiedPage'> {
  const frame = trace?.frames[trace.frames.length - 1];
  const lastVerified = trace?.frames.slice().reverse().find(f => f.reason === 'OK');
  return { observedPage: frame && frame.observedView !== 'unknown' ? frame.observedView : frame?.preview === 'present_or_unavailable' ? 'modal' : 'unknown',
    lastVerifiedPage: lastVerified?.observedView ?? 'unknown' };
}

export function dryRunHold(trace: DryRunTrace | undefined): UnexpectedStateReport {
  const frame = trace?.frames[trace.frames.length - 1];
  return { schemaVersion: 1, incidentId: crypto.randomUUID(), appVersion: __SIG_ASSIST_VERSION__, buildId: __SIG_ASSIST_BUILD__,
    phase: 'observe', reason: trace && trace.reason !== 'OK' ? trace.reason : 'READ_FAILED', expectedPage: 'rx_entry',
    ...dryRunPageSummary(trace),
    elapsedMs: trace?.elapsedMs ?? 0, budgetMs: 3000, identityStatus: frame?.identity ?? 'unknown',
    verifiedRoles: [], pendingRoles: [], writeAttempted: false, writeUncertain: false,
    captureStatus: 'not_requested', technicianOutcome: 'dismissed', journalStatus: 'not_requested' };
}
