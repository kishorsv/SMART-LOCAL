import {
  FAQ_ITEMS,
  FEATURED_PACKAGES,
  PORTAL_IMAGES,
  SEASONAL_RECOMMENDATIONS,
  SPECIAL_OFFERS,
  TESTIMONIALS,
} from '../data/catalog.ts';
import { runSemanticEmbedSearch } from '../services/aiService.ts';
import { createSupportInquiry } from '../services/firebaseService.ts';
import {
  appState,
  isWishlisted,
  navigate,
  notifyStore,
  startBookingFlow,
  toggleWishlistItem,
} from '../state/store.ts';
import {
  getQrTargetForGuide,
  getQrTargetForHomestay,
  openBookingQrModal,
} from '../utils/bookingQr.ts';
import {
  convertCurrency,
  formatCurrencyCode,
  getPortalDisplayCurrency,
} from '../services/currencyService.ts';
import {
  escapeHtml,
  formatCurrency,
  readFileAsBase64,
  renderStars,
  showToast,
} from '../utils/ui.ts';
import {
  bindAudioGuideEvents,
  renderAudioGuideWidget,
  teardownAudioGuide,
} from './audioGuideWidget.ts';
import {
  bindCurrencyConverterEvents,
  renderCurrencyConverterWidget,
  renderPortalCurrencyBar,
} from './currencyConverterWidget.ts';
import {
  bindItineraryBuilderEvents,
  renderItineraryBuilderWidget,
} from './itineraryWidget.ts';
import { openAudioGuideTab, openCurrencyConverterTab } from './smartModules.ts';
import type { PageRoute } from '../types.ts';

let semanticScores: Record<string, number> = {};
let semanticLoading = false;
let showInlineConverter = false;
let showInlineAudioGuide = false;

function allLocations(): string[] {
  const set = new Set<string>();
  appState.destinations.forEach((d) => set.add(d.region));
  appState.homestays.forEach((h) => set.add(h.location));
  appState.guides.forEach((g) => set.add(g.location));
  appState.experiences.forEach((e) => set.add(e.location));
  return Array.from(set).sort();
}

let homeDestRegion = 'all';

