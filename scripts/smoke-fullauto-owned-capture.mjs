import assert from 'node:assert/strict';
import { helperExecutable, executeDesktopHelper } from './framework-desktop.mjs';

if (process.platform !== 'win32') throw new Error('Windows is required for isolated owned HWND capture.');
const helper = await helperExecutable();
const requireInteractive = process.argv.includes('--require-interactive');
const run = async mode => JSON.parse(await executeDesktopHelper(helper, ['--owned-fixture-capture', mode], '', 5000));
const guardReasons = ['OWNERSHIP', 'NOT_VISIBLE', 'DPI', 'BOUNDS', 'OCCLUDED', 'FOCUS', 'RENDER_FAILED', 'UNSUPPORTED'];
for (const mode of ['unowned', 'bounds', 'minimized', 'occluded', 'focus', 'invalid']) {
  const result = await run(mode);
  assert.equal(result.ok, false, 'Unsafe fixture must not return pixels: ' + mode);
  assert.equal(result.code, 'CAPTURE_UNAVAILABLE');
  assert.equal(result.png, undefined);
  assert.ok(guardReasons.includes(result.reason) || result.reason === 'INVALID_FIXTURE' ||
    (mode === 'focus' && result.reason === 'FIXTURE_LAYOUT_UNAVAILABLE'));
  if (mode === 'focus' && requireInteractive) assert.equal(result.reason, 'FOCUS',
    'Interactive focus proof requires a non-overlapping foreground blocker; use an adequate isolated monitor.');
  console.log('Owned fixture rejection:', mode, result.reason);
}
let successful = 0;
for (const mode of ['root', 'modal']) {
  const result = await run(mode);
  if (!result.ok) {
    assert.equal(result.png, undefined);
    assert.equal(result.code, 'CAPTURE_UNAVAILABLE');
    assert.ok(guardReasons.includes(result.reason));
    console.log('Owned fixture held:', mode, result.reason);
    continue;
  }
  assert.equal(result.code, 'SYNTHETIC_OWNED_HWND');
  assert.equal(result.surface, mode === 'modal' ? 'owned_modal' : 'root');
  assert.equal(result.dpi, 96);
  const png = Buffer.from(result.png, 'base64');
  assert.ok(png.length > 33 && png.length <= 256 * 1024);
  assert.deepEqual([...png.subarray(0, 8)], [137,80,78,71,13,10,26,10]);
  assert.equal(png.readUInt32BE(16), 640); assert.equal(png.readUInt32BE(20), 320);
  successful++;
  console.log('Owned fixture PNG verified:', mode);
}
if (requireInteractive) assert.equal(successful, 2, 'Interactive 96-DPI proof requires both root and modal capture.');
else if (successful !== 2) console.log('Positive capture remains unverified; run on an isolated interactive 96-DPI fixture desktop with --require-interactive.');
