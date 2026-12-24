export interface CurrencyOption {
  code: string;
  name: string;
  symbol: string;
  locale: string;
  zeroDecimal?: boolean;
  localNote?: string;
}

export const TOURIST_CURRENCIES: CurrencyOption[] = [
  {
    code: 'INR',
    name: 'Indian Rupee',
    symbol: '₹',
    locale: 'en-IN',
    zeroDecimal: true,
    localNote: 'Local cash & UPI currency at workshops and homestays',
  },
  { code: 'USD', name: 'US Dollar', symbol: '$', locale: 'en-US' },
  { code: 'EUR', name: 'Euro', symbol: '€', locale: 'en-IE' },
  { code: 'GBP', name: 'British Pound', symbol: '£', locale: 'en-GB' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', locale: 'en-AU' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', locale: 'en-CA' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', locale: 'ja-JP', zeroDecimal: true },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', locale: 'en-SG' },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED ', locale: 'en-AE' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF ', locale: 'de-CH' },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM ', locale: 'en-MY' },
  { code: 'THB', name: 'Thai Baht', symbol: '฿', locale: 'th-TH' },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', locale: 'en-NZ' },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩', locale: 'ko-KR', zeroDecimal: true },
];

export type RatesSource = 'live' | 'cache' | 'baseline';

export interface CachedRatesSnapshot {
  version: number;
  base: string;
  rates: Record<string, number>;
  provider: string;
  updatedAtUtc: string;
  fetchedAtMs: number;
  savedAtMs: number;
  live: boolean;
}

export interface ExchangeRatesState {
  rates: Record<string, number>;
  provider: string;
  updatedAtUtc: string;
  fetchedAtMs: number;
  savedAtMs: number;
  live: boolean;
  source: RatesSource;
  isOnline: boolean;
  isStale: boolean;
  hasOfflineCopy: boolean;
  storageBackend: string;
  loading: boolean;
  error: string | null;
}

const DISPLAY_CURRENCY_KEY = 'sltb_display_currency';
const RATES_CACHE_KEY = 'sltb_fx_rates_cache_v1';
const RATES_CACHE_API_NAME = 'sltb-fx-cache-v1';
const RATES_CACHE_API_URL = '/api/currency/rates';
const RATES_CACHE_VERSION = 1;

export const CACHE_FRESH_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const CACHE_STALE_MAX_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const FETCH_TIMEOUT_MS = 6000;

const BASELINE_USD_RATES: Record<string, number> = {
  USD: 1,
  INR: 92.3,
  EUR: 0.9336,
  GBP: 0.7828,
  AUD: 1.5527,
  CAD: 1.4438,
  JPY: 161.19,
  SGD: 1.3017,
  AED: 3.6725,
  CHF: 0.8685,
  MYR: 4.1825,
  THB: 34.4,
  NZD: 1.8739,
  KRW: 1344.58,
};

function getIsOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

function isCacheApiAvailable(): boolean {
  return typeof window !== 'undefined' && 'caches' in window && typeof window.caches?.open === 'function';
}

function isValidSnapshot(value: unknown): value is CachedRatesSnapshot {
  if (!value || typeof value !== 'object') return false;
  const snap = value as Partial<CachedRatesSnapshot>;
  if (snap.version !== RATES_CACHE_VERSION) return false;
  if (!snap.rates || typeof snap.rates !== 'object') return false;
  const inr = (snap.rates as Record<string, unknown>).INR;
  return typeof inr === 'number' && Number.isFinite(inr) && inr > 0;
}

function sanitizeRatesMap(incoming: Record<string, number>): Record<string, number> {
  const clean: Record<string, number> = { ...BASELINE_USD_RATES };
  for (const [code, val] of Object.entries(incoming)) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      clean[code] = val;
    }
  }
  clean.USD = 1;
  return clean;
}

function readSnapshotFromLocalStorage(): CachedRatesSnapshot | null {
  try {
    const raw = localStorage.getItem(RATES_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidSnapshot(parsed)) return null;
    return {
      ...parsed,
      rates: sanitizeRatesMap(parsed.rates),
    };
  } catch {
    return null;
  }
}

