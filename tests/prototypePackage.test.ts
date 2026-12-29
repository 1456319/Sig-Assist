// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { extractCheckoutBundle, buildInputPaths, getBuildIdentity, verifyPortableBuild } from '../scripts/build-identity.mjs';
import { bumpPatchVersion, generatedFiles, prepareAutoVersionBump, publishPrototype } from '../scripts/publish-prototype.mjs';

const folders: string[] = [];
function temporary() { const p = mkdtempSync(path.join(tmpdir(), 'sig-package-')); folders.push(p); return p; }
afterEach(() => { for (const p of folders.splice(0)) rmSync(p, { recursive: true, force: true }); });

function builtFixture() {
  const root = temporary();
  for (const file of buildInputPaths()) {
    const dest = path.join(root, file); mkdirSync(path.dirname(dest), { recursive: true }); copyFileSync(file, dest);
  }
  const identity = getBuildIdentity(root);
  writeFileSync(path.join(root, 'windows-demo/BUILD.json'), JSON.stringify(identity));
  writeFileSync(path.join(root, 'windows-demo/index.html'), `<meta name="sig-assist-version" content="${identity.version}"><meta name="sig-assist-build" content="${identity.buildId}">`);
  return { root, identity };
}

describe('prototype source/package identity', () => {
  it('keeps both connector shortcuts as forwarding scripts with one implementation', () => {
    for (const [file, prefix] of [['start-iguana-connector.bat', ''], ['windows-demo/Start-Iguana-Connector.bat', '..\\']]) {
      expect(readFileSync(file, 'utf8').trim().split(/\r?\n/)).toEqual([
        '@echo off', 'setlocal EnableExtensions DisableDelayedExpansion',
        'call "%~dp0' + prefix + 'windows\\launch-connector.cmd" %*', 'exit /b %errorlevel%',
      ]);
    }
  });
  it('lets the root source launcher auto-update from Prototype-FullAuto and recover from a stale build without npm', () => {
    const launcher = readFileSync('windows/launch-connector.cmd', 'utf8');
    const sourceBlock = launcher.slice(launcher.indexOf(':source_build'), launcher.indexOf(':launch'));
    expect(sourceBlock).toContain('if not "%SIG_ASSIST_NO_UPDATE%"=="1" call :sync_app_update');
    expect(sourceBlock).toContain('--extract-checkout');
    expect(sourceBlock).toContain('set "SIG_BRIDGE=%SIG_RECOVERY%\\iguana-bridge.mjs"');
    expect(launcher).not.toContain('SIG_FORCE_UPDATE');
  });
  it('extracts a complete checkout fallback and rejects a different build, version or stale page', () => {
    const { root, identity } = builtFixture();
    const demo = path.join(root, 'windows-demo');
    const target = path.join(root, 'offline copy');
    const helpers = ['iguana-bridge.mjs', 'framework-desktop.mjs', 'framework-erx-context.mjs',
      'pilot-journal.mjs', 'pilot-deidentification.mjs', 'framework-observer.mjs', 'FrameworkDesktop.cs'];
    for (const name of helpers) writeFileSync(path.join(demo, name), 'bundled helper');
    const pack = () => execFileSync('tar', ['-cf', path.join(demo, 'Sig-Assist-Windows-Demo.zip'), '-C', demo, 'BUILD.json', 'index.html', ...helpers]);
    pack();
    expect(extractCheckoutBundle(target, root, 'tar')).toEqual(identity);
    expect(() => extractCheckoutBundle(target, root, 'tar')).toThrow();
    expect(readFileSync(path.join(target, helpers[0]), 'utf8')).toBe('bundled helper');
    rmSync(target, { recursive: true });
    writeFileSync(path.join(demo, 'BUILD.json'), JSON.stringify({ ...identity, buildId: 'b'.repeat(64) }));
    expect(() => extractCheckoutBundle(target, root, 'tar')).toThrow(/do not match/);
    pack();
    expect(() => extractCheckoutBundle(target, root, 'tar')).toThrow(/page build is stale/);
    writeFileSync(path.join(root, 'package.json'), '{"version":"99.0.0"}');
    expect(() => extractCheckoutBundle(target, root, 'tar')).toThrow(/version mismatch/);
  });
  it('accepts the matching portable build without needing a Git checkout', () => {
    const { root, identity } = builtFixture(); expect(verifyPortableBuild(root)).toEqual(identity);
  });
  it.each(['start-iguana-connector.bat', 'windows/launch-connector.cmd', 'windows-demo/Start-Iguana-Connector.bat', 'src/App.tsx', 'scripts/iguana-bridge.mjs', 'windows/FrameworkDesktop.cs', 'package.json'])('rejects stale packaging after %s changes', file => {
    const { root, identity } = builtFixture(); const target = path.join(root, file);
    if (file === 'package.json') {
      const pkg = JSON.parse(readFileSync(target, 'utf8')); pkg.version = '99.0.0'; writeFileSync(target, JSON.stringify(pkg));
    } else writeFileSync(target, readFileSync(target, 'utf8') + '\n// Synthetic change\n');
    expect(getBuildIdentity(root).buildId).not.toBe(identity.buildId);
    expect(() => verifyPortableBuild(root)).toThrow(/stale/);
  });
  it('fingerprints public site settings but ignores private login overrides', () => {
    const { root, identity } = builtFixture();
    const file = path.join(root, 'config/iguana-site.json');
    const settings = JSON.parse(readFileSync(file, 'utf8'));
    expect(settings.fallbackCredentials).toBeUndefined();
    settings.fallbackCredentials = { username: 'synthetic', password: 'synthetic' };
    writeFileSync(file, JSON.stringify(settings));
    expect(getBuildIdentity(root)).toEqual(identity);
    for (const key of ['serverUrl', 'channel']) {
      writeFileSync(file, JSON.stringify({ ...settings, [key]: 'changed' }));
      expect(() => verifyPortableBuild(root)).toThrow(/stale/);
    }
  });
  it('rejects a stale HTML page even if its manifest was updated', () => {
    const { root, identity } = builtFixture();
    writeFileSync(path.join(root, 'windows-demo/index.html'), `<meta name="sig-assist-version" content="0.0.0"><meta name="sig-assist-build" content="${identity.buildId}">`);
    expect(() => verifyPortableBuild(root)).toThrow(/page version is stale/);
  });
  it('normalizes Windows text line endings and detects binary asset changes', () => {
    const { root, identity } = builtFixture(); const target = path.join(root, 'src/App.tsx');
    writeFileSync(target, readFileSync(target, 'utf8').replace(/\r?\n/g, '\r\n'));
    expect(getBuildIdentity(root)).toEqual(identity);
    mkdirSync(path.join(root, 'public')); writeFileSync(path.join(root, 'public/icon.ico'), Buffer.from([255]));
    const first = getBuildIdentity(root); writeFileSync(path.join(root, 'public/icon.ico'), Buffer.from([254]));
    expect(getBuildIdentity(root).buildId).not.toBe(first.buildId);
  });
});

