import { normalizeNumericDirections } from './numericDirections';
import { splitSupplementalDirections } from './instructionClauses';
import type { AbnormalityFinding } from './types';
import { parseProseSlidingScale } from './slidingScaleProse';

interface Band { key: number; condition: string; action: string }
export interface ParsedSlidingScale {
  bands: string;
  schedule: string;
  route: string;
  abnormalities: AbnormalityFinding[];
  incomplete: boolean;
  baseInstruction?: string;
  retainedInstructions?: string;
  retainedSource?: string;
}

// Conditions and actions are parsed separately. A matched range is not evidence
// that its complete dose, notification or later threshold has been captured.
const recipient = '(?:MD\\s*\\/\\s*NP|NP\\s*\\/\\s*PA|PA\\s*\\/\\s*NP|MD|NP|PA|PROVIDER|PRESCRIBER|PHYSICIAN)';
const comparison = '(?:[<>]=?|GREATER THAN(?: OR EQUALS?(?: TO)?)?|LESS THAN(?: OR EQUALS?(?: TO)?)?)';
const threshold = `(?:${comparison})\\s*\\d+(?:\\.\\d+)?`;
const glucose = '(?:(?:BS|BG|CBS|BLOOD (?:SUGAR|GLUCOSE)(?: READINGS?)?)\\s*(?:IS\\s+)?)?';
const conditionList = `${glucose}${threshold}(?:\\s+(?:AND\\s*(?:\\/\\s*)?OR|OR|AND)\\s+${glucose}${threshold})*`;
const conditionPattern = /(?<![\d.])\b\d+(?:\.\d+)?\s*(?:-|TO)\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*\+|(?:[<>]=?|GREATER THAN(?: OR EQUALS?(?: TO)?)?|LESS THAN(?: OR EQUALS?(?: TO)?)?)\s*\d+(?:\.\d+)?/g;

function normalizeScale(raw: string): string {
  return normalizeNumericDirections(raw).replace(/\bSLIDING[\s-]+SCALE\b/g, 'SLIDING SCALE').replace(/[–—−]/g, '-')
    .replace(/\bAC\s*(?:AND|&|\/)\s*(?:Q?HS|BEDTIME)\b/g, 'ACHS')
    .replace(/\bBEFORE\s+MEALS?\s*(?:AND|&)\s*Q?HS\b/g, 'ACHS')
    .replace(/≥/g, '>=').replace(/≤/g, '<=')
    .replace(/([<>])\s*(?:OR\s*)?=/g, '$1=')
    .replace(/\b(BS|BG|CBS|BLOOD\s+(?:SUGAR|GLUCOSE))\s+L\s*(<)(?=\d)/g, '$1 $2')
    .replace(/\bAT\s+OR\s+(?:ABOVE|OVER)\s+(?=\d)/g, '>=')
    .replace(/\bAT\s+OR\s+(?:BELOW|UNDER)\s+(?=\d)/g, '<=')
    .replace(/\b(?:MORE\s+THAN|ABOVE|OVER)\s+(?=\d)/g, '>')
    .replace(/\b(?:BELOW|UNDER)\s+(?=\d)/g, '<')
    .replace(/\b(\d+(?:\.\d+)?)\s+(?:OR GREATER(?!\s+THAN\b)|AND (?:ABOVE|HIGHER)|OR MORE)\b/g, '>=$1')
    // "400 or less than 60" contains two opposite thresholds. Do not turn 400 into <=400.
    .replace(/\b(\d+(?:\.\d+)?)\s+(?:OR LESS(?!\s+THAN\b)|AND (?:BELOW|LOWER))\b/g, '<=$1')
    // Only a label immediately following a glucose condition is removable.
    // A purported dose of "2 mg/dL" must still fail the dose-unit check.
    .replace(/((?<![\d.])\b\d+(?:\.\d+)?\s*(?:-|TO)\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*\+|(?:[<>]=?|GREATER THAN(?: OR EQUALS?(?: TO)?)?|LESS THAN(?: OR EQUALS?(?: TO)?)?)\s*\d+(?:\.\d+)?)\s*MG\s*\/\s*DL\b/g, '$1')
    // Reversed dose-before-condition syntax: "GIVE 2 UNITS FOR BS 151-200" -> "151-200 = 2 UNITS"
    // Never rewrite "= 6UNITS IF >350 CALL MD" where "IF >350" starts the next band.
    .replace(/(?:^|(?<=[.;,:]\s*))(?!(?:=))((?:GIVE|ADMINISTER|INJECT)\s+)(\d+(?:\.\d+)?\s*(?:UNITS?|U|UNIS|UNITES)\b)\s+(?:FOR|IF|WHEN)\s+(?:(?:BS|BG|CBS|BLOOD\s+(?:SUGAR|GLUCOSE))\s*(?:IS\s+)?)?((?:\d+(?:\.\d+)?\s*(?:-|TO)\s*\d+(?:\.\d+)?)|(?:[<>]=?\s*\d+(?:\.\d+)?)|(?:\d+(?:\.\d+)?\s*\+))/g, '$3 = $2');
}

