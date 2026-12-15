export function newRx({ id = 'synthetic-msg-1', pon = 'DEMO-PON-1', directions = 'Give 1 tablet by mouth two times a day for example symptoms', sentTime = '2026-10-02T04:00:00Z', times = ['0900', '2100'], primaryDiagnosis }: { id?: string; pon?: string; directions?: string; sentTime?: string; times?: string[]; primaryDiagnosis?: string } = {}) {
  return `<Message TransactionVersion="20170715"><Header><From>DEMO-SENDER</From><To>DEMO-PHARMACY</To><MessageID>${id}</MessageID><SentTime>${sentTime}</SentTime><PrescriberOrderNumber>${pon}</PrescriberOrderNumber><Security><UsernameToken><Password>never-export-this</Password></UsernameToken></Security></Header><Body><NewRx><Facility><Identification><FacilityID>DEMO-SITE</FacilityID></Identification><FacilityName>Example &amp; Co</FacilityName></Facility><Patient><HumanPatient><Identification><MedicalRecordIdentificationNumberEHR>DEMO-RESIDENT</MedicalRecordIdentificationNumberEHR><SocialSecurity>never-use-this</SocialSecurity></Identification></HumanPatient></Patient><MedicationPrescribed><DrugDescription>Example 0.5 MG Tablet</DrugDescription><DrugCoded><ProductCode><Code>11111222233</Code><Qualifier>ND</Qualifier></ProductCode><Strength><StrengthValue>0.5</StrengthValue></Strength></DrugCoded><Sig><SigText>${directions}</SigText><Instruction><DoseAdministration><Dosage><DoseQuantity>1</DoseQuantity><DoseUnitOfMeasure><Text>tablet</Text></DoseUnitOfMeasure></Dosage><RouteOfAdministration><Text>oral route</Text></RouteOfAdministration></DoseAdministration><TimingAndDuration><Frequency><FrequencyNumericValue>2</FrequencyNumericValue><FrequencyUnits><Text>day</Text></FrequencyUnits></Frequency></TimingAndDuration><IndicationForUse><Indication><Text>Unspecified</Text></Indication></IndicationForUse></Instruction></Sig>${times.map(time => `<FacilitySpecificHoursOfAdministrationTiming><HoursOfAdministrationValue>${time}</HoursOfAdministrationValue></FacilitySpecificHoursOfAdministrationTiming>`).join('')}<OtherMedicationDate><OtherMedicationDate><DateTime>2026-10-02T13:00:00Z</DateTime></OtherMedicationDate><OtherMedicationDateQualifier>StartDate</OtherMedicationDateQualifier></OtherMedicationDate>${primaryDiagnosis === undefined ? '' : `<Diagnosis><Primary><Description>${escapeXml(primaryDiagnosis)}</Description></Primary><Secondary><Description>Constipation</Description></Secondary></Diagnosis>`}</MedicationPrescribed></NewRx></Body></Message>`;
}
export const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Synthetic equivalent of the live API's attribute-based export. Preserve XML
// attribute newlines as character references, as required by XML normalization.
export function attributeExport(records: { payload: string; type?: string; time?: string; channel?: string }[]) {
  const attr = (text: string) => escapeXml(text).replace(/\r/g, '&#13;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;');
  return `<export success="true">${records.map((record, index) => `<message source_name="${attr(record.channel ?? 'MessageBroker')}" time_stamp="${record.time ?? '2026-10-02 01:00:04.236'}" reference_id="parent-log" type="${record.type ?? 'Info'}" data="${attr(record.payload)}" message_id="synthetic-log-${index}" deleted="N" marked="N" resubmitted="N" is_resubmission="N"/>`).join('')}</export>`;
}
export function fourLogHar() {
  const xml = newRx();
  const fill = `<Message><Header><From>DEMO-PHARMACY</From><MessageID>synthetic-fill</MessageID><RelatesToMessageID>synthetic-msg-1</RelatesToMessageID><PrescriberOrderNumber>DEMO-PON-1</PrescriberOrderNumber></Header><Body><RxFill><MedicationDispensed><DrugDescription>Different dispensed brand</DrugDescription><Sig><SigText>Pharmacy directions</SigText></Sig></MedicationDispensed><MedicationPrescribed><DrugDescription>Example 0.5 MG Tablet</DrugDescription><Sig><SigText>Original directions</SigText></Sig></MedicationPrescribed></RxFill></Body></Message>`;
  const records = [
    { position: '101', channel: 'MessageBroker', type: 'Info', payload: `Raw incoming data: POST /ProcessMessage HTTP/1.1<br>\n${escapeXml(xml)}` },
    { position: '102', channel: 'MessageBroker', type: 'Info', payload: `Request Message: &lt;soap:Envelope&gt;&lt;SendMessage&gt;${escapeXml(escapeXml(xml))}&lt;/SendMessage&gt;&lt;/soap:Envelope&gt;` },
    { position: '103', channel: 'Paxit: Demo - FW Outbound', type: 'Message', payload: 'MSH|^~\\&amp;|FRAMEWORK|||||||RDE^O11<br>RXO|example' },
    { position: '104', channel: 'MessageBroker', type: 'Info', payload: escapeXml(fill) },
  ];
  const list = records.map(r => `addRowReverse({\nPosition: '${r.position}',\nDate: '2026/10/02',\nType: '${r.type}',\nChannel: '${r.channel}',\nMessageId: '20261002-${r.position}',\nRefMsgId: '20261002-100'\n});`).join('\n');
  return { log: { entries: [
    { request: { url: 'http://example.invalid/log_entries' }, response: { status: 200, content: { text: list } } },
    ...records.map(r => ({ request: { url: 'http://example.invalid/log_view_entry', postData: { params: [{ name: 'Position', value: r.position }, { name: 'Date', value: '2026/10/02' }] } }, response: { status: 200, content: { encoding: 'base64', text: btoa(JSON.stringify({ Message: r.payload, DisplayMode: 'Formatted', StartLineOffset: 0, CountOfLines: 1, TotalCountOfLines: 1 })) } } })),
  ] } };
}

