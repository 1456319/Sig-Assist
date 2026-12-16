import { DiscrepancyReport, TechnicianPreferences } from './clinical/types';
import type { OrderSource } from './orderQueue';
import type { IguanaOrderMetadata } from './iguana/types';
import { traceLogger, type TraceEvent } from './diagnostics/traceLogger';
import type { TechnicianFeedback } from './feedbackTypes';
import { recordPilotEvent } from './pilotDiagnostics';
import { mergeDiscrepancyReports, readDatabaseDiscrepancies, writeDatabaseDiscrepancies } from './discrepancyDatabase';
import { cloneDefaultExclusions, DEFAULT_EXCLUSIONS_VERSION } from './defaultExclusions';

export interface StoredQueueOrder {
  id: string;
  pon: string;
  drugName: string;
  rawProse: string;
  suggestedSig: string;
  draftSig: string;
  isReviewed: boolean;
  status: 'pending' | 'completed' | 'skipped';
  facility?: string;
  patientRef?: string;
  revision?: number;
  previousSources?: OrderSource[];
  cancelled?: boolean;
  cancelRxReceived?: boolean;
  manualCancellation?: boolean;
  legacyReleased?: boolean;
  intakeHold?: string;
  approved?: string;
  copied?: string;
  defaultSig?: string;
  iguana?: IguanaOrderMetadata;
  subOrderDrafts?: Record<string, string>;
  subOrderApprovals?: Record<string, string>;
  subOrderCopied?: Record<string, string>;
}

export interface CitrixStorageAdapter {
  isConnected(): boolean;
  getStorageMode(): 'file_system' | 'browser_cache';
  getDestinationId(): string;
  connectDirectory(): Promise<boolean>;
  onDirectoryConnected?(callback: () => Promise<void> | void): () => void;
  readQueue(options?: { bypassPending?: boolean }): Promise<StoredQueueOrder[]>;
  writeQueue(orders: StoredQueueOrder[], options?: { immediate?: boolean; debounceMs?: number }): Promise<void>;
  readDiscrepancies(options?: { bypassPending?: boolean }): Promise<DiscrepancyReport[]>;
  appendDiscrepancy(report: DiscrepancyReport, options?: { immediate?: boolean; debounceMs?: number }): Promise<void>;
  setDiscrepanciesArchived(ids: string[], archived: boolean): Promise<void>;
  readFeedback(options?: { browserOnly?: boolean }): Promise<TechnicianFeedback[]>;
  appendFeedback(report: TechnicianFeedback): Promise<'file_system' | 'browser_cache'>;
  readPreferences(options?: { bypassPending?: boolean }): Promise<TechnicianPreferences>;
  writePreferences(prefs: TechnicianPreferences, options?: { immediate?: boolean; debounceMs?: number }): Promise<void>;
  appendTraceLogs(events: TraceEvent[]): Promise<{ destination: 'file_system' | 'browser_cache'; destinationId: string; recordsSaved: number; droppedCount?: number; acknowledgedIds?: string[]; droppedIds?: string[] }>;
  readTraceLogs(): Promise<TraceEvent[]>;
  flushPendingWrites(): Promise<void>;
  flush(): Promise<void>;
  setDebounceDelay?(ms: number): void;
  getDebounceDelay?(): number;
}

export const DEFAULT_PREFERENCES: TechnicianPreferences = {
  version: 1,
  drugCodeOverrides: {
    WARFARIN: 'COU',
    COUMADIN: 'COU',
  },
  defaultAdminTimes: {
    COU: '1800',
  },
  exclusions: cloneDefaultExclusions(),
  defaultExclusionsVersion: DEFAULT_EXCLUSIONS_VERSION,
};

class MemoryCitrixStorageAdapter implements CitrixStorageAdapter {
  private dirHandle: FileSystemDirectoryHandle | null = null;
  private debounceDelayMs: number =
    typeof process !== 'undefined' && process.env?.NODE_ENV === 'test' ? 0 : 500;

  private pendingQueue: StoredQueueOrder[] | null = null;
  private queueTimer: ReturnType<typeof setTimeout> | null = null;
  private queueResolvers: Array<{ resolve: () => void; reject: (err: unknown) => void } | (() => void)> = [];

