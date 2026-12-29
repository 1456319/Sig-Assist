// CI harness only. The user launcher itself requires no Node, npm or PowerShell.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { mkdtemp, mkdir, readFile, writeFile, cp, rm, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

if (process.platform !== 'win32') throw new Error('Run this launcher check on Windows.');
const root = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(path.join(tmpdir(), 'sig-node-bootstrap-'));
const folder = path.join(temp, 'launcher folder ! & (test)');
const profile = path.join(temp, 'user profile ! & (test)');
const launcher = path.join(folder, 'Start-Iguana-Connector.bat');
const source = await readFile(path.join(root, 'windows/launch-connector.cmd'), 'utf8');
const version = source.match(/set "SIG_VERSION=([\d.]+)"/)[1];
const expectedHash = source.match(/if "%SIG_ARCH%"=="x64" set "SIG_SHA=([a-f0-9]{64})"/)[1];
const siteProfile = { serverUrl: 'http://127.0.0.1:1', channel: 'BootstrapDemo' };
const cachedNode = path.join(profile, 'Sig-Assist', 'runtime', `node-v${version}-win-x64`, 'node.exe');
// Windows keys are case-insensitive. Canonicalize before overriding so Node's
// case-variant de-duplication cannot silently select an inherited value.
const env = Object.fromEntries(Object.entries(process.env).map(([key, value]) => [key.toUpperCase(), value]));
env.LOCALAPPDATA = profile;
env.PATH = path.join(process.env.SystemRoot, 'System32');
env.PROCESSOR_ARCHITECTURE = 'AMD64';
env.SIG_ASSIST_NO_UPDATE = '1';
delete env.PROCESSOR_ARCHITEW6432;
let live;
let occupied;
let updateServer;
function run(file, args, environment = env) {
  const child = spawn(process.env.ComSpec, ['/d', '/s', '/c', `""${file}" ${args}"`], {
    cwd: process.env.SystemRoot, env: environment, windowsVerbatimArguments: true, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      spawn(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F']);
      reject(new Error(`Launcher timed out: ${output}`));
    }, 420000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('exit', code => { clearTimeout(timer); resolve({ code, output }); });
  });
  return { child, done, output: () => output };
}
async function check(file = launcher, environment = env) {
  const result = await run(file, '--check', environment).done;
  if (result.code !== 0) throw new Error(result.output);
  return result.output;
}
async function stopTree(run) {
  const killer = spawn(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(run.child.pid), '/T', '/F'], { stdio: 'ignore' });
  await new Promise(resolve => { killer.once('close', resolve); killer.once('error', resolve); });
  await run.done;
}
try {
  const probe = spawnSync(process.env.ComSpec, ['/d', '/c', 'set PROCESSOR'], { env, encoding: 'utf8' });
  console.log(`Setup test architecture environment: ${probe.stdout.trim()}`);
  assert.match(probe.stdout, /PROCESSOR_ARCHITECTURE=AMD64/i);
  await mkdir(folder, { recursive: true });
  await writeFile(launcher, source);
  await writeFile(path.join(folder, 'iguana-site.json'), JSON.stringify(siteProfile));
  await cp(path.join(root, 'scripts/iguana-bridge.mjs'), path.join(folder, 'iguana-bridge.mjs'));
  await cp(path.join(root, 'scripts/framework-desktop.mjs'), path.join(folder, 'framework-desktop.mjs'));
  await cp(path.join(root, 'scripts/framework-erx-context.mjs'), path.join(folder, 'framework-erx-context.mjs'));
  await cp(path.join(root, 'scripts/pilot-journal.mjs'), path.join(folder, 'pilot-journal.mjs'));
  await cp(path.join(root, 'scripts/pilot-deidentification.mjs'), path.join(folder, 'pilot-deidentification.mjs'));
  await cp(path.join(root, 'scripts/framework-observer.mjs'), path.join(folder, 'framework-observer.mjs'));
  await cp(path.join(root, 'windows/FrameworkDesktop.cs'), path.join(folder, 'FrameworkDesktop.cs'));
  await cp(path.join(root, 'windows-demo/index.html'), path.join(folder, 'index.html'));

  // Missing Node: real official download, real certutil checksum, user-only cache.
  const first = await check();
  assert.match(first, /Setting up Node.js/);
  assert.match(first, /Verifying the official SHA-256/);
  const bytes = await readFile(cachedNode);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expectedHash);
  assert.ok((await stat(cachedNode)).size > 1000000);
  assert.match(first, new RegExp(`v${version.replaceAll('.', '\\.')}`));
  console.log('PASS: without Node on PATH, the actual BAT downloads, verifies and runs a private user runtime in a path with spaces, !, & and parentheses.');

  // Second launch reuses the exact cache; there is no network setup.
  const reused = await check();
  assert.doesNotMatch(reused, /Downloading|Setting up/);
  assert.equal((await readFile(cachedNode)).equals(bytes), true);
  console.log('PASS: cached runtime reused without downloading again.');

  // A nested checkout can contain leftover files from a ZIP extraction.
  // Exercise both shortcuts with a competing bridge and a cached runtime.
  const checkout = path.join(temp, 'source ! & (test)');
  for (const dir of ['windows', 'windows-demo', 'scripts']) await mkdir(path.join(checkout, dir), { recursive: true });
  const shortcuts = ['start-iguana-connector.bat', 'windows-demo/Start-Iguana-Connector.bat', 'windows/Start-Sig-Assist-LAN.cmd'];
  for (const file of [...shortcuts, 'windows/launch-connector.cmd']) await cp(path.join(root, file), path.join(checkout, file));
  await writeFile(path.join(checkout, 'scripts/build-identity.mjs'), 'console.log("checked local source")');
  await writeFile(path.join(checkout, 'windows-demo/iguana-bridge.mjs'), 'console.log("wrong bridge")');
  await writeFile(path.join(checkout, 'scripts/iguana-bridge.mjs'), 'console.log("source bridge", process.argv[2])');
  for (const shortcut of shortcuts) {
    const attempt = run(path.join(checkout, shortcut), '--probe', { ...env, SIG_ASSIST_BACKGROUND: '1' });
    attempt.child.stdin.end('\r\n');
    const { code, output } = await attempt.done;
    assert.equal(code, 0, output);
    assert.match(output, /checked local source/);
    assert.match(output, /source bridge --probe/);
    assert.doesNotMatch(output, /wrong bridge/);
  }
  console.log('PASS: root, nested and LAN launchers select the same checkout bridge.');

  // Simulate a stale source tree without npm or network updates. Both
  // forwarding shortcuts must select a matched local bundle, never a stray page.
  const demo = path.join(checkout, 'windows-demo');
  await cp(path.join(root, 'scripts/build-identity.mjs'), path.join(checkout, 'scripts/build-identity.mjs'));
  await cp(path.join(root, 'package.json'), path.join(checkout, 'package.json'));
  await cp(path.join(root, 'windows-demo/BUILD.json'), path.join(demo, 'BUILD.json'));
  await writeFile(path.join(demo, 'index.html'), 'stale page');
  const fallback = path.join(temp, 'local-package');
  await mkdir(fallback);
  const tar = path.join(process.env.SystemRoot, 'System32/tar.exe');
  const extracted = spawnSync(tar, ['-xf', path.join(root, 'windows-demo/Sig-Assist-Windows-Demo.zip'), '-C', fallback]);
  assert.equal(extracted.status, 0, extracted.stderr.toString());
  await writeFile(path.join(fallback, 'iguana-bridge.mjs'), [
    'import { readFileSync } from "node:fs";',
    'import { fileURLToPath } from "node:url";',
    'if (fileURLToPath(new URL("index.html", import.meta.url)) !== process.env.SIG_ASSIST_HTML_PATH) process.exit(1);',
    'if (!readFileSync(process.env.SIG_ASSIST_HTML_PATH, "utf8").includes("sig-assist-build")) process.exit(1);',
    'console.log("local bundle", process.argv[2]);',
  ].join('\n'));
  const packed = spawnSync(tar, ['-a', '-cf', path.join(demo, 'Sig-Assist-Windows-Demo.zip'), '-C', fallback,
    'index.html', 'BUILD.json', 'iguana-bridge.mjs', 'framework-desktop.mjs', 'framework-erx-context.mjs',
    'pilot-journal.mjs', 'pilot-deidentification.mjs', 'framework-observer.mjs', 'FrameworkDesktop.cs']);
  assert.equal(packed.status, 0, packed.stderr.toString());
  for (const shortcut of shortcuts.slice(0, 2)) {
    const attempt = run(path.join(checkout, shortcut), '--probe', { ...env, SIG_ASSIST_BACKGROUND: '1' });
    attempt.child.stdin.end('\r\n');
    const { code, output } = await attempt.done;
    assert.equal(code, 0, output);
    assert.match(output, /local bundle --probe/);
    assert.doesNotMatch(output, /wrong bridge|source bridge --probe/);
  }

  // Existing PATH Node is selected even with no writable user profile.
  const installed = await check(launcher, { ...env, PATH: `${path.dirname(process.execPath)};${env.PATH}`, LOCALAPPDATA: '' });
  assert.doesNotMatch(installed, /Downloading|Setting up/);
  console.log('PASS: compatible installed Node reused without requiring profile setup.');

  // An offline portable copy is also supported.
  await cp(cachedNode, path.join(folder, 'node.exe'));
  const portable = await check(launcher, { ...env, LOCALAPPDATA: '' });
  assert.doesNotMatch(portable, /Downloading|Setting up/);
  await rm(path.join(folder, 'node.exe'));
  console.log('PASS: offline node.exe beside the launcher works without an installation.');

  // Start the real connector with downloaded Node, without opening a browser.
  const reservation = createServer();
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  live = run(launcher, '--no-browser', { ...env, SIG_ASSIST_CONNECTOR_PORT: String(port) });
  let healthy = false;
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/connector/health`, { signal: AbortSignal.timeout(1000) });
      assert.equal((await response.json()).readOnly, true);
      healthy = true; break;
    } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.equal(healthy, true, live.output());
  const servedPage = await (await fetch(`http://127.0.0.1:${port}/`)).text();
  const connectorMeta = [
    '<meta name="sig-assist-local-connector" content="pilot-v1">',
    `<meta name="sig-assist-iguana-server" content="${siteProfile.serverUrl}">`,
    `<meta name="sig-assist-iguana-channel" content="${siteProfile.channel}">`,
  ].join('');
  assert.ok(servedPage.includes(connectorMeta));
  assert.equal(servedPage.replace(connectorMeta, ''), await readFile(path.join(folder, 'index.html'), 'utf8'));
  console.log('PASS: downloaded runtime starts the real read-only connector and serves the portable app.');
  const duplicate = run(launcher, '--no-browser', { ...env, SIG_ASSIST_CONNECTOR_PORT: String(port) });
  duplicate.child.stdin.end('\r\n');
  const reopened = await duplicate.done;
  assert.equal(reopened.code, 0, reopened.output);
  assert.match(reopened.output, /Reusing the matching Sig-Assist connector/);
  assert.equal((await fetch(`http://127.0.0.1:${port}/connector/health`)).status, 200);
  console.log('PASS: launching the actual BAT twice reuses the existing matching connector and preserves its origin.');
  await stopTree(live); live = undefined;

  // Verify autonomous self-update from a local HTTP mirror into %LOCALAPPDATA%\Sig-Assist\app\<buildId>\
  // while preserving private iguana-site.json from beside the shared launcher.
  const updateBuildId = 'a'.repeat(64);
  const updateManifest = JSON.stringify({ schemaVersion: 1, version: '9.9.9', buildId: updateBuildId });
  const updateStage = path.join(temp, 'update-stage');
  await mkdir(updateStage, { recursive: true });
  for (const name of ['iguana-bridge.mjs', 'framework-desktop.mjs', 'framework-erx-context.mjs', 'pilot-journal.mjs', 'pilot-deidentification.mjs', 'framework-observer.mjs', 'FrameworkDesktop.cs']) {
    await cp(path.join(folder, name), path.join(updateStage, name));
  }
  await writeFile(path.join(updateStage, 'BUILD.json'), updateManifest);
  const updatedHtml = `<!DOCTYPE html><html><head><meta name="sig-assist-version" content="9.9.9"><meta name="sig-assist-build" content="${updateBuildId}"></head><body><div id="root"></div><script type="module">document.getElementById("root").textContent="AUTO_UPDATED";</script></body></html>`;
  await writeFile(path.join(updateStage, 'index.html'), updatedHtml);
  const updateZipPath = path.join(temp, 'Sig-Assist-Windows-Demo.zip');
  const tarResult = spawnSync(path.join(process.env.SystemRoot, 'System32/tar.exe'), [
    '-a', '-c', '-f', updateZipPath, '-C', updateStage,
    'BUILD.json', 'index.html', 'iguana-bridge.mjs', 'framework-desktop.mjs', 'framework-erx-context.mjs',
    'pilot-journal.mjs', 'pilot-deidentification.mjs', 'framework-observer.mjs', 'FrameworkDesktop.cs',
  ], { encoding: 'utf8' });
  assert.equal(tarResult.status, 0, tarResult.stderr);
  const updateZipBytes = await readFile(updateZipPath);
  let publishedVersion = '0.0.1';
  let downloadCount = 0;
  updateServer = createHttpServer((request, response) => {
    if (request.url === '/BUILD.json') { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ ...JSON.parse(updateManifest), version: publishedVersion })); return; }
    if (request.url === '/Sig-Assist-Windows-Demo.zip') { response.setHeader('content-type', 'application/zip'); downloadCount++; response.end(updateZipBytes); return; }
    response.writeHead(404); response.end();
  });
  await new Promise(resolve => updateServer.listen(0, '127.0.0.1', resolve));
  const updateBaseUrl = `http://127.0.0.1:${updateServer.address().port}`;
  const updateEnv = { ...env, SIG_ASSIST_CONNECTOR_PORT: String(port), SIG_ASSIST_UPDATE_URL: updateBaseUrl };
  delete updateEnv.SIG_ASSIST_NO_UPDATE;
  // A PR ZIP can be newer than the branch still being served online.
  await cp(path.join(root, 'windows-demo/BUILD.json'), path.join(folder, 'BUILD.json'));
  live = run(launcher, '--no-browser', updateEnv);
  let retainedPage;
  for (let i = 0; i < 100; i++) {
    try {
      retainedPage = await (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) })).text();
      break;
    } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.equal(downloadCount, 0, 'Do not fetch an older ZIP over a newer local build.');
  assert.ok(retainedPage === servedPage, live.output());
  await stopTree(live); live = undefined;
  console.log('PASS: the online updater retains the newer local ZIP.');
  // Equal versions can come from different review branches. Prefer the local artifact.
  publishedVersion = JSON.parse(await readFile(path.join(folder, 'BUILD.json'), 'utf8')).version;
  live = run(launcher, '--no-browser', updateEnv);
  let equalPage;
  for (let i = 0; i < 100; i++) {
    try {
      equalPage = await (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) })).text();
      break;
    } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.equal(downloadCount, 0, 'An equal-version remote build must not replace the extracted ZIP.');
  assert.ok(equalPage === servedPage, live.output());
  await stopTree(live); live = undefined;
  publishedVersion = '9.9.9';
  live = run(launcher, '--no-browser', updateEnv);
  let updatedReady = false;
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/connector/health`, { signal: AbortSignal.timeout(1000) });
      const health = await response.json();
      if (health.page?.buildId === updateBuildId) { updatedReady = true; break; }
    } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.equal(updatedReady, true, live.output());
  const autoUpdatedPage = await (await fetch(`http://127.0.0.1:${port}/`)).text();
  assert.ok(autoUpdatedPage.includes('AUTO_UPDATED'));
  assert.ok(autoUpdatedPage.includes(connectorMeta));
  await stopTree(live); live = undefined;
  await new Promise(resolve => { updateServer.closeAllConnections(); updateServer.close(resolve); }); updateServer = undefined;
  // Offline launch falls back to the newest verified local cache automatically.
  live = run(launcher, '--no-browser', updateEnv);
  let cachedReady = false;
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/connector/health`, { signal: AbortSignal.timeout(1000) });
      if ((await response.json()).page?.buildId === updateBuildId) { cachedReady = true; break; }
    } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.equal(cachedReady, true, live.output());
  await stopTree(live); live = undefined;
  console.log('PASS: launcher self-updates into %LOCALAPPDATA%, preserves private site config, and falls back to cache offline.');

  occupied = createHttpServer((_request, response) => response.end('Unrelated listener'));
  await new Promise(resolve => occupied.listen(0, '127.0.0.1', resolve));
  const busyPort = occupied.address().port;
  live = run(launcher, '--no-browser', { ...env, SIG_ASSIST_CONNECTOR_PORT: String(busyPort) });
  let fallbackUrl;
  for (let i = 0; i < 100; i++) {
    fallbackUrl = live.output().match(/Sig-Assist read-only Iguana connector: (http:\/\/127\.0\.0\.1:\d+\/)/)?.[1];
    if (fallbackUrl) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(fallbackUrl, live.output());
  assert.notEqual(Number(new URL(fallbackUrl).port), busyPort);
  assert.equal(await (await fetch(`http://127.0.0.1:${busyPort}/`)).text(), 'Unrelated listener');
  const fallbackHealth = await (await fetch(new URL('/connector/health', fallbackUrl))).json();
  assert.equal(fallbackHealth.startup.fallbackFrom, busyPort);
  assert.match(await (await fetch(fallbackUrl)).text(), /Saved browser cases belong to their original address/);
  console.log('PASS: an occupied port is handled by the actual BAT without stopping the unrelated listener; the page explains browser storage.');
  await stopTree(live); live = undefined;
  await new Promise(resolve => { occupied.closeAllConnections(); occupied.close(resolve); }); occupied = undefined;

  // A failed verification must never create an executable cache. Change only
  // the isolated test copy's expected digest; the shipped pin stays untouched.
  const wrongHash = path.join(folder, 'wrong-hash.bat');
  await writeFile(wrongHash, source.replace(expectedHash, '0'.repeat(64)));
  const badProfile = path.join(temp, 'bad-hash-user');
  const failed = await run(wrongHash, '--check', { ...env, LOCALAPPDATA: badProfile }).done;
  assert.equal(failed.code, 1, failed.output);
  assert.match(failed.output, /checksum could not be verified/);
  const badRuntime = path.join(badProfile, 'Sig-Assist/runtime', `node-v${version}-win-x64`);
  await assert.rejects(stat(path.join(badRuntime, 'node.exe')));
  assert.match(await readFile(path.join(badRuntime, 'node-setup.log'), 'utf8'), /Download=https:\/\/nodejs.org/);
  console.log('PASS: checksum failure leaves no executable and preserves a diagnostic setup log.');

  const blocked = path.join(temp, 'unwritable-profile');
  await writeFile(blocked, 'This is a file, not a writable profile directory.');
  const denied = await run(launcher, '--check', { ...env, LOCALAPPDATA: blocked }).done;
  assert.equal(denied.code, 1, denied.output);
  assert.match(denied.output, /Cannot write the user runtime folder/);
  console.log('PASS: an unwritable user folder reports the cause and exits without elevation.');
} finally {
  if (live) {
    await stopTree(live);
  }
  if (occupied) await new Promise(resolve => { occupied.closeAllConnections(); occupied.close(resolve); });
  if (updateServer) await new Promise(resolve => { updateServer.closeAllConnections(); updateServer.close(resolve); });
  await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
