import { extractErxContext, type ErxContext, type QueueRecheckDetails } from '../../scripts/framework-erx-context.mjs';
import { recordPilotEvent } from './pilotDiagnostics';

export const rxEntryFields = [
  ['quantity', 'Quantity'], ['daysSupply', 'Days Supply'], ['startDate', 'Start Date'], ['deliveryDate', 'Delivery Date'],
] as const;
export type RxEntryField = typeof rxEntryFields[number][0];

export interface FrameworkDetection extends QueueRecheckDetails {
  ok: boolean;
  error?: string;
  code?: string;
  token?: string;
  expiresAt?: number;
  queueReady?: boolean;
  queueHold?: string;
  queueWarning?: 'EPCS_WARNING' | 'HL7_WARNING' | 'DIALOG' | 'NESTED_WINDOW' | 'CHECK_FAILED';
  attempted?: boolean;
  destinationEvidence?: 'source_matched' | 'page_only';
  page?: string;
  pon?: string;
  pons?: string[];
  instances?: number;
  openErxWindows?: number;
  viewportStatus?: string;
  erxContext?: ErxContext;
  entryWindow?: { title: string; pid: number };
  scanMode?: string;
  windowSelectionRequired?: boolean;
  warnings?: string[];
  fields?: Partial<Record<'sig' | 'times' | RxEntryField, { label: string; currentValue: string }>>;
  diagnostics?: unknown;
  draftReady?: boolean;
  completed?: RxEntryField[];
  verified?: boolean;
  uncertain?: boolean;
  next?: FrameworkDetection;
}

export interface AdvancementIdentity {
  protocolVersion: number;
  connectorInstanceId: string;
  bridgeBuildId: string;
  desktopBuildId: string;
  advancementHelperId: string;
  appVersion: string;
  buildId: string;
}

export type AdvancementPreflight =
  | { ok: true; identity: AdvancementIdentity; advancementEnabled: false }
  | { ok: false; reason: 'IDENTITY_UNAVAILABLE' | 'IDENTITY_MISMATCH' | 'INVALID_ORIGIN'; advancementEnabled: false };

/** Read-only identity handshake; success is not permission to write. */
export async function probeAdvancementIdentity(): Promise<AdvancementPreflight> {
  const held = (reason: 'IDENTITY_UNAVAILABLE' | 'IDENTITY_MISMATCH'): AdvancementPreflight => ({ ok: false, reason, advancementEnabled: false });
  const valid = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= 256 && value !== 'unavailable';
  try {
    const healthResponse = await fetch('/connector/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!healthResponse.ok) return held('IDENTITY_UNAVAILABLE');
    const health = await healthResponse.json();
    if (health?.protocolVersion !== 1 || health.page?.ok !== true ||
        ![health.connectorInstanceId, health.bridgeBuildId, health.desktopBuildId, health.advancementHelperId, health.page.appVersion, health.page.buildId].every(valid)) return held('IDENTITY_UNAVAILABLE');
    if (health.page.appVersion !== __SIG_ASSIST_VERSION__ || health.page.buildId !== __SIG_ASSIST_BUILD__) return held('IDENTITY_MISMATCH');
    const identity: AdvancementIdentity = { protocolVersion: 1, connectorInstanceId: health.connectorInstanceId,
      bridgeBuildId: health.bridgeBuildId, desktopBuildId: health.desktopBuildId, advancementHelperId: health.advancementHelperId, appVersion: __SIG_ASSIST_VERSION__, buildId: __SIG_ASSIST_BUILD__ };
    const response = await fetch('/connector/desktop/advancement-check', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(identity), signal: AbortSignal.timeout(5000) });
    if (!response.ok) return held('IDENTITY_UNAVAILABLE');
    const result = await response.json();
    if (result?.ok === true && result.advancementEnabled === false &&
        Object.entries(identity).every(([key, value]) => result.identity?.[key] === value)) return { ok: true, identity, advancementEnabled: false };
    return held(result?.reason === 'IDENTITY_MISMATCH' ? 'IDENTITY_MISMATCH' : 'IDENTITY_UNAVAILABLE');
  } catch { return held('IDENTITY_UNAVAILABLE'); }
}

export async function frameworkDesktop(
  action: 'detect' | 'inspect' | 'target' | 'send' | 'entry-fields' | 'fill' | 'process-request',
  body: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<FrameworkDetection> {
  if (!['http:', 'https:'].includes(location.protocol)) throw new Error('Launch Start-Iguana-Connector.bat in the same Windows/Citrix session as Framework.');
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 65000);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const response = await fetch(`/connector/desktop/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal,
    });
    if (!response.ok) throw new Error(response.status === 404 ? 'This connector is older than the page. Close it and start the connector from the new ZIP.' : `Desktop connector returned HTTP ${response.status}.`);
    const result: FrameworkDetection = await response.json();
    if (result.ok && action === 'detect') result.erxContext = extractErxContext(result);
    recordPilotEvent('desktop.response', { operation: action, outcome: result.ok ? 'ok' : 'failed', durationMs: performance.now() - started, uncertain: result.uncertain, verified: result.verified });
    return result;
  } catch (error) {
    recordPilotEvent('desktop.response', { operation: action, outcome: 'failed', durationMs: performance.now() - started });
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function downloadDesktopDiagnostics(diagnostics: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ format: 'sig-assist-desktop-diagnostics', buildId: __SIG_ASSIST_BUILD__, appVersion: __SIG_ASSIST_VERSION__, exportedAt: new Date().toISOString(), evidence: diagnostics }, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = `sig-assist-desktop-${new Date().toISOString().replace(/[:.]/g, '-')}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
