import type { SigExclusion } from './reviewPolicy';

export const DEFAULT_EXCLUSIONS_VERSION = 1;

// Standard site exclusions pre-loaded for all technicians on first run.
// Individual users can remove any entry via Undo; once seeded, removals persist.
export const DEFAULT_EXCLUSIONS: readonly SigExclusion[] = [
  { kind: 'sig', value: 'WITHOUT ESOPHAGITIS' },
  { kind: 'code', value: 'HLD', replacement: 'HYPERLIPIDEMIA' },
  { kind: 'sig', value: 'UTI TAKE' },
  { kind: 'code', value: 'INHALE', replacement: 'NEB' },
  { kind: 'sig', value: 'MAXIMUM OF' },
  { kind: 'code', value: 'MAXIMUM', replacement: 'NTE' },
  { kind: 'code', value: '3ML', replacement: '1V' },
  { kind: 'code', value: '3_ML', replacement: 'NEB' },
  { kind: 'sig', value: 'WITH BREAKFAST AND DINNER' },
  { kind: 'code', value: '2.5ML', replacement: '1V' },
  { kind: 'code', value: 'SX', replacement: 'SYMPTOMS' },
  { kind: 'code', value: 'FWHZ/FSOB', replacement: 'FSOBW' },
  { kind: 'code', value: 'UNSPECIFIED', replacement: '\u3164' },
  { kind: 'code', value: 'FSOB/FWHZ', replacement: 'FSOBW' },
  { kind: 'code', value: 'PPX', replacement: 'PROPHYLAXIS' },
  { kind: 'code', value: 'FCOU/FCOG', replacement: 'FCC' },
  { kind: 'code', value: 'S/S', replacement: 'SIGNS/SYMPTOMS' },
  { kind: 'code', value: 'BM', replacement: 'BOWEL MOVEMENT' },
  { kind: 'code', value: '\u3164-\u3164', replacement: '-' },
  { kind: 'code', value: 'FNAU/FVOM', replacement: 'FNV' },
  { kind: 'code', value: '2 SPRAYS', replacement: '2SP' },
  { kind: 'code', value: '2 SPRAY', replacement: '2SP' },
  { kind: 'code', value: 'ALTERNATING NOSTRILS', replacement: 'ALTNOS' },
  { kind: 'code', value: '1 VIAL', replacement: '1V' },
  { kind: 'code', value: '3 ML', replacement: '1V' },
  { kind: 'code', value: 'FOR DEPRESSION', replacement: 'FDEP' },
  { kind: 'code', value: 'URI', replacement: 'UPPER RESPIRATORY TRACT INFECTION' },
  { kind: 'code', value: 'AFTER EACH LOOSE STOOL', replacement: 'AELS' },
  { kind: 'code', value: 'FOR DIARRHEA', replacement: 'FDIA' },
  { kind: 'code', value: 'FOR MUSCLE SPASM', replacement: 'FMUS' },
  { kind: 'code', value: '(HOLD', replacement: '(H' },
  { kind: 'code', value: 'FOR LOOSE STOOL)', replacement: 'FLS)' },
  { kind: 'code', value: '(H FOR', replacement: '(H' },
  { kind: 'code', value: 'R/T', replacement: 'RELATED TO' },
  { kind: 'code', value: 'PLACE ON THE TONGUE AND ALLOW TO DISSOLVE' },
  { kind: 'code', value: 'FOR PAIN', replacement: 'FPAIN' },
  { kind: 'code', value: 'MGT', replacement: 'MANAGEMENT' },
  { kind: 'code', value: 'QD EVERY 3 DAY(S)', replacement: 'QDQ3D' },
  { kind: 'code', value: 'FOR SHORTNESS OF BREATH, WHEEZING', replacement: 'FSOBW' },
  { kind: 'code', value: '2.5 MG NEB', replacement: '1V NEB' },
  { kind: 'code', value: 'BILATERAL', replacement: 'BIL' },
  { kind: 'code', value: 'FOR A. FIB', replacement: 'FAFIB' },
  { kind: 'code', value: 'EVERY SHIFT', replacement: 'QS' },
  { kind: 'code', value: 'UNSUPERVISED SELF-ADMINISTRATION.', replacement: '(UNSUPERVISED SELF-ADMINISTRATION)' },
  { kind: 'code', value: 'FWHZ/ FSOB', replacement: 'FSOBW' },
  { kind: 'code', value: 'FWHZ OR FSOB', replacement: 'FSOBW' },
  { kind: 'code', value: 'FOR HYPERLIPIDEMIA', replacement: 'FHYL' },
  { kind: 'code', value: '2PKT', replacement: 'ADMINISTER 2 PACKETS' },
  { kind: 'code', value: '2 ML', replacement: '1V' },
  { kind: 'code', value: 'GIVE 50000 IU', replacement: '1C' },
  { kind: 'code', value: 'QD EVERY FRI', replacement: 'QDDAY5' },
  { kind: 'code', value: 'VIT', replacement: 'VITAMIN' },
  { kind: 'code', value: 'DEF', replacement: 'DEFICIENCY' },
  { kind: 'code', value: 'HX', replacement: 'HISTORY OF' },
  { kind: 'code', value: 'DAILY', replacement: 'QD' },
  { kind: 'code', value: '118 MILLILITER', replacement: '1E' },
  { kind: 'code', value: '1 SPRAY', replacement: '1SP' },
  { kind: 'code', value: 'APPLY 9.5 MG', replacement: '1PA' },
  { kind: 'code', value: 'MDD', replacement: 'MAJOR DEPRESSIVE DISORDER' },
  { kind: 'code', value: 'D/T', replacement: 'DUE TO' },
  { kind: 'code', value: 'CRCL', replacement: 'CREATININE CLEARANCE' },
  { kind: 'code', value: 'FSOB/ FWHZ', replacement: 'FSOBW' },
  { kind: 'sig', value: '2P PO Q4H PRN FSOBW' },
  { kind: 'code', value: 'FOR OAB', replacement: 'FOAB' },
  { kind: 'code', value: 'FOR WOUND HEALING', replacement: 'FWH' },
  { kind: 'code', value: '2PA', replacement: 'APPLY 2 PATCHES' },
  { kind: 'code', value: 'FOR WHEEZING, SOB', replacement: 'FSOBW' },
  { kind: 'code', value: 'FOR N/V', replacement: 'FNV' },
  { kind: 'code', value: 'FOR INSMONIA', replacement: 'FINS' },
  { kind: 'code', value: 'UTI PROPHYLAXSIS', replacement: 'UTIP' },
  { kind: 'code', value: 'ABD', replacement: 'ABDOMINAL' },
  { kind: 'code', value: 'FOR CAD', replacement: 'FCAD' },
  { kind: 'code', value: '1 ML', replacement: '1V' },
  { kind: 'code', value: '10000 UN', replacement: '1ML' },
  { kind: 'code', value: 'HOLD IS', replacement: 'HOLD IF' },
  { kind: 'code', value: '2T (650MG)', replacement: '2T650' },
  { kind: 'code', value: 'FWHZ AND FSOB', replacement: 'FSOBW' },
  { kind: 'code', value: 'ENTERALLY', replacement: 'ETUBE' },
  { kind: 'code', value: 'FOR T2DM', replacement: 'FDM2' },
  { kind: 'code', value: 'FOR DM 2', replacement: 'FDM2' },
  { kind: 'code', value: '2T (1000MG)', replacement: '2T1GM' },
  { kind: 'code', value: 'GIVE 0.8 MG', replacement: '2C (0.8MG)' },
  { kind: 'code', value: '1PA TO UPPER BODY; CHANGE Q3D', replacement: '1PA TRANSDERMALLY TO UPPER BODY FPAIN; CHANGE QDQ3D (72 HOURS)' },
  { kind: 'code', value: 'TAKE 1 TABLET (1 MG TOTAL)', replacement: '1T' },
  { kind: 'code', value: 'EVERY 2 (TWO) HOURS', replacement: 'Q2H' },
  { kind: 'code', value: 'TAKE 0.5 TABLETS (0.5 MG TOTAL)', replacement: '1/2T' },
  { kind: 'code', value: 'EVERY 6 (SIX) HOURS', replacement: 'Q6H' },
  { kind: 'code', value: ', NOT ELSEWHERE CLASSIFIED' },
  { kind: 'code', value: ', NOT ELSEWHERE CLASSIFIED (J90)' },
  { kind: 'code', value: 'FOR PNEUMONIA', replacement: 'FPNE' },
  { kind: 'code', value: 'GIVE 750 MG', replacement: '1T' },
  { kind: 'code', value: 'FOR TYPE 2 DIABETES MELLITUS', replacement: 'FDM2' },
  { kind: 'code', value: 'FOR HYPOTHYROIDISM, \u3164', replacement: 'FHYT' },
  { kind: 'code', value: 'TOPICALLY', replacement: 'TPCL' },
  { kind: 'code', value: 'ONE TIME A DAY:', replacement: 'QD:' },
  { kind: 'code', value: 'ONE TIME A DAY:APPLY', replacement: 'QD: APPLY' },
  { kind: 'code', value: 'GIVE 25 MCG', replacement: '1T' },
  { kind: 'code', value: 'FOR DRY EYE', replacement: 'FDE' },
  { kind: 'code', value: 'BY INHALATION', replacement: 'PO' },
  { kind: 'code', value: 'ANXIETY DO', replacement: 'ANXIETY DISORDER' },
  { kind: 'code', value: 'INJ 5000 UN', replacement: 'INJ 1ML' },
  { kind: 'code', value: '1 TIME ONLY', replacement: 'X1 ONLY' },
  { kind: 'code', value: 'GIVE 4 CAPSULE', replacement: '4C' },
  { kind: 'code', value: 'FOR INFECTION', replacement: 'FINF' },
  { kind: 'code', value: 'FOR MODERATE AND FSP', replacement: 'FMSP' },
  { kind: 'code', value: 'FOR NAUSE AND VOMITING', replacement: 'FNV' },
  { kind: 'code', value: 'QD QOD', replacement: 'QDQ2D' },
  { kind: 'code', value: 'GIVE 5 MG', replacement: '1T' },
  { kind: 'code', value: '1 INHALATION', replacement: '1P' },
  { kind: 'code', value: 'FOR DM TYPE 2', replacement: 'FDM2' },
  { kind: 'code', value: 'GIVE 650 MG', replacement: '2T650' },
  { kind: 'code', value: 'FOR DM II', replacement: 'FDM2' },
  { kind: 'code', value: 'EVERY 1 DAYS', replacement: 'QD' },
  { kind: 'code', value: 'FOR \u3164 ATRIAL FIBRILLATION', replacement: 'FAFIB' },
  { kind: 'code', value: 'INSERT 10 MG PR', replacement: '1RS' },
  { kind: 'code', value: 'FOR RHEUMATOID ARTHIRITIS', replacement: 'FRHE' },
  { kind: 'code', value: 'FOR INSOMNIA', replacement: 'FINS' },
  { kind: 'code', value: 'RINSE MOUTH AFTER USE', replacement: 'RMAU' },
  { kind: 'code', value: 'GIVE 1 TABLET', replacement: '1T' },
  { kind: 'code', value: 'NO MORE THAN 4,000MG IN A 24 HOUR PERIOD', replacement: 'NTE4' },
];

export function cloneDefaultExclusions(): SigExclusion[] {
  return DEFAULT_EXCLUSIONS.map(item => ({ ...item }));
}

const exclusionKey = (item: Pick<SigExclusion, 'kind' | 'value'>) =>
  `${item.kind}:${item.value.trim().toUpperCase().replace(/\s+/g, ' ')}`;

export function mergeDefaultExclusions(prefs: {
  exclusions?: readonly SigExclusion[];
  defaultExclusionsVersion?: number;
}): { exclusions: SigExclusion[]; seeded: boolean } {
  const existing = (prefs.exclusions ?? []).map(item => ({ ...item }));
  if ((prefs.defaultExclusionsVersion ?? 0) >= DEFAULT_EXCLUSIONS_VERSION) {
    return { exclusions: existing, seeded: false };
  }
  const seen = new Set(existing.map(exclusionKey));
  const merged = [...existing];
  for (const item of DEFAULT_EXCLUSIONS) {
    const key = exclusionKey(item);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push({ ...item });
    }
  }
  return { exclusions: merged, seeded: true };
}
