import { extractErxContext, queueRecheckDetails } from './framework-erx-context.mjs';
import { execFile } from 'node:child_process';
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sourcePaths = [path.join(here, 'FrameworkDesktop.cs'), path.join(here, '../windows/FrameworkDesktop.cs')];
async function sourceFile() {
  for (const filename of sourcePaths) { try { return { filename, source: await readFile(filename) }; } catch { /* try source checkout */ } }
  throw new Error('FrameworkDesktop.cs is missing. Extract the complete Sig-Assist ZIP.');
}
const loadedDesktopBuildId = (async () => {
  try {
    const { source } = await sourceFile();
    return createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).update(source).digest('hex');
  } catch { return 'unavailable'; }
})();
export async function desktopBuildId() { return loadedDesktopBuildId; }
// Read-only advancement fingerprint: do not compile or launch a helper during
// health/preflight. A missing or replaced artifact must not grant write access.
let pinnedHelperId;
export function createHelperArtifactPin() {
  let pinned;
  return digest => {
    if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/i.test(digest)) return null;
    if (pinned === undefined) pinned = digest;
    return digest === pinned ? pinned : null;
  };
}
const pinArtifact = createHelperArtifactPin();
export async function advancementHelperId() {
  if (process.platform !== 'win32') return null;
  try {
    const { source } = await sourceFile();
    const freshBuildId = createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).update(source).digest('hex');
    if (freshBuildId !== await desktopBuildId()) return null;
    const root = process.env.LOCALAPPDATA || process.env.TEMP;
    if (!root) return null;
    const hash = createHash('sha256').update(source).digest('hex').slice(0, 20);
    const exe = path.join(root, 'Sig-Assist', 'desktop', hash, 'SigAssist.FrameworkDesktop.exe');
    const digest = createHash('sha256').update(await readFile(exe)).digest('hex');
    const verified = pinArtifact(digest);
    if (verified) pinnedHelperId = verified;
    return verified;
  } catch { return null; }
}
const failureReasons = new Set(['HELPER_TIMEOUT', 'INVALID_OUTPUT', 'HELPER_PROCESS_EXIT', 'HELPER_STARTUP_FAILED', 'UNKNOWN_FAILURE']);
function helperDuration(value) { return Number.isFinite(value) && value >= 0 ? Math.min(60000, Math.round(value)) : undefined; }
function helperFailure(message, failureReason, helperDurationMs) {
  const error = new Error(message);
  error.failureReason = failureReasons.has(failureReason) ? failureReason : 'UNKNOWN_FAILURE';
  const duration = helperDuration(helperDurationMs);
  if (duration !== undefined) error.helperDurationMs = duration;
  return error;
}
export function executeDesktopHelper(file, args, input, timeout = 20000) {
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) {
        // Classify process metadata at its origin, never exception prose. A
        // maxBuffer termination is invalid output rather than a helper timeout.
        const reason = error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'INVALID_OUTPUT'
          : error.killed ? 'HELPER_TIMEOUT'
          : typeof error.code === 'number' || error.signal ? 'HELPER_PROCESS_EXIT'
          : ['ENOENT', 'EACCES', 'EPERM', 'ENOEXEC', 'ENOTDIR', 'EISDIR', 'E2BIG', 'ENOMEM', 'EMFILE', 'ENFILE', 'ETXTBSY'].includes(error.code) ? 'HELPER_STARTUP_FAILED'
          : 'UNKNOWN_FAILURE';
        reject(helperFailure(error.killed ? 'Desktop helper timed out. If sending, inspect Framework before retrying.' : `Desktop helper could not run (${error.code ?? 'PROCESS_ERROR'}). ${(stderr.trim() || (file.toLowerCase().endsWith('csc.exe') ? stdout.trim() : '')).slice(0, 1000)}`, reason, performance.now() - started));
      }
      else resolve(stdout.replace(/^\uFEFF/, ''));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}
