import { describe, expect, it } from 'vitest';
import { parseScriptLog } from '../src/lib/iguana/payload';
import { clinicalMetadataStamp, formatIguanaDateForFramework } from '../src/lib/iguana/types';

const noopEmit = () => {};

describe('expanded Iguana NewRx structured field extraction', () => {
  it('extracts quantity, UOM, days supply, dates, refills, DAW, notes, prescriber, and facility location', () => {
    const xml = `<Message TransactionVersion="20170715">
      <Header>
        <From>DEMO-SENDER</From>
        <To>DEMO-PHARMACY</To>
        <MessageID>SYN-MSG-EXPANDED-1</MessageID>
        <SentTime>2026-12-01T14:00:00Z</SentTime>
        <PrescriberOrderNumber>SYN-PON-9001</PrescriberOrderNumber>
      </Header>
      <Body>
        <NewRx>
          <Facility><Identification><FacilityID>SYN-FAC</FacilityID></Identification></Facility>
          <Prescriber>
            <NonVeterinarian>
              <Identification><NPI>1234567890</NPI><DEANumber>AB1234563</DEANumber></Identification>
              <Name><FirstName>Jordan</FirstName><LastName>Lee</LastName></Name>
            </NonVeterinarian>
          </Prescriber>
          <Patient>
            <HumanPatient>
              <Identification><MedicalRecordIdentificationNumberEHR>SYN-PAT-1</MedicalRecordIdentificationNumberEHR></Identification>
              <PatientLocation><FacilityUnit>West</FacilityUnit><FacilityRoom>204</FacilityRoom><FacilityBed>B</FacilityBed></PatientLocation>
            </HumanPatient>
          </Patient>
          <MedicationPrescribed>
            <DrugDescription>SYNTHETIC TABLET 10 MG</DrugDescription>
            <Quantity><Value>30</Value><CodeListQualifier>38</CodeListQualifier><QuantityUnitOfMeasure><Text>Tablet</Text><Code>C48542</Code></QuantityUnitOfMeasure></Quantity>
            <DaysSupply>30</DaysSupply>
            <WrittenDate><Date>2026-12-01</Date></WrittenDate>
            <Substitutions>0</Substitutions>
            <NumberOfRefills>3</NumberOfRefills>
            <Note>Dispense in blister pack</Note>
            <RxFillIndicator>All_Fill_Statuses</RxFillIndicator>
            <ProhibitRenewalRequest>false</ProhibitRenewalRequest>
            <Sig><SigText>Give 1 tablet by mouth daily</SigText></Sig>
            <OtherMedicationDate><OtherMedicationDate><Date>2026-12-02</Date></OtherMedicationDate><OtherMedicationDateQualifier>StartDate</OtherMedicationDateQualifier></OtherMedicationDate>
            <OtherMedicationDate><OtherMedicationDate><Date>2026-12-31</Date></OtherMedicationDate><OtherMedicationDateQualifier>StopDate</OtherMedicationDateQualifier></OtherMedicationDate>
          </MedicationPrescribed>
        </NewRx>
      </Body>
    </Message>`;

    const events = parseScriptLog({ payload: xml, channel: 'MessageBroker' }, noopEmit);
    expect(events).toHaveLength(1);
    const meta = events[0].metadata;
    expect(meta.quantity).toBe('30');
    expect(meta.quantityUom).toBe('Tablet');
    expect(meta.daysSupply).toBe('30');
    expect(meta.writtenDate).toBe('2026-12-01');
    expect(meta.startDate).toBe('2026-12-02');
    expect(meta.stopDate).toBe('2026-12-31');
    expect(meta.refills).toBe('3');
    expect(meta.daw).toBe('0');
    expect(meta.notes).toBe('Dispense in blister pack');
    expect(meta.rxFillIndicator).toBe('All_Fill_Statuses');
    expect(meta.prohibitRenewalRequest).toBe('false');
    expect(meta.prescriberNpi).toBe('1234567890');
    expect(meta.prescriberDea).toBe('AB1234563');
    expect(meta.prescriberName).toBe('Jordan Lee');
    expect(meta.facilityUnit).toBe('West');
    expect(meta.facilityRoom).toBe('204');
    expect(meta.facilityBed).toBe('B');
    expect(clinicalMetadataStamp(meta)).toContain('30');
    expect(clinicalMetadataStamp(meta)).toContain('2026-12-31');
  });

  it('formats ISO dates to Framework MM/DD/YYYY without timezone drift', () => {
    expect(formatIguanaDateForFramework('2026-12-02')).toBe('12/02/2026');
    expect(formatIguanaDateForFramework('2026-10-02T00:00:00Z')).toBe('10/02/2026');
    expect(formatIguanaDateForFramework('invalid')).toBeUndefined();
    expect(formatIguanaDateForFramework(undefined)).toBeUndefined();
  });
});
