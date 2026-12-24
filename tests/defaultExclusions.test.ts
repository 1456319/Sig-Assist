import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';
import { excludedMatches } from '../src/lib/reviewPolicy';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES } from '../src/lib/citrixStorage';
import { applyOutputCodePolicy } from '../src/lib/clinical/outputCodePolicy';
import {
  cloneDefaultExclusions,
  DEFAULT_EXCLUSIONS,
  DEFAULT_EXCLUSIONS_VERSION,
  mergeDefaultExclusions,
} from '../src/lib/defaultExclusions';

describe('standard default exclusions', () => {
  it('ships all 120 unique standard exclusions in DEFAULT_PREFERENCES', () => {
    expect(DEFAULT_EXCLUSIONS).toHaveLength(120);
    const keys = new Set(DEFAULT_EXCLUSIONS.map(item => `${item.kind}:${item.value.trim().toUpperCase().replace(/\s+/g, ' ')}`));
    expect(keys.size).toBe(120);
    expect(DEFAULT_PREFERENCES.exclusions).toEqual(DEFAULT_EXCLUSIONS);
    expect(DEFAULT_PREFERENCES.defaultExclusionsVersion).toBe(DEFAULT_EXCLUSIONS_VERSION);
  });

  it('seeds legacy profiles without duplicating existing entries and respects Undo after seeding', () => {
    const legacyEmpty = mergeDefaultExclusions({ exclusions: [] });
    expect(legacyEmpty.seeded).toBe(true);
    expect(legacyEmpty.exclusions).toHaveLength(120);

    const legacyCustom = mergeDefaultExclusions({
      exclusions: [
        { kind: 'code', value: 'HLD', replacement: 'CUSTOM HLD' },
        { kind: 'code', value: 'CUSTOM_CODE', replacement: 'CUSTOM_VALUE' },
      ],
    });
    expect(legacyCustom.seeded).toBe(true);
    expect(legacyCustom.exclusions).toHaveLength(121);
    expect(legacyCustom.exclusions[0]).toEqual({ kind: 'code', value: 'HLD', replacement: 'CUSTOM HLD' });
    expect(legacyCustom.exclusions[1]).toEqual({ kind: 'code', value: 'CUSTOM_CODE', replacement: 'CUSTOM_VALUE' });

    // Once versioned, removing an exclusion via Undo is preserved across reloads.
    const afterUndo = mergeDefaultExclusions({
      exclusions: DEFAULT_EXCLUSIONS.filter(item => item.value !== '3ML'),
      defaultExclusionsVersion: DEFAULT_EXCLUSIONS_VERSION,
    });
    expect(afterUndo.seeded).toBe(false);
    expect(afterUndo.exclusions).toHaveLength(119);
    expect(afterUndo.exclusions.some(item => item.value === '3ML')).toBe(false);
  });

  it('applies representative edge-case exclusions cleanly without cycles', () => {
    expect(applyOutputCodePolicy('ADM 3ML NEB Q6H PRN FSOB/FWHZ', DEFAULT_EXCLUSIONS).sig).toBe('ADM 3ML NEB Q6H PRN FSOBW');
    expect(applyOutputCodePolicy('2T (1000MG) PO Q8H PRN FOR PAIN', DEFAULT_EXCLUSIONS).sig).toBe('2T1GM PO Q8H PRN FPAIN');
    expect(applyOutputCodePolicy('1T PO QD FOR T2DM', DEFAULT_EXCLUSIONS).sig).toBe('1T PO QD FDM2');
    expect(applyOutputCodePolicy('1T PO QD FOR HYPOTHYROIDISM, UNSPECIFIED', DEFAULT_EXCLUSIONS).sig).toBe('1T PO QD FHYT');
    expect(applyOutputCodePolicy('1T PO QD FOR UNSPECIFIED ATRIAL FIBRILLATION', DEFAULT_EXCLUSIONS).sig).toBe('1T PO QD FAFIB');
  });
});

describe('numeric boundaries with the installed exclusions', () => {
  it.each(['ADM 0.3ML PO QD', 'ADM 12.5ML PO QD', 'ADM 0.3 ML PO QD', 'ADM 0.1 ML PO QD', 'ADM 0.2 ML PO QD', 'ADM 0.3ML NEB QD', 'ADM 0,3 ML NEB QD', 'ADM 1-3ML NEB', 'ADM 5.2 SPRAYS'])('keeps %s intact in suggestions and review', sig => {
    expect(applyOutputCodePolicy(sig, DEFAULT_EXCLUSIONS).sig).toBe(sig);
    expect(excludedMatches(sig, cloneDefaultExclusions())).toEqual([]);
  });
  it('leaves dose decisions to the calculator even in legacy profiles', () => {
    const sig = 'ADM 3ML PO QAM **SPLIT** ADM 3ML NEB QPM';
    expect(applyOutputCodePolicy(sig, DEFAULT_EXCLUSIONS).sig).toBe(sig);
    expect(excludedMatches(sig, cloneDefaultExclusions())).toEqual([]);
  });
  it.each(['3', '2.5'])('does not turn an oral volume of %s mL into a vial', amount => {
    const result = translateClinicalSig({ id: 'test', pon: 'SYN', sourceFormat: 'ncpdp_xml', drugName: 'EXAMPLE SOLUTION 2 MG/ML',
      rawProse: 'Give ' + amount + ' ml by mouth daily' }, { exclusions: cloneDefaultExclusions() });
    expect(result.primarySig).toContain(amount + 'ML');
    expect(excludedMatches(result.primarySig, cloneDefaultExclusions())).toEqual([]);
  });
});

it.each(['GIVE 5 MG PO QD', 'GIVE 750 MG PO BID', 'APPLY 9.5 MG QD', 'INJ 5000 UN SQ QD', '10000 UN SQ BID', 'INSERT 10 MG PR QHS'])('does not invent a presentation or strength for an unresolved dose of %s', sig => {
  expect(applyOutputCodePolicy(sig, DEFAULT_EXCLUSIONS).sig).toBe(sig);
  expect(excludedMatches(sig, cloneDefaultExclusions())).toEqual([]);
});
