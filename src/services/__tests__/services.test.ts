import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequestGet, onRequestOptions } from '../../../functions/api/quote';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type FinCoreData,
} from '../../types/finance';
import {
  AUTO_SYNC_DEBOUNCE_MS,
  DRIVE_FILE_NAME,
  DRIVE_FOLDER_NAME,
  GoogleDriveSyncService,
  type PersistedSyncMeta,
  type SyncStorageAdapter,
} from '../googleDriveSync';
import {
  fetchMonobankRates,
  fetchNbuHistoricalRate,
  fetchNbuRates,
  fetchStockQuote,
  fetchStockQuotes,
  MONOBANK_CACHE_TTL_MS,
  resolveEffectiveFxRates,
  type CachedFxRatesStore,
  type CachedStockPricesMap,
  type MarketCacheAdapter,
  type StockQuoteEntry,
} from '../marketData';

function makeBackup(tag: string): FinCoreData {
  return {
    schemaVersion: 1,
    exportedAt: '2026-12-14T12:00:00.000Z',
    fxTransactions: [
      {
        id: `fx-${tag}`,
        date: '2026-12-14',
        currency: 'USD',
        amount: 100,
        rateUah: 42,
        comment: tag,
      },
    ],
    stockTransactions: [],
    ovdpIssues: [],
    ovdpPurchases: [],
    ovdpPayoutOverrides: [],
    loans: [],
    loanPayments: [],
    netWorthSnapshots: [],
    settings: { ...DEFAULT_APP_SETTINGS, googleClientId: 'test-client-id' },
  };
}

function createMemorySyncStorage(initial: {
  localData?: FinCoreData;
  syncMeta?: PersistedSyncMeta;
  settings?: AppSettings;
} = {}): {
  adapter: SyncStorageAdapter;
  getLocal: () => FinCoreData;
  getMeta: () => PersistedSyncMeta | undefined;
} {
  let localData = initial.localData ?? makeBackup('local-init');
  let syncMeta = initial.syncMeta;
  const settings = initial.settings ?? {
    ...DEFAULT_APP_SETTINGS,
    googleClientId: 'test-client-id',
  };

  return {
    adapter: {
      getSyncMeta: async () => syncMeta,
      setSyncMeta: async (meta) => {
        syncMeta = { ...meta };
      },
      getSettings: async () => settings,
      exportLocalData: async () => localData,
      importRemoteData: async (data) => {
        localData = data;
      },
    },
    getLocal: () => localData,
    getMeta: () => syncMeta,
  };
}

