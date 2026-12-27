// TEMPORARY_INTENSIFIED_LOGGING_REMOVAL_PRIORITY_HIGH
// Local clinical observations. Remove/reduce after workflow investigation.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { helperExecutable, normalizeWorkflowSnapshot } from './framework-desktop.mjs';

const controls = new Set(['BackButton', 'NextButton', 'CancelButton', 'PreviewSigButton', 'PreviewLinkedSigButton', 'AddSplitButton', 'RemoveSplitButton', 'NewBatchButton', 'EditButton', 'AppendDefaultButton', 'save', 'done', 'save and close', 'process request', 'refuse request', 'preview sig', 'quit', 'cancel', 'next', 'back', 'button']);
const kinds = new Set(['ready', 'changed', 'invoked', 'modal_transition', 'uia_unavailable', 'provider_unavailable', 'heartbeat']);
export function nativeObservationEvent(raw) {
  if (!raw || !kinds.has(raw.kind)) return null;
  if (raw.kind === 'modal_transition' && raw.phase !== 'open' && raw.phase !== 'close') return null;
  return { kind: raw.kind, ...(raw.kind === 'invoked' ? { control: controls.has(raw.control) ? raw.control : 'button' } : {}),
    ...(raw.kind === 'modal_transition' ? { phase: raw.phase } : {}),
    ...(typeof raw.uia === 'boolean' ? { uia: raw.uia } : {}), suppressed: Number.isSafeInteger(raw.suppressed) && raw.suppressed >= 0 ? Math.min(raw.suppressed, 1000000) : 0 };
}

// A small persistent event source. UIA callbacks emit static action identifiers;
// no property traversal runs inside WinEvent hooks. Killed on stop or lost heartbeat.
export async function startNativeEvents(binding, emit, { executable = helperExecutable, spawnImpl = spawn, now = Date.now } = {}) {
  const exe = await executable();
  const child = spawnImpl(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  let stopped = false, buffer = '', heard = now();
  function close() { if (stopped) return; stopped = true; clearInterval(watchdog); child.kill(); }
  function unavailable() { if (!stopped) { emit({ kind: 'provider_unavailable' }); close(); } }
  child.stdin.on('error', unavailable);
  child.on('error', unavailable); child.on('exit', unavailable);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    if (stopped) return;
    buffer += chunk;
    if (buffer.length > 65536) { unavailable(); return; }
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).replace(/^\uFEFF/, ''); buffer = buffer.slice(index + 1);
      try { const event = nativeObservationEvent(JSON.parse(line)); if (event) { heard = now(); emit(event); } } catch { /* No arbitrary diagnostics or clinical text in this channel. */ }
    }
  });
  const watchdog = setInterval(() => { if (now() - heard > 12000) unavailable(); }, 2000); watchdog.unref?.();
  child.stdin.end(JSON.stringify({ action: 'watch', entryWindow: binding, parentPid: process.pid }));
  return close;
}

