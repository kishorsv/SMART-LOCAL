import {
  analyzeUploadedMedia,
  generateLyriaMusic,
  generateNanoBananaImage,
  generateOmniVideo,
  generateSpeechAudio,
  pollDeepResearch,
  runMapsGrounding,
  runSearchGrounding,
  sendChatMessage,
  startDeepResearch,
  startGenieWorld,
  startLiveAudioSession,
  transcribeAudioClip,
  type GenieWorldHandle,
  type LiveSessionHandle,
} from '../services/aiService.ts';
import {
  formatAuthErrorMessage,
  getWorkspaceAccessToken,
  signInWithGoogleWorkspace,
} from '../services/firebaseService.ts';
import {
  isMapsKeyAvailable,
  mountTourismMap,
  type MapMarkerSpec,
  type TourismMapController,
} from '../services/mapsService.ts';
import {
  createCalendarTripEvent,
  createDestinationSlidesDeck,
  createHostMeetSpace,
  createTourismFeedbackForm,
  createTravelItineraryDoc,
  createTripChecklistTask,
  exportBookingsToSheet,
  listChatSpaces,
  listDriveTourismFiles,
  listRecentGmailThreads,
  listTravelContacts,
  postChatSpaceMessage,
  saveTripSummaryToDrive,
  sendGmailMessage,
} from '../services/workspaceService.ts';
import { appState, navigate, notifyStore, refreshSignedInUserData } from '../state/store.ts';
import {
  escapeHtml,
  formatCurrency,
  GOOGLE_LOGO_SVG,
  openConfirmModal,
  readFileAsBase64,
  showToast,
} from '../utils/ui.ts';
import {
  bindAudioGuideEvents,
  renderAudioGuideWidget,
  selectAudioGuideWorkshop,
  teardownAudioGuide,
} from './audioGuideWidget.ts';
import {
  bindCurrencyConverterEvents,
  prefillCurrencyConverterFromUsd,
  renderCurrencyConverterWidget,
} from './currencyConverterWidget.ts';
import {
  bindItineraryBuilderEvents,
  renderItineraryBuilderWidget,
} from './itineraryWidget.ts';

// Module-level interactive state for AI Studio & Map Explorer
let activeAiTab: 'itinerary' | 'audio-guide' | 'currency' | 'chat' | 'voice' | 'analyze' | 'media' | 'worlds' =
  'itinerary';

export function openCurrencyConverterTab(usdAmount?: number) {
  if (typeof usdAmount === 'number' && Number.isFinite(usdAmount) && usdAmount > 0) {
    prefillCurrencyConverterFromUsd(usdAmount, 'INR');
  }
  activeAiTab = 'currency';
  navigate('ai-studio');
}

export function openAudioGuideTab(workshopId?: string) {
  if (workshopId) {
    selectAudioGuideWorkshop(workshopId);
  }
  activeAiTab = 'audio-guide';
  navigate('ai-studio');
}
let chatHistory: Array<{ role: 'user' | 'model'; text: string; model?: string }> = [
  {
    role: 'model',
    text: 'Welcome! Ask me to build a 3-day Wayanad & Munnar local itinerary, compare eco-homestays, or find seasonal cultural workshops.',
    model: 'Concierge',
  },
];
let chatMode: 'fast' | 'standard' | 'complex' | 'thinking' = 'standard';
let searchGroundingResult: { text: string; sources: Array<{ title: string; uri: string }> } | null = null;
let mapsGroundingResult: {
  text: string;
  places: Array<{ title: string; uri: string; reviewSnippets: Array<{ uri: string; text: string }> }>;
} | null = null;

let activeMapController: TourismMapController | null = null;
let activeLiveSession: LiveSessionHandle | null = null;
let activeGenieSession: GenieWorldHandle | null = null;
let liveStatusText = 'Idle';
let liveTranscriptLines: Array<{ role: 'user' | 'model'; text: string }> = [];
let deepResearchTimer: number | null = null;
let deepResearchState: { id?: string; status: string; report?: string } = { status: 'idle' };

export function teardownSmartModules() {
  teardownAudioGuide();
  if (activeMapController) {
    activeMapController.destroy();
    activeMapController = null;
  }
  if (activeLiveSession) {
    activeLiveSession.stop();
    activeLiveSession = null;
    liveStatusText = 'Disconnected';
  }
  if (activeGenieSession) {
    activeGenieSession.stop().catch(() => {});
    activeGenieSession = null;
  }
  if (deepResearchTimer !== null) {
    window.clearInterval(deepResearchTimer);
    deepResearchTimer = null;
  }
}

function getAllMapSpecs(): MapMarkerSpec[] {
  return [
    ...appState.destinations.map((d) => ({
      id: d.id,
      title: d.name,
      subtitle: `${d.region} • ${d.category}`,
      category: 'destination' as const,
      lat: d.lat,
      lng: d.lng,
      priceLabel: d.entryFee > 0 ? `Entry ${formatCurrency(d.entryFee)}` : 'Free Entry',
    })),
    ...appState.homestays.map((h) => ({
      id: h.id,
      title: h.name,
      subtitle: `${h.location} • ${h.roomType}`,
      category: 'homestay' as const,
      lat: h.lat,
      lng: h.lng,
      priceLabel: `${formatCurrency(h.pricePerNight)} / night`,
    })),
    ...appState.guides.map((g) => ({
      id: g.id,
      title: g.name,
      subtitle: `${g.location} • Local Tour Guide`,
      category: 'guide' as const,
      lat: g.lat,
      lng: g.lng,
      priceLabel: `${formatCurrency(g.pricePerTour)} / tour`,
    })),
    ...appState.experiences.map((e) => ({
      id: e.id,
      title: e.businessName,
      subtitle: `${e.location} • ${e.category}`,
      category: 'experience' as const,
      lat: e.lat,
      lng: e.lng,
      priceLabel: formatCurrency(e.pricing),
    })),
  ];
}

