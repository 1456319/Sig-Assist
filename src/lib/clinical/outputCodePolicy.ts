import { SIG_CODE_REFERENCE, EQUIVALENT_SIG_CODES } from './sigCodeReference';
import type { SigExclusionPreference } from './types';

// Site-reported restrictions, not a claim of a complete vendor blacklist.
// Keep separate from the root dictionary: a listed code can still be rejected
// by the site's packaging workflow. Original source/report text is never edited.
export const REJECTED_OUTPUT_CODES = {
  INH: { replacement: 'BY INHALATION', reason: 'Reported as rejected; inhaler and nebulizer routes are resolved separately.' },
  FNA: { replacement: 'FNAU', reason: 'Reported obsolete. Use FNV for combined nausea/vomiting.' },
  FVOM: { replacement: 'FOR VOMITING', reason: 'Reported obsolete. Spell out vomiting alone; use FNV for the combined indication.' },
  Q23H: { replacement: 'EVERY 2 TO 3 HOURS', reason: 'The root list expands this as 2–3 hours, not 23 hours. A prescribed 23-hour interval is written out.' },
  PNA: { replacement: 'PNEUMONIA', reason: 'Reported packaging trigger. Use FPNE for the unqualified indication or spell out pneumonia.' },
} as const;

const normalized = (s: string) => s.trim().toUpperCase().replace(/\s+/g, ' ');

// Cache compiled expressions, not only their source strings. Separate non-global
// tests from global replacements so repeated calls never inherit lastIndex.
const TOKEN_PATTERN_CACHE_LIMIT = 256;
const tokenPatternCache = new Map<string, { test: RegExp; replace: RegExp }>();
// A phrase replacement cannot establish a product, dose, or route. These
// exact pairs were seeded into saved profiles as well as new profiles. Leave
// Undo/custom entries intact, but leave dose and formulation decisions to the dose calculator.
function requiresDoseContext(code: string, replacement: string) {
  // These seeded macros assume a particular strength or concentration.
  // If the calculator retained raw text, that evidence wasn't available.
  return (/^(?:(?:GIVE|APPLY|INJ|INSERT) )?\d+(?:\.\d+)? (?:MG|MCG|IU|UN)(?: PR)?$/.test(code)
      && /^(?:INJ )?\d+(?:T\d*|C|PA|RS|ML)(?: |$)/.test(replacement))
    || (replacement === '1V' && /^\d+(?:\.\d+)?\s*ML$/.test(code))
    || (replacement === '1V NEB' && code === '2.5 MG NEB')
    || (replacement === 'NEB' && (code === '3_ML' || code === 'INHALE'))
    || (replacement === '1V' && code === '1 VIAL');
}

function tokenPattern(code: string, hard = false, replace = false): RegExp {
  const key = `${hard ? 'H' : 'S'}:${code}`;
  let cached = tokenPatternCache.get(key);
  if (!cached) {
    const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const chars = hard ? 'A-Z0-9' : 'A-Z0-9/';
    // A decimal separator or range dash is not a boundary for a numeric
    // rule. A 3ML exclusion must never rewrite the tail of 0.3ML.
    // Keep one captured prefix for callers that preserve the separator.
    const left = /^\d/.test(code) ? chars + '.,–—−-' : chars;
    const right = /\d$/.test(code) ? '(?![.,]\\d)' : '';
    const source = `(^|[^${left}])${escaped}${right}(?=$|[^${chars}])`;
    cached = { test: new RegExp(source), replace: new RegExp(source, 'g') };
    if (tokenPatternCache.size >= TOKEN_PATTERN_CACHE_LIMIT) {
      tokenPatternCache.delete(tokenPatternCache.keys().next().value!);
    }
    tokenPatternCache.set(key, cached);
  }
  return replace ? cached.replace : cached.test;
}
// Some older profiles ask to wrap this exact qualifier in parentheses.
// The wrapped result satisfies that rule, even though it contains the words.
const selfAdministration = 'UNSUPERVISED SELF-ADMINISTRATION';
const selfAdministrationRule = (code: string, replacement: string) =>
  code === selfAdministration && replacement === `(${selfAdministration})`;

// Manual draft validation must agree with generation. Otherwise a correctly
// retained oral volume still blocks approval and copying.
export function matchesOutputExclusion(sig: string, item: SigExclusionPreference): boolean {
  const code = normalized(item.value);
  if (!code) return false;
  if (item.kind === 'sig') return code === sig;
  if (selfAdministrationRule(code, normalized(item.replacement ?? ''))) sig = sig.split(`(${code})`).join(' ');
  return !requiresDoseContext(code, normalized(item.replacement ?? '')) && tokenPattern(code).test(sig);
}

export function rejectedOutputMatches(sig: string): string[] {
  const source = normalized(sig);
  return Object.keys(REJECTED_OUTPUT_CODES).filter(code => tokenPattern(code, true).test(source));
}

const PRECOMPUTED_REJECTED_RULES = Object.entries(REJECTED_OUTPUT_CODES).map(([code, rule]) => ({ code, replacement: rule.replacement as string, hard: true }));

