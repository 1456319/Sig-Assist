import assert from 'node:assert/strict';
import { helperExecutable, executeDesktopHelper, captureSyntheticIncidentImage, advancementHelperId } from './framework-desktop.mjs';

if (process.platform !== 'win32') throw new Error('Windows is required for native synthetic fixture rendering.');
const helper = await helperExecutable();
// Measure actual production synthetic capture path (including pin checks).
assert.match(await advancementHelperId() ?? '', /^[a-f0-9]{64}$/i);
for (const label of ['first-pinned', 'repeat-pinned']) {
  const started = performance.now();
  const image = await captureSyntheticIncidentImage('route_policy_unknown');
  console.log('Synthetic fixture capture:', label, Math.round(performance.now() - started), 'ms', image ? 'ok' : 'unavailable');
  assert.ok(image, 'Pinned synthetic capture must succeed in the Windows fixture smoke');
}

// Separate native fixture render; no pixels from the DocuTrack window or desktop.
const rendering = JSON.parse(await executeDesktopHelper(helper, [], JSON.stringify({ action: 'synthetic-incident-image', scenario: 'field_recalculated' }), 3000));
assert.equal(rendering.ok, true); assert.equal(rendering.code, 'SYNTHETIC_FIXTURE_RENDER');
const png = Buffer.from(rendering.png, 'base64');
assert.ok(png.length > 33 && png.length <= 256 * 1024);
assert.deepEqual([...png.subarray(0, 8)], [137,80,78,71,13,10,26,10]);
assert.equal(png.readUInt32BE(16), 640); assert.equal(png.readUInt32BE(20), 320);
const unavailable = JSON.parse(await executeDesktopHelper(helper, [], JSON.stringify({ action: 'synthetic-incident-image', scenario: 'write_uncertain' }), 3000));
assert.equal(unavailable.ok, false); assert.equal(unavailable.png, undefined);
console.log('Verified isolated synthetic fixture rendering; no desktop pixels or external windows captured.');

