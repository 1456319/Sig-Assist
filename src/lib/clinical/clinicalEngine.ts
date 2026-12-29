import { InboundOrder, ClinicalSigResult, SubOrderResult, AbnormalityFinding, TechnicianPreferences } from './types';
import { calculateDoseAndVolume } from './doseCalculator';
import { resolveFrequencyAndSchedule } from './frequencyEngine';
import { hasSigIndication, resolveIndicationToken, resolvePrimaryDiagnosisIndication } from './indicationEngine';
import { evaluatePaxitPackaging } from './paxitEngine';
import { traceLogger } from '../diagnostics/traceLogger';
import { splitSupplementalDirections, uppercaseDirections } from './instructionClauses';
import { translateRecognizedPhrases } from './partialTranslation';
import { mergeRepeatedSolidDirections } from './repeatedDirections';
import { splitMixedTabletDose } from './paxitFractionalDose';
import { applyOutputCodePolicy } from './outputCodePolicy';
import { resolveTreatmentOrder } from './treatmentOrderEngine';
import { resolveLidocainePatch } from './lidocainePatch';
import { isInsulinProduct, looksLikeSlidingScale, splitScaleRegimens } from './slidingScale';
import { compactScaleSpacing, fitSlidingScaleBudget, scaleBudgetFindings, separateScaleOrders } from './slidingScaleBudget';
import { evaluateStructuredSplit } from './structuredSplit';

function sameStandaloneApapLimit(supplemental: string | undefined, code: string | undefined, drugName: string): boolean {
  const expectedMg = code === '3GME' ? 3000 : code === 'NTE4' ? 4000 : undefined;
  if (!supplemental || expectedMg === undefined) return false;
  const limit = /^(?:DO NOT|NOT TO) EXCEED\s+(\d+(?:,\d{3})*(?:\.\d+)?)\s*(MG|GMS?|GRAMS?|G)(?:\s+OF\s+(ACETAMINOPHEN|TYLENOL|APAP))?\s+(?:IN|PER)\s+(?:A\s+)?24\s*(?:HOURS?|HRS?|HR|H)(?:\s+PERIOD)?[.;]?$/i.exec(supplemental.trim());
  if (!limit) return false;
  // An unnamed limit is equivalent only for an identifiable single-ingredient
  // product. Leave a combination product's unnamed limit in the source wording.
  if (!limit[3] && !/^(?:ACETAMINOPHEN|APAP|TYLENOL(?: (?:EXTRA|REGULAR) STRENGTH)?)\s+(?:(?:ORAL|TAB(?:LET)?S?|CAPLETS?)\s+)*\d+(?:\.\d+)?\s*MG(?:\s+(?:ORAL|TAB(?:LET)?S?|CAPLETS?))*$/i.test(drugName.trim())) return false;
  const amount = Number(limit[1].replace(/,/g, ''));
  return (limit[2].toUpperCase() === 'MG' ? amount : amount * 1000) === expectedMg;
}

