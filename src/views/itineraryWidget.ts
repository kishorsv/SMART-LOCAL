import {
  generateCustomItinerary,
  type GeneratedItinerary,
  type ItineraryStop,
} from '../services/aiService.ts';
import { getWorkspaceAccessToken, saveTravelNote } from '../services/firebaseService.ts';
import { createTravelItineraryDoc } from '../services/workspaceService.ts';
import {
  appState,
  navigate,
  notifyStore,
  refreshSignedInUserData,
  startBookingFlow,
} from '../state/store.ts';
import { escapeHtml, formatCurrency, openConfirmModal, showToast } from '../utils/ui.ts';

const INTEREST_OPTIONS = [
  'Waterfalls & Nature',
  'Tea & Heritage',
  'Artisan Pottery & Craft',
  'Spice & Culinary',
  'Wildlife & Birding',
  'Wellness & Forest Bathing',
];

const STARTER_PRESETS: Array<{
  id: string;
  label: string;
  subtitle: string;
  region: string;
  days: number;
  travelers: number;
  budgetTier: 'Value' | 'Balanced' | 'Comfort';
  pace: 'Relaxed' | 'Balanced' | 'Active';
  interests: string[];
  notes: string;
}> = [
  {
    id: 'wayanad-waterfalls',
    label: '3-Day Wayanad Waterfalls & Spice Trail',
    subtitle: 'Wayanad Highlands · Balanced · 2 travelers',
    region: 'Wayanad Highlands',
    days: 3,
    travelers: 2,
    budgetTier: 'Balanced',
    pace: 'Balanced',
    interests: ['Waterfalls & Nature', 'Spice & Culinary', 'Wildlife & Birding'],
    notes: 'Include an eco-homestay stay, morning forest walks, and authentic farm-to-leaf dining.',
  },
  {
    id: 'nilgiri-craft',
    label: '2-Day Nilgiri Artisan Craft Weekend',
    subtitle: 'Nilgiri Foothills · Value · 2 travelers',
    region: 'Nilgiri Foothills',
    days: 2,
    travelers: 2,
    budgetTier: 'Value',
    pace: 'Relaxed',
    interests: ['Artisan Pottery & Craft', 'Tea & Heritage'],
    notes: 'Hands-on river clay pottery, village cycling, and slow afternoon tea.',
  },
  {
    id: 'highland-grand',
    label: '4-Day Tea-to-Table Highland Retreat',
    subtitle: 'All Highland Regions · Comfort · 4 travelers',
    region: 'All Highland Regions',
    days: 4,
    travelers: 4,
    budgetTier: 'Comfort',
    pace: 'Relaxed',
    interests: ['Tea & Heritage', 'Spice & Culinary', 'Wellness & Forest Bathing'],
    notes: 'Family-friendly route balancing scenic ridges, spice plantations, and forest bathing.',
  },
];

interface ItineraryBuilderState {
  region: string;
  days: number;
  travelers: number;
  budgetTier: 'Value' | 'Balanced' | 'Comfort';
  pace: 'Relaxed' | 'Balanced' | 'Active';
  interests: string[];
  notes: string;
  refinementDraft: string;
  loading: boolean;
  refining: boolean;
  error: string | null;
  itinerary: GeneratedItinerary | null;
  activeDay: number | 'all';
  completedStops: Record<string, boolean>;
  savingNote: boolean;
}

const builderState: ItineraryBuilderState = {
  region: 'All Highland Regions',
  days: 3,
  travelers: 2,
  budgetTier: 'Balanced',
  pace: 'Balanced',
  interests: ['Waterfalls & Nature', 'Spice & Culinary', 'Artisan Pottery & Craft'],
  notes: '',
  refinementDraft: '',
  loading: false,
  refining: false,
  error: null,
  itinerary: null,
  activeDay: 1,
  completedStops: {},
  savingNote: false,
};

function buildCatalogPayload() {
  return {
    destinations: appState.destinations.map((d) => ({
      id: d.id,
      name: d.name,
      region: d.region,
      category: d.category,
      entryFee: d.entryFee,
    })),
    homestays: appState.homestays.map((h) => ({
      id: h.id,
      name: h.name,
      location: h.location,
      pricePerNight: h.pricePerNight,
    })),
    guides: appState.guides.map((g) => ({
      id: g.id,
      name: g.name,
      location: g.location,
      pricePerTour: g.pricePerTour,
      expertise: g.expertise,
    })),
    experiences: appState.experiences.map((e) => ({
      id: e.id,
      businessName: e.businessName,
      location: e.location,
      category: e.category,
      pricing: e.pricing,
    })),
  };
}

