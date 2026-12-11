import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  getCitrixStorageAdapter,
  StoredQueueOrder,
  DEFAULT_PREFERENCES,
  _resetCitrixStorageAdapterForTesting,
} from '../src/lib/citrixStorage';
import { DiscrepancyReport, TechnicianPreferences } from '../src/lib/clinical/types';


function createMockDirectoryHandle() {
  const files = new Map<string, string>();

  const mockDirHandle = {
    files,
    getFileHandle: vi.fn(async (filename: string, options?: { create?: boolean }) => {
      if (!files.has(filename)) {
        if (options?.create) {
          files.set(filename, '');
        } else {
          throw new DOMException('File not found', 'NotFoundError');
        }
      }

      return {
        name: filename,
        getFile: vi.fn(async () => ({
          text: vi.fn(async () => files.get(filename) ?? ''),
        })),
        createWritable: vi.fn(async () => {
          let buffer = '';
          return {
            write: vi.fn(async (content: string) => {
              buffer = content;
            }),
            close: vi.fn(async () => {
              files.set(filename, buffer);
            }),
          };
        }),
      };
    }),
  };

  return mockDirHandle;
}

function setMockShowDirectoryPicker(fn: unknown) {
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: fn,
      writable: true,
      configurable: true,
    });
  }
  Object.defineProperty(globalThis, 'showDirectoryPicker', {
    value: fn,
    writable: true,
    configurable: true,
  });
}

