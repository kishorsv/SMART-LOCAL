import {
  clearOfflineRatesCache,
  convertCurrency,
  currencyState,
  formatCacheAge,
  formatCurrencyCode,
  getCurrencyMeta,
  getExchangeRateRatio,
  getOfflineCachedCurrencyCount,
  getPortalDisplayCurrency,
  loadLiveExchangeRates,
  saveRatesSnapshotOffline,
  setPortalDisplayCurrency,
  TOURIST_CURRENCIES,
} from '../services/currencyService.ts';
import { appState, notifyStore } from '../state/store.ts';
import { escapeHtml, showToast } from '../utils/ui.ts';

interface ConverterDraftState {
  amount: number;
  fromCode: string;
  toCode: string;
  selectedHomestayId: string;
  nights: number;
  selectedExperienceId: string;
  participants: number;
  marketExtrasInr: number;
}

const converterDraft: ConverterDraftState = {
  amount: 2500,
  fromCode: 'INR',
  toCode: 'USD',
  selectedHomestayId: '',
  nights: 2,
  selectedExperienceId: '',
  participants: 2,
  marketExtrasInr: 1500,
};

export function prefillCurrencyConverterFromUsd(usdAmount: number, targetCurrency = 'INR') {
  const from = 'USD';
  const to = targetCurrency;
  converterDraft.fromCode = from;
  converterDraft.toCode = to;
  converterDraft.amount = Math.max(1, Math.round(usdAmount * 100) / 100);
}

export function renderPortalCurrencyBar(contextLabel = 'Homestays & Artisan Workshops'): string {
  const activeCode = getPortalDisplayCurrency();
  const inrPerUsd = getExchangeRateRatio('USD', 'INR');
  const activePerUsd = getExchangeRateRatio('USD', activeCode);
  const offlineLabel = !currencyState.isOnline
    ? currencyState.hasOfflineCopy
      ? `Offline · Cached ${formatCacheAge(currencyState.savedAtMs || currencyState.fetchedAtMs)}`
      : 'Offline · Reference rates'
    : currencyState.hasOfflineCopy
      ? `Offline ready · ${formatCacheAge(currencyState.savedAtMs || currencyState.fetchedAtMs)}`
      : 'Live rates';

  return `
    <div class="mt-6 bg-white rounded-2xl border border-stone-200 px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
      <div class="flex flex-wrap items-center gap-3 text-xs text-stone-600">
        <span class="font-semibold text-[#1A241E]">Display Currency</span>
        <span aria-hidden="true" class="text-stone-300">·</span>
        <span>${escapeHtml(contextLabel)}</span>
        <span aria-hidden="true" class="text-stone-300">·</span>
        <span class="font-mono tabular-nums text-[#1E5631] font-medium">
          1 USD = ₹${inrPerUsd.toFixed(2)} INR${activeCode !== 'USD' && activeCode !== 'INR' ? ` · 1 USD = ${activePerUsd.toFixed(2)} ${escapeHtml(activeCode)}` : ''}
        </span>
        <span aria-hidden="true" class="text-stone-300">·</span>
        <span class="${!currencyState.isOnline ? 'text-amber-800 font-medium' : 'text-stone-500'}">
          ${escapeHtml(offlineLabel)}
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-2.5">
        <label for="portal-currency-select" class="sr-only">Select display currency</label>
        <select
          id="portal-currency-select"
          class="px-3 py-2 rounded-xl border border-stone-300 bg-[#F8FAF7] text-xs font-semibold text-[#1A241E]"
        >
          ${TOURIST_CURRENCIES.map(
            (c) =>
              `<option value="${escapeHtml(c.code)}" ${c.code === activeCode ? 'selected' : ''}>${escapeHtml(c.code)} — ${escapeHtml(c.name)}</option>`
          ).join('')}
        </select>
        <button
          type="button"
          data-open-currency-tool
          class="px-3.5 py-2 rounded-xl border border-[#1E5631] text-[#1E5631] hover:bg-emerald-50 text-xs font-semibold transition-colors whitespace-nowrap"
        >
          Currency Converter &rarr;
        </button>
      </div>
    </div>
  `;
}

