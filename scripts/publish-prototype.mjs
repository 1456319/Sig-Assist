import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sameEntrypoint, verifyPortableBuild } from './build-identity.mjs';

export const generatedFiles = ['windows-demo/index.html', 'windows-demo/BUILD.json', 'windows-demo/Sig-Assist-Windows-Demo.zip'];
const supportedBranches = new Set(['prototype', 'Prototype-FullAuto']);

export function bumpPatchVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version || '');
  if (!match) throw new Error(`Invalid semantic version: ${version}`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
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
  const extraFiles = [];
  try {
    const previous = JSON.parse(execFileSync('git', ['show', 'HEAD:windows-demo/BUILD.json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    const current = JSON.parse(readFileSync('windows-demo/BUILD.json', 'utf8'));
    const pkgRaw = readFileSync('package.json', 'utf8');
    const pkg = JSON.parse(pkgRaw);
    if (previous.buildId && current.buildId && previous.buildId !== current.buildId && pkg.version === previous.version) {
      const nextVersion = bumpPatchVersion(pkg.version);
      writeFileSync('package.json', pkgRaw.replace(`"version": "${pkg.version}"`, `"version": "${nextVersion}"`));
      execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'prototype:package'], { stdio: 'inherit' });
      verifyPortableBuild();
      extraFiles.push('package.json');
    }
  } catch { /* Proceed with the already verified build if prior manifest is absent. */ }
  console.log(`Prototype download: ${publishPrototype({ sourceSha, branch, extraFiles })}`);
}
