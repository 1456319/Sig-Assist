import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inputs = [
  'config/iguana-site.json', 'package.json', 'package-lock.json', 'index.html', 'vite.config.ts', 'tsconfig.app.json',
  'scripts/build-identity.mjs', 'scripts/build-demo.mjs', 'scripts/package-demo.py',
  'scripts/iguana-bridge.mjs', 'scripts/framework-desktop.mjs', 'scripts/framework-erx-context.mjs', 'scripts/pilot-journal.mjs', 'scripts/pilot-deidentification.mjs', 'scripts/framework-observer.mjs',
  'windows/FrameworkDesktop.cs', 'windows/Start-Sig-Assist.cmd', 'windows/Start-Sig-Assist-LAN.cmd',
  'windows/launch-connector.cmd', 'start-iguana-connector.bat',
  'windows-demo/Start-Sig-Assist.bat', 'windows-demo/Start-Iguana-Connector.bat',
  'docs/TECHNICIAN-FEEDBACK.md', 'docs/TEMPORARY-INTENSIFIED-LOGGING.md', 'docs/SIG-DATASET.md',
];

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

export function buildInputPaths(root = projectRoot) {
  const files = [...inputs];
  function visit(directory) {
    for (const entry of readdirSync(path.join(root, directory), { withFileTypes: true })) {
      const filename = `${directory}/${entry.name}`;
      if (entry.isDirectory()) visit(filename);
      else files.push(filename);
    }
  }
  visit('src');
  if (existsSync(path.join(root, 'public'))) visit('public');
  return files.sort();
}

export function getBuildIdentity(root = projectRoot) {
  const hash = createHash('sha256');
  for (const filename of buildInputPaths(root)) {
    hash.update(filename); hash.update('\0');
    const data = readFileSync(path.join(root, filename));
    // The portal imports exactly these fields. A local fallback login is
    // private runtime data and must not contribute to a published fingerprint.
    if (filename === 'config/iguana-site.json') {
      const { serverUrl, channel } = JSON.parse(data.toString('utf8'));
      hash.update(JSON.stringify([serverUrl, channel]));
      hash.update('\0');
      continue;
    }
    hash.update(/\.(?:tsx?|[cm]?js|json|html|css|svg|md|cs|cmd|bat|py|ps1|txt)$/.test(filename) ? data.toString('utf8').replace(/\r\n/g, '\n') : data);
    hash.update('\0');
  }
  return { schemaVersion: 1, version: JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version, buildId: hash.digest('hex') };
}

export function verifyBuildHtml(html, identity) {
  for (const [name, expected] of [['version', identity.version], ['build', identity.buildId]]) {
    const value = html.match(new RegExp(`<meta\\s+name="sig-assist-${name}"\\s+content="([^"]+)"`))?.[1];
    if (value !== expected) throw new Error(`Prebuilt page ${name} is stale. Run npm run prototype:package before publishing.`);
  }
}

export function verifyPortableBuild(root = projectRoot) {
  const expected = getBuildIdentity(root);
  const recorded = JSON.parse(readFileSync(path.join(root, 'windows-demo/BUILD.json'), 'utf8'));
  if (JSON.stringify(recorded) !== JSON.stringify(expected)) throw new Error('Prototype BUILD.json is stale. Run npm run prototype:package.');
  verifyBuildHtml(readFileSync(path.join(root, 'windows-demo/index.html'), 'utf8'), expected);
  return expected;
}

// A stale checkout without npm can run a complete prebuilt copy. Do not
// write into a shared checkout or mix the extracted page with source helpers.
export function extractCheckoutBundle(destination, root = projectRoot, tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe')) {
  const demo = path.join(root, 'windows-demo');
  const manifest = JSON.parse(readFileSync(path.join(demo, 'BUILD.json'), 'utf8'));
  const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (manifest.version !== version || !/^[a-f0-9]{64}$/.test(manifest.buildId)) throw new Error('Local package version mismatch.');
  const files = ['index.html', 'BUILD.json', 'iguana-bridge.mjs', 'framework-desktop.mjs',
    'framework-erx-context.mjs', 'pilot-journal.mjs', 'pilot-deidentification.mjs', 'framework-observer.mjs', 'FrameworkDesktop.cs'];
  mkdirSync(destination); // Exclusive creation. Never remove a pre-existing directory.
  try {
    execFileSync(tar, ['-xf', path.join(demo, 'Sig-Assist-Windows-Demo.zip'), '-C', destination, ...files]);
    const bundle = JSON.parse(readFileSync(path.join(destination, 'BUILD.json'), 'utf8'));
    if (bundle.version !== version || bundle.buildId !== manifest.buildId) throw new Error('Local ZIP and manifest do not match.');
    verifyBuildHtml(readFileSync(path.join(destination, 'index.html'), 'utf8'), bundle);
    return bundle;
  } catch (error) {
    rmSync(destination, { force: true, recursive: true });
    throw error;
  }
}

if (sameEntrypoint(process.argv[1], fileURLToPath(import.meta.url))) {
  const recovery = process.argv[2] === '--extract-checkout';
  const identity = recovery ? extractCheckoutBundle(process.argv[3]) : verifyPortableBuild();
  console.log('Prototype v' + identity.version + ' build ' + identity.buildId.slice(0, 12) +
    (recovery ? ' extracted from the local ZIP.' : ' matches current source.'));
}
