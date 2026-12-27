// The aliases have no derivation from patient or order data. Keep linkage in
// connector memory and write only the fixed workflow schema to disk.
import { randomInt, randomUUID } from 'node:crypto';

const givenNames = 'Ada Aiden Amara Amir Anika Ari Avery Briana Caleb Carmen Cecilia Colin Cora Dalia Daniel Devon Elias Elena Elsie Eric Farah Felix Fiona Gabriel Grace Hana Hugo Iris Isaac Jade Jamie Javier Jonah Julian Kai Keira Leah Leo Lina Luca Mara Maya Miles Mina Naomi Nina Nora Omar Priya Quinn Rafael Ren Rosa Rowan Samira Sienna Sofia Tara Theo Vera Wyatt Yara Zara'.split(' ');
const familyNames = 'Abbott Alvarez Anders Bennett Brooks Burke Campos Carter Chen Clarke Costa Dalton Das Diaz Dunn Elliott Evans Flores Foster Garcia Grant Gray Green Hall Hart Hassan Hayes Hill Huerta Ito James Jordan Kane Khan Kim Lane Lee Lin Lopez Malik Martin Mason Meyers Moreno Musa Nair Owens Park Patel Price Reed Rivera Ross Ruiz Salas Silva Singh Stone Torres Tran Voss Ward Wells Wu Young'.split(' ');
const nameCount = givenNames.length * familyNames.length;
const identityLimit = 8192;
const stages = new Set(['intake_added', 'intake_revised', 'intake_held', 'cancel_notice', 'queue_selected', 'draft_edited', 'sig_reviewed', 'review_cleared', 'sig_copied', 'sig_transferred']);
const draftOrigins = new Set(['technician_edit', 'app_reset', 'app_default']);
const transferOutcomes = new Set(['read_back_matched', 'invoked_unverified']);

function identityMap(prefix, makeDetails = () => ({})) {
  const values = new Map();
  return key => {
    if (!key) return undefined;
    if (values.has(key)) return values.get(key);
    if (values.size >= identityLimit) return undefined;
    const alias = { id: prefix + randomUUID(), ...makeDetails() };
    values.set(key, alias);
    return alias;
  };
}

function reference(value) {
  return typeof value === 'string' && value.trim().length && value.length <= 256 ? value.trim() : undefined;
}

function knownIdentity(value) {
  const text = reference(value);
  return text && !/^(?:unknown|unavailable|n\/?a|none|null|-)$/i.test(text) ? text : undefined;
}

function compact(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}

const metadataKeys = ['outcome', 'screen', 'operation', 'metric', 'layer', 'level', 'component', 'checkpoint', 'tag', 'inputType',
  'state', 'reason', 'focusSeedStatus', 'failureReason', 'httpStatus', 'count', 'beforeCount', 'afterCount', 'droppedWorkflow',
  'droppedTranslation', 'retryAfterMs', 'attempted', 'verified', 'uncertain', 'destinationPage', 'destinationEvidence', 'checked', 'hasFilter'];
const observationKeys = ['id', 'kind', 'code', 'ok', 'view', 'sigMode', 'previewChanged', 'previewBlocked', 'readPhase', 'retryAfterMs',
  'control', 'dropped', 'evidence', 'outcome', 'association', 'workQueueFolder', 'workQueueMessageType', 'wizardNavigationBlocked',
  'wizardButtonInversion', 'limitedReason', 'visitedCount', 'elapsedMs', 'phase', 'category'];
const manifestKeys = ['active', 'appVersion', 'appBuildId', 'bridgeBuildId', 'desktopBuildId', 'observeDesktop', 'workflowEvents',
  'translationEvents', 'observationEvents', 'observationDropped', 'fieldSnapshots', 'previewSnapshots', 'buttonEvents',
  'screenOnlySnapshots', 'failedObservationReads', 'browserDroppedWorkflow', 'browserDroppedTranslation', 'droppedWorkflow',
  'droppedTranslation', 'orderEventDrops', 'fileError', 'fileErrorCode', 'stopReason'];

const pick = (object, keys) => compact(Object.fromEntries(keys.map(key => [key, object?.[key]])));
const roundedDuration = value => Number.isFinite(value) && value >= 0 ? Math.round(value / 100) * 100 : undefined;

