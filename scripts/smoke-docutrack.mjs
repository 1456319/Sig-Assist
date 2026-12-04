import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { execFile, spawn } from 'node:child_process';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { helperExecutable, executeDesktopHelper } from './framework-desktop.mjs';

if (process.platform !== 'win32') throw new Error('Windows UI Automation is required for this test.');
const folder = await mkdtemp(path.join(tmpdir(), 'docutrack-fixture-'));
const helper = await helperExecutable();
const fixture = spawn('powershell.exe', ['-NoProfile', '-Sta', '-ExecutionPolicy', 'Bypass', '-File', path.resolve('tests/fixtures/DocuTrackQueueFixture.ps1'), folder], { stdio: 'inherit' });
let outlineFixture;
const childState = new WeakMap();
function watchFixture(host) {
  const state = { spawned: false, spawnError: false };
  childState.set(host, state);
  host.once('spawn', () => { state.spawned = true; });
  host.once('error', () => { state.spawnError = true; });
  return host;
}
watchFixture(fixture);
const phaseNames = ['script-start', 'assembly-loaded', 'xaml-loaded', 'show-dialog', 'content-rendered', 'ready-written', 'marker-write-failed'];
async function phaseSummary(name, host, elapsedMs) {
  const phase = [];
  if (host === fixture) {
    for (const item of phaseNames) {
      try { await access(path.join(folder, 'phase-' + item)); phase.push(item); } catch { /* not observed */ }
    }
  }
  const state = childState.get(host);
  return JSON.stringify({ marker: name, elapsedMs, budgetMs: 15000, spawned: state?.spawned === true,
    spawnError: state?.spawnError === true, exitCode: host.exitCode, signalCode: host.signalCode, phases: phase });
}
async function until(name, host = fixture) {
  const started = performance.now();
  const deadline = started + 15000;
  while (performance.now() < deadline) {
    const state = childState.get(host);
    if (state?.spawnError || host.exitCode !== null || host.signalCode !== null)
      throw new Error('Synthetic fixture ended: ' + await phaseSummary(name, host, Math.round(performance.now() - started)));
    try {
      await access(path.join(folder, name));
      // The WPF fixture writes its marker after ContentRendered. Other
      // fixtures retain their existing marker contracts.
      return;
    } catch { await wait(Math.min(150, Math.max(0, deadline - performance.now()))); }
  }
  throw new Error('Synthetic fixture readiness timeout: ' + await phaseSummary(name, host, Math.round(performance.now() - started)));
}
function scan(processName = 'powershell') {
  return new Promise((resolve, reject) => {
    const child = execFile(helper, ['--test-process', processName], { timeout: 30000 }, (err, stdout) => {
      if (err) reject(err); else { try { resolve(JSON.parse(stdout)); } catch (error) { reject(error); } }
    });
    child.stdin.end(JSON.stringify({ action: 'docutrack' }));
  });
}
try {
  await until('ready');
  const result = await scan();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.capture.unreadable, 0);
  assert.deepEqual(result.capture.headers, ['Document Type','Text 3','Document #']);
  assert.deepEqual(result.capture.rows, [['E-DC Order','SYN:0001','00012345'],['Order','SYN:0002','00012346']]);
  const fx = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework', 'v4.0.30319');
  const exec = promisify(execFile);
  const probe = path.join(folder,'PilotProbe.exe');
  const args = ['/nologo','/target:exe','/platform:anycpu','/out:'+probe,'/reference:System.Web.Extensions.dll','/reference:Accessibility.dll',
    ...['UIAutomationClient','UIAutomationTypes','WindowsBase'].map(n=>'/reference:'+path.join(fx,'WPF',n+'.dll')),
    path.resolve('pilot/workstation-probe/WorkstationProbe.cs'), path.resolve('pilot/workstation-probe/FolderSelectionProbe.cs')];
  await exec(path.join(fx,'csc.exe'),args);
  await assert.rejects(exec(probe,['docutrack','powershell']));
  await exec(path.join(fx,'csc.exe'),['/define:PROBE_FIXTURE',...args]);
  async function probeFixture() {
    const { stdout } = await exec(probe,['docutrack','powershell'],{timeout:30000});
    for(const canary of ['SYN:0001','00012345','Synthetic DocuTrack folder reader','Private Canary','555-0199','Secret Lane']) assert.ok(!stdout.includes(canary), 'Private fixture content escaped');
    return JSON.parse(stdout);
  }
  const map = await probeFixture();
  assert.ok(map.nodes.some(n=>n.role==='DataGrid' && n.patterns.includes('Grid') && n.columns===3));
  assert.ok(map.nodes.some(n=>n.label==='Process' && n.selected));
  assert.ok(map.nodes.some(n=>n.label==='Text 3'));
  assert.ok(map.nodes.some(n=>n.label==='Refuse Request' && n.patterns.includes('Invoke')));
  assert.ok(map.nodes.every((n,i)=>n.id===i+1 && n.parent<n.id));
  await writeFile(path.join(folder,'wrong-folder'),'1'); await until('switched');
  assert.equal((await scan()).ok, false);
  const changed = await probeFixture();
  assert.ok(changed.nodes.some(n=>n.label==='PV1' && n.selected));
  assert.ok(!changed.nodes.some(n=>n.label==='Process' && n.selected));
  const outlineExe = path.join(folder, 'PilotFolderFixture.exe');
  await exec(path.join(fx,'csc.exe'), ['/nologo', '/target:winexe', '/out:'+outlineExe,
    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', '/reference:Accessibility.dll', '/reference:System.Xaml.dll',
    ...['PresentationCore','PresentationFramework','UIAutomationTypes','UIAutomationProvider','WindowsBase','WindowsFormsIntegration'].map(n=>'/reference:'+path.join(fx,'WPF',n+'.dll')),
    path.resolve('tests/fixtures/DocuTrackFolderFixture.cs')]);
  outlineFixture = watchFixture(spawn(outlineExe, [folder]));
  await until('outline-ready', outlineFixture);
  async function folderReport() {
    const { stdout } = await exec(probe, ['folder', 'PilotFolderFixture'], {timeout:30000});
    assert.ok(!stdout.includes('Private Canary'));
    const report = JSON.parse(stdout);
    assert.equal(report.format, 'sig-assist-folder-selection');
    assert.equal(report.outlines, 1, stdout);
    return report.trees[0];
  }
  assert.deepEqual(await folderReport(), { installerControl: true, selectedState:true, outcome:'selected-path-observed',
    folder:'Process', cabinet:'Order Processing', businessUnit:'Richmond Pharmacy' });
  const native = await scan('PilotFolderFixture');
  assert.equal(native.ok, true, JSON.stringify(native));
  assert.deepEqual(native.capture, { headers: ['Doc. Type', 'Text 3'], rows: [['E-DC Order', '00-SYN-A']], unreadable: 1, exposedRowsOnly: true });
  assert.ok(!JSON.stringify(native.diagnostics).includes('00-SYN-A'));
  await writeFile(path.join(folder, 'select-triage'), '1'); await until('triage-ready', outlineFixture);
  assert.equal((await scan('PilotFolderFixture')).ok, false);
  const triage = await folderReport();
  assert.equal(triage.folder, 'Triage'); assert.equal(triage.outcome, 'selected-path-observed');
  await writeFile(path.join(folder, 'unknown-unit'), '1'); await until('unknown-ready', outlineFixture);
  const unknown = await folderReport();
  assert.equal(unknown.businessUnit, null); assert.equal(unknown.outcome, 'path-incomplete');
  console.log('Pilot probe returned scoped controls and read capabilities; sensitive fixture values stayed out of its reports.');
  console.log('Verified scoped DocuTrack folder, exact PON/document ID and rejection after switching folders.');
  // Separate native fixture render; no pixels from the DocuTrack window or desktop.
  const rendering = JSON.parse(await executeDesktopHelper(helper, [], JSON.stringify({ action: 'synthetic-incident-image', scenario: 'field_recalculated' }), 3000));
  assert.equal(rendering.ok, true); assert.equal(rendering.code, 'SYNTHETIC_FIXTURE_RENDER');
  const png = Buffer.from(rendering.png, 'base64');
  assert.ok(png.length > 33 && png.length <= 256 * 1024);
  assert.deepEqual([...png.subarray(0, 8)], [137,80,78,71,13,10,26,10]);
  assert.equal(png.readUInt32BE(16), 640); assert.equal(png.readUInt32BE(20), 320);
  const unavailable = JSON.parse(await executeDesktopHelper(helper, [], JSON.stringify({ action: 'synthetic-incident-image', scenario: 'write_uncertain' }), 3000));
  assert.equal(unavailable.ok, false); assert.equal(unavailable.png, undefined);
} finally {
  if (outlineFixture) outlineFixture.kill();
  fixture.kill(); await rm(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
}
