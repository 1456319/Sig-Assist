import { SIG_CODE_REFERENCE } from './sigCodeReference';
import { REJECTED_OUTPUT_CODES } from './outputCodePolicy';
import { normalizeNumericDirections } from './numericDirections';

const referenceIndications: Record<string, string> = {};
for (const [code, expansion] of Object.entries(SIG_CODE_REFERENCE)) {
  if (!(code in REJECTED_OUTPUT_CODES) && expansion.startsWith('FOR ') && !referenceIndications[expansion.slice(4)]) referenceIndications[expansion.slice(4)] = code;
}

// Match complete phrases, preserving qualifiers and conjunctions. Existing
// institutional aliases choose among synonymous codes in the root reference.
export const INDICATION_MAP: Record<string, string> = {
  ...referenceIndications,
  GERD: 'FGERD', SUPPLEMENT: 'FSU', SUPPLEMENTATION: 'FSU', DM: 'FDM', DM2: 'FDM2',
  'TYPE 2 DIABETES': 'FDM2', BPH: 'FBPH', HYPOTHYROIDISM: 'FHYT',
  'GI PROPHYLAXIS': 'FGIP', COUGH: 'FCOU', HTN: 'FHTN', CONSTIPATION: 'FCON',
  'DVT PREVENTION': 'FDVTP', 'BLOOD CLOT PREVENTION': 'FBCP', PAIN: 'FPAIN',
  'SHORTNESS OF BREATH OR WHEEZING': 'FSOBW', 'SOB OR WHEEZING': 'FSOBW',
  SOB: 'FSOB', WHEEZE: 'FWHZ',
  AFIB: 'FAFIB', T1DM: 'FDM1', PNA: 'FPNE', NAUSEA: 'FNAU',
  'NAUSEA AND VOMITING': 'FNV', // Reported site packaging convention; shown as a correction.
  CAD: 'FCAD', 'BENIGN PROSTATIC HYPERPLASIA': 'FBPH', 'PARKINSON DISEASE': 'FPD',
  ANTICOAGULANTS: 'FACOAG', ANTICOAGULATION: 'FACOAG', DIABETES: 'FDM', DIABETIC: 'FDM',
  'MILD/MODERATE PAIN': 'FMMP', CONSITPATION: 'FCON', HT: 'FHTN',

};

const indicationCodes = new Set([
  ...Object.values(INDICATION_MAP),
  ...Object.entries(SIG_CODE_REFERENCE).filter(([, expansion]) => expansion.startsWith('FOR ')).map(([code]) => code),
].filter(code => !/^FOR \d/.test(SIG_CODE_REFERENCE[code] ?? '')));
const indicationNames = new Set(Object.keys(INDICATION_MAP));

/** Check the whole order, including supplementary directions and coded SIGs. */
export function hasSigIndication(directions: string): boolean {
  const prose = normalizeNumericDirections(directions)
    .replace(/\bFOR\s+(?:THE NEXT|A TOTAL OF)\s+(?=\d)/g, 'FOR ');
  if (extractIndicationToken(prose)
      || /\b(?:TO\s+(?:TREAT|PREVENT|RELIEVE|MANAGE|CONTROL)|DUE\s+TO|R\/T|DX\s*:|DIAGNOSIS\s*:)\s*\S/.test(prose)
      || /\bFOR\s+[A-TV-Z]\d{2}\.[A-Z0-9]{1,4}\b/.test(prose)) return true;
  return (prose.match(/\b[A-Z][A-Z0-9]*(?:\/[A-Z0-9]+)*\b/g) ?? []).some(code => indicationCodes.has(code) || code.split('/').some(part => indicationCodes.has(part)))
    || prose.split(/[.;]/).some(clause => {
      const reason = clause.match(/\b(?:PRN|AS NEEDED|QD|BID|TID|QID|QHS|DAILY)\s+(.+)$/)?.[1] ?? clause;
      return indicationNames.has(reason.trim().replace(/^\(|\)$/g, ''));
    });
}

export function resolvePrimaryDiagnosisIndication(description: string): string | undefined {
  const cleaned = description.toUpperCase().replace(/\s+/g, ' ').trim().replace(/[.;,]+$/, '');
  if (!cleaned || /^(?:UNSPECIFIED|UNKNOWN|NONE|N\/?A|NOT (?:SUPPLIED|PROVIDED|AVAILABLE|SPECIFIED)|[-—]+)$/.test(cleaned)
      || /^(?:[A-Z]\d{2}(?:\.?[A-Z0-9]{1,4})?|\d+)$/.test(cleaned)) return undefined;
  // The site's FCAD shorthand for the supplied native-coronary diagnosis.
  if (removeDiagnosisCodes(cleaned) === 'ATHEROSCLEROTIC HEART DISEASE OF NATIVE CORONARY ARTERY WITHOUT ANGINA PECTORIS') return 'FCAD';
  return resolveIndicationToken(cleaned);
}

