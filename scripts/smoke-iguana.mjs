import { chromium } from 'playwright';
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createBridge } from './iguana-bridge.mjs';
import { createDesktopSession } from './framework-desktop.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Compile trusted synthetic fixtures; never execute code from a capture.
const fixtureBundle = await build({ entryPoints: [path.join(root, 'tests/iguanaFixtures.ts')], bundle: true, write: false, platform: 'node', format: 'esm' });
const { fourLogHar, newRx, attributeExport } = await import(`data:text/javascript;base64,${Buffer.from(fixtureBundle.outputFiles[0].text).toString('base64')}`);
const harFlag = process.argv.indexOf('--har');
const suppliedHar = harFlag >= 0 ? await readFile(process.argv[harFlag + 1]) : undefined;
const servers = [];
let browser;
async function listen(server) { servers.push(server); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); return `http://127.0.0.1:${server.address().port}`; }
try {
  browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, executablePath: process.platform === 'win32' ? undefined : process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, headless: true });
  const offline = await browser.newContext();
  const page = await offline.newPage(); const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  await page.goto(pathToFileURL(path.join(root, 'windows-demo/index.html')).href);
  await page.locator('#sig-assist-startup').waitFor({ state: 'hidden' });
  await page.getByText('Capture import and diagnostics', { exact: true }).click();
  await page.getByLabel('Import Iguana capture').setInputFiles({ name: 'synthetic.har', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fourLogHar())) });
  await page.getByText(/Capture imported: 4 logs · 1 added · 1 duplicates · 0 need investigation/).waitFor();
  assert.equal(await page.locator('section[aria-label="Orders"] li').count(), 1);
  assert.equal(await page.getByLabel('Final SIG · editable, uppercase').inputValue(), '1T PO BID FOR EXAMPLE SYMPTOMS');
  await page.getByText('0900, 2100', { exact: true }).waitFor();
  await page.getByLabel('Final SIG · editable, uppercase').fill('1T PO BID TECHNICIAN EDIT');
  await page.getByRole('checkbox', { name: /I matched the order and checked/ }).check();
  await page.getByLabel('Import Iguana capture').setInputFiles({ name: 'synthetic.har', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fourLogHar())) });
  await page.getByText(/Capture imported: 4 logs · 0 added · 2 duplicates/).waitFor();
  assert.equal(await page.getByLabel('Final SIG · editable, uppercase').inputValue(), '1T PO BID TECHNICIAN EDIT');
  assert.equal(await page.getByRole('button', { name: 'Copy reviewed SIG', exact: true }).isDisabled(), false);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export connector diagnostics', exact: true }).click();
  const download = await downloadPromise;
  const diagnostic = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(diagnostic.format, 'sig-assist-summary-connector');
  assert.equal(diagnostic.redacted, true);
  assert.equal(diagnostic.connection, undefined);
  assert.equal(diagnostic.queue, undefined);
  assert.doesNotMatch(JSON.stringify(diagnostic), /DEMO-PON|synthetic-msg|never-export-this/);
  await page.getByText('Private connector export (contains patient data)', { exact: true }).click();
  const privateDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export private connector data' }).click();
  const backup = JSON.parse(await readFile(await (await privateDownload).path(), 'utf8'));
  assert.equal(backup.format, 'sig-assist-iguana-diagnostics');
  assert.ok(diagnostic.events.some(event => event.stage === 'intake.duplicate'));
  assert.ok(backup.queue[0].metadata.messageIds.includes('synthetic-msg-1'));
  assert.equal(JSON.stringify(backup).includes('never-export-this'), false);
  await page.waitForTimeout(650);
  await page.reload();
  await page.getByRole('button').filter({ has: page.getByText('DEMO-PON-1', { exact: true }) }).click();
  await page.getByText('0900, 2100', { exact: true }).waitFor();
  if (suppliedHar) {
    await page.getByText('Capture import and diagnostics', { exact: true }).click();
    await page.getByRole('button', { name: 'Clear orders', exact: true }).click();
    await page.getByLabel('Import Iguana capture').setInputFiles({ name: 'provided.har', mimeType: 'application/json', buffer: suppliedHar });
    await page.getByText(/Capture imported: 4 logs · 1 added · 1 duplicates · 0 need investigation/).waitFor();
    assert.equal(await page.locator('section[aria-label="Orders"] li').count(), 1);
    await page.getByText('0900, 2100', { exact: true }).waitFor();
    // Do not print patient/order data from the supplied capture.
    console.log('Provided HAR: four details imported as one matching order; structured schedule preserved.');
  }
  await offline.close();

  let requestCount = 0; let saturated = false;
  const upstream = await listen(createServer((request, response) => {
    assert.equal(request.method, 'GET');
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/login.html') {
      response.setHeader('Content-Type', 'text/html'); response.end('<form><input name="username"><input name="password"></form>'); return;
    }
    assert.equal(url.pathname, '/api_query');
    assert.equal(url.searchParams.get('username'), 'demo');
    assert.equal(url.searchParams.get('password'), 'test-secret');
    requestCount++;
    const entries = saturated ? 1 : 2;
    response.setHeader('Content-Type', 'application/xml');
    const payload = newRx({ directions: 'Give 1 tablet by mouth twice daily', primaryDiagnosis: 'Coronary artery disease' });
    response.end(attributeExport(Array.from({ length: entries }, () => ({ payload, channel: 'SyntheticCable', time: '2026-10-02 01:00:00.000' }))));
  }));
  const siteProfile = { serverUrl: 'http://synthetic-iguana.invalid:6543', channel: 'SyntheticCable', fallbackCredentials: { username: 'demo', password: 'test-secret' } };
  const app = createBridge({ siteProfile, fetchImpl: (url, options) => {
    assert.equal(url.origin, siteProfile.serverUrl);
    return fetch(new URL(url.pathname + url.search, upstream), options);
  } });
  const bridge = await listen(app);
  assert.equal((await app.confirmConnection()).state, 'connected');
  const live = await browser.newContext(); const livePage = await live.newPage();
  livePage.on('pageerror', error => errors.push(error.message));
  await livePage.goto(bridge);
  await livePage.locator('#sig-assist-startup').waitFor({ state: 'hidden' });
  await livePage.getByRole('button', { name: 'Load recent E-Rx', exact: true }).click();
  await livePage.getByText('Search complete: 2 logs · 1 added · 1 matching. Choose a matching E‑Rx below.', { exact: true }).waitFor();
  await livePage.locator('section[aria-label="Orders"]').getByRole('button').click();
  await livePage.getByText('Live connection settings', { exact: true }).click();
  assert.equal(await livePage.getByLabel('Iguana base URL', { exact: true }).inputValue(), siteProfile.serverUrl);
  assert.equal(await livePage.getByLabel('Channel', { exact: true }).inputValue(), siteProfile.channel);
  assert.equal(await livePage.getByLabel('Username', { exact: true }).inputValue(), '');
  assert.equal(await livePage.getByLabel('Password', { exact: true }).inputValue(), '');
  assert.equal(await livePage.getByLabel('Authentication mode', { exact: true }).inputValue(), 'login-page');
  const yesterday = await livePage.evaluate(() => {
    const date = new Date(); date.setDate(date.getDate() - 1);
    return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')} 00:00:00`;
  });
  assert.equal(await livePage.getByLabel('After · Iguana server time', { exact: true }).inputValue(), yesterday);
  await livePage.getByLabel('After · Iguana server time', { exact: true }).fill('2026/10/02 00:00:00');
  await livePage.getByRole('button', { name: 'Fetch once', exact: true }).click();
  await livePage.getByText(/Last fetch: 2 logs · 0 added · 0 need investigation/).waitFor();
  assert.equal(await livePage.locator('section[aria-label="Orders"] li').count(), 1);
  await livePage.getByText('0900, 2100', { exact: true }).waitFor();
  const liveDownloadPromise = livePage.waitForEvent('download');
  await livePage.getByText('Capture import and diagnostics', { exact: true }).click();
  await livePage.getByText('Private connector export (contains patient data)', { exact: true }).click();
  await livePage.getByRole('button', { name: 'Export private connector data', exact: true }).click();
  const liveDownload = await liveDownloadPromise;
  const liveDiagnostic = JSON.parse(await readFile(await liveDownload.path(), 'utf8'));
  assert.ok(liveDiagnostic.events.some(event => event.stage === 'transport.response' && event.details.status === 200));
  assert.equal(liveDiagnostic.connection.cursor, '2026/10/02 00:59:58');
  assert.equal(JSON.stringify(liveDiagnostic).includes('test-secret'), false);
  await livePage.getByText('Live connection settings', { exact: true }).click();
  await livePage.getByLabel('PON, patient reference, facility or drug', { exact: true }).fill('DEMO-PON-1');
  await livePage.getByRole('button', { name: 'Find E-Rx', exact: true }).click();
  await livePage.getByText('Search complete: 2 logs · 0 added · 1 matching. Choose a matching E‑Rx below.', { exact: true }).waitFor();
  assert.equal(await livePage.getByLabel('Final SIG · editable, uppercase').count(), 0);
  await livePage.locator('section[aria-label="Orders"]').getByRole('button').click();
  assert.equal(await livePage.getByLabel('Final SIG · editable, uppercase').inputValue(), '1T PO BID FCAD');
  await livePage.getByText('Live connection settings', { exact: true }).click();
  saturated = true;
  await livePage.getByLabel('Log limit · 1–5000', { exact: true }).fill('1');
  await livePage.getByRole('button', { name: 'Start polling', exact: true }).click();
  await livePage.getByText('Paused: log query limit reached. Narrow the time window or increase the limit.', { exact: true }).waitFor();
  const beforeWait = requestCount; await livePage.waitForTimeout(100); assert.equal(requestCount, beforeWait);
  assert.deepEqual(errors, []);
  // Exercise the packaged chooser through the HTTP bridge. An earlier page
  // is full and contains an unrelated order with the site code in its PON.
  const actions = [], windows = [];
  // A high-volume minute can fill the two-minute retry before the
  // incoming order. Exercise chronological truncation at the default cap.
  const dense = Array.from({ length: 1250 }, (_, i) => ({
    time: '2026-12-02 04:18:' + String(2 + Math.floor(i / 25)).padStart(2, '0') + '.000',
    payload: i === 0 ? '<Message><Body><NewRx>' : 'Synthetic status',
  }));
  dense.push({ time: '2026-12-02 04:20:01.000', payload: newRx({ id: 'dense', pon: 'SYN-TARGET' }) });
  const desktop = createDesktopSession({ run: async ({ action }) => {
    actions.push(action);
    return { ok: true, pons: [], openErxWindows: 1, diagnostics: { windows: [{
      openErx: true, title: 'Synthetic (DEMO-SITE)',
      controls: [
        ['MessageReceivedTextbox', '12/2/2026 4:20:01 AM'], ['MessageReceivedTextbox', '12/02/2026 04:20:01'],
        ['MessageTypeTextbox', 'New Prescription Request'], ['CurrentFolder', 'Process - 03'],
      ].map(([name, value]) => ({ name, value, inOpenErx: true })),
    }] } };
  } });
  const recoveryBridge = await listen(createBridge({ siteProfile, desktop, fetchImpl: async url => {
    if (url.pathname === '/login.html') return new Response('<form><input name="username"><input name="password"></form>', { headers: { 'content-type': 'text/html' } });
    const params = url.searchParams;
    windows.push([url.pathname, params.get('after'), params.get('before'), params.get('limit'), params.get('filter')]);
    const batch = params.get('limit') === '1000' ? dense.filter(item => {
      const stamp = item.time.replace(/-/g, '/');
      return stamp >= params.get('after') && stamp < params.get('before');
    }).slice(0, 1000) : windows.length === 1 ? [
      { payload: newRx({ id: 'far', pon: 'SYN-FAR' }), time: '2026-12-02 04:09:00.000' },
      { payload: newRx({ id: 'wrong', pon: 'DEMO-SITE-IN-PON' }).replace('>DEMO-SITE<', '>OTHER-SITE<'), time: '2026-12-02 04:11:00.000' },
    ] : [{ payload: newRx({ id: 'near', pon: 'SYN-NEAR' }), time: '2026-12-02 04:20:00.750' }];
    return new Response(attributeExport(batch.map(item => ({ ...item, channel: siteProfile.channel }))), { headers: { 'content-type': 'application/xml' } });
  } }));
  const recoveryPage = await browser.newPage({ timezoneId: 'America/Los_Angeles' });
  recoveryPage.on('pageerror', error => errors.push(error.message));
  await recoveryPage.goto(recoveryBridge);
  await recoveryPage.getByText('Live connection settings', { exact: true }).click();
  await recoveryPage.getByLabel(/Log limit/).fill('2');
  await recoveryPage.getByRole('button', { name: 'Detect open E-Rx' }).click();
  await recoveryPage.getByText(/results may be incomplete/i).waitFor();
  assert.deepEqual(windows, [
    ['/api_query', '2026/12/02 04:05:01', '2026/12/02 04:35:01', '2', null],
    ['/api_query', '2026/12/02 04:18:01', '2026/12/02 04:22:01', '2', null],
  ]);
  const cards = await recoveryPage.getByRole('region', { name: 'Orders' }).getByRole('button').allTextContents();
  assert.equal(cards.length, 2);
  assert.match(cards[0], /SYN-NEAR.*04:20:00\.750/);
  assert.match(cards[1], /SYN-FAR/);
  assert.equal(await recoveryPage.getByLabel('Final SIG · editable, uppercase').count(), 0);
  await recoveryPage.getByLabel(/Log limit/).fill('1000');
  await recoveryPage.getByRole('button', { name: 'Detect open E-Rx' }).click();
  await recoveryPage.getByText('SYN-TARGET', { exact: true }).waitFor();
  assert.equal(windows.length, 7);
  assert.deepEqual(windows[4], ['/api_query', '2026/12/02 04:19:51', '2026/12/02 04:20:11', '1000', null]);
  assert.match(await recoveryPage.getByRole('alert').filter({ hasText: 'Unreadable messages' }).innerText(), /Unreadable messages 1 · Other holds 0/);
  assert.equal(await recoveryPage.getByRole('region', { name: 'Orders' }).getByRole('button').count(), 1);
  assert.equal(await recoveryPage.getByLabel('Final SIG · editable, uppercase').count(), 0);
  await recoveryPage.getByText('Capture import and diagnostics', { exact: true }).click();
  const searchExport = recoveryPage.waitForEvent('download');
  await recoveryPage.getByRole('button', { name: 'Export connector diagnostics', exact: true }).click();
  const report = JSON.parse(await readFile(await (await searchExport).path(), 'utf8'));
  const lookup = report.events.filter(e => e.stage === 'lookup.results').at(-1).details;
  assert.equal(lookup.requests, 5);
  assert.equal(lookup.cappedPages, 3);
  assert.equal(lookup.overlaps, 2000);
  assert.equal(report.summary.unreadableMessages, 1);
  async function recoveryDownload(name) {
    const pending = recoveryPage.waitForEvent('download');
    await recoveryPage.getByRole('button', { name, exact: true }).click();
    return JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  }
  const scan = await recoveryDownload('Download PON detection report');
  assert.equal(scan.format, 'sig-assist-summary-desktop');
  assert.equal(scan.windows[0].openErx, true);
  assert.doesNotMatch(JSON.stringify(scan), /DEMO-SITE|Process - 03|12\/2\/2026|New Prescription Request/);
  await recoveryPage.getByText('Framework detection help', { exact: true }).click();
  await recoveryPage.getByText('Private desktop export (contains patient data)', { exact: true }).click();
  const fullScan = await recoveryDownload('Save private copy of last desktop scan');
  assert.equal(fullScan.evidence.windows[0].title, 'Synthetic (DEMO-SITE)');
  assert.equal(fullScan.evidence.windows[0].controls.at(-1).value, 'Process - 03');
  await recoveryPage.getByTitle('Open Diagnostic Trace Logs').click();
  const trace = await recoveryDownload('Export Bundle');
  assert.equal(trace.format, 'sig-assist-summary-trace');
  assert.ok(trace.events.length > 0);
  assert.doesNotMatch(JSON.stringify(trace), /DEMO-SITE|SYN-TARGET|traceId|timestamp|message|stack/);
  assert.deepEqual(actions, ['detect', 'detect']);
  assert.deepEqual(errors, []);
  await recoveryPage.close();
  console.log('Hidden grid recovery passed through the packaged page and connector with technician selection pending.');
  // Exercise the real page, HTTP origin checks, exact lookup receipt, single-use
  // session and preflight together. Only the two external providers are mocked.
  const operations = [];
  let showDirections = false;
  let showWarning = false;
  let missingRow = false;
  let wrongBinding = false;
  let flaggedDraft = false;
  const queueBinding = { pon: 'SYN-ONCE', messageId: 'SYNTHETIC-MESSAGE', sender: 'DEMO-SENDER', facility: 'DEMO-SITE' };
  const phaseDesktop = createDesktopSession({ run: async input => {
    operations.push(input.action);
    if (input.action === 'queue-window') {
      if (showWarning) return { ok: true, queueHold: 'QUEUE_WARNING', queueWarning: 'NESTED_WINDOW',
        pon: queueBinding.pon, pons: [queueBinding.pon], openErxWindows: 1,
        diagnostics: { windows: [{ openErx: true, title: 'PRIVATE-WINDOW', controls: [
          { id: 'PRIVATE-ID', name: 'PRIVATE-NAME', hidden: false, offscreen: false, type: 'ControlType.Window' },
        ] }] } };
      return { ok: true, queueBinding, pon: queueBinding.pon, pons: [queueBinding.pon], openErxWindows: 1,
        entryWindow: { pid: 2, id: 'fixture', started: '100', handle: 101 },
        diagnostics: { windows: [{ openErx: true, title: 'Synthetic (ALIAS)', controls: [], grids: [] }] },
        erxContext: { messageReceived: '12/14/2026 14:51:16', currentFolder: 'Sweep - 02', messageType: 'New Prescription Request' } };
    }
    assert.equal(input.action, 'process-request');
    assert.equal(input.queueBinding, queueBinding);
    assert.equal(input.helperId, 'fixture-artifact');
    if (wrongBinding) return { ok: false, attempted: false, code: 'QUEUE_CHANGED', queueCheck: 'ROW_BINDING',
      queueRow: 'MESSAGE', visibleIdentity: 'ALL_MATCH', cellColumn: 'TITLE', cellCheck: 'OWNER_OFFSCREEN', ownerPath: 'INNER', ownerRole: 'CUSTOM', ownerGrid: 'YES',
      actualValue: 'PRIVATE-VALUE' };
    if (missingRow) return { ok: false, attempted: false, code: 'QUEUE_CHANGED', queueCheck: 'ROW_MISSING',
      queueRow: 'SENDER', visibleIdentity: 'ALL_MATCH', actualValue: 'PRIVATE-VALUE' };
    if (showDirections) return { ok: true, verified: true, attempted: true, page: 'directions',
      destinationEvidence: 'source_matched', destinationPage: 'private-page', destinationGrid: 'private-grid',
      fields: { sig: { id: 'private-sig', window: 'fixture', handle: 101, pid: 2, started: '100', manual: false,
        label: 'SIG', value: 'SYNTHETIC SIG' } } };
    return { ok: true, verified: true, attempted: true, page: 'product_selection' };
  } });
  const phaseBridge = await listen(createBridge({ siteProfile, desktop: phaseDesktop,
    readAdvancementHelperId: async () => 'fixture-artifact', fetchImpl: async url => {
      if (url.pathname === '/login.html') return new Response('<form><input name="username"><input name="password"></form>');
      assert.equal(url.searchParams.get('filter'), queueBinding.pon);
      operations.push('query');
      const source = { pon: queueBinding.pon, id: queueBinding.messageId };
      const payload = flaggedDraft
        ? newRx({ ...source, directions: 'Inhale 2 ml via nebulizer twice daily' })
          .replace('Example 0.5 MG Tablet', 'EXAMPLE NEB SOLUTION').replace(/<Instruction>.*?<\/Instruction>/, '')
        : newRx(source);
      return new Response(attributeExport([{ payload, channel: siteProfile.channel }]));
    } }));
  const once = await browser.newPage();
  once.on('pageerror', error => errors.push(error.message));
  await once.goto(phaseBridge);
  assert.equal(await once.getByRole('switch', { name: /Auto Process/ }).count(), 0);
  const trigger = once.getByRole('button', { name: 'Full Auto', exact: true });
  const actionUrl = phaseBridge + '/connector/desktop/process-request';
  const outgoing = once.waitForRequest(actionUrl);
  await trigger.click();
  await once.getByText(/Phase 1 complete: Process Request invoked once.*Product Selection/, { exact: false }).first().waitFor();
  await once.getByLabel('Final SIG · editable, uppercase').waitFor();
  const replay = await once.evaluate(async body => {
    const response = await fetch('/connector/desktop/process-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    return response.json();
  }, (await outgoing).postData());
  assert.equal(replay.attempted, false);
  assert.deepEqual(operations, ['queue-window', 'query', 'process-request']);
  assert.deepEqual(errors, []);
  showDirections = true;
  await trigger.click();
  await once.getByText(/Framework advanced to Directions.*Source matched/).first().waitFor();
  await once.getByText(/Current Framework SIG: SYNTHETIC SIG/).waitFor();
  assert.equal(await once.getByRole('button', { name: 'Send approved SIG to Framework' }).isDisabled(), true);
  assert.deepEqual(operations, ['queue-window', 'query', 'process-request', 'queue-window', 'query', 'process-request']);
  assert.deepEqual(errors, []);
  showWarning = true;
  await trigger.click();
  await once.getByText(/Framework shows an unrecognized child window.*No click attempted/).first().waitFor();
  await once.getByText('Capture import and diagnostics', { exact: true }).click();
  const heldDownload = once.waitForEvent('download');
  await once.getByRole('button', { name: 'Export connector diagnostics', exact: true }).click();
  const held = JSON.parse(await readFile(await (await heldDownload).path(), 'utf8'));
  assert.deepEqual(held.events.filter(e => e.stage === 'phase1.hold').at(-1).details,
    { reason: 'QUEUE_WARNING', warning: 'NESTED_WINDOW' });
  assert.equal(held.latestFullAutoScan.windows[0].tree[0].type, 'ControlType.Window');
  assert.doesNotMatch(JSON.stringify(held), /PRIVATE-|SYN-ONCE|DEMO-|SYNTHETIC/i);
  assert.deepEqual(operations.slice(6), ['queue-window', 'query']);
  assert.deepEqual(errors, []);
  showWarning = false;
  missingRow = true;
  await trigger.click();
  await once.getByRole('status').filter({ hasText: /ROW_MISSING \/ SENDER.*No click was attempted/ }).first().waitFor();
  const missingDownload = once.waitForEvent('download');
  await once.getByRole('button', { name: 'Export connector diagnostics', exact: true }).click();
  const missing = JSON.parse(await readFile(await (await missingDownload).path(), 'utf8'));
  assert.deepEqual(missing.events.filter(e => e.stage === 'phase1.hold').at(-1).details, {
    reason: 'QUEUE_CHANGED', queueCheck: 'ROW_MISSING', queueRow: 'SENDER', visibleIdentity: 'ALL_MATCH',
  });
  assert.doesNotMatch(JSON.stringify(missing), /PRIVATE-|SYN-ONCE|DEMO-|SYNTHETIC/i);
  assert.deepEqual(operations.slice(8), ['queue-window', 'query', 'process-request']);
  assert.deepEqual(errors, []);
  await once.getByText('Capture import and diagnostics', { exact: true }).click();
  wrongBinding = true;
  await trigger.click();
  await once.getByRole('status').filter({ hasText: /ROW_BINDING \/ MESSAGE \/ TITLE \/ OWNER_OFFSCREEN/ }).first().waitFor();
  const beforeExport = [...operations];
  const allDownload = once.waitForEvent('download');
  await once.getByRole('button', { name: 'Export all logs', exact: true }).click();
  const file = await allDownload;
  assert.equal(file.suggestedFilename(), 'sig-assist-summary-full-auto.json');
  const all = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(all.redacted, true);
  assert.equal(all.attemptCount, 5);
  assert.equal(all.attempts[2].scan.windows[0].tree[0].type, 'ControlType.Window');
  assert.equal(all.attempts[3].events.at(-1).details.queueCheck, 'ROW_MISSING');
  assert.deepEqual(all.attempts[4].events.at(-1).details, {
    reason: 'QUEUE_CHANGED', queueCheck: 'ROW_BINDING', queueRow: 'MESSAGE', visibleIdentity: 'ALL_MATCH',
    cellColumn: 'TITLE', cellCheck: 'OWNER_OFFSCREEN', ownerPath: 'INNER', ownerRole: 'CUSTOM', ownerGrid: 'YES',
  });
  for (const stage of ['phase1.begin', 'phase1.scan', 'lookup.results', 'phase1.eligible', 'phase1.dispatch', 'phase1.hold']) {
    assert.ok(all.attempts[4].events.some(e => e.stage === stage), stage);
  }
  assert.equal(all.desktopResponses.at(-1).operation, 'process-request');
  assert.ok(all.trace.eventCount > 0);
  assert.ok(all.connector.events.some(e => e.stage === 'phase1.advanced'));
  assert.doesNotMatch(JSON.stringify(all), /PRIVATE-|SYN-ONCE|DEMO-|SYNTHETIC|fixture-artifact|ALIAS/i);
  assert.deepEqual(operations, beforeExport);
  assert.deepEqual(errors, []);
  // Keep a genuine translation warning through a verified Directions handoff.
  // It must not block or repeat navigation, approve the draft or cause a send.
  missingRow = false;
  wrongBinding = false;
  flaggedDraft = true;
  queueBinding.pon = 'SYN-FLAGGED';
  queueBinding.messageId = 'SYN-FLAGGED-MESSAGE';
  const offset = operations.length;
  await trigger.click();
  await once.getByRole('status').filter({ hasText: /Phase 1 complete:.*Directions/ }).first().waitFor();
  await once.getByText(/One or more abnormalities were identified/i).first().waitFor();
  assert.match(await once.getByLabel('Final SIG · editable, uppercase').inputValue(), /^1V/i);
  assert.equal(await once.getByRole('button', { name: 'Send approved SIG to Framework' }).isDisabled(), true);
  assert.deepEqual(operations.slice(offset), ['queue-window', 'query', 'process-request']);
  assert.deepEqual(errors, []);
  console.log('Flagged draft passed: one transition, visible review warning, no approval or send.');
  await once.close();
  console.log('Phase 1 packaged connector passed: focused selection, current lookup, single transition and replay hold.');

  // The independent panel must work when the compiled app never mounts. A HAR
  // captured after navigation cannot supply these missing startup exceptions.
  const portableHtml = await readFile(path.join(root, 'windows-demo/index.html'), 'utf8');
  const moduleTag = /<script\b[^>]*type="module"[^>]*>[\s\S]*?<\/script>/;
  assert.match(portableHtml, moduleTag);
  const brokenHtml = portableHtml.replace(moduleTag, '<script type="module">throw new Error("Synthetic app module failure");</script>');
  const failedContext = await browser.newContext();
  const failedPage = await failedContext.newPage();
  await failedPage.route('**/startup-failure/', route => route.fulfill({ contentType: 'text/html', body: brokenHtml }));
  await failedPage.goto(`${bridge}/startup-failure/`);
  await failedPage.getByRole('heading', { name: 'Sig-Assist could not finish loading', exact: true }).waitFor();
  const startupDownloadPromise = failedPage.waitForEvent('download');
  await failedPage.getByRole('button', { name: 'Save startup diagnostics', exact: true }).click();
  const startupDownload = await startupDownloadPromise;
  const startupDiagnostic = JSON.parse(await readFile(await startupDownload.path(), 'utf8'));
  assert.equal(startupDiagnostic.format, 'sig-assist-startup-diagnostics');
  assert.match(startupDiagnostic.buildId, /^[a-f0-9]{64}$/);
  assert.ok(startupDiagnostic.errors.some(error => error.message.includes('Synthetic app module failure')));
  assert.equal(startupDiagnostic.connector.service, 'sig-assist-iguana-connector');
  assert.equal(startupDiagnostic.connector.page.ok, true);
  assert.equal('queue' in startupDiagnostic, false);
  // A script blocked without an error event must also leave a usable panel.
  const blockedPage = await failedContext.newPage();
  await blockedPage.clock.install();
  await blockedPage.route('**/startup-blocked/', route => route.fulfill({ contentType: 'text/html', body: portableHtml.replace(moduleTag, '') }));
  await blockedPage.goto(`${bridge}/startup-blocked/`);
  await blockedPage.clock.runFor(10001);
  await blockedPage.getByRole('heading', { name: 'Sig-Assist could not finish loading', exact: true }).waitFor();
  assert.ok((await blockedPage.evaluate(() => window.sigAssistStartup.report())).errors.some(error => error.kind === 'startup-timeout'));
  await failedContext.close();
  console.log('Iguana browser checks passed: portable import, idempotence, review preservation, persistence, diagnostic export, live bridge fetch, cursor overlap and query-limit pause.');
  console.log('Startup browser checks passed: normal panel dismissal, failed-module diagnostic download with build/bridge identity, and blocked-module timeout.');
} finally {
  await browser?.close();
  await Promise.all(servers.map(server => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })));
}