export function renderMapExplorerPage(): string {
  const specs = getAllMapSpecs();
  const hasKey = isMapsKeyAvailable();

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Google Maps Platform</p>
          <h1 class="font-display text-4xl font-semibold mt-1">Interactive Local Tourism Map &amp; Route Planner</h1>
          <p class="text-sm text-stone-600 mt-1">Click color-coded pins (Green: Destinations, Brown: Homestays, Terracotta: Guides, Blue: Cultural Businesses), compute driving routes, or query nearby spots.</p>
        </div>
      </div>

      <div class="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <!-- Map Canvas -->
        <div class="lg:col-span-2 space-y-4">
          <div class="bg-white rounded-3xl border border-stone-200 overflow-hidden shadow-xs">
            <div id="tourism-google-map" class="w-full h-[460px] bg-[#E8EFE8] flex items-center justify-center text-sm text-stone-500">
              ${hasKey ? 'Loading interactive Google Map...' : 'VITE_GOOGLE_MAPS_API_KEY not found in browser runtime.'}
            </div>
          </div>

          <!-- Route Planner & Nearby Places Controls -->
          <div class="bg-white rounded-2xl border border-stone-200 p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="space-y-2.5">
              <div class="text-xs font-semibold uppercase tracking-wider text-[#1E5631]">Driving Route (Routes API)</div>
              <select id="map-route-origin" class="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs bg-[#F8FAF7]">
                ${specs.map((s, idx) => `<option value="${s.lat},${s.lng}" ${idx === 0 ? 'selected' : ''}>From: ${escapeHtml(s.title)}</option>`).join('')}
              </select>
              <select id="map-route-dest" class="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs bg-[#F8FAF7]">
                ${specs.map((s, idx) => `<option value="${s.lat},${s.lng}" ${idx === 2 ? 'selected' : ''}>To: ${escapeHtml(s.title)}</option>`).join('')}
              </select>
              <button id="map-compute-route" class="w-full py-2 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold">
                Compute Driving Route
              </button>
              <div id="map-route-output" class="text-xs font-mono text-[#1E5631]"></div>
            </div>

            <div class="space-y-2.5">
              <div class="text-xs font-semibold uppercase tracking-wider text-[#6B4F3B]">Nearby Cafes &amp; Landmarks (Places New)</div>
              <p class="text-xs text-stone-500">Discover real local restaurants and sights around the selected map pin.</p>
              <button id="map-nearby-btn" class="w-full py-2 rounded-xl border border-stone-300 hover:bg-stone-50 text-xs font-semibold">
                Search Nearby Places (15 km)
              </button>
              <div id="map-nearby-output" class="text-xs space-y-1.5 max-h-36 overflow-y-auto"></div>
            </div>
          </div>
        </div>

        <!-- Sidebar: Locations + Gemini Maps Grounding -->
        <aside class="space-y-5">
          <div class="bg-white rounded-2xl border border-stone-200 p-5">
            <h2 class="font-display text-lg font-semibold">Gemini Maps Grounding</h2>
            <p class="text-xs text-stone-500 mt-1">Ask real-time place questions grounded in Google Maps data &amp; review snippets.</p>
            <form id="maps-grounding-form" class="mt-3 flex gap-2">
              <input id="maps-grounding-input" required placeholder="Best viewpoints & spice cafes near Wayanad?" class="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-xs" />
              <button type="submit" class="px-3.5 py-2 rounded-xl bg-[#D97736] text-white text-xs font-semibold">Ask</button>
            </form>
            ${
              mapsGroundingResult
                ? `<div class="mt-3 text-xs text-stone-700 space-y-2 max-h-60 overflow-y-auto border-t border-stone-100 pt-3">
                    <p class="whitespace-pre-line">${escapeHtml(mapsGroundingResult.text)}</p>
                    ${mapsGroundingResult.places
                      .map(
                        (p) => `
                        <div class="bg-[#F8FAF7] rounded-lg p-2 border border-stone-200">
                          <a href="${escapeHtml(p.uri)}" target="_blank" rel="noopener noreferrer" class="font-semibold text-[#1E5631] hover:underline">${escapeHtml(p.title)} &nearr;</a>
                          ${p.reviewSnippets
                            .slice(0, 1)
                            .map((rs) => `<p class="text-[11px] text-stone-500 mt-0.5 italic">“${escapeHtml(rs.text)}”</p>`)
                            .join('')}
                        </div>
                      `
                      )
                      .join('')}
                  </div>`
                : ''
            }
          </div>

          <div class="bg-white rounded-2xl border border-stone-200 p-5">
            <h2 class="font-display text-lg font-semibold">Jump to Listing</h2>
            <div class="mt-3 space-y-2 max-h-64 overflow-y-auto">
              ${specs
                .map(
                  (s) => `
                <button data-map-focus="${s.lat},${s.lng}" class="w-full text-left rounded-xl p-2.5 bg-[#F8FAF7] hover:bg-emerald-50 border border-stone-200/70 text-xs">
                  <div class="font-semibold text-[#1A241E]">${escapeHtml(s.title)}</div>
                  <div class="text-stone-500">${escapeHtml(s.subtitle)}</div>
                </button>
              `
                )
                .join('')}
            </div>
          </div>
        </aside>
      </div>
    </div>
  `;
}

export function renderAiStudioPage(): string {
  const tabs: Array<{ id: typeof activeAiTab; label: string }> = [
    { id: 'itinerary', label: 'Trip Itinerary Builder' },
    { id: 'audio-guide', label: 'Workshop Audio Guide' },
    { id: 'currency', label: 'Currency Converter' },
    { id: 'chat', label: 'Concierge & Search' },
    { id: 'voice', label: 'Live Voice, Translate & TTS' },
    { id: 'analyze', label: 'Analyze Docs / Photo / Video' },
    { id: 'media', label: 'Image, Music & Video Studio' },
    { id: 'worlds', label: 'Deep Research & Genie 4' },
  ];

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#D97736]">Gemini AI Travel Suite</p>
      <h1 class="font-display text-4xl font-semibold mt-1">AI Concierge &amp; Creative Tourism Studio</h1>
      <p class="text-sm text-stone-600 mt-1">Plan custom regional itineraries, translate speech live with hosts, analyze brochures, or produce destination media.</p>

      <div class="mt-6 flex flex-wrap gap-2 border-b border-stone-200 pb-4">
        ${tabs
          .map(
            (t) => `
          <button data-ai-tab="${t.id}" class="px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
            activeAiTab === t.id
              ? 'bg-[#1E5631] text-white'
              : 'bg-white border border-stone-200 text-stone-700 hover:border-[#1E5631]'
          }">
            ${t.label}
          </button>
        `
          )
          .join('')}
      </div>

      <div class="mt-6">
        ${
          activeAiTab === 'itinerary'
            ? renderItineraryBuilderWidget()
            : activeAiTab === 'audio-guide'
              ? renderAudioGuideWidget()
              : activeAiTab === 'currency'
                ? renderCurrencyConverterWidget()
                : activeAiTab === 'chat'
              ? `
            <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div class="lg:col-span-2 bg-white rounded-3xl border border-stone-200 p-5 flex flex-col h-[520px]">
                <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-stone-100">
                  <span class="font-semibold text-sm">Multi-Turn Travel Concierge</span>
                  <select id="ai-chat-mode" class="px-3 py-1.5 rounded-lg border border-stone-200 text-xs bg-[#F8FAF7]">
                    <option value="fast" ${chatMode === 'fast' ? 'selected' : ''}>Fast (gemini-3.5-flash-lite)</option>
                    <option value="standard" ${chatMode === 'standard' ? 'selected' : ''}>Standard (gemini-4-hydrogen)</option>
                    <option value="complex" ${chatMode === 'complex' ? 'selected' : ''}>Complex (gemini-4-neon)</option>
                    <option value="thinking" ${chatMode === 'thinking' ? 'selected' : ''}>Deep Thinking (gemini-4-carbon HIGH)</option>
                  </select>
                </div>
                <div id="ai-chat-scroll" class="flex-1 overflow-y-auto py-4 space-y-3 text-sm">
                  ${chatHistory
                    .map(
                      (m) => `
                    <div class="flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}">
                      <div class="max-w-[85%] rounded-2xl px-4 py-3 ${
                        m.role === 'user'
                          ? 'bg-[#1E5631] text-white'
                          : 'bg-[#F4F7F2] text-[#1A241E] border border-stone-200'
                      }">
                        ${m.model ? `<div class="text-[10px] font-mono opacity-70 mb-1">${escapeHtml(m.model)}</div>` : ''}
                        <div class="whitespace-pre-line leading-relaxed">${escapeHtml(m.text)}</div>
                      </div>
                    </div>
                  `
                    )
                    .join('')}
                </div>
                <form id="ai-chat-form" class="pt-3 border-t border-stone-100 flex gap-2">
                  <input id="ai-chat-input" required placeholder="Ask for a slow-travel itinerary, local dishes, or packing tips..." class="flex-1 px-4 py-2.5 rounded-xl border border-stone-300 text-sm" />
                  <button type="submit" class="px-5 py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold">Send</button>
                </form>
              </div>

              <div class="bg-white rounded-3xl border border-stone-200 p-5 flex flex-col">
                <h2 class="font-display text-lg font-semibold">Google Search Grounding</h2>
                <p class="text-xs text-stone-500 mt-1">Verify seasonal weather, local festival dates, and current travel advisories with cited web sources.</p>
                <form id="ai-search-form" class="mt-3 flex gap-2">
                  <input id="ai-search-input" required placeholder="Wayanad waterfall season & festival dates" class="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-xs" />
                  <button type="submit" class="px-3.5 py-2 rounded-xl bg-[#D97736] text-white text-xs font-semibold">Search</button>
                </form>
                <div class="mt-4 flex-1 overflow-y-auto text-xs space-y-3">
                  ${
                    searchGroundingResult
                      ? `
                      <p class="whitespace-pre-line text-stone-700 leading-relaxed">${escapeHtml(searchGroundingResult.text)}</p>
                      <div class="space-y-1 pt-2 border-t border-stone-100">
                        <div class="font-semibold text-stone-500 uppercase text-[10px]">Verified Web Sources</div>
                        ${searchGroundingResult.sources
                          .map(
                            (s) =>
                              `<a href="${escapeHtml(s.uri)}" target="_blank" rel="noopener noreferrer" class="block text-[#1E5631] hover:underline truncate">• ${escapeHtml(s.title)}</a>`
                          )
                          .join('')}
                      </div>
                      `
                      : `<p class="text-stone-400">Run a grounded web query to inspect real-time travel facts and sources.</p>`
                  }
                </div>
              </div>
            </div>
            `
            : activeAiTab === 'voice'
              ? `
              <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <!-- Live Voice / Translation / Live Transcribe -->
                <div class="bg-white rounded-3xl border border-stone-200 p-6 space-y-4">
                  <h2 class="font-display text-xl font-semibold">Real-Time Voice &amp; Speech Translation</h2>
                  <p class="text-xs text-stone-500">Streams 16 kHz microphone PCM to Gemini Live WebSocket and plays back 24 kHz natural audio.</p>

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label class="block font-semibold text-stone-600 mb-1">Target Translation Language</label>
                      <select id="live-target-lang" class="w-full px-3 py-2 rounded-xl border border-stone-300 bg-[#F8FAF7]">
                        <option value="Spanish">Spanish</option>
                        <option value="French">French</option>
                        <option value="Hindi">Hindi</option>
                        <option value="Malayalam">Malayalam</option>
                        <option value="Japanese">Japanese</option>
                        <option value="German">German</option>
                      </select>
                    </div>
                    <div class="flex items-end">
                      <div class="text-xs font-mono px-3 py-2 rounded-xl bg-[#F8FAF7] border border-stone-200 w-full truncate">
                        Status: ${escapeHtml(liveStatusText)}
                      </div>
                    </div>
                  </div>

                  <div class="flex flex-wrap gap-2">
                    <button id="btn-start-live-voice" class="px-4 py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Start Live Voice Concierge</button>
                    <button id="btn-start-live-translate" class="px-4 py-2 rounded-xl bg-[#D97736] text-white text-xs font-semibold">Start Live Translator</button>
                    <button id="btn-start-live-transcribe" class="px-4 py-2 rounded-xl border border-stone-300 text-xs font-semibold">Live Transcribe</button>
                    <button id="btn-stop-live" class="px-4 py-2 rounded-xl border border-rose-300 text-rose-700 text-xs font-semibold">Stop Session</button>
                  </div>

                  <div class="bg-[#F8FAF7] rounded-2xl border border-stone-200 p-4 h-44 overflow-y-auto text-xs space-y-2">
                    ${
                      liveTranscriptLines.length === 0
                        ? `<div class="text-stone-400">Live transcripts and translations will appear here...</div>`
                        : liveTranscriptLines
                            .map(
                              (l) =>
                                `<div><strong class="${l.role === 'user' ? 'text-[#6B4F3B]' : 'text-[#1E5631]'}">${l.role === 'user' ? 'You' : 'Gemini'}:</strong> ${escapeHtml(l.text)}</div>`
                            )
                            .join('')
                    }
                  </div>
                </div>

                <!-- Text-to-Speech & Static Audio Transcribe -->
                <div class="space-y-6">
                  <div class="bg-white rounded-3xl border border-stone-200 p-6 space-y-3">
                    <h2 class="font-display text-xl font-semibold">Audio Guide Narration (TTS)</h2>
                    <form id="tts-form" class="space-y-3 text-xs">
                      <textarea name="text" rows="3" required class="w-full px-3 py-2 rounded-xl border border-stone-300">Guide: Welcome to Emerald Cascade Reserve. Listen closely for Malabar whistling thrushes along the cedar bridge!
