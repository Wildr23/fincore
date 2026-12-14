import {
  db,
  getMetaValue,
  META_KEYS,
  setMetaValue,
  type FinCoreDB,
} from '../db/database';
import type { AppSettings, FxRates } from '../types/finance';

export const NBU_CURRENT_URL =
  'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json';
export const NBU_HISTORICAL_BASE_URL =
  'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange';
export const MONOBANK_CURRENCY_URL = 'https://api.monobank.ua/bank/currency';
export const FINNHUB_QUOTE_URL = 'https://finnhub.io/api/v1/quote';
export const CF_QUOTE_PROXY_URL = '/api/quote';

export const MONOBANK_CACHE_TTL_MS = 15 * 60 * 1000;
export const NBU_CACHE_TTL_MS = 15 * 60 * 1000;

const ISO_UAH = 980;
const ISO_USD = 840;
const ISO_EUR = 978;

export interface NbuFxCache {
  usdUah: number;
  eurUah: number;
  exchangeDate: string;
  fetchedAt: number;
}

export interface MonobankPairRate {
  rateBuy: number;
  rateSell: number;
  rateCross?: number;
  mid: number;
  date: number;
}

export interface MonobankFxCache {
  usdUah: number;
  eurUah: number;
  usd: MonobankPairRate;
  eur: MonobankPairRate;
  fetchedAt: number;
}

export interface CachedFxRatesStore {
  nbu?: NbuFxCache;
  mono?: MonobankFxCache;
  privat?: {
    usdUah: number;
    eurUah: number;
    fetchedAt: number;
  };
  historical?: Record<string, number>;
}

export type StockPriceSource = 'finnhub' | 'yahoo_proxy' | 'manual' | 'cache';

export interface StockQuoteEntry {
  ticker: string;
  priceUsd: number;
  previousCloseUsd?: number;
  changePct?: number;
  source: StockPriceSource;
  updatedAt: string;
}

export type CachedStockPricesMap = Record<string, StockQuoteEntry>;

export interface MarketCacheAdapter {
  getFxCache(): Promise<CachedFxRatesStore | undefined>;
  setFxCache(cache: CachedFxRatesStore): Promise<void>;
  getStockCache(): Promise<Record<string, StockQuoteEntry | number> | undefined>;
  setStockCache(cache: CachedStockPricesMap): Promise<void>;
}

export interface MarketRequestOptions {
  fetchFn?: typeof globalThis.fetch;
  nowFn?: () => number;
  database?: FinCoreDB;
  cache?: MarketCacheAdapter;
}

export interface StockQuoteOptions extends MarketRequestOptions {
  finnhubKey?: string;
  proxyUrl?: string;
  useProxyFallback?: boolean;
  manualPrices?: Record<string, number>;
}

interface NbuApiRow {
  cc?: string;
  rate?: number;
  exchangedate?: string;
}

interface MonobankApiRow {
  currencyCodeA: number;
  currencyCodeB: number;
  date: number;
  rateBuy?: number;
  rateSell?: number;
  rateCross?: number;
}

interface FinnhubQuoteResponse {
  c?: number;
  pc?: number;
  dp?: number;
}

interface ProxyQuoteResponse {
  ticker?: string;
  priceUsd?: number;
  previousCloseUsd?: number;
  changePct?: number;
  updatedAt?: string;
}

export function createDexieMarketCache(
  database: FinCoreDB = db,
): MarketCacheAdapter {
  return {
    getFxCache: () =>
      getMetaValue<CachedFxRatesStore>(META_KEYS.CACHED_FX_RATES, database),
    setFxCache: (cache) =>
      setMetaValue(META_KEYS.CACHED_FX_RATES, cache, database),
    getStockCache: () =>
      getMetaValue<Record<string, StockQuoteEntry | number>>(
        META_KEYS.CACHED_STOCK_PRICES,
        database,
      ),
    setStockCache: (cache) =>
      setMetaValue(META_KEYS.CACHED_STOCK_PRICES, cache, database),
  };
}

