export type SigDayPart = 'morning' | 'afternoon' | 'evening' | 'bedtime';

export interface StructuredOralDose {
  quantity: number;
  unit: 'tablet' | 'capsule';
  time: SigDayPart;
}

export interface StructuredSigEvidence {
  instructionCount: number;
  relationship: 'single' | 'AND' | 'OR' | 'THEN' | 'ambiguous';
  oralDoses?: StructuredOralDose[];
}

const dayParts: Record<SigDayPart, { texts: RegExp; code: string }> = {
  morning: { texts: /^(?:(?:in|during) the |every |each )?morning$/i, code: '73775008' },
  afternoon: { texts: /^(?:(?:in|during) the |every |each )?afternoon$/i, code: '255213009' },
  evening: { texts: /^(?:(?:in|during) the |every |each )?evening$/i, code: '3157002' },
  bedtime: { texts: /^(?:at |every |each )?bedtime$/i, code: '21029003' },
};

export function sigDayPart(text?: string): SigDayPart | undefined {
  return (Object.keys(dayParts) as SigDayPart[]).find(part => dayParts[part].texts.test(text ?? ''));
}

const named = (node: Element, name: string) => node.localName.toLowerCase() === name.toLowerCase();
const children = (node: Element, name: string) => Array.from(node.children).filter(child => named(child, name));
const child = (node: Element, name: string) => children(node, name)[0];
const text = (node?: Element) => node && !node.children.length ? node.textContent?.trim() : undefined;

// A matched split must account for every clinical field in each component.
function containsOnly(node: Element, ...names: string[]): boolean {
  return Array.from(node.children).every(element => names.some(name => named(element, name)))
    && names.every(name => children(node, name).length <= 1);
}

function matchesCode(node: Element, expected: string, qualifier: string): boolean {
  const code = child(node, 'Code');
  const codeSystem = child(node, 'Qualifier');
  return containsOnly(node, 'Text', 'Code', 'Qualifier') && (!code && !codeSystem
    || Boolean(code && text(code) === expected && (!codeSystem || text(codeSystem) === qualifier)));
}

function readOralDose(instruction: Element): StructuredOralDose | undefined {
  if (!containsOnly(instruction, 'DoseAdministration', 'TimingAndDuration')) return;
  const dose = child(instruction, 'DoseAdministration');
  const timing = child(instruction, 'TimingAndDuration');
  if (!dose || !timing || !containsOnly(dose, 'DoseDeliveryMethod', 'Dosage', 'RouteOfAdministration')
      || !containsOnly(timing, 'Frequency', 'AdministrationTiming')) return;

  const method = child(dose, 'DoseDeliveryMethod');
  const dosage = child(dose, 'Dosage');
  const route = child(dose, 'RouteOfAdministration');
  const administration = child(timing, 'AdministrationTiming');
  const frequency = child(timing, 'Frequency');
  if (method && (!/^(?:take|give|administer)$/i.test(text(child(method, 'Text')) ?? '')
      || !matchesCode(method, /^take$/i.test(text(child(method, 'Text')) ?? '') ? '419652001' : '', '1'))) return;
  if (!dosage || !route || !administration || !containsOnly(dosage, 'DoseQuantity', 'DoseUnitOfMeasure')
      || !containsOnly(administration, 'AdministrationTimingEvent')) return;
  if (!/^(?:oral(?: route)?|orally|by mouth|po)$/i.test(text(child(route, 'Text')) ?? '')
      || !matchesCode(route, '26643006', '1')) return;

  if (frequency) {
    const units = child(frequency, 'FrequencyUnits');
    if (!containsOnly(frequency, 'FrequencyNumericValue', 'FrequencyUnits')
        || !/^1(?:\.0+)?$/.test(text(child(frequency, 'FrequencyNumericValue')) ?? '')
        || !units || !/^days?$/i.test(text(child(units, 'Text')) ?? '') || !matchesCode(units, '258703001', '1')) return;
  }

  const amount = text(child(dosage, 'DoseQuantity')) ?? '';
  const units = child(dosage, 'DoseUnitOfMeasure');
  const unitText = units && text(child(units, 'Text'));
  const unit = /^tablets?$/i.test(unitText ?? '') ? 'tablet' : /^capsules?$/i.test(unitText ?? '') ? 'capsule' : undefined;
  if (!/^\d{1,3}(?:\.\d{1,4})?$/.test(amount) || Number(amount) <= 0
      || !unit || !units || !matchesCode(units, unit === 'tablet' ? 'C48542' : 'C48480', '2')) return;

  const event = child(administration, 'AdministrationTimingEvent');
  const time = event && sigDayPart(text(child(event, 'Text')));
  if (event && time && matchesCode(event, dayParts[time].code, '1')) return { quantity: Number(amount), unit, time };
}

/** Use the boundaries emitted by StructuredSigType.WriteXml in the pinned SCRIPT assembly. */
export function readStructuredSig(medication: Element): StructuredSigEvidence | undefined {
  const sigs = children(medication, 'Sig');
  const relevant = sigs.flatMap(sig => Array.from(sig.children).filter(node =>
    named(node, 'Instruction') || named(node, 'MultipleInstructionModifier')));
  const instructionCount = relevant.filter(node => named(node, 'Instruction')).length;
  if (!relevant.length) return;
  if (sigs.length !== 1 || !instructionCount || relevant.length !== 2 * instructionCount - 1
      || relevant.some((node, position) => !named(node, position % 2 === 0 ? 'Instruction' : 'MultipleInstructionModifier'))) {
    return { instructionCount, relationship: 'ambiguous' };
  }
  if (instructionCount === 1) {
    return relevant[0].children.length ? { instructionCount, relationship: 'single' } : undefined;
  }
  const modifiers = relevant.filter((_, position) => position % 2).map(node => text(node)?.toUpperCase());
  const modifier = modifiers[0];
  if ((modifier !== 'AND' && modifier !== 'OR' && modifier !== 'THEN') || modifiers.some(value => value !== modifier)) {
    return { instructionCount, relationship: 'ambiguous' };
  }

  if (modifier === 'AND' && instructionCount === 2 && Array.from(sigs[0].children).every(node =>
    ['SigText', 'CodeSystem', 'Instruction', 'MultipleInstructionModifier'].some(name => named(node, name)))
    && children(sigs[0], 'SigText').length === 1 && text(child(sigs[0], 'SigText'))) {
    const doses = relevant.filter((_, position) => position % 2 === 0).map(readOralDose);
    if (doses.every((dose): dose is StructuredOralDose => Boolean(dose))) return { instructionCount, relationship: 'AND', oralDoses: doses };
  }
  return { instructionCount, relationship: modifier };
}