let compiling;
export async function helperExecutable() {
  if (process.platform !== 'win32') throw new Error('Detect open E-Rx requires the Windows connector in the same Windows/Citrix session as Framework.');
  if (compiling) return compiling;
  compiling = (async () => {
    const { source } = await sourceFile();
    const hash = createHash('sha256').update(source).digest('hex').slice(0, 20);
    const folder = path.join(process.env.LOCALAPPDATA || process.env.TEMP, 'Sig-Assist', 'desktop', hash);
    const exe = path.join(folder, 'SigAssist.FrameworkDesktop.exe');
    try { await access(exe); await advancementHelperId(); return exe; } catch { /* build for this source version */ }
    const framework = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319');
    const compiler = path.join(framework, 'csc.exe');
    try { await access(compiler); } catch { throw new Error('Windows .NET Framework 4 compiler is unavailable. Desktop detection needs .NET Framework 4; normal E-Rx search still works.'); }
    await mkdir(folder, { recursive: true });
    // Stage the C# source locally in the user's profile so csc.exe never
    // needs to read from a shared UNC path with spaces or zone restrictions.
    const localSource = path.join(folder, 'FrameworkDesktop.cs');
    await writeFile(localSource, source);
    await executeDesktopHelper(compiler, ['/nologo', '/target:exe', '/platform:anycpu', `/out:${exe}`,
      `/reference:${path.join(framework, 'WPF', 'UIAutomationClient.dll')}`,
      `/reference:${path.join(framework, 'WPF', 'UIAutomationTypes.dll')}`,
      `/reference:${path.join(framework, 'WPF', 'WindowsBase.dll')}`,
      '/reference:System.Web.Extensions.dll', '/reference:Accessibility.dll', '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll', localSource], '');
    await advancementHelperId();
    return exe;
  })();
  try { return await compiling; } catch (error) { compiling = undefined; throw error; }
}
// The source-bound cache artifact is pinned on first observation in this
// process. Recheck immediately before and after fixture-only dispatch; this
// is change detection, not code signing or an atomic OS launch guarantee.
export async function runPinnedFixtureCapture({ expected, readDigest, execute }) {
  try {
    if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/i.test(expected) || await readDigest() !== expected) return null;
    const result = await execute();
    return await readDigest() === expected ? result : null;
  } catch { return null; }
}
// Capture an isolated fixture rendering only. Do not build or launch an
// unknown external window; an absent compiled helper is a nonfatal hold.
export async function captureSyntheticIncidentImage(scenario) {
  if (process.platform !== 'win32' || !['field_recalculated', 'route_policy_unknown'].includes(scenario)) return null;
  try {
    const { source } = await sourceFile();
    const fresh = createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).update(source).digest('hex');
    if (fresh !== await desktopBuildId()) return null;
    const root = process.env.LOCALAPPDATA || process.env.TEMP;
    if (!root) return null;
    const hash = createHash('sha256').update(source).digest('hex').slice(0, 20);
    const exe = path.join(root, 'Sig-Assist', 'desktop', hash, 'SigAssist.FrameworkDesktop.exe');
    await access(exe);
    const expected = await advancementHelperId();
    if (!expected || expected !== pinnedHelperId) return null;
    const result = await runPinnedFixtureCapture({ expected, readDigest: async () => createHash('sha256').update(await readFile(exe)).digest('hex'),
      execute: async () => JSON.parse(await executeDesktopHelper(exe, [], JSON.stringify({ action: 'synthetic-incident-image', scenario }), 3000)) });
    if (result?.ok !== true || result.code !== 'SYNTHETIC_FIXTURE_RENDER' || typeof result.png !== 'string' || result.png.length > 350000) return null;
    return Buffer.from(result.png, 'base64');
  } catch { return null; }
}
// Preserve legacy observations without the optional diagnostic. Never forward
// arbitrary helper text in the new field, including injected test adapters.
export function normalizeFocusSeedStatus(result) {
  if (!result || typeof result !== 'object' || !Object.hasOwn(result, 'focusSeedStatus')) return result;
  const { focusSeedStatus, ...rest } = result;
  return ['seeded', 'outside_window', 'budget_expired', 'unavailable'].includes(focusSeedStatus)
    ? { ...rest, focusSeedStatus } : rest;
}
export async function runDesktopHelper(input, { getExecutable = helperExecutable, execute = executeDesktopHelper } = {}) {
  const started = performance.now();
  let exe;
  try { exe = await getExecutable(); }
  catch (error) { throw helperFailure(error?.message || 'Desktop helper could not start.', failureReasons.has(error?.failureReason) ? error.failureReason : 'HELPER_STARTUP_FAILED', error?.helperDurationMs ?? performance.now() - started); }
  // The bridge checks the page, session and helper before dispatch. Repeat
  // the executable check here, after helper discovery, immediately before launch.
  if (input.action === 'process-request' && (!input.helperId || await advancementHelperId() !== input.helperId)) {
    return { ok: false, attempted: false, code: 'HELPER_CHANGED' };
  }
  let output;
  try { output = await execute(exe, [], JSON.stringify(input), ['observe', 'dataset-snapshot', 'workflow-snapshot'].includes(input.action) ? 8000 : input.action === 'window' ? 55000 : ['queue-window', 'detect', 'inspect', 'docutrack', 'entry-fields', 'fill'].includes(input.action) ? 45000 : 20000); }
  catch (error) { throw helperFailure(error?.message || 'Desktop helper could not run.', error?.failureReason, error?.helperDurationMs ?? performance.now() - started); }
  try {
    const result = JSON.parse(output);
    if (!result || typeof result !== 'object' || Array.isArray(result) || typeof result.ok !== 'boolean') throw new Error();
    return input.action === 'observe' ? normalizeFocusSeedStatus(result) : result;
  } catch { throw helperFailure('Desktop helper returned invalid output.', 'INVALID_OUTPUT', performance.now() - started); }
}

