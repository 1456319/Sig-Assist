export function parseFrameworkTimestamp(value) {
  if (typeof value !== 'string' || !value) return undefined;
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return undefined;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  let hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const meridiem = match[7]?.toUpperCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return undefined;
    if (meridiem === 'AM') hour = hour === 12 ? 0 : hour;
    else hour = hour === 12 ? 12 : hour + 12;
  } else if (hour > 23) {
    return undefined;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31 || minute > 59 || second > 59) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    !Number.isFinite(date.getTime())
    || date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
    || date.getUTCHours() !== hour
    || date.getUTCMinutes() !== minute
    || date.getUTCSeconds() !== second
  ) {
    return undefined;
  }
  return date;
}

function cleanValue(value) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return undefined;
  for (const char of trimmed) if (char.charCodeAt(0) < 32) return undefined;
  return trimmed;
}

function facilityFromTitle(title) {
  if (typeof title !== 'string') return undefined;
  const matches = Array.from(title.matchAll(/\(([A-Za-z0-9_-]{2,20})\)/g), match => match[1]);
  return matches.reverse().find(code => /[A-Za-z]/.test(code));
}

function receivedKey(value) {
  return parseFrameworkTimestamp(value)?.getTime() ?? value;
}

function textKey(value) {
  return value.toLowerCase().replace(/\s+/g, ' ');
}

function visibleValues(controls, targetName) {
  if (!Array.isArray(controls)) return [];
  const visible = controls.filter(c => c?.inOpenErx && !c.hidden && !c.offscreen && !c.inTriage);
  const named = control => [control.name, control.automationId].some(key => String(key ?? '').toLowerCase() === targetName.toLowerCase());
  const headerIds = new Set(visible.filter(named).map(c => c.id).filter(Boolean));
  return visible.flatMap(control => {
    // DevExpress can expose the caption on the outer control and the value
    // exclusively on its immediate editor. Never pair adjacent controls.
    if (!named(control) && !(control.automationId === 'PART_Editor' && headerIds.has(control.parentId))) return [];
    const value = cleanValue(control.value);
    return value ? [{ value, editor: control.automationId === 'PART_Editor' }] : [];
  });
}

export function extractErxContext({ erxContext, diagnostics, entryWindow, pon, pons } = {}) {
  const openWindows = Array.isArray(diagnostics?.windows) ? diagnostics.windows.filter(window => window?.openErx) : [];
  if (erxContext?.ambiguous === true || openWindows.length > 1) return { ambiguous: true };
  const window = openWindows[0];
  const fields = [
    ['messageReceived', 'MessageReceivedTextbox', receivedKey],
    ['messageType', 'MessageTypeTextbox', textKey],
    ['currentFolder', 'CurrentFolder', textKey],
  ];
  const context = {};
  for (const [field, controlName, normalize] of fields) {
    const directlyReported = cleanValue(erxContext?.[field]);
    const observed = visibleValues(window?.controls, controlName);
    const values = observed.map(item => item.value);
    if (directlyReported) values.push(directlyReported);
    if (new Set(values.map(normalize)).size > 1) return { ambiguous: true };
    const preferred = observed.find(item => item.editor)?.value ?? directlyReported ?? observed[0]?.value;
    if (preferred) context[field] = preferred;
  }
  // A partial detail grid can expose a Facility ID even when the PON
  // stays hidden. Never use a route label or guess between conflicting IDs.
  const grids = Array.isArray(window?.grids) ? window.grids : [];
  const grid = grids.length === 1 ? grids[0] : undefined;
  const rows = grid?.expanded === true && grid.columnCount === 2 && Array.isArray(grid.rows) ? grid.rows : [];
  const ids = rows.filter(row => cleanValue(row?.title)?.toLowerCase() === 'facility id')
    .map(row => cleanValue(row.value)).filter(value => value && /^[A-Za-z0-9_-]+$/.test(value));
  const reported = cleanValue(erxContext?.facilityCode);
  if (reported) ids.push(reported);
  // The window caption may show a site mnemonic in a different namespace
  // from SCRIPT FacilityID. Use it for Received searches only. Never turn it
  // into an order identifier when binding or verifying an exact PON.
  const conflict = new Set(ids.map(textKey)).size > 1;
  const identified = !!pon || !!pons?.length;
  if (conflict && identified) return { ambiguous: true };
  const facilityCode = conflict ? undefined
    : ids[0] ?? (!identified && window ? facilityFromTitle(window.title ?? entryWindow?.title) : undefined);
  if (facilityCode) context.facilityCode = facilityCode;
  return Object.keys(context).length ? context : undefined;
}

