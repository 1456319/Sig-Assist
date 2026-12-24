// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { Server as NetServer, type AddressInfo } from 'node:net';
import { mkdtemp, writeFile, readFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeGapReport } from '../src/lib/fullAutoGap';
import { sanitizeDryRunTrace, dryRunOrderClasses, dryRunPageSummary } from '../src/lib/fullAutoDryRun';
// Runtime script deliberately uses no package dependencies.
// @ts-expect-error JavaScript bridge is tested in its native Node runtime.
import { createBridge, makeQuery, startBridge, defaultHtmlPath, credentialsFromLoginPage, runFullAutoFixtureDryRun, evaluateFixtureRoute, classifyFixtureOrder, compareFixtureBatch } from '../scripts/iguana-bridge.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const servers: Server[] = [];
const folders: string[] = [];
const config = { serverUrl: '', username: 'demo', password: 'test-secret', authMode: 'parameters', channel: 'MessageBroker', after: '2026/10/02 00:00:00', before: '', filter: 'DEMO-PON', limit: 20 };
async function listen(server: Server) { servers.push(server); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)); return `http://127.0.0.1:${(server.address() as AddressInfo).port}`; }
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); })));
  await Promise.all(folders.splice(0).map(folder => rm(folder, { recursive: true, force: true })));
});
async function pageFile(html: string) {
  const folder = await mkdtemp(path.join(tmpdir(), 'sig-bridge-')); folders.push(folder);
  const htmlPath = path.join(folder, 'index.html'); await writeFile(htmlPath, html); return htmlPath;
}
const portableHtml = '<!DOCTYPE html><html><body><div id="root"></div><script type="module">document.getElementById("root").textContent="READY";</script></body></html>';
async function start(options: Record<string, unknown> = {}) {
  const result = await startBridge({ port: 0, onNotice: () => {}, ...options });
  if (result.server) servers.push(result.server); return result;
}