// Bindings stay in this process, expire and are consumed before a write. The page
// receives an opaque token, never a client-editable process/control selector.
const rxEntryFields = new Set(['quantity', 'daysSupply', 'startDate', 'deliveryDate']);
export const observationRoles = new Set(['order_sig', 'message_sig', 'draft_sig', 'linked_sig', 'default_sig', 'structured_sig', 'quantity', 'days_supply', 'start_date', 'delivery_date', 'delivery_id', 'batch', 'drug', 'package_type', 'admin_times', 'profileOnly', 'writtenDrug', 'selectedDrug', 'ndc', 'backButtonText', 'nextButtonText', 'cancelButtonText', 'backButtonEnabled', 'nextButtonEnabled', 'cancelButtonEnabled']);
function normalizeOrdinaryPreview(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  if (['NONE', 'AMBIGUOUS_DIALOGS', 'TEXT_UNAVAILABLE', 'READ_LIMIT', 'WINDOW_CHANGED', 'EXPANDED_SIG_TEXT', 'BLOCKING_ERROR_MODAL', 'DC_ORDER_CONFIRMATION_MODAL', 'ABORT_PROCESSING_MODAL', 'SESSION_TIMEOUT_MODAL', 'CONFIRMATION_MODAL', 'UNEXPECTED_OWNED_MODAL'].includes(raw.code)) return { code: raw.code };
  if (raw.code !== 'OK' || typeof raw.text !== 'string' || !raw.text.trim() || raw.text.length > 4000
    || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(raw.text) || typeof raw.dialogId !== 'string' || !raw.dialogId || raw.dialogId.length > 300) return { code: 'TEXT_UNAVAILABLE' };
  return { code: 'OK', text: raw.text, dialogId: raw.dialogId, association: 'unpaired', evidence: 'owned_dialog_text' };
}
export const workQueueFolders = Object.freeze(["All","Inbound","Refills","Change","Cancel","Processed","Problem","Pending","WaitingForClarification","unknown"]);
export const workQueueMessageTypes = Object.freeze(["NewRx","RenewalRequest","ChangeRx","CancelRx","Denial","unknown"]);
function queueScope(raw, role, values) {
  const direct = Object.hasOwn(raw, role);
  const nested = raw.fields && Object.hasOwn(raw.fields, role);
  // An explicit read failure is evidence of an unverified scope, not absence.
  if ((Array.isArray(raw.unavailable) && raw.unavailable.includes(role)) || raw.unavailableReasons?.[role]) return 'unknown';
  if (!direct && !nested) return undefined;
  if (direct && nested && raw[role] !== raw.fields[role]) return 'unknown';
  const value = direct ? raw[role] : raw.fields[role];
  return values.includes(value) ? value : 'unknown';
}
export function normalizeWorkflowSnapshot(raw) {
  const codes = new Set(['OK', 'SELECTION_REQUIRED', 'BUSY', 'PASSIVE_PAUSED', 'READ_TIMEOUT', 'WINDOW_UNAVAILABLE', 'FRAMEWORK_NOT_RESPONDING', 'CURRENT_ORDER_UNAVAILABLE', 'CURRENT_ORDER_AMBIGUOUS', 'PON_AMBIGUOUS', 'ORDER_CHANGED', 'READ_LIMIT', 'WORKFLOW_SNAPSHOT_FAILED']);
  const code = codes.has(raw?.code) ? raw.code : 'WORKFLOW_SNAPSHOT_FAILED';
  const preview = normalizeOrdinaryPreview(raw?.preview);
  const previewFields = preview ? { preview, previewBlocked: preview.code !== 'NONE', ...(preview.code === 'OK' ? { previewKind: 'EXPANDED_SIG_TEXT' } : {}), ...(raw.previewChanged === true ? { previewChanged: true } : {}) } : {};
  // Read-limit measurement diagnostics (active workflow-snapshot path only):
  // enum + bounded counts, never free text. Unknown reasons drop entirely.
  const limitedReasons = ['time', 'nodes', 'siblings', 'depth', 'scopes'];
  const diagnostics = {
    ...(limitedReasons.includes(raw?.limitedReason) ? { limitedReason: raw.limitedReason } : {}),
    ...(Number.isSafeInteger(raw?.visitedCount) && raw.visitedCount >= 0 ? { visitedCount: Math.min(raw.visitedCount, 1000000) } : {}),
    ...(Number.isSafeInteger(raw?.elapsedMs) && raw.elapsedMs >= 0 ? { elapsedMs: Math.min(raw.elapsedMs, 600000) } : {}),
  };
  if (raw?.ok !== true || code !== 'OK' || raw.partial === true) {
    const readPhase = ['scope_discovery', 'field_traversal', 'field_read', 'order_identity'].includes(raw?.readPhase) ? raw.readPhase : undefined;
    return { ok: false, code: code === 'OK' ? 'READ_LIMIT' : code, ...previewFields, ...diagnostics, ...(raw?.view === 'work_queue' ? { wizardNavigationBlocked: true } : {}), ...(readPhase ? { readPhase } : {}),
      ...(raw?.retryAfterMs > 0 ? { retryAfterMs: Math.min(60000, raw.retryAfterMs) } : {}) };
  }
  const fields = Object.fromEntries(Object.entries(raw.fields ?? {}).filter(([role, value]) => observationRoles.has(role) && typeof value === 'string' && value.length <= 4000 && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)));
  // Fixed button labels and toggle states only; never expose arbitrary captions.
  const labels = ['_Process Request', '_Process Denial', '_Refuse Request', '_Quit', '_Back', '_Next', '_Cancel', '_Finish'];
  for (const role of ['backButtonText', 'nextButtonText', 'cancelButtonText']) if (!labels.includes(fields[role])) delete fields[role];
  for (const role of ['backButtonEnabled', 'nextButtonEnabled', 'cancelButtonEnabled']) if (!['true', 'false'].includes(fields[role])) delete fields[role];
  if (!['On', 'Off', 'Indeterminate'].includes(fields.profileOnly)) delete fields.profileOnly;
  const pon = typeof raw.pon === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,99}$/.test(raw.pon) && raw.pon !== 'PON' ? raw.pon : null;
  const view = ['directions', 'product_selection', 'work_queue', 'patient_orders', 'rx_entry', 'patient_selection', 'facility_selection', 'admit_patient', 'order_selection', 'change_patient', 'generic_substitution', 'biosimilar_substitution', 'house_stock'].includes(raw.view) ? raw.view : 'unknown';
  const folder = view === 'work_queue' ? queueScope(raw, 'workQueueFolder', workQueueFolders) : undefined;
  const messageType = view === 'work_queue' ? queueScope(raw, 'workQueueMessageType', workQueueMessageTypes) : undefined;
  const wizardButtonInversion = view === 'work_queue' ? messageType === 'Denial' || fields.backButtonText === '_Process Denial' ? 'PROCESS_DENIAL' : fields.backButtonText === '_Process Request' && fields.nextButtonText === '_Refuse Request' ? 'PROCESS_BACK_REFUSE_NEXT' : 'UNVERIFIED' : undefined;
  const reasons = new Set(['AMBIGUOUS_CONTROLS', 'TEXT_OR_LINEAGE_UNAVAILABLE']);
  const unavailableReasons = Object.fromEntries(Object.entries(raw.unavailableReasons ?? {}).filter(([role, reason]) => observationRoles.has(role) && reasons.has(reason)));
  return { ok: true, code: 'OK', view, pon, fields, unavailable: Array.isArray(raw.unavailable) ? [...new Set(raw.unavailable.filter(role => observationRoles.has(role)))] : [],
    ...previewFields, ...diagnostics,
    ...(wizardButtonInversion ? { wizardButtonInversion, wizardNavigationBlocked: true } : {}),
    ...(folder !== undefined ? { workQueueFolder: folder } : {}), ...(messageType !== undefined ? { workQueueMessageType: messageType } : {}),
    ...(Object.keys(unavailableReasons).length ? { unavailableReasons } : {}),
    ...(Number.isSafeInteger(raw.aliasesCollapsed) && raw.aliasesCollapsed >= 0 ? { aliasesCollapsed: Math.min(640, raw.aliasesCollapsed) } : {}),
    sigMode: ['message', 'linked', 'default', 'structured', 'order'].includes(raw.sigMode) ? raw.sigMode : null, association: pon ? 'pon_observed' : 'unpaired', partial: false };
}
function exactSendPon(detected, pon) {
  return typeof pon === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,99}$/.test(pon) && pon !== 'PON'
    && detected?.pon === pon && Array.isArray(detected.pons) && detected.pons.length === 1 && detected.pons[0] === pon;
}
function validDraftValue(field, value) {
  if (typeof value !== 'string' || !value || value.length > 32) return false;
  const pattern = field === 'quantity' || field === 'daysSupply'
    ? /^[0-9]+(?:[.,][0-9]+)?$/ : /^[0-9]{2}\/[0-9]{2}\/[0-9]{4}$/;
  return pattern.test(value) && !/[\r\n]/.test(value);
}
export function createDesktopSession({ run = runDesktopHelper, now = Date.now } = {}) {
  const bindings = new Map(); let busy = false; let entryWindow, observationDone, finishObservation, passiveAction;
  // A frozen Framework window blocks every UI Automation read until the helper
  // is killed. Pause background reads after a timeout instead of relaunching
  // (and holding the helper for) another 8 s read on every 3-5 s poll.
  // Technician-initiated work is never paused.
  let passiveResumeAt = 0, passiveFailures = 0, clinicalWaiting = 0;
  const passivePaused = () => { const retryAfterMs = passiveResumeAt - now(); return retryAfterMs > 0 ? { ok: false, code: 'PASSIVE_PAUSED', retryAfterMs: Math.ceil(retryAfterMs) } : undefined; };
  const passiveOutcome = stalled => {
    if (!stalled) { passiveFailures = 0; passiveResumeAt = 0; return; }
    passiveFailures++; passiveResumeAt = now() + Math.min(60000, 10000 * 2 ** (passiveFailures - 1));
  };
  // The helper is short lived. Keep passive traversal progress here, never in a
  // page-supplied selector or in the native helper's static state.
  let observationScanOffset = 0;
  function remember(result, selectEntry = false, armed = false) {
    if (!result.ok) return result;
    if (selectEntry && result.entryWindow) {
      if (!entryWindow || ['pid', 'started', 'id', 'handle'].some(k => entryWindow[k] !== result.entryWindow[k])) {
        observationScanOffset = 0;
        passiveFailures = 0; passiveResumeAt = 0;
      }
      entryWindow = { ...result.entryWindow };
    }
    const token = randomUUID(); const expiresAt = now() + (armed ? 60000 : 5 * 60 * 1000);
    // Only the dedicated automatic foreground check can arm the queue action. Neither
    // the UI nor a previous Detect supplies a handle, button or row index.
    const queue = armed && result.queueBinding && exactSendPon(result, result.queueBinding.pon)
      ? result.queueBinding : undefined;
    bindings.set(token, { detected: result, expiresAt, queue, queueExpires: expiresAt });
    for (const [key, item] of bindings) if (item.expiresAt < now() || bindings.size > 20) bindings.delete(key);
    const queueHold = ['FOCUS_REQUIRED', 'WINDOW_CHANGED', 'QUEUE_LAYOUT', 'QUEUE_WARNING', 'QUEUE_FOLDER',
      'NOT_NEWRX', 'QUEUE_BUTTONS', 'QUEUE_GRID', 'QUEUE_IDENTITY', 'QUEUE_HEADER', 'PON_UNAVAILABLE'].includes(result.queueHold)
      ? result.queueHold : 'QUEUE_NOT_ARMED';
    const queueWarning = armed && !queue && queueHold === 'QUEUE_WARNING' &&
      ['EPCS_WARNING', 'HL7_WARNING', 'DIALOG', 'NESTED_WINDOW', 'CHECK_FAILED'].includes(result.queueWarning)
      ? result.queueWarning : undefined;
    const erxContext = extractErxContext(result);
    return { ok: true, token, expiresAt, ...(queueWarning ? { queueWarning } : {}), ...(armed ? { queueReady: !!queue, ...(!queue ? { queueHold } : {}) } : {}), pon: result.pon, pons: result.pons ?? [], warnings: result.warnings ?? [],
      instances: result.instances, openErxWindows: result.openErxWindows, viewportStatus: result.viewportStatus,
      ...(erxContext ? { erxContext } : {}),
      entryWindow: entryWindow ? { title: entryWindow.title, pid: entryWindow.pid } : undefined, scanMode: result.scanMode,
      fields: Object.fromEntries(Object.entries(result.fields ?? {}).map(([key, value]) => [key, { label: value.label, currentValue: value.value }])),
      diagnostics: result.diagnostics, ...(result.draft ? { draftReady: result.draftReady === true } : {}) };
  }
  // A receipt can only be minted by the bridge on successful, exact-PON
  // Iguana response. Do not use the general lookup or saved queue as proof.
  function noteQuery(token, filter, requestId) {
    const binding = bindings.get(token);
    if (!binding?.queue || now() >= binding.queueExpires || binding.queue.pon !== filter || binding.receipt) return;
    binding.receipt = requestId;
    return requestId;
  }
  const desktop = async function desktop(action, body = {}, checkDispatch) {
    // A clinical request waits for the bounded passive read already in flight;
    // it must not fail merely because the recorder briefly owns the helper.
    const passive = ['observe', 'dataset-snapshot', 'workflow-snapshot'].includes(action);
    if (passive && entryWindow) { const paused = passivePaused(); if (paused) return paused; }
    if (!passive && observationDone) { clinicalWaiting++; try { await observationDone; } finally { clinicalWaiting--; } }
    // The dataset collector waits for the recorder's bounded read rather than
    // losing this poll; waiting clinical work still goes first.
    else if (action === 'dataset-snapshot' && observationDone && passiveAction === 'observe') {
      await observationDone;
      if (clinicalWaiting) return { ok: false, code: 'BUSY', error: 'A Framework desktop operation is already running.' };
      if (entryWindow) { const paused = passivePaused(); if (paused) return paused; }
    }
    if (busy) {
      // BUSY returns before the normal consume-on-attempt path below.
      // A stale POST must not become executable once the other read finishes.
      if (action === 'process-request') bindings.delete(body.token);
      return { ok: false, code: 'BUSY', ...(action === 'process-request' ? { attempted: false } : {}),
        error: 'A Framework desktop operation is already running.' };
    }
    busy = true;
    if (passive) { passiveAction = action; observationDone = new Promise(resolve => { finishObservation = resolve; }); }
    let writeStarted = false;
    try {
      if (action === 'workflow-snapshot') {
        if (!entryWindow) return { ok: false, code: 'SELECTION_REQUIRED' };
        try {
          const result = await run({ action, entryWindow });
          passiveOutcome(result?.code === 'FRAMEWORK_NOT_RESPONDING');
          return { ...normalizeWorkflowSnapshot(result), observedAt: new Date(now()).toISOString() };
        } catch (error) {
          const stalled = error?.failureReason === 'HELPER_TIMEOUT'; passiveOutcome(stalled);
          return { ok: false, code: stalled ? 'READ_TIMEOUT' : 'WORKFLOW_SNAPSHOT_FAILED' };
        }
      }
      // Separate local dataset reader. Never reuse a write token, discover a
      // window, or pass a page-supplied selector to the native helper.
      if (action === 'dataset-snapshot') {
        if (!entryWindow) return { ok: false, code: 'SELECTION_REQUIRED' };
        try {
          let result;
          try { result = await run({ action: 'dataset-snapshot', entryWindow }); }
          catch (error) {
            const stalled = error?.failureReason === 'HELPER_TIMEOUT'; passiveOutcome(stalled);
            return { ok: false, code: stalled ? 'READ_TIMEOUT' : 'DATASET_SNAPSHOT_FAILED' };
          }
          passiveOutcome(result?.code === 'FRAMEWORK_NOT_RESPONDING');
          // Do not forward arbitrary helper diagnostics, selectors or values.
          const codes = new Set(['OK', 'WINDOW_UNAVAILABLE', 'FRAMEWORK_NOT_RESPONDING', 'CURRENT_ORDER_UNAVAILABLE', 'CURRENT_ORDER_AMBIGUOUS', 'PON_UNAVAILABLE', 'PON_AMBIGUOUS', 'SIG_UNAVAILABLE', 'SIG_AMBIGUOUS', 'ORDER_CHANGED', 'READ_LIMIT', 'DATASET_SNAPSHOT_FAILED']);
          const code = codes.has(result?.code) ? result.code : 'DATASET_SNAPSHOT_FAILED';
          const valid = result?.ok === true && code === 'OK' && typeof result.pon === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,99}$/.test(result.pon) && result.pon !== 'PON' && typeof result.sig === 'string' && result.sig.trim() && result.sig.length <= 4000 && result.partial !== true;
          if (!valid) return { ok: false, code: code === 'OK' ? 'DATASET_SNAPSHOT_FAILED' : code, ...(result?.partial === true ? { partial: true } : {}) };
          return { ok: true, code: 'OK', pon: result.pon, sig: result.sig, observedAt: new Date(now()).toISOString(), partial: false };
        } catch { return { ok: false, code: 'DATASET_SNAPSHOT_FAILED' }; }
      }
      // TEMPORARY_INTENSIFIED_LOGGING_REMOVAL_PRIORITY_HIGH. Server-only caller;
      // no discovery/recovery and never accepts a browser-supplied window selector.
      if (action === 'observe') {
        if (!entryWindow) return { ok: false, code: 'SELECTION_REQUIRED' };
        const scanOffset = observationScanOffset;
        observationScanOffset = (observationScanOffset + 173) % 1600;
        try { const result = await run({ action: 'observe', entryWindow, key: body.key, scanOffset }); passiveOutcome(result?.code === 'FRAMEWORK_NOT_RESPONDING'); return normalizeFocusSeedStatus(result); }
        catch (error) {
          passiveOutcome(error?.failureReason === 'HELPER_TIMEOUT');
          const result = { ok: false, code: 'OBSERVATION_FAILED', failureReason: failureReasons.has(error?.failureReason) ? error.failureReason : 'UNKNOWN_FAILURE' };
          const duration = helperDuration(error?.helperDurationMs);
          if (duration !== undefined) result.helperDurationMs = duration;
          return result;
        }
      }
      if (action === 'docutrack') return await run({ action: 'docutrack' });
      if (action === 'detect') {
        bindings.clear();
        const armed = body.processOnce === true && body.autoWindow === true && body.chooseWindow !== true;
        const input = { action: armed ? 'queue-window' : body.chooseWindow === true ? 'window' : 'detect',
          positionReview: !armed && body.positionReview === true };
        if (input.action !== 'window' && entryWindow) input.entryWindow = entryWindow;
        return remember(await run(input), true, armed);
      }
      if (action === 'target') {
        if (!['sig', 'times'].includes(body.field)) throw new Error('Unknown destination field.');
        bindings.clear(); return remember(await run({ action: 'target', field: body.field }));
      }
      if (action === 'inspect') return await run({ action: 'inspect', ...(entryWindow ? { entryWindow } : {}) });
      if (action === 'entry-fields') {
        if (!entryWindow) return { ok: false, error: 'Choose the Framework entry window first.' };
        return remember(await run({ action, entryWindow }));
      }
      if (action === 'process-request') {
        const bound = bindings.get(body.token);
        // Always consume before checking or calling a helper, including holds.
        // A timeout after Invoke might mean Framework already processed it.
        bindings.delete(body.token);
        const q = bound?.queue;
        const held = { ok: false, attempted: false, code: 'QUEUE_CHANGED' };
        const reject = queueCheck => ({ ...held, queueCheck });
        if (!q) return reject('SESSION');
        if (!bound.receipt || bound.receipt !== body.receipt) return reject('RECEIPT');
        if (!exactSendPon(bound.detected, body.pon) || body.pon !== q.pon) return reject('PON');
        if (!q.messageId || body.messageId !== q.messageId) return reject('MESSAGE');
        if (!q.sender || body.sender !== q.sender) return reject('SENDER');
        if (typeof body.facility !== 'string' || !body.facility.trim() ||
            (q.facility && q.facility.toLowerCase() !== body.facility.toLowerCase())) return reject('FACILITY');
        if (body.eligibleNewRx !== true) return reject('ELIGIBILITY');
        if (now() >= bound.queueExpires) return reject('EXPIRED');
        if (!entryWindow || ['pid','started','id','handle'].some(k =>
          !entryWindow[k] || bound.detected.entryWindow?.[k] !== entryWindow[k])) return reject('WINDOW');
        if (!checkDispatch || !(await checkDispatch())) return { ...held, code: 'HELPER_CHANGED' };
        if (now() >= bound.queueExpires) return reject('EXPIRED');
        bindings.clear();
        const uncertain = { ok: false, attempted: true, uncertain: true, code: 'CHECK_FRAMEWORK' };
        try {
          const result = await run({ action, entryWindow, queueBinding: q, helperId: body.identity.advancementHelperId });
          if (result?.ok === false && result.attempted === false && !result.uncertain)
            return result.code === 'HELPER_CHANGED' ? { ...held, code: result.code } : { ...held, ...queueRecheckDetails(result) };
          if (result?.ok === true && result.attempted === true && result.verified === true && !result.uncertain &&
              ['patient_selection','patient_orders','product_selection','generic_substitution','biosimilar_substitution','house_stock','directions'].includes(result.page)) {
            const destinationEvidence = result.destinationEvidence === 'source_matched' ? 'source_matched' : 'page_only';
            const advanced = { ok: true, attempted: true, verified: true, code: 'ADVANCED', page: result.page, destinationEvidence };
            // Never recycle the queue token or forward native selectors. Only
            // stable Directions fields get a new, unarmed review binding.
            if (result.page === 'directions' && destinationEvidence === 'source_matched' &&
                typeof result.destinationPage === 'string' && result.destinationPage &&
                typeof result.destinationGrid === 'string' && result.destinationGrid) {
              const fields = {};
              for (const role of ['sig', 'times']) {
                const item = result.fields?.[role];
                if (item && typeof item.id === 'string' && item.id && item.manual === false &&
                    typeof item.value === 'string' && typeof item.label === 'string' &&
                    item.pid === entryWindow.pid && item.started === entryWindow.started &&
                    item.window === entryWindow.id && item.handle === entryWindow.handle) fields[role] = item;
              }
              if (Object.keys(fields).length) advanced.next = remember({ ok: true, entryWindow,
                pon: q.pon, pons: [q.pon], fields, phaseOneSource: q,
                destinationPage: result.destinationPage, destinationGrid: result.destinationGrid });
            }
            return advanced;
          }
          return uncertain;
        } catch { return uncertain; }
      }
      if (action !== 'send' && action !== 'fill') return { ok: false, error: 'Unknown desktop action.' };
      const bound = bindings.get(body.token);
      bindings.delete(body.token);
      if (!bound || bound.expiresAt < now()) throw new Error('Detection expired or was already used. Detect the open E-Rx again.');
      if (body.approved !== true || body.matched !== true || typeof body.pon !== 'string' || !body.pon.trim()) throw new Error('Match the intended order and approve the exact text before sending.');
      if (action === 'fill') {
        const detected = bound.detected;
        if (!entryWindow || !detected.draft || detected.draftReady !== true || detected.pon !== body.pon ||
            ['pid', 'started', 'id', 'handle'].some(key => detected.entryWindow?.[key] !== entryWindow[key]))
          throw new Error('Read the matching PON and patient ID in the active Rx Entry window first.');
        const values = body.values;
        if (!values || typeof values !== 'object' || Array.isArray(values) || !Object.keys(values).length ||
            Object.entries(values).some(([field, value]) => !rxEntryFields.has(field) || !detected.fields?.[field] || !validDraftValue(field, value)))
          throw new Error('Select identified fields and enter values in the displayed Framework format.');
        writeStarted = true;
        return await run({ action, expected: detected, entryWindow, pon: body.pon, values });
      }
      if (!exactSendPon(bound.detected, body.pon)) throw new Error('Direct transfer requires the exact Framework PON. Detect the intended order again or enter the reviewed text manually.');
      if (!['sig', 'times'].includes(body.field) || !bound.detected.fields?.[body.field]) throw new Error('Choose the destination field in Framework first.');
      if (typeof body.value !== 'string' || !body.value.trim() || body.value.length > (body.field === 'sig' ? 4000 : 500)) throw new Error('Invalid field text.');
      writeStarted = true;
      const result = await run({ action: 'send', expected: bound.detected, pon: body.pon, field: body.field, value: body.value });
      if (result.ok && result.verified) {
        if (!result.detected?.ok || !exactSendPon(result.detected, body.pon)) {
          return { ok: false, uncertain: true, error: 'The destination order could not be confirmed after entry. Inspect Framework before retrying.' };
        }
        // Preserve source checks for a follow-up approved transfer (e.g.
        // administration times). A fresh scan must not widen this mapping.
        const { phaseOneSource, destinationPage, destinationGrid } = bound.detected;
        const next = phaseOneSource ? {
          ok: true, pon: body.pon, pons: [body.pon], entryWindow, phaseOneSource, destinationPage, destinationGrid,
          fields: Object.fromEntries(Object.entries(bound.detected.fields).filter(([role, item]) =>
            result.detected.fields?.[role]?.id === item.id).map(([role]) => [role, result.detected.fields[role]])),
        } : result.detected;
        return { ok: true, verified: true, field: body.field, warnings: result.warnings ?? [], next: remember(next) };
      }
      return { ...result, ok: false };
    } catch (error) { return { ok: false, uncertain: writeStarted, error: error.message }; }
    finally { busy = false; if (passive) { const finish = finishObservation; observationDone = undefined; finishObservation = undefined; passiveAction = undefined; finish?.(); } }
  };
  // Internal observer binding only. HTTP callers cannot supply process/window selectors.
  desktop.noteQuery = noteQuery;
  desktop.observationBinding = () => entryWindow ? { ...entryWindow } : undefined;
  return desktop;
}
