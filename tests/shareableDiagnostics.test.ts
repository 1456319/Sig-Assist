import { describe, expect, it } from 'vitest';
import { caseSummary, connectorSummary, desktopSummary, traceSummary } from '../src/lib/diagnostics/shareable';

const privateText = 'CANARY-PRIVATE-5172';
const stamp = '2026-12-01T00:00:00Z';
const visible = { hidden: false, offscreen: false, name: privateText, value: privateText, enabled: true };

describe('default diagnostic downloads', () => {
  it('preserves the visible host hierarchy without window handles, text, control IDs, grid contents or hidden children', () => {
    const summary = desktopSummary({ windows: [{ title: privateText, openErx: true, controls: [
      { ...visible, id: privateText, className: 'ThunderRT6FormDC', type: 'ControlType.Window' },
      { ...visible, parentId: privateText, automationId: 'EPCSMessageTextbox', value: '  ' },
      { ...visible, parentId: privateText, automationId: 'HL7WarningTextbox' },
      { ...visible, className: privateText + 'Dialog', automationId: privateText, type: privateText },
      { ...visible, hidden: true }, { ...visible, offscreen: true },
    ], grids: [{ columnCount: 2, rowCount: 1, rows: [[privateText]], ponFound: true }] }] });
    const { tree, grids } = summary.windows[0];
    expect(tree).toHaveLength(4);
    expect(tree[0]).toMatchObject({ parent: null, role: 'ThunderRT6FormDC' });
    expect(tree[1]).toMatchObject({ parent: 0, marker: 'EPCSMessageTextbox', hasValue: false });
    expect(tree[2]).toMatchObject({ parent: 0, marker: 'HL7WarningTextbox', hasValue: true });
    expect(tree[3]).toMatchObject({ role: 'other', type: 'other', popup: 'Dialog' });
    expect(grids[0]).toMatchObject({ columns: 2, advertised: 1, read: 1, ponFound: true });
    expect(JSON.stringify(summary)).not.toContain(privateText);
    expect(desktopSummary({ windows: privateText }).windows).toEqual([]);
  });

  it('keeps bounded time differences and verified categories even with unknown fields and malformed values', () => {
    const events = [
      { timestamp: stamp, level: 'info', stage: 'phase1.begin', message: privateText },
      { timestamp: '2026-12-01T00:00:02Z', level: 'warn', stage: 'phase1.hold', message: privateText,
        details: { reason: 'QUEUE_WARNING', warning: 'NESTED_WINDOW', extra: privateText } },
      { timestamp: privateText, stage: privateText, level: privateText, details: { [privateText]: true,
        reason: privateText, page: privateText, warning: privateText, status: privateText, candidates: -1, requests: 1e9 } },
    ] as Parameters<typeof connectorSummary>[0];
    const out = connectorSummary(events, 0);
    expect(out.events[1]).toMatchObject({ stage: 'phase1.hold', elapsedMs: 2000,
      details: { reason: 'QUEUE_WARNING', warning: 'NESTED_WINDOW' } });
    expect(JSON.parse(JSON.stringify(out.events[2]))).toEqual({ stage: 'other', level: 'other',
      details: { reason: 'other', warning: 'other', page: 'other' } });
    expect(JSON.stringify(out)).not.toContain(privateText);
    expect(JSON.stringify(out)).not.toContain(stamp);
  });

  it('keeps only fixed recheck categories, scoped to holds', () => {
    const details = { code: 'QUEUE_CHANGED', queueCheck: 'ROW_LOOKUP', queueRow: 'SENDER',
      visibleIdentity: 'ALL_MATCH', grid: privateText };
    const events = [details, { ...details, queueCheck: privateText }, { ...details, queueRow: privateText, visibleIdentity: privateText }]
      .map(d => ({ details: d, stage: 'phase1.hold', timestamp: stamp, level: 'warn', message: privateText }));
    const out = connectorSummary([...events, { ...events[0], stage: 'lookup.results' }] as Parameters<typeof connectorSummary>[0], 0);
    expect(out.events[0].details).toMatchObject({ reason: 'QUEUE_CHANGED', queueCheck: 'ROW_LOOKUP',
      queueRow: 'SENDER', visibleIdentity: 'ALL_MATCH' });
    expect(out.events[1].details.queueCheck).toBeUndefined();
    expect(out.events[2].details.queueRow).toBeUndefined();
    expect(out.events[3].details.queueCheck).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain(privateText);
  });

  it('drops trace messages, stacks, arbitrary keys, paths and timestamps', () => {
    const out = traceSummary([{ id: privateText, traceId: privateText, timestamp: stamp, layer: 'intake',
      component: privateText, level: 'WARN', message: privateText, error: { name: privateText, message: privateText, stack: privateText },
      details: { stage: 'phase1.hold', [privateText]: privateText } }]);
    expect(out.events).toEqual([{ level: 'WARN', layer: 'intake', stage: 'phase1.hold', hasError: true }]);
    expect(JSON.stringify(out)).not.toContain(privateText);
    expect(JSON.stringify(out)).not.toContain(stamp);
  });

  it('counts originals, corrections and comments without changing or copying the underlying cases', () => {
    const cases = [{ rawProse: privateText, notes: privateText, generatedSig: privateText, technicianSig: privateText + '-edit' },
      { rawProse: privateText, notes: ' ', generatedSig: privateText }] as Parameters<typeof caseSummary>[0];
    const before = JSON.stringify(cases);
    const out = caseSummary(cases);
    expect(out).toMatchObject({ redacted: true, caseCount: 2, withOriginal: 2, withDraft: 2, withCorrection: 1, withComment: 1, changed: 1 });
    expect(JSON.stringify(out)).not.toContain(privateText);
    expect(JSON.stringify(cases)).toEqual(before);
  });
});