// X 2 DAYS in the FBM codes describes the triggering condition, not the
// treatment duration. Protect that phrase before parsing course durations.
export function protectIndicationDurations(prose: string): string {
  return prose.replace(/\bFOR\s+NO\s+BOWEL\s+MOVEMENT\s+X\s*(\d+)\s*DAYS?\b/gi, original => {
    const days = original.match(/X\s*(\d+)/i)![1];
    const code = INDICATION_MAP[`NO BOWEL MOVEMENT X ${days} DAYS`];
    return code ? `FOR ${code}` : original;
  });
}

function removeDiagnosisCodes(value: string): string {
  // Require a decimal ICD code or an explicit ICD-10 prefix; do not erase
  // ordinary terms such as vitamin B12 or non-code parenthetical instructions.
  return value
    .replace(/\(\s*(?:ICD[ -]?10(?:[ -]?CM)?(?:\s+CODE)?\s*[:=-]?\s*)?[A-TV-Z]\d{2}\.[A-Z0-9]{1,4}\s*\)/g, '')
    .replace(/\(?\bICD[ -]?10(?:[ -]?CM)?(?:\s+CODE)?\s*[:=-]?\s*[A-TV-Z]\d{2}(?:\.[A-Z0-9]{1,4})?\b\)?/g, '')
    .replace(/\b[A-TV-Z]\d{2}\.[A-Z0-9]{1,4}\b/g, '')
    .replace(/\s+/g, ' ').trim();
}

export function resolveIndicationToken(indication?: string): string | undefined {
  if (!indication) return undefined;
  const cleaned = removeDiagnosisCodes(indication.toUpperCase().trim().replace(/^(?:(?:FOR(?:\s+INDICATIONS\s+OF)?|RELATED\s+TO|AS\s+NEEDED|PRN)\s+)+/, ''))
    .replace(/[.;,\s]+$/, '').trim()
    .replace(/^PAIN FOR (.+ PAIN\b)/, '$1')
    .replace(/^HEART HEALTHY$/, 'HEART HEALTH')
    .replace(/\bA\s*-\s*FIB\b/g, 'AFIB')
    .replace(/^NAUSEA\s*(?:\/|AND|OR)\s*VOMIT+ING$/, 'NAUSEA AND VOMITING');
  if (!cleaned) return undefined;
  if (INDICATION_MAP[cleaned]) return INDICATION_MAP[cleaned];
  if (Object.values(INDICATION_MAP).includes(cleaned)) return cleaned;
  const qualified = cleaned.match(/^(CAD|AFIB|BPH|EDEMA|CELLULITIS)\b([\s\S]+)$/);
  if (qualified && /^[\s,;-]|^ WITH\b/.test(qualified[2])) return `${INDICATION_MAP[qualified[1]] || referenceIndications[qualified[1]]}${qualified[2]}`;
  const cellulitisSite = cleaned.match(/^(RLE|LLE|BLE|RIGHT LEG|LEFT LEG|BILATERAL LEGS?)\s+CELLULITIS$/);
  if (cellulitisSite) return `FCEL OF ${cellulitisSite[1]}`;
  if (/^ESSENTIAL \(PRIMARY\) HYPERTENSION(?: \(I10\))?$/.test(cleaned)) return `FHTN${cleaned.endsWith('(I10)') ? ' (I10)' : ''}`;
  // Prefer a complete compound indication (e.g. nausea OR vomiting) before
  // splitting individual symptoms. The site-approved FNV alias above is explicit.
  for (const separator of cleaned.matchAll(/\s+(?:AND|OR)\s+/g)) {
    const left = cleaned.slice(0, separator.index);
    const right = cleaned.slice(separator.index! + separator[0].length);
    if (INDICATION_MAP[right]) return `${resolveIndicationToken(left)}${separator[0]}${INDICATION_MAP[right]}`;
    if (INDICATION_MAP[left]) return `${INDICATION_MAP[left]}${separator[0]}${resolveIndicationToken(right)}`;
  }
  const clauses = cleaned.split(/(\s+AND\s+|\s+OR\s+|\s*[/;]\s*)/);
  if (clauses.length > 1 && clauses.some((c, i) => i % 2 === 0 && INDICATION_MAP[c])) {
    return clauses.map((clause, i) => i % 2 ? /[/;]/.test(clause) ? `${clause.trim()} ` : clause : INDICATION_MAP[clause] || `FOR ${clause}`).join('');
  }
  return `FOR ${cleaned.replace(/\bSORETHROAT\b/g, 'SORE THROAT')}`;
}