function getCacheAdapter(options?: MarketRequestOptions): MarketCacheAdapter {
  if (options?.cache) {
    return options.cache;
  }
  return createDexieMarketCache(options?.database ?? db);
}

export function normalizeCachedStockPrices(
  raw?: Record<string, StockQuoteEntry | number>,
): CachedStockPricesMap {
  const result: CachedStockPricesMap = {};
  if (!raw || typeof raw !== 'object') {
    return result;
  }

  for (const [rawTicker, entry] of Object.entries(raw)) {
    const ticker = rawTicker.trim().toUpperCase();
    if (!ticker) {
      continue;
    }

    if (typeof entry === 'number') {
      if (Number.isFinite(entry) && entry > 0) {
        result[ticker] = {
          ticker,
          priceUsd: entry,
          source: 'cache',
          updatedAt: new Date(0).toISOString(),
        };
      }
      continue;
    }

    if (
      entry &&
      typeof entry === 'object' &&
      typeof entry.priceUsd === 'number' &&
      Number.isFinite(entry.priceUsd) &&
      entry.priceUsd > 0
    ) {
      result[ticker] = {
        ...entry,
        ticker,
      };
    }
  }

  return result;
}

export function extractPriceNumberMap(
  quotes: CachedStockPricesMap,
): Record<string, number> {
  const prices: Record<string, number> = {};
  for (const [ticker, entry] of Object.entries(quotes)) {
    if (Number.isFinite(entry.priceUsd) && entry.priceUsd > 0) {
      prices[ticker] = entry.priceUsd;
    }
  }
  return prices;
}

export function formatIsoDateToNbuParam(isoDate: string): string {
  const cleaned = isoDate.trim().replace(/-/g, '');
  if (!/^\d{8}$/.test(cleaned)) {
    throw new Error(`Invalid date for NBU API: "${isoDate}". Expected YYYY-MM-DD.`);
  }
  return cleaned;
}

function normalizeIsoDateKey(isoDate: string): string {
  const yyyymmdd = formatIsoDateToNbuParam(isoDate);
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

export async function fetchNbuRates(
  options: MarketRequestOptions & { forceRefresh?: boolean } = {},
): Promise<NbuFxCache> {
  const fetchFn = options.fetchFn ?? ((...args) => globalThis.fetch(...args));
  const nowFn = options.nowFn ?? (() => Date.now());
  const cache = getCacheAdapter(options);
  const existingStore = (await cache.getFxCache()) ?? {};
  const now = nowFn();

  if (
    !options.forceRefresh &&
    existingStore.nbu &&
    now - existingStore.nbu.fetchedAt < NBU_CACHE_TTL_MS
  ) {
    return existingStore.nbu;
  }

  try {
    const res = await fetchFn(NBU_CURRENT_URL);
    if (!res.ok) {
      throw new Error(`NBU API returned HTTP ${res.status}`);
    }
    const rows = (await res.json()) as NbuApiRow[];
    const usdRow = rows.find((r) => r.cc === 'USD');
    const eurRow = rows.find((r) => r.cc === 'EUR');

    if (
      !usdRow ||
      typeof usdRow.rate !== 'number' ||
      !Number.isFinite(usdRow.rate) ||
      usdRow.rate <= 0 ||
      !eurRow ||
      typeof eurRow.rate !== 'number' ||
      !Number.isFinite(eurRow.rate) ||
      eurRow.rate <= 0
    ) {
      throw new Error('NBU API response is missing USD or EUR rate.');
    }

    const nbu: NbuFxCache = {
      usdUah: usdRow.rate,
      eurUah: eurRow.rate,
      exchangeDate: usdRow.exchangedate ?? eurRow.exchangedate ?? '',
      fetchedAt: now,
    };

    await cache.setFxCache({
      ...existingStore,
      nbu,
    });

    return nbu;
  } catch (err) {
    if (existingStore.nbu) {
      return existingStore.nbu;
    }
    throw err;
  }
}

export async function fetchNbuHistoricalRate(
  currency: 'USD' | 'EUR',
  isoDate: string,
  options: MarketRequestOptions = {},
): Promise<number> {
  const fetchFn = options.fetchFn ?? ((...args) => globalThis.fetch(...args));
  const cache = getCacheAdapter(options);
  const yyyymmdd = formatIsoDateToNbuParam(isoDate);
  const normalizedDate = normalizeIsoDateKey(isoDate);
  const cacheKey = `${currency}_${normalizedDate}`;

  const existingStore = (await cache.getFxCache()) ?? {};
  const cachedRate = existingStore.historical?.[cacheKey];
  if (typeof cachedRate === 'number' && Number.isFinite(cachedRate) && cachedRate > 0) {
    return cachedRate;
  }

  const url = `${NBU_HISTORICAL_BASE_URL}?valcode=${currency}&date=${yyyymmdd}&json`;
  const res = await fetchFn(url);
  if (!res.ok) {
    throw new Error(`NBU historical API returned HTTP ${res.status}`);
  }

  const rows = (await res.json()) as NbuApiRow[];
  const rate = rows.find((r) => r.cc === currency)?.rate ?? rows[0]?.rate;

  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    throw new Error(`NBU historical rate unavailable for ${currency} on ${normalizedDate}.`);
  }

  await cache.setFxCache({
    ...existingStore,
    historical: {
      ...(existingStore.historical ?? {}),
      [cacheKey]: rate,
    },
  });

  return rate;
}