function findMatchedListing(listingId?: string) {
  if (!listingId) return null;
  const dest = appState.destinations.find((d) => d.id === listingId);
  if (dest) return { kind: 'destination' as const, id: dest.id, label: dest.name };
  const home = appState.homestays.find((h) => h.id === listingId);
  if (home) return { kind: 'homestay' as const, id: home.id, label: home.name };
  const guide = appState.guides.find((g) => g.id === listingId);
  if (guide) return { kind: 'guide' as const, id: guide.id, label: guide.name };
  const exp = appState.experiences.find((e) => e.id === listingId);
  if (exp) return { kind: 'experience' as const, id: exp.id, label: exp.businessName };
  return null;
}

function formatItineraryPlainText(itin: GeneratedItinerary): string {
  const lines: string[] = [
    `${itin.title}`,
    `${itin.region} | ${itin.durationDays} Days | ${itin.travelers} Traveler(s) | ${itin.pace} Pace | ${itin.budgetTier} Budget`,
    `Estimated Total: ${formatCurrency(itin.estimatedTotalUsd)}`,
    '',
    itin.overview,
    '',
  ];

  for (const day of itin.days) {
    lines.push(`DAY ${day.dayNumber}: ${day.theme}`);
    lines.push(`Summary: ${day.summary}`);
    if (day.recommendedStay) lines.push(`Recommended Stay: ${day.recommendedStay}`);
    for (const stop of day.stops) {
      lines.push(
        `  - [${stop.timeLabel}] ${stop.title} (${stop.location}) — ${
          stop.estimatedCostUsd > 0 ? formatCurrency(stop.estimatedCostUsd) : 'Free'
        }`
      );
      lines.push(`    ${stop.description}`);
      if (stop.localTip) lines.push(`    Local tip: ${stop.localTip}`);
    }
    lines.push('');
  }

  if (itin.packingTips.length > 0) {
    lines.push('Packing & Local Etiquette:');
    for (const tip of itin.packingTips) {
      lines.push(`  • ${tip}`);
    }
  }
  return lines.join('\n');
}