export const structuredDirections = 'Give 1 tablet by mouth each morning and 2 tablets each afternoon.';

export function twoInstructionNewRx({
  directions = structuredDirections, modifier = 'AND', drug = 'Example 0.5 MG Tablet',
}: { directions?: string; modifier?: string; drug?: string } = {}) {
  function instruction(quantity: number, timing: string, code: string) {
    return '<Instruction><DoseAdministration><Dosage><DoseQuantity>' + quantity + '</DoseQuantity>'
      + '<DoseUnitOfMeasure><Code>C48542</Code><Qualifier>2</Qualifier><Text>tablet</Text></DoseUnitOfMeasure>'
      + '</Dosage><RouteOfAdministration><Code>26643006</Code><Qualifier>1</Qualifier><Text>oral route</Text></RouteOfAdministration>'
      + '</DoseAdministration><TimingAndDuration><Frequency><FrequencyNumericValue>1</FrequencyNumericValue>'
      + '<FrequencyUnits><Code>258703001</Code><Qualifier>1</Qualifier><Text>day</Text></FrequencyUnits></Frequency>'
      + '<AdministrationTiming><AdministrationTimingEvent><Code>' + code + '</Code><Qualifier>1</Qualifier><Text>' + timing
      + '</Text></AdministrationTimingEvent></AdministrationTiming></TimingAndDuration></Instruction>';
  }
  return newRx({ directions: escapeXml(directions) }).replace('Example 0.5 MG Tablet', escapeXml(drug)).replace(
    /<Instruction>.*<\/Instruction>/,
    instruction(1, 'During the morning', '73775008') + (modifier ? '<MultipleInstructionModifier>' + modifier + '</MultipleInstructionModifier>' : '')
      + instruction(2, 'During the afternoon', '255213009'),
  );
}