export function isInsulinProduct(drugName: string): boolean {
  return /\b(?:INSULIN|LISPRO|ASPART|GLULISINE|HUMALOG|HUMULIN|NOVOLOG|NOVOLIN|APIDRA|ADMELOG|FIASP|LYUMJEV)\b/i.test(drugName);
}

/** Shared routing guard: never let a condition's dose become a fixed insulin dose. */
export function looksLikeSlidingScale(raw: string, drugName = ''): boolean {
  const upper = normalizeScale(raw);
  if (/\b(?:(?:SLIDING|CORRECTION)\s+SCALE|PER\s+(?:THE\s+)?SCALE)\b/.test(upper)) return true;
  const insulin = isInsulinProduct(drugName) || /\bINSULIN\b/.test(upper);
  const markers = [...upper.matchAll(conditionPattern)];
  if (!insulin || markers.length < 2) return false;
  const dose = /^[\s,:=]*(?:(?:GIVE|ADMINISTER|INJECT)\s+)?\d+(?:\.\d+)?(?:\s*(?:UNITS?|U|UNIS|UNITES)\b)?(?=$|[\s,;:.&])/;
  return markers.some((marker, index) => dose.test(upper.slice(marker.index! + marker[0].length, markers[index + 1]?.index)));
}

export function splitScaleRegimens(raw: string, drug: string): string[] {
  if (!looksLikeSlidingScale(raw, drug)) return [raw];
  const dual = raw.trim().match(/^([\s\S]*?)\b(BEFORE\s+MEALS?|WITH\s+MEALS?|AC|TIDAC)\s*:\s*([\s\S]+?)[.;]\s*(?:AT\s+BEDTIME|BEDTIME|QHS|HS)\s*:\s*([\s\S]+)$/i);
  if (dual) {
    const [, prefix, mealFreq, mealBody, hsRest] = dual;
    // The site uses a final paired low/high notification for both tables.
    // A single condition, recheck, or qualified call stays with bedtime.
    const shared = hsRest.match(/[.;]\s*((?:CALL|NOTIFY)\s+MD(?:\s*\/\s*NP)?\s+IF\s+(?:(?:BS|BG|CBS|BLOOD SUGAR|BLOOD GLUCOSE)\s+)?<=?\s*\d+\s+OR\s+>=?\s*\d+\.?)$/i);
    const meal = 'Inject SQ ' + mealFreq + ' per sliding scale: ' + mealBody.trim() + (shared ? '; ' + shared[1] : '');
    const bedtime = 'Inject SQ QHS per sliding scale: ' + hsRest.trim();
    // Keep a substantive prefix as a third part. The two-regimen verifier
    // will retain the full source for review instead of losing a dose/hold.
    const boilerplate = /^(?:(?:INJECT|ADMINISTER|GIVE|INSULIN|SQ|SC|SUBQ|SUBCUTANEOUSLY|AS|PER|THE|SLIDING|CORRECTION|SCALE)\b|[\s,:.])*$/i;
    return boilerplate.test(prefix) ? [meal, bedtime] : [prefix.trim(), meal, bedtime];
  }
  return raw.split(/\s+AND\s+(?=(?:(?:(?:INJECT|GIVE|ADMINISTER)\s+(?:AS\s+PER\s+|PER\s+)?(?:THE\s+)?)?(?:SLIDING|CORRECTION)\s+SCALE|INJECT\s+\d+(?:\.\d+)?\s+UNITS?\s+(?:SUBCUTANEOUS(?:LY)?|SQ|SC|SUBQ))\b)/i);
}

function condition(value: string): { key: number; text: string } {
  const numbers = value.match(/\d+(?:\.\d+)?/g)!.map(Number);
  if (numbers.length === 2) return { key: numbers[0], text: `${numbers[0]}-${numbers[1]}` };
  const low = /^(?:<|LESS)/.test(value);
  const inclusive = /[=+]|EQUAL/.test(value);
  return { key: low ? -1e9 + numbers[0] : numbers[0] + 0.01,
    text: low ? `${inclusive ? '<=' : '<'}${numbers[0]}` : inclusive ? `${numbers[0]}+` : `>${numbers[0]}` };
}