export function createWorkflowObserver({ desktop, onRecord, subscribeNative = startNativeEvents, now = Date.now,
  retainFrames = () => true, fallbackMs = 5000, settleMs = 500, minReadMs = 1000, maxWaitMs = 2000, ringLimit = 300 } = {}) {
  let sessionId, running = false, accepting = false, generation = 0, sequence = 0, ring = [], ringDropped = 0, queueDropped = 0, reportedDrops = 0;
  let timer, fallback, unsubscribe, bindingKey, bindingGeneration = 0, subscribing = false, subscriptionRetryAt = 0, subscriptionGeneration = 0;
  let reading = false, requested = false, expeditedBurst = false, firstRequestAt = 0, lastReadAt = -Infinity, resumeAt = 0, failures = 0;
  let previous, lastCode, lastReadPhase, lastPreviewState, lastReadablePreview;
  let lastStatusAt = -Infinity, status = 'STOPPED', eventSource = 'waiting', writeChain = Promise.resolve();
  const iso = () => new Date(now()).toISOString();
  const active = () => running;
  function publish(frame, version = generation) {
    // Serialize local writes, acknowledge only saved records into the browser ring.
    // Bound native event backlog independently from the bounded snapshot ring.
    if (queuedWrites >= 100) { queueDropped++; return; }
    queuedWrites++;
    const frameSession = sessionId;
    writeChain = writeChain.then(async () => {
      if (version !== generation || !running) return;
      try {
        if (queueDropped > reportedDrops) {
          const dropped = queueDropped - reportedDrops;
          const gap = { sessionId: frameSession, id: ++sequence, observedAt: iso(), kind: 'observation_gap', dropped, evidence: 'queue_overflow', outcome: 'unverified' };
          const savedGap = await onRecord(gap, frameSession);
          if (version !== generation || !running) return;
          if (savedGap === false) { status = 'LOCAL_WRITE_STOPPED'; stop(); return; }
          reportedDrops += dropped; if (retainFrames()) ring.push(gap);
        }
        const record = { ...frame, sessionId: frameSession, id: ++sequence, observedAt: frame.observedAt || iso() };
        const saved = await onRecord(record, frameSession);
        if (version !== generation || !running) return;
        if (saved === false) { status = 'LOCAL_WRITE_STOPPED'; stop(); return; }
        if (retainFrames()) ring.push(record);
        while (ring.length > ringLimit) { ring.shift(); ringDropped++; }
      } catch { if (version === generation) { status = 'LOCAL_WRITE_FAILED'; stop(); } }
    }).finally(() => { if (version === generation) queuedWrites--; });
  }
  let queuedWrites = 0;
  function native(event, version) {
    if (!accepting || !running || version !== generation) return;
    if (event.kind === 'heartbeat') return;
    if (event.kind === 'ready') eventSource = event.uia ? 'uia_and_windows_events' : 'windows_events';
    // UIA and WinEvent are independent providers in the same sidecar. A
    // missing UIA subscription does not retire working Windows event hooks.
    if (event.kind === 'uia_unavailable') eventSource = 'windows_events';
    if (event.kind === 'provider_unavailable') {
      unsubscribe?.(); unsubscribe = undefined; subscriptionGeneration++; subscribing = false;
      eventSource = 'polling_fallback'; subscriptionRetryAt = now() + 30000;
    }
    if (event.kind === 'invoked') publish({ kind: 'button_invoked', control: event.control, evidence: 'invoke_event', outcome: 'unverified',
      candidatePon: previous?.pon ?? null, association: 'preceding_observation_only' }, version);
    // Owner-verified modal lifecycle edges publish immediately and survive
    // even when no snapshot ever sees the dialog. Category stays unknown:
    // only a snapshot preview can classify it. Still expedite a read to
    // capture the after-state.
    if (event.kind === 'modal_transition') publish({ kind: 'modal_transition', phase: event.phase, category: 'unknown', evidence: 'owned_lifecycle', outcome: 'unverified', association: 'unpaired' }, version);
    // Expedite the first edge of a burst (invocation, or a change after a
    // quiet period): a modal that opens and closes within the settle window
    // is otherwise read only after it has already disappeared. Later burst
    // events keep the normal coalescing below.
    request(event.kind === 'invoked' || !requested);
  }
  function binding() { return desktop.observationBinding?.(); }
  function keyOf(current) {
    return current ? JSON.stringify([current.pid, current.started, current.id, current.handle]) : '';
  }
  function refreshSelection() {
    if (!running || !accepting || keyOf(binding()) === bindingKey) return false;
    refreshBinding();
    request(true);
    return true;
  }
  function refreshBinding() {
    const current = binding(), key = keyOf(current);
    if (key !== bindingKey) {
      bindingGeneration++; subscriptionGeneration++;
      unsubscribe?.(); unsubscribe = undefined; subscribing = false;
      bindingKey = key; previous = undefined; lastCode = undefined; lastReadPhase = undefined;
      lastPreviewState = undefined; lastReadablePreview = undefined; resumeAt = 0; failures = 0;
      eventSource = current ? 'connecting' : 'selection_required';
      subscriptionRetryAt = 0;
    }
    if (current && !unsubscribe && !subscribing && now() >= subscriptionRetryAt) {
      subscribing = true; const version = generation, subscription = ++subscriptionGeneration;
      Promise.resolve().then(() => subscribeNative(current, event => {
        // Selection can change between polls. Retire the old listener before
        // accepting even an immediate Invoke or SHOW/HIDE from that sidecar.
        if (subscription !== subscriptionGeneration || refreshSelection()) return;
        const normalized = nativeObservationEvent(event);
        if (normalized) native(normalized, version);
      })).then(close => {
        if (!running || generation !== version || subscription !== subscriptionGeneration) { close?.(); return; }
        unsubscribe = close; subscribing = false;
      }).catch(() => { if (version === generation && subscription === subscriptionGeneration) { subscribing = false; eventSource = 'polling_fallback'; subscriptionRetryAt = now() + 30000; } });
    }
    return bindingGeneration;
  }
  function request(expedited = false) {
    if (!running || !accepting) return;
    const time = now();
    if (!requested) firstRequestAt = time;
    requested = true;
    if (expedited) expeditedBurst = true;
    if (reading) return;
    clearTimeout(timer);
    const settleDue = expeditedBurst ? time : Math.min(time + settleMs, firstRequestAt + maxWaitMs);
    const due = Math.max(resumeAt, lastReadAt + minReadMs, settleDue);
    timer = setTimeout(() => void read(), Math.max(0, due - time)); timer.unref?.();
  }
  async function read() {
    if (!running || reading) return;
    const version = generation, owner = refreshBinding();
    function stillCurrent() {
      if (!running || !accepting || generation !== version) return false;
      refreshSelection();
      return owner === bindingGeneration;
    }
    reading = true; requested = false; expeditedBurst = false; lastReadAt = now();
    try {
      const raw = await desktop('workflow-snapshot');
      if (!stillCurrent()) return;
      const snapshot = normalizeWorkflowSnapshot(raw);
      const previewState = snapshot.preview && JSON.stringify(snapshot.preview);
      const previewStateChanged = !!previewState && previewState !== lastPreviewState;
      const previewChanged = snapshot.preview?.code === 'OK' ? previewState !== lastReadablePreview : previewStateChanged;
      if (previewState) lastPreviewState = previewState;
      if (snapshot.preview?.code === 'OK') lastReadablePreview = previewState;
      else if (snapshot.preview?.code === 'NONE') lastReadablePreview = undefined;
      if (!snapshot.ok) {
        status = snapshot.code;
        if (['READ_TIMEOUT', 'FRAMEWORK_NOT_RESPONDING', 'WORKFLOW_SNAPSHOT_FAILED'].includes(status)) {
          failures++; resumeAt = now() + Math.min(60000, 10000 * 2 ** (failures - 1));
        } else if (snapshot.retryAfterMs) resumeAt = now() + snapshot.retryAfterMs;
        if (lastCode !== status || lastReadPhase !== snapshot.readPhase || previewStateChanged || now() - lastStatusAt >= 30000) {
          publish({ kind: 'observation_unavailable', ...snapshot, previewChanged, readDurationMs: Math.max(0, now() - lastReadAt), evidence: 'read_attempt', outcome: 'unverified' }, version); lastStatusAt = now();
        }
        lastCode = status; lastReadPhase = snapshot.readPhase; previous = undefined; return;
      }
      failures = 0; resumeAt = 0; status = Object.values(snapshot.fields).some(value => value.trim()) ? 'OBSERVING' : snapshot.pon ? 'IDENTITY_ONLY' : 'VIEW_ONLY'; lastCode = 'OK';
      const changed = Object.keys(snapshot.fields).filter(role => previous?.fields?.[role] !== snapshot.fields[role]);
      const removed = previous ? Object.keys(previous.fields).filter(role => !(role in snapshot.fields)) : [];
      const scopeChanged = !!previous && (snapshot.workQueueFolder !== previous.workQueueFolder || snapshot.workQueueMessageType !== previous.workQueueMessageType);
      const identityLost = !!previous && !!previous.pon && !snapshot.pon;
      const identityRestored = !!previous && !previous.pon && !!snapshot.pon;
      const boundary = !previous ? 'order_visible' : identityLost ? 'identity_unavailable' : identityRestored ? 'identity_restored' : snapshot.pon !== previous.pon ? 'order_changed' : snapshot.view !== previous.view ? 'view_changed' : scopeChanged ? 'queue_scope_changed' : 'fields_changed';
      if (!previous || changed.length || removed.length || previewStateChanged || scopeChanged || snapshot.pon !== previous.pon || snapshot.view !== previous.view || snapshot.sigMode !== previous.sigMode || JSON.stringify(snapshot.unavailable) !== JSON.stringify(previous.unavailable)) {
        publish({ kind: boundary, ...snapshot, changed, removed, previewChanged, readDurationMs: Math.max(0, now() - lastReadAt), evidence: 'visible_fields', outcome: 'unverified' }, version);
      }
      previous = snapshot;
    } catch {
      if (stillCurrent()) {
        status = 'WORKFLOW_SNAPSHOT_FAILED'; failures++; resumeAt = now() + Math.min(60000, 10000 * 2 ** (failures - 1));
      }
    } finally { reading = false; if (requested && running) request(); }
  }
  function stop() {
    running = false; accepting = false; generation++; subscriptionGeneration++; clearTimeout(timer); clearInterval(fallback);
    unsubscribe?.(); unsubscribe = undefined; subscribing = false; previous = undefined; bindingKey = undefined; requested = false; expeditedBurst = false;
    lastPreviewState = undefined; lastReadablePreview = undefined; lastReadPhase = undefined;
    // A forced retirement cannot claim that overflow evidence was saved.
    if (!status.startsWith('LOCAL_WRITE')) status = queueDropped > reportedDrops ? 'UNSAVED_GAP' : 'STOPPED';
  }
  return {
    start(id = randomUUID()) {
      if (running && accepting && id === sessionId) return;
      stop(); queuedWrites = 0; sessionId = id; running = true; accepting = true; sequence = 0; ring = []; ringDropped = 0; queueDropped = 0; reportedDrops = 0; status = 'STARTING';
      lastReadAt = -Infinity; firstRequestAt = 0; resumeAt = 0; failures = 0; lastCode = undefined; refreshBinding();
      request(); fallback = setInterval(() => { refreshBinding(); request(); }, fallbackMs); fallback.unref?.();
    },
    stop, request, refreshSelection, active, drain: () => writeChain,
    async finish() {
      const retiring = generation;
      accepting = false; clearTimeout(timer); clearInterval(fallback);
      unsubscribe?.(); unsubscribe = undefined; subscriptionGeneration++;
      await writeChain;
      if (retiring === generation) stop();
    },
    updates(after = 0, expectedSession) {
      const cursor = expectedSession === sessionId && Number.isSafeInteger(after) && after >= 0 ? after : 0;
      const oldest = ring[0]?.id ?? sequence + 1;
      return { active: running, sessionId, status, eventSource, cursor: ring.at(-1)?.id ?? 0,
        gaps: cursor < oldest - 1 ? oldest - 1 - cursor : 0, dropped: queueDropped, unreportedDrops: queueDropped - reportedDrops, retiredFrames: ringDropped, frames: ring.filter(row => row.id > cursor) };
    },
  };
}