function createMemoryMarketCache(): {
  adapter: MarketCacheAdapter;
  getFx: () => CachedFxRatesStore | undefined;
  getStocks: () => Record<string, StockQuoteEntry | number> | undefined;
} {
  let fxCache: CachedFxRatesStore | undefined;
  let stockCache: Record<string, StockQuoteEntry | number> | undefined;

  return {
    adapter: {
      getFxCache: async () => fxCache,
      setFxCache: async (next) => {
        fxCache = next;
      },
      getStockCache: async () => stockCache,
      setStockCache: async (next: CachedStockPricesMap) => {
        stockCache = next;
      },
    },
    getFx: () => fxCache,
    getStocks: () => stockCache,
  };
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('GoogleDriveSyncService', () => {
  it('creates FinCore folder and uploads fincore_data.json on first sync', async () => {
    const mem = createMemorySyncStorage({ localData: makeBackup('first-upload') });
    const calls: Array<{ url: string; method: string; body?: string }> = [];

    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({
        url,
        method,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (url.includes('/drive/v3/files?q=') && url.includes(DRIVE_FOLDER_NAME)) {
        return jsonRes({ files: [] });
      }
      if (url.includes('/drive/v3/files?fields=id') && method === 'POST') {
        return jsonRes({ id: 'folder-1' });
      }
      if (url.includes('/drive/v3/files?q=') && url.includes(DRIVE_FILE_NAME)) {
        return jsonRes({ files: [] });
      }
      if (url.includes('/upload/drive/v3/files?uploadType=multipart') && method === 'POST') {
        return jsonRes({
          id: 'file-1',
          name: DRIVE_FILE_NAME,
          modifiedTime: '2026-12-14T10:00:00.000Z',
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const service = new GoogleDriveSyncService({
      storage: mem.adapter,
      fetchFn,
      nowFn: () => Date.parse('2026-12-14T10:00:05.000Z'),
      isOnlineFn: () => true,
    });
    service.setAccessToken('valid-token', 3600);

    const snap = await service.syncNow();

    expect(snap.status).toBe('synced');
    expect(snap.folderId).toBe('folder-1');
    expect(snap.fileId).toBe('file-1');
    expect(snap.lastSyncedModifiedTime).toBe('2026-12-14T10:00:00.000Z');
    expect(snap.hasPendingLocalChanges).toBe(false);
    expect(calls.some((c) => c.url.includes('uploadType=multipart'))).toBe(true);
    service.dispose();
  });

  it('PATCHes remote when modifiedTime matches lastSyncedModifiedTime and local has pending edits', async () => {
    const localData = makeBackup('edited-local');
    const mem = createMemorySyncStorage({
      localData,
      syncMeta: {
        folderId: 'folder-1',
        fileId: 'file-1',
        lastSyncedModifiedTime: '2026-12-14T10:00:00.000Z',
        lastSyncedAt: '2026-12-14T10:00:01.000Z',
        hasPendingLocalChanges: true,
        localUpdatedAt: '2026-12-14T10:05:00.000Z',
        lastError: null,
      },
    });

    let patchBody = '';
    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      if (url.includes('/drive/v3/files/file-1?fields=')) {
        return jsonRes({
          id: 'file-1',
          name: DRIVE_FILE_NAME,
          modifiedTime: '2026-12-14T10:00:00.000Z',
          trashed: false,
        });
      }
      if (url.includes('/upload/drive/v3/files/file-1?uploadType=media') && method === 'PATCH') {
        patchBody = String(init?.body ?? '');
        return jsonRes({
          id: 'file-1',
          name: DRIVE_FILE_NAME,
          modifiedTime: '2026-12-14T10:06:00.000Z',
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const service = new GoogleDriveSyncService({
      storage: mem.adapter,
      fetchFn,
      nowFn: () => Date.parse('2026-12-14T10:06:01.000Z'),
      isOnlineFn: () => true,
    });
    service.setAccessToken('valid-token', 3600);

    const snap = await service.syncNow();
    expect(snap.status).toBe('synced');
    expect(snap.lastSyncedModifiedTime).toBe('2026-12-14T10:06:00.000Z');
    expect(snap.hasPendingLocalChanges).toBe(false);
    expect(JSON.parse(patchBody).fxTransactions[0].id).toBe('fx-edited-local');
    service.dispose();
  });

  it('pulls remote and hydrates local storage when remote is newer and no local pending edits', async () => {
    const remoteData = makeBackup('remote-newer');
    const mem = createMemorySyncStorage({
      localData: makeBackup('local-old'),
      syncMeta: {
        folderId: 'folder-1',
        fileId: 'file-1',
        lastSyncedModifiedTime: '2026-12-14T10:00:00.000Z',
        lastSyncedAt: '2026-12-14T10:00:01.000Z',
        hasPendingLocalChanges: false,
        localUpdatedAt: null,
        lastError: null,
      },
    });

    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/drive/v3/files/file-1?fields=')) {
        return jsonRes({
          id: 'file-1',
          name: DRIVE_FILE_NAME,
          modifiedTime: '2026-12-14T11:00:00.000Z',
          trashed: false,
        });
      }
      if (url.includes('/drive/v3/files/file-1?alt=media')) {
        return jsonRes(remoteData);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const service = new GoogleDriveSyncService({
      storage: mem.adapter,
      fetchFn,
      nowFn: () => Date.parse('2026-12-14T11:01:00.000Z'),
      isOnlineFn: () => true,
    });
    service.setAccessToken('valid-token', 3600);

    const snap = await service.syncNow();
    expect(snap.status).toBe('synced');
    expect(snap.lastSyncedModifiedTime).toBe('2026-12-14T11:00:00.000Z');
    expect(mem.getLocal().fxTransactions[0].id).toBe('fx-remote-newer');
    service.dispose();
  });

  it('exposes conflict payload when both remote and local changed, and resolves both ways', async () => {
    const localData = makeBackup('local-conflict');
    const remoteData = makeBackup('remote-conflict');
    const mem = createMemorySyncStorage({
      localData,
      syncMeta: {
        folderId: 'folder-1',
        fileId: 'file-1',
        lastSyncedModifiedTime: '2026-12-14T10:00:00.000Z',
        lastSyncedAt: '2026-12-14T10:00:01.000Z',
        hasPendingLocalChanges: true,
        localUpdatedAt: '2026-12-14T10:30:00.000Z',
        lastError: null,
      },
    });

    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/drive/v3/files/file-1?fields=')) {
        return jsonRes({
          id: 'file-1',
          name: DRIVE_FILE_NAME,
          modifiedTime: '2026-12-14T11:00:00.000Z',
          trashed: false,
        });
      }
      if (url.includes('/drive/v3/files/file-1?alt=media')) {
        return jsonRes(remoteData);
      }
      if (url.includes('/upload/drive/v3/files/file-1?uploadType=media') && method === 'PATCH') {
        return jsonRes({
          id: 'file-1',
          name: DRIVE_FILE_NAME,
          modifiedTime: '2026-12-14T11:05:00.000Z',
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const service = new GoogleDriveSyncService({
      storage: mem.adapter,
      fetchFn,
      nowFn: () => Date.parse('2026-12-14T11:02:00.000Z'),
      isOnlineFn: () => true,
    });
    service.setAccessToken('valid-token', 3600);

    const conflictSnap = await service.syncNow();
    expect(conflictSnap.status).toBe('conflict');
    expect(conflictSnap.conflict?.localData.fxTransactions[0].id).toBe('fx-local-conflict');
    expect(conflictSnap.conflict?.remoteData.fxTransactions[0].id).toBe('fx-remote-conflict');
    expect(conflictSnap.conflict?.remoteModifiedTime).toBe('2026-12-14T11:00:00.000Z');
    // Neither side overwritten before user choice
    expect(mem.getLocal().fxTransactions[0].id).toBe('fx-local-conflict');

    const resolvedLocal = await service.resolveConflict('use_local');
    expect(resolvedLocal.status).toBe('synced');
    expect(resolvedLocal.conflict).toBeNull();
    expect(resolvedLocal.lastSyncedModifiedTime).toBe('2026-12-14T11:05:00.000Z');

    // Now test use_remote resolution path
    await mem.adapter.setSyncMeta({
      ...mem.getMeta()!,
      hasPendingLocalChanges: true,
      localUpdatedAt: '2026-12-14T11:06:00.000Z',
      lastSyncedModifiedTime: '2026-12-14T10:00:00.000Z',
    });
    const service2 = new GoogleDriveSyncService({
      storage: mem.adapter,
      fetchFn,
      nowFn: () => Date.parse('2026-12-14T11:07:00.000Z'),
      isOnlineFn: () => true,
    });
    service2.setAccessToken('valid-token', 3600);
    await service2.syncNow();
    const resolvedRemote = await service2.resolveConflict('use_remote');
    expect(resolvedRemote.status).toBe('synced');
    expect(mem.getLocal().fxTransactions[0].id).toBe('fx-remote-conflict');

    service.dispose();
    service2.dispose();
  });

  it('preserves pending local edits on 1-hour token expiry or 401 and sets needsReauth', async () => {
    const mem = createMemorySyncStorage({
      localData: makeBackup('unsynced-edit'),
      syncMeta: {
        folderId: 'folder-1',
        fileId: 'file-1',
        lastSyncedModifiedTime: '2026-12-14T10:00:00.000Z',
        lastSyncedAt: '2026-12-14T10:00:01.000Z',
        hasPendingLocalChanges: true,
        localUpdatedAt: '2026-12-14T10:50:00.000Z',
        lastError: null,
      },
    });

    const service = new GoogleDriveSyncService({
      storage: mem.adapter,
      fetchFn: async () => new Response('Unauthorized', { status: 401 }),
      nowFn: () => Date.parse('2026-12-14T11:00:00.000Z'),
      isOnlineFn: () => true,
    });
    service.setAccessToken('expired-on-server', 3600);

    const snap = await service.syncNow();
    expect(snap.status).toBe('pending');
    expect(snap.needsReauth).toBe(true);
    expect(snap.hasPendingLocalChanges).toBe(true);
    expect(mem.getLocal().fxTransactions[0].id).toBe('fx-unsynced-edit');

    // Without pending edits, missing token yields auth_required
    const memClean = createMemorySyncStorage();
    const cleanService = new GoogleDriveSyncService({
      storage: memClean.adapter,
      isOnlineFn: () => true,
    });
    const cleanSnap = await cleanService.syncNow();
    expect(cleanSnap.status).toBe('auth_required');
    expect(cleanSnap.needsReauth).toBe(true);

    service.dispose();
    cleanService.dispose();
  });

  it('debounces rapid local mutations into a single sync after 2000ms', async () => {
    vi.useFakeTimers();
    const mem = createMemorySyncStorage({
      syncMeta: {
        folderId: 'folder-1',
        fileId: 'file-1',
        lastSyncedModifiedTime: '2026-12-14T10:00:00.000Z',
        lastSyncedAt: '2026-12-14T10:00:01.000Z',
        hasPendingLocalChanges: false,
        localUpdatedAt: null,
        lastError: null,
      },
    });

    let patchCount = 0;
    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/drive/v3/files/file-1?fields=')) {
        return jsonRes({
          id: 'file-1',
          modifiedTime: '2026-12-14T10:00:00.000Z',
          trashed: false,
        });
      }
      if (url.includes('uploadType=media') && init?.method === 'PATCH') {
        patchCount += 1;
        return jsonRes({
          id: 'file-1',
          modifiedTime: '2026-12-14T10:02:00.000Z',
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const service = new GoogleDriveSyncService({
      storage: mem.adapter,
      fetchFn,
      isOnlineFn: () => true,
      debounceMs: AUTO_SYNC_DEBOUNCE_MS,
    });
    service.setAccessToken('valid-token', 3600);

    await service.markLocalChange(true);
    await vi.advanceTimersByTimeAsync(1000);
    await service.markLocalChange(true);
    await vi.advanceTimersByTimeAsync(1999);
    expect(patchCount).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(patchCount).toBe(1);
    expect(service.getSnapshot().status).toBe('synced');
    service.dispose();
  });
});

describe('marketData service', () => {
  it('fetches NBU current rates and historical rates with caching', async () => {
    const cache = createMemoryMarketCache();
    let nbuCalls = 0;
    let histCalls = 0;

    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('valcode=USD&date=20250407')) {
        histCalls += 1;
        return jsonRes([{ cc: 'USD', rate: 41.19 }]);
      }
      nbuCalls += 1;
      return jsonRes([
        { cc: 'USD', rate: 41.85, exchangedate: '14.12.2026' },
        { cc: 'EUR', rate: 44.92, exchangedate: '14.12.2026' },
      ]);
    };

    const nbu = await fetchNbuRates({
      cache: cache.adapter,
      fetchFn,
      nowFn: () => 1_000_000,
    });
    expect(nbu.usdUah).toBe(41.85);
    expect(nbu.eurUah).toBe(44.92);
    expect(nbuCalls).toBe(1);

    const hist1 = await fetchNbuHistoricalRate('USD', '2025-04-07', {
      cache: cache.adapter,
      fetchFn,
    });
    const hist2 = await fetchNbuHistoricalRate('USD', '2025-04-07', {
      cache: cache.adapter,
      fetchFn,
    });
    expect(hist1).toBe(41.19);
    expect(hist2).toBe(41.19);
    expect(histCalls).toBe(1);
  });

  it('enforces strict >= 15 min IndexedDB cache for Monobank API', async () => {
    const cache = createMemoryMarketCache();
    let nowMs = 10_000_000;
    let monoCalls = 0;

    const fetchFn: typeof fetch = async () => {
      monoCalls += 1;
      return jsonRes([
        {
          currencyCodeA: 840,
          currencyCodeB: 980,
          date: 1734170000,
          rateBuy: 41.7,
          rateSell: 42.1 + monoCalls * 0.1,
        },
        {
          currencyCodeA: 978,
          currencyCodeB: 980,
          date: 1734170000,
          rateBuy: 44.5,
          rateSell: 45.2,
        },
      ]);
    };

    const first = await fetchMonobankRates({
      cache: cache.adapter,
      fetchFn,
      nowFn: () => nowMs,
    });
    expect(monoCalls).toBe(1);
    expect(first.usdUah).toBeCloseTo(42.2, 6);

    // 14m 59s later -> MUST hit cache, 0 network calls
    nowMs += MONOBANK_CACHE_TTL_MS - 1000;
    const second = await fetchMonobankRates({
      cache: cache.adapter,
      fetchFn,
      nowFn: () => nowMs,
    });
    expect(monoCalls).toBe(1);
    expect(second.usdUah).toBeCloseTo(42.2, 6);

    // >= 15m later -> refreshes
    nowMs += 2000;
    const third = await fetchMonobankRates({
      cache: cache.adapter,
      fetchFn,
      nowFn: () => nowMs,
    });
    expect(monoCalls).toBe(2);
    expect(third.usdUah).toBeCloseTo(42.3, 6);
  });

  it('fetches Finnhub quotes when key set, falls back to /api/quote and cached/manual prices', async () => {
    const cache = createMemoryMarketCache();
    await cache.adapter.setStockCache({
      SCHD: {
        ticker: 'SCHD',
        priceUsd: 34.02,
        source: 'cache',
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
    });

    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('finnhub.io') && url.includes('symbol=NVDA')) {
        return jsonRes({ c: 132.5, pc: 130.0, dp: 1.92 });
      }
      if (url.includes('/api/quote?symbol=KO')) {
        return jsonRes({ ticker: 'KO', priceUsd: 95.1, previousCloseUsd: 94.0 });
      }
      return new Response('Not found', { status: 404 });
    };

    const nvda = await fetchStockQuote('nvda', {
      cache: cache.adapter,
      fetchFn,
      finnhubKey: 'demo-key',
    });
    expect(nvda?.source).toBe('finnhub');
    expect(nvda?.priceUsd).toBe(132.5);

    const quotes = await fetchStockQuotes(['KO', 'SCHD', 'AOK'], {
      cache: cache.adapter,
      fetchFn,
      manualPrices: { AOK: 39.86 },
    });

    expect(quotes.KO.source).toBe('yahoo_proxy');
    expect(quotes.KO.priceUsd).toBe(95.1);
    expect(quotes.SCHD.priceUsd).toBe(34.02);
    expect(quotes.AOK.source).toBe('manual');
    expect(quotes.AOK.priceUsd).toBe(39.86);
  });

  it('resolves effective FX rates across NBU, MONO, and MANUAL sources', () => {
    const cached: CachedFxRatesStore = {
      nbu: { usdUah: 41.5, eurUah: 44.5, exchangeDate: '14.12.2026', fetchedAt: 1 },
      mono: {
        usdUah: 42.1,
        eurUah: 45.2,
        usd: { rateBuy: 41.7, rateSell: 42.1, mid: 41.9, date: 1 },
        eur: { rateBuy: 44.6, rateSell: 45.2, mid: 44.9, date: 1 },
        fetchedAt: 1,
      },
    };

    expect(
      resolveEffectiveFxRates({ ...DEFAULT_APP_SETTINGS, activeFxSource: 'NBU' }, cached),
    ).toEqual({ usdUah: 41.5, eurUah: 44.5 });

    expect(
      resolveEffectiveFxRates({ ...DEFAULT_APP_SETTINGS, activeFxSource: 'MONO' }, cached),
    ).toEqual({ usdUah: 42.1, eurUah: 45.2 });

    expect(
      resolveEffectiveFxRates(
        {
          ...DEFAULT_APP_SETTINGS,
          activeFxSource: 'MANUAL',
          manualUsdRate: 45.39,
          manualEurRate: 48.9584,
        },
        cached,
      ),
    ).toEqual({ usdUah: 45.39, eurUah: 48.9584 });
  });
});

describe('Cloudflare Pages Function functions/api/quote.ts', () => {
  it('handles OPTIONS CORS preflight and rejects invalid symbol with 400', async () => {
    const optRes = await onRequestOptions();
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get('Access-Control-Allow-Origin')).toBe('*');

    const badRes = await onRequestGet({
      request: new Request('https://fincore.pages.dev/api/quote'),
    });
    expect(badRes.status).toBe(400);
  });

  it('proxies Yahoo Finance v8 chart JSON into normalized quote response', async () => {
    vi.stubGlobal('fetch', async () =>
      jsonRes({
        chart: {
          result: [
            {
              meta: {
                symbol: 'QQQM',
                currency: 'USD',
                regularMarketPrice: 263.72,
                chartPreviousClose: 260.0,
              },
            },
          ],
        },
      }),
    );

    const res = await onRequestGet({
      request: new Request('https://fincore.pages.dev/api/quote?symbol=qqqm'),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const body = (await res.json()) as {
      ticker: string;
      priceUsd: number;
      previousCloseUsd: number;
      source: string;
    };
    expect(body.ticker).toBe('QQQM');
    expect(body.priceUsd).toBe(263.72);
    expect(body.previousCloseUsd).toBe(260);
    expect(body.source).toBe('yahoo_proxy');
  });
});
