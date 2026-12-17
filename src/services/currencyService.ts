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

export interface ExchangeRatesState {
  rates: Record<string, number>;
  provider: string;
  updatedAtUtc: string;
  fetchedAtMs: number;
  live: boolean;
  loading: boolean;
  error: string | null;
}

const DISPLAY_CURRENCY_KEY = 'sltb_display_currency';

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

export const currencyState: ExchangeRatesState = {
  rates: {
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
  },
  provider: 'Loading live market rates...',
  updatedAtUtc: '',
  fetchedAtMs: 0,
  live: false,
  loading: false,
  error: null,
};

let portalDisplayCurrency = loadSavedDisplayCurrency();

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

export async function loadLiveExchangeRates(forceRefresh = false): Promise<ExchangeRatesState> {
  if (currencyState.loading && !forceRefresh) {
    return currencyState;
  }
  currencyState.loading = true;
  currencyState.error = null;
  try {
    const res = await fetch(`/api/currency/rates${forceRefresh ? '?refresh=1' : ''}`);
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
      currencyState.rates = { ...currencyState.rates, ...data.rates, USD: 1 };
      currencyState.provider = data.provider || 'Live FX Feed';
      currencyState.updatedAtUtc = data.updatedAtUtc || new Date().toUTCString();
      currencyState.fetchedAtMs = data.fetchedAtMs || Date.now();
      currencyState.live = Boolean(data.live);
    }
  } catch (err) {
    currencyState.error = err instanceof Error ? err.message : 'Unable to refresh exchange rates.';
  } finally {
    currencyState.loading = false;
  }
  return currencyState;
}