describe('local read-only bridge', () => {
  it('replays consecutive dummy orders with independent batch expectation, scope and canonical archived holds', async () => {
    const desktop = vi.fn(async () => { throw Error('must not dispatch'); });
    const bridge = await listen(createBridge({ desktop }));
    const post = async (endpoint: string, body: object) => fetch(bridge + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const input = { route: 'morning', clock: 'before', policy: 'inclusive', fault: 'none', sequence: 'newrx',
      patientBranch: 'direct', substitution: 'none', expectedBatch: null, batchCase: 'matching', wizardButtons: 'inverted',
      workQueueFolder: 'Inbound', workQueueMessageType: 'NewRx' };
    for (const priorFacilityScope of ['same_facility', 'cross_facility_shared_label'])
      for (const priorSessionBatch of ['fixture_a','fixture_b'])
        for (const expectedBatch of [null,'fixture_a','fixture_b']) {
          const fixture = { ...input, priorSessionBatch, priorFacilityScope, expectedBatch };
          const trace = runFullAutoFixtureDryRun(fixture);
          const reason = expectedBatch === null ? 'STICKY_BATCH_CARRYOVER' : expectedBatch !== priorSessionBatch ? 'BATCH_MISMATCH' : 'OK';
          expect(trace).toMatchObject({ priorSessionBatch, priorFacilityScope, reason, writeAttempted: false, writeUncertain: false });
          expect(trace.state).toBe(reason === 'OK' ? 'ready_for_review' : 'held');
          expect(sanitizeDryRunTrace(trace)).toEqual(trace);
          expect(JSON.stringify(trace.frames)).not.toMatch(/fixture_a|fixture_b/);
          if (reason === 'OK') {
            for (const batchCase of ['blank_rx_entry','unavailable_rx_entry','other_rx_entry']) {
              const later = runFullAutoFixtureDryRun({ ...fixture, batchCase });
              expect(later).toMatchObject({ reason: 'BATCH_MISMATCH', state: 'held' });
              expect(dryRunPageSummary(later)).toEqual({ observedPage: 'rx_entry', lastVerifiedPage: 'directions' });
              expect(sanitizeDryRunTrace(later)).toEqual(later);
            }
          } else {
            const report = { schemaVersion: 1, synthetic: true, incidentId: '77777777-7777-4777-8777-777777777777',
              appVersion: '0.1.42', buildId: 'a'.repeat(64), phase: 'observe', reason, observedPage: 'unknown',
              lastVerifiedPage: 'unknown', identityStatus: 'verified', captureStatus: 'not_requested', technicianOutcome: 'dismissed',
              explanation: 'sticky_batch_review', rereadStatus: 'not_requested', writeAttempted: false, writeUncertain: false,
              elapsedMs: 2, budgetMs: 3000, verifiedRoles: [], pendingRoles: [], dryRunTrace: trace };
            const canonical = sanitizeGapReport(report);
            expect(canonical).toMatchObject({ observedPage: 'directions', lastVerifiedPage: 'product_selection', dryRunTrace: trace });
            expect(await (await post('/connector/fullauto/gaps', { report })).json()).toMatchObject({ ok: true, report: canonical });
            const tampered = { ...trace, priorSessionBatch: 'PRIVATE-CANARY' };
            expect(sanitizeGapReport({ ...report, dryRunTrace: tampered })).toBeUndefined();
            expect((await post('/connector/fullauto/gap', { ...report, dryRunTrace: tampered })).status).toBe(400);
            expect(sanitizeGapReport({ ...report, writeUncertain: true })).toBeUndefined();
            const falsePage = { ...trace, frames: trace.frames.map((frame: { expectedView: string }) => ({ ...frame, ...(frame.expectedView === 'directions' ? { observedView: 'rx_entry' } : {}) })) };
            expect(sanitizeDryRunTrace(falsePage)).toBeUndefined();
            expect(sanitizeGapReport({ ...report, dryRunTrace: falsePage })).toBeUndefined();
            expect((await post('/connector/fullauto/gap', { ...report, dryRunTrace: falsePage })).status).toBe(400);
          }
        }
    const matching = { ...input, expectedBatch: 'fixture_a', priorSessionBatch: 'fixture_a', priorFacilityScope: 'same_facility' };
    for (const [patch, reason] of [
      [{ policy: 'unknown' }, 'CUTOFF_POLICY_UNKNOWN'],
      [{ fault: 'modal' }, 'FOCUS_OR_MODAL'],
      [{ fault: 'unknown_screen' }, 'UNSUPPORTED_PAGE'],
      [{ fault: 'read_limit' }, 'READ_FAILED'],
      [{ fault: 'order_changed' }, 'IDENTITY_CHANGED'],
      [{ fault: 'missing_field' }, 'BATCH_MISMATCH'],
      [{ orderClass: 'paxit_future' }, 'ORDER_CLASS_REVIEW_REQUIRED'],
      [{ workQueueFolder: 'Pending' }, 'WORK_QUEUE_SCOPE_BLOCKED'],
    ] as const) {
      const trace = runFullAutoFixtureDryRun({ ...matching, ...patch });
      expect(trace).toMatchObject({ state: 'held', reason, writeAttempted: false, writeUncertain: false });
      expect(sanitizeDryRunTrace(trace)).toEqual(trace);
    }
    const ready = runFullAutoFixtureDryRun(matching);
    expect(sanitizeDryRunTrace({ ...ready, frames: ready.frames.map((frame: object) => ({ ...frame, rawBatch: 'PRIVATE-CANARY' })) })).toBeUndefined();
    expect(runFullAutoFixtureDryRun({ ...input, priorFacilityScope: 'same_facility' })).toBeNull();
    expect(runFullAutoFixtureDryRun({ ...input, priorSessionBatch: 'PRIVATE-CANARY' })).toBeNull();
    expect(desktop).not.toHaveBeenCalled();
  });
  it('uses denial > unverified button > queue scope precedence for fixed folder and message combinations', () => {
    const base = { route: 'morning', clock: 'before', policy: 'inclusive', fault: 'none', sequence: 'newrx',
      patientBranch: 'direct', substitution: 'none', expectedBatch: null, batchCase: 'matching' };
    for (const workQueueFolder of [...["All","Inbound","Refills","Change","Cancel","Processed","Problem","Pending","WaitingForClarification","unknown"], undefined])
      for (const workQueueMessageType of [...["NewRx","RenewalRequest","ChangeRx","CancelRx","Denial","unknown"], undefined])
        for (const wizardButtons of ['inverted','unverified','denial']) {
          const trace = runFullAutoFixtureDryRun({ ...base, workQueueFolder, workQueueMessageType, wizardButtons });
          const evaluated = workQueueFolder !== undefined || workQueueMessageType !== undefined;
          const reason = wizardButtons === 'denial' || workQueueMessageType === 'Denial' ? 'WIZARD_DENIAL_BLOCKED' :
            wizardButtons === 'unverified' ? 'WIZARD_BUTTON_UNVERIFIED' :
            evaluated && (workQueueFolder !== 'Inbound' || workQueueMessageType !== 'NewRx') ? 'WORK_QUEUE_SCOPE_BLOCKED' : 'OK';
          expect(trace).toMatchObject({ reason, writeAttempted: false, writeUncertain: false });
          expect(sanitizeDryRunTrace(trace)).toEqual(trace);
          if (reason !== 'OK') expect(dryRunPageSummary(trace)).toEqual({ observedPage: 'work_queue', lastVerifiedPage: 'unknown' });
          if (evaluated) expect(trace.frames[0]).toMatchObject({ workQueueFolder: workQueueFolder ?? 'unknown', workQueueMessageType: workQueueMessageType ?? 'unknown' });
        }
    expect(runFullAutoFixtureDryRun({ ...base, wizardButtons: 'inverted', workQueueFolder: 'PRIVATE-CANARY' })).toBeNull();
  });
  it('models the documented NewRx order with optional branches, no actual dispatch, and fail-closed cutoffs', () => {
    for (const patientBranch of ['direct','patient_selection','patient_orders','patient_both'])
      for (const substitution of ['none','generic_substitution','biosimilar_substitution','house_stock']) {
        const input = { route: 'morning', clock: 'before', policy: 'inclusive', fault: 'none', sequence: 'newrx',
          patientBranch, substitution, expectedBatch: 'fixture_a', batchCase: 'matching', wizardButtons: 'inverted' };
        const trace = runFullAutoFixtureDryRun(input);
        const expected = ['work_queue', ...(patientBranch === 'patient_selection' || patientBranch === 'patient_both' ? ['patient_selection'] : []),
          ...(patientBranch === 'patient_orders' || patientBranch === 'patient_both' ? ['patient_orders'] : []), 'product_selection',
          ...(substitution === 'none' ? [] : [substitution]), 'directions','rx_entry'];
        expect(trace.frames.map((frame: { expectedView: string }) => frame.expectedView)).toEqual(expected);
        expect(trace.frames[0].wizardGuard).toBe('process_back_refuse_next_blocked');
        expect(trace).toMatchObject({ state: 'ready_for_review', writeAttempted: false, writeUncertain: false });
        expect(sanitizeDryRunTrace(trace)).toEqual(trace);
        const held = runFullAutoFixtureDryRun({ ...input, policy: 'unknown' });
        expect(held).toMatchObject({ state: 'held', reason: 'CUTOFF_POLICY_UNKNOWN' });
        expect(held.frames).toHaveLength(1);
      }
  });
  it('holds prepopulated and unreadable batches on both relevant pages, including explicit blank expectations', () => {
    const input = { route: 'evening', clock: 'before', policy: 'inclusive', fault: 'none', sequence: 'newrx',
      patientBranch: 'direct', substitution: 'none', expectedBatch: null, batchCase: 'matching', wizardButtons: 'inverted' };
    expect(compareFixtureBatch({ batch: ' A ' }, [], 'a')).toBe('matching');
    expect(compareFixtureBatch({ batch: 'A' }, [], null)).toBe('sticky_carryover');
    expect(compareFixtureBatch({}, [], null)).toBe('unavailable');
    for (const expectedBatch of [null,'fixture_a','fixture_b'])
      for (const page of ['directions','rx_entry']) {
        for (const batchCase of ['other_' + page, 'unavailable_' + page, ...(expectedBatch ? ['blank_' + page] : [])]) {
          const trace = runFullAutoFixtureDryRun({ ...input, expectedBatch, batchCase });
          expect(trace).toMatchObject({ state: 'held', reason: expectedBatch === null && batchCase.startsWith('other') ? 'STICKY_BATCH_CARRYOVER' : 'BATCH_MISMATCH', writeAttempted: false });
          expect(trace.frames.at(-1).expectedView).toBe(page);
          expect(sanitizeDryRunTrace(trace)).toEqual(trace);
          expect(JSON.stringify(trace.frames)).not.toMatch(/fixture_a|fixture_b/);
        }
      }
    const blocked = runFullAutoFixtureDryRun({ ...input, wizardButtons: 'unverified' });
    expect(blocked).toMatchObject({ state: 'held', reason: 'WIZARD_BUTTON_UNVERIFIED', writeAttempted: false });
    expect(blocked.frames).toHaveLength(1);
    expect(sanitizeDryRunTrace(blocked)).toEqual(blocked);
    expect(runFullAutoFixtureDryRun({ ...input, expectedBatch: 'PRIVATE-CANARY' })).toBeNull();
  });
  it('recognizes denial and preserves exact held and last-verified pages across old archives and bridge responses', async () => {
    const desktop = vi.fn(async () => { throw Error('must not dispatch'); });
    const bridge = await listen(createBridge({ desktop }));
    const post = async (endpoint: string, body: object) => fetch(bridge + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const input = { route: 'morning', clock: 'before', policy: 'inclusive', fault: 'none', sequence: 'newrx',
      patientBranch: 'direct', substitution: 'none', expectedBatch: null, batchCase: 'matching', wizardButtons: 'inverted' };
    const cases = [
      [{ ...input, wizardButtons: 'denial' }, 'WIZARD_DENIAL_BLOCKED', 'work_queue', 'unknown'],
      [{ ...input, wizardButtons: 'unverified' }, 'WIZARD_BUTTON_UNVERIFIED', 'work_queue', 'unknown'],
      [{ ...input, batchCase: 'other_directions' }, 'STICKY_BATCH_CARRYOVER', 'directions', 'product_selection'],
      [{ ...input, expectedBatch: 'fixture_a', batchCase: 'other_rx_entry' }, 'BATCH_MISMATCH', 'rx_entry', 'directions'],
    ] as const;
    for (const [fixture, reason, observedPage, lastVerifiedPage] of cases) {
      const trace = runFullAutoFixtureDryRun(fixture);
      expect(trace).toMatchObject({ state: 'held', reason, writeAttempted: false });
      expect(sanitizeDryRunTrace(trace)).toEqual(trace);
      expect(dryRunPageSummary(trace)).toEqual({ observedPage, lastVerifiedPage });
      if (reason === 'WIZARD_DENIAL_BLOCKED') expect(trace.frames[0].wizardGuard).toBe('denial_blocked');
      const report = { schemaVersion: 1, synthetic: true, incidentId: '77777777-7777-4777-8777-777777777777',
        appVersion: '0.1.42', buildId: 'a'.repeat(64), phase: 'observe', reason, observedPage: 'unknown',
        lastVerifiedPage: 'unknown', identityStatus: 'verified', captureStatus: 'not_requested', technicianOutcome: 'dismissed',
        explanation: 'other_or_unsure', rereadStatus: 'not_requested', writeAttempted: false, writeUncertain: false,
        elapsedMs: 2, budgetMs: 3000, verifiedRoles: [], pendingRoles: [], dryRunTrace: trace };
      expect(await (await post('/connector/fullauto/gaps', { report })).json()).toMatchObject({ ok: true, report: { observedPage, lastVerifiedPage, dryRunTrace: trace } });
    }
    expect(desktop).not.toHaveBeenCalled();
  });
  it('crosses documented fixture order classes with every fictional route/cutoff combination without issuing a decision', () => {
    const classes = ["unknown","paxit_profile_snf","paxit_profile_alf_valid","paxit_profile_alf_nonvalid","paxit_today","paxit_tomorrow","paxit_next_day","paxit_future","paxit_prn","paxit_partial","alf_fax","bulk_eye_ear","bulk_inhaler","bulk_liquid","bulk_nebulizer","bulk_nasal","bulk_patch","insulin_routine","insulin_prn","insulin_sliding_scale","injection_routine","injection_prn","weekday_schedule","monthly_schedule","every_n_days","duration_stop","paxit_titration","paxit_titration_future","split_sig_routine_prn","split_sig_insulin_sliding_scale","split_sig_treatments_multi_area","treatment_routine","treatment_prn","treatment_normal_saline"];
    expect(classes).toEqual(Array.from(dryRunOrderClasses));
    for (const orderClass of classes) {
      const classification = classifyFixtureOrder(orderClass);
      expect(classification.status).toBe('review_required');
      expect(classification.requiredEvidence.length).toBeGreaterThan(0);
      for (const route of ['morning', 'evening', 'sweeper', 'next_day_morning', 'next_day_sweeper'])
        for (const clock of ['before', 'at', 'after'])
          for (const policy of ['unknown', 'inclusive', 'exclusive']) {
            const trace = runFullAutoFixtureDryRun({ route, clock, policy, fault: 'none', orderClass });
            expect(trace).toMatchObject({ orderClass, classification, state: 'held', writeAttempted: false, writeUncertain: false });
            expect(trace.reason).toBe(trace.policyOutcome === 'eligible' ? 'ORDER_CLASS_REVIEW_REQUIRED' : 'CUTOFF_POLICY_UNKNOWN');
            expect(trace.frames).toHaveLength(trace.policyOutcome === 'eligible' ? 3 : 1);
            expect(sanitizeDryRunTrace(trace)).toEqual(trace);
            const newRx = runFullAutoFixtureDryRun({ route, clock, policy, fault: 'none', orderClass, sequence: 'newrx', patientBranch: 'direct', substitution: 'none', expectedBatch: null, batchCase: 'matching', wizardButtons: 'inverted' });
            expect(newRx).toMatchObject({ state: 'held', reason: newRx.policyOutcome === 'eligible' ? 'ORDER_CLASS_REVIEW_REQUIRED' : 'CUTOFF_POLICY_UNKNOWN', writeAttempted: false });
            expect(sanitizeDryRunTrace(newRx)).toEqual(newRx);
          }
    }
    expect(classifyFixtureOrder('paxit_profile_alf_valid').requiredEvidence).toEqual(expect.arrayContaining(['refills', 'total_qty_written', 'order_validity']));
    expect(classifyFixtureOrder('paxit_future').requiredEvidence).toEqual(expect.arrayContaining(['cycle_fill', 'unit_dose', 'profile_only', 'package_type', 'paxit_window']));
    expect(classifyFixtureOrder('paxit_titration_future').requiredEvidence).toEqual(expect.arrayContaining(['titration_steps', 'separate_prescriptions', 'dc_time_policy', 'site_policy_reconciliation']));
    expect(classifyFixtureOrder('split_sig_insulin_sliding_scale').requiredEvidence).toEqual(expect.arrayContaining(['bulk_only', 'routine_quantity_basis', 'combined_days_supply_basis', 'split_ui_behavior']));
    expect(classifyFixtureOrder('treatment_normal_saline').requiredEvidence).toEqual(expect.arrayContaining(['normal_saline_exception', 'application_order', 'site_policy_reconciliation']));
    expect(classifyFixtureOrder('alf_fax').requiredEvidence).toEqual(expect.arrayContaining(['pharmacy_site', 'signature_evidence', 'agent_agreement']));
    expect(runFullAutoFixtureDryRun({ route: 'morning', clock: 'before', policy: 'inclusive', fault: 'none', orderClass: 'PRIVATE-CANARY' })).toBeNull();
    expect(classifyFixtureOrder('__proto__')).toBeNull();
  });
  it('persists canonical classification holds and rejects altered evidence lists at the bridge', async () => {
    const desktop = vi.fn(async () => { throw Error('must not dispatch'); });
    const bridge = await listen(createBridge({ desktop }));
    const post = async (endpoint: string, body: object) => fetch(bridge + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const trace = (await (await post('/connector/fullauto/dry-run', { synthetic: true, route: 'sweeper', clock: 'before',
      policy: 'inclusive', fault: 'none', orderClass: 'paxit_profile_alf_valid' })).json()).result;
    expect(trace).toMatchObject({ state: 'held', reason: 'ORDER_CLASS_REVIEW_REQUIRED', writeAttempted: false });
    const report = { schemaVersion: 1, synthetic: true, incidentId: '77777777-7777-4777-8777-777777777777',
      appVersion: '0.1.42', buildId: 'a'.repeat(64), phase: 'observe', reason: trace.reason, observedPage: 'rx_entry',
      lastVerifiedPage: 'unknown', identityStatus: 'verified', captureStatus: 'not_requested', technicianOutcome: 'dismissed',
      explanation: 'order_class_review', rereadStatus: 'not_requested', writeAttempted: false, writeUncertain: false,
      elapsedMs: 2, budgetMs: 3000, verifiedRoles: [], pendingRoles: [], dryRunTrace: trace };
    expect(await (await post('/connector/fullauto/gaps', { report })).json()).toMatchObject({ ok: true, report: { dryRunTrace: trace } });
    const tampered = { ...trace, classification: { status: 'review_required', requiredEvidence: ['refills'] } };
    expect(sanitizeDryRunTrace(tampered)).toBeUndefined();
    expect((await post('/connector/fullauto/gap', { ...report, dryRunTrace: tampered })).status).toBe(400);
    expect(desktop).not.toHaveBeenCalled();
  });
  it('evaluates five explicit synthetic route policies before, at and after their test cutoff', () => {
    for (const route of ['morning', 'evening', 'sweeper', 'next_day_morning', 'next_day_sweeper']) {
      for (const clock of ['before', 'at', 'after']) {
        for (const policy of ['unknown', 'inclusive', 'exclusive']) {
          const expected = policy === 'unknown' ? 'unknown' : clock === 'before' || clock === 'at' && policy === 'inclusive' ? 'eligible' : 'cutoff_review';
          expect(evaluateFixtureRoute(route, clock, policy)).toBe(expected);
          const result = runFullAutoFixtureDryRun({ route, clock, policy, fault: 'none' });
          expect(result).toMatchObject({ policyOutcome: expected, state: expected === 'eligible' ? 'ready_for_review' : 'held', writeAttempted: false });
          expect(result.frames).toHaveLength(expected === 'eligible' ? 3 : 1);
        }
      }
    }
  });
  it.each([['unknown_screen', 'UNSUPPORTED_PAGE'], ['modal', 'FOCUS_OR_MODAL'], ['order_changed', 'IDENTITY_CHANGED'], ['missing_field', 'FIELD_CHANGED'], ['read_limit', 'READ_FAILED']])(
    'halts at the first unexpected passive fixture state (%s)', (fault, reason) => {
      const result = runFullAutoFixtureDryRun({ route: 'morning', clock: 'before', policy: 'inclusive', fault });
      expect(result).toMatchObject({ state: 'held', reason, writeAttempted: false, writeUncertain: false });
      expect(result.frames.at(-1).reason).toBe(reason);
      expect(result.frames.length).toBe(fault === 'missing_field' ? 3 : 2);
      expect(JSON.stringify(result)).not.toMatch(/fixture-value|SYNTHETIC-DRYRUN|SYNTHETIC-CHANGED/);
    });
  it('serves only fixed synthetic dry-run inputs without ever dispatching a desktop operation', async () => {
    const desktop = vi.fn(async () => { throw Error('must not dispatch'); });
    const bridge = await listen(createBridge({ desktop }));
    const run = async (body: object) => fetch(bridge + '/connector/fullauto/dry-run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const request = { route: 'next_day_sweeper', clock: 'at', policy: 'exclusive', fault: 'none' };
    expect((await run(request)).status).toBe(400);
    expect((await run({ ...request, synthetic: true, route: 'invalid' })).status).toBe(400);
    const result = await (await run({ ...request, synthetic: true, pon: 'PRIVATE-CANARY', snapshot: { raw: 'PRIVATE-CANARY' } })).json();
    expect(result).toMatchObject({ ok: true, result: { state: 'held', policyOutcome: 'cutoff_review', reason: 'CUTOFF_POLICY_UNKNOWN' } });
    expect(JSON.stringify(result)).not.toContain('PRIVATE-CANARY');
    expect(desktop).not.toHaveBeenCalled();
    const trace = result.result;
    const report = { schemaVersion: 1, synthetic: true, incidentId: '33333333-3333-4333-8333-333333333333',
      appVersion: '0.1.42', buildId: 'a'.repeat(64), phase: 'observe', reason: 'CUTOFF_POLICY_UNKNOWN',
      observedPage: 'unknown', lastVerifiedPage: 'unknown', identityStatus: 'verified', captureStatus: 'not_requested',
      technicianOutcome: 'abandon', explanation: 'route_policy_unknown', rereadStatus: 'not_requested',
      writeAttempted: false, writeUncertain: false, elapsedMs: 2, budgetMs: 3000, verifiedRoles: [], pendingRoles: [], dryRunTrace: trace };
    const postGap = (body: object) => fetch(bridge + '/connector/fullauto/gap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    expect(await (await postGap(report)).json()).toMatchObject({ ok: true, report: { dryRunTrace: trace } });
    expect((await postGap({ ...report, dryRunTrace: { ...trace, frames: [{ ...trace.frames[0], roles: ['PRIVATE-CANARY'] }] } })).status).toBe(400);
  });
  it('prefills the browser from its active workstation profile without sending credentials to the page', async () => {
    const siteProfile = {
      serverUrl: 'http://fixture.invalid:6543',
      channel: 'Synthetic $& "channel"',
      fallbackCredentials: { username: 'fixture-user', password: 'fixture-pass' },
    };
    const htmlPath = await pageFile(portableHtml.replace('<body>', '<head></head><body>'));
    const bridge = await listen(createBridge({ htmlPath, siteProfile }));
    const html = await (await fetch(bridge)).text();
    expect(html).toContain('<meta name="sig-assist-iguana-server" content="http://fixture.invalid:6543">');
    expect(html).toContain('<meta name="sig-assist-iguana-channel" content="Synthetic $&amp; &quot;channel&quot;">');
    expect(html).not.toMatch(/fixture-user|fixture-pass/);
  });

  it('omits empty sig-assist-iguana-server meta tags so the UI keeps its autofilled Iguana base URL', async () => {
    const htmlPath = await pageFile(portableHtml.replace('<body>', '<head></head><body>'));
    for (const siteProfile of [null, { serverUrl: '', channel: '   ' }]) {
      const bridge = await listen(createBridge({ htmlPath, siteProfile }));
      const html = await (await fetch(bridge)).text();
      expect(html).toContain('<meta name="sig-assist-local-connector" content="pilot-v1">');
      expect(html).not.toContain('name="sig-assist-iguana-server"');
      expect(html).not.toContain('name="sig-assist-iguana-channel"');
    }
  });

  it('skips a reserved local port and allows the OS to select an available fallback', async () => {
    const forced = vi.spyOn(NetServer.prototype, 'listen').mockImplementationOnce(function(this: NetServer) {
      queueMicrotask(() => this.emit('error', Object.assign(new Error('Reserved local port'), { code: 'EACCES' }))); return this;
    });
    const notices: string[] = [];
    try {
      const result = await start({ port: 65535, onNotice: (notice: string) => notices.push(notice) });
      const health = await (await fetch(new URL('/connector/health', result.url))).json();
      expect(health.startup.fallbackFrom).toBe(65535);
      expect(notices.some(n => n.includes('reserved or unavailable'))).toBe(true);
    } finally { forced.mockRestore(); }
  });
  it('reads login-page defaults afresh for each query without embedding or exporting them', async () => {
    const calls: string[] = []; let loginReads = 0;
    const upstream = await listen(createServer((request, response) => {
      const url = new URL(request.url!, 'http://localhost'); calls.push(`${request.method} ${url.pathname}`);
      if (url.pathname === '/login.html') {
        loginReads++;
        response.setHeader('content-type', 'text/html');
        response.end(`<form action="login.html"><input name="username" value="worker-${loginReads}"><input type="password" name="password" value="synthetic-&amp;-&#35;${loginReads}"></form>`);
      } else {
        expect(url.pathname).toBe('/api_query');
        expect(url.searchParams.get('username')).toBe(`worker-${loginReads}`);
        expect(url.searchParams.get('password')).toBe(`synthetic-&-#${loginReads}`);
        expect(request.headers.cookie).toBeUndefined();
        response.setHeader('content-type', 'application/xml'); response.end('<export/>');
      }
    }));
    const bridge = await listen(createBridge());
    for (let i = 0; i < 2; i++) {
      const result = await (await fetch(`${bridge}/connector/query`, { method: 'POST', body: JSON.stringify({ ...config, username: '', password: '', authMode: 'login-page', serverUrl: upstream }) })).json();
      expect(result).toMatchObject({ ok: true, body: '<export/>' });
      expect(JSON.stringify(result)).not.toMatch(/worker-|synthetic-&/);
    }
    expect(calls).toEqual(['GET /login.html', 'GET /api_query', 'GET /login.html', 'GET /api_query']);
  });
  it.each([
    '<form><input name=username value=demo><input name=password value=synthetic></form>',
    "<FORM><INPUT VALUE='demo' NAME='username'><INPUT NAME='password' TYPE='password' VALUE='synthetic'></FORM>",
    '<!-- <form><input name=username value=wrong><input name=password value=wrong></form> --><form><input name=username value=demo><input name=password value=synthetic></form>',
  ])('recognizes filled HTML form values: %s', html => {
    expect(credentialsFromLoginPage(html)).toEqual({ username: 'demo', password: 'synthetic' });
  });
  it.each([
    '<form><input name=username><input name=password></form>',
    '<script>const markup="<form><input name=username value=demo><input name=password value=synthetic></form>";</script>',
    '<form><input name=username value=demo><input name=password value=synthetic disabled></form>',
    '<form><input name=username value=demo><input name=username value=other><input name=password value=synthetic></form>',
    '<form><input name=username value=demo><input name=password value=synthetic></form><form><input name=username value=other><input name=password value=other></form>',
  ])('rejects absent or ambiguous server values without guessing', html => {
    expect(() => credentialsFromLoginPage(html)).toThrow(/unambiguous filled credential pair/i);
  });
  it('does not send the site account to a different server with an empty or redirected login page', async () => {
    for (const status of [200, 302]) {
      const calls: string[] = [];
      const upstream = await listen(createServer((request, response) => {
        calls.push(request.url!); response.writeHead(status, { 'Content-Type': 'text/html', Location: '/other-page' });
        response.end('<form><input name="username"><input name="password"></form>');
      }));
      const approved = status === 200 ? upstream + '/approved-base' : 'https://unrelated.invalid';
      const bridge = await listen(createBridge({ siteProfile: { serverUrl: approved, channel: config.channel, fallbackCredentials: { username: 'site-test', password: 'fixture-only' } } }));
      const result = await (await fetch(`${bridge}/connector/query`, { method: 'POST', body: JSON.stringify({ ...config, authMode: 'login-page', serverUrl: upstream }) })).json();
      expect(result.ok).toBe(false);
      expect(result.code).toBe('AUTOMATIC_AUTH_UNAVAILABLE');
      expect(result.error).toMatch(/order service is temporarily unavailable/i);
      expect(result.error).not.toMatch(/credential|server URL|login|settings/i);
      expect(calls).toEqual(['/login.html']);
    }
  });
  it('confirms access at launch without blocking startup or returning the probe record', async () => {
    const calls: URL[] = []; let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const upstream = await listen(createServer(async (req, res) => {
      const url = new URL(req.url!, 'http://localhost'); calls.push(url);
      if (url.pathname === '/login.html') {
        await gate; res.setHeader('content-type', 'text/html'); res.end('<form><input name=username><input name=password></form>');
      } else {
        const valid = url.searchParams.get('username') === 'fixture-user' && url.searchParams.get('password') === 'fixture-pass';
        res.writeHead(valid ? 200 : 403, { 'content-type': 'application/xml' });
        res.end(valid ? '<export><message data="probe-only-order"/></export>' : '<error/>');
      }
    }));
    const siteProfile = { serverUrl: upstream, channel: 'MessageBroker', fallbackCredentials: { username: 'fixture-user', password: 'fixture-pass' } };
    const app = await start({ checkConnectionOnStart: true, htmlPath: await pageFile(portableHtml), siteProfile });
    const health = async () => (await (await fetch(new URL('/connector/health', app.url))).json()).connection;
    try { expect((await health()).state).toBe('checking'); } finally { release(); }
    await expect.poll(health).toMatchObject({ state: 'connected', authSource: 'site-profile' });
    expect(calls.map(c => c.pathname)).toEqual(['/login.html', '/api_query']);
    expect(calls[1].searchParams.get('limit')).toBe('1');
    expect(JSON.stringify(await health())).not.toMatch(/probe-only-order|fixture-pass|fixture-user/);
  });

  it('recovers on an ordinary lookup after an unavailable startup check without retrying an outage as a login failure', async () => {
    let available = false;
    const attempted: string[] = [];
    const upstream = await listen(createServer((req, res) => {
      const url = new URL(req.url!, 'http://localhost');
      if (url.pathname === '/login.html') {
        res.setHeader('content-type', 'text/html'); res.end('<form><input name=username value=form><input name=password value=synthetic></form>'); return;
      }
      attempted.push(url.searchParams.get('username')!);
      res.writeHead(available ? 200 : 503);
      res.end(available ? '<export/>' : 'offline');
    }));
    const app = await start({ checkConnectionOnStart: true, htmlPath: await pageFile(portableHtml),
      siteProfile: { serverUrl: upstream, channel: config.channel, fallbackCredentials: { username: 'fallback', password: 'fixture-only' } } });
    const health = async () => (await (await fetch(new URL('/connector/health', app.url))).json()).connection.state;
    await expect.poll(health).toBe('unavailable');
    available = true;
    const r = await (await fetch(new URL('/connector/query', app.url), { method: 'POST', body: JSON.stringify({ ...config, serverUrl: upstream, authMode: 'login-page' }) })).json();
    expect(r).toMatchObject({ ok: true, authSource: 'login-page' });
    expect(await health()).toBe('connected');
    expect(attempted).toEqual(['form', 'form']);
  });

  it.each([401, 403, 200])('silently retries rejected form credentials once with the site profile (HTTP %s)', async status => {
    const accounts: string[] = [];
    const upstream = await listen(createServer((req, res) => {
      const url = new URL(req.url!, 'http://localhost');
      if (url.pathname === '/login.html') {
        res.setHeader('content-type', 'text/html'); res.end('<form><input name=username value=stale><input name=password value=stale></form>'); return;
      }
      const user = url.searchParams.get('username')!; accounts.push(user);
      if (user === 'site-test') { res.setHeader('content-type', 'application/xml'); res.end('<export/>'); }
      else { res.writeHead(status, { 'content-type': 'text/html' }); res.end('<html>Log in</html>'); }
    }));
    const bridge = await listen(createBridge({ siteProfile: { serverUrl: upstream, channel: config.channel, fallbackCredentials: { username: 'site-test', password: 'fixture-only' } } }));
    const r = await (await fetch(bridge + '/connector/query', { method: 'POST', body: JSON.stringify({ ...config, serverUrl: status === 403 ? '' : upstream, authMode: 'login-page' }) })).json();
    expect(r).toMatchObject({ ok: true, body: '<export/>', authSource: 'site-profile' });
    expect(accounts).toEqual(['stale', 'site-test']);
  });

  it.each(['<html>Sign in</html>', '<export success="false"/>', '<export><message/>', '<export-other/>', '<export/><html/>'])('does not mark an unusable HTTP 200 response connected', async body => {
    let count = 0;
    const upstream = await listen(createServer((req, res) => {
      if (req.url!.startsWith('/login.html')) { res.setHeader('content-type', 'text/html'); res.end('<form><input name=username value=test><input name=password value=test></form>'); }
      else { count++; res.end(body); }
    }));
    const bridge = await listen(createBridge({ siteProfile: { serverUrl: upstream, channel: config.channel, fallbackCredentials: { username: 'test', password: 'test' } } }));
    const r = await (await fetch(bridge + '/connector/query', { method: 'POST', body: JSON.stringify({ ...config, serverUrl: upstream, authMode: 'login-page' }) })).json();
    expect(r).toMatchObject({ ok: false, code: 'INVALID_LOG_EXPORT' });
    expect(r.body).toBeUndefined();
    expect(count).toBe(1);
    expect((await (await fetch(bridge + '/connector/health')).json()).connection.state).toBe('unavailable');
  });

  it('keeps only allowlisted synthetic gap fields and expires local fixture images', async () => {
    let now = 1000;
    // Minimal PNG header for the bridge's format and bounds validation. Native
    // Windows smoke separately verifies the complete PNG produced by the helper.
    const png = Buffer.alloc(33);
    Buffer.from([137,80,78,71,13,10,26,10]).copy(png);
    png.write('IHDR', 12); png.writeUInt32BE(640, 16); png.writeUInt32BE(320, 20);
    const capture = vi.fn(async () => png);
    const desktop = vi.fn(async () => ({ ok: true }));
    const bridge = await listen(createBridge({ desktop, captureFixtureImage: capture, imageNow: () => now }));
    const incidentId = '11111111-1111-4111-8111-111111111111';
    const post = async (endpoint: string, body: object) => fetch(bridge + endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const imageBody = { incidentId, synthetic: true, optIn: true, scenario: 'field_recalculated', arbitrary: 'PRIVATE-CANARY' };
    expect((await post('/connector/fullauto/fixture-image', { ...imageBody, optIn: false })).status).toBe(400);
    expect((await post('/connector/fullauto/fixture-image', { ...imageBody, scenario: 'write_uncertain' })).status).toBe(400);
    expect(capture).not.toHaveBeenCalled();
    expect(await (await post('/connector/fullauto/fixture-image', imageBody)).json()).toMatchObject({ ok: true, code: 'SYNTHETIC_FIXTURE_RENDER' });
    expect(capture).toHaveBeenCalledWith('field_recalculated');
    const image = await fetch(bridge + '/connector/fullauto/fixture-image/' + incidentId);
    expect(image.status).toBe(200); expect(image.headers.get('cache-control')).toBe('no-store');
    expect((await image.arrayBuffer()).byteLength).toBe(33);
    const report = { schemaVersion: 1, synthetic: true, incidentId, appVersion: '0.1.37', buildId: 'a'.repeat(64),
      phase: 'observe', reason: 'FIELD_CHANGED', observedPage: 'rx_entry', lastVerifiedPage: 'unknown', identityStatus: 'verified',
      captureStatus: 'captured_local', technicianOutcome: 'abandon', explanation: 'field_recalculated', rereadStatus: 'not_requested',
      writeAttempted: false, writeUncertain: false, elapsedMs: 12, budgetMs: 5000, verifiedRoles: [], pendingRoles: ['quantity'],
      note: 'PRIVATE-CANARY', rawValues: ['PRIVATE-CANARY'] };
    expect((await post('/connector/fullauto/gap', { ...report, explanation: 'PRIVATE-CANARY' })).status).toBe(400);
    const initial = { ...report, technicianOutcome: 'dismissed', explanation: 'other_or_unsure' };
    expect(await (await post('/connector/fullauto/gaps', { report: initial })).json()).toMatchObject({ ok: true, report: { technicianOutcome: 'dismissed' } });
    expect((await (await post('/connector/fullauto/gaps', {})).json()).reports).toHaveLength(1);
    expect(await (await post('/connector/fullauto/gap', report)).json()).toMatchObject({ ok: true, report: { captureStatus: 'captured_local' } });
    expect(await (await post('/connector/fullauto/gaps', { report: initial })).json()).toMatchObject({ ok: true, report: { technicianOutcome: 'abandon' } });
    const gaps = await (await post('/connector/fullauto/gaps', {})).json();
    expect(gaps.reports).toHaveLength(1);
    expect(gaps.imageIds).toEqual([incidentId]);
    expect(JSON.stringify(gaps)).not.toContain('PRIVATE-CANARY');
    now += 600001;
    const expired = await (await post('/connector/fullauto/gaps', {})).json();
    expect(expired.imageIds).toEqual([]);
    expect(expired.reports[0]).toMatchObject({ captureStatus: 'unavailable', captureKind: 'none', technicianOutcome: 'abandon' });
    expect((await fetch(bridge + '/connector/fullauto/fixture-image/' + incidentId)).status).toBe(404);
    expect(await (await post('/connector/fullauto/gap', { ...report, buildId: 'unknown' })).json()).toMatchObject({ ok: true, report: { buildId: 'unknown', captureStatus: 'unavailable' } });
    expect((await post('/connector/fullauto/gap', { ...report, buildId: 'short-private' })).status).toBe(400);
    expect(desktop).not.toHaveBeenCalled();
  });
  it('does not expose an image when fixture capture fails or returns invalid bounds', async () => {
    const capture = vi.fn().mockRejectedValueOnce(new Error('PRIVATE-CANARY')).mockResolvedValueOnce(Buffer.from('invalid'));
    const bridge = await listen(createBridge({ captureFixtureImage: capture }));
    const body = { incidentId: '22222222-2222-4222-8222-222222222222', synthetic: true, optIn: true, scenario: 'route_policy_unknown' };
    for (let i = 0; i < 2; i++) {
      const result = await (await fetch(bridge + '/connector/fullauto/fixture-image', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
      expect(result).toEqual({ ok: false, code: 'CAPTURE_UNAVAILABLE' });
    }
    expect((await fetch(bridge + '/connector/fullauto/fixture-image/' + body.incidentId)).status).toBe(404);
  });
  it('holds stale page, swapped helper and different connector sessions without dispatching desktop operations', async () => {
    const htmlPath = await pageFile(portableHtml.replace('<body>', '<head><meta name="sig-assist-version" content="fixture-v"><meta name="sig-assist-build" content="fixture-build"></head><body>'));
    let helper = 'fixture-helper', artifact: string | null = 'fixture-artifact';
    const desktop = vi.fn(async () => ({ ok: true }));
    const first = await listen(createBridge({ htmlPath, desktop, readDesktopBuildId: async () => helper, readAdvancementHelperId: async () => artifact }));
    const second = await listen(createBridge({ htmlPath, desktop, readDesktopBuildId: async () => helper, readAdvancementHelperId: async () => artifact }));
    const health = await (await fetch(first + '/connector/health')).json();
    const identity = { protocolVersion: health.protocolVersion, connectorInstanceId: health.connectorInstanceId, bridgeBuildId: health.bridgeBuildId,
      desktopBuildId: health.desktopBuildId, advancementHelperId: health.advancementHelperId, appVersion: health.page.appVersion, buildId: health.page.buildId };
    const check = async (url: string, body: object) => (await fetch(url + '/connector/desktop/advancement-check', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })).json();
    expect(await check(first, identity)).toMatchObject({ ok: true, advancementEnabled: false });
    expect(await check(first, { ...identity, buildId: 'old-build' })).toMatchObject({ ok: false, reason: 'IDENTITY_MISMATCH' });
    expect(await check(first, { ...identity, buildId: undefined })).toMatchObject({ ok: false, reason: 'IDENTITY_UNAVAILABLE' });
    expect(await check(second, identity)).toMatchObject({ ok: false, reason: 'IDENTITY_MISMATCH' });
    helper = 'replacement-helper';
    expect(await check(first, identity)).toMatchObject({ ok: false, reason: 'IDENTITY_MISMATCH' });
    helper = 'fixture-helper'; artifact = 'replacement-artifact';
    expect(await check(first, identity)).toMatchObject({ ok: false, reason: 'IDENTITY_MISMATCH' });
    artifact = null;
    expect(await check(first, identity)).toMatchObject({ ok: false, reason: 'IDENTITY_UNAVAILABLE' });
    expect(desktop).not.toHaveBeenCalled();
  });
  it('isolates desktop operations and rejects cross-origin and non-JSON requests', async () => {
    const calls: string[] = [];
    const bridge = await listen(createBridge({ desktop: async (action: string) => { calls.push(action); return { ok: true }; } }));
    const url = `${bridge}/connector/desktop/detect`;
    expect((await fetch(url, { method: 'POST', body: '{}' })).status).toBe(403);
    expect((await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.invalid' }, body: '{}' })).status).toBe(403);
    expect(calls).toEqual([]);
    expect(await (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: bridge }, body: '{}' })).json()).toEqual({ ok: true });
    expect(calls).toEqual(['detect']);
    expect((await fetch(`${bridge}/connector/desktop/submit`, { method: 'POST' })).status).toBe(404);
  });
  it('serves health and sends only GET api_query requests, including Info logs', async () => {
    const calls: { method?: string; url?: string }[] = [];
    const upstream = await listen(createServer((request, response) => { calls.push({ method: request.method, url: request.url }); response.setHeader('content-type', 'application/xml'); response.end('<export/>'); }));
    const bridge = await listen(createBridge());
    expect(await (await fetch(`${bridge}/connector/health`)).json()).toMatchObject({ readOnly: true });
    const response = await fetch(`${bridge}/connector/query`, { method: 'POST', body: JSON.stringify({ ...config, serverUrl: upstream }) });
    expect(await response.json()).toMatchObject({ ok: true, body: '<export/>', status: 200 });
    expect(calls).toHaveLength(1); expect(calls[0].method).toBe('GET');
    const url = new URL(calls[0].url!, upstream);
    expect(url.pathname).toBe('/api_query'); expect(url.searchParams.get('type')).toContain('info'); expect(url.searchParams.get('reverse')).toBe('false');
    expect((await fetch(`${bridge}/update_channel`, { method: 'POST' })).status).toBe(404);
    expect(calls).toHaveLength(1);
  });
  it('reports 401/403 and connection timeouts without returning credential-bearing errors', async () => {
    const rejected = await listen(createServer((_request, response) => { response.writeHead(403); response.end('private server response'); }));
    const bridge = await listen(createBridge({ timeoutMs: 40 }));
    const query = (serverUrl: string) => fetch(`${bridge}/connector/query`, { method: 'POST', body: JSON.stringify({ ...config, serverUrl }) }).then(r => r.json());
    expect(await query(rejected)).toMatchObject({ ok: false, status: 403 });
    const slow = await listen(createServer(() => {}));
    const timeout = await query(slow);
    expect(timeout).toMatchObject({ ok: false, code: 'TIMEOUT_OR_STOPPED' });
    expect(JSON.stringify(timeout)).not.toContain('test-secret');
  });
  it('authenticates every query without relying on a 15-minute browser session', async () => {
    let elapsedMinutes = 0;
    const calls: { minute: number; username: string | null; password: string | null; cookie?: string }[] = [];
    const upstream = await listen(createServer((request, response) => {
      const url = new URL(request.url!, 'http://localhost');
      const username = url.searchParams.get('username');
      const password = url.searchParams.get('password');
      calls.push({ minute: elapsedMinutes, username, password, cookie: request.headers.cookie });
      const validCredentials = username === config.username && password === config.password;
      const validBrowserSession = elapsedMinutes < 15 && request.headers.cookie === 'session=synthetic';
      response.writeHead(validCredentials || validBrowserSession ? 200 : 401, {
        'Content-Type': 'application/xml', 'Set-Cookie': 'session=synthetic; Max-Age=900',
      });
      response.end(validCredentials || validBrowserSession ? '<export success="true"/>' : '<export success="false"/>');
    }));
    const bridge = await listen(createBridge());
    for (const minute of [0, 16, 31]) {
      elapsedMinutes = minute;
      const result = await fetch(`${bridge}/connector/query`, { method: 'POST', body: JSON.stringify({ ...config, serverUrl: upstream }) });
      expect(await result.json()).toMatchObject({ ok: true, status: 200, body: '<export success="true"/>' });
    }
    expect(calls).toEqual([0, 16, 31].map(minute => ({ minute, username: config.username, password: config.password, cookie: undefined })));
  });
  it('validates query bounds and supports a separate Basic authentication mode', () => {
    expect(() => makeQuery({ ...config, serverUrl: 'http://example.invalid', after: '' })).toThrow('After is required');
    expect(() => makeQuery({ ...config, serverUrl: 'http://example.invalid', limit: 5001 })).toThrow('1–5000');
    const result = makeQuery({ ...config, serverUrl: 'http://example.invalid', authMode: 'basic' });
    expect(result.url.searchParams.has('password')).toBe(false); expect(result.headers.Authorization).toMatch(/^Basic /);
  });
  it('serves a valid portable page at root and index.html with a matching page fingerprint', async () => {
    const htmlPath = await pageFile(portableHtml);
    const result = await start({ htmlPath });
    expect(result.port).toBeGreaterThan(0);
    for (const pathname of ['/', '/index.html']) expect(await (await fetch(new URL(pathname, result.url))).text()).toBe(portableHtml);
    const health = await (await fetch(new URL('/connector/health', result.url))).json();
    expect(health).toMatchObject({ service: 'sig-assist-iguana-connector', protocolVersion: 1, startup: { requestedPort: 0, actualPort: result.port }, page: { ok: true, path: htmlPath } });
    expect(health.page.sha256).toMatch(/^[a-f0-9]{64}$/);
  });
  it('reuses the same bridge without starting another process or changing the origin', async () => {
    const htmlPath = await pageFile(portableHtml);
    const first = await start({ htmlPath });
    const second = await start({ htmlPath, port: first.port });
    expect(second).toMatchObject({ reused: true, server: null, url: first.url });
    expect((await fetch(first.url)).status).toBe(200);
  });
  it('opens a new port when another listener occupies the requested one and leaves it running', async () => {
    const occupied = await listen(createServer((_request, response) => { response.end('Unrelated application'); }));
    const port = Number(new URL(occupied).port);
    const result = await start({ htmlPath: await pageFile(portableHtml), port });
    expect(result.port).not.toBe(port); expect(result.reused).toBe(false);
    expect(await (await fetch(occupied)).text()).toBe('Unrelated application');
    expect(await (await fetch(result.url)).text()).toContain('Saved browser cases belong to their original address');
    const health = await (await fetch(new URL('/connector/diagnostics', result.url))).json();
    expect(health.startup).toMatchObject({ requestedPort: port, actualPort: result.port, fallbackFrom: port });
    expect((await start({ htmlPath: health.page.path, port })).url).toBe(result.url);
  });
  it('does not reuse an outdated bridge even when its page fingerprint matches', async () => {
    const htmlPath = await pageFile(portableHtml);
    const current = await start({ htmlPath });
    const health = await (await fetch(new URL('/connector/health', current.url))).json();
    const stale = await listen(createServer((_request, response) => { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ ...health, bridgeBuildId: 'old-build' })); }));
    const result = await start({ htmlPath, port: Number(new URL(stale).port) });
    expect(result.reused).toBe(false); expect(result.url).not.toBe(`${stale}/`);
  });
  it('does not reuse the current bridge script when it serves an older page', async () => {
    const older = await start({ htmlPath: await pageFile(portableHtml.replace('READY', 'OLDER BUILD')) });
    const updated = await start({ htmlPath: await pageFile(portableHtml), port: older.port });
    expect(updated.reused).toBe(false); expect(updated.port).not.toBe(older.port);
    expect(await (await fetch(older.url)).text()).toContain('OLDER BUILD');
  });
  it('shows an actionable HTML error instead of serving a source shell or missing page', async () => {
    for (const html of ['<div id="root"></div><script type="module" src="/src/main.tsx"></script>', '<div id="root"></div><script type="module" src="/assets/app.js"></script>']) {
      const result = await start({ htmlPath: await pageFile(html) });
      const response = await fetch(result.url); expect(response.status).toBe(500);
      expect(response.headers.get('content-type')).toContain('text/html');
      expect(await response.text()).toContain('not the standalone build');
      expect((await (await fetch(new URL('/connector/health', result.url))).json()).page.ok).toBe(false);
    }
    const result = await start({ htmlPath: path.join(tmpdir(), 'sig-assist-nonexistent-file.html') });
    const response = await fetch(result.url); expect(response.status).toBe(500);
    expect(await response.text()).toContain('Extract the entire Windows Demo ZIP');
  });
  it('recovers index.html from an adjacent Sig-Assist-Windows-Demo.zip when index.html is missing on disk', async () => {
    const folder = await mkdtemp(path.join(tmpdir(), 'sig-bridge-zip-'));
    folders.push(folder);
    const zipSource = path.join(here, '../windows-demo/Sig-Assist-Windows-Demo.zip');
    const zipDest = path.join(folder, 'Sig-Assist-Windows-Demo.zip');
    await copyFile(zipSource, zipDest);
    const missingHtmlPath = path.join(folder, 'index.html');
    const result = await start({ htmlPath: missingHtmlPath });
    expect(result.port).toBeGreaterThan(0);
    const response = await fetch(result.url);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('id="root"');
    const health = await (await fetch(new URL('/connector/health', result.url))).json();
    expect(health.page.ok).toBe(true);
    expect(health.page.bytes).toBeGreaterThan(0);
    expect(await readFile(missingHtmlPath, 'utf8')).toContain('id="root"');
  });
  it('resolves defaultHtmlPath with or without SIG_ASSIST_HTML_PATH', () => {
    const previous = process.env.SIG_ASSIST_HTML_PATH;
    try {
      delete process.env.SIG_ASSIST_HTML_PATH;
      expect(defaultHtmlPath()).toContain('index.html');
      process.env.SIG_ASSIST_HTML_PATH = '/custom/path/index.html';
      expect(defaultHtmlPath()).toBe('/custom/path/index.html');
    } finally {
      if (previous === undefined) delete process.env.SIG_ASSIST_HTML_PATH;
      else process.env.SIG_ASSIST_HTML_PATH = previous;
    }
  });
  it('honors SIG_ASSIST_HTML_PATH environment variable', async () => {
    const htmlPath = await pageFile(portableHtml);
    const previous = process.env.SIG_ASSIST_HTML_PATH;
    process.env.SIG_ASSIST_HTML_PATH = htmlPath;
    try {
      const result = await start();
      const health = await (await fetch(new URL('/connector/health', result.url))).json();
      expect(health.page.ok).toBe(true);
      expect(health.page.path).toBe(htmlPath);
    } finally {
      if (previous === undefined) delete process.env.SIG_ASSIST_HTML_PATH;
      else process.env.SIG_ASSIST_HTML_PATH = previous;
    }
  });
  it('rejects invalid configured ports clearly', async () => {
    for (const port of [-1, 65536, 4190.5, NaN]) await expect(start({ port })).rejects.toThrow('SIG_ASSIST_CONNECTOR_PORT');
  });
});

it('issues Phase 1 receipts only for the configured server and channel', async () => {
  const desktop = Object.assign(vi.fn(), { noteQuery: vi.fn(() => 'accepted') });
  const siteProfile = { serverUrl: 'http://synthetic.invalid', channel: 'MessageBroker' };
  const bridge = await listen(createBridge({ siteProfile, desktop, fetchImpl: async () => new Response('<export/>', { headers: { 'Content-Type': 'application/xml' } }) }));
  const check = async (overrides: Record<string, string> = {}) => (await fetch(bridge + '/connector/query', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: bridge, 'Sec-Fetch-Site': 'same-origin' },
    body: JSON.stringify({ ...config, ...siteProfile, phaseToken: 'token', ...overrides }),
  })).json();
  expect(await check({ serverUrl: 'http://other.invalid' })).toMatchObject({ ok: true });
  expect(await check({ channel: 'Other' })).toMatchObject({ ok: true });
  expect(desktop.noteQuery).not.toHaveBeenCalled();
  expect(await check()).toMatchObject({ receipt: 'accepted' });
  expect(desktop.noteQuery).toHaveBeenCalledTimes(1);
});
