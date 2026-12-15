// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { type Server } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
// @ts-expect-error JavaScript bridge is tested in its native Node runtime.
import { sameEntrypoint as sameBridgeEntrypoint, startBridge, connectorOwnerHash } from '../scripts/iguana-bridge.mjs';
// @ts-expect-error JavaScript build identity is tested in its native Node runtime.
import { sameEntrypoint as sameIdentityEntrypoint } from '../scripts/build-identity.mjs';

const servers: Server[] = [];
const folders: string[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })));
  await Promise.all(folders.splice(0).map(folder => rm(folder, { recursive: true, force: true })));
});

describe('Windows UNC and mixed-case CLI entrypoint detection', () => {
  for (const [label, sameEntrypoint] of [
    ['iguana-bridge.mjs', sameBridgeEntrypoint],
    ['build-identity.mjs', sameIdentityEntrypoint],
  ] as const) {
    it(`${label}: matches mixed-case UNC hostnames, spaces, and parent traversal against lowercase fileURLToPath`, () => {
      const uncArgv = '\\\\Ctxfilebalt01v.pharmacy.local\\prod_citrix_redirect\\David.Williams\\Documents\\STARTUP\\2025 credits\\Sig-Assist\\windows-demo\\..\\scripts\\iguana-bridge.mjs';
      const lowerFromFileUrl = '\\\\ctxfilebalt01v.pharmacy.local\\prod_citrix_redirect\\David.Williams\\Documents\\STARTUP\\2025 credits\\Sig-Assist\\scripts\\iguana-bridge.mjs';
      expect(sameEntrypoint(uncArgv, lowerFromFileUrl, 'win32')).toBe(true);
      expect(sameEntrypoint(`\\\\?\\UNC\\Ctxfilebalt01v.pharmacy.local\\prod_citrix_redirect\\Sig-Assist\\scripts\\iguana-bridge.mjs`, '\\\\ctxfilebalt01v.pharmacy.local\\prod_citrix_redirect\\Sig-Assist\\scripts\\iguana-bridge.mjs', 'win32')).toBe(true);
      expect(sameEntrypoint('c:\\Users\\Test\\Sig-Assist\\scripts\\iguana-bridge.mjs', 'C:\\users\\test\\sig-assist\\scripts\\iguana-bridge.mjs', 'win32')).toBe(true);
    });

    it(`${label}: rejects different files or missing argv1`, () => {
      expect(sameEntrypoint(undefined, '\\\\ctxfilebalt01v.pharmacy.local\\share\\scripts\\iguana-bridge.mjs', 'win32')).toBe(false);
      expect(sameEntrypoint('\\\\Ctxfilebalt01v.pharmacy.local\\share\\scripts\\other.mjs', '\\\\ctxfilebalt01v.pharmacy.local\\share\\scripts\\iguana-bridge.mjs', 'win32')).toBe(false);
    });
  }
});

describe('Shared Citrix RDSH multi-user connector isolation', () => {
  it('assigns distinct owner hashes to different Windows/Citrix users and prevents cross-user port reuse', async () => {
    const userA = connectorOwnerHash({ USERDOMAIN: 'PHARMACY', USERNAME: 'david.williams', LOCALAPPDATA: 'C:\\Users\\david.williams\\AppData\\Local' }, 'david.williams');
    const userB = connectorOwnerHash({ USERDOMAIN: 'PHARMACY', USERNAME: 'mary.caradonna', LOCALAPPDATA: 'C:\\Users\\mary.caradonna.PHARMACY.000\\AppData\\Local' }, 'mary.caradonna');
    expect(userA).not.toBe(userB);
    expect(userA).toMatch(/^[a-f0-9]{64}$/);

    const folder = await mkdtemp(path.join(tmpdir(), 'sig-citrix-isolation-'));
    folders.push(folder);
    const htmlPath = path.join(folder, 'index.html');
    await writeFile(htmlPath, '<!DOCTYPE html><html><body><div id="root"></div><script type="module">document.getElementById("root").textContent="READY";</script></body></html>');

    const first = await startBridge({ port: 0, htmlPath, onNotice: () => {}, ownerHash: userA });
    if (first.server) servers.push(first.server);

    const second = await startBridge({ port: first.port, htmlPath, onNotice: () => {}, ownerHash: userB });
    if (second.server) servers.push(second.server);
    expect(second.reused).toBe(false);
    expect(second.port).not.toBe(first.port);

    // Second user relaunching still reuses their own connector on the fallback port.
    const secondAgain = await startBridge({ port: first.port, htmlPath, onNotice: () => {}, ownerHash: userB });
    expect(secondAgain).toMatchObject({ reused: true, server: null, url: second.url });
  });
});