function assembleSig(
  drugName: string,
  rawProse: string,
  defaultTemplate?: string,
  preferences?: Partial<TechnicianPreferences>,
  fallbackIndication?: string
): { sig: string; abnormalities: AbnormalityFinding[] } {
  const repeated = mergeRepeatedSolidDirections(drugName, rawProse);
  rawProse = repeated.prose;
  // Scale doses, rescue medication, and fixed additions have their own parser.
  // The ordinary single-dose calculator must not read glucagon mL as insulin.
  if (looksLikeSlidingScale(rawProse, drugName)) {
    const scale = resolveFrequencyAndSchedule(rawProse, undefined, drugName, { deferScaleBudget: true });
    return { sig: scale.slidingScaleString || uppercaseDirections(rawProse), abnormalities: scale.abnormalities };
  }
  const doseRes = calculateDoseAndVolume(drugName, rawProse);
  const clauses = looksLikeSlidingScale(rawProse, drugName)
    ? { primary: rawProse, supplemental: '' }
    : splitSupplementalDirections(doseRes.scheduleProse || rawProse);
  const preparationTemplate = doseRes.preparationWasExplicit ? doseRes.preparationTemplate : defaultTemplate?.trim() || doseRes.preparationTemplate;
  const duplicateApapLimit = sameStandaloneApapLimit(clauses.supplemental, doseRes.apapLimitToken, drugName);
  const primary = duplicateApapLimit ? clauses.primary.replace(/\s+PLEASE$/i, '') : clauses.primary;
  // A stored dose/schedule template can silently replace both a NEB dose and
  // its current frequency. Use the source schedule for nebulizer administrations.
  const schedule = resolveFrequencyAndSchedule(primary, doseRes.routeToken === 'NEB' ? undefined : preparationTemplate, drugName);
  // A terminal meal phrase after a simple BP hold is already represented by
  // the with-meals frequency code. Leave separate or qualified hold actions alone.
  const mealHold = !clauses.supplemental && !schedule.blendedTemplate && /^(?:WMQD|WMBID|WMTID)$/.test(schedule.frequencyToken)
    ? /^(\((?:H|HOLD (?:IF|WHEN)) (?:SBP|SYSTOLIC BLOOD PRESSURE) (?:GREATER THAN|LESS THAN|[<>])\s*\d{2,3}(?: MMHG)?),\s*WITH MEALS\)$/.exec(schedule.holdToken || '') : null;
  const freqRes = mealHold ? {
    ...schedule,
    holdToken: `${mealHold[1]})`,
    abnormalities: schedule.abnormalities.map(finding => finding.title === 'Hold Directive Detected'
      ? { ...finding, correction: `Preserved hold parameter directive: ${mealHold[1]})` } : finding),
  } : schedule;
  const allAbnormalities = [...doseRes.abnormalities, ...freqRes.abnormalities];
  if (/\bNAUSEA AND VOMITING\b/i.test(rawProse)) allAbnormalities.push({ id: 'site_fnv_alias', tier: 'applied_correction', title: 'Site Nausea/Vomiting Code Applied',
    message: 'FNV replaces nausea and vomiting under the reported site packaging convention. The root expansion says nausea OR vomiting; verify the source indication.', correction: 'NAUSEA AND VOMITING → FNV', trigger: rawProse });
  if (repeated.merged) allAbnormalities.push({ id: 'duplicate_solid_direction', tier: 'applied_correction', title: 'Duplicate Direction Removed',
    message: 'A matching repeated dose, route and interval was consolidated. Additional morning, empty-stomach and dose-count instructions were preserved.', trigger: rawProse });

  if (/\b(?:PANTOPRAZOLE|PROTONIX)\b/i.test(drugName) && /\bDISSOLVE\b/i.test(preparationTemplate || '')) {
    allAbnormalities.push({ id: 'pantoprazole_preparation_wording', tier: 'potential_error', title: 'Pantoprazole Preparation Requires Review',
      message: 'The provided template says DISSOLVE. Product labeling states that the granules do not dissolve; verify the preparation wording with the pharmacist.', trigger: preparationTemplate });
  }

  const generatedPreparation = doseRes.preparationTemplate && (!defaultTemplate?.trim() || doseRes.preparationWasExplicit);
  if (generatedPreparation && doseRes.preparationInstructions) {
    allAbnormalities.push({ id: 'cholestyramine_preparation_wording', tier: 'potential_error', title: 'Cholestyramine Site Preparation Requires Review',
      message: 'The reported site template adds a 4 oz preparation and spacing instructions. DIS expands to DISSOLVE. Product labeling describes mixing to a uniform suspension. Verify preparation wording, the selected product and other-drug spacing with the pharmacist.',
      correction: `${doseRes.preparationTemplate} ${doseRes.preparationInstructions}`, trigger: drugName });
  } else if (generatedPreparation) {
    const packet = doseRes.preparationTemplate.includes('PACKET');
    allAbnormalities.push({ id: 'peg_packet_preparation', tier: 'applied_correction', title: packet ? 'PEG Packet Preparation Added' : 'PEG Powder Preparation Added',
      message: doseRes.preparationWasExplicit ? 'The source mixing amount and liquid were retained in the PEG 17 g preparation. Verify the container and route.' : 'Preparation instructions were added from the PEG 17 g template. Verify the container, route and Framework Preview Sig before copying.',
      correction: doseRes.preparationTemplate,
      trigger: doseRes.preparationWasExplicit ? 'Explicit source dilution retained.' : `Recognized PEG 17 g enteral ${packet ? 'packet' : 'bulk powder'} dose; no source mixing instructions. Institutional 8 oz water template; PEG 3350 labeling permits 4–8 oz beverage.` });
  }

  // A bare NEB dose still has the requested vial format. The existing
  // Missing Frequency finding holds Phase 1. Keep any unparsed timing or
  // qualifiers in the partial translation instead of silently dropping them.
  const bareNebDose = doseRes.routeToken === 'NEB' && doseRes.doseToken === '1V'
    && /^(?:(?:INHALE|USE|ADMINISTER|NEBULI[ZS]E)\s+)?(?:\d+(?:\.\d+)?|ONE|A)\s*(?:ML|CC|MILLILIT(?:ER|RE)S?|MG|MCG|VIAL|V|UNIT[ -]DOSE|AMPO?ULE|RESPULE)(?:\s+(?:(?:VIA|USING|BY)\s+(?:A\s+)?)?NEB(?:ULI[ZS]ER)?)?[.;]?$/i.test(rawProse.trim());
  if (!freqRes.slidingScaleString && (doseRes.requiresManualTranslation || freqRes.requiresManualTranslation || !doseRes.doseToken || (!freqRes.frequencyToken && !freqRes.blendedTemplate && !freqRes.prnToken && !bareNebDose))) {
    const partial = translateRecognizedPhrases(rawProse);
    if (partial !== uppercaseDirections(rawProse)) allAbnormalities.push({ id: 'partial_translation', tier: 'uncorrected_gap', title: 'Partial Translation — Review Retained Wording',
      message: 'Recognized directions were abbreviated. Unrecognized dose, formulation, schedule or instructions remain in the Sig for technician review.', trigger: rawProse });
    return { sig: partial, abnormalities: allAbnormalities };
  }

  const finish = (sig: string) => {
    if (generatedPreparation && doseRes.preparationInstructions) sig += ` ${doseRes.preparationInstructions}`;
    if (clauses.supplemental) {
      if (duplicateApapLimit && doseRes.apapLimitToken && sig.split(/\s+/).includes(doseRes.apapLimitToken)) return sig;
      const repeat = clauses.supplemental.toUpperCase().trim();
      const simpleEyeRepeat = /^(?:APPLY|INSTILL)\s+(?:\d+|ONE|TWO)\s+DROPS?\s+(?:(?:EVERY MORNING|IN THE MORNING|DAILY)\s+(?:IN|TO)\s+(?:THE\s+)?(?:LEFT|RIGHT|BOTH|EACH)\s+EYES?|(?:IN|TO)\s+(?:THE\s+)?(?:LEFT|RIGHT|BOTH|EACH)\s+EYES?\s+(?:EVERY MORNING|IN THE MORNING|DAILY))[.;]?$/;
      if (simpleEyeRepeat.test(repeat)) {
        const repeatDose = calculateDoseAndVolume(drugName, repeat);
        const repeatFrequency = resolveFrequencyAndSchedule(repeat);
        if (repeatDose.doseToken === doseRes.doseToken && repeatDose.routeToken === doseRes.routeToken
            && repeatFrequency.frequencyToken === freqRes.frequencyToken && !freqRes.prnToken && !freqRes.durationToken && !freqRes.holdToken) {
          allAbnormalities.push({ id: 'duplicate_eye_direction', tier: 'applied_correction', title: 'Duplicate Direction Removed',
            message: 'An identical repeated eye dose, route and schedule was omitted. The original directions remain available for review.', trigger: clauses.supplemental });
          return sig;
        }
      }
      allAbnormalities.push({ id: 'retained_supplemental_instructions', tier: 'uncorrected_gap',
        title: 'Additional Instructions Require Review',
        message: 'Additional instructions were retained verbatim after the translated tokens. Verify every clause and Framework Preview Sig before copying.',
        trigger: clauses.supplemental });
      const supplemental = uppercaseDirections(clauses.supplemental)
        .replace(/^RINSE MOUTH WITH WATER AFTER USE\b/, 'RMAU WITH WATER')
        .replace(/^HOSPICE RESIDENT[.]?$/, '(HOSPICE)');
      return `${sig.replace(/[.;]+$/, '')}. ${supplemental}`;
    }
    return sig;
  };

  // Resolve indication token: prefer inline indication from prose, fallback to inbound.indication from NCPDP XML
  const indicationToken = freqRes.indicationToken || resolveIndicationToken(fallbackIndication);

  // Check technician preference override
  let effectiveDoseToken = doseRes.doseToken;
  if (doseRes.routeToken !== 'NEB' && preferences?.drugCodeOverrides) {
    const upperDrug = drugName.toUpperCase();
    for (const key in preferences.drugCodeOverrides) {
      if (Object.prototype.hasOwnProperty.call(preferences.drugCodeOverrides, key)) {
        if (upperDrug.includes(key.toUpperCase())) {
          effectiveDoseToken = preferences.drugCodeOverrides[key];
          break;
        }
      }
    }
  }

  if (freqRes.slidingScaleString) {
    return { sig: finish(freqRes.slidingScaleString), abnormalities: allAbnormalities };
  }

  if (freqRes.blendedTemplate) {
    let blended = freqRes.blendedTemplate;
    if (indicationToken && !freqRes.indicationToken) {
      blended = `${blended} ${indicationToken}`;
    }
    return { sig: finish(blended), abnormalities: allAbnormalities };
  }

  const parts: string[] = [];
  parts.push(effectiveDoseToken);
  if (doseRes.routeToken && !effectiveDoseToken.includes('TRANSDERMALLY') && !effectiveDoseToken.includes('TPCL')) {
    parts.push(doseRes.routeToken);
  }
  if (doseRes.siteToken) parts.push(doseRes.siteToken);

  parts.push(freqRes.frequencyToken);

  if (freqRes.prnToken) {
    parts.push(freqRes.prnToken);
    if (indicationToken) parts.push(indicationToken);
    if (freqRes.durationToken) parts.push(freqRes.durationToken);
  } else {
    if (freqRes.durationToken) parts.push(freqRes.durationToken);
    if (indicationToken) parts.push(indicationToken);
  }

  if (freqRes.holdToken) {
    parts.push(freqRes.holdToken);
  }

  if (freqRes.stopToken) {
    parts.push(freqRes.stopToken);
  }

  if (doseRes.apapLimitToken) {
    parts.push(doseRes.apapLimitToken);
  }

  const cleanSig = parts.join(' ').replace(/\s+/g, ' ').trim().toUpperCase();
  return { sig: finish(cleanSig), abnormalities: allAbnormalities };
}