describe('citrixStorage', () => {
  beforeEach(() => {
    _resetCitrixStorageAdapterForTesting();
    try {
      localStorage.clear();
    } catch {
      // safe fallback
    }
    vi.restoreAllMocks();
    if (typeof window !== 'undefined') {
      delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    }
    delete (globalThis as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });

  it('initializes with fallback browser_cache mode when File System API is unavailable in Node/test', () => {
    const adapter = getCitrixStorageAdapter();
    expect(adapter.getStorageMode()).toBe('browser_cache');
    expect(adapter.isConnected()).toBe(false);
  });

  it('reads and writes queue orders reliably in storage', async () => {
    const adapter = getCitrixStorageAdapter();
    const testOrders: StoredQueueOrder[] = [
      {
        id: 'test_1',
        pon: 'PON123',
        drugName: 'PROTONIX 40MG',
        rawProse: 'Give 1 tablet PO QD',
        suggestedSig: '1T PO QD',
        draftSig: '1T PO QD',
        isReviewed: true,
        status: 'completed',
      },
    ];

    await adapter.writeQueue(testOrders);
    const loaded = await adapter.readQueue();
    expect(loaded.length).toBe(1);
    expect(loaded[0].pon).toBe('PON123');
  });

  it('appends and loads discrepancy reports', async () => {
    const adapter = getCitrixStorageAdapter();
    await adapter.appendDiscrepancy({
      id: 'disc_1',
      timestamp: new Date().toISOString(),
      pon: 'PON999',
      drugName: 'WARFARIN 5MG',
      rawProse: 'Give 1 tab at bedtime',
      generatedSig: '1T PO QHS',
      technicianSig: 'COU PO QHS',
      notes: 'Prefer COU for 1800 admin time',
      flaggedForRph: false,
    });

    const reports = await adapter.readDiscrepancies();
    expect(reports.length).toBe(1);
    expect(reports[0].technicianSig).toBe('COU PO QHS');
  });

  it('returns DEFAULT_PREFERENCES initially, and persists custom preferences via writePreferences', async () => {
    const adapter = getCitrixStorageAdapter();
    const initial = await adapter.readPreferences();
    expect(initial).toEqual(DEFAULT_PREFERENCES);

    const customPrefs: TechnicianPreferences = {
      version: 1,
      drugCodeOverrides: {
        LISINOPRIL: 'LIS',
        METFORMIN: 'MET',
      },
      defaultAdminTimes: {
        LIS: '0900',
      },
    };

    await adapter.writePreferences(customPrefs);
    const retrieved = await adapter.readPreferences();
    expect(retrieved).toEqual(customPrefs);
  });

  it('returns false when connectDirectory is called and showDirectoryPicker is unavailable', async () => {
    const adapter = getCitrixStorageAdapter();
    const connected = await adapter.connectDirectory();
    expect(connected).toBe(false);
    expect(adapter.isConnected()).toBe(false);
    expect(adapter.getStorageMode()).toBe('browser_cache');
  });

  it('returns false if showDirectoryPicker throws an error (e.g. user cancelled prompt)', async () => {
    const adapter = getCitrixStorageAdapter();
    setMockShowDirectoryPicker(vi.fn().mockRejectedValue(new Error('The user aborted a request.')));

    const connected = await adapter.connectDirectory();
    expect(connected).toBe(false);
    expect(adapter.isConnected()).toBe(false);
    expect(adapter.getStorageMode()).toBe('browser_cache');
  });

  it('dispatches to FileSystemDirectoryHandle when connected, reading and writing JSON files', async () => {
    const mockDirHandle = createMockDirectoryHandle();
    setMockShowDirectoryPicker(vi.fn().mockResolvedValue(mockDirHandle));

    const adapter = getCitrixStorageAdapter();
    const connected = await adapter.connectDirectory();
    expect(connected).toBe(true);
    expect(adapter.isConnected()).toBe(true);
    expect(adapter.getStorageMode()).toBe('file_system');

    // 1. writeQueue & readQueue to queue.json
    const testOrders: StoredQueueOrder[] = [
      {
        id: 'ord_fs_1',
        pon: 'PON_FS_100',
        drugName: 'ELIQUIS 5MG',
        rawProse: 'Take 1 tab PO BID',
        suggestedSig: '1T PO BID',
        draftSig: '1T PO BID',
        isReviewed: true,
        status: 'completed',
      },
    ];

    await adapter.writeQueue(testOrders);
    expect(mockDirHandle.getFileHandle).toHaveBeenCalledWith('queue.json', { create: true });
    expect(mockDirHandle.files.has('queue.json')).toBe(true);
    expect(JSON.parse(mockDirHandle.files.get('queue.json')!)).toEqual(testOrders);

    const loadedOrders = await adapter.readQueue();
    expect(mockDirHandle.getFileHandle).toHaveBeenCalledWith('queue.json');
    expect(loadedOrders).toEqual(testOrders);

    // 2. appendDiscrepancy & readDiscrepancies to discrepancies.json
    const testReport: DiscrepancyReport = {
      id: 'disc_fs_1',
      timestamp: '2026-09-18T10:00:00.000Z',
      pon: 'PON_FS_100',
      drugName: 'ELIQUIS 5MG',
      rawProse: 'Take 1 tab PO BID',
      generatedSig: '1T PO BID',
      technicianSig: '1T PO BID 0900,1700',
      notes: 'Specify admin hours',
      flaggedForRph: false,
    };

    await adapter.appendDiscrepancy(testReport);
    expect(mockDirHandle.getFileHandle).toHaveBeenCalledWith('discrepancies.json', { create: true });
    expect(mockDirHandle.files.has('discrepancies.json')).toBe(true);
    expect(JSON.parse(mockDirHandle.files.get('discrepancies.json')!)).toEqual([testReport]);

    const loadedDiscrepancies = await adapter.readDiscrepancies();
    expect(mockDirHandle.getFileHandle).toHaveBeenCalledWith('discrepancies.json');
    expect(loadedDiscrepancies).toEqual([testReport]);

    // 3. writePreferences & readPreferences to preferences.json
    const customPrefs: TechnicianPreferences = {
      version: 1,
      drugCodeOverrides: { ELIQUIS: 'ELI' },
      defaultAdminTimes: { ELI: '0900,2100' },
    };

    await adapter.writePreferences(customPrefs);
    expect(mockDirHandle.getFileHandle).toHaveBeenCalledWith('preferences.json', { create: true });
    expect(mockDirHandle.files.has('preferences.json')).toBe(true);

    const loadedPrefs = await adapter.readPreferences();
    expect(mockDirHandle.getFileHandle).toHaveBeenCalledWith('preferences.json');
    expect(loadedPrefs).toEqual(customPrefs);
  });

  it('falls back gracefully to localStorage if file system write/read throws', async () => {
    const failingDirHandle = {
      getFileHandle: vi.fn().mockRejectedValue(new Error('Permission denied')),
    };

    setMockShowDirectoryPicker(vi.fn().mockResolvedValue(failingDirHandle));

    const adapter = getCitrixStorageAdapter();
    await adapter.connectDirectory();
    expect(adapter.isConnected()).toBe(true);

    // writeQueue should fall back to localStorage
    const testOrders: StoredQueueOrder[] = [
      {
        id: 'ord_fallback',
        pon: 'PON_FALLBACK',
        drugName: 'METOPROLOL 25MG',
        rawProse: '1 tab daily',
        suggestedSig: '1T PO QD',
        draftSig: '1T PO QD',
        isReviewed: false,
        status: 'pending',
      },
    ];

    await adapter.writeQueue(testOrders);
    const storedInLocal = localStorage.getItem('citrix_storage_queue');
    expect(storedInLocal).toBeTruthy();
    expect(JSON.parse(storedInLocal!)).toEqual(testOrders);

    // readQueue should fall back to localStorage
    const loadedOrders = await adapter.readQueue();
    expect(loadedOrders).toEqual(testOrders);
  });

  it('rejects with StorageWriteError when localStorage quota is exceeded and no file system is connected', async () => {
    const adapter = getCitrixStorageAdapter();
    const mockQuotaError = () => {
      throw new Error('QuotaExceededError');
    };
    if (typeof Storage !== 'undefined' && Storage.prototype) {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(mockQuotaError);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      vi.spyOn(window.localStorage, 'setItem').mockImplementation(mockQuotaError);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        vi.spyOn(localStorage, 'setItem').mockImplementation(mockQuotaError);
      } catch {
        // non-configurable
      }
    }

    await expect(adapter.writeQueue([])).rejects.toThrow(/StorageWriteError/);
    await expect(adapter.writePreferences(DEFAULT_PREFERENCES)).rejects.toThrow(/StorageWriteError/);
  });

  it('resets singleton instance cleanly with _resetCitrixStorageAdapterForTesting', () => {
    const adapter1 = getCitrixStorageAdapter();
    Object.assign(adapter1, { testMarker: 42 });

    _resetCitrixStorageAdapterForTesting();
    const adapter2 = getCitrixStorageAdapter();
    expect('testMarker' in adapter2).toBe(false);
    expect(adapter1).not.toBe(adapter2);
  });

  it('appends trace events to JSONL file on connected directory share', async () => {
    const mockDir = createMockDirectoryHandle();
    setMockShowDirectoryPicker(vi.fn().mockResolvedValue(mockDir));

    const adapter = getCitrixStorageAdapter();
    await adapter.connectDirectory();
    expect(adapter.isConnected()).toBe(true);

    const event1 = {
      id: 'trc_1',
      traceId: 'ORD_101',
      timestamp: new Date().toISOString(),
      layer: 'clinical' as const,
      level: 'INFO' as const,
      component: 'doseCalculator',
      message: 'Computed dose token 1T',
    };
    const event2 = {
      id: 'trc_2',
      traceId: 'ORD_101',
      timestamp: new Date().toISOString(),
      layer: 'packaging' as const,
      level: 'WARN' as const,
      component: 'paxitEngine',
      message: 'Differential split detected',
    };

    await adapter.appendTraceLogs([event1]);
    await adapter.appendTraceLogs([event2]);

    const logs = await adapter.readTraceLogs();
    expect(logs.length).toBe(2);
    expect(logs[0].id).toBe('trc_1');
    expect(logs[1].id).toBe('trc_2');

    const rawFile = mockDir.files.get('sig-assist-trace.jsonl');
    expect(rawFile).toBeDefined();
    const lines = rawFile!.trim().split('\n');
    expect(lines.length).toBe(2);
    expect(JSON.parse(lines[0]).component).toBe('doseCalculator');
    expect(JSON.parse(lines[1]).component).toBe('paxitEngine');
  });

  it('falls back to localStorage for trace logs when directory is not connected', async () => {
    const adapter = getCitrixStorageAdapter();
    expect(adapter.isConnected()).toBe(false);

    const event = {
      id: 'trc_local_1',
      traceId: 'ORD_LOCAL',
      timestamp: new Date().toISOString(),
      layer: 'ui' as const,
      level: 'DEBUG' as const,
      component: 'TraceDrawer',
      message: 'Drawer opened',
    };

    await adapter.appendTraceLogs([event]);
    const logs = await adapter.readTraceLogs();
    expect(logs.length).toBe(1);
    expect(logs[0].message).toBe('Drawer opened');
  });

  it('reports destination and record count on successful appendTraceLogs', async () => {
    const adapter = getCitrixStorageAdapter();
    const event = {
      id: 'trc_dest_test',
      traceId: 'ORD_DEST',
      timestamp: new Date().toISOString(),
      layer: 'ui' as const,
      level: 'INFO' as const,
      component: 'TraceDrawer',
      message: 'Test destination reporting',
    };

    const res = await adapter.appendTraceLogs([event]);
    expect(res.destination).toBe('browser_cache');
    expect(res.recordsSaved).toBe(1);
  });

  it('rejects appendTraceLogs when file system fails and localStorage is unwritable', async () => {
    const adapter = getCitrixStorageAdapter();
    const mockQuotaError = () => {
      throw new Error('QuotaExceededError');
    };
    if (typeof Storage !== 'undefined' && Storage.prototype) {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(mockQuotaError);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      vi.spyOn(window.localStorage, 'setItem').mockImplementation(mockQuotaError);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        vi.spyOn(localStorage, 'setItem').mockImplementation(mockQuotaError);
      } catch {
        // non-configurable
      }
    }

    const event = {
      id: 'trc_fail_test',
      traceId: 'ORD_FAIL',
      timestamp: new Date().toISOString(),
      layer: 'storage' as const,
      level: 'ERROR' as const,
      component: 'citrixStorage',
      message: 'Failed to write due to quota',
    };

    await expect(adapter.appendTraceLogs([event])).rejects.toThrow('quota exceeded or storage unavailable');
  });

  it('serializes concurrent appendDiscrepancy calls preserving all records without clobbering', async () => {
    const adapter = getCitrixStorageAdapter();
    const report1: DiscrepancyReport = {
      id: 'd1',
      timestamp: new Date().toISOString(),
      pon: 'P1',
      drugName: 'DRUG 1',
      rawProse: 'prose 1',
      generatedSig: 'sig 1',
      technicianSig: 'tech 1',
      notes: 'note 1',
      flaggedForRph: false,
    };
    const report2: DiscrepancyReport = {
      id: 'd2',
      timestamp: new Date().toISOString(),
      pon: 'P2',
      drugName: 'DRUG 2',
      rawProse: 'prose 2',
      generatedSig: 'sig 2',
      technicianSig: 'tech 2',
      notes: 'note 2',
      flaggedForRph: false,
    };
    const report3: DiscrepancyReport = {
      id: 'd3',
      timestamp: new Date().toISOString(),
      pon: 'P3',
      drugName: 'DRUG 3',
      rawProse: 'prose 3',
      generatedSig: 'sig 3',
      technicianSig: 'tech 3',
      notes: 'note 3',
      flaggedForRph: false,
    };

    // Execute concurrently
    await Promise.all([
      adapter.appendDiscrepancy(report1, { immediate: true }),
      adapter.appendDiscrepancy(report2, { immediate: true }),
      adapter.appendDiscrepancy(report3, { immediate: true }),
    ]);

    const all = await adapter.readDiscrepancies();
    expect(all.length).toBe(3);
    const ids = all.map((r) => r.id);
    expect(ids).toContain('d1');
    expect(ids).toContain('d2');
    expect(ids).toContain('d3');
  });

  it('bypasses stale file on disk when file write fails and falls back to localStorage', async () => {
    const mockDir = createMockDirectoryHandle();
    // Seed the mock disk with an old order
    const staleOrder: StoredQueueOrder = {
      id: 'stale_order',
      pon: 'PON_STALE',
      drugName: 'STALE DRUG',
      rawProse: 'old prose',
      suggestedSig: 'old sig',
      draftSig: 'old sig',
      isReviewed: false,
      status: 'pending',
    };
    mockDir.files.set('queue.json', JSON.stringify([staleOrder]));

    setMockShowDirectoryPicker(vi.fn().mockResolvedValue(mockDir));

    const adapter = getCitrixStorageAdapter();
    await adapter.connectDirectory();

    // Verify initial read retrieves the file from disk
    const initialRead = await adapter.readQueue();
    expect(initialRead).toEqual([staleOrder]);

    // Now make getFileHandle for writing fail (e.g. permission denied or disk error)
    const originalGetFileHandle = mockDir.getFileHandle;
    mockDir.getFileHandle = vi.fn().mockImplementation(async (name: string, options?: { create?: boolean }) => {
      if (options?.create) {
        throw new Error('EACCES: Disk write error');
      }
      return originalGetFileHandle(name, options);
    });

    const updatedOrder: StoredQueueOrder = {
      id: 'updated_order',
      pon: 'PON_NEW',
      drugName: 'NEW DRUG',
      rawProse: 'new prose',
      suggestedSig: 'new sig',
      draftSig: 'new sig',
      isReviewed: true,
      status: 'completed',
    };

    // writeQueue fails to write to disk, falls back to localStorage, and sets fallbackActive['queue.json'] = true
    await adapter.writeQueue([updatedOrder], { immediate: true });

    // readQueue must return the updated order from localStorage, NOT the stale file from disk
    const readAfterFailure = await adapter.readQueue();
    expect(readAfterFailure).toEqual([updatedOrder]);
  });

  it('bypasses pending debounce queue when bypassPending option is true', async () => {
    const mockDir = createMockDirectoryHandle();
    const diskOrder: StoredQueueOrder = {
      id: 'disk_order',
      pon: 'PON_DISK',
      drugName: 'DISK DRUG',
      rawProse: 'disk prose',
      suggestedSig: 'disk sig',
      isReviewed: false,
      status: 'pending',
    };
    mockDir.files.set('queue.json', JSON.stringify([diskOrder]));
    setMockShowDirectoryPicker(vi.fn().mockResolvedValue(mockDir));

    const adapter = getCitrixStorageAdapter();
    await adapter.connectDirectory();

    const pendingLocalOrder: StoredQueueOrder = {
      id: 'pending_order',
      pon: 'PON_PENDING',
      drugName: 'PENDING DRUG',
      rawProse: 'pending prose',
      suggestedSig: 'pending sig',
      isReviewed: true,
      status: 'completed',
    };

    // Stage a debounced write
    adapter.writeQueue([pendingLocalOrder], { debounceMs: 5000 });

    // Normal readQueue returns in-memory pending order
    const normalRead = await adapter.readQueue();
    expect(normalRead).toEqual([pendingLocalOrder]);

    // readQueue({ bypassPending: true }) returns the order currently on disk
    const bypassedRead = await adapter.readQueue({ bypassPending: true });
    expect(bypassedRead).toEqual([diskOrder]);

    // Clean up
    await adapter.flushPendingWrites();
  });

  it('flushes pending writes and generates unique destinationId on directory switch', async () => {
    const mockDir1 = createMockDirectoryHandle();
    setMockShowDirectoryPicker(vi.fn().mockResolvedValue(mockDir1));

    const adapter = getCitrixStorageAdapter();
    await adapter.connectDirectory();
    const destId1 = adapter.getDestinationId();
    expect(destId1).toMatch(/^dir_/);

    const pendingOrder: StoredQueueOrder = {
      id: 'pending_switch',
      pon: 'PON_SWITCH',
      drugName: 'SWITCH DRUG',
      rawProse: 'switch prose',
      suggestedSig: 'switch sig',
      isReviewed: true,
      status: 'completed',
    };

    // Queue debounced write
    adapter.writeQueue([pendingOrder], { debounceMs: 5000 });

    // Switch to directory 2
    const mockDir2 = createMockDirectoryHandle();
    setMockShowDirectoryPicker(vi.fn().mockResolvedValue(mockDir2));

    await adapter.connectDirectory();
    const destId2 = adapter.getDestinationId();
    expect(destId2).toMatch(/^dir_/);
    expect(destId2).not.toBe(destId1);

    // mockDir1 must have received the flushed write before switching!
    expect(mockDir1.files.has('queue.json')).toBe(true);
    expect(JSON.parse(mockDir1.files.get('queue.json')!)).toEqual([pendingOrder]);
  });

  it('requests mode readwrite when calling showDirectoryPicker', async () => {
    const mockDir = createMockDirectoryHandle();
    const pickerSpy = vi.fn().mockResolvedValue(mockDir);
    setMockShowDirectoryPicker(pickerSpy);

    const adapter = getCitrixStorageAdapter();
    await adapter.connectDirectory();
    expect(pickerSpy).toHaveBeenCalledWith({ mode: 'readwrite' });
  });

  it('resiliently reads valid JSONL lines even if one line is corrupted', async () => {
    const mockDir = createMockDirectoryHandle();
    const validEvent1 = { id: 'evt_1', timestamp: Date.now(), layer: 'ui', component: 'test', message: 'First' };
    const validEvent2 = { id: 'evt_2', timestamp: Date.now() + 1, layer: 'ui', component: 'test', message: 'Second' };
    const corruptedContent = `${JSON.stringify(validEvent1)}\n{CORRUPTED_JSON_LINE\n${JSON.stringify(validEvent2)}\n`;
    mockDir.files.set('sig-assist-trace.jsonl', corruptedContent);

    setMockShowDirectoryPicker(vi.fn().mockResolvedValue(mockDir));
    const adapter = getCitrixStorageAdapter();
    await adapter.connectDirectory();

    const logs = await adapter.readTraceLogs();
    expect(logs.length).toBe(2);
    expect(logs[0].id).toBe('evt_1');
    expect(logs[1].id).toBe('evt_2');
  });

  it('reports honest retention when the 500-record browser cache evicts the oldest submitted events (Sol 520-event repro)', async () => {
    const adapter = getCitrixStorageAdapter();
    expect(adapter.isConnected()).toBe(false);
    const events = Array.from({ length: 520 }, (_, i) => ({
      id: `trc_${i + 1}`,
      seq: i + 1,
      traceId: 'ORD_520',
      timestamp: new Date().toISOString(),
      layer: 'ui' as const,
      level: 'INFO' as const,
      component: 'TraceDrawer',
      message: `event ${i + 1}`,
    }));
    const res = await adapter.appendTraceLogs(events);
    expect(res.destination).toBe('browser_cache');
    expect(res.recordsSaved).toBe(500);
    expect(res.droppedCount).toBe(20);
    const logs = await adapter.readTraceLogs();
    expect(logs.length).toBe(500);
    expect(logs[0].id).toBe('trc_21');
    expect(logs.at(-1)?.id).toBe('trc_520');
    // Retry of the evicted head (Codex repeat-flush baseline): must NOT
    // displace seq21-40. Retention is newest-500-by-sequence, so the retry
    // retains nothing and the loss stays visible as droppedCount.
    const retry = await adapter.appendTraceLogs(events.slice(0, 20));
    expect(retry.recordsSaved).toBe(0);
    expect(retry.droppedCount).toBe(20);
    const afterRetry = await adapter.readTraceLogs();
    expect(afterRetry.length).toBe(500);
    expect(afterRetry[0].id).toBe('trc_21');
    expect(afterRetry.at(-1)?.id).toBe('trc_520');
    // Exact-ID accounting: retry acknowledges nothing, drops all 20;
    // an already-present ID is acknowledged with recordsSaved=0.
    expect(retry.acknowledgedIds).toEqual([]);
    expect(retry.droppedIds).toHaveLength(20);
    const again = await adapter.appendTraceLogs([events[519]]);
    expect(again.recordsSaved).toBe(0);
    expect(again.droppedCount).toBe(0);
    expect(again.acknowledgedIds).toEqual(['trc_520']);
    expect(again.droppedIds).toEqual([]);
  });
});