function parseLegacySlidingScale(raw: string): ParsedSlidingScale {
  const abnormalities: AbnormalityFinding[] = [];
  let upper = normalizeScale(raw);
  const fail = (message: string): ParsedSlidingScale => ({ bands: '', schedule: '', route: '', abnormalities: [...abnormalities,
    { id: 'incomplete_sliding_scale', tier: 'uncorrected_gap', title: 'Sliding Scale Requires Review', message,
      trigger: raw }], incomplete: true });

  if (/\b\d+(?:\.\d+)?\s*(?:UNIS|UNITES)\b/.test(upper)) {
    upper = upper.replace(/(\b\d+(?:\.\d+)?\s*)(?:UNIS|UNITES)\b/g, '$1UNITS');
    abnormalities.push({ id: 'insulin_unit_typo', tier: 'applied_correction', title: 'Insulin Unit Typo Normalized',
      message: 'UNIS/UNITES beside a numeric scale dose was read as UNITS. Compare the source before copying.', trigger: raw });
  }
  // A volume is not a unit count. The old parser silently changed 5 mL to 5 U.
  if (/\b\d+(?:\.\d+)?\s*(?:ML|MILLILITERS?|MG)\b/.test(upper)) return fail('Scale dose units need review. Volumes and mass were not relabeled as insulin units.');

  const bands: Band[] = [];
  const retainAction = (text: string) => {
    abnormalities.push({ id: 'sliding_scale_unparsed_action', tier: 'uncorrected_gap', title: 'Scale Action Retained for Review',
      message: `The recognized scale bands were translated. This additional instruction was retained verbatim for technician review: ${text}`,
      trigger: text });
    return text;
  };
  // Shared notifications can precede or follow several conditions. Remove only
  // the matched notification clause, retaining every condition and recipient.
  const notifications = [
    new RegExp(`\\b(?:NOTIFY|NOTIFIED|CALL)\\s+(${recipient})\\s+(?:IF|FOR)\\s+(${conditionList})`, 'g'),
    new RegExp(`(?:\\b(?:IF|FOR)\\s+)?(${conditionList})\\s*,?\\s*(?:NOTIFY|NOTIFIED|CALL)\\s+(${recipient})\\b`, 'g'),
  ];
  notifications.forEach((pattern, index) => {
    upper = upper.replace(pattern, (_whole, first: string, second: string) => {
      const conditions = index ? first : second;
      const who = (index ? second : first).replace(/\s*\/\s*/g, '/');
      for (const match of conditions.matchAll(new RegExp(threshold, 'g'))) {
        const c = condition(match[0]); bands.push({ key: c.key, condition: c.text, action: `CALL ${who}` });
      }
      return ' ';
    });
  });

  // Unknown recipients do not make recognized insulin doses ambiguous. Keep
  // the source notification alongside each of its conditions and flag it.
  const unknownNotifications = [
    new RegExp(`\\b(NOTIFY|NOTIFIED|CALL)\\s+([^;:,.=<>]+?)\\s+(?:IF|FOR)\\s+(${conditionList})`, 'g'),
    new RegExp(`(${conditionList})\\s+(NOTIFY|NOTIFIED|CALL)\\s+([^;:,.=<>]+?)(?=[,;.]|$|\\s+(?:SUBCUTANEOUS(?:LY)?|SQ|SUBQ|SC|BEFORE|AFTER|AT BEDTIME)\\b)`, 'g'),
  ];
  unknownNotifications.forEach((pattern, index) => {
    upper = upper.replace(pattern, (_whole, first: string, second: string, third: string) => {
      const conditions = index ? first : third;
      const action = retainAction(index ? `${second} ${third.trim()}` : `${first} ${second.trim()}`);
      for (const match of conditions.matchAll(new RegExp(threshold, 'g'))) {
        const c = condition(match[0]); bands.push({ key: c.key, condition: c.text, action });
      }
      return ' ';
    });
  });

  const first = [...upper.matchAll(conditionPattern)][0];
  if (!first) return fail('No complete numeric sliding scale was found. Original directions were retained.');
  let header = upper.slice(0, first.index);
  let baseInstruction: string | undefined;
  if (/\d+(?:\.\d+)?\s*(?:UNITS?|U)\b/.test(header)) {
    const additive = header.match(/^(.*?)\bPLUS\s+(?:(?:THE\s+)?(?:SLIDING|CORRECTION)\s+SCALE)\b(.*)$/);
    if (!additive) return fail('A fixed dose precedes the scale without an explicit additive instruction. Retain both instructions for technician review.');
    const simpleBase = additive[1].match(/^\s*(?:INJECT|GIVE|ADMINISTER)\s+(\d+(?:\.\d+)?)\s*(?:UNITS?|U)\s*$/);
    // A separately scheduled basal dose is kept as its own source clause;
    // never assign the correction scale's schedule to that dose.
    baseInstruction = simpleBase ? `INJ ${Number(simpleBase[1])}U PLUS` : `${additive[1].trim().replace(/[.;]+$/, '')}. PLUS`;
    if (!simpleBase) retainAction(additive[1].trim());
    header = additive[2];
  }
  const after = upper.slice(first.index);
  // Route/schedule start the common tail. They must not be read from a dose or
  // a notification. Meal timing is optional: QHS/TID/QID/Q6H are valid too.
  const tailStart = after.search(/\b(?:SUBCUTANEOUS(?:LY)?|SQ|SUBQ|SC|INTRAMUSCULAR(?:LY)?|IM|BEFORE\s+(?:EACH\s+)?(?:MEALS?|BREAKFAST|LUNCH|DINNER|SUPPER)|AFTER\s+(?:EACH\s+)?(?:MEALS?|BREAKFAST|LUNCH|DINNER|SUPPER)|(?:AT\s+)?BEDTIME|(?:[1-4]|ONE|TWO|THREE|FOUR)\s+TIMES?\s+(?:A|PER|EACH)\s+DAY|TWICE DAILY|DAILY|EVERY\s+\d+\s+HOURS?|Q\d+H|ACHS|TIDAC|WMTID|AC|QD|BID|TID|QID|QAM|QPM|QHS)\b/);
  const body = tailStart < 0 ? after : after.slice(0, tailStart);
  const tail = tailStart < 0 ? '' : after.slice(tailStart);
  if ([...tail.matchAll(conditionPattern)].length) return fail('An additional scale condition follows the schedule. Original directions were retained.');
  // Separate a qualified action before combining the tail with the header's
  // common schedule. Otherwise "AT BEDTIME GIVE HALF..." becomes an extra
  // bedtime frequency and only GIVE HALF survives, losing its dose scope.
  const scaleTrailingNotes: string[] = [];
  const cleanTail = tail
    .replace(/\bRELATED TO TYPE [12] DIABETES MELLITUS(?: WITH DIABETIC CHRONIC KIDNEY DISEASE)?\s*\(E1[01]\.\d+\)/g, '')
    .replace(/\bRECHECK (?:BLOOD SUGAR|BLOOD GLUCOSE|BS|BG) (\d+) HOURS? AFTER ANY INTERVENTION\b/g, 'RECHECK BS $1H AFTER ANY INTERVENTION')
    .replace(/\bNTE\s+(\d+(?:\.\d+)?)U\/DAY\b/g, (_m, maxUnits: string) => {
      scaleTrailingNotes.push(`NTE ${maxUnits}U/DAY`);
      return ' ';
    })
    .replace(/\bTAKE\s+WITH\s+(\d+(?:\.\d+)?)\s*(?:UNITS?|U)(?:\s+DOSE)?\b/g, (_m, units: string) => {
      scaleTrailingNotes.push(`TAKE WITH ${Number(units)}U DOSE`);
      return ' ';
    })
    .replace(/\b(?:ADMINISTER|GIVE|INJECT)?\s*(?:THE\s+)?SLIDING\s+SCALE\s+INSULIN\s+IN\s+ADDITION\s+TO\s+(?:THE\s+)?SCHEDULED\s+(?:[A-Z]+\s+)?(\d+(?:\.\d+)?)\s*(?:UNITS?|U)\b(?:\s+(?:SUBCUTANEOUS(?:LY)?|SQ|SC|SUBQ))?(?:\s+(?:(?:[1-4]|ONE|TWO|THREE|FOUR)\s+TIMES?\s+(?:(?:A|PER|EACH)\s+DAY|DAILY)|TWICE\s+DAILY|DAILY|QD|BID|TID|QID|ACHS|AC|QHS))?/g,
      (_m, scheduledUnits: string) => {
        scaleTrailingNotes.push(`IN ADDITION TO SCHEDULED ${scheduledUnits}U DOSE`);
        return ' ';
      });
  const tailClauses = splitSupplementalDirections(cleanTail, { allowScaleActions: true });
  const retainedParts = [
    ...scaleTrailingNotes,
    ...(tailClauses.supplemental ? [retainAction(tailClauses.supplemental)] : []),
  ];
  const retainedInstructions = retainedParts.length ? retainedParts.join('. ') : undefined;
  const prefixSchedule = header.replace(/\b(?:(?:SLIDING|CORRECTION)\s+SCALE|SCALE|INJECT|GIVE|ADMINISTER|AS|PER|THE|IF|FOR BS|FOR BG|CBS|C\.B\.S\.|S\.S\.|SS)\b/g, '').replace(/[:;,]/g, ' ').trim();
  const common = `${prefixSchedule} ${tailClauses.primary}`;
  const route = /\b(?:SUBCUTANEOUS(?:LY)?|SQ|SUBQ|SC)\b/.test(common) ? 'SQ'
    : /\b(?:INTRAMUSCULAR(?:LY)?|IM)\b/.test(common) ? 'IM' : '';
  const schedule = common.replace(/\b(?:SUBCUTANEOUS(?:LY)?|SQ|SUBQ|SC|INTRAMUSCULAR(?:LY)?|IM)\b/g, '')
    .replace(/^[\s,;.]+|[\s,;.]+$/g, '').trim();
  const markers = [...body.matchAll(conditionPattern)];
  let impliedUnits = false;
  let carried = '';
  for (let i = 0; i < markers.length; i++) {
    const marker = markers[i];
    const c = condition(marker[0]);
    const range = c.text.match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/);
    if (range && Number(range[1]) > Number(range[2])) return fail('A scale range is reversed. Original directions were retained.');
    let action = body.slice(marker.index! + marker[0].length, markers[i + 1]?.index ?? body.length)
      .replace(/^(?:[\s,;:=/]|\.(?!\d))+|[\s,;:./]+$/g, '')
      .replace(/(?:[/;,\s]+)\b(?:BS|BG|CBS|BLOOD\s+(?:SUGAR|GLUCOSE))(?:\s+IS)?\s*$/g, '')
      .replace(/[\s,;:./]+$/g, '').trim();
    // "HOLD IF BS <70": the action precedes its own condition. It belongs to
    // the next band, never to the preceding band's dose.
    if (carried) { action = `${carried} ${action}`.trim(); carried = ''; }
    const leading = action.match(/(?:^|[.;,]\s*)((?:HOLD(?:\s+INSULIN)?|(?:NOTIFY|CALL)\s+[A-Z/]+)\s+(?:IF|FOR|WHEN)(?:\s+(?:BS|BG|CBS|BLOOD SUGAR|BLOOD GLUCOSE))?(?:\s+IS)?)$/);
    if (leading && i + 1 < markers.length) { carried = leading[1]; action = action.slice(0, leading.index).replace(/[\s,;:.]+$/, '').trim(); }
    if (i + 1 < markers.length) {
      action = action.replace(/(?:^|[.;,\s]+)\bIF(?:\s+(?:(?:THE\s+)?(?:READINGS?|BS|BG|CBS|BLOOD\s+(?:SUGAR|GLUCOSE))(?:\s+(?:IS|ARE))?))?\s*$/, '').replace(/[\s,;:.]+$/, '').trim();
    }
    const actions: string[] = [];
    const dose = action.match(/^(?:(?:GIVE|ADMINISTER|INJECT)\s+)?(\d+(?:\.\d+)?)(?:\s*(UNITS?|U)\b)?(?=$|[\s,;.])/);
    if (dose) {
      actions.push(`${Number(dose[1])}U`);
      impliedUnits ||= !dose[2];
      action = action.slice(dose[0].length);
    }
    action = action.replace(/\b(?:(?:FOLLOW|INITIATE|START)\s+(?:THE\s+)?)?HYPOGLYCEMI[AC]\s+PROTOCOL\b/g, () => {
      actions.push('HYPOGLYCEMIC PROTOCOL'); return '';
    });
    action = action.replace(/\bCALL MD IN (\d+) HOURS? IF (?:BLOOD SUGAR|BLOOD GLUCOSE|BS|BG) (HAS|AS|IS) NOT IMPROVED\b/g,
      (source: string, hours: string, verb: string) => {
        if (verb === 'AS') retainAction(source);
        actions.push(`CALL MD IN ${hours}H IF BS NOT IMPROVED`);
        return '';
      });
    action = action.replace(new RegExp(`\\b(?:NOTIFY|NOTIFIED|CALL)\\s+(${recipient})\\b( FOR FURTHER MEDICAL ORDERS)?`, 'g'), (_m, who: string, purpose = '') => {
      actions.push(`CALL ${who.replace(/\s*\/\s*/g, '/')}${purpose}`); return '';
    });
    action = action.replace(/\bHOLD(?:\s+INSULIN)?\b/g, () => { actions.push('HOLD'); return ''; });
    action = action.replace(/__RECHECK_STILL_(\d+(?:\.\d+)?)_(\d+(?:\.\d+)?)_(CALL_MD(?:_NP)?)__/g,
      (_m, hours: string, level: string, whoToken: string) => {
        const who = whoToken === 'CALL_MD_NP' ? 'CALL MD/NP' : 'CALL MD';
        actions.push(`RECHECK IN ${hours}HOUR${Number(hours) === 1 ? '' : 'S'}. IF STILL >${level}, ${who}`);
        return '';
      });
    action = action.replace(/\bRECHECK\s+(?:(?:BS|BG|CBS|BLOOD SUGAR|BLOOD GLUCOSE)\s+)?IN\s+\d+(?:\.\d+)?\s+(?:HOURS?|MINUTES?)\b/g, value => {
      actions.push(value); return '';
    });
    const rest = action.replace(/\b(?:AND|FOR|IF|BS|BG|CBS|BLOOD SUGAR|BLOOD GLUCOSE)\b/g, '').replace(/[\s,;:.&]/g, '');
    if (!actions.length || /[\d^<>=+]/.test(rest)) return fail('A scale band contains an unresolved dose or action. Original directions were retained without dropping that instruction.');
    if (rest) {
      const retained = action.replace(/^[\s,;:.&]+|[\s,;:.&]+$/g, '').replace(/^(?:AND|FOR)\s+/, '').trim();
      // Unknown dosing language is not a notification. Do not let a recognized
      // CALL/HOLD action hide an absent or ambiguous insulin dose.
      if (/\b(?:UNITS?|DOSES?|GIVE|ADMINISTER|INJECT|UNSPECIFIED|UNCLEAR)\b/.test(retained)
        || (!dose && !/^(?:NOTIFY|NOTIFIED|CALL)\b/.test(retained))) {
        return fail('A scale band contains an unresolved dose. Original directions were retained without dropping that instruction.');
      }
      actions.push(retainAction(retained));
    }
    bands.push({ key: c.key, condition: c.text, action: actions.join('&') });
  }
  if (!bands.some(b => /\dU\b/.test(b.action))) return fail('No numeric insulin doses were found. Original directions were retained.');
  if (impliedUnits) abnormalities.push({ id: 'sliding_scale_implied_units', tier: 'applied_correction', title: 'Scale Units Made Explicit',
    message: 'Bare numeric doses in the stated insulin sliding scale were formatted with U. Compare every dose with the original order.', trigger: raw });
  const grouped = new Map<string, Band>();
  for (const b of bands) {
    const old = grouped.get(b.condition);
    const oldDose = old?.action.match(/\d+(?:\.\d+)?U\b/)?.[0];
    const newDose = b.action.match(/\d+(?:\.\d+)?U\b/)?.[0];
    if (oldDose && newDose && oldDose !== newDose) return fail('One scale condition has conflicting doses. Original directions were retained.');
    if (old) {
      const actions = [...new Set([...old.action.split('&'), ...b.action.split('&')])];
      const dose = oldDose || newDose;
      old.action = (dose ? [dose, ...actions.filter(action => action !== dose)] : actions).join('&');
    }
    else grouped.set(b.condition, { ...b });
  }
  const bandSortKey = (b: Band) => {
    const isHighNotificationOnly = !/\dU\b/.test(b.action) && /^(?:>|>=|\d+(?:\.\d+)?\+)/.test(b.condition);
    return isHighNotificationOnly ? 1e9 + b.key : b.key;
  };
  const ordered = [...grouped.values()].sort((a, b) => bandSortKey(a) - bandSortKey(b));
  const doseIntervals = ordered.filter(b => /\dU\b/.test(b.action)).map(b => {
    const numbers = b.condition.match(/\d+(?:\.\d+)?/g)!.map(Number);
    if (numbers.length === 2) return { lower: numbers[0], upper: numbers[1] };
    if (b.condition.startsWith('<')) return { lower: -Infinity, upper: numbers[0] - (b.condition.startsWith('<=') ? 0 : 1) };
    return { lower: numbers[0] + (b.condition.startsWith('>') ? 1 : 0), upper: Infinity };
  }).sort((a, b) => a.lower - b.lower);
  for (let i = 1; i < doseIntervals.length; i++) {
    const previous = doseIntervals[i - 1], next = doseIntervals[i];
    if (next.lower !== previous.upper + 1) abnormalities.push({
      id: next.lower <= previous.upper ? 'sliding_scale_overlap' : 'sliding_scale_gap',
      tier: 'uncorrected_gap', title: 'Scale Boundaries Require Review',
      message: next.lower <= previous.upper ? 'Prescribed dose bands overlap. No boundary or dose was changed.'
        : `No dose band covers ${previous.upper + 1}${next.lower > previous.upper + 2 ? `–${next.lower - 1}` : ''}. The source boundaries were retained.`,
      trigger: raw,
    });
  }
  // A nested strict threshold can repeat the same high dose and add a
  // notification. Keep the narrower call condition without suggesting two
  // injections. The overlap finding above still requires source review.
  for (const band of ordered) {
    const strict = /^>(\d+)$/.exec(band.condition);
    const repeated = /^(\d+(?:\.\d+)?U)&(CALL MD(?:\/NP)?)$/.exec(band.action);
    if (strict && repeated && grouped.get(`${strict[1]}+`)?.action === repeated[1]) band.action = repeated[2];
  }
  ordered.sort((a, b) => bandSortKey(a) - bandSortKey(b));
  const implausible = ordered.flatMap(b => (b.condition.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => n > 1000).map(() => b.condition));
  if (implausible.length) {
    abnormalities.push({
      id: 'sliding_scale_implausible_threshold',
      tier: 'uncorrected_gap',
      title: 'Implausible Blood Glucose Threshold',
      message: `Blood glucose threshold exceeds 1000 mg/dL (${implausible.join(', ')}). Verify against the original order for a possible typo.`,
      trigger: implausible.join(', '),
    });
  }
  return { bands: ordered.map(b => `${b.condition}=${b.action}`).join(';'), schedule, route, abnormalities, incomplete: false, baseInstruction, retainedInstructions };
}