export function renderCurrencyConverterWidget(): string {
  const homes = appState.homestays;
  const exps = appState.experiences;
  if (!converterDraft.selectedHomestayId && homes.length > 0) {
    converterDraft.selectedHomestayId = homes[0].id;
  }
  if (!converterDraft.selectedExperienceId && exps.length > 0) {
    converterDraft.selectedExperienceId = exps[0].id;
  }

  const chosenHome = homes.find((h) => h.id === converterDraft.selectedHomestayId) || homes[0];
  const chosenExp = exps.find((e) => e.id === converterDraft.selectedExperienceId) || exps[0];

  const converted = convertCurrency(
    converterDraft.amount,
    converterDraft.fromCode,
    converterDraft.toCode
  );
  const unitRate = getExchangeRateRatio(converterDraft.fromCode, converterDraft.toCode);
  const inverseRate = getExchangeRateRatio(converterDraft.toCode, converterDraft.fromCode);

  const stayUsd = chosenHome ? chosenHome.pricePerNight * converterDraft.nights : 0;
  const workshopUsd = chosenExp ? chosenExp.pricing * converterDraft.participants : 0;
  const extrasUsd = convertCurrency(converterDraft.marketExtrasInr, 'INR', 'USD');
  const tripSubtotalUsd = stayUsd + workshopUsd + extrasUsd;

  const homeCurrencyCode =
    converterDraft.toCode === 'INR' && converterDraft.fromCode !== 'INR'
      ? converterDraft.fromCode
      : converterDraft.fromCode !== 'INR'
        ? converterDraft.fromCode
        : 'USD';

  const tripTotalInr = convertCurrency(tripSubtotalUsd, 'USD', 'INR');
  const tripTotalHome = convertCurrency(tripSubtotalUsd, 'USD', homeCurrencyCode);
  const portalCode = getPortalDisplayCurrency();

  const quickBoardCodes = ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'SGD', 'AED'].filter(
    (c) => c !== converterDraft.fromCode
  ).slice(0, 4);

  const updatedLabel = currencyState.updatedAtUtc
    ? currencyState.updatedAtUtc.replace(' GMT', ' UTC')
    : 'Using built-in baseline rates';
  const cacheAgeLabel = currencyState.hasOfflineCopy
    ? formatCacheAge(currencyState.savedAtMs || currencyState.fetchedAtMs)
    : 'Not saved yet';
  const cachedCount = getOfflineCachedCurrencyCount();

  const sourceHeadline = !currencyState.isOnline
    ? currencyState.hasOfflineCopy
      ? 'Offline Mode · Saved Rates Active'
      : 'Offline Mode · Baseline Rates'
    : currencyState.live
      ? 'Live Market Feed'
      : currencyState.source === 'cache'
        ? 'Cached Market Rates'
        : 'Reference Rates';

  return `
    <div class="bg-white rounded-3xl border border-stone-200 p-6 sm:p-8 shadow-xs">
      <div class="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-stone-200/80">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.14em] text-[#6B4F3B]">
            Real-Time &amp; Offline Tourist Exchange Tool
          </p>
          <h2 class="font-display text-2xl sm:text-3xl font-semibold text-[#1A241E] mt-1">
            Local Artisan &amp; Homestay Currency Converter
          </h2>
          <p class="text-sm text-stone-600 mt-1.5 max-w-2xl leading-relaxed">
            Convert local Indian Rupee (<span class="font-mono">INR</span>) craft prices, studio fees, and homestay tariffs anytime—even at hillside workshops without active internet.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2.5">
          <div class="text-right text-xs text-stone-500">
            <div class="font-medium text-[#1A241E]">
              ${escapeHtml(sourceHeadline)} · ${escapeHtml(currencyState.provider)}
            </div>
            <div class="font-mono tabular-nums text-[11px] text-stone-500 mt-0.5">
              ${escapeHtml(updatedLabel)}
            </div>
          </div>
          <button
            id="cc-refresh-btn"
            type="button"
            ${currencyState.loading || !currencyState.isOnline ? 'disabled' : ''}
            title="${!currencyState.isOnline ? 'Reconnect to refresh live rates' : 'Fetch latest live exchange rates'}"
            class="px-3.5 py-2 rounded-xl border border-stone-300 hover:border-[#1E5631] text-xs font-semibold text-[#1A241E] transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            ${currencyState.loading ? 'Refreshing...' : !currencyState.isOnline ? 'Offline' : 'Refresh Rates'}
          </button>
        </div>
      </div>

      <!-- Offline Cache Status & Controls -->
      <div class="mt-4 rounded-2xl bg-[#F8FAF7] border border-stone-200/85 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-stone-600">
          <span class="font-semibold ${!currencyState.isOnline ? 'text-amber-800' : currencyState.hasOfflineCopy ? 'text-[#1E5631]' : 'text-[#1A241E]'}">
            ${
              !currencyState.isOnline
                ? 'No internet connection'
                : currencyState.hasOfflineCopy
                  ? 'Offline copy ready'
                  : 'Cache not saved yet'
            }
          </span>
          <span aria-hidden="true" class="text-stone-300">·</span>
          <span class="font-mono tabular-nums">${cachedCount} currencies</span>
          <span aria-hidden="true" class="text-stone-300">·</span>
          <span>Saved ${escapeHtml(cacheAgeLabel)}</span>
          <span aria-hidden="true" class="text-stone-300">·</span>
          <span>${escapeHtml(currencyState.storageBackend)}</span>
          ${
            currencyState.isStale && currencyState.hasOfflineCopy
              ? `<span aria-hidden="true" class="text-stone-300">·</span><span class="text-amber-800 font-medium">Older than 7 days — refresh when online</span>`
              : ''
          }
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button
            id="cc-save-offline-btn"
            type="button"
            class="px-3 py-1.5 rounded-lg bg-white border border-stone-300 hover:border-[#1E5631] text-[#1A241E] font-semibold transition-colors whitespace-nowrap"
          >
            Save for Offline
          </button>
          <button
            id="cc-clear-cache-btn"
            type="button"
            class="px-3 py-1.5 rounded-lg text-stone-500 hover:text-rose-700 hover:bg-rose-50 font-medium transition-colors whitespace-nowrap"
          >
            Clear Cache
          </button>
        </div>
      </div>

      ${
        !currencyState.isOnline
          ? `<div class="mt-3 rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs text-amber-900">
              You are currently offline. Workshop and homestay prices continue converting using ${
                currencyState.hasOfflineCopy
                  ? `your cached rates saved ${escapeHtml(cacheAgeLabel)}`
                  : 'built-in reference exchange rates'
              }, and will auto-sync once you reconnect.
            </div>`
          : currencyState.error
            ? `<div class="mt-3 rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs text-amber-900">
                ${escapeHtml(currencyState.error)}
              </div>`
            : ''
      }

      <div class="mt-7 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <!-- Left Column: Two-Way Real-Time Converter -->
        <div class="lg:col-span-7 space-y-6">
          <div class="grid grid-cols-1 sm:grid-cols-11 gap-3 items-end">
            <div class="sm:col-span-5">
              <label for="cc-amount-input" class="block text-xs font-semibold text-stone-600 mb-1.5">
                Amount to Convert
              </label>
              <input
                id="cc-amount-input"
                type="number"
                min="0"
                step="any"
                value="${escapeHtml(converterDraft.amount)}"
                class="w-full px-4 py-3 rounded-xl border border-stone-300 font-mono tabular-nums text-lg font-semibold text-[#1A241E] focus:outline-none focus:ring-2 focus:ring-[#1E5631]/25"
              />
              <select
                id="cc-from-select"
                aria-label="From currency"
                class="mt-2 w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#F8FAF7] text-xs font-semibold text-[#1A241E]"
              >
                ${TOURIST_CURRENCIES.map(
                  (c) =>
                    `<option value="${escapeHtml(c.code)}" ${c.code === converterDraft.fromCode ? 'selected' : ''}>${escapeHtml(c.code)} — ${escapeHtml(c.name)}</option>`
                ).join('')}
              </select>
            </div>

            <div class="sm:col-span-1 flex justify-center pb-1">
              <button
                id="cc-swap-btn"
                type="button"
                title="Swap currencies"
                aria-label="Swap currencies"
                class="w-10 h-10 rounded-xl border border-stone-300 bg-[#F8FAF7] hover:bg-emerald-50 hover:border-[#1E5631] text-base font-semibold text-[#1E5631] transition-colors flex items-center justify-center"
              >
                ⇄
              </button>
            </div>

            <div class="sm:col-span-5">
              <div class="block text-xs font-semibold text-stone-600 mb-1.5">
                Converted Value (${escapeHtml(getCurrencyMeta(converterDraft.toCode).name)})
              </div>
              <div
                id="cc-result-readout"
                class="w-full px-4 py-3 rounded-xl border border-emerald-200 bg-[#F4F8F3] font-mono tabular-nums text-lg font-semibold text-[#143D22] truncate"
              >
                ${escapeHtml(formatCurrencyCode(converted, converterDraft.toCode))}
              </div>
              <select
                id="cc-to-select"
                aria-label="To currency"
                class="mt-2 w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-[#F8FAF7] text-xs font-semibold text-[#1A241E]"
              >
                ${TOURIST_CURRENCIES.map(
                  (c) =>
                    `<option value="${escapeHtml(c.code)}" ${c.code === converterDraft.toCode ? 'selected' : ''}>${escapeHtml(c.code)} — ${escapeHtml(c.name)}</option>`
                ).join('')}
              </select>
            </div>
          </div>

          <!-- Rate Summary & Quick Market Presets -->
          <div class="pt-4 border-t border-stone-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div class="font-mono tabular-nums text-stone-700">
              <strong>1 ${escapeHtml(converterDraft.fromCode)}</strong> = ${unitRate.toFixed(4)} ${escapeHtml(converterDraft.toCode)}
              <span aria-hidden="true" class="mx-2 text-stone-300">·</span>
              <strong>1 ${escapeHtml(converterDraft.toCode)}</strong> = ${inverseRate.toFixed(4)} ${escapeHtml(converterDraft.fromCode)}
            </div>
            <button
              id="cc-apply-portal-btn"
              type="button"
              class="px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                portalCode === converterDraft.toCode
                  ? 'bg-[#F4F8F3] border border-[#1E5631]/40 text-[#1E5631]'
                  : 'bg-[#1E5631] hover:bg-[#143D22] text-white'
              }"
            >
              ${
                portalCode === converterDraft.toCode
                  ? `Showing All Listings in ${escapeHtml(portalCode)}`
                  : `Show All Portal Prices in ${escapeHtml(converterDraft.toCode)}`
              }
            </button>
          </div>

          <!-- Quick Craft Market & Homestay Presets -->
          <div>
            <div class="text-xs font-semibold text-stone-500 mb-2">Quick Local Market &amp; Workshop Amounts</div>
            <div class="flex flex-wrap gap-2">
              <button type="button" data-cc-preset="500:INR" class="px-3 py-1.5 rounded-lg bg-[#F8FAF7] border border-stone-200 hover:border-[#1E5631] text-xs font-mono tabular-nums">
                ₹500 Spice / Tea Pack
              </button>
              <button type="button" data-cc-preset="1800:INR" class="px-3 py-1.5 rounded-lg bg-[#F8FAF7] border border-stone-200 hover:border-[#1E5631] text-xs font-mono tabular-nums">
                ₹1,800 Pottery Piece
              </button>
              <button type="button" data-cc-preset="3500:INR" class="px-3 py-1.5 rounded-lg bg-[#F8FAF7] border border-stone-200 hover:border-[#1E5631] text-xs font-mono tabular-nums">
                ₹3,500 Handloom Shawl
              </button>
              <button type="button" data-cc-preset="${chosenHome ? chosenHome.pricePerNight : 75}:USD" class="px-3 py-1.5 rounded-lg bg-[#F8FAF7] border border-stone-200 hover:border-[#1E5631] text-xs font-mono tabular-nums">
                1-Night Stay ($${chosenHome ? chosenHome.pricePerNight : 75})
              </button>
            </div>
          </div>

          <!-- 4-Currency Comparison Strip -->
          <div class="pt-4 border-t border-stone-100">
            <div class="text-xs font-semibold text-stone-500 mb-2.5">
              Side-by-Side Comparison for ${escapeHtml(formatCurrencyCode(converterDraft.amount, converterDraft.fromCode))}
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
              ${quickBoardCodes
                .map((code) => {
                  const val = convertCurrency(converterDraft.amount, converterDraft.fromCode, code);
                  const meta = getCurrencyMeta(code);
                  return `
                    <button
                      type="button"
                      data-cc-pick-to="${escapeHtml(code)}"
                      class="text-left rounded-xl bg-[#F8FAF7] hover:bg-emerald-50/70 border border-stone-200/80 px-3.5 py-2.5 transition-colors"
                    >
                      <div class="text-[11px] text-stone-500">${escapeHtml(code)} · ${escapeHtml(meta.name)}</div>
                      <div class="font-mono tabular-nums text-sm font-semibold text-[#1A241E] mt-0.5">
                        ${escapeHtml(formatCurrencyCode(val, code))}
                      </div>
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>
        </div>

        <!-- Right Column: Artisan Workshop & Homestay Visit Budget Estimator -->
        <div class="lg:col-span-5 lg:border-l lg:border-stone-200/80 lg:pl-8 space-y-4">
          <div>
            <p class="text-xs font-semibold uppercase tracking-wider text-[#D97736]">Visit Budget Planner</p>
            <h3 class="font-display text-xl font-semibold text-[#1A241E] mt-0.5">
              Homestay + Artisan Workshop Split
            </h3>
            <p class="text-xs text-stone-500 mt-1">
              Estimate local <span class="font-mono">INR</span> cash/UPI needed alongside your home currency total.
            </p>
          </div>

          <div class="space-y-3 text-xs">
            <div>
              <label for="cc-est-home" class="block font-semibold text-stone-600 mb-1">Select Eco-Homestay</label>
              <select id="cc-est-home" class="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#F8FAF7]">
                ${homes
                  .map(
                    (h) =>
                      `<option value="${escapeHtml(h.id)}" ${h.id === converterDraft.selectedHomestayId ? 'selected' : ''}>${escapeHtml(h.name)} ($${h.pricePerNight}/night)</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label for="cc-est-nights" class="block font-semibold text-stone-600 mb-1">Nights</label>
                <input id="cc-est-nights" type="number" min="0" max="30" value="${converterDraft.nights}" class="w-full px-3 py-2 rounded-xl border border-stone-300 font-mono tabular-nums" />
              </div>
              <div>
                <label for="cc-est-guests" class="block font-semibold text-stone-600 mb-1">Workshop Guests</label>
                <input id="cc-est-guests" type="number" min="0" max="20" value="${converterDraft.participants}" class="w-full px-3 py-2 rounded-xl border border-stone-300 font-mono tabular-nums" />
              </div>
            </div>

            <div>
              <label for="cc-est-exp" class="block font-semibold text-stone-600 mb-1">Select Artisan Workshop / Cultural Shop</label>
              <select id="cc-est-exp" class="w-full px-3 py-2 rounded-xl border border-stone-200 bg-[#F8FAF7]">
                ${exps
                  .map(
                    (e) =>
                      `<option value="${escapeHtml(e.id)}" ${e.id === converterDraft.selectedExperienceId ? 'selected' : ''}>${escapeHtml(e.businessName)} ($${e.pricing}/guest)</option>`
                  )
                  .join('')}
              </select>
            </div>

            <div>
              <label for="cc-est-extras" class="block font-semibold text-stone-600 mb-1">
                Artisan Souvenirs &amp; Local Cash Buffer (INR)
              </label>
              <input id="cc-est-extras" type="number" min="0" step="100" value="${converterDraft.marketExtrasInr}" class="w-full px-3 py-2 rounded-xl border border-stone-300 font-mono tabular-nums" />
            </div>
          </div>

          <div class="pt-4 border-t border-stone-200/80 space-y-2 text-xs">
            <div class="flex justify-between text-stone-600">
              <span>Homestay (${converterDraft.nights} nights)</span>
              <span class="font-mono tabular-nums">${escapeHtml(formatCurrencyCode(convertCurrency(stayUsd, 'USD', 'INR'), 'INR'))} · ${escapeHtml(formatCurrencyCode(stayUsd, 'USD'))}</span>
            </div>
            <div class="flex justify-between text-stone-600">
              <span>Artisan Workshop (${converterDraft.participants} guests)</span>
              <span class="font-mono tabular-nums">${escapeHtml(formatCurrencyCode(convertCurrency(workshopUsd, 'USD', 'INR'), 'INR'))} · ${escapeHtml(formatCurrencyCode(workshopUsd, 'USD'))}</span>
            </div>
            <div class="flex justify-between text-stone-600">
              <span>Market Cash &amp; Craft Buffer</span>
              <span class="font-mono tabular-nums">${escapeHtml(formatCurrencyCode(converterDraft.marketExtrasInr, 'INR'))}</span>
            </div>

            <div class="mt-3 pt-3 border-t border-stone-200 flex items-baseline justify-between">
              <span class="font-semibold text-[#1A241E]">Estimated Visit Total</span>
              <div class="text-right">
                <div class="font-mono tabular-nums text-xl font-semibold text-[#1E5631]">
                  ${escapeHtml(formatCurrencyCode(tripTotalInr, 'INR'))}
                </div>
                <div class="font-mono tabular-nums text-xs text-stone-500">
                  ≈ ${escapeHtml(formatCurrencyCode(tripTotalHome, homeCurrencyCode))}
                  ${homeCurrencyCode !== 'USD' ? ` (${escapeHtml(formatCurrencyCode(tripSubtotalUsd, 'USD'))})` : ''}
                </div>
              </div>
            </div>
          </div>

          <button
            id="cc-load-estimate-btn"
            type="button"
            class="w-full py-2.5 rounded-xl border border-[#1E5631] text-[#1E5631] hover:bg-emerald-50 text-xs font-semibold transition-colors"
          >
            Load ${escapeHtml(formatCurrencyCode(tripTotalInr, 'INR'))} into Converter
          </button>
        </div>
      </div>
    </div>
  `;
}

export function bindCurrencyConverterEvents(root: HTMLElement, onOpenFullTool?: () => void) {
  root.querySelector('#portal-currency-select')?.addEventListener('change', (e) => {
    const code = (e.target as HTMLSelectElement).value;
    setPortalDisplayCurrency(code);
    showToast(`Portal prices updated to ${code}.`, 'info');
    notifyStore();
  });

  root.querySelectorAll('[data-open-currency-tool]').forEach((el) => {
    el.addEventListener('click', () => {
      if (onOpenFullTool) {
        onOpenFullTool();
      }
    });
  });

  const amountInput = root.querySelector('#cc-amount-input') as HTMLInputElement | null;
  const readoutEl = root.querySelector('#cc-result-readout');

  amountInput?.addEventListener('input', () => {
    const val = Math.max(0, Number(amountInput.value || 0));
    converterDraft.amount = Number.isFinite(val) ? val : 0;
    if (readoutEl) {
      const converted = convertCurrency(
        converterDraft.amount,
        converterDraft.fromCode,
        converterDraft.toCode
      );
      readoutEl.textContent = formatCurrencyCode(converted, converterDraft.toCode);
    }
  });

  amountInput?.addEventListener('change', () => {
    notifyStore();
  });

  root.querySelector('#cc-from-select')?.addEventListener('change', (e) => {
    converterDraft.fromCode = (e.target as HTMLSelectElement).value;
    notifyStore();
  });

  root.querySelector('#cc-to-select')?.addEventListener('change', (e) => {
    converterDraft.toCode = (e.target as HTMLSelectElement).value;
    notifyStore();
  });

  root.querySelector('#cc-swap-btn')?.addEventListener('click', () => {
    const prevFrom = converterDraft.fromCode;
    converterDraft.fromCode = converterDraft.toCode;
    converterDraft.toCode = prevFrom;
    notifyStore();
  });

  root.querySelector('#cc-refresh-btn')?.addEventListener('click', async () => {
    if (!currencyState.isOnline) {
      showToast('You are offline — using saved exchange rates.', 'info');
      return;
    }
    notifyStore();
    await loadLiveExchangeRates(true);
    showToast(
      currencyState.live
        ? `Live rates refreshed & saved offline (${currencyState.provider}).`
        : 'Showing saved exchange rates.',
      currencyState.live ? 'success' : 'info'
    );
    notifyStore();
  });

  root.querySelector('#cc-save-offline-btn')?.addEventListener('click', async () => {
    const res = await saveRatesSnapshotOffline();
    showToast(
      res.ok
        ? `Saved ${getOfflineCachedCurrencyCount()} currency rates offline (${res.storage}).`
        : 'Could not save rates offline — browser storage may be restricted.',
      res.ok ? 'success' : 'error'
    );
    notifyStore();
  });

  root.querySelector('#cc-clear-cache-btn')?.addEventListener('click', async () => {
    await clearOfflineRatesCache();
    showToast(
      currencyState.isOnline
        ? 'Offline rate cache cleared and reloaded.'
        : 'Offline cache cleared. Showing built-in reference rates.',
      'info'
    );
    notifyStore();
  });

  root.querySelector('#cc-apply-portal-btn')?.addEventListener('click', () => {
    setPortalDisplayCurrency(converterDraft.toCode);
    showToast(`All homestay, workshop, and guide prices now display in ${converterDraft.toCode}.`, 'success');
    notifyStore();
  });

  root.querySelectorAll('[data-cc-preset]').forEach((el) => {
    el.addEventListener('click', () => {
      const [amtStr, code] = (el.getAttribute('data-cc-preset') || '1000:INR').split(':');
      converterDraft.amount = Number(amtStr) || 1000;
      if (code) {
        converterDraft.fromCode = code;
        if (converterDraft.toCode === code) {
          converterDraft.toCode = code === 'INR' ? 'USD' : 'INR';
        }
      }
      notifyStore();
    });
  });

  root.querySelectorAll('[data-cc-pick-to]').forEach((el) => {
    el.addEventListener('click', () => {
      const code = el.getAttribute('data-cc-pick-to') || 'USD';
      converterDraft.toCode = code;
      notifyStore();
    });
  });

  root.querySelector('#cc-est-home')?.addEventListener('change', (e) => {
    converterDraft.selectedHomestayId = (e.target as HTMLSelectElement).value;
    notifyStore();
  });

  root.querySelector('#cc-est-nights')?.addEventListener('change', (e) => {
    converterDraft.nights = Math.max(0, Math.min(30, Number((e.target as HTMLInputElement).value || 0)));
    notifyStore();
  });

  root.querySelector('#cc-est-exp')?.addEventListener('change', (e) => {
    converterDraft.selectedExperienceId = (e.target as HTMLSelectElement).value;
    notifyStore();
  });

  root.querySelector('#cc-est-guests')?.addEventListener('change', (e) => {
    converterDraft.participants = Math.max(0, Math.min(20, Number((e.target as HTMLInputElement).value || 0)));
    notifyStore();
  });

  root.querySelector('#cc-est-extras')?.addEventListener('change', (e) => {
    converterDraft.marketExtrasInr = Math.max(0, Number((e.target as HTMLInputElement).value || 0));
    notifyStore();
  });

  root.querySelector('#cc-load-estimate-btn')?.addEventListener('click', () => {
    const chosenHome = appState.homestays.find((h) => h.id === converterDraft.selectedHomestayId) || appState.homestays[0];
    const chosenExp = appState.experiences.find((e) => e.id === converterDraft.selectedExperienceId) || appState.experiences[0];
    const stayUsd = chosenHome ? chosenHome.pricePerNight * converterDraft.nights : 0;
    const expUsd = chosenExp ? chosenExp.pricing * converterDraft.participants : 0;
    const totalInr = Math.round(
      convertCurrency(stayUsd + expUsd, 'USD', 'INR') + converterDraft.marketExtrasInr
    );
    converterDraft.fromCode = 'INR';
    if (converterDraft.toCode === 'INR') converterDraft.toCode = 'USD';
    converterDraft.amount = totalInr;
    notifyStore();
  });
}
