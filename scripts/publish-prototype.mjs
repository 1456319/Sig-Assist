import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sameEntrypoint, verifyPortableBuild } from './build-identity.mjs';

export const generatedFiles = ['windows-demo/index.html', 'windows-demo/BUILD.json', 'windows-demo/Sig-Assist-Windows-Demo.zip'];
const supportedBranches = new Set(['prototype', 'Prototype-FullAuto']);

export function bumpPatchVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version || '');
  if (!match) throw new Error(`Invalid semantic version: ${version}`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

/**
 * Keeps package-lock.json top-level and root package versions in sync with package.json
 * when CI auto-bumps the patch version, without rewriting unrelated dependency entries.
 */
export function syncPackageLockVersion(cwd, previousVersion, nextVersion) {
  const lockPath = path.join(cwd, 'package-lock.json');
  if (!existsSync(lockPath)) return false;
  const raw = readFileSync(lockPath, 'utf8');
  const parsed = JSON.parse(raw);
  let changed = false;
  if (parsed.version === previousVersion) {
    parsed.version = nextVersion;
    changed = true;
  }
  if (parsed.packages?.['']?.version === previousVersion) {
    parsed.packages[''].version = nextVersion;
    changed = true;
  }
  if (!changed) return false;
  writeFileSync(lockPath, JSON.stringify(parsed, null, 2) + '\n');
  return true;
}

/**
 * Checks whether the current build differs from HEAD:windows-demo/BUILD.json while
 * package.json still carries the prior version. If so, bumps package.json (and
 * package-lock.json when present) and returns the extra files to commit.
 * Only a missing prior HEAD:windows-demo/BUILD.json is ignored; bump/write errors throw.
 */
export function prepareAutoVersionBump({ cwd = process.cwd() } = {}) {
  let previous;
  try {
    previous = JSON.parse(execFileSync('git', ['show', 'HEAD:windows-demo/BUILD.json'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch {
    return [];
  }
  const current = JSON.parse(readFileSync(path.join(cwd, 'windows-demo/BUILD.json'), 'utf8'));
  const pkgPath = path.join(cwd, 'package.json');
  const pkgRaw = readFileSync(pkgPath, 'utf8');
  const pkg = JSON.parse(pkgRaw);
  if (!previous.buildId || !current.buildId || previous.buildId === current.buildId || pkg.version !== previous.version) {
    return [];
  }
  const nextVersion = bumpPatchVersion(pkg.version);
  const updatedPkg = pkgRaw.replace(`"version": "${pkg.version}"`, `"version": "${nextVersion}"`);
  if (updatedPkg === pkgRaw) throw new Error(`Unable to update version ${pkg.version} in package.json.`);
  writeFileSync(pkgPath, updatedPkg);
  const extraFiles = ['package.json'];
  if (syncPackageLockVersion(cwd, pkg.version, nextVersion)) {
    extraFiles.push('package-lock.json');
  }
  return extraFiles;
}

// Publish only a successfully checked build of the current branch head. A newer
// source push has its own CI run; an older job must never overwrite its package.
export function publishPrototype({ cwd = process.cwd(), sourceSha, branch = 'prototype', extraFiles = [] }) {
  if (!/^[a-f0-9]{40}$/.test(sourceSha || '')) throw new Error('A full source commit SHA is required.');
  if (!supportedBranches.has(branch)) throw new Error(`Unsupported prototype branch: ${branch}`);
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const refresh = () => { git('fetch', 'origin', branch); return git('rev-parse', `refs/remotes/origin/${branch}`); };
  if (refresh() !== sourceSha) return 'superseded';
  if (git('rev-parse', 'HEAD') !== sourceSha) throw new Error('Checkout does not match the validated source commit.');
  if (git('diff', '--cached', '--name-only')) throw new Error('Refusing to publish unrelated staged changes.');
  git('add', '--', ...generatedFiles, ...extraFiles);
  if (!git('diff', '--cached', '--name-only')) return 'unchanged';
  git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit', '-m', `Refresh prototype download for ${sourceSha.slice(0, 12)}`);
  try { git('push', 'origin', `HEAD:refs/heads/${branch}`); }
  catch (error) {
    // A concurrent source commit wins. Authentication/network failures at the
    // same head remain failures, rather than silently reporting publication.
    if (refresh() !== sourceSha) return 'superseded';
    throw error;
  }
  return 'published';
}

if (sameEntrypoint(process.argv[1], fileURLToPath(import.meta.url))) {
  verifyPortableBuild();
  const branch = process.env.GITHUB_REF_NAME || 'prototype';
  const sourceSha = process.env.GITHUB_SHA;
  const extraFiles = prepareAutoVersionBump();
  if (extraFiles.length > 0) {
    execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'prototype:package'], { stdio: 'inherit' });
    verifyPortableBuild();
  }
  console.log(`Prototype download: ${publishPrototype({ sourceSha, branch, extraFiles })}`);
}