Traveler: What time does the morning mist clear over the lagoon?</textarea>
                      <div class="flex flex-wrap items-center gap-3">
                        <label class="flex items-center gap-1.5 cursor-pointer">
                          <input type="checkbox" name="dualSpeaker" checked class="accent-[#1E5631]" />
                          <span>Dual-Speaker Dialogue (gemini-3.8-flash-tts)</span>
                        </label>
                        <button type="submit" class="px-4 py-2 rounded-xl bg-[#1E5631] text-white font-semibold">Generate WAV Audio</button>
                      </div>
                    </form>
                    <div id="tts-audio-output"></div>
                  </div>

                  <div class="bg-white rounded-3xl border border-stone-200 p-6 space-y-3">
                    <h2 class="font-display text-xl font-semibold">Transcribe Audio Recording</h2>
                    <p class="text-xs text-stone-500">Upload a field voice note or tour audio clip (gemini-3.5-transcribe).</p>
                    <input id="static-transcribe-file" type="file" accept="audio/*" class="text-xs" />
                    <div id="static-transcribe-out" class="text-xs text-stone-700 whitespace-pre-line bg-[#F8FAF7] rounded-xl p-3 border border-stone-200 min-h-12"></div>
                  </div>
                </div>
              </div>
              `
              : activeAiTab === 'analyze'
                ? `
                <div class="bg-white rounded-3xl border border-stone-200 p-6 max-w-3xl space-y-4">
                  <h2 class="font-display text-2xl font-semibold">Analyze Travel Brochures, Photos &amp; Videos</h2>
                  <p class="text-xs text-stone-500">Upload a PDF/DOCX/XLSX/PPTX itinerary or a destination photo/video clip for structured extraction and recommendations.</p>
                  <form id="media-analyze-form" class="space-y-3 text-sm">
                    <input id="analyze-file-input" type="file" required accept=".pdf,.docx,.xlsx,.pptx,image/*,video/*" class="block w-full text-xs" />
                    <input name="prompt" value="Summarize the highlights, costs, timing, and practical travel tips from this file." class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-xs" />
                    <button type="submit" class="px-5 py-2.5 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Analyze with Gemini</button>
                  </form>
                  <div id="analyze-output" class="text-sm text-stone-700 whitespace-pre-line bg-[#F8FAF7] rounded-2xl p-4 border border-stone-200 min-h-24"></div>
                </div>
                `
                : activeAiTab === 'media'
                  ? `
                  <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <!-- Nano Banana 3 Image Studio -->
                    <div class="bg-white rounded-3xl border border-stone-200 p-5 space-y-3">
                      <h2 class="font-display text-lg font-semibold">Postcard &amp; Listing Photo (Nano Banana 3)</h2>
                      <form id="img-gen-form" class="space-y-2.5 text-xs">
                        <textarea name="prompt" rows="3" required class="w-full px-3 py-2 rounded-xl border border-stone-300">Sunlit rustic stone bridge over a turquoise forest stream beside a spice village cafe, editorial travel photography</textarea>
                        <div class="grid grid-cols-2 gap-2">
                          <select name="aspectRatio" class="px-2.5 py-2 rounded-xl border border-stone-300 bg-[#F8FAF7]">
                            ${['16:9', '4:3', '1:1', '3:2', '2:3', '3:4', '9:16', '21:9'].map((r) => `<option value="${r}">${r}</option>`).join('')}
                          </select>
                          <select name="imageSize" class="px-2.5 py-2 rounded-xl border border-stone-300 bg-[#F8FAF7]">
                            <option value="1K">1K Resolution</option>
                            <option value="2K">2K Resolution</option>
                            <option value="4K">4K Resolution</option>
                          </select>
                        </div>
                        <button type="submit" class="w-full py-2.5 rounded-xl bg-[#1E5631] text-white font-semibold">Generate Image</button>
                      </form>
                      <div id="img-gen-output" class="mt-2"></div>
                    </div>

                    <!-- Lyria Music Studio -->
                    <div class="bg-white rounded-3xl border border-stone-200 p-5 space-y-3">
                      <h2 class="font-display text-lg font-semibold">Regional Ambient Soundtrack (Lyria 3)</h2>
                      <form id="music-gen-form" class="space-y-2.5 text-xs">
                        <textarea name="prompt" rows="3" required class="w-full px-3 py-2 rounded-xl border border-stone-300">Warm acoustic bamboo flute, soft rain, and gentle hand drum groove evoking misty highland tea gardens at dawn</textarea>
                        <select name="mode" class="w-full px-2.5 py-2 rounded-xl border border-stone-300 bg-[#F8FAF7]">
                          <option value="clip">Lyria 3 Clip (Fast)</option>
                          <option value="pro">Lyria 3 Pro (Full Track)</option>
                        </select>
                        <button type="submit" class="w-full py-2.5 rounded-xl bg-[#D97736] text-white font-semibold">Compose Soundtrack</button>
                      </form>
                      <div id="music-gen-output" class="mt-2"></div>
                    </div>

                    <!-- Omni Flash Video / Image-to-Video -->
                    <div class="bg-white rounded-3xl border border-stone-200 p-5 space-y-3">
                      <h2 class="font-display text-lg font-semibold">Destination Video Reel (Omni 1.2 Flash)</h2>
                      <form id="video-gen-form" class="space-y-2.5 text-xs">
                        <textarea name="prompt" rows="3" required class="w-full px-3 py-2 rounded-xl border border-stone-300">Slow aerial glide over emerald terraced tea slopes as golden morning mist rises past wooden homestay roofs</textarea>
                        <div class="grid grid-cols-2 gap-2">
                          <select name="aspectRatio" class="px-2.5 py-2 rounded-xl border border-stone-300 bg-[#F8FAF7]">
                            <option value="16:9">16:9 Landscape</option>
                            <option value="9:16">9:16 Vertical Reel</option>
                          </select>
                          <label class="px-2.5 py-2 rounded-xl border border-stone-300 bg-[#F8FAF7] text-center cursor-pointer truncate">
                            <span>Optional Ref Photo</span>
                            <input id="video-ref-img" type="file" accept="image/*" class="hidden" />
                          </label>
                        </div>
                        <button type="submit" class="w-full py-2.5 rounded-xl bg-[#143D22] text-white font-semibold">Generate Video</button>
                      </form>
                      <div id="video-gen-output" class="mt-2"></div>
                    </div>
                  </div>
                  `
                  : `
                  <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <!-- Deep Research -->
                    <div class="bg-white rounded-3xl border border-stone-200 p-6 space-y-4">
                      <h2 class="font-display text-xl font-semibold">Deep Research Travel Analyst</h2>
                      <p class="text-xs text-stone-500">Runs background research using <code class="font-mono">deep-research-preview-04-2026</code> and polls automatically until complete.</p>
                      <form id="deep-research-form" class="flex gap-2">
                        <input name="query" required placeholder="Sustainable eco-tourism best practices & 7-day cultural circuit for Western Ghats" class="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-xs" />
                        <button type="submit" class="px-4 py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Start Research</button>
                      </form>
                      <div class="text-xs font-mono text-[#6B4F3B]">Status: ${escapeHtml(deepResearchState.status)}</div>
                      <div class="bg-[#F8FAF7] rounded-2xl border border-stone-200 p-4 text-xs whitespace-pre-line max-h-72 overflow-y-auto">
                        ${deepResearchState.report ? escapeHtml(deepResearchState.report) : 'Your in-depth research brief will appear here.'}
                      </div>
                    </div>

                    <!-- Genie 4 Playable World -->
                    <div class="bg-white rounded-3xl border border-stone-200 p-6 space-y-4">
                      <h2 class="font-display text-xl font-semibold">Genie 4 Interactive Playable Destination World</h2>
                      <p class="text-xs text-stone-500">Mints a single-use server ephemeral token and streams an interactive WebRTC world (<code class="font-mono">models/genie-4</code>).</p>
                      <div class="flex gap-2">
                        <input id="genie-prompt-input" value="Walk down a sunlit terraced highland tea trail past a wooden homestay toward a turquoise forest waterfall" class="flex-1 px-3 py-2 rounded-xl border border-stone-300 text-xs" />
                        <button id="genie-start-btn" class="px-4 py-2 rounded-xl bg-[#D97736] text-white text-xs font-semibold">Launch</button>
                        <button id="genie-stop-btn" class="px-3 py-2 rounded-xl border border-rose-300 text-rose-700 text-xs font-semibold">Stop</button>
                      </div>
                      <div id="genie-status" class="text-xs font-mono text-stone-500">Idle</div>
                      <video id="genie-video" autoplay playsinline muted class="w-full aspect-video rounded-2xl bg-[#102016] object-cover border border-stone-200"></video>
                      <div class="flex justify-center gap-2 text-xs">
                        <button data-genie-key="w" class="px-3 py-1.5 rounded-lg bg-stone-100 border border-stone-300 font-mono">W Forward</button>
                        <button data-genie-key="a" class="px-3 py-1.5 rounded-lg bg-stone-100 border border-stone-300 font-mono">A Left</button>
                        <button data-genie-key="s" class="px-3 py-1.5 rounded-lg bg-stone-100 border border-stone-300 font-mono">S Back</button>
                        <button data-genie-key="d" class="px-3 py-1.5 rounded-lg bg-stone-100 border border-stone-300 font-mono">D Right</button>
                      </div>
                    </div>
                  </div>
                  `
        }
      </div>
    </div>
  `;
}

