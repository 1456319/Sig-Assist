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