function parseMonobankPair(row: MonobankApiRow | undefined, code: 'USD' | 'EUR'): MonobankPairRate {
  if (!row) {
    throw new Error(`Monobank API response is missing ${code}/UAH pair.`);
  }
  const rateBuy = Number(row.rateBuy ?? row.rateCross ?? 0);
  const rateSell = Number(row.rateSell ?? row.rateCross ?? 0);
  const mid =
    rateBuy > 0 && rateSell > 0
      ? (rateBuy + rateSell) / 2
      : Number(row.rateCross ?? (rateSell || rateBuy));

  if (!Number.isFinite(mid) || mid <= 0) {
    throw new Error(`Monobank API returned invalid ${code}/UAH rate.`);
  }

  return {
    rateBuy,
    rateSell,
    rateCross: row.rateCross,
    mid,
    date: row.date,
  };
}

let monoInFlight: Promise<MonobankFxCache> | null = null;

export async function fetchMonobankRates(
  options: MarketRequestOptions = {},
): Promise<MonobankFxCache> {
  const fetchFn = options.fetchFn ?? ((...args) => globalThis.fetch(...args));
  const nowFn = options.nowFn ?? (() => Date.now());
  const cache = getCacheAdapter(options);
  const existingStore = (await cache.getFxCache()) ?? {};
  const now = nowFn();

  // Strict >= 15 min IndexedDB cache guard to respect Monobank public rate limits.
  if (
    existingStore.mono &&
    now - existingStore.mono.fetchedAt < MONOBANK_CACHE_TTL_MS
  ) {
    return existingStore.mono;
  }

  if (!options.cache && !options.database && !options.fetchFn && monoInFlight) {
    return monoInFlight;
  }

  const runFetch = async (): Promise<MonobankFxCache> => {
    try {
      const res = await fetchFn(MONOBANK_CURRENCY_URL);
      if (!res.ok) {
        throw new Error(`Monobank API returned HTTP ${res.status}`);
      }
      const rows = (await res.json()) as MonobankApiRow[];
      const usdRow = rows.find(
        (r) => r.currencyCodeA === ISO_USD && r.currencyCodeB === ISO_UAH,
      );
      const eurRow = rows.find(
        (r) => r.currencyCodeA === ISO_EUR && r.currencyCodeB === ISO_UAH,
      );

      const usd = parseMonobankPair(usdRow, 'USD');
      const eur = parseMonobankPair(eurRow, 'EUR');

      const mono: MonobankFxCache = {
        usdUah: usd.rateSell || usd.rateCross || usd.rateBuy,
        eurUah: eur.rateSell || eur.rateCross || eur.rateBuy,
        usd,
        eur,
        fetchedAt: now,
      };

      const latestStore = (await cache.getFxCache()) ?? {};
      await cache.setFxCache({
        ...latestStore,
        mono,
      });

      return mono;
    } catch (err) {
      if (existingStore.mono) {
        return existingStore.mono;
      }
      throw err;
    }
  };

  if (!options.cache && !options.database && !options.fetchFn) {
    monoInFlight = runFetch();
    try {
      return await monoInFlight;
    } finally {
      monoInFlight = null;
    }
  }

  return runFetch();
}

