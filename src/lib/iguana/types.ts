import type { StructuredSigEvidence } from './structuredSig';

export interface IguanaLog {
  payload: string;
  channel?: string;
  logType?: string;
  logId?: string;
  refLogId?: string;
  position?: string;
  logDate?: string;
  timestamp?: string;
  captureIndex?: number;
  formatted?: boolean;
}

export interface IguanaOrderMetadata {
  messageId: string;
  messageIds: string[];
  sender: string;
  recipient?: string;
  sentTime?: string;
  scriptVersion?: string;
  patientRefType: string;
  ndc?: string;
  strength?: string;
  dose?: string;
  doseUnit?: string;
  route?: string;
  frequency?: string;
  administrationTimes: string[];
  quantity?: string;
  quantityUom?: string;
  daysSupply?: string;
  writtenDate?: string;
  startDate?: string;
  effectiveDate?: string;
  stopDate?: string;
  refills?: string;
  daw?: string;
  notes?: string;
  rxFillIndicator?: string;
  prohibitRenewalRequest?: string;
  prescriberNpi?: string;
  prescriberDea?: string;
  prescriberName?: string;
  facilityUnit?: string;
  facilityRoom?: string;
  facilityBed?: string;
  structuredIndication?: string;
  // Null indicates the NewRx was read and had no primary description.
  primaryDiagnosisDescription?: string | null;
  instructionFacts: Record<string, string[]>;
  structuredSig?: StructuredSigEvidence;
  channel?: string;
  logId?: string;
  position?: string;
}

export interface ScriptEvent {
  /** Transient only. Do not lose a warning on a duplicate of a saved order. */
  requiresManualProcessing?: boolean;
  kind: string;
  messageId: string;
  relatesToMessageId?: string;
  sender: string;
  sentTime?: string;
  pon?: string;
  facility?: string;
  patientRef?: string;
  drug?: string;
  directions?: string;
  metadata: IguanaOrderMetadata;
  warnings: string[];
  log: Omit<IguanaLog, 'payload'>;
}

export interface DiagnosticEvent {
  seq: number;
  timestamp: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  stage: string;
  message: string;
  details: Record<string, unknown>;
}

export type DiagnosticSink = (level: DiagnosticEvent['level'], stage: string, message: string, details?: Record<string, unknown>) => void;

export interface ConnectorConfig {
  serverUrl: string;
  username: string;
  password: string;
  authMode: 'login-page' | 'parameters' | 'basic';
  channel: string;
  after: string;
  before: string;
  filter: string;
  limit: number;
}

export function clinicalMetadataStamp(metadata?: IguanaOrderMetadata): string {
  if (!metadata) return '';
  const extra = [metadata.quantity, metadata.quantityUom, metadata.daysSupply, metadata.stopDate, metadata.refills, metadata.daw, metadata.notes];
  const base = [metadata.ndc, metadata.strength, metadata.dose, metadata.doseUnit, metadata.route,
    metadata.frequency, metadata.administrationTimes, metadata.startDate, metadata.effectiveDate, metadata.instructionFacts];
  const fields = extra.some(Boolean) ? [...base, ...extra] : base;
  return JSON.stringify([
    ...fields,
    ...(metadata.primaryDiagnosisDescription ? [{ primaryDiagnosisDescription: metadata.primaryDiagnosisDescription }] : []),
    ...(metadata.structuredSig ? [{ structuredSig: metadata.structuredSig }] : []),
  ]);
}

/** Formats an ISO date or timestamp (YYYY-MM-DD...) to FrameworkLTC's MM/DD/YYYY mask without timezone drift. */
export function formatIguanaDateForFramework(raw?: string): string | undefined {
  if (!raw) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(raw.trim());
  if (!match) return undefined;
  const [, year, month, day] = match;
  const m = Number(month); const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  return `${month}/${day}/${year}`;
}
