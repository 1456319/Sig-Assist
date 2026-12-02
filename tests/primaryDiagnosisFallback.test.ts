import { expect, it } from 'vitest';
import { translateClinicalSig } from '../src/lib/clinical/clinicalEngine';
import { parseScriptLog } from '../src/lib/iguana/payload';
import { newRx } from './iguanaFixtures';

const translate = (rawProse: string, primaryDiagnosisDescription?: string | null) => translateClinicalSig({
  id: 'SYN-PRIMARY-DIAGNOSIS', pon: 'SYN-PRIMARY-DIAGNOSIS', drugName: 'SYNTHETIC 10 MG TABLET',
  rawProse, primaryDiagnosisDescription, sourceFormat: 'ncpdp_xml',
});

it.each([
  'Take 1 tablet by mouth twice daily FPAIN',
  'Take 1 tablet by mouth daily (pain)',
  'Take 1 tablet by mouth twice daily to treat pain',
  'Take 1 tablet by mouth twice daily and give 2 tablets daily as needed for pain',
])('leaves an existing indication anywhere in the source alone: %s', raw => {
  const baseline = translate(raw);
  const result = translate(raw, 'Coronary artery disease');
  expect(result.primarySig).toBe(baseline.primarySig);
  expect(result.abnormalities.some(f => f.id === 'primary_diagnosis_added')).toBe(false);
});

it('allows a course duration without an indication and preserves an unfamiliar diagnosis qualifier', () => {
  const result = translate('Take 1 tablet by mouth twice daily for seven days', 'Example condition with sensory symptoms');
  expect(result.primarySig).toContain('X7D FOR EXAMPLE CONDITION WITH SENSORY SYMPTOMS');
  expect(result.abnormalities).toContainEqual(expect.objectContaining({ id: 'primary_diagnosis_added', trigger: 'Example condition with sensory symptoms' }));
});

it.each([null, '  ', 'Unspecified', 'I25.10', 'N/A'])('skips a missing or unusable description: %s', description => {
  expect(translate('Take 1 tablet by mouth twice daily', description).primarySig).toBe('1T PO BID');
});

it('requires the first medication primary description, independent of patient and secondary text', () => {
  const payload = newRx({ primaryDiagnosis: '' }).replace('<HumanPatient>', '<HumanPatient><Diagnosis><Primary><Description>Patient-only diagnosis</Description></Primary></Diagnosis>');
  const [event] = parseScriptLog({ payload }, () => {});
  expect(event.metadata.primaryDiagnosisDescription).toBeNull();
  expect(translate('Take 1 tablet by mouth twice daily', event.metadata.primaryDiagnosisDescription).primarySig).toBe('1T PO BID');
});