export function parseSlidingScale(raw: string): ParsedSlidingScale {
  const rawWithNte = raw.toUpperCase()
    // A cosmetic punctuation trim must never promote .5 units to 5 units.
    .replace(/(?<![\d.])(\.\d+)(?=\s*(?:U|UNITS?|UNITES|UNIS)\b|\s*(?:[;,/]|$))/g, '0$1')
    .replace(/\bMDD\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(?:UNITS?|U)\b/g, 'NTE $1U/DAY');
  const notified = rawWithNte
    .replace(/\bCALLD\s*\/\s*NP\b/g, 'CALL MD')
    .replace(/\bCALL(?=MD\b)/g, 'CALL ')
    .replace(/\b(?:CALL|NOTIFY|NOTIFIED)\s+MD\s*\/\s*NP\b/g, 'CALL MD/NP')
    // Do not consume the rest of the sentence as an unknown recipient. It
    // can contain the next dose, the reason for the call, or a time limit.
    .replace(/\b(?:CALL|NOTIFY|NOTIFIED)\s+(?!MD\/NP\b)(?:(?:THE\s+)?(?:PROVIDER|PRESCRIBER|PHYSICIAN|SUPERVISOR|ON-CALL CARE TEAM)|(?:MD|NP|PA)(?:\s*(?:\/|AND)\s*(?:MD|NP|PA))*)\b/g, 'CALL MD')
    .replace(/\bCALL MD\s+FOR (?:FURTHER (?:ORDERS|INSTRUCTIONS)|INSTRUCTIONS)\b/g, 'CALL MD');
  const unresolved: AbnormalityFinding[] = [];
  let canonical = notified
    // A broken echo cannot supply a dose. Retain the separately explicit
    // dose only if the same inclusive threshold immediately precedes it.
    .replace(/(\b(\d+)\s*\+\s*=\s*\d+(?:\.\d+)?\s*(?:UNITS?|U)\b)\s+(\2 AND (?:HIGHER|ABOVE) GIVE \^ UNITS?)(?=\s*[,;.]|$)/g,
      (_whole, cell: string, _threshold: string, fragment: string) => {
        unresolved.push({ id: 'unresolved_scale_echo', tier: 'uncorrected_gap', title: 'Verify Repeated Scale Dose',
          message: 'Best-effort translation. Suspected noise was removed from a repeated instruction. Only the explicit dose was used. Verify against the source.', trigger: fragment });
        return cell;
      })
    .replace(/\b(\d+(?:\.\d+)?)\s*\+\s+GREATER THAN OR EQUALS?(?: TO)?\s+\1\b\.?/g, '$1+')
    .replace(/\b(?:(?:BLOOD\s+)?(?:GLUCOSE|SUGAR)|BS|BG)\s+STILL\s+(?:>|ABOVE|OVER|GREATER THAN)\s*(\d+(?:\.\d+)?)\s+(?:AFTER|IN)\s+(\d+(?:\.\d+)?)\s*(?:HOURS?|HRS?|H)\s*,?\s*(CALL MD(?:\/NP)?)\b/g,
      (_m, level: string, hours: string, who: string) => `__RECHECK_STILL_${hours}_${level}_${who === 'CALL MD/NP' ? 'CALL_MD_NP' : 'CALL_MD'}__`)
    .replace(/\bRECHECK\s+(?:(?:(?:BLOOD\s+)?(?:GLUCOSE|SUGAR)|BS|BG)\s+)?(?:IN|AFTER)\s+(\d+(?:\.\d+)?)\s*(?:HOURS?|HRS?|H)\s*[.;,]?\s*(?:AND\s+)?IF\s+(?:(?:(?:BLOOD\s+)?(?:GLUCOSE|SUGAR)|BS|BG)\s+(?:IS\s+)?)?STILL\s+(?:>|ABOVE|OVER|GREATER THAN)\s*(\d+(?:\.\d+)?)\s*,?\s*(CALL MD(?:\/NP)?)\b/g,
      (_m, hours: string, level: string, who: string) => `__RECHECK_STILL_${hours}_${level}_${who === 'CALL MD/NP' ? 'CALL_MD_NP' : 'CALL_MD'}__`)
    .replace(/\bPLEASE\s+(?=(?:GIVE|ADMINISTER|INJECT)\s+\d)/g, '')
    .replace(/\bFOR (?:DIABETES(?: MELLITUS)?|DM) SLIDING SCALE[.\s]*$/, 'FOR DM')
    // The electronic table sometimes echoes an explicit dose in the same
    // cell. Only collapse an identical instruction at an action boundary.
    .replace(/(\b\d+(?:\.\d+)?\s*(?:UNITS?|U)\b)\s+(?:GIVE|INJECT|ADMINISTER)\s+(\d+(?:\.\d+)?)\s*(?:UNITS?|U)\b(?=\s*(?:$|[;,.]|(?:AND\s+)?CALL\b|SUBCUTANEOUS(?:LY)?\b))/g,
      (whole, dose: string, echo: string) => parseFloat(dose) === Number(echo) ? dose : whole);
  // A reversed comparator followed immediately by words has no right
  // operand. Isolate that fragment only between fully delimited cells.
  // When it is a recognizable low-glucose rescue/notification band below
  // the adjacent dose band (with optional stray "N < 0" noise), produce a
  // best-effort band and warn that suspected noise was removed. Otherwise
  // keep a blocking placeholder so ambiguous thresholds or stray doses are
  // never guessed.
  canonical = canonical.replace(/(\b(\d+)\s*-\s*\d+\s*=\s*\d+(?:\.\d+)?\s*(?:UNITS?|U)\b)\s+(\d+\s*[<>]=?\s*(?:CALL|NOTIFY|FOLLOW|HOLD)\b[^;]*)(?=;\s*\d+\s*-\s*\d+\s*=)/g,
    (_whole, cell: string, cellLowerStr: string, fragment: string) => {
      const cellLower = Number(cellLowerStr);
      const trimmed = fragment.trim();
      const recovered = trimmed.match(/^(\d+)\s*(<=?)\s*([A-Z][A-Z\s/&,-]*?)(?:\s*(\d+)\s*<\s*0)?\s*$/);
      if (recovered) {
        const lowNum = Number(recovered[1]);
        const op = recovered[2];
        const actionText = recovered[3].trim();
        const noiseNum = recovered[4] !== undefined ? Number(recovered[4]) : undefined;
        // Accept complete actions, never a bag of recognized words.
        // In particular, OR and IF change the meaning of a rescue clause.
        const actions = actionText.split(/\s*(?:\bAND\b|&|,)\s*/);
        const recognized = actions.every(action =>
          /^(?:CALL MD(?:\/NP)?|HOLD(?: INSULIN)?|(?:(?:FOLLOW|INITIATE|START) (?:THE )?)?HYPOGLYCEMI[AC] PROTOCOL)$/.test(action));
        const validLow = lowNum > 0 && lowNum < cellLower;
        const validNoise = noiseNum === undefined || noiseNum === cellLower;
        if (validLow && validNoise && recognized) {
          const noiseNote = noiseNum !== undefined ? ` Suspected noise (${noiseNum} < 0) was removed.` : '';
          unresolved.push({ id: 'sliding_scale_noise_removed', tier: 'uncorrected_gap',
            title: 'Best-Effort Scale Translation (Suspected Noise Removed)',
            message: `A malformed low-glucose comparison (${trimmed}) was interpreted as ${op}${lowNum} for this best-effort translation.${noiseNote} Verify every threshold and instruction against the original directions.`,
            trigger: trimmed });
          return `${cell}; ${op}${lowNum}=${actionText}`;
        }
      }
      unresolved.push({ id: 'unresolved_scale_threshold', tier: 'uncorrected_gap', title: 'Verify Missing Threshold',
        message: 'The marked instruction has an incomplete comparison. Resolve it against the source before using the other bands.', trigger: trimmed });
      return cell;
    });
  const legacy = parseLegacySlidingScale(canonical);
  const firstCondition = canonical.search(conditionPattern);
  const leadingHold = firstCondition >= 0 && /\bHOLD(?:\s+INSULIN)?\s+(?:IF|FOR|WHEN)[^.;]*$/.test(canonical.slice(0, firstCondition));
  const conditionalFollowup = /\bIF\s+(?:(?:THE\s+)?(?:READINGS?|BLOOD SUGAR|GLUCOSE)\s+)?(?:(?:IS|ARE)\s+)?STILL\s+(?:HIGH|ABNORMAL)\b/.test(canonical);
  const result = legacy.incomplete || /\bGLUCAGON\b/.test(canonical) || leadingHold || conditionalFollowup ? parseProseSlidingScale(canonical) : legacy;
  const findings = notified !== rawWithNte ? [{ id: 'site_scale_notification', tier: 'applied_correction' as const,
    title: 'Site Notification Wording Applied', message: 'Notification wording was standardized. Check the recipient and conditions against the source.', trigger: raw }] : [];
  const needsThreshold = unresolved.some(item => item.id === 'unresolved_scale_threshold');
  return { ...result, bands: needsThreshold && !result.incomplete ? `[VERIFY THRESHOLD] ${result.bands}` : result.bands,
    retainedSource: raw.toUpperCase(), abnormalities: [...unresolved, ...findings, ...result.abnormalities] };
}