async function tryFetchFinnhubQuote(
  symbol: string,
  apiKey: string,
  fetchFn: typeof globalThis.fetch,
  nowIso: string,
): Promise<StockQuoteEntry | null> {
  try {
    const url = `${FINNHUB_QUOTE_URL}?symbol=${encodeURIComponent(symbol)}&token=${encodeURIComponent(apiKey)}`;
    const res = await fetchFn(url);
    if (!res.ok) {
      return null;
    }
    const json = (await res.json()) as FinnhubQuoteResponse;
    if (typeof json.c !== 'number' || !Number.isFinite(json.c) || json.c <= 0) {
      return null;
    }

    return {
      ticker: symbol,
      priceUsd: json.c,
      previousCloseUsd:
        typeof json.pc === 'number' && Number.isFinite(json.pc) ? json.pc : undefined,
      changePct:
        typeof json.dp === 'number' && Number.isFinite(json.dp) ? json.dp : undefined,
      source: 'finnhub',
      updatedAt: nowIso,
    };
  } catch {
    return null;
  }
}

async function tryFetchProxyQuote(
  symbol: string,
  proxyUrl: string,
  fetchFn: typeof globalThis.fetch,
  nowIso: string,
): Promise<StockQuoteEntry | null> {
  try {
    const separator = proxyUrl.includes('?') ? '&' : '?';
    const url = `${proxyUrl}${separator}symbol=${encodeURIComponent(symbol)}`;
    const res = await fetchFn(url);
    if (!res.ok) {
      return null;
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json') && !contentType.includes('json')) {
      return null;
    }
    const json = (await res.json()) as ProxyQuoteResponse;
    if (
      typeof json.priceUsd !== 'number' ||
      !Number.isFinite(json.priceUsd) ||
      json.priceUsd <= 0
    ) {
      return null;
    }

    return {
      ticker: symbol,
      priceUsd: json.priceUsd,
      previousCloseUsd:
        typeof json.previousCloseUsd === 'number' &&
        Number.isFinite(json.previousCloseUsd)
          ? json.previousCloseUsd
          : undefined,
      changePct:
        typeof json.changePct === 'number' && Number.isFinite(json.changePct)
          ? json.changePct
          : undefined,
      source: 'yahoo_proxy',
      updatedAt: json.updatedAt ?? nowIso,
    };
  } catch {
    return null;
  }
}

async function resolveSingleStockQuote(
  symbol: string,
  existingMap: CachedStockPricesMap,
  options: StockQuoteOptions,
): Promise<{ quote: StockQuoteEntry | null; updatedCache: boolean }> {
  const fetchFn = options.fetchFn ?? ((...args) => globalThis.fetch(...args));
  const nowFn = options.nowFn ?? (() => Date.now());
  const nowIso = new Date(nowFn()).toISOString();
  const finnhubKey = options.finnhubKey?.trim() ?? '';

  if (finnhubKey) {
    const finnhubQuote = await tryFetchFinnhubQuote(
      symbol,
      finnhubKey,
      fetchFn,
      nowIso,
    );
    if (finnhubQuote) {
      return { quote: finnhubQuote, updatedCache: true };
    }
  }

  if (options.useProxyFallback !== false) {
    const proxyQuote = await tryFetchProxyQuote(
      symbol,
      options.proxyUrl ?? CF_QUOTE_PROXY_URL,
      fetchFn,
      nowIso,
    );
    if (proxyQuote) {
      return { quote: proxyQuote, updatedCache: true };
    }
  }

  const cached = existingMap[symbol];
  if (cached && cached.priceUsd > 0) {
    return { quote: cached, updatedCache: false };
  }

  const manualPrice = options.manualPrices?.[symbol];
  if (
    typeof manualPrice === 'number' &&
    Number.isFinite(manualPrice) &&
    manualPrice > 0
  ) {
    return {
      quote: {
        ticker: symbol,
        priceUsd: manualPrice,
        source: 'manual',
        updatedAt: nowIso,
      },
      updatedCache: true,
    };
  }

  return { quote: null, updatedCache: false };
}