function cleanFirstClause(sig: string, isTitration: boolean): string {
  let cleaned = sig;
  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned
      .replace(/\s+(?:3GME?|3GM)$/i, '')
      .replace(/\s+(?:F[A-Z0-9]+|FOR\s+[\s\S]+)$/i, '')
      .replace(/\s+PRN\b.*$/i, '')
      .replace(/\s+(?:SBP100|HR60SBP100|\(H\b[^)]+\)|\(HOLD\b[^)]+\)|HOLD\b.*)$/i, '')
      .trim();
    if (!isTitration) {
      cleaned = cleaned.replace(/\s+(?:X\d+(?:D|WK|W|M|H)|FOR\s+\d+\s+(?:DAYS?|WEEKS?|MONTHS?|HOURS?))$/i, '').trim();
    }
  }
  return cleaned;
}

function translateClinicalSigInternal(inbound: InboundOrder, preferences?: Partial<TechnicianPreferences>): ClinicalSigResult {
  const traceId =
    inbound.traceId ||
    (inbound.id ? `TRC_${inbound.id}` : undefined) ||
    (inbound.pon && inbound.pon !== 'UNKNOWN_PON' && inbound.pon !== 'MANUAL_ENTRY' ? `TRC_${inbound.pon}` : undefined) ||
    traceLogger.generateTraceId('TRC');
  const prevTraceId = traceLogger.getActiveTraceId();
  traceLogger.setActiveTraceId(traceId);

  try {
    traceLogger.info('clinical', 'clinicalEngine', 'Translating clinical Sig for inbound order', {
      id: inbound.id,
      pon: inbound.pon,
      drugName: inbound.drugName,
      rawProseLength: inbound.rawProse.length
    }, undefined, traceId);

    const lidocaineEval = resolveLidocainePatch(
      inbound.drugName,
      inbound.rawProse,
      inbound.indication
    );
    if (lidocaineEval) {
      traceLogger.info('clinical', 'clinicalEngine', 'Resolved Lidocaine patch order', {
        sig: lidocaineEval.sig,
      });
      const policy = applyOutputCodePolicy(lidocaineEval.sig, preferences?.exclusions);
      const findings = [...lidocaineEval.abnormalities];
      if (policy.changes.length) {
        findings.push({
          id: 'applied_output_exclusions',
          tier: 'applied_correction',
          title: 'Packaging Restrictions Applied',
          message: 'Packaging restrictions and saved exclusions were applied to the suggestion. Verify the expanded instructions.',
          correction: policy.changes.join('; '),
        });
      }
      return {
        primarySig: policy.sig,
        subOrders: [
          {
            id: `${inbound.id}_single`,
            label: 'Order 1 of 1',
            suggestedSig: policy.sig,
            abnormalities: findings,
          },
        ],
        abnormalities: findings,
        traceId,
      };
    }

    const treatmentEval = resolveTreatmentOrder(inbound.drugName, inbound.rawProse);
    if (treatmentEval) {
      if (treatmentEval.isSplit && treatmentEval.splitParts.length >= 2) {
        const subOrders: SubOrderResult[] = treatmentEval.splitParts.map((part, index) => ({
          id: `${inbound.id}_split_${index + 1}`,
          label: part.label,
          suggestedSig: part.sig,
          abnormalities: part.abnormalities
        }));
        const allAbnormalities: AbnormalityFinding[] = [
          ...treatmentEval.abnormalities,
          ...subOrders.flatMap(s => s.abnormalities),
          {
            id: `treatment_order_split_${inbound.id}`,
            tier: 'applied_correction',
            title: 'Treatment Order Routine and PRN Split',
            message: 'Treatment directions were split into separately reviewed orders. Check each routine, PRN and retained application against its source.',
            correction: subOrders.map((part, index) => `Split ${index + 1}: ${part.suggestedSig}`).join(' | '),
            trigger: inbound.rawProse
          }
        ];
        const unifiedSig = subOrders.map(part => part.suggestedSig).join(' **SPLIT** ');
        traceLogger.info('clinical', 'clinicalEngine', 'Formulated split sub-orders for treatment order', {
          primarySig: unifiedSig,
          subOrdersCount: subOrders.length,
          abnormalitiesCount: allAbnormalities.length
        }, undefined, traceId);
        return {
          primarySig: unifiedSig,
          subOrders,
          abnormalities: allAbnormalities,
          traceId
        };
      }

      // Single treatment order
      const abnormalities: AbnormalityFinding[] = [
        ...treatmentEval.abnormalities,
        {
          id: `treatment_order_${inbound.id}`,
          tier: 'applied_correction',
          title: 'Wound Care Treatment Order Formatted',
          message: 'Treatment actions were condensed in source order. Review retained wording, schedule findings and the destination length limit against the original directions.',
          correction: treatmentEval.singleSig!,
          trigger: inbound.rawProse
        }
      ];
      return {
        primarySig: treatmentEval.singleSig!,
        subOrders: [{
          id: `${inbound.id}_single`,
          label: 'Order 1 of 1',
          suggestedSig: treatmentEval.singleSig!,
          abnormalities
        }],
        abnormalities,
        traceId
      };
    }

    const paxitEval = evaluatePaxitPackaging(inbound.drugName, inbound.rawProse);

    // Only split at a new administration, never at "and give" within a band.
    // Validate each schedule in isolation before combining the entered parts.
    const scaleRegimens = splitScaleRegimens(inbound.rawProse, inbound.drugName);
    if (scaleRegimens.length > 1) {
      const verified = scaleRegimens.length === 2 && isInsulinProduct(inbound.drugName) && scaleRegimens.every(part => {
        if (looksLikeSlidingScale(part, inbound.drugName)) {
          return !resolveFrequencyAndSchedule(part, undefined, inbound.drugName, { deferScaleBudget: true }).requiresManualTranslation;
        }
        const routine = splitSupplementalDirections(part).primary;
        const schedule = resolveFrequencyAndSchedule(routine);
        const fixed = /^\s*INJECT\s+(\d+(?:\.\d+)?)\s+UNITS?\s+(?:SUBCUTANEOUS(?:LY)?|SQ|SC|SUBQ)\b/i.exec(routine);
        return fixed && Number(fixed[1]) > 0
          && !!schedule.frequencyToken && !schedule.prnToken && !schedule.requiresManualTranslation;
      });
      if (!verified) {
        const primarySig = uppercaseDirections(inbound.rawProse);
        const abnormalities: AbnormalityFinding[] = [{
          id: 'unverified_scheduled_scale_regimens',
          tier: 'uncorrected_gap',
          title: 'Combined Sliding-Scale Directions Require Review',
          message: 'The insulin regimens could not be independently established. Review the full source directions before splitting or copying.',
          trigger: inbound.rawProse,
        }];
        return { primarySig, abnormalities, traceId, subOrders: [{
          id: `${inbound.id}_single`, label: 'Order 1 of 1', suggestedSig: primarySig, abnormalities,
        }] };
      }
      const compiled = scaleRegimens.map(part => {
        const scale = looksLikeSlidingScale(part, inbound.drugName);
        // The ordinary dose calculator recognizes the long route spelling.
        // A template for the whole order must not replace a part's schedule.
        const normalized = scale ? part : part.replace(/^(\s*INJECT\s+\d+(?:\.\d+)?\s+UNITS?\s+)(?:SQ|SC|SUBQ)\b/i, '$1SUBCUTANEOUSLY');
        const result = assembleSig(inbound.drugName, normalized, undefined, preferences);
        if (scale) return result;
        const sig = result.sig.replace(/^INJ (\d+(?:\.\d+)?) UN SQ\b/, 'INJ $1U SQ')
          .replace(/\. IF (?:BS|BLOOD SUGAR) IS LESS THAN (\d+)\s*MG\/DL\. HOLD ([A-Z]+) AND (?:NOTIFY|CALL) MD\.?$/,
            (original: string, threshold: string, product: string) =>
              product === 'INSULIN' || inbound.drugName.toUpperCase().split(/\W+/).includes(product)
                ? ` (H BS<${threshold}&CALL MD)` : original);
        return { ...result, sig };
      });
      const abnormalities = compiled.flatMap(p => p.abnormalities);
      const primarySig = compiled.map(p => p.sig).join(' **SPLIT** ');
      abnormalities.push({
        id: 'scheduled_and_sliding_scale_split',
        tier: 'applied_correction',
        title: 'Separate Insulin Schedules',
        message: 'Independently scheduled insulin directions are presented separately. Verify both orders and any shared maximum daily dose against the original.',
        trigger: inbound.rawProse,
      });
      const subOrders = compiled.map((p, i) => ({
        id: `${inbound.id}_split_${i + 1}`,
        label: `Order ${i + 1} of ${compiled.length}`,
        suggestedSig: p.sig,
        abnormalities: p.abnormalities,
      }));
      return { primarySig, subOrders, abnormalities, traceId };
    }

    // An explicit second administration is a separate regimen, not an
    // indication or supplemental sentence. Keep routine and PRN frequencies,
    // doses and course restrictions on their own clauses.
    const regimens = inbound.rawProse.split(/\s+AND\s+(?=(?:(?:GIVE|TAKE|ADMINISTER|INJECT)\s+\d+(?:\.\d+)?|(?:INHALE|NEBULI[ZS]E|USE)\s+(?:\d+(?:\.\d+)?|ONE)\s*(?:ML|MILLILITERS?|VIALS?)|\d+(?:\.\d+)?\s*(?:ML|MILLILITERS?|VIALS?)\s+INHALE)\b)/i);
    if (regimens.length > 1 && regimens.some(p => /\b(?:AS NEEDED|PRN)\b/i.test(p))
        && regimens.some(p => !/\b(?:AS NEEDED|PRN)\b/i.test(p))) {
      const compiled = regimens.map(p => assembleSig(inbound.drugName, p, inbound.defaultSigTemplate, preferences, inbound.indication));
      const abnormalities = compiled.flatMap(p => p.abnormalities);
      const primarySig = compiled.map(p => p.sig).join(' **SPLIT** ');
      abnormalities.push({ id: 'explicit_routine_prn_regimens', tier: 'applied_correction', title: 'Routine and PRN Directions Separated',
        message: paxitEval.isControlled ? 'Both regimens remain on one controlled-drug order. Compare each clause with the original.'
          : 'Routine and PRN directions are presented separately. Compare each dose, interval and duration with the original.', trigger: inbound.rawProse });
      const subOrders = paxitEval.isControlled
        ? [{ id: `${inbound.id}_single`, label: 'Order 1 of 1', suggestedSig: primarySig, abnormalities }]
        : compiled.map((p, i) => ({ id: `${inbound.id}_split_${i + 1}`, label: `Order ${i + 1} of ${compiled.length}`, suggestedSig: p.sig, abnormalities: p.abnormalities }));
      return { primarySig, subOrders, abnormalities, traceId };
    }

    // Case A: Controlled substance with differential dosing or titration -> Compound SIG on single order
    if (paxitEval.isControlled && paxitEval.splitParts.length > 0) {
      const isTitration = paxitEval.splitParts.some(p => p.prose.toLowerCase().includes('then')) || inbound.rawProse.toLowerCase().includes('then');
      const part1 = assembleSig(inbound.drugName, paxitEval.splitParts[0].prose, undefined, preferences, inbound.indication);
      const part2 = assembleSig(inbound.drugName, paxitEval.splitParts[1].prose, undefined, preferences, inbound.indication);
      const part1Clean = cleanFirstClause(part1.sig, isTitration);
      const joiner = isTitration ? ' THEN ' : ' AND ';
      const compoundSig = `${part1Clean}${joiner}${part2.sig}`;

      const allAbnormalities: AbnormalityFinding[] = [
        ...part1.abnormalities,
        ...part2.abnormalities,
        {
          id: `controlled_substance_single_order_${inbound.id}`,
          tier: 'applied_correction',
          title: 'Controlled Substance — Single Order Required',
          message: 'The generated Sig CONTAINS A PACKAGING & ORDER RESTRICTION.',
          correction: 'Controlled substances cannot be split into multiple orders in FrameworkLTC. Regimen formatted as a compound SIG on a single order line. If quantity exceeds card capacity (60 count), FrameworkLTC will generate multiple labels/cards for this single order.',
          trigger: 'Controlled substance (CII-CV) single order regulatory and packaging constraint'
        }
      ];

      traceLogger.info('clinical', 'clinicalEngine', 'Formulated compound SIG for controlled substance', {
        primarySig: compoundSig,
        subOrdersCount: 1,
        abnormalitiesCount: allAbnormalities.length
      }, undefined, traceId);

      return {
        primarySig: compoundSig,
        subOrders: [{
          id: `${inbound.id}_single`,
          label: 'Order 1 of 1',
          suggestedSig: compoundSig,
          abnormalities: allAbnormalities
        }],
        abnormalities: allAbnormalities,
        traceId
      };
    }

    // Case B: Non-controlled Paxit oral solid requiring multi-order split
    if (paxitEval.requiresSplit && paxitEval.splitParts.length > 0) {
      const subOrders: SubOrderResult[] = [];
      const allAbnormalities: AbnormalityFinding[] = [];

      paxitEval.splitParts.forEach((part, index) => {
        const compiled = assembleSig(inbound.drugName, part.prose, undefined, preferences, inbound.indication);
        subOrders.push({
          id: `${inbound.id}_split_${index + 1}`,
          label: part.label,
          suggestedSig: compiled.sig,
          abnormalities: compiled.abnormalities
        });
        allAbnormalities.push(...compiled.abnormalities);
      });

      allAbnormalities.push({
        id: `paxit_split_req_${inbound.id}`,
        tier: 'applied_correction',
        title: 'Paxit Multi-Order Split Required',
        message: 'The generated Sig CONTAINS A CORRECTION.',
        correction: 'Paxit oral solid packaging cannot accept split SIGs on a single order. Separated into independent orders for FrameworkLTC entry.',
        trigger: 'Paxit oral solid differential daily dosing / titration constraint'
      });

      const isTitration = paxitEval.splitParts.some(p => p.prose.toLowerCase().includes('then')) || inbound.rawProse.toLowerCase().includes('then');
      const firstWithoutInd = cleanFirstClause(subOrders[0].suggestedSig, isTitration);
      const joiner = isTitration ? ' THEN ' : ' AND ';
      const unifiedSig = subOrders.length >= 2 ? `${firstWithoutInd}${joiner}${subOrders[1].suggestedSig}` : subOrders[0].suggestedSig;

      traceLogger.info('clinical', 'clinicalEngine', 'Formulated split sub-orders for Paxit oral solid', {
        primarySig: unifiedSig,
        subOrdersCount: subOrders.length,
        abnormalitiesCount: allAbnormalities.length
      }, undefined, traceId);

      return {
        primarySig: unifiedSig,
        subOrders,
        abnormalities: allAbnormalities,
        traceId
      };
    }

    // Case C: Standard single order (including non-split controlled substances)
    const compiled = assembleSig(inbound.drugName, inbound.rawProse, inbound.defaultSigTemplate, preferences, inbound.indication);
    const abnormalities = [...compiled.abnormalities];
    let hasOverride = false;
    if (!paxitEval.isControlled && !inbound.defaultSigTemplate && preferences?.drugCodeOverrides) {
      const upperDrug = inbound.drugName.toUpperCase();
      for (const key in preferences.drugCodeOverrides) {
        if (Object.prototype.hasOwnProperty.call(preferences.drugCodeOverrides, key)) {
          if (upperDrug.includes(key.toUpperCase())) {
            hasOverride = true;
            break;
          }
        }
      }
    }

    const mixed = !paxitEval.isControlled && !inbound.defaultSigTemplate
      && !hasOverride
      ? splitMixedTabletDose(inbound.drugName, inbound.rawProse) : undefined;
    if (mixed && !abnormalities.some(a => a.tier === 'uncorrected_gap' || a.tier === 'potential_error')) {
      const finding: AbnormalityFinding = { id: `paxit_fractional_split_${inbound.id}`, tier: 'applied_correction', title: 'Paxit Whole/Fractional Tablet Split',
        message: 'The prescribed dose is unchanged. Whole and fractional tablets are separate order cards; verify both cards together before entry.',
        correction: `Take both components together; total dose ${mixed.total}.`, trigger: inbound.rawProse };
      const parts = mixed.parts.map(part => assembleSig(inbound.drugName, part, undefined, preferences, inbound.indication));
      if (parts.every(part => !part.abnormalities.some(a => a.tier !== 'applied_correction'))) {
        const findings = [...abnormalities, finding];
        return { primarySig: compiled.sig, abnormalities: findings, traceId,
          subOrders: parts.map((part, i) => ({ id: `${inbound.id}_split_${i + 1}`, label: `Order ${i + 1} of 2`,
            suggestedSig: `${part.sig}. TAW ${i === 0 ? 'FRACTIONAL' : 'WHOLE'}-TABLET DOSE (TD ${mixed.total})`, abnormalities: [...part.abnormalities, finding] })) };
      }
    }

    if (paxitEval.isControlled) {
      abnormalities.push({
        id: `controlled_substance_single_order_${inbound.id}`,
        tier: 'applied_correction',
        title: 'Controlled Substance — Single Order Required',
        message: 'The generated Sig CONTAINS A PACKAGING & ORDER RESTRICTION.',
        correction: 'Controlled substances cannot be split into multiple orders in FrameworkLTC. If quantity exceeds card capacity (60 count), FrameworkLTC will generate multiple labels/cards for this single order.',
        trigger: 'Controlled substance (CII-CV) single order regulatory and packaging constraint'
      });
    }

    traceLogger.info('clinical', 'clinicalEngine', 'Formulated standard single order clinical SIG', {
      primarySig: compiled.sig,
      abnormalitiesCount: abnormalities.length
    }, undefined, traceId);

    return {
      primarySig: compiled.sig,
      subOrders: [{
        id: `${inbound.id}_single`,
        label: 'Order 1 of 1',
        suggestedSig: compiled.sig,
        abnormalities
      }],
      abnormalities,
      traceId
    };
  } finally {
    traceLogger.setActiveTraceId(prevTraceId === 'GLOBAL' ? null : prevTraceId);
  }
}

