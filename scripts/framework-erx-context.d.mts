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