  private pendingDiscrepancies: DiscrepancyReport[] | null = null;
  private discrepanciesTimer: ReturnType<typeof setTimeout> | null = null;
  private discrepanciesResolvers: Array<{ resolve: () => void; reject: (err: unknown) => void } | (() => void)> = [];
  private discrepancyAppendChain: Promise<void> = Promise.resolve();
  private feedbackAppendChain: Promise<unknown> = Promise.resolve();
  private discrepancyFolderReadable = true;
  private discrepancyCacheReadable = true;

  private pendingPreferences: TechnicianPreferences | null = null;
  private preferencesTimer: ReturnType<typeof setTimeout> | null = null;
  private preferencesResolvers: Array<{ resolve: () => void; reject: (err: unknown) => void } | (() => void)> = [];

  private directoryConnectedListeners = new Set<() => Promise<void> | void>();
  private fallbackActive: Record<string, boolean> = {};

  private isWriting = false;
  private writeQueueItems: Array<() => Promise<void>> = [];

  private async processWriteQueue() {
    if (this.isWriting) return;
    this.isWriting = true;
    try {
      while (this.writeQueueItems.length > 0) {
        const task = this.writeQueueItems.shift();
        if (task) await task();
      }
    } finally {
      this.isWriting = false;
    }
  }

  private destinationId: string | null = null;

  isConnected(): boolean {
    return this.dirHandle !== null;
  }

  getStorageMode(): 'file_system' | 'browser_cache' {
    return this.dirHandle ? 'file_system' : 'browser_cache';
  }

  getDestinationId(): string {
    if (this.dirHandle) {
      if (!this.destinationId) {
        this.destinationId = `dir_${this.dirHandle.name || 'share'}_${Math.random().toString(36).substring(2, 10)}`;
      }
      return this.destinationId;
    }
    return 'browser_cache';
  }

  setDebounceDelay(ms: number): void {
    this.debounceDelayMs = ms;
  }

  getDebounceDelay(): number {
    return this.debounceDelayMs;
  }

  onDirectoryConnected(callback: () => Promise<void> | void): () => void {
    this.directoryConnectedListeners.add(callback);
    return () => {
      this.directoryConnectedListeners.delete(callback);
    };
  }