// Only explicit directives qualify here. A diagnosis such as DAILY EYE
// DISCOMFORT cannot supply a missing frequency.
const TRAILING_SCHEDULE = /\b(?:(?:\d+|ONE|TWO|THREE|FOUR)\s+TIMES?\s+(?:A|PER|EACH)\s+DAY|TWICE\s+DAILY|EVERY\s+(?:\d+\s+HOURS?|MORNING)|IN\s+THE\s+(?:MORNING|EVENING|AFTERNOON)|(?:TAKE\s+|GIVE\s+)?(?:BEFORE\s+(?:MEALS|BREAKFAST)|AFTER\s+DINNER|WITH\s+(?:MEALS|FOOD|BREAKFAST))|AT\s+BEDTIME|ON\s+AN?\s+EMPTY\s+STOMACH|AS\s+NEEDED|PRN)\b/i;

function indicationStart(prose: string): number | undefined {
  const upper = prose.toUpperCase();
  for (const match of upper.matchAll(/\b(?:FOR|RELATED\s+TO)\s+/g)) {
    if (match.index === undefined || /\bHOLD\s*$/.test(upper.slice(0, match.index))) continue;
    const tail = upper.slice(match.index + match[0].length);
    // EHR text can repeat the complete PRN preamble or just FOR. Continue
    // to the innermost FOR so schedule extraction cannot consume the reason.
    if (/^(?:(?:AS\s+NEEDED|PRN)\s+)?FOR\s+/.test(tail)) continue;
    if (/^(?:(?:UP\s+TO\s+)?\d|HOLD\b|SBP\b|HEART\s+RATE\b)/.test(tail)) continue;
    return match.index;
  }
  return undefined;
}

export function indicationSpan(prose: string): { start: number; end: number } | undefined {
  const start = indicationStart(prose);
  if (start === undefined) return undefined;
  const tail = prose.slice(start);
  const clinicalEnd = tail.search(/\b(?:HOLD\s+(?:IF|FOR|WHEN)|(?:FOR\s+(?:UP\s+TO\s+)?|X\s*)\d[\d./ -]*\s*(?:DAYS?|D\b|WEEKS?|WK\b|MONTHS?|HOURS?|DOSES?|ADMINISTRATIONS?)|THEN\s+(?:STOP|DISCONTINUE)|UNTIL\s+FINISHED|SWISH\s+AND\s+(?:SWALLOW|SPIT))\b/i);
  const scheduleEnd = tail.search(TRAILING_SCHEDULE);
  return { start, end: start + Math.min(...[tail.length, clinicalEnd, scheduleEnd].filter(n => n >= 0)) };
}

const SPLIT_DURATION_CONTINUATION = /^(?:FOR\s+(?:UP\s+TO\s+)?|X\s*)\d[\d./ -]*\s*(?:DAYS?|D\b|WEEKS?|WK\b|MONTHS?|HOURS?|DOSES?|ADMINISTRATIONS?)\s+(OR|AND)\s+([^.;]+)/i;

export function extractIndicationToken(prose: string): string | undefined {
  prose = protectIndicationDurations(prose);
  const span = indicationSpan(prose);
  if (!span) return undefined;
  const primary = resolveIndicationToken(prose.slice(span.start, span.end));
  if (!primary) return undefined;
  const continuation = prose.slice(span.end).match(SPLIT_DURATION_CONTINUATION);
  if (!continuation) return primary;
  const conj = continuation[1].toUpperCase();
  let extra = continuation[2].trim();
  let hospiceTag = '';
  if (/,\s*HOSPICE(?:\s+PATIENT)?\s*$/i.test(extra)) {
    extra = extra.replace(/,\s*HOSPICE(?:\s+PATIENT)?\s*$/i, '').trim();
    hospiceTag = ' (HOSPICE)';
  }
  const extraClean = extra.toUpperCase().replace(/[.;,\s]+$/, '').trim();
  if (!extraClean) return `${primary}${hospiceTag}`;
  const mappedExtra = INDICATION_MAP[extraClean] || extraClean;
  return `${primary} ${conj} ${mappedExtra}${hospiceTag}`;
}

export function administrationScheduleProse(prose: string): string {
  const start = indicationStart(prose);
  if (start === undefined) return prose;
  // A diagnosis containing DAILY/EVERY/EACH must not supply an absent interval.
  // Preserve the established post-indication meal relationships separately.
  const tail = prose.slice(start);
  const directive = tail.match(TRAILING_SCHEDULE);
  return [prose.slice(0, start), directive?.index === undefined ? '' : tail.slice(directive.index)].join(' ');
}
