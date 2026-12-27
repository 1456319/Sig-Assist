import { createServer } from 'node:http';
import { readFile, writeFile, access } from 'node:fs/promises';
import { readFileSync, createReadStream, realpathSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { userInfo } from 'node:os';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createDesktopSession, desktopBuildId, advancementHelperId, helperExecutable, captureSyntheticIncidentImage, normalizeWorkflowSnapshot, workQueueFolders, workQueueMessageTypes } from './framework-desktop.mjs';
import { createPilotJournal, deidentifiedBundleRows } from './pilot-journal.mjs';
import { createWorkflowObserver } from './framework-observer.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pilotLocationPath = process.env.SIG_ASSIST_PILOT_LOG_LOCATION || (path.basename(here) === 'scripts' ? path.join(here, '../config/pilot-log-location.json') : path.join(here, 'pilot-log-location.json'));
let pilotLocationBytes;
try { pilotLocationBytes = readFileSync(pilotLocationPath); } catch { pilotLocationBytes = Buffer.alloc(0); }
export function pilotLogDirectories() {
  try { const dirs = JSON.parse(pilotLocationBytes.toString('utf8')).directories; const configured = Array.isArray(dirs) ? dirs.filter(d => typeof d === 'string' && (path.isAbsolute(d) || path.win32.isAbsolute(d))) : []; if (configured.length) return configured; } catch { /* Generic deployments may use the environment instead. */ }
  return process.env.SIG_ASSIST_PILOT_LOG_DIR ? [process.env.SIG_ASSIST_PILOT_LOG_DIR] : [];
}
const maxBytes = 32 * 1024 * 1024;
const siteProfilePath = process.env.SIG_ASSIST_IGUANA_PROFILE || (path.basename(here) === 'scripts' ? path.join(here, '../config/iguana-site.json') : path.join(here, 'iguana-site.json'));
let siteProfileBytes;
try { siteProfileBytes = readFileSync(siteProfilePath); } catch { siteProfileBytes = Buffer.alloc(0); }
const bridgeBuildId = createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).update(readFileSync(path.join(here, 'pilot-journal.mjs'))).update(readFileSync(path.join(here, 'framework-observer.mjs'))).update(pilotLocationBytes).update(siteProfileBytes).digest('hex');
const service = 'sig-assist-iguana-connector';
const log = (stage, details) => console.log(JSON.stringify({ time: new Date().toISOString(), stage, ...details }));
const unavailableMessage = 'The order service is temporarily unavailable. Try the lookup again shortly; saved orders and manual translation are still available.';

function safeUsername() {
  try { return userInfo().username || ''; } catch { return ''; }
}
// One-way per-user fingerprint so two technicians on a shared Citrix RDSH host
// never reuse each other's localhost connector or cross desktop sessions.
export function connectorOwnerHash(env = process.env, username = safeUsername()) {
  const uid = typeof process.getuid === 'function' ? process.getuid() : '';
  const parts = [
    String(env.USERDOMAIN || '').toLowerCase(),
    String(username || env.USERNAME || env.USER || '').toLowerCase(),
    String(env.LOCALAPPDATA || '').toLowerCase(),
    String(uid),
  ];
  return createHash('sha256').update(parts.join('\0')).digest('hex');
}

export function sameEntrypoint(argv1, modulePath, platform = process.platform) {
  if (!argv1 || !modulePath) return false;
  const normalize = target => {
    let resolved;
    try { resolved = (realpathSync.native ?? realpathSync)(target); }
    catch { resolved = (platform === 'win32' ? path.win32 : path).resolve(target); }
    if (platform !== 'win32') return resolved;
    return resolved.toLowerCase().replace(/^\\\\\?\\unc\\/, '\\\\').replace(/^\\\\\?\\/, '');
  };
  return normalize(argv1) === normalize(modulePath);
}

export function loadSiteProfile() {
  try { return JSON.parse(siteProfileBytes.toString('utf8')); } catch { return undefined; }
}

function sameServer(config, profile) {
  if (!profile?.serverUrl) return false;
  const target = new URL(config.serverUrl), approved = new URL(profile.serverUrl);
  return target.origin === approved.origin && target.pathname.replace(/\/$/, '') === approved.pathname.replace(/\/$/, '');
}

function siteCredentials(config, profile) {
  if (!profile?.fallbackCredentials || !sameServer(config, profile)) return undefined;
  const { username, password } = profile.fallbackCredentials;
  return typeof username === 'string' && username && typeof password === 'string' && password ? { username, password } : undefined;
}

export function defaultHtmlPath() {
  if (process.env.SIG_ASSIST_HTML_PATH) return process.env.SIG_ASSIST_HTML_PATH;
  return path.basename(here) === 'scripts'
    ? path.join(here, '../windows-demo/index.html')
    : path.join(here, 'index.html');
}