export async function fetchStockQuote(
  ticker: string,
  options: StockQuoteOptions = {},
): Promise<StockQuoteEntry | null> {
  const symbol = ticker.trim().toUpperCase();
  if (!symbol) {
    return null;
  }

  const cache = getCacheAdapter(options);
  const existingMap = normalizeCachedStockPrices(await cache.getStockCache());
  const { quote, updatedCache } = await resolveSingleStockQuote(
    symbol,
    existingMap,
    options,
  );

  if (quote && updatedCache) {
    await cache.setStockCache({
      ...existingMap,
      [symbol]: quote,
    });
  }

  return quote;
}

export async function fetchStockQuotes(
  tickers: string[],
  options: StockQuoteOptions = {},
): Promise<CachedStockPricesMap> {
  const uniqueTickers = Array.from(
    new Set(
      tickers
        .map((t) => t.trim().toUpperCase())
        .filter((t) => t.length > 0),
    ),
  );

  const cache = getCacheAdapter(options);
  const existingMap = normalizeCachedStockPrices(await cache.getStockCache());

  if (uniqueTickers.length === 0) {
    return existingMap;
  }

  const results = await Promise.all(
    uniqueTickers.map((symbol) =>
      resolveSingleStockQuote(symbol, existingMap, options),
    ),
  );

  const nextMap: CachedStockPricesMap = { ...existingMap };
  let hasChanges = false;

  for (const res of results) {
    if (res.quote && res.updatedCache) {
      nextMap[res.quote.ticker] = res.quote;
      hasChanges = true;
    }
  }

  if (hasChanges) {
    await cache.setStockCache(nextMap);
  }

  return nextMap;
}

export async function setManualStockPrice(
  ticker: string,
  priceUsd: number,
  options: {
    database?: FinCoreDB;
    cache?: MarketCacheAdapter;
    nowFn?: () => number;
  } = {},
): Promise<StockQuoteEntry> {
  const symbol = ticker.trim().toUpperCase();
  if (!symbol) {
    throw new Error('Ticker is required.');
  }
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
    throw new Error('Manual stock price must be a positive number.');
  }

  const nowFn = options.nowFn ?? (() => Date.now());
  const cache = getCacheAdapter(options);
  const existingMap = normalizeCachedStockPrices(await cache.getStockCache());

  const entry: StockQuoteEntry = {
    ticker: symbol,
    priceUsd,
    source: 'manual',
    updatedAt: new Date(nowFn()).toISOString(),
  };

  await cache.setStockCache({
    ...existingMap,
    [symbol]: entry,
  });

  return entry;
}

export function resolveEffectiveFxRates(
  settings: AppSettings,
  cachedFx?: CachedFxRatesStore,
): FxRates {
  const manual: FxRates = {
    usdUah: settings.manualUsdRate,
    eurUah: settings.manualEurRate,
  };
  const nbu = cachedFx?.nbu
    ? { usdUah: cachedFx.nbu.usdUah, eurUah: cachedFx.nbu.eurUah }
    : undefined;
  const mono = cachedFx?.mono
    ? { usdUah: cachedFx.mono.usdUah, eurUah: cachedFx.mono.eurUah }
    : undefined;
  const privat = cachedFx?.privat
    ? { usdUah: cachedFx.privat.usdUah, eurUah: cachedFx.privat.eurUah }
    : undefined;

  const source = String(settings.activeFxSource ?? 'NBU').toUpperCase();
  switch (source) {
    case 'NBU':
      return nbu ?? mono ?? manual;
    case 'MONO':
      return mono ?? nbu ?? manual;
    case 'PRIVAT':
      return privat ?? nbu ?? manual;
    case 'MANUAL':
    default:
      return manual;
  }
}