  async connectDirectory(): Promise<boolean> {
    const win =
      typeof window !== 'undefined'
        ? (window as unknown as { showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle> })
        : typeof globalThis !== 'undefined'
          ? (globalThis as unknown as { showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle> })
          : undefined;

    if (!win || typeof win.showDirectoryPicker !== 'function') {
      return false;
    }
    try {
      // A full old destination must not prevent choosing a working folder.
      // Failed writes still reject their callers; the new handle does not claim
      // that those writes were saved. Report drafts remain in their forms.
      try { await this.flushPendingWrites(); } catch { /* Allow storage recovery. */ }
      const newHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
      this.dirHandle = newHandle;
      this.destinationId = `dir_${newHandle.name || 'share'}_${Math.random().toString(36).substring(2, 10)}`;
      this.fallbackActive = {};
      for (const fn of this.directoryConnectedListeners) {
        try {
          await fn();
        } catch {
          // ignore error during notification
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  private async readFile<T>(filename: string): Promise<T | null> {
    if (!this.dirHandle) return null;
    try {
      const fileHandle = await this.dirHandle.getFileHandle(filename);
      const file = await fileHandle.getFile();
      const text = await file.text();
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }

  private async writeFile(filename: string, data: unknown): Promise<boolean> {
    if (!this.dirHandle) return false;
    try {
      const fileHandle = await this.dirHandle.getFileHandle(filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(JSON.stringify(data, null, 2));
      await writable.close();
      return true;
    } catch {
      return false;
    }
  }

  private readLocalStorage<T>(key: string, fallback: T): T {
    if (typeof localStorage !== 'undefined') {
      try {
        const data = localStorage.getItem(key);
        if (data) {
          return JSON.parse(data) as T;
        }
      } catch {
        return fallback;
      }
    }
    return fallback;
  }

  private writeLocalStorage(key: string, value: unknown): boolean {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  private async commitWrite(
    filename: string,
    storageKey: string,
    data: unknown,
    resolvers: Array<{ resolve: () => void; reject: (err: unknown) => void } | (() => void)> = []
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.writeQueueItems.push(async () => {
        try {
          let writtenToFile = false;
          if (this.dirHandle && (filename !== 'discrepancies.json' || this.discrepancyFolderReadable)) {
            writtenToFile = await this.writeFile(filename, data);
            if (writtenToFile) {
              this.fallbackActive[filename] = false;
            } else {
              this.fallbackActive[filename] = true;
            }
          }
          let writtenToLocal = false;
          let writtenToDatabase = false;
          if (!writtenToFile && (filename !== 'discrepancies.json' || this.discrepancyCacheReadable)) {
            writtenToLocal = this.writeLocalStorage(storageKey, data);
          }
          if (!writtenToFile && !writtenToLocal) {
            if (filename === 'discrepancies.json') {
              try { await writeDatabaseDiscrepancies(data as DiscrepancyReport[]); writtenToLocal = true; writtenToDatabase = true; }
              catch { /* Preserve the form and all older archives if every store fails. */ }
            }
          }
          if (!writtenToFile && !writtenToLocal) {
            if (filename === 'discrepancies.json') recordPilotEvent('discrepancy.save', { outcome: 'failed' });
            const err = new Error(filename === 'discrepancies.json'
              ? 'StorageWriteError: Report could not be saved to the connected folder, browser cache or local database. Download this report before closing or reloading.'
              : `StorageWriteError: Failed to write ${filename} to both file system and browser local storage.`);
            resolvers.forEach((r) => {
              if (r && typeof r === 'object' && 'reject' in r && typeof r.reject === 'function') r.reject(err);
            });
            reject(err);
            return;
          }
          if (filename === 'discrepancies.json') recordPilotEvent('discrepancy.save', { outcome: writtenToFile ? 'file_system' : writtenToDatabase ? 'browser_database' : 'browser_cache' });
          resolvers.forEach((r) => {
            if (typeof r === 'function') r();
            else if (r && typeof r === 'object' && 'resolve' in r && typeof r.resolve === 'function') r.resolve();
          });
          resolve();
        } catch (err) {
          resolvers.forEach((r) => {
            if (r && typeof r === 'object' && 'reject' in r && typeof r.reject === 'function') r.reject(err);
          });
          reject(err);
        }
      });
      this.processWriteQueue();
    });
  }

  async readQueue(options?: { bypassPending?: boolean }): Promise<StoredQueueOrder[]> {
    if (!options?.bypassPending && this.pendingQueue !== null) {
      return this.pendingQueue;
    }
    let data: StoredQueueOrder[] | null = null;
    if (this.dirHandle && !this.fallbackActive['queue.json']) {
      data = await this.readFile<StoredQueueOrder[]>('queue.json');
    }
    if (data !== null) {
      return data;
    }
    return this.readLocalStorage<StoredQueueOrder[]>('citrix_storage_queue', []);
  }

  async writeQueue(
    orders: StoredQueueOrder[],
    options?: { immediate?: boolean; debounceMs?: number }
  ): Promise<void> {
    const delay = options?.immediate ? 0 : (options?.debounceMs ?? this.debounceDelayMs);

    if (delay <= 0) {
      this.pendingQueue = null;
      if (this.queueTimer) {
        clearTimeout(this.queueTimer);
        this.queueTimer = null;
      }
      const prevResolvers = this.queueResolvers;
      this.queueResolvers = [];
      await this.commitWrite('queue.json', 'citrix_storage_queue', orders, prevResolvers);
      return;
    }

    this.pendingQueue = orders;
    if (this.queueTimer) {
      clearTimeout(this.queueTimer);
    }

    return new Promise<void>((resolve, reject) => {
      this.queueResolvers.push({ resolve, reject });
      this.queueTimer = setTimeout(async () => {
        this.queueTimer = null;
        const currentData = this.pendingQueue;
        this.pendingQueue = null;
        const currentResolvers = this.queueResolvers;
        this.queueResolvers = [];
        if (currentData !== null) {
          try {
            await this.commitWrite('queue.json', 'citrix_storage_queue', currentData, currentResolvers);
          } catch (err) {
            currentResolvers.forEach((r) => {
              if (typeof r === 'object' && 'reject' in r) r.reject(err);
            });
          }
        }
      }, delay);
    });
  }

  async readDiscrepancies(options?: { bypassPending?: boolean }): Promise<DiscrepancyReport[]> {
    if (!options?.bypassPending && this.pendingDiscrepancies !== null) {
      return this.pendingDiscrepancies;
    }
    let data: DiscrepancyReport[] = [];
    this.discrepancyFolderReadable = true;
    if (this.dirHandle) {
      try {
        const file = await (await this.dirHandle.getFileHandle('discrepancies.json')).getFile();
        const parsed = JSON.parse(await file.text());
        if (!Array.isArray(parsed)) throw new Error('Invalid discrepancy archive');
        data = mergeDiscrepancyReports(parsed);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'NotFoundError')) this.discrepancyFolderReadable = false;
      }
    }
    let cached: DiscrepancyReport[] = [];
    this.discrepancyCacheReadable = true;
    try {
      const raw = localStorage.getItem('citrix_storage_discrepancies');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) throw new Error('Invalid discrepancy cache');
        cached = mergeDiscrepancyReports(parsed);
      }
    } catch { this.discrepancyCacheReadable = false; }
    const backedUp = await readDatabaseDiscrepancies();
    return mergeDiscrepancyReports(cached, data, backedUp);
  }

  async readFeedback(options?: { browserOnly?: boolean }): Promise<TechnicianFeedback[]> {
    const parse = (text: string): TechnicianFeedback[] => {
      const data: unknown = JSON.parse(text);
      if (!Array.isArray(data) || data.some(r => !r || typeof r.id !== 'string' || r.schemaVersion !== 1)) throw new Error('Invalid feedback archive. Export or repair it before saving more reports.');
      return data;
    };
    let cached: TechnicianFeedback[] = [];
    try { const raw = localStorage.getItem('citrix_storage_feedback_v1'); if (raw) cached = parse(raw); }
    catch { throw new Error('Saved feedback could not be read from this browser. Your new comment has not been saved.'); }
    let stored: TechnicianFeedback[] = [];
    if (this.dirHandle && !options?.browserOnly) {
      try {
        const file = await (await this.dirHandle.getFileHandle('feedback.json')).getFile();
        stored = parse(await file.text());
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw new Error('Saved feedback could not be read from the connected folder. Your new comment has not been saved.');
      }
    }
    return [...new Map([...stored, ...cached].map(r => [r.id, r])).values()];
  }

  async appendFeedback(report: TechnicianFeedback): Promise<'file_system' | 'browser_cache'> {
    const append = async () => {
      let existing: TechnicianFeedback[];
      let folderReadable = true;
      try { existing = await this.readFeedback(); }
      catch { folderReadable = false; existing = await this.readFeedback({ browserOnly: true }); }
      if (!existing.some(r => r.id === report.id)) existing.push(report);
      // Never replace a folder archive we could not read. Save this report to
      // browser storage and merge it by ID when the folder becomes available.
      if (folderReadable && this.dirHandle && await this.writeFile('feedback.json', existing)) return 'file_system' as const;
      if (this.writeLocalStorage('citrix_storage_feedback_v1', existing)) return 'browser_cache' as const;
      throw new Error('Feedback could not be saved to the folder or browser. Your entries are still here; retry or download this report.');
    };
    const next = this.feedbackAppendChain.then(append, append);
    this.feedbackAppendChain = next.catch(() => {});
    return next;
  }

  async appendDiscrepancy(
    report: DiscrepancyReport,
    options?: { immediate?: boolean; debounceMs?: number }
  ): Promise<void> {
    const runAppend = async () => {
      const existing = await this.readDiscrepancies();
      const updated = mergeDiscrepancyReports(existing, [report]);
      const delay = options?.immediate ? 0 : (options?.debounceMs ?? this.debounceDelayMs);

      if (delay <= 0) {
        this.pendingDiscrepancies = null;
        if (this.discrepanciesTimer) {
          clearTimeout(this.discrepanciesTimer);
          this.discrepanciesTimer = null;
        }
        const prevResolvers = this.discrepanciesResolvers;
        this.discrepanciesResolvers = [];
        await this.commitWrite('discrepancies.json', 'citrix_storage_discrepancies', updated, prevResolvers);
        return;
      }

      this.pendingDiscrepancies = updated;
      if (this.discrepanciesTimer) {
        clearTimeout(this.discrepanciesTimer);
      }

      return new Promise<void>((resolve, reject) => {
        this.discrepanciesResolvers.push({ resolve, reject });
        this.discrepanciesTimer = setTimeout(async () => {
          this.discrepanciesTimer = null;
          const currentData = this.pendingDiscrepancies;
          this.pendingDiscrepancies = null;
          const currentResolvers = this.discrepanciesResolvers;
          this.discrepanciesResolvers = [];
          if (currentData !== null) {
            try {
              await this.commitWrite('discrepancies.json', 'citrix_storage_discrepancies', currentData, currentResolvers);
            } catch (err) {
              currentResolvers.forEach((r) => {
                if (typeof r === 'object' && 'reject' in r) r.reject(err);
              });
            }
          }
        }, delay);
      });
    };

    const currentOp = this.discrepancyAppendChain.then(runAppend, runAppend);
    this.discrepancyAppendChain = currentOp.catch(() => {});
    return currentOp;
  }

  async setDiscrepanciesArchived(ids: string[], archived: boolean): Promise<void> {
    const selected = new Set(ids);
    const runArchive = async () => {
      // Share the append chain: a new report saved while archiving cannot be lost
      // or accidentally archived with the selected snapshot.
      const reports = await this.readDiscrepancies();
      const updated = reports.map(report => {
        if (!selected.has(report.id)) return report;
        // A restore immediately after archive must supersede stale fallback copies,
        // even within the same clock tick or after a workstation clock adjustment.
        const previous = Math.max(...[report.timestamp, report.archivedAt, report.storageUpdatedAt].map(value => Date.parse(value || '') || 0));
        const timestamp = new Date(Math.max(Date.now(), previous + 1)).toISOString();
        if (archived) return { ...report, archivedAt: report.archivedAt || timestamp, storageUpdatedAt: timestamp };
        const restored = { ...report };
        delete (restored as { archivedAt?: string }).archivedAt;
        (restored as { storageUpdatedAt?: string }).storageUpdatedAt = timestamp;
        return restored;
      });
      await this.commitWrite('discrepancies.json', 'citrix_storage_discrepancies', updated, []);
    };
    const operation = this.discrepancyAppendChain.then(runArchive, runArchive);
    this.discrepancyAppendChain = operation.catch(() => {});
    return operation;
  }

  async readPreferences(options?: { bypassPending?: boolean }): Promise<TechnicianPreferences> {
    if (!options?.bypassPending && this.pendingPreferences !== null) {
      return this.pendingPreferences;
    }
    let data: TechnicianPreferences | null = null;
    if (this.dirHandle && !this.fallbackActive['preferences.json']) {
      data = await this.readFile<TechnicianPreferences>('preferences.json');
    }
    if (data !== null) {
      return data;
    }
    return this.readLocalStorage<TechnicianPreferences>(
      'citrix_storage_preferences',
      DEFAULT_PREFERENCES
    );
  }

  async writePreferences(
    prefs: TechnicianPreferences,
    options?: { immediate?: boolean; debounceMs?: number }
  ): Promise<void> {
    const delay = options?.immediate ? 0 : (options?.debounceMs ?? this.debounceDelayMs);

    if (delay <= 0) {
      this.pendingPreferences = null;
      if (this.preferencesTimer) {
        clearTimeout(this.preferencesTimer);
        this.preferencesTimer = null;
      }
      const prevResolvers = this.preferencesResolvers;
      this.preferencesResolvers = [];
      await this.commitWrite('preferences.json', 'citrix_storage_preferences', prefs, prevResolvers);
      return;
    }

    this.pendingPreferences = prefs;
    if (this.preferencesTimer) {
      clearTimeout(this.preferencesTimer);
    }

    return new Promise<void>((resolve, reject) => {
      this.preferencesResolvers.push({ resolve, reject });
      this.preferencesTimer = setTimeout(async () => {
        this.preferencesTimer = null;
        const currentData = this.pendingPreferences;
        this.pendingPreferences = null;
        const currentResolvers = this.preferencesResolvers;
        this.preferencesResolvers = [];
        if (currentData !== null) {
          try {
            await this.commitWrite('preferences.json', 'citrix_storage_preferences', currentData, currentResolvers);
          } catch (err) {
            currentResolvers.forEach((r) => {
              if (typeof r === 'object' && 'reject' in r) r.reject(err);
            });
          }
        }
      }, delay);
    });
  }

  async flushPendingWrites(): Promise<void> {
    const promises: Promise<void>[] = [];

    if (this.queueTimer || this.pendingQueue !== null) {
      if (this.queueTimer) {
        clearTimeout(this.queueTimer);
        this.queueTimer = null;
      }
      const currentData = this.pendingQueue;
      this.pendingQueue = null;
      const currentResolvers = this.queueResolvers;
      this.queueResolvers = [];
      if (currentData !== null) {
        promises.push(this.commitWrite('queue.json', 'citrix_storage_queue', currentData, currentResolvers));
      }
    }

    if (this.discrepanciesTimer || this.pendingDiscrepancies !== null) {
      if (this.discrepanciesTimer) {
        clearTimeout(this.discrepanciesTimer);
        this.discrepanciesTimer = null;
      }
      const currentData = this.pendingDiscrepancies;
      this.pendingDiscrepancies = null;
      const currentResolvers = this.discrepanciesResolvers;
      this.discrepanciesResolvers = [];
      if (currentData !== null) {
        promises.push(this.commitWrite('discrepancies.json', 'citrix_storage_discrepancies', currentData, currentResolvers));
      }
    }

    if (this.preferencesTimer || this.pendingPreferences !== null) {
      if (this.preferencesTimer) {
        clearTimeout(this.preferencesTimer);
        this.preferencesTimer = null;
      }
      const currentData = this.pendingPreferences;
      this.pendingPreferences = null;
      const currentResolvers = this.preferencesResolvers;
      this.preferencesResolvers = [];
      if (currentData !== null) {
        promises.push(this.commitWrite('preferences.json', 'citrix_storage_preferences', currentData, currentResolvers));
      }
    }

    await Promise.all(promises);
  }

  async appendTraceLogs(events: TraceEvent[]): Promise<{ destination: 'file_system' | 'browser_cache'; destinationId: string; recordsSaved: number; droppedCount?: number; acknowledgedIds?: string[]; droppedIds?: string[] }> {
    if (!events || events.length === 0) {
      return { destination: this.getStorageMode(), destinationId: this.getDestinationId(), recordsSaved: 0 };
    }

    return new Promise<{ destination: 'file_system' | 'browser_cache'; destinationId: string; recordsSaved: number; droppedCount?: number; acknowledgedIds?: string[]; droppedIds?: string[] }>((resolve, reject) => {
      this.writeQueueItems.push(async () => {
        let fileSystemError: unknown = null;
        if (this.dirHandle) {
          try {
            const fileHandle = await this.dirHandle.getFileHandle('sig-assist-trace.jsonl', { create: true });
            const file = await fileHandle.getFile();
            const newLines = events.map((e) => JSON.stringify(e)).join('\n') + '\n';
            const writable = await fileHandle.createWritable({ keepExistingData: true });
            if (typeof writable.seek === 'function') {
              await writable.seek(file.size);
              await writable.write(newLines);
            } else {
              const existing = await file.text();
              await writable.write(existing + newLines);
            }
            await writable.close();
            resolve({ destination: 'file_system', destinationId: this.getDestinationId(), recordsSaved: events.length, droppedCount: 0, acknowledgedIds: events.map(e => e.id), droppedIds: [] });
            return;
          } catch (err) {
            fileSystemError = err;
            // Fallback to localStorage on file system error
          }
        }

        try {
          const existing = this.readLocalStorage<TraceEvent[]>('citrix_storage_trace_logs', []);
          const existingIds = new Set(existing.map((e) => e.id));
          const fresh = events.filter((e) => !existingIds.has(e.id));
          // Retention is by sequence, not arrival: re-submitting evicted
          // older events on retry must not displace newer retained records
          // (append+tail-slice would oscillate evictions forward). Keep the
          // newest 500 by seq; seq-less legacy records sort first stably.
          const combined = [...existing, ...fresh]
            .map((e, i) => [e, i] as const)
            .sort((a, b) => ((a[0].seq ?? 0) - (b[0].seq ?? 0)) || a[1] - b[1])
            .map(([e]) => e)
            .slice(-500);
          // Honest retention accounting: the 500-record tail slice can evict
          // the oldest submitted events. Report only fresh events actually
          // retained in the cache, never the submitted count.
          // Exact-ID accounting: acknowledged = already-present submitted
          // IDs (confirmed present, nothing new saved) + fresh IDs retained
          // after the slice; dropped = fresh submitted IDs evicted.
          const retainedIds = new Set(combined.map((e) => e.id));
          const retainedFreshIds = fresh.filter((e) => retainedIds.has(e.id)).map((e) => e.id);
          const acknowledgedIds = [
            ...events.filter((e) => existingIds.has(e.id)).map((e) => e.id),
            ...retainedFreshIds,
          ];
          const droppedIds = fresh.filter((e) => !retainedIds.has(e.id)).map((e) => e.id);
          const retainedFresh = retainedFreshIds.length;
          const saved = this.writeLocalStorage('citrix_storage_trace_logs', combined);
          if (!saved) {
            const errorMsg = fileSystemError
              ? `Citrix share write failed (${fileSystemError instanceof Error ? fileSystemError.message : String(fileSystemError)}) and browser cache storage failed (quota exceeded or storage unavailable).`
              : 'Failed to persist trace logs to browser cache storage (quota exceeded or storage unavailable).';
            reject(new Error(errorMsg));
            return;
          }
          resolve({ destination: 'browser_cache', destinationId: 'browser_cache', recordsSaved: retainedFresh, droppedCount: droppedIds.length, acknowledgedIds, droppedIds });
        } catch (err) {
          reject(err);
        }
      });

      this.processWriteQueue();
    });
  }

  async readTraceLogs(): Promise<TraceEvent[]> {
    if (this.dirHandle) {
      try {
        const fileHandle = await this.dirHandle.getFileHandle('sig-assist-trace.jsonl');
        const file = await fileHandle.getFile();
        const text = await file.text();
        const lines = text.trim().split('\n').filter(Boolean);
        const events: TraceEvent[] = [];
        for (const line of lines) {
          try {
            events.push(JSON.parse(line) as TraceEvent);
          } catch {
            // Skip individual malformed line without dropping the rest of the trace file
          }
        }
        return events;
      } catch {
        // Fallback to localStorage on file system error
      }
    }

    return this.readLocalStorage<TraceEvent[]>('citrix_storage_trace_logs', []);
  }

  async flush(): Promise<void> {
    return this.flushPendingWrites();
  }

  clearPendingTimers(): void {
    if (this.queueTimer) {
      clearTimeout(this.queueTimer);
      this.queueTimer = null;
    }
    if (this.discrepanciesTimer) {
      clearTimeout(this.discrepanciesTimer);
      this.discrepanciesTimer = null;
    }
    if (this.preferencesTimer) {
      clearTimeout(this.preferencesTimer);
      this.preferencesTimer = null;
    }
    this.pendingQueue = null;
    this.pendingDiscrepancies = null;
    this.pendingPreferences = null;
    this.queueResolvers.forEach((r) => {
      if (typeof r === 'function') r();
      else if (r && typeof r.resolve === 'function') r.resolve();
    });
    this.queueResolvers = [];
    this.discrepanciesResolvers.forEach((r) => {
      if (typeof r === 'function') r();
      else if (r && typeof r.resolve === 'function') r.resolve();
    });
    this.discrepanciesResolvers = [];
    this.preferencesResolvers.forEach((r) => {
      if (typeof r === 'function') r();
      else if (r && typeof r.resolve === 'function') r.resolve();
    });
    this.preferencesResolvers = [];
  }
}

let instance: CitrixStorageAdapter | null = null;

export function getCitrixStorageAdapter(): CitrixStorageAdapter {
  if (!instance) {
    const created = new MemoryCitrixStorageAdapter();
    instance = created;
    traceLogger.setOnFlushHook(async (events) => {
      return await created.appendTraceLogs(events);
    });
    return created;
  }
  return instance;
}

export function _resetCitrixStorageAdapterForTesting(): void {
  if (instance && 'clearPendingTimers' in instance && typeof (instance as unknown as { clearPendingTimers: () => void }).clearPendingTimers === 'function') {
    (instance as unknown as { clearPendingTimers: () => void }).clearPendingTimers();
  }
  instance = null;
}