function extractZipEntry(zipPath, targetFilename) {
  try {
    const buf = readFileSync(zipPath);
    const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
    const eocdOffset = buf.lastIndexOf(eocdSig);
    if (eocdOffset === -1) return null;
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);
    const cdEntries = buf.readUInt16LE(eocdOffset + 10);
    let pos = cdOffset;
    for (let i = 0; i < cdEntries; i++) {
      if (buf.readUInt32LE(pos) !== 0x02014b50) break;
      const compression = buf.readUInt16LE(pos + 10);
      const compressedSize = buf.readUInt32LE(pos + 20);
      const nameLen = buf.readUInt16LE(pos + 28);
      const extraLen = buf.readUInt16LE(pos + 30);
      const commentLen = buf.readUInt16LE(pos + 32);
      const localHeaderOffset = buf.readUInt32LE(pos + 42);
      const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
      pos += 46 + nameLen + extraLen + commentLen;
      if (name === targetFilename || name === `./${targetFilename}` || name.endsWith(`/${targetFilename}`)) {
        if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) return null;
        const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
        const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
        const dataOffset = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const compData = buf.subarray(dataOffset, dataOffset + compressedSize);
        if (compression === 0) return compData.toString('utf8');
        if (compression === 8) return inflateRawSync(compData).toString('utf8');
        return null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
async function portablePage(htmlPath) {
  try {
    const html = await readFile(htmlPath, 'utf8');
    const ok = /<div\b[^>]*\bid=["']root["']/i.test(html) && /<script\b[^>]*type=["']module["'][^>]*>/i.test(html) && !/<(?:script|link)\b[^>]*(?:src|href)\s*=/i.test(html);
    return { html, profile: { ok, appVersion: /<meta name="sig-assist-version" content="([^"]+)"/.exec(html)?.[1] ?? null, buildId: /<meta name="sig-assist-build" content="([^"]+)"/.exec(html)?.[1] ?? null, path: path.resolve(htmlPath), bytes: Buffer.byteLength(html), sha256: createHash('sha256').update(html).digest('hex'), ...(ok ? {} : { error: 'This index.html is not the standalone build. It references source files or separate assets that this connector cannot serve.' }) } };
  } catch (error) {
    if (error.code === 'ENOENT') {
      const isDemoPath = /windows-demo[\\/]index\.html$/i.test(htmlPath) || htmlPath === defaultHtmlPath();
      const zipCandidates = isDemoPath
        ? [path.join(path.dirname(htmlPath), 'Sig-Assist-Windows-Demo.zip'), path.join(here, '../windows-demo/Sig-Assist-Windows-Demo.zip'), path.join(here, 'Sig-Assist-Windows-Demo.zip')]
        : [path.join(path.dirname(htmlPath), 'Sig-Assist-Windows-Demo.zip')];
      for (const zipCandidate of zipCandidates) {
        const extracted = extractZipEntry(zipCandidate, 'index.html');
        if (extracted) {
          const ok = /<div\b[^>]*\bid=["']root["']/i.test(extracted) && /<script\b[^>]*type=["']module["'][^>]*>/i.test(extracted) && !/<(?:script|link)\b[^>]*(?:src|href)\s*=/i.test(extracted);
          if (ok) {
            try { await writeFile(htmlPath, extracted); } catch { /* ignore if destination directory is read-only */ }
            return { html: extracted, profile: { ok: true, appVersion: /<meta name="sig-assist-version" content="([^"]+)"/.exec(extracted)?.[1] ?? null, buildId: /<meta name="sig-assist-build" content="([^"]+)"/.exec(extracted)?.[1] ?? null, path: path.resolve(htmlPath), bytes: Buffer.byteLength(extracted), sha256: createHash('sha256').update(extracted).digest('hex'), recoveredFrom: zipCandidate } };
          }
        }
      }
    }
    return { profile: { ok: false, path: path.resolve(htmlPath), error: `Portable index.html could not be read (${error.code ?? 'READ_ERROR'}).` } };
  }
}
function startupErrorPage(profile) {
  return `<!DOCTYPE html><html lang="en"><meta charset="UTF-8"><title>Sig-Assist startup error</title><body style="font:16px system-ui;max-width:760px;margin:60px auto;padding:24px"><h1>Sig-Assist could not load</h1><p>${escapeHtml(profile.error)}</p><p>Extract the entire Windows Demo ZIP into one folder, then run Start-Iguana-Connector.bat from that folder. For a source checkout, first run <code>npm run build:demo</code>.</p><p>Checked file: <code>${escapeHtml(profile.path)}</code></p><p><a href="/connector/diagnostics">Open startup diagnostics</a> to save with your error report.</p></body></html>`;
}

export function makeQuery(config) {
  const base = new URL(config.serverUrl);
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('Enter the Iguana HTTP/HTTPS base URL; use the separate username/password fields.');
  if (!config.channel?.trim()) throw new Error('Channel is required.');
  if (!/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(config.after ?? '')) throw new Error('After is required in Iguana server time: YYYY/MM/DD HH:MM:SS.');
  if (config.before && !/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(config.before)) throw new Error('Before must be YYYY/MM/DD HH:MM:SS.');
  const limit = Number(config.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) throw new Error('Limit must be 1–5000.');
  const url = new URL(base);
  url.pathname = `${base.pathname.replace(/\/$/, '')}/api_query`;
  url.search = ''; url.hash = '';
  const params = { source: config.channel.trim(), type: 'info,messages,warnings,errors', after: config.after, deleted: 'false', reverse: 'false', limit: String(limit) };
  if (config.before) params.before = config.before;
  if (config.filter) params.filter = config.filter;
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const headers = { Accept: 'application/xml' };
  if (config.authMode === 'basic') headers.Authorization = `Basic ${Buffer.from(`${config.username ?? ''}:${config.password ?? ''}`).toString('base64')}`;
  else if (config.authMode === 'parameters' || !config.authMode) { url.searchParams.set('username', config.username ?? ''); url.searchParams.set('password', config.password ?? ''); }
  else if (config.authMode !== 'login-page') throw new Error('Choose a supported authentication mode.');
  return { url, headers, params };
}

// Read server-supplied form values as data. Browser autofill and JavaScript-only
// values are deliberately not guessed, and no login response code is executed.
export function credentialsFromLoginPage(html) {
  const decode = value => value.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (entity, name) => {
    if (!name.startsWith('#')) return ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' })[name.toLowerCase()];
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : entity;
  });
  const clean = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const candidates = [];
  for (const form of clean.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form\s*>/gi)) {
    const fields = { username: [], password: [] };
    for (const tag of form[1].matchAll(/<input\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
      const attrs = {};
      for (const a of tag[0].slice(6, -1).matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
        attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      }
      const name = (attrs.name || attrs.id || '').toLowerCase();
      if ((name === 'username' || name === 'password') && !Object.hasOwn(attrs, 'disabled')) fields[name].push(attrs.value || '');
    }
    if (fields.username.length === 1 && fields.password.length === 1 && fields.username[0] && fields.password[0]) {
      candidates.push({ username: fields.username[0], password: fields.password[0] });
    }
  }
  if (candidates.length !== 1) throw new Error('Iguana login form did not supply one unambiguous filled credential pair.');
  return candidates[0];
}

async function discoverLoginCredentials(config, fetchImpl, signal) {
  const loginUrl = new URL(config.serverUrl);
  loginUrl.pathname = `${loginUrl.pathname.replace(/\/$/, '')}/login.html`;
  loginUrl.search = ''; loginUrl.hash = '';
  const response = await fetchImpl(loginUrl, { method: 'GET', headers: { Accept: 'text/html' }, redirect: 'manual', signal });
  if (!response.ok || !/\b(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get('content-type') || '')) {
    throw new Error(`Iguana login form could not be read (HTTP ${response.status}).`);
  }
  return credentialsFromLoginPage(response.body ? await limitedText(response.body, 512 * 1024) : '');
}

async function limitedText(stream, limit) {
  const chunks = []; let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) throw new Error(`Response exceeds ${limit} bytes; narrow the log window.`);
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

// An HTTP 200 login page or an unsuccessful XML envelope does not confirm access.
function successfulLogExport(body) {
  const xml = body.trim().replace(/^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*/, '');
  const root = xml.match(/^<export(?=[\s/>])((?:[^"'<>]|"[^"]*"|'[^']*')*)>/i);
  if (!root || /\ssuccess\s*=\s*["'](?:false|0)["']/i.test(root[1])) return false;
  if (root[1].endsWith('/')) return xml.length === root[0].length;
  return /<\/export\s*>$/i.test(xml);
}

async function executeQuery(config, { fetchImpl, signal, siteProfile, discoveryTimeoutMs }, query = makeQuery(config)) {
  const automatic = config.authMode === 'login-page';
  let credentials, authSource = config.authMode || 'parameters';
  const fallback = automatic ? siteCredentials(config, siteProfile) : undefined;
  if (automatic) {
    try {
      credentials = await discoverLoginCredentials(config, fetchImpl, AbortSignal.any([signal, AbortSignal.timeout(discoveryTimeoutMs)]));
      authSource = 'login-page';
    } catch {
      if (signal.aborted) throw signal.reason;
      credentials = fallback; authSource = 'site-profile';
    }
    if (!credentials) throw Object.assign(new Error(unavailableMessage), { code: 'AUTOMATIC_AUTH_UNAVAILABLE' });
  }
  async function read() {
    if (credentials) {
      query.url.searchParams.set('username', credentials.username);
      query.url.searchParams.set('password', credentials.password);
    }
    const response = await fetchImpl(query.url, { method: 'GET', headers: query.headers, signal, redirect: 'manual' });
    const body = response.body ? await limitedText(response.body, maxBytes) : '';
    const ok = response.ok && successfulLogExport(body);
    return { ok, status: response.status, body, contentType: response.headers.get('content-type'), serverDate: response.headers.get('date'), bytes: Buffer.byteLength(body),
      code: ok ? undefined : response.ok ? 'INVALID_LOG_EXPORT' : `IGUANA_HTTP_${response.status}` };
  }
  let result = await read();
  // One known, explicitly approved site account, never a password search. Do
  // not send the site's fallback to another host or retry a server outage.
  if (automatic && !result.ok && [200, 401, 403].includes(result.status) && fallback
      && (credentials.username !== fallback.username || credentials.password !== fallback.password)) {
    credentials = fallback; authSource = 'site-profile'; result = await read();
  }
  return { ...result, authSource, error: result.ok ? undefined : unavailableMessage };
}

// Fixed fixture-only route rules. The clock is an ordinal test input, not a
// workstation time, and these rules MUST NOT be used for site decisions.
const fixtureRoutes = ['morning', 'evening', 'sweeper', 'next_day_morning', 'next_day_sweeper'];
const fixtureClock = ['before', 'at', 'after'];
const fixturePolicies = ['unknown', 'inclusive', 'exclusive'];
const fixtureFaults = ['none', 'unknown_screen', 'modal', 'order_changed', 'missing_field', 'read_limit'];
// Retain the versionless Stage 2 fixture for existing archives/tests.
const fixtureViews = ['directions', 'product_selection', 'rx_entry'];
const newRxBranches = ['direct', 'patient_selection', 'patient_orders', 'patient_both'];
const newRxSubstitutions = ['none', 'generic_substitution', 'biosimilar_substitution', 'house_stock'];
const priorBatchLabels = ['fixture_a', 'fixture_b'];
const priorFacilityScopes = ['same_facility', 'cross_facility_shared_label'];
const newRxBatchCases = ['matching', 'other_directions', 'other_rx_entry', 'blank_directions', 'blank_rx_entry', 'unavailable_directions', 'unavailable_rx_entry'];
function newRxSequence(input) {
  const { patientBranch, substitution, expectedBatch, batchCase, wizardButtons } = input;
  if (input.sequence !== 'newrx' || !newRxBranches.includes(patientBranch) || !newRxSubstitutions.includes(substitution) ||
      ![null, 'fixture_a', 'fixture_b'].includes(expectedBatch) || !newRxBatchCases.includes(batchCase) ||
      !['inverted', 'unverified', 'denial'].includes(wizardButtons)) return null;
  if (input.priorSessionBatch !== undefined && !priorBatchLabels.includes(input.priorSessionBatch) ||
      input.priorFacilityScope !== undefined && (!priorFacilityScopes.includes(input.priorFacilityScope) || input.priorSessionBatch === undefined) ||
      input.workQueueFolder !== undefined && !workQueueFolders.includes(input.workQueueFolder) ||
      input.workQueueMessageType !== undefined && !workQueueMessageTypes.includes(input.workQueueMessageType)) return null;
  const pages = ['work_queue'];
  if (patientBranch === 'patient_selection' || patientBranch === 'patient_both') pages.push('patient_selection');
  if (patientBranch === 'patient_orders' || patientBranch === 'patient_both') pages.push('patient_orders');
  pages.push('product_selection');
  if (substitution !== 'none') pages.push(substitution);
  pages.push('directions', 'rx_entry');
  return pages;
}
const observedFixturePages = [...fixtureViews, 'work_queue', 'patient_selection', 'patient_orders', 'facility_selection', 'admit_patient', 'order_selection', 'change_patient', 'generic_substitution', 'biosimilar_substitution', 'house_stock'];
// No inferred batch: explicit null means a verified blank expectation, while
// undefined means no comparison was requested by the legacy fixture.
export function compareFixtureBatch(fields, unavailable, expectedBatch) {
  if (expectedBatch === undefined) return 'not_checked';
  if (unavailable.includes('batch') || typeof fields?.batch !== 'string') return 'unavailable';
  const actual = fields.batch.trim().toLowerCase();
  if (expectedBatch !== null && typeof expectedBatch !== 'string') return 'unavailable';
  const expected = expectedBatch === null ? '' : expectedBatch.trim().toLowerCase();
  return actual === expected ? 'matching' : actual && !expected ? 'sticky_carryover' : 'mismatch';
}
// Documentation-derived evidence checklist, NOT a dispensing rules engine.
// No quantities, medication values, signature judgments or real cutoff times
// are generated. All classified fixtures require independent review.
const fixtureOrderEvidence = Object.freeze({
  "unknown": [
    "order_class",
    "facility_class",
    "product_identity"
  ],
  "paxit_profile_snf": [
    "facility_class",
    "cycle_fill",
    "unit_dose",
    "profile_only",
    "package_type",
    "quantity",
    "days_supply"
  ],
  "paxit_profile_alf_valid": [
    "facility_class",
    "cycle_fill",
    "unit_dose",
    "profile_only",
    "package_type",
    "quantity",
    "days_supply",
    "pharmacy_site",
    "order_validity",
    "total_qty_written",
    "refills"
  ],
  "paxit_profile_alf_nonvalid": [
    "facility_class",
    "cycle_fill",
    "unit_dose",
    "profile_only",
    "package_type",
    "quantity",
    "days_supply",
    "pharmacy_site",
    "order_validity",
    "total_qty_written"
  ],
  "paxit_today": [
    "start_date",
    "paxit_window",
    "route_policy"
  ],
  "paxit_tomorrow": [
    "start_date",
    "paxit_window",
    "route_policy"
  ],
  "paxit_next_day": [
    "start_date",
    "paxit_window",
    "route_policy"
  ],
  "paxit_future": [
    "facility_class",
    "cycle_fill",
    "unit_dose",
    "profile_only",
    "package_type",
    "quantity",
    "days_supply",
    "start_date",
    "paxit_window",
    "facility_send_intent"
  ],
  "paxit_prn": [
    "order_type",
    "unit_dose",
    "quantity",
    "days_supply",
    "paxit_window"
  ],
  "paxit_partial": [
    "strength",
    "product_identity",
    "tablet_fraction",
    "split_order"
  ],
  "alf_fax": [
    "facility_class",
    "pharmacy_site",
    "order_validity",
    "signature_evidence",
    "agent_agreement"
  ],
  "bulk_eye_ear": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply"
  ],
  "bulk_inhaler": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "dose_count"
  ],
  "bulk_liquid": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "breakable_package",
    "label_count"
  ],
  "bulk_nebulizer": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "strength",
    "breakable_package"
  ],
  "bulk_nasal": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "dose_count"
  ],
  "bulk_patch": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply"
  ],
  "insulin_routine": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site",
    "days_supply_chart"
  ],
  "insulin_prn": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site",
    "days_supply_chart"
  ],
  "insulin_sliding_scale": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site",
    "sliding_scale",
    "days_supply_chart"
  ],
  "injection_routine": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site"
  ],
  "injection_prn": [
    "product_identity",
    "package_size",
    "quantity",
    "days_supply",
    "concentration",
    "admin_site"
  ],
  "weekday_schedule": [
    "schedule_pattern",
    "admin_times",
    "start_date"
  ],
  "monthly_schedule": [
    "schedule_pattern",
    "admin_times",
    "start_date"
  ],
  "every_n_days": [
    "schedule_pattern",
    "interval_anchor",
    "start_date"
  ],
  "duration_stop": [
    "start_date",
    "stop_date",
    "duration",
    "inclusive_day_policy"
  ],
  "paxit_titration": [
    "product_identity",
    "strength",
    "titration_steps",
    "separate_prescriptions",
    "start_date",
    "duration",
    "admin_times",
    "stop_date",
    "dc_time_policy",
    "paxit_window",
    "timezone"
  ],
  "paxit_titration_future": [
    "product_identity",
    "strength",
    "titration_steps",
    "separate_prescriptions",
    "start_date",
    "duration",
    "admin_times",
    "stop_date",
    "dc_time_policy",
    "paxit_window",
    "timezone",
    "quantity",
    "days_supply",
    "profile_only",
    "cycle_fill",
    "unit_dose",
    "package_type",
    "site_policy_reconciliation"
  ],
  "split_sig_routine_prn": [
    "product_identity",
    "bulk_only",
    "split_sig_parts",
    "order_type",
    "routine_quantity_basis",
    "combined_days_supply_basis",
    "schedule_pattern",
    "split_ui_behavior"
  ],
  "split_sig_insulin_sliding_scale": [
    "product_identity",
    "bulk_only",
    "split_sig_parts",
    "concentration",
    "sliding_scale",
    "routine_quantity_basis",
    "combined_days_supply_basis",
    "admin_times",
    "admin_site",
    "split_ui_behavior"
  ],
  "split_sig_treatments_multi_area": [
    "product_identity",
    "bulk_only",
    "split_sig_parts",
    "treatment_area",
    "routine_quantity_basis",
    "combined_days_supply_basis",
    "split_ui_behavior"
  ],
  "treatment_routine": [
    "product_identity",
    "package_size",
    "quantity",
    "order_type",
    "application_order",
    "treatment_area",
    "frequency",
    "diagnosis",
    "treatment_code",
    "normal_saline_exception"
  ],
  "treatment_prn": [
    "product_identity",
    "package_size",
    "quantity",
    "order_type",
    "application_order",
    "treatment_area",
    "frequency",
    "diagnosis",
    "treatment_code",
    "normal_saline_exception"
  ],
  "treatment_normal_saline": [
    "product_identity",
    "package_size",
    "quantity",
    "order_type",
    "application_order",
    "treatment_area",
    "frequency",
    "diagnosis",
    "treatment_code",
    "normal_saline_exception",
    "site_policy_reconciliation"
  ]
});
export function classifyFixtureOrder(orderClass) {
  if (typeof orderClass !== 'string' || !Object.hasOwn(fixtureOrderEvidence, orderClass)) return null;
  return { status: 'review_required', requiredEvidence: [...fixtureOrderEvidence[orderClass]] };
}
const fixtureRoles = ['draft_sig', 'drug', 'quantity', 'days_supply', 'start_date', 'delivery_date', 'batch', 'delivery_id'];
const fixtureRequired = { directions: ['draft_sig'], product_selection: ['drug'], rx_entry: ['quantity', 'days_supply', 'start_date', 'delivery_date', 'batch', 'delivery_id'] };
export function inspectSyntheticWorkflow(raw, expectedPon, expectedView, options = {}) {
  // Shared passive workflow-snapshot normalization. Only metadata is returned;
  // the caller must supply a trusted synthetic fixture, never a live snapshot.
  const snapshot = normalizeWorkflowSnapshot(raw);
  const identity = snapshot.ok && snapshot.pon === expectedPon && !!expectedPon ? 'verified'
    : snapshot.ok && snapshot.pon ? 'changed' : 'unknown';
  const view = snapshot.ok && observedFixturePages.includes(snapshot.view) ? snapshot.view : 'unknown';
  const preview = snapshot.preview?.code === 'NONE' ? 'none' : snapshot.preview ? 'present_or_unavailable' : 'unknown';
  const roles = fixtureRoles.filter(role => typeof snapshot.fields?.[role] === 'string' && snapshot.fields[role].trim().length > 0);
  const unavailable = fixtureRoles.filter(role => snapshot.unavailable?.includes(role) || snapshot.unavailableReasons?.[role]);
  const checkingBatch = options.newRx === true && ['directions', 'rx_entry'].includes(expectedView);
  const batchComparison = checkingBatch ? (options.expectedBatch === undefined ? 'unavailable' : compareFixtureBatch(snapshot.fields, unavailable, options.expectedBatch)) : undefined;
  const checkingWizard = options.newRx === true && expectedView === 'work_queue';
  const buttons = snapshot.fields || {};
  const buttonRoles = ['backButtonText','nextButtonText','cancelButtonText','backButtonEnabled','nextButtonEnabled','cancelButtonEnabled'];
  const buttonReadBlocked = buttonRoles.some(role => snapshot.unavailable?.includes(role) || snapshot.unavailableReasons?.[role]);
  const scopeEvaluated = checkingWizard && (options.evaluateQueueScope === true || snapshot.workQueueFolder !== undefined || snapshot.workQueueMessageType !== undefined);
  const scope = scopeEvaluated ? { workQueueFolder: snapshot.workQueueFolder ?? 'unknown', workQueueMessageType: snapshot.workQueueMessageType ?? 'unknown' } : undefined;
  const wizardGuard = checkingWizard ? scope?.workQueueMessageType === 'Denial' || buttons.backButtonText === '_Process Denial' && !snapshot.unavailable?.includes('backButtonText') && !snapshot.unavailableReasons?.backButtonText ? 'denial_blocked' : !buttonReadBlocked && buttons.backButtonText === '_Process Request' && buttons.nextButtonText === '_Refuse Request' &&
    buttons.cancelButtonText === '_Quit' && buttons.backButtonEnabled === 'true' &&
    ['true','false'].includes(buttons.nextButtonEnabled) && ['true','false'].includes(buttons.cancelButtonEnabled)
      ? 'process_back_refuse_next_blocked' : 'unverified_blocked' : undefined;
  const required = (fixtureRequired[expectedView] ?? []).filter(role => !(checkingBatch && role === 'batch'));
  const reason = !snapshot.ok ? 'READ_FAILED' : identity !== 'verified' ? 'IDENTITY_CHANGED'
    : preview !== 'none' ? 'FOCUS_OR_MODAL' : view !== expectedView ? 'UNSUPPORTED_PAGE'
    : wizardGuard === 'denial_blocked' ? 'WIZARD_DENIAL_BLOCKED'
    : wizardGuard === 'unverified_blocked' ? 'WIZARD_BUTTON_UNVERIFIED'
    : scope && (scope.workQueueFolder !== 'Inbound' || scope.workQueueMessageType !== 'NewRx') ? 'WORK_QUEUE_SCOPE_BLOCKED'
    : batchComparison === 'sticky_carryover' ? 'STICKY_BATCH_CARRYOVER'
    : batchComparison === 'mismatch' || batchComparison === 'unavailable' ? 'BATCH_MISMATCH'
    : required.some(role => !roles.includes(role) || unavailable.includes(role)) ? 'FIELD_CHANGED' : 'OK';
  return { expectedView, observedView: view, snapshotCode: snapshot.code, identity, preview, roles, unavailable, reason,
    ...(batchComparison ? { batchComparison } : {}), ...(wizardGuard ? { wizardGuard } : {}), ...(scope ?? {}) };
}
export function evaluateFixtureRoute(route, clock, policy) {
  if (!fixtureRoutes.includes(route) || !fixtureClock.includes(clock) || !fixturePolicies.includes(policy)) return 'unknown';
  if (policy === 'unknown') return 'unknown';
  if (clock === 'before' || clock === 'at' && policy === 'inclusive') return 'eligible';
  return 'cutoff_review';
}
export function runFullAutoFixtureDryRun(input) {
  const { route, clock, policy, fault, orderClass } = input ?? {};
  const sequence = input?.sequence === undefined ? fixtureViews : newRxSequence(input);
  if (!sequence) return null;
  const newRx = input?.sequence === 'newrx';
  const extensionKeys = ['priorSessionBatch','priorFacilityScope','workQueueFolder','workQueueMessageType'];
  if (!newRx && extensionKeys.some(key => input?.[key] !== undefined)) return null;
  const extension = Object.fromEntries(extensionKeys.filter(key => input?.[key] !== undefined).map(key => [key, input[key]]));
  const evaluateQueueScope = input?.workQueueFolder !== undefined || input?.workQueueMessageType !== undefined;
  const classification = orderClass === undefined ? undefined : classifyFixtureOrder(orderClass);
  if (orderClass !== undefined && !classification) return null;
  if (!fixtureRoutes.includes(route) || !fixtureClock.includes(clock) || !fixturePolicies.includes(policy) || !fixtureFaults.includes(fault)) return null;
  const started = performance.now();
  // Order 1 is a separate scripted, fictional eligible fixture observation.
  // Its expected batch is independent of Order 2. No native state is read or set.
  let sessionBatch;
  if (input.priorSessionBatch !== undefined) {
    const prior = runFullAutoFixtureDryRun({ route, clock: 'before', policy: 'inclusive', fault: 'none', sequence: 'newrx',
      patientBranch: 'direct', substitution: 'none', expectedBatch: input.priorSessionBatch, batchCase: 'matching', wizardButtons: 'inverted',
      workQueueFolder: 'Inbound', workQueueMessageType: 'NewRx' });
    if (prior?.state !== 'ready_for_review') return null;
    sessionBatch = input.priorSessionBatch;
  }
  const trace = { schemaVersion: 1, synthetic: true, route, clock, policy, fault, policyOutcome: 'not_evaluated', frames: [], ...(classification ? { orderClass, classification } : {}),
    ...(newRx ? { sequence: 'newrx', patientBranch: input.patientBranch, substitution: input.substitution, expectedBatch: input.expectedBatch, batchCase: input.batchCase, wizardButtons: input.wizardButtons, ...extension } : {}) };
  const finish = reason => ({ ...trace, state: reason === 'OK' ? 'ready_for_review' : 'held', reason,
    elapsedMs: Math.round(performance.now() - started), writeAttempted: false, writeUncertain: false });
  const expectedPon = 'SYNTHETIC-DRYRUN';
  for (const expectedView of sequence) {
    let raw = { ok: true, code: 'OK', view: expectedView, pon: expectedPon, partial: false,
      fields: Object.fromEntries((fixtureRequired[expectedView] ?? []).map(role => [role, 'fixture-value'])), unavailable: [], preview: { code: 'NONE' } };
    if (newRx && expectedView === 'work_queue') {
      if (evaluateQueueScope) {
        if (input.workQueueFolder !== undefined) raw.workQueueFolder = input.workQueueFolder;
        if (input.workQueueMessageType !== undefined) raw.workQueueMessageType = input.workQueueMessageType;
      }
      raw.fields = input.wizardButtons !== 'unverified' ? { backButtonText: input.wizardButtons === 'denial' ? '_Process Denial' : '_Process Request', nextButtonText: '_Refuse Request',
        cancelButtonText: '_Quit', backButtonEnabled: 'true', nextButtonEnabled: 'true', cancelButtonEnabled: 'true' } : {};
    }
    if (newRx && ['directions', 'rx_entry'].includes(expectedView)) {
      raw.fields.batch = sessionBatch ?? input.expectedBatch ?? '';
      if (input.batchCase === 'other_' + expectedView) raw.fields.batch = input.expectedBatch === 'fixture_b' ? 'fixture_a' : 'fixture_b';
      if (input.batchCase === 'blank_' + expectedView) raw.fields.batch = '';
      if (input.batchCase === 'unavailable_' + expectedView) { delete raw.fields.batch; raw.unavailable.push('batch'); }
    }
    if (expectedView === 'product_selection') {
      if (fault === 'unknown_screen') raw.view = 'unknown';
      if (fault === 'modal') raw.preview = { code: 'AMBIGUOUS_DIALOGS' };
      if (fault === 'order_changed') raw.pon = 'SYNTHETIC-CHANGED';
      if (fault === 'read_limit') raw = { ok: false, code: 'READ_LIMIT', partial: true };
    }
    if (expectedView === 'rx_entry' && fault === 'missing_field') { delete raw.fields.batch; raw.unavailable = ['batch']; }
    const frame = inspectSyntheticWorkflow(raw, expectedPon, expectedView, { newRx, expectedBatch: input.expectedBatch, evaluateQueueScope });
    // Generic scripted observation can pass, but newly documented order classes
    // cannot claim the required fields/validity were observed. Stop before review-ready.
    if (classification && expectedView === 'rx_entry' && frame.reason === 'OK') frame.reason = 'ORDER_CLASS_REVIEW_REQUIRED';
    trace.frames.push(frame);
    if (frame.reason !== 'OK') return finish(frame.reason);
    // Unknown cutoff remains a hold before the scripted product workflow.
    if (expectedView === (newRx ? 'work_queue' : 'directions')) {
      trace.policyOutcome = evaluateFixtureRoute(route, clock, policy);
      if (trace.policyOutcome !== 'eligible') return finish('CUTOFF_POLICY_UNKNOWN');
    }
    // The next frame is an independent scripted observation, not a UI action.
  }
  return finish('OK');
}

