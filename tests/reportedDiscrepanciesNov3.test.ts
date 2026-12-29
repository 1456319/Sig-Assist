import { describe, expect, it } from 'vitest';
import cases from './fixtures/reported-discrepancies-2026-11-03-reviewed.json';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';
import { rejectedOutputMatches } from '../src/lib/clinical/outputCodePolicy';

// Best-effort low-glucose noise recovery replaces the old [VERIFY THRESHOLD]
// placeholder for Case 84 while warning the technician via sliding_scale_noise_removed.
const CASE_OVERRIDES: Record<number, { expected: string; subOrders: string[]; expectedAbnormality?: string }> = {
  84: {
    expected: 'CBS QID SS <70=HYPOGLYCEMIC PROTOCOL&CALL MD;150-199=1U;200-249=2U;250-299=4U;300-349=5U;350+=6U&CALL MD',
    subOrders: ['CBS QID SS <70=HYPOGLYCEMIC PROTOCOL&CALL MD;150-199=1U;200-249=2U;250-299=4U;300-349=5U;350+=6U&CALL MD'],
    expectedAbnormality: 'sliding_scale_noise_removed',
  },
};

describe('October 29 and November 3 discrepancy replay', () => {
  it('covers every report, with duplicate inputs sharing a regression case', () => {
    expect(cases).toHaveLength(101);
    expect(cases.reduce((n, c) => n + c.sources.length, 0)).toBe(138);
    expect(new Set(cases.map(c => JSON.stringify([c.drugName, c.rawProse]))).size).toBe(101);
  });
  it.each(cases)('case $case: $drugName ($status)', c => {
    const input = { id: 'nov-regression', pon: 'SYNTHETIC', sourceFormat: 'manual_text' as const, drugName: c.drugName, rawProse: c.rawProse };
    const r = translateClinicalSig(input);
    const override = CASE_OVERRIDES[c.case];
    expect(r.primarySig).toBe(override ? override.expected : c.expected);
    expect(r.subOrders.map(s => s.suggestedSig)).toEqual(override ? override.subOrders : c.subOrders);
    if (override?.expectedAbnormality) {
      expect(r.abnormalities.map(a => a.id)).toContain(override.expectedAbnormality);
    }
    expect(input.rawProse).toBe(c.rawProse);
    expect(rejectedOutputMatches(r.primarySig)).toEqual([]);
    if (c.status === 'source-review') expect(c.reviewNote.length).toBeGreaterThan(0);
  });
});
