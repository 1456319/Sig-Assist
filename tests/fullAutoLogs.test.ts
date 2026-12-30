import { describe, expect, it } from 'vitest';
import { FullAutoLogs } from '../src/lib/diagnostics/shareable';
import type { DiagnosticEvent } from '../src/lib/iguana/types';

const privateText = 'DO-NOT-EXPORT-123456';
const event = (stage: string, details: Record<string, unknown> = {}, time = 0): DiagnosticEvent => ({
  seq: 42, level: 'info', stage, timestamp: new Date(time).toISOString(), message: privateText, details,
});
const evidence = { windows: [{ title: privateText, openErx: true, controls: [
  { id: privateText, name: privateText, value: privateText, type: 'ControlType.DataGrid', hidden: false, offscreen: false },
], grids: [{ rows: [{ title: privateText, value: privateText }], stopReason: privateText, rowCount: 83, initialRows: 28 }] }] };

describe('Full Auto diagnostic bundle', () => {
  it('retains the attempt after a large poll evicts the connector events and keeps manual scans separate', () => {
    const logs = new FullAutoLogs();
    logs.record(event('phase1.begin'));
    logs.scan(true, evidence);
    for (let i = 0; i < 25000; i++) logs.record(event('decode.begin', { body: privateText }, i));
    logs.record(event('lookup.results', { candidates: 1, pon: privateText, logs: 2 }, 26500));
    logs.record(event('phase1.hold', { code: 'QUEUE_CHANGED', queueCheck: 'ROW_BINDING', queueRow: 'MESSAGE',
      cellColumn: 'TITLE', cellCheck: 'ANCESTRY', visibleIdentity: 'ALL_MATCH', cellValue: privateText }, 28000));
    logs.scan(false, { windows: [] });
    logs.desktopResponse({ code: 'desktop.response', at: privateText, fields: {
      operation: 'process-request', durationMs: 115, outcome: 'failed', verified: false, port: 2345,
    } });
    const bundle = logs.bundle([event('transport.response', { status: 200, url: privateText })], 23123, []);
    expect(bundle).toMatchObject({ format: 'sig-assist-summary-full-auto', redacted: true, attemptCount: 1,
      latestManualScan: { windows: [] }, connector: { droppedEvents: 23123 }, trace: { eventCount: 0 } });
    expect(bundle.attempts[0].scan?.windows[0].grids[0]).toMatchObject({ advertised: 83, read: 1, initialRows: 28 });
    expect(bundle.attempts[0].events).toHaveLength(3);
    expect(bundle.attempts[0].events[2]).toMatchObject({ elapsedMs: 28000, details: {
      reason: 'QUEUE_CHANGED', queueCheck: 'ROW_BINDING', queueRow: 'MESSAGE', cellColumn: 'TITLE',
      cellCheck: 'ANCESTRY', visibleIdentity: 'ALL_MATCH',
    } });
    expect(bundle.desktopResponses[0]).toMatchObject({ durationMs: 115, verified: false });
    expect(JSON.stringify(bundle)).not.toContain(privateText);
    expect(JSON.stringify(bundle)).not.toContain('"port"');
  });

  it('retains fixed grid ownership reasons without exposing provider details', () => {
    for (const cellCheck of ['CONTAINING_GRID', 'OWNER_READ', 'OWNER_ID', 'OWNER_MISMATCH',
      'OWNER_MISSING', 'OWNER_RECHECK', 'OWNER_NESTED', 'OWNER_STATE',
      'OWNER_STATE_READ', 'OWNER_PROCESS', 'OWNER_PROTECTED', 'OWNER_IDENTITY', 'OWNER_DISABLED',
      'OWNER_OFFSCREEN', 'CELL_STATE_READ', 'CELL_PROCESS', 'CELL_PROTECTED', 'CELL_DISABLED', 'CELL_OFFSCREEN', 'OWNER_REFRESH']) {
      const logs = new FullAutoLogs();
      logs.record(event('phase1.begin'));
      logs.record(event('phase1.hold', { queueCheck: 'ROW_BINDING', queueRow: 'MESSAGE', cellColumn: 'TITLE',
        cellCheck, ownerGrid: 'NO', ownerId: privateText, error: privateText, visibleIdentity: 'ALL_MATCH' }));
      const report = logs.bundle([], 0, []);
      expect(report.attempts[0].events[1].details).toMatchObject({ cellCheck, ownerGrid: 'NO' });
      expect(JSON.stringify(report)).not.toContain(privateText);
    }
  });

  it('keeps earlier timelines without scans, relative times on long shifts and fixed owner categories', () => {
    const logs = new FullAutoLogs();
    const first = event('phase1.begin');
    const hold = event('phase1.hold', { queueCheck: 'ROW_BINDING', cellCheck: 'OWNER_CELL',
      ownerRole: 'ERX_TABLE_VIEW', ownerPath: 'OUTER', ownerId: privateText }, 3600001);
    for (let i = 0; i < 102; i++) {
      logs.record(first);
      logs.scan(true, evidence);
      logs.record(hold);
    }
    const result = logs.bundle([first, hold], 0, []);
    expect(result.earlierAttempts).toHaveLength(90);
    expect(result.attemptsWithoutHistory).toBe(2);
    expect(result.earlierAttempts[0].number).toBe(3);
    expect(result.earlierAttempts[0]).not.toHaveProperty('scan');
    expect(result.earlierAttempts[0].events[1]).toMatchObject({ elapsedMs: 3600001,
      details: { cellCheck: 'OWNER_CELL', ownerRole: 'ERX_TABLE_VIEW', ownerPath: 'OUTER' } });
    expect(result.connector.events[1].elapsedMs).toBe(3600001);
    expect(JSON.stringify(result)).not.toContain(privateText);
  });

  it('caps attempts, never reuses an earlier scan and rejects unknown native categories', () => {
    const logs = new FullAutoLogs();
    expect(logs.bundle([], 0, []).attempts).toEqual([]);
    for (let i = 0; i < 12; i++) {
      logs.record(event('phase1.begin'));
      if (i < 11) logs.scan(true, evidence);
      logs.record(event('phase1.hold', { queueCheck: 'ROW_BINDING', cellCheck: privateText, cellColumn: privateText, ownerRole: privateText, ownerPath: privateText, ownerGrid: privateText }));
    }
    const result = logs.bundle([], 0, []);
    expect(result.olderAttemptsDropped).toBe(2);
    expect(result.earlierAttempts.map(a => a.number)).toEqual([1, 2]);
    expect(result.attemptsWithoutHistory).toBe(0);
    expect(result.attempts).toHaveLength(10);
    expect(result.attempts[0].number).toBe(3);
    expect(result.attempts[9].scan).toBeUndefined();
    expect(logs.latestScan).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain(privateText);
  });

  it('preserves a verified advance followed by a handoff hold and separates later stops', () => {
    const logs = new FullAutoLogs();
    for (const stage of ['phase1.begin', 'phase1.advanced', 'phase1.hold', 'lookup.results',
      'phase1.begin', 'phase1.stopped', 'phase1.begin', 'phase1.uncertain']) logs.record(event(stage));
    const result = logs.bundle([], 0, []);
    expect(result.attempts.map(a => a.events.map(e => e.stage))).toEqual([
      ['phase1.begin', 'phase1.advanced', 'phase1.hold'], ['phase1.begin', 'phase1.stopped'], ['phase1.begin', 'phase1.uncertain'],
    ]);
  });
});