export function receivedTimeFallbackHold(context) {
  if (context?.ambiguous) return 'Framework showed conflicting E-Rx context. Use Find E-Rx to search manually.';
  if (!context?.messageReceived) return undefined;
  if (!parseFrameworkTimestamp(context.messageReceived)) return 'Framework’s Received time could not be read. Use Find E-Rx to search manually.';
  const messageType = context.messageType?.toLowerCase().replace(/[\s_-]+/g, '');
  if (messageType && !['newrx', 'newrxrequest', 'newprescription', 'newprescriptionrequest'].includes(messageType)) {
    return 'The open message is not a new prescription. Use Find E-Rx to search manually.';
  }
  if (context.currentFolder && !/^(?:inbound|process(?:\s*-\s*[a-z0-9]+)?|sweep\s*-\s*[a-z0-9]{1,12})$/i.test(context.currentFolder)) {
    return 'The Framework folder is outside the received-time lookup scope. Use Find E-Rx to search manually.';
  }
  return undefined;
}

// Shared by the connector, browser status and summary exporter. Reject arbitrary
// helper text at each boundary. These labels never grant permission to advance.
const queueChecks = Object.freeze({
  SESSION: 'The queue session was missing or already used.',
  RECEIPT: 'The exact lookup receipt could not be verified.',
  PON: 'The order number did not match the detected queue.',
  MESSAGE: 'The message ID did not match the detected queue.',
  SENDER: 'The sender did not match the detected queue.',
  FACILITY: 'The facility could not be matched to the detected queue.',
  ELIGIBILITY: 'The request was ineligible for automatic processing.',
  EXPIRED: 'The queue session expired.',
  WINDOW: 'The selected Framework window could not be verified.',
  BINDING_READ: 'The helper could not read the original queue selection.',
  INITIAL_FOCUS: 'Framework lost focus or became blocked before the recheck.',
  INITIAL_SCAN: 'The first queue rescan was incomplete.',
  INITIAL_WARNING: 'A warning or unexpected window blocked the first rescan.',
  INITIAL_CONFLICT: 'The first rescan found conflicting order details.',
  GRID_BINDING: 'The original detail grid could not be verified on this page.',
  GRID_PATTERN: 'The two-column grid could not be read by index.',
  ROW_RANGE: 'A required row was outside the current grid.',
  ROW_LOOKUP: 'Framework could not retrieve a required cell by index.',
  ROW_MISSING: 'Framework returned an empty cell reference.',
  ROW_BINDING: 'Cell coordinates or grid ownership could not be verified.',
  ROW_READ: 'The helper could not read the current cell text.',
  ROW_CONFLICT: 'The visible row and indexed row disagreed.',
  ROW_IDENTITY: 'A required row label or value did not match the original order.',
  FINAL_SCAN: 'The final queue rescan was incomplete.',
  FINAL_WARNING: 'A warning or unexpected window blocked the final rescan.',
  FINAL_CONFLICT: 'The final rescan found conflicting order details.',
  FINAL_GRID: 'The original grid could not be confirmed on the final scan.',
  FINAL_ROWS: 'The final grid rows disagreed with the recheck.',
  FINAL_REBIND: 'The final queue selection could not be verified.',
  FOCUS_REQUIRED: 'Framework was blocked or lost focus during final verification.',
  WINDOW_CHANGED: 'The final Framework window did not match.',
  QUEUE_LAYOUT: 'The final Work Queue layout could not be verified.',
  QUEUE_WARNING: 'A warning or unexpected window appeared during final verification.',
  QUEUE_FOLDER: 'The final Process or Sweep folder could not be verified.',
  NOT_NEWRX: 'The final message type could not be verified as NewRx.',
  QUEUE_BUTTONS: 'The final queue buttons could not be verified.',
  QUEUE_GRID: 'The final detail grid could not be verified.',
  QUEUE_IDENTITY: 'The final order identifiers could not be verified.',
  QUEUE_HEADER: 'The final queue header could not be verified.',
  FACILITY_CHANGED: 'The facility changed between scans.',
  BINDING_CHANGED: 'The final queue selection differed from the original.',
  BUTTON_PATTERN: 'Framework no longer exposed the Process Request action.',
  BUTTON_CAPTION: 'The Process Request caption could not be verified.',
  BUTTON_STATE: 'Process Request was unavailable or outside the selected window.',
  RECHECK_TIMEOUT: 'The final queue check exceeded 12 seconds.',
  FINAL_FOCUS: 'Framework lost focus or became blocked before the click.',
});