export function renderHomePage(): string {
  const regions = ['all', ...Array.from(new Set(appState.destinations.map((d) => d.region)))];
  const filteredDests = appState.destinations
    .filter((d) => homeDestRegion === 'all' || d.region === homeDestRegion)
    .slice(0, 4);
  const featuredHomes = appState.homestays.slice(0, 3);
  const featuredGuides = appState.guides.slice(0, 3);
  const featuredExps = appState.experiences.slice(0, 4);
  const recentlyViewed = appState.recentlyViewedIds
    .map((id) => appState.destinations.find((d) => d.id === id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d));

  return `
    <!-- Full-bleed Editorial Hero -->
    <section class="relative overflow-hidden bg-[#102618] text-white">
      <div class="absolute inset-0 bg-gradient-to-br from-[#163824] to-[#0D2114]">
        <img
          src="${PORTAL_IMAGES.hero}"
          alt="Lush highland tea terraces and cedar homestays at golden hour"
          referrerpolicy="no-referrer"
          class="w-full h-full object-cover opacity-60"
        />
      </div>
      <div class="absolute inset-0 bg-gradient-to-t from-[#0C1F13]/92 via-[#0C1F13]/55 to-[#0C1F13]/30"></div>

      <div class="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-20 pb-16 lg:pt-28 lg:pb-24">
        <div class="max-w-3xl">
          <p class="text-sm font-medium text-emerald-200 tracking-wide">
            Community Tourism Network · Wayanad, Munnar, Coorg &amp; Nilgiris
          </p>
          <h1 class="font-display headline-balance text-[clamp(2.35rem,4.6vw,3.85rem)] font-semibold tracking-tight leading-[1.07] mt-3">
            Travel Deeply with Local Hosts, Naturalists &amp; Village Artisans
          </h1>
          <p class="mt-5 text-base sm:text-lg text-emerald-50/90 max-w-2xl leading-relaxed">
            Discover family-run eco-homestays, certified regional tour guides, and living craft workshops—planned and booked directly with the communities who steward these landscapes.
          </p>

          <!-- Multi-Field Unified Search Bar -->
          <form
            id="home-search-form"
            class="mt-8 bg-white rounded-2xl p-2 shadow-2xl grid grid-cols-1 md:grid-cols-12 gap-2 text-[#1A241E]"
          >
            <input
              id="home-search-input"
              type="text"
              aria-label="Search destinations, homestays, tour guides, or workshops"
              placeholder="Search waterfalls, cedar homestays, birding guides, pottery..."
              value="${escapeHtml(appState.searchFilters.query)}"
              class="md:col-span-5 px-4 py-3 text-sm rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1E5631]/30"
            />
            <select
              id="home-search-region"
              aria-label="Filter by region"
              class="md:col-span-3 px-3.5 py-3 text-sm rounded-xl bg-[#F4F7F2] border border-stone-200 focus:outline-none"
            >
              <option value="all">All Regions</option>
              ${allLocations()
                .map((loc) => `<option value="${escapeHtml(loc)}">${escapeHtml(loc)}</option>`)
                .join('')}
            </select>
            <select
              id="home-search-type"
              aria-label="Filter by listing type"
              class="md:col-span-2 px-3 py-3 text-sm rounded-xl bg-[#F4F7F2] border border-stone-200 focus:outline-none"
            >
              <option value="all">Everything</option>
              <option value="destination">Destinations</option>
              <option value="homestay">Homestays</option>
              <option value="guide">Tour Guides</option>
              <option value="experience">Culture</option>
            </select>
            <button
              type="submit"
              class="md:col-span-2 px-5 py-3 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-sm transition-colors whitespace-nowrap"
            >
              Search
            </button>
          </form>

          <!-- Quick Discovery Prompts & Secondary Actions -->
          <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-emerald-100/85">
            <span class="text-emerald-200/75">Popular searches:</span>
            ${['Waterfall', 'Cedar Homestay', 'Pottery', 'Tea Ridge', 'Spice Feast']
              .map(
                (term) =>
                  `<button type="button" data-quick-search="${term}" class="hover:text-white underline decoration-white/35 underline-offset-4 transition-colors whitespace-nowrap">${term}</button>`
              )
              .join('<span aria-hidden="true" class="text-white/30">·</span>')}
          </div>

          <div class="mt-7 flex flex-wrap items-center gap-4 text-sm">
            <button data-scroll-to="home-itinerary" class="px-5 py-2.5 rounded-xl bg-[#D97736] hover:bg-[#c36629] text-white font-semibold transition-colors whitespace-nowrap">
              Build Custom Itinerary
            </button>
            <button data-scroll-to="home-homestays" class="text-emerald-50 hover:text-white font-medium underline decoration-white/40 underline-offset-4 whitespace-nowrap">
              Featured Stays
            </button>
            <span aria-hidden="true" class="text-white/30">·</span>
            <button data-nav="map-explorer" class="text-emerald-50 hover:text-white font-medium underline decoration-white/40 underline-offset-4 whitespace-nowrap">
              Interactive Map
            </button>
            <span aria-hidden="true" class="text-white/30">·</span>
            <button data-launch-xr class="text-emerald-50 hover:text-white font-medium underline decoration-white/40 underline-offset-4 whitespace-nowrap">
              3D Valley Showcase
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Smooth In-Page Section Navigator -->
    <nav aria-label="Homepage sections" class="bg-white border-b border-stone-200/80">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-6 overflow-x-auto">
        <div class="flex items-center gap-6 text-sm text-stone-600">
          <button data-scroll-to="home-destinations" class="hover:text-[#1E5631] font-medium transition-colors whitespace-nowrap shrink-0">Popular Destinations</button>
          <span aria-hidden="true" class="text-stone-300">·</span>
          <button data-scroll-to="home-itinerary" class="hover:text-[#1E5631] font-medium transition-colors whitespace-nowrap shrink-0">Trip Planner</button>
          <span aria-hidden="true" class="text-stone-300">·</span>
          <button data-scroll-to="home-homestays" class="hover:text-[#1E5631] font-medium transition-colors whitespace-nowrap shrink-0">Featured Homestays</button>
          <span aria-hidden="true" class="text-stone-300">·</span>
          <button data-scroll-to="home-guides" class="hover:text-[#1E5631] font-medium transition-colors whitespace-nowrap shrink-0">Local Tour Guides</button>
          <span aria-hidden="true" class="text-stone-300">·</span>
          <button data-scroll-to="home-culture" class="hover:text-[#1E5631] font-medium transition-colors whitespace-nowrap shrink-0">Cultural Experiences</button>
          <span aria-hidden="true" class="text-stone-300">·</span>
          <button data-scroll-to="home-packages" class="hover:text-[#1E5631] font-medium transition-colors whitespace-nowrap shrink-0">Packages</button>
          <span aria-hidden="true" class="text-stone-300">·</span>
          <button data-scroll-to="home-testimonials" class="hover:text-[#1E5631] font-medium transition-colors whitespace-nowrap shrink-0">Guest Reviews</button>
        </div>
        <div class="hidden lg:flex items-center gap-2 text-xs font-mono tabular-nums text-stone-500 whitespace-nowrap shrink-0">
          <span>${appState.destinations.length} Destinations</span>
          <span aria-hidden="true">/</span>
          <span>${appState.homestays.length} Stays</span>
          <span aria-hidden="true">/</span>
          <span>${appState.guides.length} Certified Guides</span>
        </div>
      </div>
    </nav>

    <!-- 01. Popular Local Destinations (Asymmetric Editorial Showcase) -->
    <section id="home-destinations" class="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-sm font-medium text-[#6B4F3B]">01. Popular Destinations</p>
          <h2 class="font-display headline-balance text-3xl sm:text-4xl font-semibold text-[#1A241E] mt-1">
            Sanctuaries, Ridges &amp; Living Villages
          </h2>
        </div>
        <button data-nav="destinations" class="text-sm font-semibold text-[#1E5631] hover:underline whitespace-nowrap shrink-0">
          Browse all destinations &rarr;
        </button>
      </div>

      <!-- Interactive Region Segmented Filter -->
      <div class="mt-6 flex flex-wrap items-center gap-1.5 p-1 bg-stone-200/60 rounded-xl w-fit">
        ${regions
          .map(
            (reg) => `
          <button
            type="button"
            data-home-region="${escapeHtml(reg)}"
            class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              homeDestRegion === reg
                ? 'bg-white text-[#1A241E] shadow-xs'
                : 'text-stone-600 hover:text-[#1A241E]'
            }"
          >
            ${reg === 'all' ? 'All Regions' : escapeHtml(reg)}
          </button>
        `
          )
          .join('')}
      </div>

      <div class="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        ${filteredDests
          .map((d, idx) => {
            const isLead = idx === 0 && filteredDests.length >= 3;
            return `
            <article class="card-lift bg-white rounded-2xl border border-stone-200/90 overflow-hidden flex flex-col ${
              isLead ? 'md:col-span-2' : ''
            }">
              <div class="relative ${isLead ? 'aspect-[16/9]' : 'aspect-[4/3]'} bg-stone-100 overflow-hidden cursor-pointer" data-open-dest="${escapeHtml(d.id)}">
                <img src="${d.imageUrl}" alt="${escapeHtml(d.name)}" referrerpolicy="no-referrer" class="card-img-zoom w-full h-full object-cover" />
              </div>
              <div class="p-5 flex-1 flex flex-col">
                <div class="flex items-center gap-2 text-xs text-stone-500">
                  <span class="font-medium text-[#6B4F3B]">${escapeHtml(d.region)}</span>
                  <span aria-hidden="true">·</span>
                  <span>${escapeHtml(d.category)}</span>
                  <span aria-hidden="true">·</span>
                  <span class="font-mono tabular-nums text-[#1E5631] font-semibold">★ ${d.rating.toFixed(1)}</span>
                </div>
                <h3 class="font-display ${isLead ? 'text-2xl' : 'text-lg'} font-semibold mt-1.5 text-[#1A241E] cursor-pointer hover:text-[#1E5631] transition-colors" data-open-dest="${escapeHtml(d.id)}">
                  ${escapeHtml(d.name)}
                </h3>
                <p class="text-sm text-stone-600 mt-2 ${isLead ? 'line-clamp-3' : 'line-clamp-2'} flex-1 leading-relaxed">${escapeHtml(d.description)}</p>
                <div class="mt-4 pt-3.5 border-t border-stone-100 flex items-center justify-between text-xs">
                  <span class="text-stone-500 font-mono tabular-nums">${d.entryFee > 0 ? `Entry ${formatCurrency(d.entryFee)}` : 'Free Community Entry'}</span>
                  <button data-open-dest="${escapeHtml(d.id)}" class="font-semibold text-[#1E5631] hover:underline whitespace-nowrap">Explore Details &rarr;</button>
                </div>
              </div>
            </article>
          `;
          })
          .join('')}
      </div>
    </section>

    <!-- Gemini-Powered Interactive Trip Itinerary Builder -->
    <section id="home-itinerary" class="scroll-mt-20 bg-[#EEF3EC] border-t border-stone-200/80 py-16 lg:py-20">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="flex flex-wrap items-end justify-between gap-4 mb-9">
          <div class="max-w-2xl">
            <p class="text-sm font-medium text-[#6B4F3B]">Gemini Interactive Trip Planner</p>
            <h2 class="font-display headline-balance text-3xl sm:text-4xl font-semibold text-[#1A241E] mt-1">
              Generate a Custom Day-by-Day Local Travel Schedule
            </h2>
            <p class="text-sm text-stone-600 mt-2 leading-relaxed">
              Tailor your route across local waterfalls, village workshops, eco-homestays, and certified guides—complete with estimated budgets, insider host tips, and direct booking links.
            </p>
          </div>
          <button data-nav="ai-studio" class="text-sm font-semibold text-[#1E5631] hover:underline whitespace-nowrap shrink-0">
            Open Full Smart Tools Suite &rarr;
          </button>
        </div>

        ${renderItineraryBuilderWidget()}
      </div>
    </section>

    <!-- 02. Featured Eco-Homestays -->
    <section id="home-homestays" class="scroll-mt-20 bg-white border-y border-stone-200/75 py-16 lg:py-20">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p class="text-sm font-medium text-[#6B4F3B]">02. Featured Homestays</p>
            <h2 class="font-display headline-balance text-3xl sm:text-4xl font-semibold text-[#1A241E] mt-1">
              Stay with Welcoming Local Families
            </h2>
          </div>
          <button data-nav="homestays" class="text-sm font-semibold text-[#1E5631] hover:underline whitespace-nowrap shrink-0">
            Browse all homestays &rarr;
          </button>
        </div>

        <div class="mt-9 grid grid-cols-1 md:grid-cols-3 gap-7">
          ${featuredHomes
            .map((h) => {
              const saved = Boolean(isWishlisted(h.id));
              return `
              <article class="card-lift bg-[#F8FAF7] rounded-2xl border border-stone-200 overflow-hidden flex flex-col">
                <div class="aspect-[4/3] bg-stone-100 overflow-hidden cursor-pointer" data-open-homestay="${escapeHtml(h.id)}">
                  <img src="${h.imageUrl}" alt="${escapeHtml(h.name)}" referrerpolicy="no-referrer" class="card-img-zoom w-full h-full object-cover" />
                </div>
                <div class="p-5 flex-1 flex flex-col">
                  <div class="flex items-center justify-between gap-2 text-xs text-stone-500">
                    <span class="truncate">${escapeHtml(h.location)} · Up to ${h.guestCapacity} guests</span>
                    <span class="font-mono tabular-nums font-semibold text-[#1E5631] shrink-0">★ ${h.rating.toFixed(1)}</span>
                  </div>
                  <h3 class="font-display text-xl font-semibold mt-1.5 text-[#1A241E] cursor-pointer hover:text-[#1E5631] transition-colors" data-open-homestay="${escapeHtml(h.id)}">
                    ${escapeHtml(h.name)}
                  </h3>
                  <p class="text-sm text-stone-600 mt-2 line-clamp-2 flex-1 leading-relaxed">${escapeHtml(h.description)}</p>
                  <div class="mt-3 text-xs text-stone-500 truncate">
                    ${escapeHtml(h.facilities.slice(0, 3).join(' · '))}
                  </div>
                  <div class="mt-5 pt-4 border-t border-stone-200/80 flex items-center justify-between gap-2">
                    <div>
                      <span class="font-mono tabular-nums text-lg font-semibold text-[#1A241E]">${formatCurrency(h.pricePerNight)}</span>
                      <span class="text-xs text-stone-500"> / night</span>
                    </div>
                    <div class="flex items-center gap-2">
                      <button data-qr-homestay="${escapeHtml(h.id)}" title="Generate Instant Booking QR Code" class="px-3 py-2 rounded-xl border border-stone-300 bg-white hover:border-[#1E5631] text-xs font-semibold text-stone-700 whitespace-nowrap">
                        QR
                      </button>
                      <button data-toggle-wish-home="${escapeHtml(h.id)}" class="px-3 py-2 rounded-xl border border-stone-300 bg-white hover:border-[#1E5631] text-xs font-semibold text-stone-700 whitespace-nowrap">
                        ${saved ? 'Saved' : 'Save'}
                      </button>
                      <button data-book-homestay="${escapeHtml(h.id)}" class="px-4 py-2 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold whitespace-nowrap">
                        Book Stay
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            `;
            })
            .join('')}
        </div>
      </div>
    </section>

    <!-- 03. Local Tour Guides -->
    <section id="home-guides" class="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-sm font-medium text-[#6B4F3B]">03. Local Tour Guides</p>
          <h2 class="font-display headline-balance text-3xl sm:text-4xl font-semibold text-[#1A241E] mt-1">
            Walk the Trails with Certified Storytellers
          </h2>
        </div>
        <button data-nav="guides" class="text-sm font-semibold text-[#1E5631] hover:underline whitespace-nowrap shrink-0">
          Meet all tour guides &rarr;
        </button>
      </div>

      <div class="mt-9 grid grid-cols-1 md:grid-cols-3 gap-7">
        ${featuredGuides
          .map(
            (g) => `
            <article class="card-lift bg-white rounded-2xl border border-stone-200 overflow-hidden flex flex-col">
              <div class="aspect-[4/3] bg-stone-100 overflow-hidden cursor-pointer" data-open-guide="${escapeHtml(g.id)}">
                <img src="${g.imageUrl}" alt="${escapeHtml(g.name)}" referrerpolicy="no-referrer" class="card-img-zoom w-full h-full object-cover" />
              </div>
              <div class="p-5 flex-1 flex flex-col">
                <div class="flex items-center justify-between gap-2 text-xs text-stone-500">
                  <span>${escapeHtml(g.location)} · ${g.experienceYears} yrs exp</span>
                  <span class="font-mono tabular-nums font-semibold text-[#1E5631]">★ ${g.rating.toFixed(1)} (${g.reviewCount})</span>
                </div>
                <h3 class="font-display text-xl font-semibold mt-1.5 text-[#1A241E] cursor-pointer hover:text-[#1E5631] transition-colors" data-open-guide="${escapeHtml(g.id)}">
                  ${escapeHtml(g.name)}
                </h3>
                <p class="text-sm text-stone-600 mt-2 line-clamp-2 flex-1 leading-relaxed">${escapeHtml(g.bio)}</p>
                <div class="mt-3 text-xs text-stone-500">
                  Languages: ${escapeHtml(g.languages.join(', '))}
                </div>
                <div class="mt-5 pt-4 border-t border-stone-100 flex items-center justify-between gap-2">
                  <span class="font-mono tabular-nums font-semibold text-base text-[#1A241E]">${formatCurrency(g.pricePerTour)} <span class="font-sans text-xs font-normal text-stone-500">/ tour</span></span>
                  <div class="flex items-center gap-2">
                    <button data-qr-guide="${escapeHtml(g.id)}" title="Generate Instant Booking QR Code" class="px-3 py-2 rounded-xl border border-stone-300 hover:border-[#1E5631] text-xs font-semibold text-stone-700 whitespace-nowrap">
                      QR
                    </button>
                    <button data-open-guide="${escapeHtml(g.id)}" class="px-3.5 py-2 rounded-xl border border-stone-300 hover:bg-stone-50 text-xs font-semibold whitespace-nowrap">
                      Profile
                    </button>
                    <button data-book-guide="${escapeHtml(g.id)}" class="px-4 py-2 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold whitespace-nowrap">
                      Book Guide
                    </button>
                  </div>
                </div>
              </div>
            </article>
          `
          )
          .join('')}
      </div>

      <!-- 04. Cultural Experiences & Local Businesses -->
      <div id="home-culture" class="scroll-mt-20 mt-20 pt-14 border-t border-stone-200/80">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p class="text-sm font-medium text-[#6B4F3B]">04. Cultural Experiences &amp; Local Businesses</p>
            <h2 class="font-display headline-balance text-3xl font-semibold text-[#1A241E] mt-1">
              Pottery Courtyards, Farm Feasts &amp; Folk Evenings
            </h2>
          </div>
          <button data-nav="experiences" class="text-sm font-semibold text-[#1E5631] hover:underline whitespace-nowrap shrink-0">
            View all cultural listings &rarr;
          </button>
        </div>

        ${renderPortalCurrencyBar('Artisan Workshops, Crafts & Homestays')}

        <div class="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          ${featuredExps
            .map(
              (e) => `
              <article class="card-lift bg-white rounded-2xl border border-stone-200 overflow-hidden flex flex-col">
                <div class="aspect-[4/3] bg-stone-100 overflow-hidden cursor-pointer" data-open-exp="${escapeHtml(e.id)}">
                  <img src="${e.imageUrl}" alt="${escapeHtml(e.businessName)}" referrerpolicy="no-referrer" class="card-img-zoom w-full h-full object-cover" />
                </div>
                <div class="p-5 flex-1 flex flex-col">
                  <div class="text-xs text-[#6B4F3B] font-medium">${escapeHtml(e.category)} · ${escapeHtml(e.location)}</div>
                  <h3 class="font-display text-lg font-semibold mt-1 text-[#1A241E] cursor-pointer hover:text-[#1E5631] transition-colors" data-open-exp="${escapeHtml(e.id)}">
                    ${escapeHtml(e.businessName)}
                  </h3>
                  <p class="text-sm text-stone-600 mt-2 line-clamp-2 flex-1">${escapeHtml(e.description)}</p>
                  <div class="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between">
                    <span class="font-mono tabular-nums text-sm font-semibold text-[#1A241E]">${formatCurrency(e.pricing)}</span>
                    <button data-open-exp="${escapeHtml(e.id)}" class="text-xs font-semibold text-[#1E5631] hover:underline whitespace-nowrap">Book / Enquire &rarr;</button>
                  </div>
                </div>
              </article>
            `
            )
            .join('')}
        </div>
      </div>
    </section>

    <!-- 05. Curated Tourism Packages & Seasonal Offers -->
    <section id="home-packages" class="scroll-mt-20 bg-[#143D22] text-white py-16 lg:py-20">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p class="text-sm font-medium text-emerald-200">05. Curated Journeys</p>
            <h2 class="font-display headline-balance text-3xl sm:text-4xl font-semibold mt-1">
              Featured Tourism Packages &amp; Seasonal Offers
            </h2>
          </div>
          <div class="text-xs text-emerald-200 font-mono">
            Test promo codes: ${SPECIAL_OFFERS.map((o) => o.code).join(' · ')}
          </div>
        </div>

        <div class="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
          ${FEATURED_PACKAGES.map(
            (pkg) => `
            <article class="bg-white/8 border border-white/15 rounded-2xl overflow-hidden flex flex-col">
              <div class="h-44 bg-[#0D2114] overflow-hidden">
                <img src="${pkg.imageUrl}" alt="${escapeHtml(pkg.title)}" referrerpolicy="no-referrer" class="w-full h-full object-cover" />
              </div>
              <div class="p-5 flex-1 flex flex-col">
                <div class="text-xs text-emerald-200 font-medium">${escapeHtml(pkg.duration)} · ${escapeHtml(pkg.region)}</div>
                <h3 class="font-display text-xl font-semibold mt-1">${escapeHtml(pkg.title)}</h3>
                <ul class="mt-3 space-y-1.5 text-xs text-emerald-50/85 flex-1">
                  ${pkg.includes.map((inc) => `<li>· ${escapeHtml(inc)}</li>`).join('')}
                </ul>
                <div class="mt-5 pt-4 border-t border-white/15 flex items-center justify-between">
                  <div>
                    <span class="font-mono tabular-nums text-xl font-semibold">${formatCurrency(pkg.price)}</span>
                    <span class="font-mono tabular-nums text-xs text-emerald-200/70 line-through ml-1.5">${formatCurrency(pkg.originalPrice)}</span>
                  </div>
                  <button data-book-package="${escapeHtml(pkg.id)}" class="px-4 py-2 rounded-xl bg-[#D97736] hover:bg-[#c5672a] text-white text-xs font-semibold whitespace-nowrap">
                    Book Package
                  </button>
                </div>
              </div>
            </article>
          `
          ).join('')}
        </div>

        <div class="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4">
          ${SEASONAL_RECOMMENDATIONS.map(
            (s) => `
            <div class="rounded-xl bg-black/20 border border-white/10 p-4">
              <div class="text-xs font-mono text-amber-300">${escapeHtml(s.season)}</div>
              <div class="font-semibold text-sm mt-1">${escapeHtml(s.title)}</div>
              <p class="text-xs text-emerald-100/80 mt-1 leading-relaxed">${escapeHtml(s.highlight)}</p>
            </div>
          `
          ).join('')}
        </div>
      </div>
    </section>

    <!-- 06. Customer Testimonials & Verified Proof -->
    <section id="home-testimonials" class="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
      <div class="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p class="text-sm font-medium text-[#6B4F3B]">06. Traveler Stories</p>
          <h2 class="font-display headline-balance text-3xl sm:text-4xl font-semibold text-[#1A241E] mt-1">
            What Guests Say About Our Local Hosts
          </h2>
        </div>
        <div class="flex items-center gap-6 text-sm text-stone-600 border-l border-stone-200 pl-6">
          <div>
            <div class="font-mono tabular-nums text-xl font-semibold text-[#1E5631]">4.9 / 5.0</div>
            <div class="text-xs text-stone-500">Average guest rating</div>
          </div>
          <div>
            <div class="font-mono tabular-nums text-xl font-semibold text-[#1E5631]">100%</div>
            <div class="text-xs text-stone-500">Verified completed stays</div>
          </div>
        </div>
      </div>

      <div class="mt-9 grid grid-cols-1 md:grid-cols-3 gap-6">
        ${TESTIMONIALS.map(
          (t) => `
          <blockquote class="bg-white rounded-2xl border border-stone-200 p-6 flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between text-xs text-stone-500">
                <span class="text-[#D97736] tracking-widest text-sm" aria-label="${t.rating} out of 5 stars">${renderStars(t.rating)}</span>
                <span>Verified Stay</span>
              </div>
              <p class="text-sm text-stone-700 mt-4 leading-relaxed">“${escapeHtml(t.quote)}”</p>
            </div>
            <footer class="mt-6 pt-4 border-t border-stone-100">
              <div class="text-sm font-semibold text-[#1A241E]">${escapeHtml(t.name)}</div>
              <div class="text-xs text-stone-500 mt-0.5">${escapeHtml(t.location)} · ${escapeHtml(t.stay)}</div>
            </footer>
          </blockquote>
        `
        ).join('')}
      </div>

      ${
        recentlyViewed.length > 0
          ? `
          <div class="mt-14 pt-10 border-t border-stone-200/80">
            <h3 class="font-display text-xl font-semibold text-[#1A241E]">Recently Viewed Destinations</h3>
            <div class="mt-4 flex flex-wrap gap-3">
              ${recentlyViewed
                .map(
                  (d) => `
                  <button data-open-dest="${escapeHtml(d.id)}" class="flex items-center gap-3 bg-white border border-stone-200 rounded-xl p-2 pr-4 hover:border-[#1E5631] transition-colors">
                    <img src="${d.imageUrl}" alt="${escapeHtml(d.name)}" referrerpolicy="no-referrer" class="w-11 h-11 rounded-lg object-cover" />
                    <div class="text-left">
                      <div class="text-sm font-semibold text-[#1A241E]">${escapeHtml(d.name)}</div>
                      <div class="text-xs text-stone-500">${escapeHtml(d.region)}</div>
                    </div>
                  </button>
                `
                )
                .join('')}
            </div>
          </div>
          `
          : ''
      }

      <!-- Smart Trip Planning Tools -->
      <div class="mt-16 pt-12 border-t border-stone-200/80">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p class="text-sm font-medium text-[#6B4F3B]">Connected Planning Suite</p>
            <h2 class="font-display text-2xl sm:text-3xl font-semibold text-[#1A241E] mt-1">Plan Routes, Sync Trips &amp; Preview in 3D</h2>
          </div>
        </div>
        <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
          <button data-nav="map-explorer" class="text-left card-lift bg-white rounded-2xl border border-stone-200 p-5">
            <div class="text-xs font-semibold text-[#1E5631]">Google Maps</div>
            <h3 class="font-display text-lg font-semibold mt-1 text-[#1A241E]">Interactive Map &amp; Routes</h3>
            <p class="text-xs text-stone-600 mt-1.5 leading-relaxed">Inspect every homestay and reserve on Google Maps with real driving routes and nearby dining.</p>
          </button>
          <button data-open-audio-guide="" class="text-left card-lift bg-white rounded-2xl border border-stone-200 p-5">
            <div class="text-xs font-semibold text-[#D97736]">Voice Audio Guide</div>
            <h3 class="font-display text-lg font-semibold mt-1 text-[#1A241E]">Artisan Workshop Guide</h3>
            <p class="text-xs text-stone-600 mt-1.5 leading-relaxed">Hands-free spoken tours, craft stories, and Q&amp;A while exploring local workshops.</p>
          </button>
          <button data-open-currency-tool class="text-left card-lift bg-white rounded-2xl border border-stone-200 p-5">
            <div class="text-xs font-semibold text-[#1E5631]">Live FX Rates</div>
            <h3 class="font-display text-lg font-semibold mt-1 text-[#1A241E]">Local Currency Converter</h3>
            <p class="text-xs text-stone-600 mt-1.5 leading-relaxed">Convert craft market INR prices and homestay stays at real-time market exchange rates.</p>
          </button>
          <button data-nav="workspace-hub" class="text-left card-lift bg-white rounded-2xl border border-stone-200 p-5">
            <div class="text-xs font-semibold text-[#6B4F3B]">Google Workspace</div>
            <h3 class="font-display text-lg font-semibold mt-1 text-[#1A241E]">Calendar, Docs &amp; Sheets</h3>
            <p class="text-xs text-stone-600 mt-1.5 leading-relaxed">Sync confirmed stays to Calendar, export Docs itineraries, and log trip expenses to Sheets.</p>
          </button>
          <button data-launch-xr class="text-left card-lift bg-[#1E5631] text-white rounded-2xl p-5">
            <div class="text-xs font-semibold text-emerald-200">WebXR &amp; 3D</div>
            <h3 class="font-display text-lg font-semibold mt-1">3D Valley Explorer</h3>
            <p class="text-xs text-emerald-100/85 mt-1.5 leading-relaxed">Walk our interactive 3D Highland Valley diorama and collect six local heritage relics.</p>
          </button>
        </div>
      </div>
    </section>
  `;
}

