export interface ErxContext {
  messageReceived?: string;
  messageType?: string;
  currentFolder?: string;
  facilityCode?: string;
  ambiguous?: true;
}

export function parseFrameworkTimestamp(value: string | undefined): Date | undefined;
export function extractErxContext(result: {
  pon?: string | null;
  pons?: string[];
  erxContext?: ErxContext;
  diagnostics?: unknown;
  entryWindow?: { title?: string };
}): ErxContext | undefined;
export function receivedTimeFallbackHold(context: ErxContext | undefined): string | undefined;

export interface QueueRecheckDetails {
  queueCheck?: string;
  cellColumn?: 'TITLE' | 'VALUE';
  cellCheck?: string;
  ownerPath?: string;
  ownerRole?: string;
  ownerGrid?: 'YES' | 'NO';
  queueRow?: 'MESSAGE' | 'SENDER' | 'PON';
  visibleIdentity?: 'ALL_MATCH' | 'NOT_CONFIRMED';
}
export function queueRecheckDetails(input: unknown): QueueRecheckDetails;
export function queueRecheckMessage(input: unknown): string;