export function queueRecheckDetails(input) {
  const check = input?.queueCheck;
  if (typeof check !== 'string' || !Object.hasOwn(queueChecks, check)) return {};
  const result = { queueCheck: check };
  if (check === 'ROW_BINDING') {
    if (['TITLE', 'VALUE'].includes(input.cellColumn)) result.cellColumn = input.cellColumn;
    if (['OUTER', 'INNER', 'SELF', 'SEPARATE', 'NO_TARGET', 'EXTRA_GRID', 'NO_PAGE'].includes(input.ownerPath)) result.ownerPath = input.ownerPath;
    if (['ERX_GRID', 'ERX_TABLE_VIEW', 'ERX_GRID_VIEW', 'GRID', 'TABLE', 'ITEM', 'CUSTOM', 'PANE', 'OTHER'].includes(input.ownerRole)) result.ownerRole = input.ownerRole;
    if (['YES', 'NO'].includes(input.ownerGrid)) result.ownerGrid = input.ownerGrid;
    if (['OWNER_STATE_READ', 'OWNER_PROCESS', 'OWNER_PROTECTED', 'OWNER_IDENTITY', 'OWNER_DISABLED',
      'OWNER_OFFSCREEN', 'CELL_STATE_READ', 'CELL_PROCESS', 'CELL_PROTECTED', 'CELL_DISABLED', 'CELL_OFFSCREEN', 'OWNER_REFRESH',
      'OWNER_STATE', 'OWNER_PATH', 'OWNER_SET', 'OWNER_PATTERN', 'OWNER_SHAPE', 'OWNER_CELL', 'OWNER_REPEAT',
      'PATTERN_READ', 'COORDINATES', 'CONTAINING_GRID', 'OWNER_READ', 'OWNER_ID',
      'OWNER_MISMATCH', 'OWNER_MISSING', 'OWNER_RECHECK', 'OWNER_NESTED', 'NAME_FORMAT', 'NAME_COORDINATES',
      'PROCESS', 'PROTECTED_OR_TRIAGE', 'ANCESTRY', 'GRID_STATE'].includes(input.cellCheck)) result.cellCheck = input.cellCheck;
  }
  if (check.startsWith('ROW_') && ['MESSAGE', 'SENDER', 'PON'].includes(input.queueRow)) result.queueRow = input.queueRow;
  if (['ALL_MATCH', 'NOT_CONFIRMED'].includes(input.visibleIdentity)) result.visibleIdentity = input.visibleIdentity;
  return result;
}

export function queueRecheckMessage(input) {
  const { queueCheck, queueRow, cellColumn, cellCheck } = queueRecheckDetails(input);
  if (!queueCheck) return 'The Work Queue could not be verified again.';
  return queueChecks[queueCheck] + ' [' + [queueCheck, queueRow, cellColumn, cellCheck].filter(Boolean).join(' / ') + ']';
}
