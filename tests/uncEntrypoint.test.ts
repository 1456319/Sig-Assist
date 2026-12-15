// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { sameEntrypoint as sameBridgeEntrypoint } from '../scripts/iguana-bridge.mjs';
import { sameEntrypoint as sameIdentityEntrypoint } from '../scripts/build-identity.mjs';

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