function repository(branch = 'prototype') {
  const root = temporary(), bare = path.join(root, 'remote.git'), cwd = path.join(root, 'checkout');
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  execFileSync('git', ['init', '--bare', bare], { stdio: 'ignore' }); mkdirSync(cwd);
  git('init'); git('config', 'user.name', 'Synthetic Test'); git('config', 'user.email', 'test@example.invalid');
  git('checkout', '-b', branch); git('remote', 'add', 'origin', bare);
  for (const file of generatedFiles) { mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true }); writeFileSync(path.join(cwd, file), 'original'); }
  writeFileSync(path.join(cwd, 'source.txt'), 'source'); git('add', '.'); git('commit', '-m', 'Synthetic source'); git('push', '-u', 'origin', branch);
  return { root, cwd, git, sourceSha: git('rev-parse', 'HEAD') };
}

describe('prototype automatic publication', () => {
  it('increments semantic patch versions and rejects invalid strings', () => {
    expect(bumpPatchVersion('0.1.43')).toBe('0.1.44');
    expect(bumpPatchVersion('1.2.9')).toBe('1.2.10');
    expect(() => bumpPatchVersion('0.1')).toThrow(/Invalid semantic version/);
  });
  it.each(['prototype', 'Prototype-FullAuto'])('publishes only generated downloads to %s and leaves unrelated work out of the commit', branch => {
    const { cwd, git, sourceSha } = repository(branch);
    for (const file of generatedFiles) writeFileSync(path.join(cwd, file), 'new package');
    writeFileSync(path.join(cwd, 'source.txt'), 'uncommitted');
    expect(publishPrototype({ cwd, sourceSha, branch })).toBe('published');
    const head = git('rev-parse', 'HEAD'); expect(head).not.toBe(sourceSha);
    expect(git('rev-parse', `origin/${branch}`)).toBe(head);
    expect(git('diff-tree', '--no-commit-id', '--name-only', '-r', head).split(/\r?\n/).sort()).toEqual([...generatedFiles].sort());
    expect(git('show', 'HEAD:source.txt')).toBe('source');
    expect(git('show', `origin/${branch}:windows-demo/index.html`)).toBe('new package');
  });
  it('includes explicit extraFiles such as auto-bumped package.json when supplied', () => {
    const { cwd, git, sourceSha } = repository('prototype');
    for (const file of generatedFiles) writeFileSync(path.join(cwd, file), 'new package');
    writeFileSync(path.join(cwd, 'package.json'), '{"version":"0.1.44"}');
    expect(publishPrototype({ cwd, sourceSha, branch: 'prototype', extraFiles: ['package.json'] })).toBe('published');
    const head = git('rev-parse', 'HEAD');
    expect(git('diff-tree', '--no-commit-id', '--name-only', '-r', head).split(/\r?\n/).sort()).toEqual([...generatedFiles, 'package.json'].sort());
  });
  it('does not add a commit when the downloads already match', () => {
    const { cwd, git, sourceSha } = repository(); expect(publishPrototype({ cwd, sourceSha })).toBe('unchanged');
    expect(git('rev-parse', 'origin/prototype')).toBe(sourceSha);
  });
  it('skips an older build if a newer source commit is on prototype', () => {
    const { cwd, git, sourceSha } = repository();
    writeFileSync(path.join(cwd, 'source.txt'), 'newer source'); git('add', 'source.txt'); git('commit', '-m', 'Newer source'); git('push');
    const newer = git('rev-parse', 'HEAD'); git('checkout', '--detach', sourceSha);
    writeFileSync(path.join(cwd, generatedFiles[0]), 'old build');
    expect(publishPrototype({ cwd, sourceSha })).toBe('superseded');
    expect(git('rev-parse', 'origin/prototype')).toBe(newer);
    expect(git('show', 'origin/prototype:windows-demo/index.html')).toBe('original');
  });
  it('refuses unrelated staged content instead of committing it with a package', () => {
    const { cwd, git, sourceSha } = repository();
    writeFileSync(path.join(cwd, 'source.txt'), 'unrelated staged'); git('add', 'source.txt');
    expect(() => publishPrototype({ cwd, sourceSha })).toThrow(/unrelated staged/);
    expect(git('rev-parse', 'origin/prototype')).toBe(sourceSha);
  });
  it('auto-bumps package.json and package-lock.json when buildId changes without a manual version bump', () => {
    const { cwd, git } = repository('Prototype-FullAuto');
    writeFileSync(path.join(cwd, 'package.json'), '{\n  "name": "test",\n  "version": "0.1.44"\n}\n');
    writeFileSync(path.join(cwd, 'package-lock.json'), JSON.stringify({ name: 'test', version: '0.1.44', lockfileVersion: 3, packages: { '': { name: 'test', version: '0.1.44' } } }, null, 2) + '\n');
    writeFileSync(path.join(cwd, 'windows-demo/BUILD.json'), JSON.stringify({ schemaVersion: 1, version: '0.1.44', buildId: 'old-build-id' }));
    git('add', 'package.json', 'package-lock.json', 'windows-demo/BUILD.json');
    git('commit', '-m', 'Seed build manifest');

    // Simulate a new build with a changed buildId while package.json is still 0.1.44
    writeFileSync(path.join(cwd, 'windows-demo/BUILD.json'), JSON.stringify({ schemaVersion: 1, version: '0.1.44', buildId: 'new-build-id' }));
    const extra = prepareAutoVersionBump({ cwd });
    expect(extra).toEqual(['package.json', 'package-lock.json']);
    expect(JSON.parse(readFileSync(path.join(cwd, 'package.json'), 'utf8')).version).toBe('0.1.45');
    const lock = JSON.parse(readFileSync(path.join(cwd, 'package-lock.json'), 'utf8'));
    expect(lock.version).toBe('0.1.45');
    expect(lock.packages[''].version).toBe('0.1.45');
  });
  it('does not auto-bump when buildId is unchanged or version was already bumped manually', () => {
    const { cwd, git } = repository('Prototype-FullAuto');
    writeFileSync(path.join(cwd, 'package.json'), '{\n  "name": "test",\n  "version": "0.1.44"\n}\n');
    writeFileSync(path.join(cwd, 'windows-demo/BUILD.json'), JSON.stringify({ schemaVersion: 1, version: '0.1.44', buildId: 'same-id' }));
    git('add', 'package.json', 'windows-demo/BUILD.json');
    git('commit', '-m', 'Seed build manifest');
    expect(prepareAutoVersionBump({ cwd })).toEqual([]);
  });
  it('rejects unsupported target branches', () => {
    const { cwd, sourceSha } = repository();
    expect(() => publishPrototype({ cwd, sourceSha, branch: 'main' })).toThrow(/Unsupported prototype branch/);
  });
});