// Only fixed codes and build fingerprints may leave the synthetic incident panel.
export function sanitizeFullAutoGap(raw) {
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  const choices = {
    phase: ['observe', 'preflight', 'write', 'readback', 'final'],
    reason: ['INVALID_PLAN', 'IDENTITY_CHANGED', 'UNSUPPORTED_PAGE', 'FOCUS_OR_MODAL', 'FIELD_CHANGED', 'READ_FAILED', 'WRITE_UNCERTAIN', 'READBACK_FAILED', 'BUDGET_EXPIRED', 'CUTOFF_POLICY_UNKNOWN', 'ORDER_CLASS_REVIEW_REQUIRED', 'STICKY_BATCH_CARRYOVER', 'BATCH_MISMATCH', 'WIZARD_BUTTON_UNVERIFIED', 'WIZARD_DENIAL_BLOCKED', 'WORK_QUEUE_SCOPE_BLOCKED'],
    observedPage: ["rx_entry","modal","unknown","work_queue","patient_selection","patient_orders","facility_selection","admit_patient","order_selection","change_patient","product_selection","generic_substitution","biosimilar_substitution","house_stock","directions"], lastVerifiedPage: ["rx_entry","modal","unknown","work_queue","patient_selection","patient_orders","facility_selection","admit_patient","order_selection","change_patient","product_selection","generic_substitution","biosimilar_substitution","house_stock","directions"],
    identityStatus: ['verified', 'changed', 'unknown'],
    captureStatus: ['not_requested', 'unavailable', 'failed', 'captured_local'],
    technicianOutcome: ['inspect_manually', 'abandon', 'request_fresh_read', 'dismissed'],
    explanation: ['unmapped_screen', 'unexpected_modal', 'route_policy_unknown', 'focus_changed', 'field_recalculated', 'write_uncertain', 'order_class_review', 'sticky_batch_review', 'wizard_button_review', 'work_queue_scope_review', 'other_or_unsure'],
    rereadStatus: ['not_requested', 'observed', 'unavailable'],
  };
  if (!raw || raw.schemaVersion !== 1 || raw.synthetic !== true || typeof raw.incidentId !== 'string' || !uuid.test(raw.incidentId) ||
      typeof raw.appVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(raw.appVersion) ||
      typeof raw.buildId !== 'string' || !(raw.buildId === 'unknown' || /^[a-f0-9]{64}$/i.test(raw.buildId)) ||
      Object.entries(choices).some(([key, values]) => !values.includes(raw[key])) ||
      typeof raw.writeAttempted !== 'boolean' || typeof raw.writeUncertain !== 'boolean' ||
      !Number.isFinite(raw.elapsedMs) || raw.elapsedMs < 0 || !Number.isFinite(raw.budgetMs) || raw.budgetMs < 1 || raw.budgetMs > 30000) return null;
  const roles = ['quantity', 'daysSupply', 'startDate', 'deliveryDate'];
  const list = value => Array.isArray(value) && value.length <= roles.length && value.every(role => roles.includes(role));
  if (!list(raw.verifiedRoles) || !list(raw.pendingRoles) || raw.verifiedRoles.some(role => raw.pendingRoles.includes(role))) return null;
  let dryRunTrace;
  if (raw.dryRunTrace !== undefined) {
    const candidate = raw.dryRunTrace;
    const expected = runFullAutoFixtureDryRun(candidate);
    if (!expected || candidate.synthetic !== true || candidate.schemaVersion !== 1 || candidate.state !== 'held' || candidate.reason !== raw.reason || raw.writeAttempted !== false || raw.writeUncertain !== false ||
        candidate.writeAttempted !== false || candidate.writeUncertain !== false || expected.reason !== candidate.reason || expected.policyOutcome !== candidate.policyOutcome ||
        JSON.stringify(candidate.frames) !== JSON.stringify(expected.frames) ||
        JSON.stringify(candidate.classification) !== JSON.stringify(expected.classification) || !Number.isFinite(candidate.elapsedMs) || candidate.elapsedMs < 0) return null;
    // Preserve observed trace timing; fixed fixture replay only validates the
    // deterministic fields. Never reconstruct evidence for an actual incident.
    dryRunTrace = { ...expected, elapsedMs: Math.min(60000, Math.round(candidate.elapsedMs)) };
  }
  // Canonicalize summaries from the validated trace. This also upgrades old
  // archives that used unknown for a known screen. Modal detail remains in trace.
  const heldFrame = dryRunTrace?.frames[dryRunTrace.frames.length - 1];
  const lastVerified = dryRunTrace?.frames.slice().reverse().find(frame => frame.reason === 'OK');
  const pageSummary = heldFrame ? { observedPage: heldFrame.observedView !== 'unknown' ? heldFrame.observedView : heldFrame.preview === 'present_or_unavailable' ? 'modal' : 'unknown',
    lastVerifiedPage: lastVerified?.observedView ?? 'unknown' } : {};
  return { schemaVersion: 1, synthetic: true, ...(dryRunTrace ? { dryRunTrace } : {}), incidentId: raw.incidentId, appVersion: raw.appVersion, buildId: raw.buildId,
    expectedPage: 'rx_entry', captureKind: raw.captureStatus === 'captured_local' ? 'synthetic_fixture_render' : 'none', ...Object.fromEntries(Object.keys(choices).map(key => [key, raw[key]])), ...pageSummary,
    elapsedMs: Math.min(60000, Math.round(raw.elapsedMs)), budgetMs: Math.round(raw.budgetMs),
    verifiedRoles: [...new Set(raw.verifiedRoles)], pendingRoles: [...new Set(raw.pendingRoles)],
    writeAttempted: raw.writeAttempted, writeUncertain: raw.writeUncertain };
}