export function renderWorkspaceHubPage(): string {
  const connected = Boolean(getWorkspaceAccessToken());

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Google Workspace Connected</p>
          <h1 class="font-display text-4xl font-semibold mt-1">Trip Operations &amp; Workspace Hub</h1>
          <p class="text-sm text-stone-600 mt-1">Every mutating Google Workspace action requests your explicit confirmation first. Tokens stay in memory only.</p>
        </div>
        <div>
          ${
            connected
              ? `<span class="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#1E5631]">✓ Google Workspace Session Active</span>`
              : `<button id="ws-connect-google" class="google-signin-btn">${GOOGLE_LOGO_SVG}<span>Connect Google Workspace</span></button>`
          }
        </div>
      </div>

      <div class="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        <div class="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col justify-between">
          <div>
            <div class="text-xs font-semibold text-[#1E5631] uppercase">Google Calendar</div>
            <h2 class="font-display text-lg font-semibold mt-1">Schedule Next Trip Event</h2>
            <p class="text-xs text-stone-600 mt-1">Add a Highland Valley getaway reminder directly to your primary Google Calendar.</p>
          </div>
          <button id="ws-cal-btn" class="mt-4 w-full py-2.5 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Create Trip Event</button>
        </div>

        <div class="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col justify-between">
          <div>
            <div class="text-xs font-semibold text-[#1E5631] uppercase">Google Docs</div>
            <h2 class="font-display text-lg font-semibold mt-1">Generate Itinerary Document</h2>
            <p class="text-xs text-stone-600 mt-1">Export your booked trips and saved wishlist into a formatted Google Doc.</p>
          </div>
          <button id="ws-docs-btn" class="mt-4 w-full py-2.5 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Create Itinerary Doc</button>
        </div>

        <div class="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col justify-between">
          <div>
            <div class="text-xs font-semibold text-[#1E5631] uppercase">Google Sheets</div>
            <h2 class="font-display text-lg font-semibold mt-1">Trip Budget &amp; Bookings Sheet</h2>
            <p class="text-xs text-stone-600 mt-1">Export your bookings and test-mode spending into a Google Spreadsheet.</p>
          </div>
          <button id="ws-sheets-btn" class="mt-4 w-full py-2.5 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Export to Google Sheets</button>
        </div>

        <div class="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col justify-between">
          <div>
            <div class="text-xs font-semibold text-[#6B4F3B] uppercase">Google Drive</div>
            <h2 class="font-display text-lg font-semibold mt-1">Drive Files &amp; Trip Backup</h2>
            <p class="text-xs text-stone-600 mt-1">List recent Drive files or save a portable text backup of your itinerary.</p>
          </div>
          <div class="mt-4 flex gap-2">
            <button id="ws-drive-list" class="flex-1 py-2 rounded-xl border border-stone-300 text-xs font-semibold">List Recent</button>
            <button id="ws-drive-save" class="flex-1 py-2 rounded-xl bg-[#6B4F3B] text-white text-xs font-semibold">Save Backup</button>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col justify-between">
          <div>
            <div class="text-xs font-semibold text-[#D97736] uppercase">Gmail</div>
            <h2 class="font-display text-lg font-semibold mt-1">Travel Inbox &amp; Summary Mail</h2>
            <p class="text-xs text-stone-600 mt-1">Inspect your latest 5 email subjects or send yourself a trip dossier.</p>
          </div>
          <div class="mt-4 flex gap-2">
            <button id="ws-gmail-read" class="flex-1 py-2 rounded-xl border border-stone-300 text-xs font-semibold">Read Recent</button>
            <button id="ws-gmail-send" class="flex-1 py-2 rounded-xl bg-[#D97736] text-white text-xs font-semibold">Email Dossier</button>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col justify-between">
          <div>
            <div class="text-xs font-semibold text-[#1E5631] uppercase">Slides, Forms, Tasks &amp; Meet</div>
            <h2 class="font-display text-lg font-semibold mt-1">Host &amp; Group Travel Tools</h2>
            <p class="text-xs text-stone-600 mt-1">Launch a Google Meet host consultation, create a Slides deck, packing task, or guest feedback Form.</p>
          </div>
          <div class="mt-4 grid grid-cols-2 gap-2">
            <button id="ws-meet-btn" class="py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">New Meet</button>
            <button id="ws-slides-btn" class="py-2 rounded-xl border border-stone-300 text-xs font-semibold">Slides Deck</button>
            <button id="ws-forms-btn" class="py-2 rounded-xl border border-stone-300 text-xs font-semibold">Feedback Form</button>
            <button id="ws-tasks-btn" class="py-2 rounded-xl border border-stone-300 text-xs font-semibold">Packing Task</button>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col justify-between">
          <div>
            <div class="text-xs font-semibold text-[#6B4F3B] uppercase">Google Chat</div>
            <h2 class="font-display text-lg font-semibold mt-1">Group Spaces</h2>
            <p class="text-xs text-stone-600 mt-1">List Google Chat spaces and optionally post a travel update message.</p>
          </div>
          <button id="ws-chat-btn" class="mt-4 w-full py-2 rounded-xl border border-stone-300 text-xs font-semibold">Load Chat Spaces</button>
        </div>

        <div class="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col justify-between">
          <div>
            <div class="text-xs font-semibold text-[#6B4F3B] uppercase">Google Contacts</div>
            <h2 class="font-display text-lg font-semibold mt-1">Travel Companions</h2>
            <p class="text-xs text-stone-600 mt-1">View contact names &amp; emails from your Google Contacts directory.</p>
          </div>
          <button id="ws-contacts-btn" class="mt-4 w-full py-2 rounded-xl border border-stone-300 text-xs font-semibold">Load Contacts</button>
        </div>

        <div class="bg-[#F4F7F2] rounded-2xl border border-stone-200 p-5">
          <div class="text-xs font-semibold text-[#1E5631] uppercase">Workspace Output Console</div>
          <div id="ws-output-box" class="mt-2 text-xs text-stone-700 whitespace-pre-line max-h-44 overflow-y-auto">
            Results and direct Google Docs / Sheets / Meet links will appear here after you run a Workspace tool.
          </div>
        </div>
      </div>
    </div>
  `;
}

export function bindSmartModuleEvents(root: HTMLElement) {
  // 1. Mount Google Map if on map-explorer
  const mapEl = root.querySelector('#tourism-google-map') as HTMLElement | null;
  if (mapEl && isMapsKeyAvailable()) {
    const specs = getAllMapSpecs();
    mountTourismMap(mapEl, specs)
      .then((ctrl) => {
        activeMapController = ctrl;
      })
      .catch((err) => {
        mapEl.textContent = err instanceof Error ? err.message : 'Unable to load Google Maps.';
      });
  }

  root.querySelectorAll('[data-map-focus]').forEach((el) => {
    el.addEventListener('click', () => {
      const [lat, lng] = (el.getAttribute('data-map-focus') || '11.6854,76.132').split(',').map(Number);
      activeMapController?.focusPoint(lat, lng, 12);
    });
  });

  root.querySelector('#map-compute-route')?.addEventListener('click', async () => {
    if (!activeMapController) {
      showToast('Google Map is still loading.', 'info');
      return;
    }
    const oVal = (root.querySelector('#map-route-origin') as HTMLSelectElement | null)?.value || '';
    const dVal = (root.querySelector('#map-route-dest') as HTMLSelectElement | null)?.value || '';
    const [oLat, oLng] = oVal.split(',').map(Number);
    const [dLat, dLng] = dVal.split(',').map(Number);
    const out = root.querySelector('#map-route-output');
    if (out) out.textContent = 'Computing driving route...';
    try {
      const res = await activeMapController.computeRouteBetween({ lat: oLat, lng: oLng }, { lat: dLat, lng: dLng });
      if (out) out.textContent = `Distance: ${res.distanceText} • Est. Drive: ${res.durationText}`;
    } catch (err) {
      if (out) out.textContent = err instanceof Error ? err.message : 'Route computation failed.';
    }
  });

  root.querySelector('#map-nearby-btn')?.addEventListener('click', async () => {
    if (!activeMapController) return;
    const out = root.querySelector('#map-nearby-output');
    if (out) out.textContent = 'Searching nearby places...';
    try {
      const center = activeMapController.map.getCenter();
      const places = await activeMapController.searchNearbyPlaces({
        lat: center?.lat() || 11.6854,
        lng: center?.lng() || 76.132,
      });
      if (out) {
        out.innerHTML =
          places.length === 0
            ? '<span class="text-stone-400">No nearby places returned in this radius.</span>'
            : places
                .map(
                  (p) =>
                    `<div class="p-2 rounded-lg bg-[#F8FAF7] border border-stone-200"><strong>${escapeHtml(p.name)}</strong> ${p.rating ? `★${p.rating}` : ''}<div class="text-stone-500">${escapeHtml(p.address)}</div></div>`
                )
                .join('');
      }
    } catch (err) {
      if (out) out.textContent = err instanceof Error ? err.message : 'Nearby search failed.';
    }
  });

  const mapsGroundForm = root.querySelector('#maps-grounding-form') as HTMLFormElement | null;
  mapsGroundForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = root.querySelector('#maps-grounding-input') as HTMLInputElement | null;
    if (!input?.value.trim()) return;
    try {
      const center = activeMapController?.map.getCenter();
      mapsGroundingResult = await runMapsGrounding(
        input.value.trim(),
        center?.lat() || 11.6854,
        center?.lng() || 76.132
      );
      notifyStore();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Maps grounding failed.', 'error');
    }
  });

  // 2. AI Studio Tabs & Actions
  bindItineraryBuilderEvents(root);
  bindAudioGuideEvents(root);
  bindCurrencyConverterEvents(root);

  root.querySelectorAll('[data-ai-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      activeAiTab = (el.getAttribute('data-ai-tab') || 'itinerary') as typeof activeAiTab;
      notifyStore();
    });
  });

  root.querySelector('#ai-chat-mode')?.addEventListener('change', (e) => {
    chatMode = (e.target as HTMLSelectElement).value as typeof chatMode;
  });

  const chatForm = root.querySelector('#ai-chat-form') as HTMLFormElement | null;
  chatForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = root.querySelector('#ai-chat-input') as HTMLInputElement | null;
    const text = input?.value.trim() || '';
    if (!text) return;
    chatHistory.push({ role: 'user', text });
    if (input) input.value = '';
    notifyStore();
    try {
      const res = await sendChatMessage({
        messages: chatHistory.map((m) => ({ role: m.role, text: m.text })),
        mode: chatMode,
        systemContext: `Portal listings include ${appState.destinations.map((d) => d.name).join(', ')} and homestays ${appState.homestays.map((h) => h.name).join(', ')}.`,
      });
      chatHistory.push({ role: 'model', text: res.text, model: res.model });
      notifyStore();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Chat error.', 'error');
    }
  });

  const searchForm = root.querySelector('#ai-search-form') as HTMLFormElement | null;
  searchForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = root.querySelector('#ai-search-input') as HTMLInputElement | null;
    if (!input?.value.trim()) return;
    try {
      searchGroundingResult = await runSearchGrounding(input.value.trim());
      notifyStore();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Search grounding error.', 'error');
    }
  });

  // Live Voice / Translate / Transcribe
  const startLive = async (endpoint: '/ws/live-voice' | '/ws/live-translate' | '/ws/live-transcribe') => {
    if (activeLiveSession) activeLiveSession.stop();
    const lang = (root.querySelector('#live-target-lang') as HTMLSelectElement | null)?.value || 'Spanish';
    liveTranscriptLines = [];
    liveStatusText = 'Connecting microphone...';
    notifyStore();
    try {
      activeLiveSession = await startLiveAudioSession({
        endpoint,
        targetLanguage: endpoint === '/ws/live-translate' ? lang : undefined,
        onStatus: (st) => {
          liveStatusText = st;
          notifyStore();
        },
        onTranscript: (text, role) => {
          liveTranscriptLines.push({ role, text });
          if (liveTranscriptLines.length > 30) liveTranscriptLines.shift();
          notifyStore();
        },
        onError: (msg) => {
          showToast(msg, 'error');
        },
      });
    } catch (err) {
      liveStatusText = 'Error';
      showToast(err instanceof Error ? err.message : 'Microphone or Live connection failed.', 'error');
      notifyStore();
    }
  };

  root.querySelector('#btn-start-live-voice')?.addEventListener('click', () => startLive('/ws/live-voice'));
  root.querySelector('#btn-start-live-translate')?.addEventListener('click', () => startLive('/ws/live-translate'));
  root.querySelector('#btn-start-live-transcribe')?.addEventListener('click', () => startLive('/ws/live-transcribe'));
  root.querySelector('#btn-stop-live')?.addEventListener('click', () => {
    activeLiveSession?.stop();
    activeLiveSession = null;
    liveStatusText = 'Disconnected';
    notifyStore();
  });

  // TTS
  const ttsForm = root.querySelector('#tts-form') as HTMLFormElement | null;
  ttsForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(ttsForm);
    const out = root.querySelector('#tts-audio-output');
    if (out) out.innerHTML = '<div class="text-xs text-stone-500">Generating WAV audio...</div>';
    try {
      const res = await generateSpeechAudio({
        text: String(fd.get('text') || ''),
        dualSpeaker: Boolean(fd.get('dualSpeaker')),
      });
      if (out) {
        out.innerHTML = `<audio controls autoplay class="w-full mt-2" src="data:${escapeHtml(res.mimeType)};base64,${res.audioBase64}"></audio>`;
      }
    } catch (err) {
      if (out) out.innerHTML = `<div class="text-xs text-rose-700">${escapeHtml(err instanceof Error ? err.message : 'TTS failed.')}</div>`;
    }
  });

  // Static Audio Transcribe
  root.querySelector('#static-transcribe-file')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    const out = root.querySelector('#static-transcribe-out');
    if (!file || !out) return;
    out.textContent = 'Transcribing audio clip...';
    try {
      const { base64, mimeType } = await readFileAsBase64(file);
      const res = await transcribeAudioClip(base64, mimeType || 'audio/webm');
      out.textContent = res.transcript || '(No speech detected)';
    } catch (err) {
      out.textContent = err instanceof Error ? err.message : 'Transcription failed.';
    }
  });

  // Analyze Docs / Image / Video
  const analyzeForm = root.querySelector('#media-analyze-form') as HTMLFormElement | null;
  analyzeForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fileInput = root.querySelector('#analyze-file-input') as HTMLInputElement | null;
    const file = fileInput?.files?.[0];
    const out = root.querySelector('#analyze-output');
    if (!file || !out) return;
    out.textContent = 'Analyzing file with Gemini...';
    try {
      const { base64, mimeType } = await readFileAsBase64(file);
      const kind = mimeType.startsWith('image/')
        ? 'image'
        : mimeType.startsWith('video/')
          ? 'video'
          : 'document';
      const fd = new FormData(analyzeForm);
      const res = await analyzeUploadedMedia({
        prompt: String(fd.get('prompt') || ''),
        base64Data: base64,
        mimeType,
        kind,
      });
      out.textContent = `[${res.model}]\n\n${res.text}`;
    } catch (err) {
      out.textContent = err instanceof Error ? err.message : 'Analysis failed.';
    }
  });

  // Nano Banana 3 Image Generation
  const imgForm = root.querySelector('#img-gen-form') as HTMLFormElement | null;
  imgForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = root.querySelector('#img-gen-output');
    if (out) out.innerHTML = '<div class="text-xs text-stone-500">Generating image with Nano Banana 3...</div>';
    const fd = new FormData(imgForm);
    try {
      const res = await generateNanoBananaImage({
        prompt: String(fd.get('prompt') || ''),
        aspectRatio: String(fd.get('aspectRatio') || '16:9'),
        imageSize: String(fd.get('imageSize') || '1K') as '1K' | '2K' | '4K',
      });
      if (out) {
        out.innerHTML = `<img src="data:${escapeHtml(res.mimeType)};base64,${res.imageBase64}" alt="Generated travel artwork" class="w-full rounded-xl border border-stone-200 mt-2" />`;
      }
    } catch (err) {
      if (out) out.innerHTML = `<div class="text-xs text-rose-700">${escapeHtml(err instanceof Error ? err.message : 'Image generation failed.')}</div>`;
    }
  });

  // Lyria Music Generation
  const musicForm = root.querySelector('#music-gen-form') as HTMLFormElement | null;
  musicForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = root.querySelector('#music-gen-output');
    if (out) out.innerHTML = '<div class="text-xs text-stone-500">Composing with Lyria 3...</div>';
    const fd = new FormData(musicForm);
    try {
      const res = await generateLyriaMusic(
        String(fd.get('prompt') || ''),
        String(fd.get('mode') || 'clip') as 'clip' | 'pro'
      );
      if (out) {
        out.innerHTML = `<audio controls class="w-full mt-2" src="data:${escapeHtml(res.mimeType)};base64,${res.audioBase64}"></audio>`;
      }
    } catch (err) {
      if (out) out.innerHTML = `<div class="text-xs text-rose-700">${escapeHtml(err instanceof Error ? err.message : 'Music generation failed.')}</div>`;
    }
  });

  // Omni Flash Video Generation
  const videoForm = root.querySelector('#video-gen-form') as HTMLFormElement | null;
  videoForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = root.querySelector('#video-gen-output');
    if (out) out.innerHTML = '<div class="text-xs text-stone-500">Generating video reel with Omni 1.2 Flash...</div>';
    const fd = new FormData(videoForm);
    const refFile = (root.querySelector('#video-ref-img') as HTMLInputElement | null)?.files?.[0];
    try {
      let imageBase64: string | undefined;
      let imageMimeType: string | undefined;
      if (refFile) {
        const read = await readFileAsBase64(refFile);
        imageBase64 = read.base64;
        imageMimeType = read.mimeType;
      }
      const res = await generateOmniVideo({
        prompt: String(fd.get('prompt') || ''),
        aspectRatio: String(fd.get('aspectRatio') || '16:9') as '16:9' | '9:16',
        imageBase64,
        imageMimeType,
      });
      if (out) {
        out.innerHTML = `<video controls autoplay loop muted class="w-full rounded-xl mt-2" src="data:${escapeHtml(res.mimeType)};base64,${res.videoBase64}"></video>`;
      }
    } catch (err) {
      if (out) out.innerHTML = `<div class="text-xs text-rose-700">${escapeHtml(err instanceof Error ? err.message : 'Video generation failed.')}</div>`;
    }
  });

  // Deep Research Agent
  const drForm = root.querySelector('#deep-research-form') as HTMLFormElement | null;
  drForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(drForm);
    try {
      const started = await startDeepResearch(String(fd.get('query') || ''));
      deepResearchState = { id: started.id, status: started.status };
      notifyStore();
      if (deepResearchTimer !== null) window.clearInterval(deepResearchTimer);
      deepResearchTimer = window.setInterval(async () => {
        if (!deepResearchState.id) return;
        try {
          const polled = await pollDeepResearch(deepResearchState.id);
          deepResearchState = {
            id: polled.id,
            status: polled.status,
            report: polled.report || deepResearchState.report,
          };
          if (polled.status === 'completed' || polled.status === 'failed' || polled.status === 'cancelled') {
            if (deepResearchTimer !== null) window.clearInterval(deepResearchTimer);
            deepResearchTimer = null;
          }
          notifyStore();
        } catch (err) {
          if (deepResearchTimer !== null) window.clearInterval(deepResearchTimer);
          deepResearchTimer = null;
          showToast(err instanceof Error ? err.message : 'Research polling stopped.', 'error');
        }
      }, 6000);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Deep Research could not start.', 'error');
    }
  });

  // Genie 4 Playable World
  root.querySelector('#genie-start-btn')?.addEventListener('click', async () => {
    const videoEl = root.querySelector('#genie-video') as HTMLVideoElement | null;
    const statusEl = root.querySelector('#genie-status');
    const promptInput = root.querySelector('#genie-prompt-input') as HTMLInputElement | null;
    if (!videoEl || !statusEl) return;
    try {
      if (activeGenieSession) await activeGenieSession.stop();
      activeGenieSession = await startGenieWorld({
        prompt: promptInput?.value || 'Highland valley trail',
        videoEl,
        onStatus: (s) => {
          statusEl.textContent = s;
        },
      });
    } catch (err) {
      statusEl.textContent = err instanceof Error ? err.message : 'Genie 4 failed to launch.';
    }
  });

  root.querySelector('#genie-stop-btn')?.addEventListener('click', async () => {
    if (activeGenieSession) {
      await activeGenieSession.stop();
      activeGenieSession = null;
    }
  });

  root.querySelectorAll('[data-genie-key]').forEach((el) => {
    el.addEventListener('click', () => {
      const k = el.getAttribute('data-genie-key');
      if (k) activeGenieSession?.sendAction([k]);
    });
  });

  // 3. Google Workspace Hub Handlers
  const wsOut = root.querySelector('#ws-output-box');
  const setWsOut = (text: string) => {
    if (wsOut) wsOut.textContent = text;
  };

  root.querySelector('#ws-connect-google')?.addEventListener('click', async () => {
    try {
      const res = await signInWithGoogleWorkspace(appState.user?.role || 'tourist', true);
      appState.user = res.profile;
      await refreshSignedInUserData();
      showToast('Google Workspace connected!', 'success');
    } catch (err) {
      showToast(formatAuthErrorMessage(err), 'error');
    }
  });

  root.querySelector('#ws-cal-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Create Google Calendar Event?',
      description: 'Add a 2-day "Smart Local Tourism Highland Getaway" event starting tomorrow to your primary Google Calendar.',
      confirmLabel: 'Create Event',
    });
    if (!ok) return;
    try {
      const start = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      const end = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
      const res = await createCalendarTripEvent({
        summary: 'Smart Local Tourism Highland Getaway',
        location: 'Wayanad Highlands',
        description: 'Booked via Smart Local Tourism Business Portal',
        startDate: start,
        endDate: end,
        confirmed: true,
      });
      setWsOut(`Calendar event created!\nLink: ${res.htmlLink}`);
      showToast('Event added to Google Calendar!', 'success');
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Calendar failed.');
    }
  });

  root.querySelector('#ws-docs-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Create Itinerary Google Doc?',
      description: 'Create a new Google Doc in your Drive containing your current bookings and wishlist.',
      confirmLabel: 'Create Doc',
    });
    if (!ok) return;
    try {
      const summary =
        `Smart Local Tourism Itinerary\n\nBookings (${appState.myBookings.length}):\n` +
        (appState.myBookings.map((b) => `- ${b.listingTitle} (${b.checkInDate}, Ref ${b.referenceNumber})`).join('\n') || '- None yet') +
        `\n\nWishlist (${appState.myWishlist.length}):\n` +
        (appState.myWishlist.map((w) => `- ${w.title} (${w.location})`).join('\n') || '- None yet');
      const res = await createTravelItineraryDoc({
        title: `Local Tourism Itinerary - ${new Date().toISOString().slice(0, 10)}`,
        bodyText: summary,
        confirmed: true,
      });
      setWsOut(`Google Doc created!\nURL: ${res.url}`);
      showToast('Google Doc created!', 'success');
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Docs failed.');
    }
  });

  root.querySelector('#ws-sheets-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Export Trip Budget to Google Sheets?',
      description: 'Create a new Google Spreadsheet with your bookings and test-mode costs.',
      confirmLabel: 'Create Sheet',
    });
    if (!ok) return;
    try {
      const rows = [
        ['Reference', 'Title', 'Date', 'Guests', 'Total (USD)', 'Status'],
        ...appState.myBookings.map((b) => [
          b.referenceNumber,
          b.listingTitle,
          b.checkInDate,
          String(b.guests),
          String(b.totalAmount),
          b.status,
        ]),
      ];
      const res = await exportBookingsToSheet({
        title: `Local Tourism Trip Budget - ${new Date().toISOString().slice(0, 10)}`,
        rows,
        confirmed: true,
      });
      setWsOut(`Spreadsheet created!\nURL: ${res.url}`);
      showToast('Exported to Google Sheets!', 'success');
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Sheets failed.');
    }
  });

  root.querySelector('#ws-drive-list')?.addEventListener('click', async () => {
    try {
      const res = await listDriveTourismFiles();
      setWsOut(
        'Recent Google Drive Files:\n' +
          (res.files.map((f) => `• ${f.name}`).join('\n') || 'No files found.')
      );
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Drive list failed.');
    }
  });

  root.querySelector('#ws-drive-save')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Save Trip Summary to Google Drive?',
      description: 'Upload a portable plain-text backup of your bookings and notes to your Google Drive.',
      confirmLabel: 'Save to Drive',
    });
    if (!ok) return;
    try {
      const res = await saveTripSummaryToDrive({
        fileName: `Tourism_Backup_${new Date().toISOString().slice(0, 10)}.txt`,
        content: `Smart Local Tourism Backup\nBookings: ${appState.myBookings.length}\nWishlist: ${appState.myWishlist.length}\nNotes: ${appState.myTravelNotes.length}`,
        confirmed: true,
      });
      setWsOut(`Saved to Drive: ${res.name}\n${res.webViewLink || ''}`);
      showToast('Saved trip backup to Drive!', 'success');
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Drive save failed.');
    }
  });

  root.querySelector('#ws-gmail-read')?.addEventListener('click', async () => {
    try {
      const items = await listRecentGmailThreads();
      setWsOut(
        'Recent Gmail Messages:\n' +
          (items.map((m) => `• ${m.subject}\n  ${m.snippet.slice(0, 80)}`).join('\n') || 'No messages returned.')
      );
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Gmail read failed.');
    }
  });

  root.querySelector('#ws-gmail-send')?.addEventListener('click', async () => {
    const email = appState.user?.email;
    if (!email) {
      showToast('Sign in with Google first to send via Gmail.', 'info');
      return;
    }
    const ok = await openConfirmModal({
      title: 'Send Trip Dossier via Gmail?',
      description: `Send an email summary of your Smart Local Tourism bookings and saved places to ${email}?`,
      confirmLabel: 'Send Email',
    });
    if (!ok) return;
    try {
      await sendGmailMessage({
        to: email,
        subject: 'Your Smart Local Tourism Trip Dossier',
        body: `Hello ${appState.user?.displayName || 'Traveler'},\n\nBookings recorded: ${appState.myBookings.length}\nSaved wishlist places: ${appState.myWishlist.length}\n\nThank you for supporting local community tourism!`,
        confirmed: true,
      });
      setWsOut(`Email sent to ${email} via Gmail!`);
      showToast('Dossier emailed via Gmail!', 'success');
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Gmail send failed.');
    }
  });

  root.querySelector('#ws-meet-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Create Google Meet Consultation Room?',
      description: 'Generate a live Google Meet video link to speak with a homestay host or tour guide.',
      confirmLabel: 'Create Meet Link',
    });
    if (!ok) return;
    try {
      const res = await createHostMeetSpace({ confirmed: true });
      setWsOut(`Google Meet Space Created!\nJoin URL: ${res.meetingUri}\nCode: ${res.meetingCode}`);
      showToast('Google Meet link created!', 'success');
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Meet creation failed.');
    }
  });

  root.querySelector('#ws-slides-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Create Destination Google Slides Deck?',
      description: 'Create a new Google Slides presentation for your trip showcase.',
      confirmLabel: 'Create Slides',
    });
    if (!ok) return;
    try {
      const res = await createDestinationSlidesDeck({
        title: 'Smart Local Tourism Destination Deck',
        subtitle: 'Community Homestays & Heritage Trails',
        confirmed: true,
      });
      setWsOut(`Slides Deck Created!\nURL: ${res.url}`);
      showToast('Google Slides deck created!', 'success');
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Slides failed.');
    }
  });

  root.querySelector('#ws-forms-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Create Guest Feedback Google Form?',
      description: 'Create a new Google Form to collect local tourism feedback.',
      confirmLabel: 'Create Form',
    });
    if (!ok) return;
    try {
      const res = await createTourismFeedbackForm({
        title: 'Local Homestay & Guide Guest Feedback',
        confirmed: true,
      });
      setWsOut(`Google Form Created!\nShare Link: ${res.responderUri}\nEdit Link: ${res.editUrl}`);
      showToast('Google Form created!', 'success');
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Forms failed.');
    }
  });

  root.querySelector('#ws-tasks-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Add Packing Task to Google Tasks?',
      description: 'Create a pre-trip packing checklist task in your Google Tasks list.',
      confirmLabel: 'Add Task',
    });
    if (!ok) return;
    try {
      const res = await createTripChecklistTask({
        title: 'Pack for Local Highland Homestay Trip',
        notes: 'Walking shoes, reusable bottle, binoculars, rain jacket, booking reference.',
        confirmed: true,
      });
      setWsOut(`Google Task created: ${res.title}`);
      showToast('Added packing task to Google Tasks!', 'success');
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Tasks failed.');
    }
  });

  root.querySelector('#ws-chat-btn')?.addEventListener('click', async () => {
    try {
      const res = await listChatSpaces();
      const spaces = res.spaces || [];
      if (spaces.length === 0) {
        setWsOut('No Google Chat spaces returned for this account (Chat API requires Workspace organization spaces).');
        return;
      }
      setWsOut('Google Chat Spaces:\n' + spaces.map((s) => `• ${s.displayName || s.name}`).join('\n'));
      void postChatSpaceMessage;
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Chat spaces failed.');
    }
  });

  root.querySelector('#ws-contacts-btn')?.addEventListener('click', async () => {
    try {
      const res = await listTravelContacts();
      const list = res.connections || [];
      setWsOut(
        'Google Contacts:\n' +
          (list
            .map((c) => `• ${c.names?.[0]?.displayName || 'Contact'} (${c.emailAddresses?.[0]?.value || 'no email'})`)
            .join('\n') || 'No contacts returned.')
      );
    } catch (err) {
      setWsOut(err instanceof Error ? err.message : 'Contacts failed.');
    }
  });
}
