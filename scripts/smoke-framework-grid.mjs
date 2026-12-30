import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { copyFile, mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { helperExecutable } from './framework-desktop.mjs';
const exec = promisify(execFile);
if (process.platform !== 'win32') throw new Error('This smoke test needs Windows UI Automation.');
const folder = await mkdtemp(path.join(tmpdir(), 'sig-grid-'));
const apps = new Set();
const guards = new Set();
let restoreAccessibility;
async function until(predicate) {
  const end = Date.now() + 10000;
  while (Date.now() < end) { try { if (await predicate()) return; } catch { /* starting */ } await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error('Synthetic grid window did not become ready.');
}
async function stop(app) {
  if (app.exitCode !== null) return;
  await new Promise(resolve => { app.once('exit', resolve); app.kill(); }); apps.delete(app);
}
try {
  const helper = await helperExecutable();
  const exe = path.join(folder, 'SigAssistGridFixture.exe');
  const framework = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework', 'v4.0.30319');
  await exec(path.join(framework, 'csc.exe'), ['/nologo', '/target:winexe', `/out:${exe}`,
    ...['PresentationFramework', 'PresentationCore', 'WindowsBase', 'UIAutomationTypes', 'UIAutomationProvider'].map(name => `/reference:${path.join(framework, 'WPF', `${name}.dll`)}`),
    '/reference:System.Xaml.dll', path.resolve('tests', 'fixtures', 'FrameworkGridFixture.cs')]);
  // Compile against the exact helper under test, without launching Framework.
  const guard = path.join(folder, 'QueueGuardFixture.exe');
  const assembly = path.join(folder, path.basename(helper));
  await copyFile(helper, assembly);
  await exec(path.join(framework, 'csc.exe'), ['/nologo', '/target:exe', '/out:' + guard, '/reference:' + assembly,
    path.resolve('tests', 'fixtures', 'QueueGuardFixture.cs')]);
  assert.match((await exec(guard)).stdout, /Queue host and warning checks passed/);
  const accessibility = async mode => (await exec(exe, ['--screen-reader', mode])).stdout.trim();
  const originalAccessibility = await accessibility('get');
  restoreAccessibility = () => accessibility(originalAccessibility);
  async function launch(name, role, mode = 'grid') {
    const dir = path.join(folder, name); await mkdir(dir);
    const app = spawn(exe, [dir, role, mode], { stdio: 'ignore' }); apps.add(app);
    await until(() => readFile(path.join(dir, 'ready'))); return { app, dir };
  }
  const run = input => new Promise((resolve, reject) => {
    const child = execFile(helper, ['--test-process', 'SigAssistGridFixture'], { timeout: 45000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error); else { try { resolve(JSON.parse(stdout.replace(/^\uFEFF/, ''))); } catch (error) { reject(error); } }
    }); child.stdin.end(JSON.stringify(input));
  });
  const summary = found => JSON.stringify({ ...found, diagnostics: found.diagnostics?.windows.map(w => ({ pid: w.pid, openErx: w.openErx, incomplete: w.incomplete, grids: w.grids, controls: w.controls.length })) });
  // First use must discover one visible root without any remembered handle.
  const single = await launch('auto-discovery', 'open', 'phase-advance');
  const auto = await run({ action: 'queue-window' });
  assert.equal(auto.entryWindow?.pid, single.app.pid, summary(auto));
  assert.equal(auto.queueBinding?.folder, 'Sweep - 02', summary(auto));
  await assert.rejects(readFile(path.join(single.dir, 'invocations')));
  await stop(single.app);
  const idle = await launch('idle1', 'idle'); await launch('idle2', 'idle'); await launch('idle3', 'idle');
  const ambiguous = await run({ action: 'queue-window' });
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.error, /Multiple Framework windows/);
  const triage = await launch('triage', 'triage');
  const queueOnly = await run({ action: 'detect' });
  assert.equal(queueOnly.openErxWindows, 0); assert.deepEqual(queueOnly.pons, [], summary(queueOnly));
  // The fixture uses nested WPF captions and no automation ID on the three
  // wizard buttons, as in the installed provider. No production app is used.
  const stateHolds = {
    'phase-owner-state-hidden': 'OWNER_OFFSCREEN',
    'phase-owner-state-recycled': 'OWNER_REFRESH',
    'phase-owner-state-disabled': 'OWNER_DISABLED',
    'phase-owner-state-cell': 'CELL_DISABLED',
  };
  const stateCases = ['phase-owner-state-transient', ...Object.keys(stateHolds)];
  for (const mode of [...stateCases, 'phase-folder', 'phase-denial', 'phase-disabled', 'phase-control', 'phase-overlay', 'phase-owner-wrapper', 'phase-owner-match', 'phase-owner-missing', 'phase-owner-no-pattern', 'phase-owner-mixed', 'phase-owner-wrong-cell', 'phase-owner-conflict', 'phase-owner-span', 'phase-row-binding', 'phase-missing-cell', 'phase-late', 'phase-indexed', 'phase-shell', 'phase-wrong', 'phase-directions', 'phase-duplicate', 'phase-advance', 'phase-stuck']) {
    const fixture = await launch(mode, 'open', mode);
    const passive = await run({ action: 'detect' });
    const detected = await run({ action: 'queue-window', entryWindow: passive.entryWindow });
    if (mode === 'phase-control') {
      assert.equal(detected.queueHold, 'QUEUE_WARNING');
      assert.equal(detected.queueWarning, 'EPCS_WARNING');
    }
    if (mode === 'phase-folder') assert.equal(detected.queueHold, 'QUEUE_FOLDER');
    assert.equal(detected.entryWindow.pid, fixture.app.pid);
    assert.equal(detected.pon, 'SYNTHETIC-OPEN');
    const clicks = () => readFile(path.join(fixture.dir, 'invocations'), 'utf8');
    await assert.rejects(clicks());
    if ([...stateCases, 'phase-advance', 'phase-stuck', 'phase-indexed', 'phase-shell', 'phase-wrong', 'phase-directions', 'phase-duplicate', 'phase-owner-wrapper', 'phase-owner-match', 'phase-owner-missing', 'phase-owner-no-pattern', 'phase-owner-mixed', 'phase-owner-wrong-cell', 'phase-owner-conflict', 'phase-owner-span', 'phase-row-binding', 'phase-missing-cell', 'phase-late'].includes(mode)) {
      assert.ok(detected.queueBinding, mode + ' binding ' + summary(detected));
      const input = { action: 'process-request', queueBinding: detected.queueBinding, entryWindow: detected.entryWindow };
      const changed = await run({ ...input, queueBinding: { ...input.queueBinding, messageId: 'OTHER' } });
      assert.equal(changed.attempted, false);
      assert.ok(['INITIAL_CONFLICT', 'ROW_IDENTITY'].includes(changed.queueCheck), JSON.stringify(changed));
      await assert.rejects(clicks());
      if (Object.hasOwn(stateHolds, mode)) {
        const result = await run(input);
        assert.equal(result.attempted, false, JSON.stringify(result));
        assert.equal(result.queueCheck, 'ROW_BINDING', JSON.stringify(result));
        assert.equal(result.visibleIdentity, 'ALL_MATCH');
        assert.equal(result.queueRow, 'MESSAGE');
        assert.equal(result.cellColumn, 'TITLE');
        assert.equal(result.cellCheck, stateHolds[mode], JSON.stringify(result));
        assert.equal(result.ownerRole, 'CUSTOM');
        if (result.cellCheck !== 'OWNER_REFRESH') {
          assert.equal(result.ownerPath, 'OUTER');
          assert.equal(result.ownerGrid, 'YES');
        }
        assert.doesNotMatch(JSON.stringify(result), /SYN-MESSAGE|SYN-SENDER|SYNTHETIC-OPEN|SyntheticHost/);
        await assert.rejects(clicks());
        await stop(fixture.app); continue;
      }
      if (['phase-owner-no-pattern', 'phase-owner-mixed', 'phase-owner-wrong-cell'].includes(mode)) {
        const blocked = await run(input);
        assert.equal(blocked.attempted, false, JSON.stringify(blocked));
        assert.equal(blocked.queueCheck, 'ROW_BINDING', JSON.stringify(blocked));
        assert.equal(blocked.visibleIdentity, 'ALL_MATCH');
        assert.equal(blocked.cellCheck, mode === 'phase-owner-mixed' ? 'OWNER_SET' :
          mode === 'phase-owner-no-pattern' ? 'OWNER_PATTERN' : 'OWNER_CELL', JSON.stringify(blocked));
        if (mode !== 'phase-owner-mixed') {
          assert.equal(blocked.ownerPath, 'OUTER');
          assert.equal(blocked.ownerRole, 'ERX_GRID_VIEW');
          assert.equal(blocked.queueRow, mode === 'phase-owner-no-pattern' ? 'MESSAGE' : 'PON');
        }
        assert.doesNotMatch(JSON.stringify(blocked), /SYN-MESSAGE|SYN-SENDER|SYNTHETIC-OPEN|SyntheticHost/);
        await assert.rejects(clicks());
        await stop(fixture.app); continue;
      }
      if (mode === 'phase-owner-conflict' || mode === 'phase-owner-span') {
        const result = await run(input);
        assert.equal(result.attempted, false, JSON.stringify(result));
        assert.equal(result.queueCheck, 'ROW_BINDING');
        assert.equal(result.visibleIdentity, 'ALL_MATCH');
        assert.equal(result.queueRow, 'MESSAGE');
        assert.equal(result.cellColumn, 'TITLE');
        assert.equal(result.cellCheck, mode === 'phase-owner-conflict' ? 'OWNER_MISMATCH' : 'OWNER_MISSING', JSON.stringify(result));
        await assert.rejects(clicks());
        await stop(fixture.app); continue;
      }
      if (mode === 'phase-row-binding') {
        const misdirected = await run(input);
        assert.equal(misdirected.attempted, false);
        assert.equal(misdirected.queueCheck, 'ROW_BINDING');
        assert.equal(misdirected.queueRow, 'MESSAGE');
        assert.equal(misdirected.visibleIdentity, 'ALL_MATCH');
        assert.equal(misdirected.cellColumn, 'VALUE');
        assert.equal(misdirected.cellCheck, 'NAME_COORDINATES');
        assert.doesNotMatch(JSON.stringify(misdirected), /SYN-MESSAGE|SYN-SENDER|SYNTHETIC-OPEN/);
        await assert.rejects(clicks());
        await stop(fixture.app); continue;
      }
      if (mode === 'phase-missing-cell') {
        // Visible data cannot override a failed fresh indexed read.
        const missing = await run(input);
        assert.equal(missing.attempted, false);
        assert.equal(missing.code, 'QUEUE_CHANGED');
        assert.ok(['ROW_LOOKUP', 'ROW_MISSING'].includes(missing.queueCheck), JSON.stringify(missing));
        assert.equal(missing.queueRow, 'SENDER');
        assert.equal(missing.visibleIdentity, 'ALL_MATCH');
        assert.doesNotMatch(JSON.stringify(missing), /SYN-MESSAGE|SYN-SENDER|SYNTHETIC-OPEN/);
        await assert.rejects(clicks());
        await stop(fixture.app); continue;
      }
      if (mode === 'phase-late') {
        await writeFile(path.join(fixture.dir, 'mutate'), 'yes');
        assert.equal((await run(input)).attempted, false);
        await assert.rejects(clicks());
        await stop(fixture.app); continue;
      }
      const result = await run(input);
      assert.equal(result.attempted, true, JSON.stringify(result));
      if (['phase-directions', 'phase-duplicate'].includes(mode)) {
        assert.equal(result.verified, true, JSON.stringify(result));
        assert.equal(result.page, 'directions');
        assert.equal(result.destinationEvidence, 'source_matched');
        assert.equal(result.fields.times.value, '0900');
        if (mode === 'phase-duplicate') assert.equal(result.fields.sig, undefined);
        else {
          assert.equal(result.fields.sig.value, 'SYNTHETIC');
          const expected = { pon: detected.pon, pons: detected.pons, fields: result.fields,
            destinationPage: result.destinationPage, destinationGrid: result.destinationGrid, phaseOneSource: detected.queueBinding };
          const transfer = { action: 'send', field: 'sig', value: 'REVIEWED', pon: detected.pon, expected };
          const stale = await run({ ...transfer, expected: { ...expected, phaseOneSource: { ...detected.queueBinding, messageId: 'OTHER' } } });
          assert.equal(stale.ok, false);
          assert.equal(stale.uncertain, false);
          const approved = await run(transfer);
          assert.equal(approved.verified, true, JSON.stringify(approved));
        }
      } else if (['phase-owner-state-transient', 'phase-advance', 'phase-indexed', 'phase-shell', 'phase-owner-wrapper', 'phase-owner-match', 'phase-owner-missing'].includes(mode)) {
        assert.equal(result.destinationEvidence, 'page_only');
        assert.deepEqual(result.fields, {});
        assert.equal(result.verified, true);
        assert.equal(result.page, 'patient_selection');
        assert.equal((await run(input)).attempted, false);
      } else {
        assert.equal(result.uncertain, true); assert.equal(result.ok, false);
      }
      assert.equal(await clicks(), 'BackButton\n');
    } else assert.equal(detected.queueBinding, null);
    await stop(fixture.app);
  }
  console.log('Custom owner state passed including transient recovery, hidden, recycled and disabled peers.');
  console.log('Grid ownership passed: reciprocal host, wrong cell, missing pattern, mixed owners and self-owner.');
  console.log('Phase 1 passed: denial, disabled, EPCS, changed message, single Invoke, readback and unconfirmed response.');
  // The workstation report showed this MDI request pane with no Work Queue wizard.
  const mdi = await launch('mdi-request', 'open', 'mdi-request');
  const request = await run({ action: 'detect' });
  assert.equal(request.openErxWindows, 1, summary(request));
  assert.deepEqual(request.pons, ['SYNTHETIC-OPEN'], summary(request));
  assert.equal(request.diagnostics.windows[0].grids[0].ponFound, true);
  assert.equal(request.fields.sig, undefined);
  const repeat = await run({ action: 'detect', entryWindow: request.entryWindow });
  assert.deepEqual(repeat.pons, request.pons, summary(repeat));
  await stop(mdi.app);
  const decoy = await launch('mdi-decoy', 'open', 'mdi-decoy');
  const decoyResult = await run({ action: 'detect' });
  assert.equal(decoyResult.openErxWindows, 0);
  assert.deepEqual(decoyResult.pons, []);
  await stop(decoy.app);
  const wrapped = await launch('hidden-layout', 'open', 'hidden-layout');
  const firstWrapped = await run({ action: 'detect' });
  assert.deepEqual(firstWrapped.pons, ['SYNTHETIC-OPEN'], summary(firstWrapped));
  await writeFile(path.join(wrapped.dir, 'next-order'), 'yes');
  await until(() => readFile(path.join(wrapped.dir, 'next-ready')));
  const nextWrapped = await run({ action: 'detect', entryWindow: firstWrapped.entryWindow });
  assert.deepEqual(nextWrapped.pons, ['SYNTHETIC-NEXT'], summary(nextWrapped));
  assert.equal(nextWrapped.diagnostics.windows[0].grids[0].gridSweepRowsAttempted, 0);
  await stop(wrapped.app);
  const opaque = await launch('opaque-received', 'open', 'opaque-received');
  const lookupStart = Date.now();
  const byTime = await run({ action: 'detect' });
  assert.deepEqual(byTime.pons, [], summary(byTime));
  const opaqueGrid = byTime.diagnostics.windows[0].grids[0];
  assert.equal(opaqueGrid.stopReason, 'received-time-lookup', summary(byTime));
  assert.equal(opaqueGrid.gridSweepRowsAttempted, 0);
  assert.equal(opaqueGrid.accessibility.status, 'not-needed');
  console.log('Synthetic opaque-grid detection to Received-time lookup: %d ms', Date.now() - lookupStart);
  await stop(opaque.app);
  let opened = await launch('opened', 'open');
  const direct = await run({ action: 'detect' });
  assert.equal(direct.ok, true, summary(direct)); assert.equal(direct.instances, 1, summary(direct));
  assert.equal(direct.entryWindow.pid, opened.app.pid); assert.equal(direct.diagnostics.windowsScanned, 1);
  assert.equal(direct.openErxWindows, 1, summary(direct)); assert.deepEqual(direct.pons, ['SYNTHETIC-OPEN'], summary(direct));
  assert.equal(direct.fields.sig.value, 'OLD OPEN SIG');
  const grid = direct.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.equal(grid.initialRows, 30); assert.equal(grid.rowCount, 80); assert.equal(grid.complete, false); assert.equal(grid.pages, 0, summary(direct));
  assert.ok(grid.rows.some(r => r.index === 67 && r.value === 'SYNTHETIC-OPEN'));
  assert.equal(grid.ponFound, true); assert.equal(grid.stopReason, 'pon-found'); assert.equal(grid.rows.length, 68);
  assert.equal(grid.gridSweepRowsAttempted, 68);
  assert.match(grid.method, /\+ GridPattern/);
  assert.equal(grid.reviewPosition, 'unchanged'); assert.equal(grid.anchorVisible, false);
  assert.equal((await readFile(path.join(opened.dir, 'state'), 'utf8')).split(',')[1], '0');
  assert.ok(!direct.warnings.some(w => w.includes('could not be read')));
  assert.equal(grid.accessibility.status, 'not-needed');
  const positioned = await run({ action: 'detect', positionReview: true, entryWindow: direct.entryWindow });
  assert.equal(positioned.diagnostics.scanMode, 'remembered-entry'); assert.equal(positioned.diagnostics.windowsScanned, 1);
  assert.equal(positioned.diagnostics.windows.find(w => w.openErx).grids[0].reviewPosition, 'rxfill-visible');
  assert.equal((await readFile(path.join(opened.dir, 'state'), 'utf8')).split(',')[0], '38');
  // No read/scroll of the other instance's queue grid, despite an identical ID.
  await assert.rejects(readFile(path.join(triage.dir, 'state')));
  await stop(opened.app); opened = await launch('scroll-opened', 'open', 'scroll');
  const scrolled = await run({ action: 'detect' });
  assert.deepEqual(scrolled.pons, ['SYNTHETIC-OPEN'], summary(scrolled));
  const scrollGrid = scrolled.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.ok(scrollGrid.pages >= 3, summary(scrolled)); assert.equal(scrollGrid.ponFound, true); assert.equal(scrollGrid.reviewPosition, 'unchanged');
  assert.equal((await readFile(path.join(opened.dir, 'state'), 'utf8')).split(',')[0], '50');
  await stop(idle.app); const second = await launch('second', 'open-second');
  const secondBefore = await readFile(path.join(second.dir, 'state'), 'utf8');
  const pinned = await run({ action: 'detect', entryWindow: scrolled.entryWindow });
  assert.equal(pinned.instances, 1); assert.equal(pinned.openErxWindows, 1); assert.equal(pinned.pon, 'SYNTHETIC-OPEN');
  assert.equal(pinned.diagnostics.windowsScanned, 1); assert.equal(pinned.diagnostics.scanMode, 'remembered-entry');
  assert.deepEqual(pinned.diagnostics.windows.map(w => w.pid), [opened.app.pid]);
  assert.ok(!pinned.warnings.some(w => w.startsWith('Multiple PONs')));
  assert.equal(await readFile(path.join(second.dir, 'state'), 'utf8'), secondBefore);
  const inspected = await run({ action: 'inspect', entryWindow: scrolled.entryWindow });
  assert.deepEqual(inspected.diagnostics.windows.map(w => w.pid), [opened.app.pid]);
  assert.equal(await readFile(path.join(second.dir, 'state'), 'utf8'), secondBefore);
  const wrongStart = await run({ action: 'detect', entryWindow: { ...scrolled.entryWindow, started: '0' } });
  assert.equal(wrongStart.ok, false); assert.equal(wrongStart.windowSelectionRequired, true); assert.equal(wrongStart.diagnostics.windowsScanned, 0);
  // Even after another open E-Rx comes to the front, sends inspect only their
  // previously chosen destination window and do not change the entry selection.
  const sent = await run({ action: 'send', expected: scrolled, pon: scrolled.pon, field: 'sig', value: 'TECHNICIAN APPROVED' });
  assert.equal(sent.verified, true, summary(sent));
  assert.equal(await readFile(path.join(second.dir, 'state'), 'utf8'), secondBefore);
  await stop(opened.app);
  const missing = await run({ action: 'detect', entryWindow: scrolled.entryWindow });
  assert.equal(missing.ok, false); assert.equal(missing.windowSelectionRequired, true); assert.equal(missing.diagnostics.windowsScanned, 0);
  assert.equal(await readFile(path.join(second.dir, 'state'), 'utf8'), secondBefore);
  await stop(second.app); opened = await launch('failed-scroll', 'open', 'fail');
  const partial = await run({ action: 'detect', positionReview: true });
  const partialGrid = partial.diagnostics.windows.find(w => w.pid === opened.app.pid).grids[0];
  assert.equal(partialGrid.complete, false); assert.equal(partialGrid.reviewPosition, 'bottom');
  assert.ok(partialGrid.issues.some(issue => issue.includes('inspection failed')));
  assert.equal((await readFile(path.join(opened.dir, 'state'), 'utf8')).split(',')[0], '50');
  assert.ok(!partial.warnings.some(w => w.includes('restored')));
  await stop(opened.app);
  opened = await launch('raw-delayed', 'open', 'raw-delay');
  const raw = await run({ action: 'detect' });
  assert.deepEqual(raw.pons, ['SYNTHETIC-OPEN'], summary(raw));
  const rawGrid = raw.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.equal(rawGrid.rowCount, 106); assert.ok(rawGrid.nullCells > 0); assert.equal(rawGrid.ponFound, true, summary(raw));
  assert.equal(rawGrid.reviewPosition, 'unchanged', summary(raw));
  assert.ok(rawGrid.viewports.some(v => v.view === 'raw' && v.rows > 0));
  assert.ok(rawGrid.viewports.some(v => v.attempt > 0 && v.rows > 0));
  assert.equal((await readFile(path.join(opened.dir, 'state'), 'utf8')).split(',')[0], '75');
  const rawPositioned = await run({ action: 'detect', positionReview: true, entryWindow: raw.entryWindow });
  assert.equal(rawPositioned.diagnostics.windows.find(w => w.openErx).grids[0].reviewPosition, 'rxfill-visible', summary(rawPositioned));
  assert.equal((await readFile(path.join(opened.dir, 'state'), 'utf8')).split(',')[0], '64');
  await stop(opened.app); opened = await launch('indexed-visible', 'open', 'indexed-visible');
  const indexedVisible = await run({ action: 'detect' });
  assert.equal(indexedVisible.pon, 'SYNTHETIC-OPEN', summary(indexedVisible));
  const indexedGrid = indexedVisible.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.equal(indexedGrid.initialRows, 0);
  assert.ok(indexedGrid.viewports.some(v => v.view === 'indexed-viewport' && v.rows > 0));
  await stop(opened.app); opened = await launch('interior-only', 'open', 'interior-only');
  const interior = await run({ action: 'detect' });
  const interiorGrid = interior.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.equal(interiorGrid.initialRows, 0);
  assert.equal(interiorGrid.rowCount, 127);
  assert.equal(interiorGrid.gridSweepRowsAttempted, 3);
  assert.equal(interiorGrid.stopReason, 'pon-found', summary(interior));
  assert.deepEqual(interior.pons, ['SYNTHETIC-OPEN']);
  assert.ok(interiorGrid.viewports.some(v => v.view === 'indexed-viewport' && v.visibleRows.includes(64)));
  await stop(opened.app); opened = await launch('stale-page', 'open', 'stale-page');
  const stale = await run({ action: 'detect' });
  const staleGrid = stale.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.equal(staleGrid.initialRows, 30, summary(stale));
  assert.ok(staleGrid.staleGridPages > 0, summary(stale));
  assert.deepEqual(stale.pons, ['SYNTHETIC-OPEN'], summary(stale));
  assert.ok(staleGrid.viewports.some(v => v.view === 'indexed-viewport' && v.visibleRows.includes(40)), summary(stale));
  for (const mode of ['point-only', 'point-narrow']) {
    await stop(opened.app); opened = await launch(mode, 'open', mode);
    const pointed = await run({ action: 'detect' });
    assert.equal(pointed.pon, 'SYNTHETIC-OPEN', summary(pointed));
    assert.equal(pointed.diagnostics.windowsScanned, 1);
    const pointGrid = pointed.diagnostics.windows.find(w => w.openErx).grids[0];
    assert.equal(pointGrid.initialRows, 0); assert.ok(pointGrid.nullCells > 0);
    assert.ok(pointGrid.viewports.some(v => v.view === 'point' && v.rows > 0), summary(pointed));
    assert.equal(pointGrid.ponFound, true); assert.equal(pointGrid.reviewPosition, 'unchanged');
  }
  await stop(opened.app); opened = await launch('zero-count', 'open', 'zero-count');
  const zero = await run({ action: 'detect' });
  const zeroGrid = zero.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.deepEqual(zero.pons, [], summary(zero));
  assert.equal(zeroGrid.rowCount, 0);
  assert.equal(zeroGrid.columnCount, 2);
  assert.equal(zeroGrid.complete, false);
  assert.equal(zeroGrid.stopReason, 'provider-or-scan-limit');
  assert.equal(zeroGrid.gridSweepRowsAttempted, 0);
  assert.doesNotMatch(zeroGrid.method, /\+ GridPattern/);
  assert.ok(zero.warnings.some(w => w.startsWith('The PON could not be read')), summary(zero));
  assert.deepEqual((await readFile(path.join(opened.dir, 'state'), 'utf8')).split(',').slice(1), ['0', '0']);
  await stop(opened.app); opened = await launch('empty-provider', 'open', 'empty');
  const empty = await run({ action: 'detect' });
  const emptyGrid = empty.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.deepEqual(empty.pons, []); assert.equal(emptyGrid.complete, false); assert.equal(emptyGrid.ponFound, false);
  assert.equal(emptyGrid.rows.length, 0); assert.ok(emptyGrid.nullCells > 0);
  assert.equal(emptyGrid.gridSweepRowsAttempted, 3, summary(empty));
  assert.ok(emptyGrid.rowFailures >= 3); // Also includes viewport errors.
  assert.ok(emptyGrid.viewports.some(v => v.view === 'raw' && v.sample.length > 0));
  assert.ok(emptyGrid.viewports.some(v => v.view === 'point' && v.rows === 0));
  assert.ok(emptyGrid.issues.every(issue => !issue.includes('NullReferenceException')));
  assert.equal((await readFile(path.join(opened.dir, 'state'), 'utf8')).split(',')[0], '76');
  await stop(opened.app); opened = await launch('point-overlay', 'open', 'point-overlay');
  const overlay = await run({ action: 'detect' });
  assert.deepEqual(overlay.pons, [], summary(overlay));
  assert.ok(overlay.diagnostics.windows.find(w => w.openErx).grids[0].viewports.some(v => v.view === 'point' && v.rejected > 0), summary(overlay));
  await stop(opened.app); opened = await launch('compound-pon', 'open', 'compound-pon');
  const compound = await run({ action: 'detect' });
  assert.equal(compound.pon, '123456789:0000123456', summary(compound));
  const compoundGrid = compound.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.equal(compoundGrid.rowCount, 114); assert.equal(compoundGrid.ponCandidates[0].accepted, true);
  assert.equal(compoundGrid.ponCandidates[0].index, 113);
  await stop(opened.app); opened = await launch('auto-scroll-delayed', 'open', 'auto-scroll-delayed');
  const delayedIndex = await run({ action: 'detect' });
  assert.equal(delayedIndex.pon, 'SYNTHETIC-OPEN', summary(delayedIndex));
  const delayedGrid = delayedIndex.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.equal(delayedGrid.initialRows, 0);
  assert.ok(delayedGrid.viewports.some(v => v.view === 'indexed-viewport' && v.retries > 0), summary(delayedIndex));
  await stop(opened.app); opened = await launch('auto-scroll-empty', 'open', 'auto-scroll-empty');
  const moved = await run({ action: 'detect' });
  assert.deepEqual(moved.pons, [], summary(moved));
  const movedGrid = moved.diagnostics.windows.find(w => w.openErx).grids[0];
  assert.ok(movedGrid.pages >= 5, summary(moved));
  assert.ok(movedGrid.viewports.some(v => v.view === 'indexed-viewport' && v.viewportRestore === 'restored'), summary(moved));
  assert.ok(movedGrid.viewports.filter(v => v.view === 'indexed-viewport').every(v => v.probes <= 3), summary(moved));
  assert.equal(movedGrid.finalVerticalPercent, 100, summary(moved));
  // A provider that stops exposing cells in the SAME remembered window. This
  // reproduces the reported failure instead of merely testing a different window.
  await stop(opened.app); await accessibility('off');
  opened = await launch('accessibility-lost', 'open', 'accessibility-lost');
  const healthy = await run({ action: 'detect' });
  assert.equal(healthy.pon, 'SYNTHETIC-OPEN', summary(healthy));
  assert.equal(healthy.diagnostics.windows[0].grids[0].accessibility.status, 'not-needed');
  await writeFile(path.join(opened.dir, 'lose-cells'), 'simulate discarded provider peers');
  // The fixture polls for the trigger; its old viewport must become empty first.
  await new Promise(resolve => setTimeout(resolve, 250));
  const unrelated = await launch('unrelated-during-recovery', 'open-second');
  const unrelatedBefore = await readFile(path.join(unrelated.dir, 'state'), 'utf8');
  for (let attempt = 0; attempt < 2; attempt++) {
    const recovered = await run({ action: 'detect', entryWindow: healthy.entryWindow });
    assert.equal(recovered.pon, 'SYNTHETIC-OPEN', summary(recovered));
    assert.equal(recovered.diagnostics.windowsScanned, 1);
    assert.deepEqual(recovered.diagnostics.windows.map(w => w.pid), [opened.app.pid]);
    const recoveredGrid = recovered.diagnostics.windows[0].grids[0];
    assert.equal(recoveredGrid.initialRows, 0, summary(recovered));
    assert.equal(recoveredGrid.accessibility.status, 'enabled-temporarily', summary(recovered));
    assert.equal(recoveredGrid.accessibility.rowsRecovered, true);
    assert.equal(recoveredGrid.accessibility.cleanup, 'restored', summary(recovered));
    assert.equal(recoveredGrid.accessibility.before, false); assert.equal(recoveredGrid.accessibility.after, false);
    assert.ok(recoveredGrid.accessibility.refreshedGridId);
    assert.equal(await accessibility('get'), 'off');
    assert.equal(await readFile(path.join(unrelated.dir, 'state'), 'utf8'), unrelatedBefore);
  }
  await stop(unrelated.app); await stop(opened.app);
  opened = await launch('accessibility-fault', 'open', 'accessibility-fault');
  const faulted = await run({ action: 'detect' });
  assert.deepEqual(faulted.pons, [], summary(faulted));
  assert.ok(faulted.diagnostics.windows[0].grids[0].issues.some(issue => issue.includes('Recovery found 0 visible')), summary(faulted));
  assert.equal(faulted.diagnostics.windows[0].grids[0].accessibility.cleanup, 'restored', summary(faulted));
  assert.equal(await accessibility('get'), 'off');
  // The owner must preserve a pre-existing screen-reader flag even when an
  // empty provider never recovers, and must restore after abrupt reader death.
  await stop(opened.app); await accessibility('on');
  opened = await launch('already-accessible-empty', 'open', 'empty');
  const enabled = await run({ action: 'detect' });
  assert.deepEqual(enabled.pons, [], summary(enabled));
  const enabledRecovery = enabled.diagnostics.windows[0].grids[0].accessibility;
  assert.equal(enabledRecovery.status, 'already-enabled'); assert.equal(enabledRecovery.cleanup, 'unchanged');
  assert.equal(await accessibility('get'), 'on');
  assert.ok(enabled.warnings.some(w => w.includes('Close and reopen the E-Rx detail screen')));
  await accessibility('off');
  const owner = spawn(helper, ['--accessibility-lease', String(opened.app.pid), enabled.entryWindow.started], { stdio: ['pipe', 'pipe', 'inherit'] });
  guards.add(owner);
  const ownerLines = createInterface({ input: owner.stdout })[Symbol.asyncIterator]();
  const ownerExit = new Promise((resolve, reject) => { owner.on('error', reject); owner.on('exit', code => code === 0 ? resolve() : reject(new Error(`Accessibility owner exited ${code}`))); });
  const ready = JSON.parse((await ownerLines.next()).value);
  assert.equal(ready.status, 'enabled-temporarily'); assert.equal(await accessibility('get'), 'on');
  // Leave its input pipe OPEN: the watchdog, not EOF, must detect the killed parent.
  await stop(opened.app);
  const cleaned = JSON.parse((await ownerLines.next()).value);
  assert.equal(cleaned.cleanup, 'restored'); await ownerExit; guards.delete(owner);
  assert.equal(await accessibility('get'), 'off');
  console.log('Multi-instance UIA passed: remembered-window-only detection, diagnostics and sending; unrelated open E-Rx ignored; stale/closed window handling; PON-first indexed/scroll/raw reads and optional review positioning.');
  console.log('Empty-cell recovery passed: discarded peers in a remembered window, repeat detection, unrelated instances untouched, provider failure cleanup, existing accessibility state preserved, killed-parent cleanup.');
} finally {
  for (const guard of guards) { guard.stdin.end(); await new Promise(resolve => { guard.once('exit', resolve); setTimeout(resolve, 5000); }); }
  for (const app of apps) await stop(app);
  if (restoreAccessibility) await restoreAccessibility();
  await rm(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
}