// Apply output restrictions after every assembly path, including templates,
// retained wording and all Paxit cards. Source directions remain unchanged.
export function translateClinicalSig(inbound: InboundOrder, preferences?: Partial<TechnicianPreferences>): ClinicalSigResult {
  const structured = evaluateStructuredSplit(inbound);
  const reviewStructured = (message: string): ClinicalSigResult => {
    const primarySig = uppercaseDirections(inbound.rawProse);
    const abnormalities: AbnormalityFinding[] = [{
      id: 'structured_sig_split_review', tier: 'uncorrected_gap', title: 'Structured SIG Needs Split Review', message,
    }];
    return { primarySig, abnormalities, traceId: inbound.traceId, subOrders: [{
      id: `${inbound.id}_single`, label: 'Order 1 of 1', suggestedSig: primarySig, abnormalities,
    }] };
  };
  if (structured?.kind === 'review') return reviewStructured(structured.message);
  let result: ClinicalSigResult;
  if (structured?.kind === 'split') {
    const finding: AbnormalityFinding = {
      id: 'structured_sig_split', tier: 'applied_correction', title: 'Split Suggested from E-Rx Instructions',
      message: 'The E-Rx supplies two separate doses and schedules that agree with the original directions. Review each part and confirm the order can be split in FrameworkLTC.',
    };
    const subOrders = structured.directions.map((directions, index) => {
      const compiled = assembleSig(inbound.drugName, directions, undefined, preferences && { ...preferences, drugCodeOverrides: undefined });
      return { id: `${inbound.id}_structured_split_${index + 1}`, label: `Order ${index + 1} of ${structured.directions.length}`,
        suggestedSig: compiled.sig, abnormalities: compiled.abnormalities };
    });
    result = { primarySig: subOrders.map(sub => sub.suggestedSig).join(' **SPLIT** '), subOrders,
      abnormalities: [finding, ...subOrders.flatMap(sub => sub.abnormalities)], traceId: inbound.traceId };
  } else {
    result = translateClinicalSigInternal(inbound, preferences);
    if (inbound.structuredSig?.relationship === 'single' && result.subOrders.length > 1) {
      return reviewStructured('The original directions suggest a split and the E-Rx supplies one structured instruction. Verify the complete directions before entering a split.');
    }
  }
  const scale = looksLikeSlidingScale(inbound.rawProse, inbound.drugName);
  const description = inbound.primaryDiagnosisDescription;
  const diagnosis = !scale && description && !hasSigIndication(inbound.rawProse) && !hasSigIndication(result.primarySig)
    ? resolvePrimaryDiagnosisIndication(description)
    : undefined;
  const diagnosisFinding: AbnormalityFinding[] = diagnosis ? [{
    id: 'primary_diagnosis_added',
    tier: 'applied_correction',
    title: 'Primary Diagnosis Added to SIG',
    message: 'The incoming NewRx supplied this description separately from the directions. Compare it with the E-Rx before approving.',
    correction: diagnosis,
    trigger: description ?? undefined,
  }] : [];
  const withDiagnosis = (sig: string) => {
    if (!diagnosis || !sig.trim()) return sig;
    const boundary = /[.;]\s+|\b(?:CALL|NOTIFY|RECHECK)\b/.test(sig) ? '. ' : ' ';
    return `${sig.trim().replace(/[.;]$/, '')}${boundary}${diagnosis}`;
  };
  const finalize = (sig: string) => {
    const policy = applyOutputCodePolicy(sig.replace(/\bPRN\.(?=\s+IF\b)/g, 'PRN'), preferences?.exclusions);
    const findings: AbnormalityFinding[] = [];
    if (!scale && policy.sig.length > 199) findings.push({ id: 'sig_length_review', tier: 'uncorrected_gap', title: 'SIG Length Requires Review',
      message: `The suggestion is ${policy.sig.length} characters. Condense it for the reported 199-character destination limit; no instructions were truncated.` });
    if (policy.changes.length) findings.push({ id: 'output_code_replacement', tier: 'applied_correction', title: 'Rejected Codes Replaced',
      message: 'Packaging restrictions and saved exclusions were applied to the suggestion. Verify the expanded instructions.', correction: policy.changes.join('; ') });
    if (policy.unresolved.length) findings.push({ id: 'unresolved_output_exclusion', tier: 'uncorrected_gap', title: 'Excluded SIG Requires Manual Translation',
      message: 'No permitted expansion is available. The suggestion was withheld; use the original directions to enter a complete corrected SIG.', trigger: policy.unresolved.join(', ') });
    return { ...policy, findings };
  };
  const primary = finalize(diagnosis && result.subOrders.length > 1
    ? result.subOrders.map(sub => withDiagnosis(sub.suggestedSig)).join(' **SPLIT** ')
    : withDiagnosis(result.primarySig));
  const subOrders = result.subOrders.map(sub => {
    const final = finalize(withDiagnosis(sub.suggestedSig));
    return { ...sub, suggestedSig: final.sig, abnormalities: [...sub.abnormalities, ...diagnosisFinding, ...final.findings] };
  });
  if (scale) {
    // Only entered parts count. The unified read-only preview duplicates them.
    const parts = subOrders.length > 1 ? subOrders.map(sub => sub.suggestedSig) : [primary.sig];
    const untranslated = result.abnormalities.some(a => ['incomplete_sliding_scale', 'unverified_scheduled_scale_regimens'].includes(a.id));
    if (!untranslated && separateScaleOrders(parts)) {
      // Each complete scale is a separate label. Present both full drafts
      // before offering any optional shortening on the individual card.
      const separate = subOrders.map(sub => ({ ...sub, suggestedSig: compactScaleSpacing(sub.suggestedSig) }));
      return { ...result, primarySig: separate.map(sub => sub.suggestedSig).join(' **SPLIT** '),
        subOrders: separate, abnormalities: [...result.abnormalities, ...primary.findings] };
    }
    const budget = fitSlidingScaleBudget(parts, undefined, { untranslated });
    const findings = scaleBudgetFindings(budget);
    return { ...result, primarySig: budget.parts.join(subOrders.length > 1 ? ' **SPLIT** ' : ''),
      subOrders: subOrders.map((sub, index) => ({ ...sub, suggestedSig: budget.parts[index] ?? budget.parts[0], abnormalities: [...sub.abnormalities, ...findings] })),
      abnormalities: [...result.abnormalities, ...diagnosisFinding, ...primary.findings, ...findings] };
  }
  return { ...result, primarySig: primary.sig, subOrders, abnormalities: [...result.abnormalities, ...diagnosisFinding, ...primary.findings] };
}

const clinicalSigCache = new Map<string, ClinicalSigResult>();

export function getCachedClinicalSig(inbound: InboundOrder, preferences?: Partial<TechnicianPreferences>): ClinicalSigResult {
  const key = JSON.stringify([inbound, preferences]);
  const cached = clinicalSigCache.get(key);
  if (cached) {
    return cached;
  }
  const result = translateClinicalSig(inbound, preferences);
  if (clinicalSigCache.size >= 500) clinicalSigCache.delete(clinicalSigCache.keys().next().value!);
  clinicalSigCache.set(key, result);
  return result;
}

export function clearClinicalSigCache(): void {
  clinicalSigCache.clear();
}
