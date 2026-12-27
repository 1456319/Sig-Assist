// TEMPORARY_INTENSIFIED_LOGGING_REMOVAL_PRIORITY_HIGH
// Remove/reduce after the E-Rx investigation. Opt-in, local clinical files.
import { mkdir, open, writeFile, stat, access } from 'node:fs/promises';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { normalizeWorkflowSnapshot, observationRoles } from './framework-desktop.mjs';
import { createPilotDeidentification } from './pilot-deidentification.mjs';

export const REMOVAL_PRIORITY = 'TEMPORARY_INTENSIFIED_LOGGING_REMOVAL_PRIORITY_HIGH';
export const CONTROL_IDS = new Set(('ERxQueueButton ERxGrid ERxPatientOrderGrid FolderGridControl DirectionsView paneRichEdit RxEntryViewControl RxEntryPrescription_QtyEdit RxEntryPrescription_DaysSupplyEdit RxEntryPrescription_ProfileOnly ProductSelectionView CompoundAutoSuggestEdit RxBatch MoveRxBatchUserControl PatientViewControl chkPatientProfileReviewed WorkQueueView PART_Editor PART_OkButton PART_YesButton PART_NoButton PART_Item PART_GridControl PART_Content PART_DockLayoutManager Name Value Display Title CloseButton CancelButton OrderSigTextBox LinkedSigTextBox ERxWorkQueueWizardView ERxWorkQueueDirectionsView PrescriptionTabDirectionsView ERxWorkQueueView RxEntryView ERxTriageManagerView PatientOrdersView FrameworkEcmPopup').split(' '));
const labels = new Set("sig|prescription sig|sig code|order sig|linked sig|directions|structured sig|preview sig|quantity|qty|days supply|days' supply|times/day|times per day|administration times|admin times|start date|delivery date|dispensed date|dispense date|effective date|expire date|status date|package type|profile only|cycle fill|unit dose|partial tablet|delivery id|rx batch|batch|product|drug|drug name|patient|patient id|facility|facility id|patient profile reviewed|allergies|no known allergies|allergy/adverse event information|refills|next|back|finish|cancel|ok|yes|no|save|continue saving|select compound/iv|search|accept|close|pon|prescriber order number".split('|'));
const codes = new Set(('screen.open customization.count dictionary.save connector.request connector.response connector.failed desktop.response feedback.save discrepancy.save browser.click browser.change browser.error browser.visibility browser.lifecycle browser.overflow checkpoint trace').split(' '));
const enums = {
  outcome: ['ok', 'failed', 'unavailable', 'unknown', 'changed', 'file_system', 'browser_cache', 'browser_database'],
  screen: ['queue', 'workbench', 'dictionary', 'rules', 'expansions', 'settings'],
  destinationEvidence: ['source_matched', 'page_only'],
  destinationPage: ['patient_selection', 'patient_orders', 'product_selection', 'generic_substitution', 'biosimilar_substitution', 'house_stock', 'directions'],
  operation: ['detect', 'process-request', 'inspect', 'target', 'send', 'entry-fields', 'fill', 'docutrack', 'observe'],
  metric: ['dictionary', 'rules', 'expansions'],
  layer: ['intake', 'clinical', 'packaging', 'assembly', 'storage', 'ui'],
  level: ['DEBUG', 'INFO', 'WARN', 'ERROR'],
  component: ['clinicalEngine', 'doseCalculator', 'frequencyEngine', 'paxitEngine', 'OrderQueueView', 'WorkbenchView', 'citrixStorage', 'sigDictionaryService', 'other'],
  checkpoint: ['order-opened', 'product-selected', 'sig-reviewed', 'fields-ready', 'saved', 'abandoned', 'problem-observed'],
  tag: ['button', 'input', 'select', 'textarea', 'a', 'other'],
  inputType: ['text', 'number', 'checkbox', 'radio', 'date', 'datetime-local', 'search', 'button', 'submit', 'other'],
  state: ['visible', 'hidden', 'pagehide', 'pageshow'],
  reason: ['AUTOMATIC_AUTH_UNAVAILABLE', 'ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'TIMEOUT_OR_STOPPED', 'INVALID_LOG_EXPORT', 'IGUANA_HTTP_401', 'IGUANA_HTTP_403', 'BRIDGE_UNREACHABLE', 'UNCLASSIFIED'],
  focusSeedStatus: ['seeded', 'outside_window', 'budget_expired', 'unavailable'],
  failureReason: ['HELPER_TIMEOUT', 'INVALID_OUTPUT', 'HELPER_PROCESS_EXIT', 'HELPER_STARTUP_FAILED', 'UNKNOWN_FAILURE'],
};
const numbers = new Set(('durationMs count beforeCount afterCount httpStatus port headers unreadable messageLength valueLength rawProseLength primarySigLength drugNameLength abnormalitiesCount splitPartsCount droppedWorkflow droppedTranslation recovered pendingCount nodeCount visitedCount errors elapsedMs limit rowCount columnCount scanOffset cacheReads prioritySeeds retryAfterMs').split(' '));
const booleans = new Set(('attempted uncertain verified checked isControlled isPaxitSolid requiresSplit hasPackagingNotice isApap hidden disabled writable hasFilter').split(' '));
const version = x => typeof x === 'string' && /^[0-9]+\.[0-9]+\.[0-9]+$/.test(x) ? x : 'unknown';
const fileCodes = ['EACCES', 'EPERM', 'ENOENT', 'ENOSPC', 'EIO', 'EROFS', 'ETIMEDOUT', 'ECONNRESET', 'ENOTCONN', 'EBUSY', 'DESTINATION_UNAVAILABLE'];
const token = x => typeof x === 'string' && /^[a-f0-9]{32}$/.test(x) ? x : undefined;
export function safeFields(raw = {}) {
  if (!raw || typeof raw !== 'object') raw = {};
  const out = {};
  for (const [k, values] of Object.entries(enums)) if (values.includes(raw[k])) out[k] = raw[k];
  for (const k of numbers) if (Number.isFinite(raw[k]) && raw[k] >= 0) out[k] = Math.min(1e12, Math.round(raw[k]));
  for (const k of booleans) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  if (Number.isFinite(raw.helperDurationMs) && raw.helperDurationMs >= 0) out.helperDurationMs = Math.min(60000, Math.round(raw.helperDurationMs));
  if (typeof raw.traceRef === 'string' && /^trace-[0-9]{1,8}$/.test(raw.traceRef)) out.traceRef = raw.traceRef;
  return out;
}
export function safeBrowserEvent(raw) {
  if (!raw || !codes.has(raw.code)) return null;
  const event = { code: raw.code, fields: safeFields(raw.fields) };
  if (token(raw.clientRef)) event.clientRef = raw.clientRef;
  if (typeof raw.at === 'string' && Number.isFinite(Date.parse(raw.at))) event.clientAt = new Date(raw.at).toISOString();
  if (Number.isFinite(raw.elapsedMs) && raw.elapsedMs >= 0) event.clientElapsedMs = Math.round(raw.elapsedMs);
  if (Number.isFinite(raw.timezoneOffset) && Math.abs(raw.timezoneOffset) <= 900) event.timezoneOffset = Math.round(raw.timezoneOffset);
  return event;
}
export function safeDesktop(raw) {
  const reason = ['SELECTION_REQUIRED', 'WINDOW_UNAVAILABLE', 'FRAMEWORK_NOT_RESPONDING', 'PASSIVE_PAUSED', 'OBSERVATION_FAILED', 'BUSY', 'OK'].includes(raw?.code) ? raw.code : 'OBSERVATION_FAILED';
  const result = { code: reason, ok: raw?.ok === true, partial: raw?.partial === true, ...safeFields(raw), controls: [] };
  if (typeof raw?.observedAt === 'string' && Number.isFinite(Date.parse(raw.observedAt))) result.observedAt = new Date(raw.observedAt).toISOString();
  for (const c of Array.isArray(raw?.controls) ? raw.controls.slice(0, 800) : []) {
    if (!token(c.token)) continue;
    const item = { token: c.token };
    if (token(c.parent)) item.parent = c.parent;
    for (const k of ['idToken', 'classToken', 'nameToken', 'valueToken']) if (token(c[k])) item[k] = c[k];
    if (CONTROL_IDS.has(c.automationId)) item.automationId = c.automationId;
    if (CONTROL_IDS.has(c.view)) item.view = c.view;
    if (labels.has(c.label)) item.label = c.label;
    for (const k of ['x', 'y', 'width', 'height']) if (Number.isFinite(c[k]) && Math.abs(c[k]) < 100000 && (['x', 'y'].includes(k) || c[k] >= 0)) item[k] = Math.round(c[k]);
    if (Array.isArray(c.patterns)) item.patterns = c.patterns.filter(p => Number.isInteger(p) && p >= 10000 && p < 10100).slice(0, 30);
    if (typeof c.type === 'string' && /^ControlType\.(Button|Calendar|CheckBox|ComboBox|Edit|Hyperlink|Image|ListItem|List|Menu|MenuBar|MenuItem|ProgressBar|RadioButton|ScrollBar|Slider|Spinner|StatusBar|Tab|TabItem|Text|ToolBar|ToolTip|Tree|TreeItem|Custom|Group|Thumb|DataGrid|DataItem|Document|SplitButton|Window|Pane|Header|HeaderItem|Table|TitleBar|Separator)$/.test(c.type)) item.type = c.type;
    if (['known-view', 'winforms', 'wpf', 'other'].includes(c.family)) item.family = c.family;
    for (const k of ['enabled', 'offscreen', 'focused', 'writable', 'selected', 'hasValue', 'valueReadable']) if (typeof c[k] === 'boolean') item[k] = c[k];
    for (const k of ['depth', 'valueLength', 'nameLength', 'toggle', 'rows', 'columns', 'patternCount']) if (Number.isFinite(c[k]) && c[k] >= 0) item[k] = Math.min(1e9, Math.round(c[k]));
    result.controls.push(item);
  }
  return result;
}

// Each rotated stream is already ordered. Merge one row from each stream
// at a time so long sessions can be bundled without loading them into memory.
async function* journalRows(files) {
  for (const file of files) {
    if (file.bytes === 0) continue;
    const stream = createReadStream(file.filename, { end: file.bytes - 1 });
    const reader = createInterface({ input: stream, crlfDelay: Infinity });
    try {
      for await (const line of reader) if (line) yield { line, seq: JSON.parse(line).seq };
    } finally { reader.close(); stream.destroy(); }
  }
}

export async function* deidentifiedBundleRows(files) {
  const workflow = journalRows(files.filter(file => path.basename(file.filename).startsWith('workflow-')));
  const translation = journalRows(files.filter(file => path.basename(file.filename).startsWith('translation-')));
  try {
    let nextWorkflow = await workflow.next(), nextTranslation = await translation.next();
    while (!nextWorkflow.done || !nextTranslation.done) {
      if (nextTranslation.done || !nextWorkflow.done && nextWorkflow.value.seq < nextTranslation.value.seq) {
        yield nextWorkflow.value.line + '\n'; nextWorkflow = await workflow.next();
      } else {
        yield nextTranslation.value.line + '\n'; nextTranslation = await translation.next();
      }
    }
  } finally {
    await workflow.return();
    await translation.return();
  }
}

export function createPilotJournal({ baseDir, baseDirs = baseDir ? [baseDir] : [], rotateBytes = 2 * 1024 * 1024, now = Date.now, monotonic = () => performance.now(), sync = true } = {}) {
  let session, deidentification, chain = Promise.resolve(), key, previous = new Map(), fileErrorCode; const unsynced = new Set();
  const serialize = fn => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };
  const status = () => session ? { ok: true, deidentifiedAvailable: true, marker: REMOVAL_PRIORITY, configured: baseDirs.length > 0, ...Object.fromEntries(Object.entries(session).filter(([k]) => !['streams', 'batches', 'files', 'startedTick', 'browserDrops'].includes(k))), ...(fileErrorCode ? { fileErrorCode } : {}) } : { ok: true, deidentifiedAvailable: true, marker: REMOVAL_PRIORITY, active: false, configured: baseDirs.length > 0, ...(fileErrorCode ? { fileError: true, fileErrorCode } : {}) };
  const pseudonym = value => key && typeof value === 'string' && value ? createHmac('sha256', key).update(value).digest('hex').slice(0, 32) : undefined;
  const makeProjection = () => createPilotDeidentification({ orderKeyForPon: pseudonym, roles: observationRoles });
  const exportMetadata = () => deidentification ? deidentification.manifest(status()) : { ...status(), directory: undefined };
  const clearLinkage = () => { key = undefined; previous.clear(); if (deidentification) deidentification = makeProjection(); };
  async function recordingFiles() {
    const files = [];
    for (const name of session.files) { const filename = path.join(session.directory, name); files.push({ filename, bytes: (await stat(filename)).size }); }
    return files;
  }
  async function manifest() {
    await writeFile(path.join(session.directory, 'manifest.json'), JSON.stringify({ ...exportMetadata(), files: session.files }, null, 2), { mode: 0o600 });
  }
  async function append(stream, code, fields, flush = true) {
    if (!session?.active) { if (session) session[stream === 'workflow' ? 'droppedWorkflow' : 'droppedTranslation']++; return false; }
    const elapsedMs = Math.max(0, Math.round(monotonic() - session.startedTick));
    const state = session.streams[stream];
    const seq = ++session.seq;
    const record = deidentification
      ? { seq, elapsedSeconds: Math.floor(elapsedMs / 1000), stream, code, ...deidentification.record(code, fields) }
      : { marker: REMOVAL_PRIORITY, sessionId: session.sessionId, seq, at: new Date(now()).toISOString(), elapsedMs, timezoneOffset: new Date(now()).getTimezoneOffset(), stream, code, ...fields };
    const bytes = Buffer.from(JSON.stringify(record) + '\n');
    if (state.partBytes && state.partBytes + bytes.length > rotateBytes) { state.part++; state.partBytes = 0; }
    const name = `${stream}-${String(state.part).padStart(4, '0')}.jsonl`;
    const handle = await open(path.join(session.directory, name), 'a', 0o600);
    try { await handle.writeFile(bytes); if (sync && flush) await handle.sync(); else if (sync) unsynced.add(path.join(session.directory, name)); } finally { await handle.close(); }
    if (!session.files.includes(name)) session.files.push(name);
    state.partBytes += bytes.length; session[stream === 'workflow' ? 'workflowEvents' : 'translationEvents']++;
    return true;
  }
  async function guarded(fn) {
    try { return await fn(); }
    catch (error) {
      if (typeof error?.code !== 'string') throw new Error('Invalid or unavailable pilot logging operation. Existing files were preserved.');
      fileErrorCode = fileCodes.includes(error.code) ? error.code : 'FILE_IO_ERROR';
      if (session) { session.active = false; session.stopReason = 'FILE_WRITE_FAILED'; session.fileError = true; clearLinkage(); }
      throw new Error('Pilot journal could not write its local files. Existing files were preserved.');
    }
  }
  return {
    status, pseudonym, observationKey: () => key?.toString('hex'),
    start: body => serialize(() => guarded(async () => {
      if (session?.active) return { ...status(), created: false };
      const sessionId = randomUUID(); const startedMs = now();
      if (!baseDirs.length) throw new Error('No recording destination configured.');
      const deidentified = body?.recordingMode === 'deidentified';
      const name = deidentified ? `deidentified-${sessionId}` : `${new Date(startedMs).toISOString().replace(/[:.]/g, '-')}-${sessionId}`;
      let directory;
      for (const root of baseDirs) {
        // An unavailable UNC/mapped root never redirects recording to AppData or TEMP.
        // Probe only existing roots; create only this session's child directory.
        try {
          let timer; try { await Promise.race([access(root), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Root unavailable')), 6000); })]); } finally { clearTimeout(timer); }
          const candidate = path.join(root, name); await mkdir(candidate, { mode: 0o700 }); directory = candidate; break;
        } catch { /* Try only the explicitly configured alternative root. */ }
      }
      if (!directory) throw Object.assign(new Error('Configured recording destinations are unavailable.'), { code: 'DESTINATION_UNAVAILABLE' });
      deidentification = deidentified ? makeProjection() : undefined;
      key = randomBytes(32); previous = new Map(); unsynced.clear(); fileErrorCode = undefined;
      session = { sessionId, directory, active: true, startedMs, startedTick: monotonic(), startedAt: new Date(startedMs).toISOString(), appVersion: version(body?.appVersion), observeDesktop: body?.observeDesktop !== false, automaticObservation: body?.observeDesktop !== false, recordingMode: deidentified ? 'deidentified' : 'private', rawClinicalText: !deidentified && body?.observeDesktop !== false, seq: 0, workflowEvents: 0, translationEvents: 0, droppedWorkflow: 0, droppedTranslation: 0, browserDroppedWorkflow: 0, browserDroppedTranslation: 0, browserDrops: new Map(), fileError: false, batches: new Set(), files: [], streams: { workflow: { part: 1, partBytes: 0 }, translation: { part: 1, partBytes: 0 } } };
      for (const field of ['appBuildId', 'bridgeBuildId', 'desktopBuildId']) if (/^[a-f0-9]{64}$/.test(body?.[field] || '')) session[field] = body[field];
      await append('workflow', 'session.start', { appVersion: session.appVersion, nodeVersion: process.version, platform: process.platform, arch: process.arch, observeDesktop: session.observeDesktop }); await manifest(); return { ...status(), created: true };
    })),
    record: (code, fields = {}, expectedSession = session?.sessionId) => serialize(() => guarded(async () => {
      if (!session?.active || session.sessionId !== expectedSession) return;
      if (!['connector.begin', 'connector.end', 'connector.failed', 'desktop.begin', 'desktop.end', 'desktop.failed', 'checkpoint', 'recorder.heartbeat'].includes(code)) return;
      await append('workflow', code, { fields: safeFields(fields), ...(token(fields.orderRef) ? { orderRef: fields.orderRef } : {}) });
    })),
    ingest: body => serialize(() => guarded(async () => {
      if (!session || body?.sessionId !== session.sessionId) throw new Error('Pilot session changed. Refresh recording status.');
      if (typeof body.batchId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(body.batchId) || !Array.isArray(body.events) || body.events.length > 250) throw new Error('Invalid pilot event batch.');
      if (session.batches.has(body.batchId)) return { ...status(), duplicate: true };
      if (!session.active) throw new Error('Pilot recording stopped. Pending events were not saved to this session.');
      for (const event of body.events.map(safeBrowserEvent).filter(Boolean)) {
        await append(event.code === 'trace' ? 'translation' : 'workflow', 'browser.' + event.code, event, false);
        if (event.code === 'browser.overflow') {
          const ref = event.clientRef || 'legacy'; const previous = session.browserDrops.get(ref) || { workflow: 0, translation: 0 };
          session.browserDrops.set(ref, { workflow: Math.max(previous.workflow, event.fields.droppedWorkflow || 0), translation: Math.max(previous.translation, event.fields.droppedTranslation || 0) });
          session.browserDroppedWorkflow = [...session.browserDrops.values()].reduce((sum, item) => sum + item.workflow, 0);
          session.browserDroppedTranslation = [...session.browserDrops.values()].reduce((sum, item) => sum + item.translation, 0);
        }
      }
      for (const filename of unsynced) { const handle = await open(filename, 'r+'); try { await handle.sync(); } finally { await handle.close(); } }
      unsynced.clear();
      session.batches.add(body.batchId);
      await manifest(); return status();
    })),
    orderEvents: body => serialize(() => guarded(async () => {
      if (!session?.active || !deidentification || body?.sessionId !== session.sessionId) throw new Error('De-identified session changed.');
      if (!Array.isArray(body.events) || body.events.length > 250) throw new Error('Invalid order events.');
      for (const raw of body.events) {
        const order = deidentification.orderEvent(raw);
        if (order) await append('workflow', 'erx.stage', { order });
      }
      if (Number.isSafeInteger(body.dropped) && body.dropped > 0) {
        const count = Math.min(body.dropped, 100000);
        session.orderEventDrops = (session.orderEventDrops || 0) + count;
        await append('workflow', 'erx.stage_gap', { fields: safeFields({ count }) });
      }
      await manifest();
      return status();
    })),
    workflow: (raw, expectedSessionId) => serialize(() => guarded(async () => {
      if (!session?.active || !session.observeDesktop || session.sessionId !== expectedSessionId) return false;
      const kinds = new Set(['order_visible', 'order_changed', 'view_changed', 'fields_changed', 'queue_scope_changed', 'button_invoked', 'modal_transition', 'identity_unavailable', 'identity_restored', 'observation_unavailable', 'observation_gap']);
      if (!kinds.has(raw?.kind) || !Number.isSafeInteger(raw.id) || raw.id < 1) return false;
      let observation;
      if (raw.kind === 'observation_gap') {
        if (!Number.isSafeInteger(raw.dropped) || raw.dropped < 1) return false;
        observation = { dropped: raw.dropped, evidence: 'queue_overflow' };
        session.observationDropped = (session.observationDropped || 0) + raw.dropped;
      } else if (raw.kind === 'button_invoked') {
        const allowed = new Set(['BackButton', 'NextButton', 'CancelButton', 'PreviewSigButton', 'PreviewLinkedSigButton', 'AddSplitButton', 'RemoveSplitButton', 'NewBatchButton', 'EditButton', 'AppendDefaultButton', 'save', 'done', 'save and close', 'process request', 'refuse request', 'preview sig', 'quit', 'cancel', 'next', 'back', 'button']);
        observation = { control: allowed.has(raw.control) ? raw.control : 'button', evidence: 'invoke_event', candidatePon: typeof raw.candidatePon === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,99}$/.test(raw.candidatePon) ? raw.candidatePon : null, association: 'preceding_observation_only' };
      } else if (raw.kind === 'modal_transition') {
        observation = { phase: raw.phase === 'open' || raw.phase === 'close' ? raw.phase : 'unknown', category: 'unknown', evidence: 'owned_lifecycle', association: 'unpaired' };
      } else if (raw.kind === 'observation_unavailable') observation = {
        ...normalizeWorkflowSnapshot({ ok: false, code: raw.code, preview: raw.preview, previewChanged: raw.previewChanged, readPhase: raw.readPhase, limitedReason: raw.limitedReason, visitedCount: raw.visitedCount, elapsedMs: raw.elapsedMs }), evidence: 'read_attempt',
      };
      else {
        observation = normalizeWorkflowSnapshot(raw);
        if (!observation.ok) return false;
        observation.evidence = 'visible_fields';
      }
      if (deidentification) for (const field of ['changed', 'removed']) if (Array.isArray(raw[field])) {
        observation[field] = [...new Set(raw[field].filter(role => observationRoles.has(role)))];
      }
      if (Number.isFinite(raw.readDurationMs) && raw.readDurationMs >= 0) observation.readDurationMs = Math.min(60000, Math.round(raw.readDurationMs));
      const saved = await append('translation', 'framework.observation', { observation: { ...observation, id: raw.id, kind: raw.kind, outcome: 'unverified', observedAt: /^\d{4}-\d\d-\d\dT[0-9:.]+Z$/.test(raw.observedAt || '') ? raw.observedAt : new Date(now()).toISOString() } });
      const hasFields = Object.values(observation.fields || {}).some(value => value.trim());
      const hasPreview = observation.preview?.code === 'OK';
      if (raw.kind !== 'button_invoked' && raw.kind !== 'modal_transition' && raw.kind !== 'observation_gap') session.desktopCode = raw.kind === 'observation_unavailable' ? observation.code : hasFields ? 'OBSERVING' : observation.pon ? 'IDENTITY_ONLY' : 'VIEW_ONLY';
      session.observationEvents = (session.observationEvents || 0) + (saved ? 1 : 0);
      if (saved) {
        if (hasFields) session.fieldSnapshots = (session.fieldSnapshots || 0) + 1;
        else if (observation.ok && !hasPreview) session.screenOnlySnapshots = (session.screenOnlySnapshots || 0) + 1;
        if (hasPreview && observation.previewChanged) session.previewSnapshots = (session.previewSnapshots || 0) + 1;
        if (raw.kind === 'button_invoked') session.buttonEvents = (session.buttonEvents || 0) + 1;
        if (raw.kind === 'observation_unavailable') session.failedObservationReads = (session.failedObservationReads || 0) + 1;
      }
      await manifest(); return saved;
    })),
    desktop: (raw, expectedSessionId) => serialize(() => guarded(async () => {
      if (!session?.active || expectedSessionId && session.sessionId !== expectedSessionId) return;
      const snapshot = safeDesktop(raw); const next = new Map(snapshot.controls.map(c => [c.token, c]));
      const changed = snapshot.controls.filter(c => JSON.stringify(previous.get(c.token)) !== JSON.stringify(c));
      const removed = !snapshot.ok || snapshot.partial ? [] : [...previous.keys()].filter(k => !next.has(k));
      const { controls, ...summary } = snapshot;
      await append('workflow', 'desktop.snapshot', { summary, changed, removed, unchanged: controls.length - changed.length });
      if (snapshot.ok) previous = snapshot.partial ? new Map([...previous, ...next]) : next;
      session.desktopCode = snapshot.code; session.desktopPartial = snapshot.partial; await manifest();
    })),
    stop: (reason = 'TECHNICIAN_STOPPED') => serialize(() => guarded(async () => {
      if (session?.active) {
        await append('workflow', 'session.stop', { reason: reason === 'CONNECTOR_CLOSED' ? reason : 'TECHNICIAN_STOPPED' });
        session.active = false; session.stoppedAt = new Date(now()).toISOString(); session.stopReason = reason === 'CONNECTOR_CLOSED' ? reason : 'TECHNICIAN_STOPPED'; clearLinkage(); await manifest();
      }
      return status();
    })),
    saveBundle: () => serialize(() => guarded(async () => {
      if (!session) throw new Error('No pilot recording exists.');
      const name = deidentification ? `SIG-ASSIST-DEIDENTIFIED-${randomUUID()}.jsonl` : `TEMPORARY-INTENSIFIED-review-${randomUUID()}.jsonl`;
      const file = await open(path.join(session.directory, name), 'wx', 0o600);
      try {
        await file.writeFile(JSON.stringify({ code: 'session.manifest', ...exportMetadata() }) + '\n');
        if (deidentification) {
          for await (const row of deidentifiedBundleRows(await recordingFiles())) await file.writeFile(row);
        } else {
          for (const part of session.files) for await (const chunk of createReadStream(path.join(session.directory, part))) await file.writeFile(chunk);
        }
        if (sync) await file.sync();
      } finally { await file.close(); }
      session.bundleFile = name; await manifest(); return status();
    })),
    export: () => serialize(async () => {
      if (!session) throw new Error('No pilot recording exists in this connector session.');
      // Snapshot only acknowledged files; export has no key, directory, source text or raw exceptions.
      const metadata = exportMetadata();
      return { metadata, files: await recordingFiles() };
    }),
  };
}