async function runItineraryGeneration(refinementText?: string) {
  if (builderState.loading || builderState.refining) return;
  const isRefine = Boolean(refinementText && builderState.itinerary);
  builderState.error = null;
  if (isRefine) {
    builderState.refining = true;
  } else {
    builderState.loading = true;
  }
  notifyStore();

  try {
    const res = await generateCustomItinerary({
      region: builderState.region,
      days: builderState.days,
      travelers: builderState.travelers,
      budgetTier: builderState.budgetTier,
      pace: builderState.pace,
      interests: builderState.interests,
      notes: builderState.notes,
      refinement: isRefine ? refinementText : undefined,
      currentItinerary: isRefine ? builderState.itinerary : null,
      catalog: buildCatalogPayload(),
    });

    builderState.itinerary = res.itinerary;
    builderState.activeDay = 1;
    builderState.completedStops = {};
    if (isRefine) {
      builderState.refinementDraft = '';
      showToast('Itinerary refined with Gemini.', 'success');
    } else {
      showToast(`Generated your ${res.itinerary.durationDays}-day local schedule.`, 'success');
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to generate custom itinerary.';
    builderState.error = msg;
    showToast(msg, 'error');
  } finally {
    builderState.loading = false;
    builderState.refining = false;
    notifyStore();
  }
}

function renderStopCard(dayNumber: number, stop: ItineraryStop, idx: number): string {
  const stopKey = `${dayNumber}-${idx}`;
  const isDone = Boolean(builderState.completedStops[stopKey]);
  const matched = findMatchedListing(stop.matchedListingId);

  const slotAccent: Record<ItineraryStop['timeOfDay'], string> = {
    Morning: 'text-[#1E5631]',
    Midday: 'text-[#6B4F3B]',
    Afternoon: 'text-[#D97736]',
    Evening: 'text-[#143D22]',
  };

  return `
    <div class="relative pl-6 pb-6 last:pb-0 border-l border-stone-200">
      <span class="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full ${
        isDone ? 'bg-[#1E5631]' : 'bg-white border-2 border-[#1E5631]'
      }"></span>

      <div class="rounded-2xl border ${
        isDone ? 'border-emerald-200 bg-emerald-50/40' : 'border-stone-200/90 bg-white'
      } p-4 sm:p-5 transition-colors">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span class="font-semibold ${slotAccent[stop.timeOfDay] || 'text-[#1E5631]'}">${escapeHtml(stop.timeOfDay)}</span>
              <span aria-hidden="true" class="text-stone-300">·</span>
              <span class="font-mono tabular-nums text-stone-500">${escapeHtml(stop.timeLabel)}</span>
              <span aria-hidden="true" class="text-stone-300">·</span>
              <span class="text-stone-500">${escapeHtml(stop.location)}</span>
            </div>
            <h4 class="font-display text-lg font-semibold mt-1 ${
              isDone ? 'line-through text-stone-500' : 'text-[#1A241E]'
            }">
              ${escapeHtml(stop.title)}
            </h4>
          </div>

          <div class="flex items-center gap-3 shrink-0">
            <span class="font-mono tabular-nums text-sm font-semibold text-[#1A241E]">
              ${stop.estimatedCostUsd > 0 ? formatCurrency(stop.estimatedCostUsd) : 'Free'}
            </span>
            <label class="inline-flex items-center gap-1.5 text-xs text-stone-600 cursor-pointer select-none">
              <input
                type="checkbox"
                data-itin-toggle-stop="${stopKey}"
                ${isDone ? 'checked' : ''}
                class="rounded border-stone-300 text-[#1E5631] focus:ring-[#1E5631]"
              />
              <span>Done</span>
            </label>
          </div>
        </div>

        <p class="text-sm text-stone-600 mt-2 leading-relaxed">${escapeHtml(stop.description)}</p>

        ${
          stop.localTip
            ? `
            <div class="mt-3 pt-3 border-t border-stone-100 text-xs text-stone-600">
              <span class="font-semibold text-[#6B4F3B]">Local tip:</span> ${escapeHtml(stop.localTip)}
            </div>
          `
            : ''
        }

        ${
          matched
            ? `
            <div class="mt-3.5 pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="text-[#1E5631] font-medium">Portal Listing Match · ${escapeHtml(matched.label)}</span>
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  data-itin-open-listing="${matched.kind}:${escapeHtml(matched.id)}"
                  class="px-3 py-1.5 rounded-lg border border-stone-300 hover:border-[#1E5631] text-stone-700 font-semibold transition-colors whitespace-nowrap"
                >
                  View Details
                </button>
                ${
                  matched.kind !== 'destination'
                    ? `
                    <button
                      type="button"
                      data-itin-book-listing="${matched.kind}:${escapeHtml(matched.id)}"
                      class="px-3 py-1.5 rounded-lg bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold transition-colors whitespace-nowrap"
                    >
                      Book Now
                    </button>
                  `
                    : ''
                }
              </div>
            </div>
          `
            : ''
        }
      </div>
    </div>
  `;
}

export function renderItineraryBuilderWidget(options?: { compactHeader?: boolean }): string {
  const regionChoices = [
    'All Highland Regions',
    ...Array.from(new Set(appState.destinations.map((d) => d.region))),
  ];
  const itin = builderState.itinerary;
  const visibleDays = itin
    ? builderState.activeDay === 'all'
      ? itin.days
      : itin.days.filter((d) => d.dayNumber === builderState.activeDay)
    : [];

  const totalStops = itin ? itin.days.reduce((sum, d) => sum + d.stops.length, 0) : 0;
  const checkedStops = Object.values(builderState.completedStops).filter(Boolean).length;

  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      <!-- Left: Preferences Builder Form -->
      <form
        id="itin-builder-form"
        class="lg:col-span-5 bg-white rounded-2xl border border-stone-200/90 p-6 space-y-5 shadow-xs"
      >
        ${
          options?.compactHeader
            ? ''
            : `
            <div class="pb-4 border-b border-stone-100">
              <div class="text-xs font-medium text-[#6B4F3B]">Gemini Structured Trip Architect</div>
              <h3 class="font-display text-2xl font-semibold text-[#1A241E] mt-1">
                Customize Your Local Schedule
              </h3>
              <p class="text-xs text-stone-500 mt-1">
                Choose your region, duration, pace, and interests to generate a bookable day-by-day local plan.
              </p>
            </div>
          `
        }

        <!-- Region -->
        <div>
          <label for="itin-region" class="block text-xs font-semibold text-stone-700 mb-1.5">
            Destination Region
          </label>
          <select
            id="itin-region"
            name="region"
            class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-[#F8FAF7] text-sm text-[#1A241E] focus:outline-none focus:ring-2 focus:ring-[#1E5631]/25"
          >
            ${regionChoices
              .map(
                (r) =>
                  `<option value="${escapeHtml(r)}" ${builderState.region === r ? 'selected' : ''}>${escapeHtml(r)}</option>`
              )
              .join('')}
          </select>
        </div>

        <!-- Duration & Travelers -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <span class="block text-xs font-semibold text-stone-700 mb-1.5">Trip Length</span>
            <div class="grid grid-cols-4 gap-1 p-1 bg-stone-100 rounded-xl">
              ${[2, 3, 4, 5]
                .map(
                  (d) => `
                <button
                  type="button"
                  data-itin-days="${d}"
                  class="py-1.5 rounded-lg text-xs font-semibold font-mono tabular-nums transition-colors ${
                    builderState.days === d
                      ? 'bg-white text-[#1A241E] shadow-xs'
                      : 'text-stone-600 hover:text-[#1A241E]'
                  }"
                >
                  ${d}d
                </button>
              `
                )
                .join('')}
            </div>
          </div>

          <div>
            <label for="itin-travelers" class="block text-xs font-semibold text-stone-700 mb-1.5">
              Travelers
            </label>
            <input
              id="itin-travelers"
              name="travelers"
              type="number"
              min="1"
              max="12"
              value="${builderState.travelers}"
              class="w-full px-3.5 py-2 rounded-xl border border-stone-300 bg-white text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1E5631]/25"
            />
          </div>
        </div>

        <!-- Budget & Pace -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <span class="block text-xs font-semibold text-stone-700 mb-1.5">Budget Tier</span>
            <div class="grid grid-cols-3 gap-1 p-1 bg-stone-100 rounded-xl">
              ${(['Value', 'Balanced', 'Comfort'] as const)
                .map(
                  (b) => `
                <button
                  type="button"
                  data-itin-budget="${b}"
                  class="py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    builderState.budgetTier === b
                      ? 'bg-white text-[#1A241E] shadow-xs'
                      : 'text-stone-600 hover:text-[#1A241E]'
                  }"
                >
                  ${b}
                </button>
              `
                )
                .join('')}
            </div>
          </div>

          <div>
            <span class="block text-xs font-semibold text-stone-700 mb-1.5">Daily Pace</span>
            <div class="grid grid-cols-3 gap-1 p-1 bg-stone-100 rounded-xl">
              ${(['Relaxed', 'Balanced', 'Active'] as const)
                .map(
                  (p) => `
                <button
                  type="button"
                  data-itin-pace="${p}"
                  class="py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    builderState.pace === p
                      ? 'bg-white text-[#1A241E] shadow-xs'
                      : 'text-stone-600 hover:text-[#1A241E]'
                  }"
                >
                  ${p}
                </button>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <!-- Interests -->
        <div>
          <span class="block text-xs font-semibold text-stone-700 mb-2">Local Experiences to Include</span>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${INTEREST_OPTIONS.map((interest) => {
              const active = builderState.interests.includes(interest);
              return `
                <button
                  type="button"
                  data-itin-interest="${escapeHtml(interest)}"
                  class="text-left px-3 py-2 rounded-xl border text-xs font-medium transition-colors flex items-center justify-between gap-2 ${
                    active
                      ? 'border-[#1E5631] bg-emerald-50/70 text-[#143D22] font-semibold'
                      : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300'
                  }"
                >
                  <span class="truncate">${escapeHtml(interest)}</span>
                  <span aria-hidden="true" class="text-[11px]">${active ? '✓' : '+'}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Custom Notes -->
        <div>
          <label for="itin-notes" class="block text-xs font-semibold text-stone-700 mb-1.5">
            Personal Preferences (Optional)
          </label>
          <textarea
            id="itin-notes"
            name="notes"
            rows="2"
            placeholder="e.g., Vegetarian meals, sunrise photography, traveling with seniors, prefer local village stays..."
            class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1E5631]/25"
          >${escapeHtml(builderState.notes)}</textarea>
        </div>

        <button
          type="submit"
          ${builderState.loading || builderState.refining ? 'disabled' : ''}
          class="w-full py-3 px-5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] disabled:opacity-60 text-white font-semibold text-sm transition-colors"
        >
          ${builderState.loading ? 'Crafting your local itinerary with Gemini...' : 'Generate Custom Itinerary'}
        </button>
      </form>

      <!-- Right: Interactive Schedule Workspace -->
      <div class="lg:col-span-7">
        ${
          builderState.error
            ? `
            <div class="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
              <div class="font-semibold">Unable to generate schedule</div>
              <p class="text-xs mt-1 leading-relaxed">${escapeHtml(builderState.error)}</p>
            </div>
          `
            : ''
        }

        ${
          builderState.loading
            ? `
            <div class="bg-white rounded-2xl border border-stone-200 p-8 sm:p-10 space-y-5">
              <div class="flex items-center gap-3">
                <div class="w-4 h-4 rounded-full border-2 border-[#1E5631] border-t-transparent animate-spin"></div>
                <span class="text-sm font-semibold text-[#1A241E]">
                  Building your ${builderState.days}-day ${escapeHtml(builderState.region)} itinerary...
                </span>
              </div>
              <p class="text-xs text-stone-500 leading-relaxed">
                Gemini is matching verified local homestays, certified regional guides, waterfall trails, and cultural workshops to your ${escapeHtml(builderState.pace.toLowerCase())} pace and ${escapeHtml(builderState.budgetTier.toLowerCase())} budget.
              </p>
              <div class="space-y-3 pt-2">
                <div class="h-16 rounded-xl bg-stone-100 animate-pulse"></div>
                <div class="h-16 rounded-xl bg-stone-100 animate-pulse"></div>
                <div class="h-16 rounded-xl bg-stone-100 animate-pulse"></div>
              </div>
            </div>
          `
            : !itin
              ? `
              <div class="bg-white rounded-2xl border border-stone-200/90 p-6 sm:p-8">
                <p class="text-xs font-medium text-[#6B4F3B]">Ready to plan</p>
                <h3 class="font-display text-2xl sm:text-3xl font-semibold text-[#1A241E] mt-1">
                  Start from Your Preferences or Try a Curated Route
                </h3>
                <p class="text-sm text-stone-600 mt-2 leading-relaxed">
                  Every generated schedule pairs local sightseeing windows with real community homestays, certified storytellers, insider tips, and estimated costs—so you can book stops directly from your plan.
                </p>

                <div class="mt-6 grid grid-cols-1 gap-3">
                  ${STARTER_PRESETS.map(
                    (preset) => `
                    <button
                      type="button"
                      data-itin-preset="${preset.id}"
                      class="group text-left p-4 rounded-xl border border-stone-200 hover:border-[#1E5631] bg-[#F8FAF7] hover:bg-white transition-colors flex items-center justify-between gap-4"
                    >
                      <div>
                        <div class="font-display text-base font-semibold text-[#1A241E] group-hover:text-[#1E5631] transition-colors">
                          ${escapeHtml(preset.label)}
                        </div>
                        <div class="text-xs text-stone-500 mt-0.5">${escapeHtml(preset.subtitle)}</div>
                      </div>
                      <span class="text-xs font-semibold text-[#1E5631] whitespace-nowrap shrink-0">Generate &rarr;</span>
                    </button>
                  `
                  ).join('')}
                </div>
              </div>
            `
              : `
              <div class="bg-white rounded-2xl border border-stone-200/90 overflow-hidden shadow-xs">
                <!-- Generated Itinerary Header -->
                <div class="bg-[#143D22] text-white p-6">
                  <div class="flex flex-wrap items-start justify-between gap-4">
                    <div class="max-w-xl">
                      <div class="text-xs text-emerald-200 font-medium">
                        ${escapeHtml(itin.region)} · ${itin.durationDays} Days · ${itin.travelers} Traveler${itin.travelers > 1 ? 's' : ''} · ${escapeHtml(itin.pace)} Pace
                      </div>
                      <h3 class="font-display text-2xl sm:text-3xl font-semibold mt-1">
                        ${escapeHtml(itin.title)}
                      </h3>
                      <p class="text-sm text-emerald-50/85 mt-2 leading-relaxed">
                        ${escapeHtml(itin.overview)}
                      </p>
                    </div>
                    <div class="text-left sm:text-right shrink-0">
                      <div class="text-xs text-emerald-200">Estimated Total</div>
                      <div class="font-mono tabular-nums text-2xl font-semibold mt-0.5">
                        ${formatCurrency(itin.estimatedTotalUsd)}
                      </div>
                      <div class="text-xs text-emerald-200/80 mt-0.5 font-mono tabular-nums">
                        ${checkedStops}/${totalStops} stops checked
                      </div>
                    </div>
                  </div>

                  <!-- Action Bar -->
                  <div class="mt-5 pt-4 border-t border-white/15 flex flex-wrap items-center gap-2.5 text-xs">
                    <button
                      type="button"
                      id="itin-save-note-btn"
                      ${builderState.savingNote ? 'disabled' : ''}
                      class="px-3.5 py-2 rounded-xl bg-[#D97736] hover:bg-[#c5672a] disabled:opacity-60 text-white font-semibold transition-colors whitespace-nowrap"
                    >
                      ${builderState.savingNote ? 'Saving...' : 'Save to Travel Notes'}
                    </button>
                    <button
                      type="button"
                      id="itin-copy-btn"
                      class="px-3.5 py-2 rounded-xl bg-white/12 hover:bg-white/20 text-white font-semibold transition-colors whitespace-nowrap"
                    >
                      Copy Schedule
                    </button>
                    <button
                      type="button"
                      id="itin-export-doc-btn"
                      class="px-3.5 py-2 rounded-xl bg-white/12 hover:bg-white/20 text-white font-semibold transition-colors whitespace-nowrap"
                    >
                      Export to Google Docs
                    </button>
                    <button
                      type="button"
                      id="itin-reset-btn"
                      class="ml-auto text-emerald-200 hover:text-white underline underline-offset-4 whitespace-nowrap"
                    >
                      Start Over
                    </button>
                  </div>
                </div>

                <!-- Interactive Day Selector Tabs -->
                <div class="px-6 py-3.5 bg-[#F8FAF7] border-b border-stone-200/80 flex items-center gap-2 overflow-x-auto">
                  ${itin.days
                    .map(
                      (d) => `
                    <button
                      type="button"
                      data-itin-day-tab="${d.dayNumber}"
                      class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        builderState.activeDay === d.dayNumber
                          ? 'bg-[#1E5631] text-white'
                          : 'bg-white border border-stone-200 text-stone-700 hover:border-[#1E5631]'
                      }"
                    >
                      Day ${d.dayNumber}
                    </button>
                  `
                    )
                    .join('')}
                  <button
                    type="button"
                    data-itin-day-tab="all"
                    class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      builderState.activeDay === 'all'
                        ? 'bg-[#1E5631] text-white'
                        : 'bg-white border border-stone-200 text-stone-700 hover:border-[#1E5631]'
                    }"
                  >
                    All Days
                  </button>
                </div>

                <!-- Day Timeline Body -->
                <div class="p-6 space-y-8">
                  ${visibleDays
                    .map(
                      (day) => `
                    <div>
                      <div class="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-stone-100">
                        <div>
                          <div class="text-xs font-mono font-semibold text-[#6B4F3B]">DAY ${day.dayNumber}</div>
                          <h4 class="font-display text-xl font-semibold text-[#1A241E] mt-0.5">${escapeHtml(day.theme)}</h4>
                          <p class="text-xs text-stone-600 mt-1">${escapeHtml(day.summary)}</p>
                        </div>
                        ${
                          day.recommendedStay
                            ? `<div class="text-xs text-stone-500">Stay: <span class="font-semibold text-[#1A241E]">${escapeHtml(day.recommendedStay)}</span></div>`
                            : ''
                        }
                      </div>

                      <div class="mt-5 ml-1.5">
                        ${day.stops.map((stop, idx) => renderStopCard(day.dayNumber, stop, idx)).join('')}
                      </div>
                    </div>
                  `
                    )
                    .join('')}

                  <!-- Quick AI Refinement Bar -->
                  <form id="itin-refine-form" class="pt-6 border-t border-stone-200 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <label for="itin-refine-input" class="text-xs font-semibold text-[#1A241E]">
                        Refine this schedule with Gemini
                      </label>
                      <div class="flex flex-wrap items-center gap-2 text-xs text-[#1E5631]">
                        ${['Make it slower paced', 'Add more local food stops', 'Lower total budget']
                          .map(
                            (quick) => `
                          <button
                            type="button"
                            data-itin-quick-refine="${escapeHtml(quick)}"
                            ${builderState.refining ? 'disabled' : ''}
                            class="hover:underline decoration-[#1E5631]/40 underline-offset-4 disabled:opacity-50"
                          >
                            ${escapeHtml(quick)}
                          </button>
                        `
                          )
                          .join('<span aria-hidden="true" class="text-stone-300">·</span>')}
                      </div>
                    </div>
                    <div class="flex flex-col sm:flex-row gap-2">
                      <input
                        id="itin-refine-input"
                        type="text"
                        value="${escapeHtml(builderState.refinementDraft)}"
                        placeholder="e.g., Replace Day 2 afternoon with a hands-on pottery studio..."
                        class="flex-1 px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1E5631]/25"
                      />
                      <button
                        type="submit"
                        ${builderState.refining ? 'disabled' : ''}
                        class="px-5 py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                      >
                        ${builderState.refining ? 'Refining...' : 'Refine Plan'}
                      </button>
                    </div>
                  </form>

                  <!-- Packing & Etiquette Tips -->
                  ${
                    itin.packingTips.length > 0
                      ? `
                      <div class="rounded-xl bg-[#F8FAF7] border border-stone-200/80 p-4">
                        <div class="text-xs font-semibold text-[#6B4F3B]">Local Packing &amp; Etiquette Notes</div>
                        <ul class="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-stone-600">
                          ${itin.packingTips
                            .map((tip) => `<li class="leading-relaxed">· ${escapeHtml(tip)}</li>`)
                            .join('')}
                        </ul>
                      </div>
                    `
                      : ''
                  }
                </div>
              </div>
            `
        }
      </div>
    </div>
  `;
}

export function bindItineraryBuilderEvents(root: HTMLElement) {
  const form = root.querySelector('#itin-builder-form') as HTMLFormElement | null;
  if (!form || form.dataset.itinBound === '1') return;
  form.dataset.itinBound = '1';

  const regionSel = root.querySelector('#itin-region') as HTMLSelectElement | null;
  regionSel?.addEventListener('change', () => {
    builderState.region = regionSel.value;
  });

  const travelersInput = root.querySelector('#itin-travelers') as HTMLInputElement | null;
  travelersInput?.addEventListener('input', () => {
    builderState.travelers = Math.max(1, Math.min(12, Number(travelersInput.value) || 2));
  });

  const notesInput = root.querySelector('#itin-notes') as HTMLTextAreaElement | null;
  notesInput?.addEventListener('input', () => {
    builderState.notes = notesInput.value;
  });

  root.querySelectorAll('[data-itin-days]').forEach((btn) => {
    btn.addEventListener('click', () => {
      builderState.days = Number(btn.getAttribute('data-itin-days')) || 3;
      notifyStore();
    });
  });

  root.querySelectorAll('[data-itin-budget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-itin-budget');
      if (val === 'Value' || val === 'Balanced' || val === 'Comfort') {
        builderState.budgetTier = val;
        notifyStore();
      }
    });
  });

  root.querySelectorAll('[data-itin-pace]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-itin-pace');
      if (val === 'Relaxed' || val === 'Balanced' || val === 'Active') {
        builderState.pace = val;
        notifyStore();
      }
    });
  });

  root.querySelectorAll('[data-itin-interest]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = btn.getAttribute('data-itin-interest');
      if (!item) return;
      if (builderState.interests.includes(item)) {
        if (builderState.interests.length > 1) {
          builderState.interests = builderState.interests.filter((x) => x !== item);
        }
      } else {
        builderState.interests = [...builderState.interests, item];
      }
      notifyStore();
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (regionSel) builderState.region = regionSel.value;
    if (travelersInput) {
      builderState.travelers = Math.max(1, Math.min(12, Number(travelersInput.value) || 2));
    }
    if (notesInput) builderState.notes = notesInput.value;
    await runItineraryGeneration();
  });

  // One-click starter presets
  root.querySelectorAll('[data-itin-preset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-itin-preset');
      const preset = STARTER_PRESETS.find((p) => p.id === id);
      if (!preset) return;
      builderState.region = preset.region;
      builderState.days = preset.days;
      builderState.travelers = preset.travelers;
      builderState.budgetTier = preset.budgetTier;
      builderState.pace = preset.pace;
      builderState.interests = [...preset.interests];
      builderState.notes = preset.notes;
      await runItineraryGeneration();
    });
  });

  // Day tab switches
  root.querySelectorAll('[data-itin-day-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-itin-day-tab');
      builderState.activeDay = val === 'all' ? 'all' : Number(val) || 1;
      notifyStore();
    });
  });

  // Stop completion checkboxes
  root.querySelectorAll('[data-itin-toggle-stop]').forEach((el) => {
    el.addEventListener('change', () => {
      const key = el.getAttribute('data-itin-toggle-stop');
      if (!key) return;
      builderState.completedStops[key] = (el as HTMLInputElement).checked;
      notifyStore();
    });
  });

  // View / Book matched portal listings directly from the itinerary
  root.querySelectorAll('[data-itin-open-listing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [kind, id] = (btn.getAttribute('data-itin-open-listing') || '').split(':');
      if (!id) return;
      if (kind === 'destination') navigate('destination-detail', id);
      else if (kind === 'homestay') navigate('homestay-detail', id);
      else if (kind === 'guide') navigate('guide-detail', id);
      else if (kind === 'experience') navigate('business-detail', id);
    });
  });

  root.querySelectorAll('[data-itin-book-listing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [kind, id] = (btn.getAttribute('data-itin-book-listing') || '').split(':');
      if (kind === 'homestay') {
        const h = appState.homestays.find((x) => x.id === id);
        if (!h) return;
        startBookingFlow({
          listingId: h.id,
          listingType: 'homestay',
          listingTitle: h.name,
          ownerId: h.ownerId,
          unitPrice: h.pricePerNight,
          location: h.location,
          imageUrl: h.imageUrl,
          maxGuests: h.guestCapacity,
        });
      } else if (kind === 'guide') {
        const g = appState.guides.find((x) => x.id === id);
        if (!g) return;
        startBookingFlow({
          listingId: g.id,
          listingType: 'guide',
          listingTitle: `Guided Tour with ${g.name}`,
          ownerId: g.ownerId,
          unitPrice: g.pricePerTour,
          location: g.location,
          imageUrl: g.imageUrl,
          maxGuests: 10,
        });
      } else if (kind === 'experience') {
        const exp = appState.experiences.find((x) => x.id === id);
        if (!exp) return;
        startBookingFlow({
          listingId: exp.id,
          listingType: 'experience',
          listingTitle: exp.businessName,
          ownerId: exp.ownerId,
          unitPrice: exp.pricing,
          location: exp.location,
          imageUrl: exp.imageUrl,
          maxGuests: 15,
        });
      }
    });
  });

  // Quick Refine & Refine Form
  const refineInput = root.querySelector('#itin-refine-input') as HTMLInputElement | null;
  refineInput?.addEventListener('input', () => {
    builderState.refinementDraft = refineInput.value;
  });

  const refineForm = root.querySelector('#itin-refine-form') as HTMLFormElement | null;
  refineForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const instruction = (refineInput?.value || builderState.refinementDraft).trim();
    if (!instruction) {
      showToast('Describe what you would like to change in the schedule.', 'info');
      return;
    }
    await runItineraryGeneration(instruction);
  });

  root.querySelectorAll('[data-itin-quick-refine]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const instruction = btn.getAttribute('data-itin-quick-refine') || '';
      if (!instruction) return;
      builderState.refinementDraft = instruction;
      await runItineraryGeneration(instruction);
    });
  });

  // Save to Travel Notes (Firestore)
  root.querySelector('#itin-save-note-btn')?.addEventListener('click', async () => {
    const itin = builderState.itinerary;
    if (!itin) return;
    if (!appState.user) {
      showToast('Sign in to save custom itineraries to your Travel Notes.', 'info');
      navigate('login');
      return;
    }
    builderState.savingNote = true;
    notifyStore();
    try {
      await saveTravelNote({
        userId: appState.user.uid,
        title: `${itin.title} (${itin.durationDays} Days)`,
        destination: itin.region,
        content: formatItineraryPlainText(itin).slice(0, 3900),
      });
      await refreshSignedInUserData();
      showToast('Saved itinerary to your Travel Notes.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save travel note.', 'error');
    } finally {
      builderState.savingNote = false;
      notifyStore();
    }
  });

  // Copy Schedule
  root.querySelector('#itin-copy-btn')?.addEventListener('click', async () => {
    const itin = builderState.itinerary;
    if (!itin) return;
    try {
      await navigator.clipboard.writeText(formatItineraryPlainText(itin));
      showToast('Itinerary copied to clipboard.', 'success');
    } catch {
      showToast('Copy failed. Please check browser clipboard permissions.', 'error');
    }
  });

  // Export to Google Docs (explicit confirmation required)
  root.querySelector('#itin-export-doc-btn')?.addEventListener('click', async () => {
    const itin = builderState.itinerary;
    if (!itin) return;
    if (!getWorkspaceAccessToken()) {
      showToast('Connect Google Workspace on the Workspace Hub or Sign in with Google to export Docs.', 'info');
      navigate('workspace-hub');
      return;
    }
    const ok = await openConfirmModal({
      title: 'Export Itinerary to Google Docs',
      description: `Create a new Google Doc titled "${itin.title}" with your complete ${itin.durationDays}-day local schedule?`,
      confirmLabel: 'Create Google Doc',
    });
    if (!ok) return;
    try {
      const docRes = await createTravelItineraryDoc({
        title: `${itin.title} — Local Travel Schedule`,
        bodyText: formatItineraryPlainText(itin),
        confirmed: true,
      });
      showToast(`Google Doc created (${docRes.documentId.slice(0, 8)}...).`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google Docs export failed.', 'error');
    }
  });

  // Start Over
  root.querySelector('#itin-reset-btn')?.addEventListener('click', () => {
    builderState.itinerary = null;
    builderState.error = null;
    builderState.completedStops = {};
    builderState.refinementDraft = '';
    notifyStore();
  });
}