export function renderDestinationsPage(): string {
  const activeCat = appState.searchFilters.category;
  const categories = ['all', 'Nature', 'Heritage', 'Village', 'Culinary', 'Adventure', 'Wellness'];
  const filtered = appState.destinations.filter(
    (d) => activeCat === 'all' || d.category === activeCat
  );

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Destination Explorer</p>
          <h1 class="font-display text-4xl font-semibold text-[#1A241E] mt-1">Explore Local Destinations</h1>
          <p class="text-sm text-stone-600 mt-2 max-w-2xl">Browse community-stewarded waterfalls, tea ridges, craft hamlets, and agro-sanctuaries with transparent visitor details.</p>
        </div>
        <button data-nav="map-explorer" class="px-4 py-2.5 rounded-xl bg-[#1E5631] text-white text-sm font-semibold hover:bg-[#143D22]">
          View on Google Map
        </button>
      </div>

      <div class="mt-8 flex flex-wrap gap-2 border-b border-stone-200 pb-4">
        ${categories
          .map(
            (cat) => `
            <button
              data-dest-cat="${cat}"
              class="px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeCat === cat
                  ? 'bg-[#1E5631] text-white'
                  : 'bg-white border border-stone-200 text-stone-700 hover:border-[#1E5631]'
              }"
            >
              ${cat === 'all' ? 'All Categories' : cat}
            </button>
          `
          )
          .join('')}
      </div>

      <div class="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        ${filtered
          .map(
            (d) => `
            <article class="card-lift bg-white rounded-2xl border border-stone-200 overflow-hidden flex flex-col">
              <div class="aspect-[4/3] overflow-hidden cursor-pointer" data-open-dest="${escapeHtml(d.id)}">
                <img src="${d.imageUrl}" alt="${escapeHtml(d.name)}" class="w-full h-full object-cover" />
              </div>
              <div class="p-5 flex-1 flex flex-col">
                <div class="flex items-center justify-between text-xs">
                  <span class="font-semibold text-[#6B4F3B]">${escapeHtml(d.category)} • ${escapeHtml(d.region)}</span>
                  <span class="font-mono text-[#1E5631]">★ ${d.rating.toFixed(1)}</span>
                </div>
                <h2 class="font-display text-xl font-semibold mt-1.5 cursor-pointer hover:text-[#1E5631]" data-open-dest="${escapeHtml(d.id)}">
                  ${escapeHtml(d.name)}
                </h2>
                <p class="text-sm text-stone-600 mt-2 line-clamp-2 flex-1">${escapeHtml(d.description)}</p>
                <div class="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between text-xs">
                  <span class="text-stone-500">Best time: ${escapeHtml(d.bestTimeToVisit.split('(')[0].trim())}</span>
                  <button data-open-dest="${escapeHtml(d.id)}" class="font-semibold text-[#1E5631] hover:underline">Explore &rarr;</button>
                </div>
              </div>
            </article>
          `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderDestinationDetailPage(): string {
  const dest =
    appState.destinations.find((d) => d.id === appState.selectedId) || appState.destinations[0];
  if (!dest) return `<div class="p-12 text-center">Destination not found.</div>`;
  const saved = Boolean(isWishlisted(dest.id));

  return `
    <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <button data-nav="destinations" class="text-xs font-semibold text-[#1E5631] hover:underline">&larr; Back to Destinations</button>

      <div class="mt-4 bg-white rounded-3xl border border-stone-200 overflow-hidden shadow-xs">
        <div class="aspect-[16/9] max-h-[420px] w-full overflow-hidden">
          <img src="${dest.imageUrl}" alt="${escapeHtml(dest.name)}" class="w-full h-full object-cover" />
        </div>
        <div class="p-6 sm:p-8">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div class="text-xs font-semibold uppercase tracking-wider text-[#6B4F3B]">
                ${escapeHtml(dest.category)} • ${escapeHtml(dest.region)} • ${escapeHtml(dest.seasonalTag)}
              </div>
              <h1 class="font-display text-3xl sm:text-4xl font-semibold mt-1 text-[#1A241E]">${escapeHtml(dest.name)}</h1>
              <div class="text-sm text-[#1E5631] font-mono mt-1">★ ${dest.rating.toFixed(1)} (${dest.reviewCount} visitor ratings)</div>
            </div>
            <div class="flex items-center gap-2.5">
              <button
                data-toggle-wish-dest="${escapeHtml(dest.id)}"
                class="px-4 py-2.5 rounded-xl border text-xs font-semibold ${
                  saved
                    ? 'bg-[#D97736]/15 border-[#D97736] text-[#9A4E1A]'
                    : 'border-stone-300 text-stone-700 hover:bg-stone-50'
                }"
              >
                ${saved ? 'Saved in Wishlist' : 'Save to Wishlist'}
              </button>
              <button data-nav="homestays" class="px-4 py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold">
                Find Nearby Homestays
              </button>
            </div>
          </div>

          <p class="mt-6 text-stone-700 leading-relaxed">${escapeHtml(dest.description)}</p>

          <div class="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#F8FAF7] rounded-2xl p-5 border border-stone-200/70">
            <div>
              <div class="text-xs uppercase tracking-wider text-stone-500 font-semibold">Best Time to Visit</div>
              <div class="text-sm font-medium mt-1">${escapeHtml(dest.bestTimeToVisit)}</div>
            </div>
            <div>
              <div class="text-xs uppercase tracking-wider text-stone-500 font-semibold">Entry Fee</div>
              <div class="text-sm font-mono font-semibold mt-1">${dest.entryFee > 0 ? formatCurrency(dest.entryFee) : 'Free entry'}</div>
            </div>
            <div>
              <div class="text-xs uppercase tracking-wider text-stone-500 font-semibold">Coordinates</div>
              <div class="text-sm font-mono mt-1">${dest.lat.toFixed(4)}, ${dest.lng.toFixed(4)}</div>
            </div>
          </div>

          <div class="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <h3 class="font-display text-lg font-semibold text-[#1A241E]">Key Attractions</h3>
              <ul class="mt-3 space-y-2 text-sm text-stone-600">
                ${dest.attractions.map((a) => `<li>• ${escapeHtml(a)}</li>`).join('')}
              </ul>
            </div>
            <div>
              <h3 class="font-display text-lg font-semibold text-[#1A241E]">Nearby Restaurants</h3>
              <ul class="mt-3 space-y-2 text-sm text-stone-600">
                ${dest.nearbyRestaurants.map((r) => `<li>• ${escapeHtml(r)}</li>`).join('')}
              </ul>
            </div>
            <div>
              <h3 class="font-display text-lg font-semibold text-[#1A241E]">Available Activities</h3>
              <ul class="mt-3 space-y-2 text-sm text-stone-600">
                ${dest.activities.map((a) => `<li>• ${escapeHtml(a)}</li>`).join('')}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderHomestaysPage(): string {
  const f = appState.searchFilters;
  const locations = allLocations();
  const filtered = appState.homestays.filter((h) => {
    if (f.location !== 'all' && h.location !== f.location) return false;
    if (h.pricePerNight > f.maxPrice) return false;
    if (f.availableOnly && !h.available) return false;
    if (f.category !== 'all' && !h.facilities.some((fac) => fac.toLowerCase().includes(f.category.toLowerCase()))) {
      return false;
    }
    return true;
  });

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Eco-Accommodations</p>
          <h1 class="font-display text-4xl font-semibold text-[#1A241E] mt-1">Local Homestays &amp; Farmstays</h1>
        </div>
        <button
          type="button"
          data-toggle-inline-converter
          class="px-4 py-2 rounded-xl border border-[#1E5631] text-[#1E5631] hover:bg-emerald-50 text-xs font-semibold transition-colors whitespace-nowrap"
        >
          ${showInlineConverter ? 'Hide Currency Converter' : 'Inline Currency Converter'}
        </button>
      </div>

      ${renderPortalCurrencyBar('Local Eco-Homestays')}

      ${
        showInlineConverter
          ? `<div class="mt-6">${renderCurrencyConverterWidget()}</div>`
          : ''
      }

      <!-- Filter Bar -->
      <div class="mt-6 bg-white rounded-2xl border border-stone-200 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 text-sm">
        <select id="hs-filter-loc" class="px-3 py-2 rounded-xl border border-stone-200 bg-[#F8FAF7]">
          <option value="all">All Locations</option>
          ${locations
            .map(
              (loc) =>
                `<option value="${escapeHtml(loc)}" ${f.location === loc ? 'selected' : ''}>${escapeHtml(loc)}</option>`
            )
            .join('')}
        </select>
        <select id="hs-filter-fac" class="px-3 py-2 rounded-xl border border-stone-200 bg-[#F8FAF7]">
          <option value="all">Any Facility</option>
          ${['Breakfast', 'Wi-Fi', 'Veranda', 'Garden', 'Parking', 'Fireplace']
            .map((fac) => `<option value="${fac}" ${f.category === fac ? 'selected' : ''}>${fac}</option>`)
            .join('')}
        </select>
        <div class="flex flex-col justify-center">
          <label class="text-xs text-stone-500">Max Price / Night: <strong class="font-mono">${formatCurrency(f.maxPrice)}</strong></label>
          <input id="hs-filter-price" type="range" min="40" max="500" step="10" value="${f.maxPrice}" class="accent-[#1E5631]" />
        </div>
        <label class="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F8FAF7] border border-stone-200 cursor-pointer">
          <input id="hs-filter-avail" type="checkbox" ${f.availableOnly ? 'checked' : ''} class="accent-[#1E5631]" />
          <span class="text-xs font-medium">Available Only</span>
        </label>
      </div>

      <div class="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        ${
          filtered.length === 0
            ? `<div class="col-span-full bg-white rounded-2xl border border-stone-200 p-10 text-center text-stone-500">No homestays match the selected filters. Try widening the price or facility filter.</div>`
            : filtered
                .map(
                  (h) => `
                <article class="card-lift bg-white rounded-2xl border border-stone-200 overflow-hidden flex flex-col">
                  <div class="aspect-[4/3] overflow-hidden cursor-pointer" data-open-homestay="${escapeHtml(h.id)}">
                    <img src="${h.imageUrl}" alt="${escapeHtml(h.name)}" class="w-full h-full object-cover" />
                  </div>
                  <div class="p-5 flex-1 flex flex-col">
                    <div class="flex items-center justify-between text-xs text-stone-500">
                      <span>${escapeHtml(h.location)} • ${escapeHtml(h.roomType)}</span>
                      <span class="font-mono text-[#1E5631] font-semibold">★ ${h.rating.toFixed(1)}</span>
                    </div>
                    <h2 class="font-display text-xl font-semibold mt-1 cursor-pointer hover:text-[#1E5631]" data-open-homestay="${escapeHtml(h.id)}">
                      ${escapeHtml(h.name)}
                    </h2>
                    <p class="text-sm text-stone-600 mt-2 line-clamp-2 flex-1">${escapeHtml(h.description)}</p>
                    <div class="mt-3 text-xs text-stone-500">
                      Capacity: <strong>${h.guestCapacity} guests</strong> • ${escapeHtml(h.facilities.slice(0, 3).join(' · '))}
                    </div>
                    <div class="mt-5 pt-4 border-t border-stone-100 flex items-center justify-between">
                      <div>
                        <span class="font-mono text-lg font-semibold">${formatCurrency(h.pricePerNight)}</span>
                        <span class="text-xs text-stone-500">/ night</span>
                      </div>
                      <div class="flex gap-2">
                        <button data-qr-homestay="${escapeHtml(h.id)}" title="Generate Instant Booking QR" class="px-3 py-2 rounded-xl border border-stone-300 text-xs font-semibold hover:border-[#1E5631]">QR</button>
                        <button data-open-homestay="${escapeHtml(h.id)}" class="px-3.5 py-2 rounded-xl border border-stone-300 text-xs font-semibold hover:bg-stone-50">Details</button>
                        <button data-book-homestay="${escapeHtml(h.id)}" class="px-4 py-2 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold">Book</button>
                      </div>
                    </div>
                  </div>
                </article>
              `
                )
                .join('')
        }
      </div>
    </div>
  `;
}

export function renderHomestayDetailPage(): string {
  const h = appState.homestays.find((x) => x.id === appState.selectedId) || appState.homestays[0];
  if (!h) return `<div class="p-12 text-center">Homestay not found.</div>`;
  const saved = Boolean(isWishlisted(h.id));
  const reviews = appState.reviews.filter((r) => r.listingId === h.id);

  // Build 14-day interactive availability calendar preview
  const today = new Date();
  const days = Array.from({ length: 14 }, (_, idx) => {
    const dt = new Date(today.getTime() + idx * 86400000);
    const iso = dt.toISOString().slice(0, 10);
    const booked = (h.bookedDates || []).includes(iso);
    return { iso, label: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), booked };
  });

  return `
    <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <button data-nav="homestays" class="text-xs font-semibold text-[#1E5631] hover:underline">&larr; Back to Homestays</button>

      <div class="mt-4 bg-white rounded-3xl border border-stone-200 overflow-hidden">
        <div class="aspect-[16/9] max-h-[420px] overflow-hidden">
          <img src="${h.imageUrl}" alt="${escapeHtml(h.name)}" class="w-full h-full object-cover" />
        </div>
        <div class="p-6 sm:p-8">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div class="text-xs uppercase tracking-wider font-semibold text-[#6B4F3B]">${escapeHtml(h.location)} • ${escapeHtml(h.roomType)}</div>
              <h1 class="font-display text-3xl sm:text-4xl font-semibold mt-1">${escapeHtml(h.name)}</h1>
              <div class="text-sm text-stone-500 mt-1">${escapeHtml(h.address)}</div>
            </div>
            <div class="text-right">
              <div class="font-mono tabular-nums text-2xl font-semibold text-[#1E5631]">${formatCurrency(h.pricePerNight)} <span class="text-xs font-sans text-stone-500">/ night</span></div>
              <div class="text-xs font-mono tabular-nums text-stone-500 mt-0.5">
                ${
                  getPortalDisplayCurrency() === 'INR'
                    ? `Base tariff: ${formatCurrencyCode(h.pricePerNight, 'USD')} · ★ ${h.rating.toFixed(1)} · Max ${h.guestCapacity} guests`
                    : `≈ ${formatCurrencyCode(convertCurrency(h.pricePerNight, 'USD', 'INR'), 'INR')} local · ★ ${h.rating.toFixed(1)} · Max ${h.guestCapacity} guests`
                }
              </div>
            </div>
          </div>

          <p class="mt-5 text-stone-700 leading-relaxed">${escapeHtml(h.description)}</p>

          <div class="mt-6 flex flex-wrap gap-3">
            <button data-book-homestay="${escapeHtml(h.id)}" class="px-6 py-3 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-sm">
              Reserve This Homestay
            </button>
            <button data-qr-homestay="${escapeHtml(h.id)}" class="px-5 py-3 rounded-xl border border-[#1E5631] text-[#1E5631] hover:bg-emerald-50 text-sm font-semibold">
              Instant Booking QR
            </button>
            <button data-convert-usd="${h.pricePerNight}" class="px-5 py-3 rounded-xl border border-stone-300 text-sm font-semibold hover:bg-stone-50">
              Convert Stay Rate
            </button>
            <button data-toggle-wish-home="${escapeHtml(h.id)}" class="px-5 py-3 rounded-xl border border-stone-300 text-sm font-semibold hover:bg-stone-50">
              ${saved ? 'Saved in Wishlist' : 'Save to Wishlist'}
            </button>
          </div>

          <!-- Facilities & Host Contact -->
          <div class="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div class="bg-[#F8FAF7] rounded-2xl p-5 border border-stone-200/70">
              <h3 class="font-display text-lg font-semibold">Included Facilities</h3>
              <ul class="mt-3 grid grid-cols-2 gap-2 text-sm text-stone-700">
                ${h.facilities.map((fac) => `<li>• ${escapeHtml(fac)}</li>`).join('')}
              </ul>
            </div>
            <div class="bg-[#F8FAF7] rounded-2xl p-5 border border-stone-200/70">
              <h3 class="font-display text-lg font-semibold">Homestay Host Contact</h3>
              <p class="text-sm font-semibold text-[#1A241E] mt-2">${escapeHtml(h.ownerName)}</p>
              <p class="text-sm text-stone-600 mt-1">${escapeHtml(h.ownerContact)}</p>
              <p class="text-xs text-stone-500 mt-3">Direct local host communication with zero intermediary markups.</p>
            </div>
          </div>

          <!-- 14-Day Availability Calendar -->
          <div class="mt-8">
            <h3 class="font-display text-lg font-semibold">Upcoming Availability Calendar</h3>
            <div class="mt-3 grid grid-cols-2 sm:grid-cols-7 gap-2 text-center text-xs">
              ${days
                .map(
                  (d) => `
                  <div class="rounded-xl border px-2 py-2.5 ${
                    d.booked
                      ? 'bg-rose-50 border-rose-200 text-rose-800 line-through'
                      : 'bg-emerald-50/70 border-emerald-200 text-[#1E5631]'
                  }">
                    <div class="font-semibold">${d.label}</div>
                    <div class="text-[10px] mt-0.5">${d.booked ? 'Booked' : 'Open'}</div>
                  </div>
                `
                )
                .join('')}
            </div>
          </div>

          <!-- Verified Reviews -->
          <div class="mt-10 pt-6 border-t border-stone-200">
            <h3 class="font-display text-xl font-semibold">Verified Guest Reviews</h3>
            <p class="text-xs text-stone-500 mt-1">Only guests with a completed booking can submit a verified review from My Bookings.</p>
            ${
              reviews.length === 0
                ? `<div class="mt-4 text-sm text-stone-500 bg-[#F8FAF7] rounded-xl p-4">No Firestore verified reviews yet for this stay. Complete a booking to leave the first verified review!</div>`
                : `<div class="mt-4 space-y-3">
                    ${reviews
                      .map(
                        (r) => `
                        <div class="bg-[#F8FAF7] rounded-xl p-4 border border-stone-200/70">
                          <div class="flex items-center justify-between">
                            <span class="font-semibold text-sm">${escapeHtml(r.userName)}</span>
                            <span class="text-[#D97736] text-xs">${renderStars(r.rating)}</span>
                          </div>
                          <p class="text-sm text-stone-700 mt-1.5">${escapeHtml(r.comment)}</p>
                        </div>
                      `
                      )
                      .join('')}
                  </div>`
            }
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderGuidesPage(): string {
  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Local Experts</p>
      <h1 class="font-display text-4xl font-semibold text-[#1A241E] mt-1">Certified Local Tour Guides</h1>
      <p class="text-sm text-stone-600 mt-2 max-w-2xl">Explore hidden waterfalls, bird habitats, spice farms, and village craft routes with vetted neighborhood naturalists and historians.</p>

      <div class="mt-8 grid grid-cols-1 md:grid-cols-3 gap-7">
        ${appState.guides
          .map(
            (g) => `
            <article class="card-lift bg-white rounded-2xl border border-stone-200 overflow-hidden flex flex-col">
              <div class="aspect-[4/3] overflow-hidden cursor-pointer" data-open-guide="${escapeHtml(g.id)}">
                <img src="${g.imageUrl}" alt="${escapeHtml(g.name)}" class="w-full h-full object-cover" />
              </div>
              <div class="p-5 flex-1 flex flex-col">
                <div class="flex items-center justify-between text-xs">
                  <span class="font-semibold text-[#6B4F3B]">${escapeHtml(g.location)} • ${g.experienceYears} yrs</span>
                  <span class="font-mono text-[#1E5631] font-semibold">★ ${g.rating.toFixed(1)}</span>
                </div>
                <h2 class="font-display text-xl font-semibold mt-1 cursor-pointer hover:text-[#1E5631]" data-open-guide="${escapeHtml(g.id)}">${escapeHtml(g.name)}</h2>
                <p class="text-sm text-stone-600 mt-2 line-clamp-2 flex-1">${escapeHtml(g.bio)}</p>
                <div class="mt-3 text-xs text-stone-500">
                  <div><strong>Languages:</strong> ${escapeHtml(g.languages.join(', '))}</div>
                  <div class="mt-1"><strong>Expertise:</strong> ${escapeHtml(g.expertise.join(' · '))}</div>
                </div>
                <div class="mt-5 pt-4 border-t border-stone-100 flex items-center justify-between">
                  <span class="font-mono text-lg font-semibold">${formatCurrency(g.pricePerTour)} <span class="text-xs font-sans font-normal text-stone-500">/ tour</span></span>
                  <div class="flex gap-2">
                    <button data-qr-guide="${escapeHtml(g.id)}" title="Generate Instant Booking QR" class="px-3 py-2 rounded-xl border border-stone-300 text-xs font-semibold hover:border-[#1E5631]">QR</button>
                    <button data-open-guide="${escapeHtml(g.id)}" class="px-3.5 py-2 rounded-xl border border-stone-300 text-xs font-semibold">Profile</button>
                    <button data-book-guide="${escapeHtml(g.id)}" class="px-4 py-2 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold">Book Guide</button>
                  </div>
                </div>
              </div>
            </article>
          `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderGuideDetailPage(): string {
  const g = appState.guides.find((x) => x.id === appState.selectedId) || appState.guides[0];
  if (!g) return `<div class="p-12 text-center">Guide not found.</div>`;
  const reviews = appState.reviews.filter((r) => r.listingId === g.id);

  return `
    <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <button data-nav="guides" class="text-xs font-semibold text-[#1E5631] hover:underline">&larr; Back to Local Guides</button>
      <div class="mt-4 bg-white rounded-3xl border border-stone-200 p-6 sm:p-8">
        <div class="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div>
            <img src="${g.imageUrl}" alt="${escapeHtml(g.name)}" class="w-full aspect-[4/3] rounded-2xl object-cover border border-stone-200" />
            <div class="mt-4 bg-[#F8FAF7] rounded-2xl p-4 border border-stone-200/70 text-sm">
              <div class="text-xs uppercase tracking-wider text-stone-500 font-semibold">Direct Contact</div>
              <div class="mt-1 text-stone-700">${escapeHtml(g.contactInfo)}</div>
              <div class="mt-3 text-xs font-semibold text-[#1E5631]">${g.available ? 'Currently accepting bookings' : 'Fully booked this week'}</div>
            </div>
          </div>
          <div class="md:col-span-2">
            <div class="text-xs uppercase tracking-wider font-semibold text-[#6B4F3B]">${escapeHtml(g.location)} • ${g.experienceYears} Years Experience</div>
            <h1 class="font-display text-3xl sm:text-4xl font-semibold mt-1">${escapeHtml(g.name)}</h1>
            <div class="mt-1 font-mono text-sm text-[#1E5631]">★ ${g.rating.toFixed(1)} (${g.reviewCount} reviews) • ${formatCurrency(g.pricePerTour)} / tour</div>
            <p class="mt-4 text-stone-700 leading-relaxed">${escapeHtml(g.bio)}</p>

            <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div class="bg-[#F8FAF7] rounded-xl p-4 border border-stone-200/70">
                <div class="text-xs font-semibold uppercase tracking-wider text-stone-500">Languages Spoken</div>
                <div class="text-sm mt-1.5 font-medium">${escapeHtml(g.languages.join(', '))}</div>
              </div>
              <div class="bg-[#F8FAF7] rounded-xl p-4 border border-stone-200/70">
                <div class="text-xs font-semibold uppercase tracking-wider text-stone-500">Areas of Expertise</div>
                <div class="text-sm mt-1.5 font-medium">${escapeHtml(g.expertise.join(' · '))}</div>
              </div>
            </div>

            <div class="mt-6">
              <h3 class="font-display text-lg font-semibold">Tour Packages Offered</h3>
              <ul class="mt-2.5 space-y-2 text-sm text-stone-700">
                ${g.packages.map((p) => `<li class="bg-[#F8FAF7] rounded-xl px-4 py-2.5 border border-stone-200/60">• ${escapeHtml(p)}</li>`).join('')}
              </ul>
            </div>

            <div class="mt-6 flex flex-wrap gap-3">
              <button data-book-guide="${escapeHtml(g.id)}" class="px-6 py-3 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-sm">
                Book ${escapeHtml(g.name)}
              </button>
              <button data-qr-guide="${escapeHtml(g.id)}" class="px-5 py-3 rounded-xl border border-[#1E5631] text-[#1E5631] hover:bg-emerald-50 text-sm font-semibold">
                Instant Booking QR
              </button>
              <button data-toggle-wish-guide="${escapeHtml(g.id)}" class="px-5 py-3 rounded-xl border border-stone-300 text-sm font-semibold hover:bg-stone-50">
                ${isWishlisted(g.id) ? 'Saved in Wishlist' : 'Save Guide'}
              </button>
            </div>

            ${
              reviews.length > 0
                ? `<div class="mt-8 pt-6 border-t border-stone-200">
                    <h3 class="font-display text-lg font-semibold">Verified Traveler Reviews</h3>
                    <div class="mt-3 space-y-3">
                      ${reviews
                        .map(
                          (r) => `
                          <div class="bg-[#F8FAF7] rounded-xl p-4 border border-stone-200/70">
                            <div class="flex justify-between text-sm"><strong>${escapeHtml(r.userName)}</strong><span class="text-[#D97736]">${renderStars(r.rating)}</span></div>
                            <p class="text-sm text-stone-700 mt-1">${escapeHtml(r.comment)}</p>
                          </div>
                        `
                        )
                        .join('')}
                    </div>
                  </div>`
                : ''
            }
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderExperiencesPage(): string {
  const cats = [
    'all',
    'Workshop',
    'Traditional Food',
    'Handicraft Shop',
    'Performance',
    'Festival & Event',
    'Cultural Activity',
    'Art & Craft',
    'Village Life',
    'Local Shopping',
  ];
  const activeCat = appState.searchFilters.category;
  const filtered = appState.experiences.filter(
    (e) => activeCat === 'all' || e.category === activeCat
  );

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Local Economy &amp; Culture</p>
          <h1 class="font-display text-4xl font-semibold text-[#1A241E] mt-1">Cultural Experiences &amp; Local Businesses</h1>
          <p class="text-sm text-stone-600 mt-2 max-w-2xl">Support village potters, handloom weavers, farm-to-leaf kitchens, folk music circles, and ethical handicraft cooperatives directly.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-toggle-inline-audio-guide
            class="px-4 py-2 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            ${showInlineAudioGuide ? 'Hide Audio Guide' : 'Voice Audio Guide'}
          </button>
          <button
            type="button"
            data-toggle-inline-converter
            class="px-4 py-2 rounded-xl border border-[#1E5631] text-[#1E5631] hover:bg-emerald-50 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            ${showInlineConverter ? 'Hide Currency Converter' : 'Inline Currency Converter'}
          </button>
        </div>
      </div>

      ${renderPortalCurrencyBar('Artisan Workshops & Local Craft Shops')}

      ${
        showInlineAudioGuide
          ? `<div class="mt-6">${renderAudioGuideWidget()}</div>`
          : ''
      }

      ${
        showInlineConverter
          ? `<div class="mt-6">${renderCurrencyConverterWidget()}</div>`
          : ''
      }

      <div class="mt-6 flex flex-wrap gap-2 border-b border-stone-200 pb-4">
        ${cats
          .map(
            (c) => `
            <button
              data-exp-cat="${escapeHtml(c)}"
              class="px-3.5 py-2 rounded-lg text-xs font-semibold ${
                activeCat === c
                  ? 'bg-[#1E5631] text-white'
                  : 'bg-white border border-stone-200 text-stone-700 hover:border-[#1E5631]'
              }"
            >
              ${c === 'all' ? 'All Experiences' : escapeHtml(c)}
            </button>
          `
          )
          .join('')}
      </div>

      <div class="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        ${filtered
          .map(
            (e) => `
            <article class="card-lift bg-white rounded-2xl border border-stone-200 overflow-hidden flex flex-col">
              <div class="aspect-[4/3] overflow-hidden cursor-pointer" data-open-exp="${escapeHtml(e.id)}">
                <img src="${e.imageUrl}" alt="${escapeHtml(e.businessName)}" class="w-full h-full object-cover" />
              </div>
              <div class="p-5 flex-1 flex flex-col">
                <div class="flex items-center justify-between text-xs">
                  <span class="font-semibold text-[#6B4F3B]">${escapeHtml(e.category)} • ${escapeHtml(e.location)}</span>
                  <span class="font-mono text-[#1E5631] font-semibold">★ ${e.rating.toFixed(1)}</span>
                </div>
                <h2 class="font-display text-xl font-semibold mt-1 cursor-pointer hover:text-[#1E5631]" data-open-exp="${escapeHtml(e.id)}">
                  ${escapeHtml(e.businessName)}
                </h2>
                <p class="text-sm text-stone-600 mt-2 line-clamp-2 flex-1">${escapeHtml(e.description)}</p>
                <div class="mt-3 text-xs text-stone-500">Hours: ${escapeHtml(e.operatingHours)}</div>
                <div class="mt-5 pt-4 border-t border-stone-100 flex items-center justify-between gap-2">
                  <span class="font-mono text-lg font-semibold">${formatCurrency(e.pricing)}</span>
                  <div class="flex flex-wrap gap-1.5">
                    <button data-open-audio-guide="${escapeHtml(e.id)}" title="Open voice-activated audio guide" class="px-2.5 py-2 rounded-xl border border-[#D97736]/45 text-[#B45B1F] hover:bg-amber-50 text-xs font-semibold">Audio Guide</button>
                    <button data-open-exp="${escapeHtml(e.id)}" class="px-3 py-2 rounded-xl border border-stone-300 text-xs font-semibold">Details</button>
                    <button data-book-exp="${escapeHtml(e.id)}" class="px-3.5 py-2 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold">Book</button>
                  </div>
                </div>
              </div>
            </article>
          `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderBusinessDetailPage(): string {
  const e = appState.experiences.find((x) => x.id === appState.selectedId) || appState.experiences[0];
  if (!e) return `<div class="p-12 text-center">Experience not found.</div>`;

  return `
    <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <button data-nav="experiences" class="text-xs font-semibold text-[#1E5631] hover:underline">&larr; Back to Cultural Experiences</button>
      <div class="mt-4 bg-white rounded-3xl border border-stone-200 overflow-hidden">
        <div class="aspect-[16/9] max-h-[400px] overflow-hidden">
          <img src="${e.imageUrl}" alt="${escapeHtml(e.businessName)}" class="w-full h-full object-cover" />
        </div>
        <div class="p-6 sm:p-8">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div class="text-xs uppercase tracking-wider font-semibold text-[#6B4F3B]">${escapeHtml(e.category)} • ${escapeHtml(e.location)}</div>
              <h1 class="font-display text-3xl sm:text-4xl font-semibold mt-1">${escapeHtml(e.businessName)}</h1>
              <div class="text-sm text-stone-500 mt-1">${escapeHtml(e.address)}</div>
            </div>
            <div class="text-right">
              <div class="font-mono tabular-nums text-2xl font-semibold text-[#1E5631]">${formatCurrency(e.pricing)} <span class="text-xs font-sans text-stone-500">/ guest</span></div>
              <div class="text-xs font-mono tabular-nums text-stone-500">
                ${
                  getPortalDisplayCurrency() === 'INR'
                    ? `Base tariff: ${formatCurrencyCode(e.pricing, 'USD')} · ★ ${e.rating.toFixed(1)} (${e.reviewCount})`
                    : `≈ ${formatCurrencyCode(convertCurrency(e.pricing, 'USD', 'INR'), 'INR')} local · ★ ${e.rating.toFixed(1)} (${e.reviewCount})`
                }
              </div>
            </div>
          </div>

          <p class="mt-5 text-stone-700 leading-relaxed">${escapeHtml(e.description)}</p>

          <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F8FAF7] rounded-2xl p-5 border border-stone-200/70 text-sm">
            <div>
              <div class="text-xs uppercase tracking-wider text-stone-500 font-semibold">Operating Hours</div>
              <div class="mt-1 font-medium">${escapeHtml(e.operatingHours)}</div>
            </div>
            <div>
              <div class="text-xs uppercase tracking-wider text-stone-500 font-semibold">Contact &amp; Enquiries</div>
              <div class="mt-1 font-medium">${escapeHtml(e.contactInfo)}</div>
            </div>
          </div>

          <div class="mt-6 flex flex-wrap gap-3">
            <button data-book-exp="${escapeHtml(e.id)}" class="px-6 py-3 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-sm">
              Book Cultural Session
            </button>
            <button data-open-audio-guide="${escapeHtml(e.id)}" class="px-5 py-3 rounded-xl bg-[#D97736] hover:bg-[#c36629] text-white text-sm font-semibold">
              Launch Voice Audio Guide
            </button>
            <button data-convert-usd="${e.pricing}" class="px-5 py-3 rounded-xl border border-[#1E5631] text-[#1E5631] hover:bg-emerald-50 text-sm font-semibold">
              Convert Workshop Fee
            </button>
            <button data-toggle-wish-exp="${escapeHtml(e.id)}" class="px-5 py-3 rounded-xl border border-stone-300 text-sm font-semibold hover:bg-stone-50">
              ${isWishlisted(e.id) ? 'Saved in Wishlist' : 'Save to Wishlist'}
            </button>
            <button data-nav="contact" class="px-5 py-3 rounded-xl border border-stone-300 text-sm font-semibold hover:bg-stone-50">
              Send Custom Enquiry
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderSearchResultsPage(): string {
  const f = appState.searchFilters;
  const q = f.query.trim().toLowerCase();
  const locations = allLocations();

  interface UnifiedResult {
    id: string;
    type: 'destination' | 'homestay' | 'guide' | 'experience';
    title: string;
    subtitle: string;
    location: string;
    price: number;
    rating: number;
    available: boolean;
    imageUrl: string;
    searchText: string;
  }

  const unified: UnifiedResult[] = [
    ...appState.destinations.map((d) => ({
      id: d.id,
      type: 'destination' as const,
      title: d.name,
      subtitle: `${d.category} • ${d.description}`,
      location: d.region,
      price: d.entryFee,
      rating: d.rating,
      available: true,
      imageUrl: d.imageUrl,
      searchText: `${d.name} ${d.region} ${d.category} ${d.description} ${d.activities.join(' ')}`.toLowerCase(),
    })),
    ...appState.homestays.map((h) => ({
      id: h.id,
      type: 'homestay' as const,
      title: h.name,
      subtitle: `${h.roomType} • ${h.description}`,
      location: h.location,
      price: h.pricePerNight,
      rating: h.rating,
      available: h.available,
      imageUrl: h.imageUrl,
      searchText: `${h.name} ${h.location} ${h.roomType} ${h.description} ${h.facilities.join(' ')}`.toLowerCase(),
    })),
    ...appState.guides.map((g) => ({
      id: g.id,
      type: 'guide' as const,
      title: g.name,
      subtitle: `${g.experienceYears} yrs exp • ${g.expertise.join(', ')}`,
      location: g.location,
      price: g.pricePerTour,
      rating: g.rating,
      available: g.available,
      imageUrl: g.imageUrl,
      searchText: `${g.name} ${g.location} ${g.bio} ${g.languages.join(' ')} ${g.expertise.join(' ')}`.toLowerCase(),
    })),
    ...appState.experiences.map((e) => ({
      id: e.id,
      type: 'experience' as const,
      title: e.businessName,
      subtitle: `${e.category} • ${e.description}`,
      location: e.location,
      price: e.pricing,
      rating: e.rating,
      available: true,
      imageUrl: e.imageUrl,
      searchText: `${e.businessName} ${e.location} ${e.category} ${e.description}`.toLowerCase(),
    })),
  ];

  const hasSemantic = Object.keys(semanticScores).length > 0;
  let results = unified.filter((item) => {
    if (f.type !== 'all' && item.type !== f.type) return false;
    if (f.location !== 'all' && item.location !== f.location) return false;
    if (item.price > f.maxPrice) return false;
    if (item.rating < f.minRating) return false;
    if (f.availableOnly && !item.available) return false;
    if (q && !hasSemantic && !item.searchText.includes(q)) return false;
    return true;
  });

  if (hasSemantic) {
    results = results.sort((a, b) => (semanticScores[b.id] || 0) - (semanticScores[a.id] || 0));
  }

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Smart Portal Discovery</p>
          <h1 class="font-display text-4xl font-semibold mt-1">Search Destinations, Stays, Guides &amp; Culture</h1>
        </div>
        ${
          hasSemantic
            ? `<button id="clear-semantic-btn" class="text-xs font-semibold text-[#D97736] hover:underline">Clear AI Match Ranking</button>`
            : ''
        }
      </div>

      <!-- Search + Filters Panel -->
      <div class="mt-6 bg-white rounded-2xl border border-stone-200 p-5 space-y-4">
        <div class="flex flex-col md:flex-row gap-3">
          <input
            id="srch-query"
            type="text"
            value="${escapeHtml(f.query)}"
            placeholder="Describe what you're looking for (e.g. quiet timber veranda near waterfalls or pottery)..."
            class="flex-1 px-4 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1E5631]/30"
          />
          <label class="px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer flex items-center gap-2">
            <span>Match by Photo/Audio</span>
            <input id="srch-media-input" type="file" accept="image/*,audio/*" class="hidden" />
          </label>
          <button
            id="srch-semantic-btn"
            class="px-5 py-2.5 rounded-xl bg-[#D97736] hover:bg-[#c36629] text-white text-xs font-semibold"
          >
            ${semanticLoading ? 'Matching with Gemini...' : 'Smart AI Match (Embeddings)'}
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <select id="srch-type" class="px-3 py-2 rounded-xl border border-stone-200 bg-[#F8FAF7]">
            <option value="all" ${f.type === 'all' ? 'selected' : ''}>All Types</option>
            <option value="destination" ${f.type === 'destination' ? 'selected' : ''}>Destinations</option>
            <option value="homestay" ${f.type === 'homestay' ? 'selected' : ''}>Homestays</option>
            <option value="guide" ${f.type === 'guide' ? 'selected' : ''}>Tour Guides</option>
            <option value="experience" ${f.type === 'experience' ? 'selected' : ''}>Cultural Businesses</option>
          </select>
          <select id="srch-location" class="px-3 py-2 rounded-xl border border-stone-200 bg-[#F8FAF7]">
            <option value="all">All Locations</option>
            ${locations
              .map((l) => `<option value="${escapeHtml(l)}" ${f.location === l ? 'selected' : ''}>${escapeHtml(l)}</option>`)
              .join('')}
          </select>
          <select id="srch-rating" class="px-3 py-2 rounded-xl border border-stone-200 bg-[#F8FAF7]">
            <option value="0" ${f.minRating === 0 ? 'selected' : ''}>Any Rating</option>
            <option value="4.5" ${f.minRating === 4.5 ? 'selected' : ''}>4.5+ Stars</option>
            <option value="4.8" ${f.minRating === 4.8 ? 'selected' : ''}>4.8+ Stars</option>
          </select>
          <div class="flex flex-col justify-center px-2">
            <span class="text-stone-500">Max Price: <strong class="font-mono">${formatCurrency(f.maxPrice)}</strong></span>
            <input id="srch-price" type="range" min="20" max="500" step="10" value="${f.maxPrice}" class="accent-[#1E5631]" />
          </div>
          <label class="flex items-center gap-2 px-3 py-2 rounded-xl border border-stone-200 bg-[#F8FAF7] cursor-pointer">
            <input id="srch-avail" type="checkbox" ${f.availableOnly ? 'checked' : ''} class="accent-[#1E5631]" />
            <span>Available Only</span>
          </label>
        </div>
      </div>

      <div class="mt-4 text-xs text-stone-500 font-mono">Showing ${results.length} matching listing(s)${hasSemantic ? ' • Ranked by Gemini Multimodal Embedding similarity' : ''}</div>

      <div class="mt-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        ${results
          .map(
            (r) => `
            <article class="card-lift bg-white rounded-2xl border border-stone-200 overflow-hidden flex flex-col">
              <div class="aspect-[4/3] overflow-hidden cursor-pointer" data-open-unified="${r.type}:${escapeHtml(r.id)}">
                <img src="${r.imageUrl}" alt="${escapeHtml(r.title)}" class="w-full h-full object-cover" />
              </div>
              <div class="p-5 flex-1 flex flex-col">
                <div class="flex items-center justify-between text-xs">
                  <span class="uppercase font-semibold tracking-wider text-[#6B4F3B]">${r.type} • ${escapeHtml(r.location)}</span>
                  <span class="font-mono text-[#1E5631]">★ ${r.rating.toFixed(1)}</span>
                </div>
                <h2 class="font-display text-lg font-semibold mt-1 cursor-pointer hover:text-[#1E5631]" data-open-unified="${r.type}:${escapeHtml(r.id)}">
                  ${escapeHtml(r.title)}
                </h2>
                <p class="text-xs text-stone-600 mt-2 line-clamp-2 flex-1">${escapeHtml(r.subtitle)}</p>
                ${
                  semanticScores[r.id] !== undefined
                    ? `<div class="mt-2 text-[11px] font-mono text-[#D97736]">AI Semantic Relevance: ${(semanticScores[r.id] * 100).toFixed(1)}%</div>`
                    : ''
                }
                <div class="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between">
                  <span class="font-mono text-sm font-semibold">${r.price > 0 ? formatCurrency(r.price) : 'Free Entry'}</span>
                  <button data-open-unified="${r.type}:${escapeHtml(r.id)}" class="text-xs font-semibold text-[#1E5631] hover:underline">Open Details &rarr;</button>
                </div>
              </div>
            </article>
          `
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderAboutPage(): string {
  return `
    <div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
      <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Our Mission</p>
      <h1 class="font-display text-4xl font-semibold text-[#1A241E] mt-2">Keeping Tourism Value Inside Local Communities</h1>
      <p class="mt-5 text-stone-700 leading-relaxed">
        Smart Local Tourism Business Portal was built to bridge independent travelers directly with rural homestay families, certified regional tour guides, craft workshops, and nature stewards. Instead of channeling travel spending through distant aggregators, every booking highlights local stewardship, transparent pricing, and verified guest feedback.
      </p>
      <div class="mt-10 grid grid-cols-1 sm:grid-cols-3 gap-6">
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="font-mono text-2xl font-semibold text-[#1E5631]">100%</div>
          <div class="text-sm font-semibold mt-1">Vetted Local Listings</div>
          <p class="text-xs text-stone-600 mt-1">New owner submissions pass through admin review before appearing publicly.</p>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="font-mono text-2xl font-semibold text-[#1E5631]">Verified</div>
          <div class="text-sm font-semibold mt-1">Completed-Stay Reviews</div>
          <p class="text-xs text-stone-600 mt-1">Reviews are cryptographically gated in Firestore to travelers with completed bookings.</p>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="font-mono text-2xl font-semibold text-[#1E5631]">Smart</div>
          <div class="text-sm font-semibold mt-1">Maps, AI &amp; XR Ready</div>
          <p class="text-xs text-stone-600 mt-1">Plan trips with Google Maps routes, Workspace sync, Gemini voice translation, and 3D XR previews.</p>
        </div>
      </div>
    </div>
  `;
}

export function renderContactPage(): string {
  return `
    <div class="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
      <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Support &amp; Partnerships</p>
      <h1 class="font-display text-4xl font-semibold text-[#1A241E] mt-1">Contact Us</h1>
      <p class="text-sm text-stone-600 mt-2">Have a question about a homestay, group cultural itinerary, or registering your local tourism business? Send our team a message.</p>

      <form id="contact-form" class="mt-8 bg-white rounded-2xl border border-stone-200 p-6 space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold text-stone-600 mb-1">Your Name</label>
            <input name="name" required value="${escapeHtml(appState.user?.displayName || '')}" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-stone-600 mb-1">Email Address</label>
            <input name="email" type="email" required value="${escapeHtml(appState.user?.email || '')}" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-semibold text-stone-600 mb-1">Subject</label>
          <input name="subject" required placeholder="Homestay booking question / Business onboarding" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
        </div>
        <div>
          <label class="block text-xs font-semibold text-stone-600 mb-1">Message</label>
          <textarea name="message" required rows="4" placeholder="Tell us how we can help..." class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"></textarea>
        </div>
        <button type="submit" class="px-6 py-3 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-sm">
          Submit Inquiry
        </button>
      </form>
    </div>
  `;
}

export function renderFaqPage(): string {
  return `
    <div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
      <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Help Center</p>
      <h1 class="font-display text-4xl font-semibold text-[#1A241E] mt-1">Frequently Asked Questions</h1>
      <div class="mt-8 space-y-4">
        ${FAQ_ITEMS.map(
          (item) => `
          <details class="bg-white rounded-2xl border border-stone-200 p-5 group" open>
            <summary class="font-semibold text-[#1A241E] cursor-pointer list-none flex items-center justify-between">
              <span>${escapeHtml(item.question)}</span>
              <span class="text-xs font-mono text-[#6B4F3B]">${escapeHtml(item.category)}</span>
            </summary>
            <p class="text-sm text-stone-600 mt-3 leading-relaxed">${escapeHtml(item.answer)}</p>
          </details>
        `
        ).join('')}
      </div>
    </div>
  `;
}

export function renderLegalPage(kind: 'privacy' | 'terms'): string {
  const isPrivacy = kind === 'privacy';
  return `
    <div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
      <h1 class="font-display text-4xl font-semibold text-[#1A241E]">${isPrivacy ? 'Privacy Policy' : 'Terms & Conditions'}</h1>
      <div class="mt-6 bg-white rounded-2xl border border-stone-200 p-6 sm:p-8 space-y-4 text-sm text-stone-700 leading-relaxed">
        ${
          isPrivacy
            ? `
            <p>Smart Local Tourism Business Portal stores user account profiles, bookings, wishlists, travel notes, and verified reviews securely in Google Cloud Firestore with strict role-based security rules.</p>
            <p>When you opt in to Google Workspace integrations (Calendar, Docs, Sheets, Drive, Gmail, Slides, Tasks, Chat, Forms, Meet, Contacts), OAuth access tokens are held strictly in browser memory for your active session and cleared immediately upon sign-out. We never store your Workspace OAuth tokens in localStorage or third-party databases.</p>
            <p>Any Google Workspace write or email action requires your explicit confirmation in an interactive dialog prior to execution.</p>
            `
            : `
            <p>By using Smart Local Tourism Business Portal, travelers and local tourism business owners agree to provide accurate listing descriptions, fair community pricing, and respectful communication.</p>
            <p><strong>Test Mode Payments Notice:</strong> All booking payment checkouts on this portal operate strictly in Test Mode to generate reference numbers and booking receipts. No real bank charges or card debits occur unless a live merchant payment gateway is later integrated.</p>
            <p>Reviews may only be submitted by authenticated travelers with a Completed booking for the corresponding listing. Portal administrators reserve the right to moderate listings and resolve inquiries.</p>
            `
        }
      </div>
    </div>
  `;
}

export function bindPublicPageEvents(root: HTMLElement, onLaunchXr: () => void) {
  bindItineraryBuilderEvents(root);
  bindAudioGuideEvents(root);
  bindCurrencyConverterEvents(root, () => openCurrencyConverterTab());

  root.querySelectorAll('[data-toggle-inline-audio-guide]').forEach((el) => {
    el.addEventListener('click', () => {
      showInlineAudioGuide = !showInlineAudioGuide;
      if (!showInlineAudioGuide) {
        teardownAudioGuide();
      }
      notifyStore();
    });
  });

  root.querySelectorAll('[data-open-audio-guide]').forEach((el) => {
    el.addEventListener('click', () => {
      const workshopId = el.getAttribute('data-open-audio-guide') || undefined;
      openAudioGuideTab(workshopId);
    });
  });

  root.querySelectorAll('[data-toggle-inline-converter]').forEach((el) => {
    el.addEventListener('click', () => {
      showInlineConverter = !showInlineConverter;
      notifyStore();
    });
  });

  root.querySelectorAll('[data-convert-usd]').forEach((el) => {
    el.addEventListener('click', () => {
      const amount = Number(el.getAttribute('data-convert-usd') || 0);
      openCurrencyConverterTab(amount);
    });
  });

  root.querySelectorAll('[data-launch-xr]').forEach((el) => {
    el.addEventListener('click', () => onLaunchXr());
  });

  // Smooth in-page anchor scrolling on homepage
  root.querySelectorAll('[data-scroll-to]').forEach((el) => {
    el.addEventListener('click', () => {
      const targetId = el.getAttribute('data-scroll-to');
      if (!targetId) return;
      const section = document.getElementById(targetId);
      section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // Home region segmented filter tabs
  root.querySelectorAll('[data-home-region]').forEach((el) => {
    el.addEventListener('click', () => {
      homeDestRegion = el.getAttribute('data-home-region') || 'all';
      notifyStore();
    });
  });

  // Hero quick search shortcuts
  root.querySelectorAll('[data-quick-search]').forEach((el) => {
    el.addEventListener('click', () => {
      appState.searchFilters.query = el.getAttribute('data-quick-search') || '';
      appState.searchFilters.type = 'all';
      appState.searchFilters.location = 'all';
      semanticScores = {};
      navigate('search');
    });
  });

  // Home search form
  const homeForm = root.querySelector('#home-search-form') as HTMLFormElement | null;
  homeForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = root.querySelector('#home-search-input') as HTMLInputElement | null;
    const regionSel = root.querySelector('#home-search-region') as HTMLSelectElement | null;
    const typeSel = root.querySelector('#home-search-type') as HTMLSelectElement | null;
    appState.searchFilters.query = input?.value || '';
    appState.searchFilters.location = regionSel?.value || 'all';
    appState.searchFilters.type = (typeSel?.value || 'all') as typeof appState.searchFilters.type;
    semanticScores = {};
    navigate('search');
  });

  // Open detail handlers
  root.querySelectorAll('[data-open-dest]').forEach((el) => {
    el.addEventListener('click', () => navigate('destination-detail', el.getAttribute('data-open-dest')));
  });
  root.querySelectorAll('[data-open-homestay]').forEach((el) => {
    el.addEventListener('click', () => navigate('homestay-detail', el.getAttribute('data-open-homestay')));
  });
  root.querySelectorAll('[data-open-guide]').forEach((el) => {
    el.addEventListener('click', () => navigate('guide-detail', el.getAttribute('data-open-guide')));
  });
  root.querySelectorAll('[data-open-exp]').forEach((el) => {
    el.addEventListener('click', () => navigate('business-detail', el.getAttribute('data-open-exp')));
  });
  root.querySelectorAll('[data-open-unified]').forEach((el) => {
    el.addEventListener('click', () => {
      const [type, id] = (el.getAttribute('data-open-unified') || '').split(':');
      const map: Record<string, PageRoute> = {
        destination: 'destination-detail',
        homestay: 'homestay-detail',
        guide: 'guide-detail',
        experience: 'business-detail',
      };
      if (map[type]) navigate(map[type], id);
    });
  });

  // Instant Booking QR buttons for Homestays and Local Tour Guides
  root.querySelectorAll('[data-qr-homestay]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-qr-homestay') || '';
      const target = getQrTargetForHomestay(id);
      if (target) openBookingQrModal(target);
    });
  });

  root.querySelectorAll('[data-qr-guide]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-qr-guide') || '';
      const target = getQrTargetForGuide(id);
      if (target) openBookingQrModal(target);
    });
  });

  // Direct Book buttons
  root.querySelectorAll('[data-book-homestay]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-book-homestay');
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
    });
  });

  root.querySelectorAll('[data-book-guide]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-book-guide');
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
    });
  });

  root.querySelectorAll('[data-book-exp]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-book-exp');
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
        maxGuests: 12,
      });
    });
  });

  root.querySelectorAll('[data-book-package]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-book-package');
      const pkg = FEATURED_PACKAGES.find((x) => x.id === id);
      if (!pkg) return;
      startBookingFlow({
        listingId: pkg.id,
        listingType: 'package',
        listingTitle: pkg.title,
        ownerId: pkg.ownerId,
        unitPrice: pkg.price,
        location: pkg.region,
        imageUrl: pkg.imageUrl,
        maxGuests: 8,
      });
    });
  });

  // Wishlist toggles
  root.querySelectorAll('[data-toggle-wish-dest]').forEach((el) => {
    el.addEventListener('click', async () => {
      const d = appState.destinations.find((x) => x.id === el.getAttribute('data-toggle-wish-dest'));
      if (!d) return;
      const added = await toggleWishlistItem({
        listingId: d.id,
        listingType: 'destination',
        title: d.name,
        location: d.region,
        imageUrl: d.imageUrl,
        price: d.entryFee,
      });
      showToast(added ? 'Saved to your wishlist' : 'Removed from wishlist', 'success');
    });
  });

  root.querySelectorAll('[data-toggle-wish-home]').forEach((el) => {
    el.addEventListener('click', async () => {
      const h = appState.homestays.find((x) => x.id === el.getAttribute('data-toggle-wish-home'));
      if (!h) return;
      const added = await toggleWishlistItem({
        listingId: h.id,
        listingType: 'homestay',
        title: h.name,
        location: h.location,
        imageUrl: h.imageUrl,
        price: h.pricePerNight,
      });
      showToast(added ? 'Homestay saved to wishlist' : 'Removed from wishlist', 'success');
    });
  });

  root.querySelectorAll('[data-toggle-wish-guide]').forEach((el) => {
    el.addEventListener('click', async () => {
      const g = appState.guides.find((x) => x.id === el.getAttribute('data-toggle-wish-guide'));
      if (!g) return;
      const added = await toggleWishlistItem({
        listingId: g.id,
        listingType: 'guide',
        title: g.name,
        location: g.location,
        imageUrl: g.imageUrl,
        price: g.pricePerTour,
      });
      showToast(added ? 'Guide saved to wishlist' : 'Removed from wishlist', 'success');
    });
  });

  root.querySelectorAll('[data-toggle-wish-exp]').forEach((el) => {
    el.addEventListener('click', async () => {
      const exp = appState.experiences.find((x) => x.id === el.getAttribute('data-toggle-wish-exp'));
      if (!exp) return;
      const added = await toggleWishlistItem({
        listingId: exp.id,
        listingType: 'experience',
        title: exp.businessName,
        location: exp.location,
        imageUrl: exp.imageUrl,
        price: exp.pricing,
      });
      showToast(added ? 'Experience saved to wishlist' : 'Removed from wishlist', 'success');
    });
  });

  // Category chips for destinations & experiences
  root.querySelectorAll('[data-dest-cat]').forEach((el) => {
    el.addEventListener('click', () => {
      appState.searchFilters.category = el.getAttribute('data-dest-cat') || 'all';
      notifyStore();
    });
  });
  root.querySelectorAll('[data-exp-cat]').forEach((el) => {
    el.addEventListener('click', () => {
      appState.searchFilters.category = el.getAttribute('data-exp-cat') || 'all';
      notifyStore();
    });
  });

  // Homestay filters
  root.querySelector('#hs-filter-loc')?.addEventListener('change', (e) => {
    appState.searchFilters.location = (e.target as HTMLSelectElement).value;
    notifyStore();
  });
  root.querySelector('#hs-filter-fac')?.addEventListener('change', (e) => {
    appState.searchFilters.category = (e.target as HTMLSelectElement).value;
    notifyStore();
  });
  root.querySelector('#hs-filter-price')?.addEventListener('change', (e) => {
    appState.searchFilters.maxPrice = Number((e.target as HTMLInputElement).value);
    notifyStore();
  });
  root.querySelector('#hs-filter-avail')?.addEventListener('change', (e) => {
    appState.searchFilters.availableOnly = (e.target as HTMLInputElement).checked;
    notifyStore();
  });

  // Search page filters + Semantic Embedding Match
  root.querySelector('#srch-query')?.addEventListener('input', (e) => {
    appState.searchFilters.query = (e.target as HTMLInputElement).value;
    semanticScores = {};
    notifyStore();
  });
  root.querySelector('#srch-type')?.addEventListener('change', (e) => {
    appState.searchFilters.type = (e.target as HTMLSelectElement).value as typeof appState.searchFilters.type;
    notifyStore();
  });
  root.querySelector('#srch-location')?.addEventListener('change', (e) => {
    appState.searchFilters.location = (e.target as HTMLSelectElement).value;
    notifyStore();
  });
  root.querySelector('#srch-rating')?.addEventListener('change', (e) => {
    appState.searchFilters.minRating = Number((e.target as HTMLSelectElement).value);
    notifyStore();
  });
  root.querySelector('#srch-price')?.addEventListener('change', (e) => {
    appState.searchFilters.maxPrice = Number((e.target as HTMLInputElement).value);
    notifyStore();
  });
  root.querySelector('#srch-avail')?.addEventListener('change', (e) => {
    appState.searchFilters.availableOnly = (e.target as HTMLInputElement).checked;
    notifyStore();
  });
  root.querySelector('#clear-semantic-btn')?.addEventListener('click', () => {
    semanticScores = {};
    notifyStore();
  });

  const runSmartMatch = async (mediaFile?: File) => {
    const queryText = appState.searchFilters.query.trim();
    if (!queryText && !mediaFile) {
      showToast('Enter a search phrase or upload a photo/audio clip for AI matching.', 'info');
      return;
    }
    semanticLoading = true;
    notifyStore();
    try {
      let queryMediaBase64: string | undefined;
      let queryMediaMimeType: string | undefined;
      if (mediaFile) {
        const read = await readFileAsBase64(mediaFile);
        queryMediaBase64 = read.base64;
        queryMediaMimeType = read.mimeType;
      }
      const items = [
        ...appState.destinations.map((d) => ({
          id: d.id,
          type: 'destination',
          text: `${d.name} (${d.region}, ${d.category}): ${d.description}. Activities: ${d.activities.join(', ')}`,
        })),
        ...appState.homestays.map((h) => ({
          id: h.id,
          type: 'homestay',
          text: `${h.name} in ${h.location} (${h.roomType}, $${h.pricePerNight}/night): ${h.description}. Facilities: ${h.facilities.join(', ')}`,
        })),
        ...appState.guides.map((g) => ({
          id: g.id,
          type: 'guide',
          text: `Tour guide ${g.name} in ${g.location}: ${g.bio}. Expertise: ${g.expertise.join(', ')}`,
        })),
        ...appState.experiences.map((e) => ({
          id: e.id,
          type: 'experience',
          text: `${e.businessName} (${e.category}, ${e.location}): ${e.description}`,
        })),
      ];
      const res = await runSemanticEmbedSearch({
        query: queryText,
        queryMediaBase64,
        queryMediaMimeType,
        items,
      });
      semanticScores = {};
      for (const r of res.ranked) semanticScores[r.id] = r.score;
      showToast('Ranked results using Gemini multimodal embeddings.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Semantic match failed.', 'error');
    } finally {
      semanticLoading = false;
      notifyStore();
    }
  };

  root.querySelector('#srch-semantic-btn')?.addEventListener('click', () => runSmartMatch());
  root.querySelector('#srch-media-input')?.addEventListener('change', (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) runSmartMatch(file);
  });

  // Contact form
  const contactForm = root.querySelector('#contact-form') as HTMLFormElement | null;
  contactForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!appState.user) {
      showToast('Please sign in first to submit a tracked support inquiry.', 'info');
      navigate('login');
      return;
    }
    const fd = new FormData(contactForm);
    try {
      await createSupportInquiry({
        userId: appState.user.uid,
        name: String(fd.get('name') || ''),
        email: String(fd.get('email') || ''),
        subject: String(fd.get('subject') || ''),
        message: String(fd.get('message') || ''),
      });
      contactForm.reset();
      showToast('Thank you! Your inquiry has been received by our tourism team.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send inquiry.', 'error');
    }
  });
}