export function createPilotDeidentification({ orderKeyForPon, roles }) {
  // Draw from the shuffled combination pool without ever assigning the same
  // displayed name twice in this session.
  const unused = Array.from({ length: nameCount }, (_, index) => index);
  const patient = identityMap('patient-', () => {
    if (!unused.length) return { nameStatus: 'pool_exhausted' };
    const index = randomInt(unused.length);
    const nameIndex = unused[index];
    unused[index] = unused[unused.length - 1]; unused.pop();
    return { name: givenNames[Math.floor(nameIndex / familyNames.length)] + ' ' + familyNames[nameIndex % familyNames.length] + ' (DEIDENTIFIED)' };
  });
  const order = identityMap('order-');
  const ponGroup = identityMap('pon-');
  const trace = identityMap('trace-');

  return {
    // Cue only: some facilities reuse a PON. Never infer a patient or a
    // verified order from this group.
    ponRef: value => ponGroup(orderKeyForPon(reference(value)))?.id,
    orderEvent(raw) {
      if (!stages.has(raw?.stage)) return undefined;
      const facility = knownIdentity(raw.facility), patientRef = knownIdentity(raw.patientRef), pon = knownIdentity(raw.pon);
      const resident = facility && patientRef ? patient(JSON.stringify([facility, patientRef])) : undefined;
      const rx = facility && patientRef && pon ? order(JSON.stringify([facility, patientRef, pon])) : undefined;
      return compact({ stage: raw.stage, patient: resident, orderRef: rx?.id,
        ponGroup: ponGroup(orderKeyForPon(pon))?.id,
        revision: Number.isSafeInteger(raw.revision) && raw.revision > 0 && raw.revision <= 1000000 ? raw.revision : undefined,
        split: typeof raw.split === 'boolean' ? raw.split : undefined,
        // Decision-journal slice 1: allowlisted enum/ordinal only. Unknown
        // origins/outcomes and out-of-range ordinals are dropped, never
        // coerced, so a future caller cannot smuggle free text to disk.
        partOrdinal: Number.isSafeInteger(raw.partOrdinal) && raw.partOrdinal > 0 && raw.partOrdinal <= 1000 ? raw.partOrdinal : undefined,
        origin: draftOrigins.has(raw.origin) ? raw.origin : undefined,
        outcome: transferOutcomes.has(raw.outcome) ? raw.outcome : undefined });
    },
    manifest(status) {
      return { format: 'sig-assist-deidentified-workflow', schemaVersion: 1, recordingMode: 'deidentified',
        rawClinicalText: false, ...pick(status, manifestKeys) };
    },
    // Fields entering this projection have already been validated by the
    // journal's allowlists and native snapshot normalizer.
    record(code, data) {
      if (code === 'erx.stage') return { order: data.order };
      if (code === 'framework.observation') {
        const o = data.observation;
        return { observation: compact({ ...pick(o, observationKeys),
          ponGroup: ponGroup(orderKeyForPon(reference(o.pon ?? o.candidatePon)))?.id,
          wizardButtons: o.view === 'work_queue' || o.view === 'directions'
            ? pick(o.fields, ['backButtonText', 'nextButtonText', 'cancelButtonText', 'backButtonEnabled', 'nextButtonEnabled', 'cancelButtonEnabled'])
            : undefined,
          present: Object.keys(o.fields ?? {}).filter(role => roles.has(role) && !!o.fields[role]?.trim()),
          unavailable: o.unavailable,
          unavailableReasons: o.unavailableReasons,
          changed: o.changed,
          removed: o.removed,
          preview: o.preview ? pick(o.preview, ['code', 'association', 'evidence']) : undefined,
          readDurationMs: roundedDuration(o.readDurationMs),
        }) };
      }
      if (code === 'desktop.snapshot') return { summary: pick(data.summary, ['code', 'ok', 'partial', 'focusSeedStatus', 'failureReason']),
        changedControls: data.changed.length, removedControls: data.removed.length, unchangedControls: data.unchanged };
      if (code === 'session.stop') return { reason: data.reason };
      return compact({
        fields: data.fields ? compact({ ...pick(data.fields, metadataKeys), durationMs: roundedDuration(data.fields.durationMs),
          traceRef: data.fields.traceRef && data.clientRef ? trace(JSON.stringify([data.clientRef, data.fields.traceRef]))?.id : undefined,
        }) : undefined,
        ponGroup: ponGroup(data.orderRef)?.id,
      });
    },
  };
}