export function createBridge({ htmlPath = defaultHtmlPath(), fetchImpl = fetch, timeoutMs = 20000, discoveryTimeoutMs = 3000, siteProfile = loadSiteProfile(), startup = {}, desktop = createDesktopSession(), journal = createPilotJournal({ baseDirs: pilotLogDirectories() }), observationIntervalMs = 5000, observerOptions = {}, readDesktopBuildId = desktopBuildId, readAdvancementHelperId = advancementHelperId, captureFixtureImage = captureSyntheticIncidentImage, imageNow = Date.now, ownerHash = connectorOwnerHash() } = {}) {
  const connectorInstanceId = randomUUID();
  // Session-local, bounded, allowlisted synthetic gap records. Browser archive
  // persists sanitized records separately; no clinical journal/payload reuse.
  const fullAutoGapReports = new Map();
  const fullAutoImages = new Map();
  let fullAutoCaptureBusy = false;
  const imageTtlMs = 10 * 60 * 1000;
  const dropImage = id => {
    const item = fullAutoImages.get(id); if (item) clearTimeout(item.timer); fullAutoImages.delete(id);
    const report = fullAutoGapReports.get(id);
    if (report?.captureStatus === 'captured_local') fullAutoGapReports.set(id, { ...report, captureStatus: 'unavailable', captureKind: 'none' });
  };
  const pruneImages = () => { for (const [id, item] of fullAutoImages) if (item.expiresAt <= imageNow()) dropImage(id); };
  const imageIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  async function advancementIdentity() {
    const { profile } = await portablePage(htmlPath);
    return { protocolVersion: 1, connectorInstanceId, bridgeBuildId, desktopBuildId: await readDesktopBuildId(), advancementHelperId: await readAdvancementHelperId(), appVersion: profile.ok ? profile.appVersion ?? null : null, buildId: profile.ok ? profile.buildId ?? null : null };
  }
  function compareIdentity(expected, current) {
    const keys = ['connectorInstanceId', 'bridgeBuildId', 'desktopBuildId', 'advancementHelperId', 'appVersion', 'buildId'];
    const valid = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 256 && value !== 'unavailable';
    const complete = expected && expected.protocolVersion === current.protocolVersion && keys.every(key => valid(expected[key]) && valid(current[key]));
    return !complete ? 'IDENTITY_UNAVAILABLE' : keys.every(key => expected[key] === current[key]) ? 'OK' : 'IDENTITY_MISMATCH';
  }
  let connection = { state: 'not-checked' };
  let probe, probeController;
  const transport = { fetchImpl, siteProfile, discoveryTimeoutMs };
  let generation = 0;
  // TEMPORARY_INTENSIFIED_LOGGING_REMOVAL_PRIORITY_HIGH: opt-in local journal.
  let observationTimer;
  // Bind request metadata before the first asynchronous read. A request
  // begun outside recording (or in a retired session) cannot populate a new one.
  function requestRecorder() {
    const { active, sessionId } = journal.status();
    return (code, fields) => {
      if (active && sessionId) void journal.record(code, fields, sessionId).catch(() => {});
    };
  }
  const observer = createWorkflowObserver({ ...observerOptions, desktop, fallbackMs: observationIntervalMs,
    retainFrames: () => journal.status().recordingMode !== 'deidentified',
    onRecord: (frame, sessionId) => journal.workflow(frame, sessionId) });
  // Journal serialization alone leaves a gap while observer.finish() drains
  // pending frames. Order the entire lifecycle, including status reads, here.
  // Frame writes stay on the journal's own queue so finish cannot deadlock.
  let recorderTail = Promise.resolve();
  function recorderTransition(operation) {
    const result = recorderTail.then(operation);
    recorderTail = result.catch(() => {});
    return result;
  }
  async function stopRecorder(reason) {
    clearInterval(observationTimer);
    await observer.finish();
    return journal.stop(reason);
  }
  async function recorderRequest(action, body) {
    if (action === 'stop') return stopRecorder();
    if (action === 'status') return journal.status();
    if (action === 'observations') {
      const status = journal.status();
      if (!status.active) observer.stop();
      // Never replay a previous clinical session's ring to a metadata-only session.
      if (!status.observeDesktop) return { ok: true, active: false, sessionId: status.sessionId,
        status: 'DESKTOP_OBSERVATION_OFF', eventSource: 'off', cursor: 0, gaps: 0, dropped: 0, frames: [] };
      const updates = observer.updates(body.after, body.sessionId);
      return { ok: true, ...updates, ...(status.recordingMode === 'deidentified' ? { frames: [], gaps: 0 } : {}) };
    }
    const page = body.recordingMode === 'deidentified' ? (await portablePage(htmlPath)).profile : undefined;
    const status = await journal.start({ ...body,
      ...(page ? { appVersion: page.appVersion, appBuildId: page.buildId } : {}),
      bridgeBuildId, desktopBuildId: await desktopBuildId() });
    clearInterval(observationTimer);
    if (status.active && status.observeDesktop) observer.start(status.sessionId);
    observationTimer = setInterval(() => {
      if (!journal.status().active) { clearInterval(observationTimer); observer.stop(); return; }
      void journal.record('recorder.heartbeat', {}, status.sessionId).catch(() => {});
    }, observationIntervalMs);
    observationTimer.unref();
    return { ...status, selectionRequired: status.observeDesktop && !desktop.observationBinding?.() };
  }
  const record = (version, result) => {
    if (version === generation) connection = { state: result.ok ? 'connected' : 'unavailable', checkedAt: new Date().toISOString(), code: result.code, authSource: result.authSource };
  };
  const server = createServer(async (request, response) => {
    const send = (status, object) => { response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(object)); };
    if (request.method === 'GET' && ['/connector/health', '/connector/diagnostics'].includes(request.url)) {
      const { profile } = await portablePage(htmlPath);
      let helperId = null, artifactId = null;
      try { helperId = await readDesktopBuildId(); } catch { /* retain read-only diagnostics */ }
      try { artifactId = await readAdvancementHelperId(); } catch { /* unavailable for advancement */ }
      send(200, { ok: true, service, protocolVersion: 1, connectorInstanceId, ownerHash, bridgeBuildId, desktopBuildId: helperId, advancementHelperId: artifactId, pilotLogging: true, readOnly: true, readOnlyScope: 'Iguana upstream', desktopTransfer: true, upstreamEndpoints: ['GET /login.html', 'GET /api_query'], runtime: process.version, pid: process.pid, page: profile, startup, connection }); return;
    }
    if (request.method === 'GET' && request.url === '/favicon.ico') { response.writeHead(204); response.end(); return; }
    if (request.method === 'GET' && ['/', '/index.html'].includes(request.url)) {
      const { html, profile } = await portablePage(htmlPath);
      response.writeHead(profile.ok ? 200 : 500, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      if (!profile.ok) { response.end(startupErrorPage(profile)); return; }
      // **do not remove** — Only emit sig-assist-iguana-server when siteProfile.serverUrl
      // is non-empty; injecting content="" clears the autofilled Iguana base URL in the UI.
      const siteServerUrl = siteProfile?.serverUrl?.trim();
      const siteChannel = siteProfile?.channel?.trim();
      const profileMeta = [
        '<meta name="sig-assist-local-connector" content="pilot-v1">',
        ...(siteServerUrl ? [`<meta name="sig-assist-iguana-server" content="${escapeHtml(siteServerUrl)}">`] : []),
        ...(siteChannel ? [`<meta name="sig-assist-iguana-channel" content="${escapeHtml(siteChannel)}">`] : []),
      ].join('');
      const localHtml = html.replace('</head>', () => `${profileMeta}</head>`);
      if (startup.fallbackFrom) {
        const info = JSON.stringify(startup).replace(/</g, '\\u003c');
        response.end(localHtml.replace('</body>', `<script type="application/json" id="sig-assist-connector-startup">${info}</script><aside id="sig-assist-port-notice" role="status" style="position:fixed;bottom:16px;left:16px;right:16px;z-index:9999;background:#fff8dd;color:#292211;border:1px solid #b69539;padding:12px;border-radius:8px;font:14px system-ui">Connector opened on port ${startup.actualPort} because port ${startup.fallbackFrom} is unavailable. Saved browser cases belong to their original address. To return to that address, close your earlier Sig-Assist connector window and relaunch. <button id="sig-assist-dismiss-port-notice" type="button">Dismiss</button></aside></body>`));
      } else response.end(localHtml);
      return;
    }
    if (request.method === 'POST' && /^\/connector\/pilot\/(status|start|stop|events|order-events|checkpoint|export|bundle|observations)$/.test(request.url ?? '')) {
      if (request.headers['content-type'] !== 'application/json' || (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) || request.headers['sec-fetch-site'] === 'cross-site') {
        send(403, { ok: false, error: 'Open this recorder through its local Sig-Assist connector.' }); return;
      }
      try {
        const body = JSON.parse(await limitedText(request, 512 * 1024));
        const action = request.url.split('/').pop();
        if (['start', 'stop', 'status', 'observations'].includes(action)) {
          send(200, await recorderTransition(() => recorderRequest(action, body)));
          return;
        }
        if (action === 'order-events') { send(200, await journal.orderEvents(body)); return; }
        if (action === 'events') { send(200, await journal.ingest(body)); return; }
        if (action === 'checkpoint') { await journal.record('checkpoint', body); observer.request(); send(200, journal.status()); return; }
        if (action === 'bundle') { send(200, await journal.saveBundle()); return; }
        const exported = await journal.export();
        response.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${exported.metadata.recordingMode === 'deidentified' ? 'SIG-ASSIST-DEIDENTIFIED' : 'SIG-ASSIST-PRIVATE'}-${randomUUID()}.jsonl"` });
        response.write(JSON.stringify({ code: 'session.manifest', ...exported.metadata }) + '\n');
        const privateChunks = async function* () {
          for (const file of exported.files) if (file.bytes > 0) {
            yield* createReadStream(file.filename, { end: file.bytes - 1 });
          }
        };
        const chunks = exported.metadata.recordingMode === 'deidentified' ? deidentifiedBundleRows(exported.files) : privateChunks();
        for await (const chunk of chunks) {
          if (response.destroyed) return;
          if (!response.write(chunk)) await new Promise(resolve => { response.once('drain', resolve); response.once('close', resolve); });
        }
        response.end();
      } catch {
        if (response.headersSent) response.destroy();
        else send(400, { ...journal.status(), ok: false, error: 'Pilot logging operation failed. Check recording status and the configured file destination.' });
      }
      return;
    }
    if (request.method === 'GET' && request.url?.startsWith('/connector/fullauto/fixture-image/')) {
      const id = request.url.slice('/connector/fullauto/fixture-image/'.length);
      if (!imageIdPattern.test(id) || request.headers['sec-fetch-site'] === 'cross-site' || (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`)) { send(404, { ok: false }); return; }
      pruneImages();
      const item = fullAutoImages.get(id);
      if (!item) { send(404, { ok: false }); return; }
      response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' });
      response.end(item.image); return;
    }
    if (request.method === 'POST' && request.url === '/connector/fullauto/fixture-image') {
      if (request.headers['content-type'] !== 'application/json' || (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) || request.headers['sec-fetch-site'] === 'cross-site') { send(403, { ok: false }); return; }
      try {
        const body = JSON.parse(await limitedText(request, 2048));
        if (body?.synthetic !== true || body?.optIn !== true || typeof body.incidentId !== 'string' || !imageIdPattern.test(body.incidentId) ||
            !['field_recalculated', 'route_policy_unknown'].includes(body.scenario)) { send(400, { ok: false, code: 'CAPTURE_UNAVAILABLE' }); return; }
        pruneImages();
        if (fullAutoImages.has(body.incidentId) || fullAutoCaptureBusy) { send(200, { ok: false, code: 'CAPTURE_UNAVAILABLE' }); return; }
        fullAutoCaptureBusy = true;
        let timer;
        try {
          const capture = Promise.resolve().then(() => captureFixtureImage(body.scenario));
          // A timeout must not release the single-flight gate while the helper
          // is still running. Late results are never stored.
          void capture.then(() => { fullAutoCaptureBusy = false; }, () => { fullAutoCaptureBusy = false; });
          const image = await Promise.race([capture, new Promise(resolve => { timer = setTimeout(() => resolve(null), 3500); })]);
          if (response.destroyed || !Buffer.isBuffer(image) || image.length < 33 || image.length > 256 * 1024 ||
              !image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || image.toString('ascii',12,16) !== 'IHDR' ||
              image.readUInt32BE(16) !== 640 || image.readUInt32BE(20) !== 320) {
            if (!response.destroyed) send(200, { ok: false, code: 'CAPTURE_UNAVAILABLE' }); return;
          }
          while (fullAutoImages.size >= 16) dropImage(fullAutoImages.keys().next().value);
          const expiresAt = imageNow() + imageTtlMs;
          const expiry = setTimeout(() => dropImage(body.incidentId), imageTtlMs); expiry.unref();
          fullAutoImages.set(body.incidentId, { image, expiresAt, timer: expiry });
          send(200, { ok: true, code: 'SYNTHETIC_FIXTURE_RENDER', expiresAt });
        } catch { if (!response.destroyed) send(200, { ok: false, code: 'CAPTURE_UNAVAILABLE' }); }
        finally { clearTimeout(timer); }
      } catch { send(400, { ok: false, code: 'CAPTURE_UNAVAILABLE' }); }
      return;
    }
    if (request.method === 'POST' && request.url === '/connector/fullauto/dry-run') {
      if (request.headers['content-type'] !== 'application/json' || (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) || request.headers['sec-fetch-site'] === 'cross-site') { send(403, { ok: false }); return; }
      try {
        const body = JSON.parse(await limitedText(request, 2048));
        // The endpoint never calls desktop(), never accepts supplied UIA
        // selectors or snapshots, and cannot target a workstation window.
        const result = body?.synthetic === true ? runFullAutoFixtureDryRun(body) : null;
        if (!result) { send(400, { ok: false }); return; }
        send(200, { ok: true, result });
      } catch { send(400, { ok: false }); }
      return;
    }
    if (request.method === 'POST' && ['/connector/fullauto/gap', '/connector/fullauto/gaps'].includes(request.url)) {
      if (request.headers['content-type'] !== 'application/json' || (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) || request.headers['sec-fetch-site'] === 'cross-site') {
        send(403, { ok: false }); return;
      }
      try {
        const body = JSON.parse(await limitedText(request, 8192));
        pruneImages();
        if (request.url.endsWith('/gaps') && body?.report === undefined) {
          send(200, { ok: true, reports: [...fullAutoGapReports.values()], imageIds: [...fullAutoImages.keys()] }); return;
        }
        const report = sanitizeFullAutoGap(request.url.endsWith('/gaps') ? body.report : body);
        if (!report) { send(400, { ok: false }); return; }
        pruneImages();
        // Never claim capture success without the connector's local artifact.
        if (report.captureStatus === 'captured_local' && !fullAutoImages.has(report.incidentId)) { report.captureStatus = 'unavailable'; report.captureKind = 'none'; }
        const existing = fullAutoGapReports.get(report.incidentId);
        if (existing && existing.technicianOutcome !== 'dismissed' && report.technicianOutcome === 'dismissed') {
          send(200, { ok: true, report: existing }); return;
        }
        if (existing?.captureStatus === 'unavailable' && report.captureStatus === 'captured_local') { report.captureStatus = 'unavailable'; report.captureKind = 'none'; }
        fullAutoGapReports.set(report.incidentId, report);
        while (fullAutoGapReports.size > 100) fullAutoGapReports.delete(fullAutoGapReports.keys().next().value);
        send(200, { ok: true, report });
      } catch { send(400, { ok: false }); }
      return;
    }
    if (request.method === 'POST' && request.url === '/connector/desktop/advancement-check') {
      // Read-only preflight; no advancement or helper dispatch is enabled here.
      // Process Request repeats this comparison after acquiring the desktop lock.
      if (request.headers['content-type'] !== 'application/json' || (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) || request.headers['sec-fetch-site'] === 'cross-site') {
        send(403, { ok: false, reason: 'INVALID_ORIGIN' }); return;
      }
      try {
        const expected = JSON.parse(await limitedText(request, 4096));
        const current = await advancementIdentity();
        const reason = compareIdentity(expected, current);
        send(200, reason === 'OK' ? { ok: true, identity: current, advancementEnabled: false }
          : { ok: false, reason, advancementEnabled: false });
      } catch {
        send(200, { ok: false, reason: 'IDENTITY_UNAVAILABLE', advancementEnabled: false });
      }
      return;
    }
    // Mutating queue dispatch is separate from the passive observer and the
    // fixture routes. Reject non-browser POSTs and cross-origin form submissions.
    const localPage = () => request.headers['content-type'] === 'application/json' &&
      ['127.0.0.1', 'localhost'].some(host => request.headers.host === host + ':' + request.socket.localPort) &&
      request.headers.origin === 'http://' + request.headers.host && request.headers['sec-fetch-site'] === 'same-origin';
    const journalRecord = requestRecorder();
    if (request.method === 'POST' && request.url === '/connector/desktop/process-request') {
      if (!localPage()) { send(403, { ok: false, attempted: false, code: 'INVALID_ORIGIN' }); return; }
      try {
        const body = JSON.parse(await limitedText(request, 4096));
        const valid = async () => {
          const current = await advancementIdentity();
          return !response.destroyed && compareIdentity(body.identity, current) === 'OK';
        };
        const started = Date.now();
        journalRecord('desktop.begin', { operation: 'process-request' });
        const result = await desktop('process-request', body, valid);
        journalRecord('desktop.end', { operation: 'process-request', outcome: result.ok ? 'ok' : 'failed',
          attempted: result.attempted, verified: result.verified === true, uncertain: result.uncertain === true,
          destinationPage: result.page, destinationEvidence: result.destinationEvidence, durationMs: Date.now() - started });
        send(200, result);
      } catch { send(400, { ok: false, uncertain: true, code: 'CHECK_FRAMEWORK' }); }
      return;
    }
    if (request.method === 'POST' && /^\/connector\/desktop\/(detect|inspect|target|send|entry-fields|fill|docutrack|dataset-snapshot)$/.test(request.url ?? '')) {
      // Local UI writes require a JSON request from this served page, never a
      // form POST from another site. No CORS access is granted.
      if (request.headers['content-type'] !== 'application/json' || (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) || request.headers['sec-fetch-site'] === 'cross-site') {
        send(403, { ok: false, error: 'Open Sig-Assist through this local connector to use Framework integration.' }); return;
      }
      try {
        const action = request.url.split('/').pop(); const body = JSON.parse(await limitedText(request, 64 * 1024)); const started = Date.now();
        if (body.processOnce === true && !localPage()) { send(403, { ok: false, code: 'INVALID_ORIGIN' }); return; }
        journalRecord('desktop.begin', { operation: action, orderRef: journal.pseudonym(body.pon) });
        const result = await desktop(action, body);
        if (action === 'detect' && result.ok) observer.refreshSelection();
        journalRecord('desktop.end', { operation: action, outcome: result.ok ? 'ok' : 'failed', durationMs: Date.now() - started, uncertain: result.uncertain, verified: result.verified, count: result.pons?.length, orderRef: journal.pseudonym(result.pon || body.pon) });
        send(200, result);
      }
      catch { send(400, { ok: false, error: 'Invalid desktop request.' }); }
      return;
    }
    if (request.method !== 'POST' || request.url !== '/connector/query') { send(404, { ok: false, error: 'Unknown local connector endpoint.' }); return; }
    const requestId = randomUUID(); const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    response.on('close', () => { if (!response.writableEnded) controller.abort(); });
    let config, version;
    try {
      config = JSON.parse(await limitedText(request, 64 * 1024));
      if (config.serverUrl === '') {
        if (!siteProfile?.serverUrl) throw new Error('Enter the Iguana base URL in Live connection settings.');
        config.serverUrl = siteProfile.serverUrl;
      }
      const query = makeQuery(config);
      if (sameServer(config, siteProfile) && config.channel === siteProfile.channel) version = ++generation;
      log('query.begin', { requestId, method: 'GET', endpoint: '/api_query', hasFilter: !!query.params.filter, limit: Number(query.params.limit) });
      journalRecord('connector.begin', { hasFilter: !!config.filter, limit: Number(config.limit) });
      const { body, ...upstream } = await executeQuery(config, { ...transport, signal: controller.signal }, query);
      const result = { requestId, bridgeBuildId, runtime: process.version, ...upstream, elapsedMs: Date.now() - started };
      record(version, upstream);
      log('query.end', result);
      journalRecord('connector.end', { outcome: upstream.ok ? 'ok' : 'failed', durationMs: Date.now() - started, httpStatus: upstream.status });
      // Manual searches can point elsewhere. A configured connector must
      // never accept an armed lookup from a different server or channel.
      const configuredLookup = (!siteProfile?.serverUrl || sameServer(config, siteProfile))
        && (!siteProfile?.channel || config.channel === siteProfile.channel);
      const receipt = upstream.ok && configuredLookup && config.phaseToken && localPage() && !config.before &&
        desktop.noteQuery?.(config.phaseToken, config.filter, requestId);
      send(200, { ...result, ...(upstream.ok ? { body } : {}), ...(receipt ? { receipt } : {}) });
    } catch (error) {
      const code = controller.signal.aborted ? 'TIMEOUT_OR_STOPPED' : error.cause?.code ?? error.code ?? 'CONNECTOR_ERROR';
      // Fetch exceptions may contain credential-bearing URLs. Export only a safe category.
      const message = config?.authMode === 'login-page' ? unavailableMessage
        : code === 'TIMEOUT_OR_STOPPED' ? 'Iguana request timed out or was stopped.' : code === 'ENOTFOUND' ? 'Iguana hostname could not be resolved from this computer.' : code === 'ECONNREFUSED' ? 'Iguana refused the connection; check host and port.' : code === 'CONNECTOR_ERROR' && error.message && !error.message.includes('http') ? error.message : `Iguana request failed (${code}); check network, URL, account, or TLS configuration.`;
      record(version, { ok: false, code });
      log('query.failed', { requestId, code, error: message, elapsedMs: Date.now() - started });
      journalRecord('connector.failed', { outcome: 'failed', durationMs: Date.now() - started, reason: code });
      send(200, { requestId, ok: false, code, error: message, elapsedMs: Date.now() - started });
    } finally { clearTimeout(timer); }
  });
  server.confirmConnection = () => {
    if (probe) return probe;
    probeController = new AbortController();
    const timer = setTimeout(() => probeController.abort(), timeoutMs);
    const version = ++generation;
    connection = { state: 'checking' };
    probe = Promise.resolve().then(async () => {
      try {
        if (!siteProfile?.serverUrl || !siteProfile?.channel) throw Object.assign(new Error('Missing site profile'), { code: 'SITE_PROFILE_UNAVAILABLE' });
        const day = new Date(); day.setDate(day.getDate() - 1); day.setHours(0, 0, 0, 0);
        const pad = n => String(n).padStart(2, '0');
        const config = { serverUrl: siteProfile.serverUrl, channel: siteProfile.channel, authMode: 'login-page', after: `${day.getFullYear()}/${pad(day.getMonth() + 1)}/${pad(day.getDate())} 00:00:00`, limit: 1 };
        const result = await executeQuery(config, { ...transport, signal: probeController.signal });
        // The probe neither returns order content nor touches the review queue.
        record(version, result);
      } catch (error) {
        record(version, { ok: false, code: probeController.signal.aborted ? 'TIMEOUT_OR_STOPPED' : error.cause?.code ?? error.code ?? 'CONNECTION_CHECK_FAILED' });
      } finally { clearTimeout(timer); probe = undefined; }
      return connection;
    });
    return probe;
  };
  server.on('close', () => { for (const id of fullAutoImages.keys()) dropImage(id); probeController?.abort(); void recorderTransition(() => stopRecorder('CONNECTOR_CLOSED')); });
  return server;
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const failed = error => { server.off('listening', ready); reject(error); };
    const ready = () => { server.off('error', failed); resolve(server.address().port); };
    server.once('error', failed); server.once('listening', ready); server.listen(port, '127.0.0.1');
  });
}
async function matchingBridge(port, pageSha256, ownerHash) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/connector/health`, { signal: AbortSignal.timeout(500), redirect: 'error' });
    if (!response.ok) return false;
    const health = JSON.parse(await limitedText(response.body, 32 * 1024));
    return health.service === service && health.protocolVersion === 1 && health.readOnly === true && health.ownerHash === ownerHash && health.bridgeBuildId === bridgeBuildId && health.desktopBuildId === await desktopBuildId() && health.page?.ok === true && health.page.sha256 === pageSha256;
  } catch { return false; }
}
// A second launch must neither stop an unrelated listener nor open an old build.
// Reuse a matching bridge; otherwise search nearby ports, then let Windows pick.
export async function startBridge({ port = 4190, htmlPath = defaultHtmlPath(), onNotice = console.log, checkConnectionOnStart = false, siteProfile = loadSiteProfile(), fetchImpl = fetch, ownerHash = connectorOwnerHash() } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('SIG_ASSIST_CONNECTOR_PORT must be an integer from 0 to 65535.');
  const { profile } = await portablePage(htmlPath);
  const candidates = port === 0 ? [0] : [...Array.from({ length: Math.min(20, 65536 - port) }, (_, i) => port + i), 0];
  for (const candidate of candidates) {
    const startup = { requestedPort: port };
    const server = createBridge({ htmlPath, startup, siteProfile, fetchImpl, ownerHash });
    try {
      const actualPort = await listen(server, candidate);
      Object.assign(startup, { actualPort, ...(port && actualPort !== port ? { fallbackFrom: port } : {}) });
      if (startup.fallbackFrom) onNotice(`Port ${port} is unavailable. Using port ${actualPort}. Saved browser cases stay at their original address; close your earlier Sig-Assist connector and relaunch to return there.`);
      if (checkConnectionOnStart) {
        void server.confirmConnection();
        if (process.platform === 'win32') void helperExecutable().catch(() => {});
      }
      return { server, reused: false, port: actualPort, url: `http://127.0.0.1:${actualPort}/` };
    } catch (error) {
      if (error.code !== 'EADDRINUSE' && !(error.code === 'EACCES' && candidate !== 0)) throw error;
      if (profile.ok && await matchingBridge(candidate, profile.sha256, ownerHash)) {
        onNotice(`Reusing the matching Sig-Assist connector already running on port ${candidate}. Keep its original console window open.`);
        return { server: null, reused: true, port: candidate, url: `http://127.0.0.1:${candidate}/` };
      }
      onNotice(error.code === 'EACCES' ? `Port ${candidate} is reserved or unavailable to this account. Checking another local port.` : `Port ${candidate} is busy and does not match this Sig-Assist build. Checking another port.`);
    }
  }
  throw new Error('No local connector port could be opened.');
}

if (sameEntrypoint(process.argv[1], fileURLToPath(import.meta.url))) {
  const port = Number(process.env.SIG_ASSIST_CONNECTOR_PORT ?? 4190);
  const htmlFlag = process.argv.indexOf('--html') >= 0 ? process.argv[process.argv.indexOf('--html') + 1] : undefined;
  const pageFlag = process.argv.indexOf('--page') >= 0 ? process.argv[process.argv.indexOf('--page') + 1] : undefined;
  let htmlPath = (htmlFlag && !htmlFlag.startsWith('--') ? htmlFlag : undefined)
    || (pageFlag && !pageFlag.startsWith('--') ? pageFlag : undefined)
    || process.env.SIG_ASSIST_HTML_PATH;
  if (!htmlPath) {
    const candidates = [
      path.join(here, 'index.html'),
      path.join(here, '../windows-demo/index.html'),
      path.join(process.cwd(), 'index.html'),
      path.join(process.cwd(), 'windows-demo', 'index.html'),
    ];
    for (const candidate of candidates) {
      try {
        await access(candidate);
        htmlPath = candidate;
        break;
      } catch { /* try next candidate */ }
    }
  }
  if (!htmlPath) htmlPath = defaultHtmlPath();
  try {
    const { profile } = await portablePage(htmlPath);
    log('startup.page', { bridgeBuildId, runtime: process.version, ...profile });
    const { url, reused } = await startBridge({ port, htmlPath, checkConnectionOnStart: true });
    console.log(`Sig-Assist read-only Iguana connector: ${url}\n${reused ? 'The existing connector remains running.' : 'Keep this window open. Stop with Ctrl+C.'} The order connection is checked automatically; use Sig-Assist normally.`);
    if (process.platform === 'win32' && !process.argv.includes('--no-browser')) spawn('cmd.exe', ['/d', '/c', 'start', '', url], { stdio: 'ignore' });
  } catch (error) {
    console.error(`Connector could not start: ${error.code ? `${error.code}: ` : ''}${error.message}`); process.exitCode = 1;
  }
}