export function applyOutputCodePolicy(sig: string, exclusions: readonly SigExclusionPreference[] = []): {
  sig: string; changes: string[]; unresolved: string[];
} {
  const source = normalized(sig);
  let output = source;
  const changes = new Set<string>();
  const unresolved = new Set<string>();
  output = output.replace(/\bFNA\s+(?:AND|OR)\s+FVOM\b/g, () => {
    changes.add('FNA/FVOM → FNV (site packaging convention)'); return 'FNV';
  });

  const excludedCodes = new Set(
    exclusions.filter(e => e.kind === 'code').map(e => normalized(e.value))
  );
  const excludedSigs = new Set(
    exclusions.filter(e => e.kind === 'sig').map(e => normalized(e.value))
  );

  const rules: { code: string; replacement: string; hard: boolean }[] = [
    ...PRECOMPUTED_REJECTED_RULES,
  ];

  for (const e of exclusions) {
    if (e.kind !== 'code') continue;
    const code = normalized(e.value);
    if (!code || code in REJECTED_OUTPUT_CODES) continue;

    // Remove a redundant trailing diagnosis qualifier only. An unspecified
    // dose, site or frequency must remain unresolved.
    if (code === 'UNSPECIFIED' && !e.replacement) {
      output = output.replace(/\b([A-Z][A-Z0-9]+), UNSPECIFIED$/, (whole, token: string) => {
        if (!SIG_CODE_REFERENCE[token]?.startsWith('FOR ')) return whole;
        changes.add('Omitted trailing unspecified diagnosis qualifier');
        return token;
      });
    }
    if (selfAdministrationRule(code, normalized(e.replacement ?? ''))) {
      const prior = output;
      output = output.replace(/\bUNSUPERVISED SELF-ADMINISTRATION (AS DIRECTED BY PRODUCT PACKAGING)\b/g, '$1 (UNSUPERVISED SELF-ADMINISTRATION)')
        .replace(/(?<!\()\bUNSUPERVISED SELF-ADMINISTRATION\b(?!\))/g, '(UNSUPERVISED SELF-ADMINISTRATION)');
      if (output !== prior) changes.add('Parenthesized self-administration instruction');
      continue;
    }
    if (e.replacement && requiresDoseContext(code, normalized(e.replacement))) continue;
    if (e.replacement) {
      rules.push({ code, replacement: normalized(e.replacement), hard: false });
    } else {
      // Find candidate equivalent codes
      const equivalents = EQUIVALENT_SIG_CODES[code] || [code];
      const nextCode = equivalents.find(
        c => c !== code && !excludedCodes.has(c) && !(c in REJECTED_OUTPUT_CODES)
      );

      if (nextCode) {
        rules.push({ code, replacement: nextCode, hard: false });
      } else {
        // If all codes are blacklisted, fallback to verbatim expansion
        const verbatim = SIG_CODE_REFERENCE[code] || '';
        rules.push({ code, replacement: verbatim, hard: false });
      }
    }
  }

  // A replacement can itself be excluded. Iterate boundedly and suppress an
  // unresolved/cyclic suggestion instead of deleting a clinical instruction.
  for (let pass = 0; pass <= rules.length; pass++) {
    let changed = false;
    for (const rule of rules) {
      const pattern = tokenPattern(rule.code, rule.hard, true);
      output = output.replace(pattern, (match, boundary: string) => {
        if (!rule.replacement || tokenPattern(rule.code, rule.hard).test(rule.replacement)) {
          unresolved.add(rule.code); return match;
        }
        changed = true; changes.add(`${rule.code} → ${rule.replacement}`);
        return boundary + rule.replacement;
      });
    }
    if (!changed) break;
  }

  // 2. Handle excluded complete SIGs (e.g. technician selected "Never use this SIG")
  if (excludedSigs.has(output) || excludedSigs.has(source)) {
    let alternateFound = false;

    // Phase 1: Try alternate duplicate codes first
    for (const [code, equivalents] of Object.entries(EQUIVALENT_SIG_CODES)) {
      if (tokenPattern(code).test(output)) {
        for (const alt of equivalents) {
          if (alt === code || excludedCodes.has(alt) || alt in REJECTED_OUTPUT_CODES) continue;
          const candidateSig = output.replace(tokenPattern(code, false, true), `$1${alt}`);
          if (!excludedSigs.has(candidateSig)) {
            changes.add(`${code} → ${alt} (alternate equivalent code for excluded SIG)`);
            output = candidateSig;
            alternateFound = true;
            break;
          }
        }
        if (alternateFound) break;
      }
    }

    // Phase 2: If no alternate duplicate code works, try verbatim fallback
    if (!alternateFound) {
      for (const [code] of Object.entries(EQUIVALENT_SIG_CODES)) {
        if (tokenPattern(code).test(output)) {
          const verbatim = SIG_CODE_REFERENCE[code];
          if (verbatim) {
            const candidateSig = output.replace(tokenPattern(code, false, true), `$1${verbatim}`);
            if (!excludedSigs.has(candidateSig)) {
              changes.add(`${code} → ${verbatim} (verbatim fallback, all codes blacklisted)`);
              output = candidateSig;
              alternateFound = true;
              break;
            }
          }
        }
      }
    }

    if (!alternateFound && (excludedSigs.has(output) || excludedSigs.has(source))) {
      unresolved.add('excluded complete SIG');
    }
  }

  for (const rule of rules) if (tokenPattern(rule.code, rule.hard).test(output)) unresolved.add(rule.code);
  for (const e of exclusions) {
    if (e.kind === 'code' && selfAdministrationRule(normalized(e.value), normalized(e.replacement ?? '')) && matchesOutputExclusion(output, e)) unresolved.add(e.value);
  }
  return { sig: unresolved.size ? '' : output, changes: [...changes], unresolved: [...unresolved] };
}