function writeSnapshotToLocalStorage(snapshot: CachedRatesSnapshot): boolean {
  try {
    localStorage.setItem(RATES_CACHE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

async function readSnapshotFromCacheApi(): Promise<CachedRatesSnapshot | null> {
  if (!isCacheApiAvailable()) return null;
  try {
    const cache = await window.caches.open(RATES_CACHE_API_NAME);
    const match = await cache.match(RATES_CACHE_API_URL);
    if (!match) return null;
    const parsed: unknown = await match.json();
    if (!isValidSnapshot(parsed)) return null;
    return {
      ...parsed,
      rates: sanitizeRatesMap(parsed.rates),
    };
  } catch {
    return null;
  }
}

async function writeSnapshotToCacheApi(snapshot: CachedRatesSnapshot): Promise<boolean> {
  if (!isCacheApiAvailable()) return false;
  try {
    const cache = await window.caches.open(RATES_CACHE_API_NAME);
    const response = new Response(JSON.stringify(snapshot), {
      headers: {
        'Content-Type': 'application/json',
        'X-Offline-Saved-At': String(snapshot.savedAtMs),
      },
    });
    await cache.put(RATES_CACHE_API_URL, response);
    return true;
  } catch {
    return false;
  }
}

function computeStorageLabel(hasLocal: boolean, hasCacheApi: boolean): string {
  if (hasLocal && hasCacheApi) return 'localStorage + Cache API';
  if (hasLocal) return 'localStorage';
  if (hasCacheApi) return 'Cache API';
  return 'Built-in Baseline';
}

function loadSavedDisplayCurrency(): string {
  try {
    const saved = localStorage.getItem(DISPLAY_CURRENCY_KEY);
    if (saved && TOURIST_CURRENCIES.some((c) => c.code === saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'USD';
}

// Synchronously hydrate from localStorage so offline reloads convert immediately on first paint
const initialLocalSnapshot = readSnapshotFromLocalStorage();
const initialCacheAgeMs = initialLocalSnapshot ? Date.now() - initialLocalSnapshot.fetchedAtMs : Infinity;

export const currencyState: ExchangeRatesState = {
  rates: initialLocalSnapshot ? initialLocalSnapshot.rates : { ...BASELINE_USD_RATES },
  provider: initialLocalSnapshot ? initialLocalSnapshot.provider : 'Built-in Reference Rates',
  updatedAtUtc: initialLocalSnapshot ? initialLocalSnapshot.updatedAtUtc : '',
  fetchedAtMs: initialLocalSnapshot ? initialLocalSnapshot.fetchedAtMs : 0,
  savedAtMs: initialLocalSnapshot ? initialLocalSnapshot.savedAtMs : 0,
  live: false,
  source: initialLocalSnapshot ? 'cache' : 'baseline',
  isOnline: getIsOnline(),
  isStale: initialLocalSnapshot ? initialCacheAgeMs > CACHE_STALE_MAX_MS : true,
  hasOfflineCopy: Boolean(initialLocalSnapshot),
  storageBackend: initialLocalSnapshot
    ? computeStorageLabel(true, isCacheApiAvailable())
    : 'Built-in Baseline',
  loading: false,
  error: null,
};

let portalDisplayCurrency = loadSavedDisplayCurrency();
let offlineListenersInitialized = false;

function applySnapshotToState(snapshot: CachedRatesSnapshot, source: RatesSource, hasCacheApi: boolean) {
  const ageMs = Date.now() - snapshot.fetchedAtMs;
  currencyState.rates = sanitizeRatesMap(snapshot.rates);
  currencyState.provider = snapshot.provider;
  currencyState.updatedAtUtc = snapshot.updatedAtUtc;
  currencyState.fetchedAtMs = snapshot.fetchedAtMs;
  currencyState.savedAtMs = snapshot.savedAtMs;
  currencyState.live = source === 'live' && snapshot.live;
  currencyState.source = source;
  currencyState.isStale = ageMs > CACHE_STALE_MAX_MS;
  currencyState.hasOfflineCopy = source !== 'baseline';
  currencyState.storageBackend = computeStorageLabel(source !== 'baseline', hasCacheApi);
}

async function persistSnapshot(snapshot: CachedRatesSnapshot): Promise<string> {
  const localOk = writeSnapshotToLocalStorage(snapshot);
  const cacheApiOk = await writeSnapshotToCacheApi(snapshot);
  currencyState.hasOfflineCopy = localOk || cacheApiOk;
  currencyState.savedAtMs = snapshot.savedAtMs;
  currencyState.storageBackend = computeStorageLabel(localOk, cacheApiOk);
  return currencyState.storageBackend;
}

export function getPortalDisplayCurrency(): string {
  return portalDisplayCurrency;
}

export function setPortalDisplayCurrency(code: string) {
  if (!TOURIST_CURRENCIES.some((c) => c.code === code)) return;
  portalDisplayCurrency = code;
  try {
    localStorage.setItem(DISPLAY_CURRENCY_KEY, code);
  } catch {
    // ignore storage errors
  }
}

export function getCurrencyMeta(code: string): CurrencyOption {
  return (
    TOURIST_CURRENCIES.find((c) => c.code === code) || {
      code,
      name: code,
      symbol: `${code} `,
      locale: 'en-US',
    }
  );
}

export function getExchangeRateRatio(fromCode: string, toCode: string): number {
  const fromRate = currencyState.rates[fromCode] || 1;
  const toRate = currencyState.rates[toCode] || 1;
  if (fromRate <= 0) return 1;
  return toRate / fromRate;
}

export function convertCurrency(amount: number, fromCode: string, toCode: string): number {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return numeric * getExchangeRateRatio(fromCode, toCode);
}

export function formatCurrencyCode(amount: number, code: string, maxDecimals?: number): string {
  const meta = getCurrencyMeta(code);
  const val = Number(amount) || 0;
  const decimals =
    maxDecimals !== undefined ? maxDecimals : meta.zeroDecimal || val >= 1000 ? 0 : 2;
  try {
    return new Intl.NumberFormat(meta.locale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: decimals === 0 ? 0 : Math.min(2, decimals),
      maximumFractionDigits: decimals,
    }).format(val);
  } catch {
    return `${meta.symbol}${val.toFixed(decimals)}`;
  }
}

export function formatCacheAge(timestampMs: number): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return 'Not cached yet';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 48) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function getOfflineCachedCurrencyCount(): number {
  return Object.keys(currencyState.rates).length;
}

export async function saveRatesSnapshotOffline(): Promise<{ ok: boolean; storage: string }> {
  const snapshot: CachedRatesSnapshot = {
    version: RATES_CACHE_VERSION,
    base: 'USD',
    rates: sanitizeRatesMap(currencyState.rates),
    provider: currencyState.provider || 'Saved Local Snapshot',
    updatedAtUtc: currencyState.updatedAtUtc || new Date().toUTCString(),
    fetchedAtMs: currencyState.fetchedAtMs || Date.now(),
    savedAtMs: Date.now(),
    live: currencyState.live,
  };
  const storage = await persistSnapshot(snapshot);
  if (currencyState.source === 'baseline') {
    currencyState.source = 'cache';
    currencyState.isStale = false;
  }
  return {
    ok: currencyState.hasOfflineCopy,
    storage,
  };
}

export async function clearOfflineRatesCache(): Promise<void> {
  try {
    localStorage.removeItem(RATES_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
  if (isCacheApiAvailable()) {
    try {
      await window.caches.delete(RATES_CACHE_API_NAME);
    } catch {
      // ignore cache API errors
    }
  }
  currencyState.hasOfflineCopy = false;
  currencyState.savedAtMs = 0;
  currencyState.storageBackend = 'Built-in Baseline';
  if (!getIsOnline()) {
    currencyState.rates = { ...BASELINE_USD_RATES };
    currencyState.provider = 'Built-in Reference Rates';
    currencyState.updatedAtUtc = '';
    currencyState.fetchedAtMs = 0;
    currencyState.live = false;
    currencyState.source = 'baseline';
    currencyState.isStale = true;
    currencyState.error = 'Offline — cache cleared, showing built-in reference rates.';
    return;
  }
  await loadLiveExchangeRates(true);
}

async function hydrateBestCacheSnapshot(): Promise<CachedRatesSnapshot | null> {
  const localSnap = readSnapshotFromLocalStorage();
  if (localSnap) {
    applySnapshotToState(localSnap, 'cache', isCacheApiAvailable());
    return localSnap;
  }
  const cacheApiSnap = await readSnapshotFromCacheApi();
  if (cacheApiSnap) {
    writeSnapshotToLocalStorage(cacheApiSnap);
    applySnapshotToState(cacheApiSnap, 'cache', true);
    return cacheApiSnap;
  }
  return null;
}

export async function loadLiveExchangeRates(forceRefresh = false): Promise<ExchangeRatesState> {
  if (currencyState.loading && !forceRefresh) {
    return currencyState;
  }

  currencyState.isOnline = getIsOnline();
  const cached = await hydrateBestCacheSnapshot();

  // Offline path: skip network call completely and rely on cached/baseline rates
  if (!currencyState.isOnline) {
    currencyState.loading = false;
    currencyState.live = false;
    currencyState.error = cached
      ? null
      : 'No internet connection and no saved rates found. Using built-in reference rates.';
    if (!cached) {
      currencyState.source = 'baseline';
      currencyState.isStale = true;
    }
    return currencyState;
  }

  // Fresh cache hit: avoid redundant network calls on reload unless explicitly refreshed
  const isFresh =
    cached !== null &&
    cached.live &&
    Date.now() - cached.fetchedAtMs < CACHE_FRESH_TTL_MS;

  if (!forceRefresh && isFresh) {
    currencyState.loading = false;
    currencyState.error = null;
    currencyState.live = true;
    currencyState.source = 'cache';
    return currencyState;
  }

  currencyState.loading = true;
  currencyState.error = null;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(`/api/currency/rates${forceRefresh ? '?refresh=1' : ''}`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`Exchange rate server returned ${res.status}`);
    }
    const data = (await res.json()) as {
      rates?: Record<string, number>;
      provider?: string;
      updatedAtUtc?: string;
      fetchedAtMs?: number;
      live?: boolean;
    };
    if (data.rates && typeof data.rates.INR === 'number') {
      const serverIsLive = Boolean(data.live);
      const shouldPreserveBrowserCache = !serverIsLive && cached !== null && cached.live;

      if (shouldPreserveBrowserCache && cached) {
        // Keep the browser's last live snapshot instead of overwriting it with server fallback
        applySnapshotToState(cached, 'cache', isCacheApiAvailable());
        currencyState.live = false;
        currencyState.error =
          'Live feed temporarily unavailable. Using your last saved live exchange rates.';
      } else {
        const now = Date.now();
        const snapshot: CachedRatesSnapshot = {
          version: RATES_CACHE_VERSION,
          base: 'USD',
          rates: sanitizeRatesMap(data.rates),
          provider: data.provider || (serverIsLive ? 'Live FX Feed' : 'Offline Reference Rates'),
          updatedAtUtc: data.updatedAtUtc || new Date().toUTCString(),
          fetchedAtMs: data.fetchedAtMs || now,
          savedAtMs: now,
          live: serverIsLive,
        };
        const storage = await persistSnapshot(snapshot);
        applySnapshotToState(
          snapshot,
          serverIsLive ? 'live' : cached ? 'cache' : 'baseline',
          storage.includes('Cache API')
        );
      }
    }
  } catch (err) {
    currencyState.isOnline = getIsOnline();
    currencyState.live = false;
    if (cached) {
      applySnapshotToState(cached, 'cache', isCacheApiAvailable());
      currencyState.error = currencyState.isOnline
        ? 'Could not reach rate server. Showing your saved offline exchange rates.'
        : null;
    } else {
      currencyState.source = 'baseline';
      currencyState.error = err instanceof Error ? err.message : 'Unable to refresh exchange rates.';
    }
  } finally {
    window.clearTimeout(timeoutId);
    currencyState.loading = false;
  }

  return currencyState;
}

export function initCurrencyOfflineSync(onStateChange: () => void) {
  if (offlineListenersInitialized || typeof window === 'undefined') return;
  offlineListenersInitialized = true;

  window.addEventListener('online', () => {
    currencyState.isOnline = true;
    currencyState.error = null;
    onStateChange();
    void loadLiveExchangeRates(false).then(() => onStateChange());
  });

  window.addEventListener('offline', () => {
    currencyState.isOnline = false;
    currencyState.live = false;
    if (currencyState.hasOfflineCopy) {
      currencyState.source = 'cache';
      currencyState.error = null;
    }
    onStateChange();
  });
}
