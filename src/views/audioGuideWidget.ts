import {
  requestWorkshopAudioGuide,
  type WorkshopAudioGuideMode,
} from '../services/aiService.ts';
import { appState, notifyStore } from '../state/store.ts';
import type { CulturalExperience } from '../types.ts';
import { escapeHtml, formatCurrency, showToast } from '../utils/ui.ts';

interface CachedNarration {
  title: string;
  script: string;
  highlights: string[];
  followUpPrompts: string[];
  language: string;
  voiceName: string;
  mode: WorkshopAudioGuideMode;
  savedAtMs: number;
}

interface GuideLogEntry {
  id: string;
  workshopName: string;
  question?: string;
  title: string;
  script: string;
  mode: WorkshopAudioGuideMode;
  language: string;
  audioSource: 'gemini-tts' | 'browser-speech' | 'text';
  timestamp: string;
}

const OFFLINE_SCRIPTS_KEY = 'sltb_audio_guide_scripts_v1';

const GUIDE_LANGUAGES = [
  { label: 'English', locale: 'en-US' },
  { label: 'Spanish', locale: 'es-ES' },
  { label: 'French', locale: 'fr-FR' },
  { label: 'German', locale: 'de-DE' },
  { label: 'Japanese', locale: 'ja-JP' },
  { label: 'Hindi', locale: 'hi-IN' },
  { label: 'Tamil', locale: 'ta-IN' },
  { label: 'Malayalam', locale: 'ml-IN' },
];

const GUIDE_VOICES = [
  { name: 'Kore', desc: 'Warm curator' },
  { name: 'Zephyr', desc: 'Bright storyteller' },
  { name: 'Charon', desc: 'Calm archivist' },
  { name: 'Puck', desc: 'Upbeat host' },
  { name: 'Fenrir', desc: 'Deep narrator' },
];

const CHAPTERS: Array<{
  id: Exclude<WorkshopAudioGuideMode, 'qa'>;
  number: string;
  label: string;
  hint: string;
  voiceCue: string;
}> = [
  {
    id: 'overview',
    number: '01',
    label: 'Welcome & Overview',
    hint: 'Atmosphere, host intro & what makes this place unique',
    voiceCue: '“Start tour”',
  },
  {
    id: 'craft-story',
    number: '02',
    label: 'Artisan Lineage',
    hint: 'Regional history & generations behind the craft',
    voiceCue: '“Craft story”',
  },
  {
    id: 'technique',
    number: '03',
    label: 'Craft Process',
    hint: 'Raw materials, tools, rhythm & hands-on steps',
    voiceCue: '“Technique”',
  },
  {
    id: 'etiquette',
    number: '04',
    label: 'Visit Etiquette',
    hint: 'Photo norms, respectful interaction & fair buying',
    voiceCue: '“Etiquette”',
  },
];

// Persistent module state
let selectedWorkshopId = '';
let selectedLanguage = 'English';
let selectedVoice = 'Kore';
let playbackRate = 1.0;
let activeChapter: WorkshopAudioGuideMode = 'overview';

let isGenerating = false;
let currentNarration: CachedNarration | null = null;
let currentAudioDataUrl: string | null = null;
let currentAudioSource: 'gemini-tts' | 'browser-speech' | 'text' = 'text';
let currentAudioError: string | null = null;
let isPlaying = false;
let activeProgressPct = 0;
let activeTimeLabel = '0:00 / 0:00';
let typedQuestion = '';

let listeningMode: 'off' | 'once' | 'handsfree' = 'off';
let liveInterimTranscript = '';
let lastHeardCommand = '';
let voiceStatusNote = 'Voice ready — tap microphone or enable hands-free mode.';
let guideHistory: GuideLogEntry[] = [];

// Live media/recognition handles (never re-created blindly on render)
let activeAudioEl: HTMLAudioElement | null = null;
let activeRecognition: SpeechRecognition | null = null;
let resumeHandsFreeAfterSpeech = false;

function getSpeechRecognitionCtor(): (new () => SpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognition;
    webkitSpeechRecognition?: new () => SpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function getLangLocale(lang: string): string {
  return GUIDE_LANGUAGES.find((l) => l.label === lang)?.locale || 'en-US';
}

function readOfflineScripts(): Record<string, CachedNarration> {
  try {
    const raw = localStorage.getItem(OFFLINE_SCRIPTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CachedNarration>) : {};
  } catch {
    return {};
  }
}

function writeOfflineScript(cacheKey: string, narration: CachedNarration) {
  try {
    const map = readOfflineScripts();
    map[cacheKey] = narration;
    // Keep at most 24 saved narrations to stay well under localStorage quotas
    const keys = Object.keys(map);
    if (keys.length > 24) {
      keys
        .sort((a, b) => (map[a]?.savedAtMs || 0) - (map[b]?.savedAtMs || 0))
        .slice(0, keys.length - 24)
        .forEach((k) => delete map[k]);
    }
    localStorage.setItem(OFFLINE_SCRIPTS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function makeCacheKey(workshopId: string, mode: WorkshopAudioGuideMode, language: string): string {
  return `${workshopId}::${mode}::${language}`;
}

function getSelectedWorkshop(): CulturalExperience | undefined {
  const list = appState.experiences;
  if (!list.length) return undefined;
  if (!selectedWorkshopId) {
    selectedWorkshopId = list[0].id;
  }
  return list.find((e) => e.id === selectedWorkshopId) || list[0];
}

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const mins = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
}

function stopAudioPlayback(keepHandsFree = true) {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  isPlaying = false;
  activeProgressPct = 0;
  if (!keepHandsFree) {
    resumeHandsFreeAfterSpeech = false;
  }
}

function stopVoiceRecognition() {
  listeningMode = 'off';
  liveInterimTranscript = '';
  if (activeRecognition) {
    try {
      activeRecognition.onend = null;
      activeRecognition.onerror = null;
      activeRecognition.onresult = null;
      activeRecognition.abort();
    } catch {
      // ignore
    }
    activeRecognition = null;
  }
}

export function teardownAudioGuide() {
  resumeHandsFreeAfterSpeech = false;
  stopAudioPlayback(false);
  stopVoiceRecognition();
}

export function selectAudioGuideWorkshop(workshopId: string) {
  if (!workshopId) return;
  if (selectedWorkshopId !== workshopId) {
    stopAudioPlayback(true);
    selectedWorkshopId = workshopId;
    const cached = readOfflineScripts()[makeCacheKey(workshopId, 'overview', selectedLanguage)];
    currentNarration = cached || null;
    currentAudioDataUrl = null;
    currentAudioError = null;
    currentAudioSource = cached ? 'browser-speech' : 'text';
  }
}

function pauseRecognitionForNarration() {
  if (listeningMode === 'handsfree' && activeRecognition) {
    resumeHandsFreeAfterSpeech = true;
    try {
      activeRecognition.onend = null;
      activeRecognition.abort();
    } catch {
      // ignore
    }
    activeRecognition = null;
    voiceStatusNote = 'Listening paused while narrator speaks...';
  }
}

function resumeHandsFreeIfNeeded() {
  if (resumeHandsFreeAfterSpeech) {
    resumeHandsFreeAfterSpeech = false;
    startVoiceRecognition('handsfree');
  }
}

function playBrowserSpeech(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    currentAudioSource = 'text';
    showToast('Speech playback is not supported in this browser.', 'info');
    return;
  }
  stopAudioPlayback(true);
  pauseRecognitionForNarration();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = getLangLocale(selectedLanguage);
  utterance.rate = playbackRate;
  utterance.pitch = 1;

  currentAudioSource = 'browser-speech';
  isPlaying = true;
  activeTimeLabel = 'Device voice active';
  activeProgressPct = 35;

  utterance.onend = () => {
    isPlaying = false;
    activeProgressPct = 100;
    activeTimeLabel = 'Completed';
    resumeHandsFreeIfNeeded();
    notifyStore();
  };
  utterance.onerror = () => {
    isPlaying = false;
    activeProgressPct = 0;
    activeTimeLabel = 'Stopped';
    resumeHandsFreeIfNeeded();
    notifyStore();
  };

  window.speechSynthesis.speak(utterance);
  notifyStore();
}

function playDataUrlAudio(dataUrl: string) {
  stopAudioPlayback(true);
  pauseRecognitionForNarration();

  const audio = new Audio(dataUrl);
  audio.playbackRate = playbackRate;
  activeAudioEl = audio;
  currentAudioSource = 'gemini-tts';
  isPlaying = true;

  audio.addEventListener('loadedmetadata', () => {
    activeTimeLabel = `${formatSeconds(audio.currentTime)} / ${formatSeconds(audio.duration)}`;
    const timeEl = document.getElementById('ag-time-readout');
    if (timeEl) timeEl.textContent = activeTimeLabel;
  });

  audio.addEventListener('timeupdate', () => {
    if (!audio.duration) return;
    activeProgressPct = Math.min(100, (audio.currentTime / audio.duration) * 100);
    activeTimeLabel = `${formatSeconds(audio.currentTime)} / ${formatSeconds(audio.duration)}`;
    const barEl = document.getElementById('ag-progress-bar');
    const timeEl = document.getElementById('ag-time-readout');
    if (barEl) barEl.style.width = `${activeProgressPct}%`;
    if (timeEl) timeEl.textContent = activeTimeLabel;
  });

  audio.addEventListener('ended', () => {
    isPlaying = false;
    activeProgressPct = 100;
    resumeHandsFreeIfNeeded();
    notifyStore();
  });

  audio.addEventListener('error', () => {
    isPlaying = false;
    if (currentNarration?.script) {
      playBrowserSpeech(currentNarration.script);
    } else {
      resumeHandsFreeIfNeeded();
      notifyStore();
    }
  });

  audio.play().catch(() => {
    isPlaying = false;
    voiceStatusNote = 'Tap Play to start audio narration.';
    resumeHandsFreeIfNeeded();
    notifyStore();
  });

  notifyStore();
}

function togglePlayPause() {
  if (!currentNarration) return;
  if (activeAudioEl && currentAudioSource === 'gemini-tts') {
    if (activeAudioEl.paused) {
      pauseRecognitionForNarration();
      activeAudioEl.playbackRate = playbackRate;
      activeAudioEl.play().catch(() => {});
      isPlaying = true;
    } else {
      activeAudioEl.pause();
      isPlaying = false;
      resumeHandsFreeIfNeeded();
    }
    notifyStore();
    return;
  }

  if (currentAudioDataUrl) {
    playDataUrlAudio(currentAudioDataUrl);
    return;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    if (isPlaying) {
      stopAudioPlayback(true);
      resumeHandsFreeIfNeeded();
      notifyStore();
    } else {
      playBrowserSpeech(currentNarration.script);
    }
  }
}

function pushHistory(entry: Omit<GuideLogEntry, 'id' | 'timestamp'>) {
  guideHistory.unshift({
    ...entry,
    id: `ag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  });
  if (guideHistory.length > 10) guideHistory.pop();
}

async function runGuideChapter(mode: WorkshopAudioGuideMode, question = '') {
  const ws = getSelectedWorkshop();
  if (!ws) {
    showToast('No artisan workshop available to narrate.', 'error');
    return;
  }

  activeChapter = mode;
  currentAudioError = null;
  stopAudioPlayback(true);

  const cacheKey = makeCacheKey(ws.id, mode, selectedLanguage);
  const offlineMap = readOfflineScripts();

  // Offline shortcut for preset chapters when saved locally
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const cached = mode !== 'qa' ? offlineMap[cacheKey] : null;
    if (cached) {
      currentNarration = cached;
      currentAudioDataUrl = null;
      currentAudioSource = 'browser-speech';
      voiceStatusNote = 'Offline mode — playing saved narration with device voice.';
      pushHistory({
        workshopName: ws.businessName,
        title: cached.title,
        script: cached.script,
        mode,
        language: selectedLanguage,
        audioSource: 'browser-speech',
      });
      playBrowserSpeech(cached.script);
      return;
    }
    showToast('You are offline — connect to generate a new voice response, or replay a saved chapter.', 'info');
    voiceStatusNote = 'Offline — saved workshop chapters remain playable.';
    notifyStore();
    return;
  }

  isGenerating = true;
  voiceStatusNote =
    mode === 'qa'
      ? 'Preparing spoken answer from workshop guide...'
      : `Generating “${CHAPTERS.find((c) => c.id === mode)?.label || mode}” narration...`;
  notifyStore();

  try {
    const res = await requestWorkshopAudioGuide({
      workshop: {
        id: ws.id,
        businessName: ws.businessName,
        category: ws.category,
        location: ws.location,
        address: ws.address,
        description: ws.description,
        operatingHours: ws.operatingHours,
        pricing: ws.pricing,
      },
      mode,
      question,
      language: selectedLanguage,
      voiceName: selectedVoice,
      includeAudio: true,
    });

    const narration: CachedNarration = {
      title: res.title,
      script: res.script,
      highlights: res.highlights || [],
      followUpPrompts: res.followUpPrompts || [],
      language: res.language,
      voiceName: res.voiceName,
      mode: res.mode,
      savedAtMs: Date.now(),
    };
    currentNarration = narration;
    if (mode !== 'qa') {
      writeOfflineScript(cacheKey, narration);
    }

    currentAudioError = res.audioError || null;
    if (res.audioBase64) {
      currentAudioDataUrl = `data:${res.audioMimeType || 'audio/wav'};base64,${res.audioBase64}`;
      currentAudioSource = 'gemini-tts';
      voiceStatusNote = `Ready — narrated by ${res.voiceName} (${res.language}).`;
      pushHistory({
        workshopName: ws.businessName,
        question: mode === 'qa' ? question : undefined,
        title: res.title,
        script: res.script,
        mode,
        language: res.language,
        audioSource: 'gemini-tts',
      });
      isGenerating = false;
      playDataUrlAudio(currentAudioDataUrl);
      return;
    }

    currentAudioDataUrl = null;
    voiceStatusNote = res.audioError
      ? 'Playing with built-in device voice (studio TTS unavailable).'
      : 'Playing with built-in device voice.';
    pushHistory({
      workshopName: ws.businessName,
      question: mode === 'qa' ? question : undefined,
      title: res.title,
      script: res.script,
      mode,
      language: res.language,
      audioSource: 'browser-speech',
    });
    isGenerating = false;
    playBrowserSpeech(res.script);
  } catch (err) {
    isGenerating = false;
    const msg = err instanceof Error ? err.message : 'Unable to generate audio guide.';
    currentAudioError = msg;
    voiceStatusNote = msg;

    const cached = mode !== 'qa' ? offlineMap[cacheKey] : null;
    if (cached) {
      currentNarration = cached;
      currentAudioDataUrl = null;
      showToast('Using saved offline script for this workshop stop.', 'info');
      playBrowserSpeech(cached.script);
      return;
    }
    showToast(msg, 'error');
    notifyStore();
  }
}

function handleSpokenCommand(rawTranscript: string) {
  const cleaned = rawTranscript.trim();
  if (!cleaned) return;
  const lower = cleaned.toLowerCase();
  lastHeardCommand = cleaned;

  // Instant playback controls
  if (/\b(stop|pause|quiet|silence|mute)\b/.test(lower) && lower.split(/\s+/).length <= 5) {
    stopAudioPlayback(true);
    voiceStatusNote = 'Playback paused by voice command.';
    notifyStore();
    return;
  }

  if (/\b(repeat|replay|again|play again)\b/.test(lower) && lower.split(/\s+/).length <= 6) {
    if (currentNarration) {
      if (currentAudioDataUrl) {
        playDataUrlAudio(currentAudioDataUrl);
      } else {
        playBrowserSpeech(currentNarration.script);
      }
      voiceStatusNote = 'Replaying current chapter.';
    } else {
      void runGuideChapter('overview');
    }
    return;
  }

  if (/\bnext workshop\b|\bnext studio\b|\bnext stop\b/.test(lower)) {
    const list = appState.experiences;
    if (list.length > 1) {
      const idx = list.findIndex((e) => e.id === selectedWorkshopId);
      const next = list[(idx + 1) % list.length];
      selectedWorkshopId = next.id;
      showToast(`Switching audio guide to ${next.businessName}.`, 'info');
      void runGuideChapter('overview');
    }
    return;
  }

  // Chapter routing voice cues
  if (/\b(start tour|welcome|overview|introduce|introduction)\b/.test(lower)) {
    void runGuideChapter('overview');
    return;
  }
  if (/\b(craft story|lineage|history|heritage|origin|tradition)\b/.test(lower)) {
    void runGuideChapter('craft-story');
    return;
  }
  if (/\b(technique|process|how is it made|steps|materials|tools)\b/.test(lower)) {
    void runGuideChapter('technique');
    return;
  }
  if (/\b(etiquette|photo|photos|photography|tipping|buying|fair price|rules)\b/.test(lower)) {
    void runGuideChapter('etiquette');
    return;
  }

  // Strip optional wake word prefix ("hey guide", "ok guide", "ask guide")
  const stripped = cleaned
    .replace(/^(hey|ok|okay|hi|hello|ask)\s+(audio\s+)?guide[,:\s]*/i, '')
    .trim();
  const question = stripped || cleaned;
  typedQuestion = question;
  void runGuideChapter('qa', question);
}

function startVoiceRecognition(mode: 'once' | 'handsfree') {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    showToast(
      'Voice recognition is not supported in this browser. Type your question or tap a chapter card instead.',
      'info'
    );
    voiceStatusNote = 'Browser Speech Recognition unavailable — use text input or chapter buttons.';
    notifyStore();
    return;
  }

  if (mode === 'handsfree' && listeningMode === 'handsfree') {
    resumeHandsFreeAfterSpeech = false;
    stopVoiceRecognition();
    voiceStatusNote = 'Hands-free voice mode turned off.';
    notifyStore();
    return;
  }

  stopVoiceRecognition();
  listeningMode = mode;
  liveInterimTranscript = '';
  voiceStatusNote =
    mode === 'handsfree'
      ? 'Hands-free listening active — say “Start tour”, “Craft story”, “Etiquette”, or ask any question.'
      : 'Listening for your question...';

  const rec = new Ctor();
  rec.lang = getLangLocale(selectedLanguage);
  rec.continuous = mode === 'handsfree';
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  rec.onresult = (event: SpeechRecognitionEvent) => {
    let interim = '';
    let finalChunk = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const piece = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) {
        finalChunk += piece;
      } else {
        interim += piece;
      }
    }
    liveInterimTranscript = interim;
    const interimEl = document.getElementById('ag-live-transcript');
    if (interimEl) {
      interimEl.textContent = interim || finalChunk || 'Listening...';
    }
    if (finalChunk.trim()) {
      if (mode === 'once') {
        stopVoiceRecognition();
      }
      handleSpokenCommand(finalChunk);
    }
  };

  rec.onerror = (ev: SpeechRecognitionErrorEvent) => {
    if (ev.error === 'no-speech' && listeningMode === 'handsfree') {
      return;
    }
    if (ev.error === 'aborted') {
      return;
    }
    const friendly =
      ev.error === 'not-allowed'
        ? 'Microphone permission denied. Allow mic access in your browser bar or type below.'
        : `Voice capture stopped (${ev.error}).`;
    voiceStatusNote = friendly;
    if (ev.error === 'not-allowed') {
      resumeHandsFreeAfterSpeech = false;
      stopVoiceRecognition();
      showToast(friendly, 'error');
    }
    notifyStore();
  };

  rec.onend = () => {
    if (listeningMode === 'handsfree' && !isPlaying && !isGenerating && !resumeHandsFreeAfterSpeech) {
      try {
        rec.start();
        return;
      } catch {
        // fall through to idle
      }
    }
    if (listeningMode === 'once') {
      listeningMode = 'off';
    }
    activeRecognition = null;
    notifyStore();
  };

  activeRecognition = rec;
  try {
    rec.start();
  } catch (err) {
    listeningMode = 'off';
    activeRecognition = null;
    voiceStatusNote = err instanceof Error ? err.message : 'Unable to start microphone.';
  }
  notifyStore();
}

export function renderAudioGuideWidget(): string {
  const workshops = appState.experiences;
  const ws = getSelectedWorkshop();
  if (!ws) {
    return `<div class="bg-white rounded-3xl border border-stone-200 p-8 text-center text-sm text-stone-600">No artisan workshops are loaded yet.</div>`;
  }

  const offlineMap = readOfflineScripts();
  const hasVoiceApi = Boolean(getSpeechRecognitionCtor());
  const savedForWorkshopCount = CHAPTERS.filter((c) =>
    Boolean(offlineMap[makeCacheKey(ws.id, c.id, selectedLanguage)])
  ).length;

  return `
    <div class="bg-white rounded-3xl border border-stone-200 overflow-hidden shadow-xs">
      <!-- Top Studio Header -->
      <div class="p-6 sm:p-8 border-b border-stone-200/80 flex flex-wrap items-start justify-between gap-4">
        <div class="max-w-2xl">
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">
            Voice-Activated Workshop Companion
          </p>
          <h2 class="font-display text-2xl sm:text-3xl font-semibold text-[#1A241E] mt-1">
            Artisan Workshop Audio Guide Assistant
          </h2>
          <p class="text-sm text-stone-600 mt-1.5 leading-relaxed">
            Explore pottery courtyards, handloom guilds, and village kitchens hands-free. Ask questions aloud or trigger curated story stops in your preferred language.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 text-xs">
          <label class="flex items-center gap-2 bg-[#F8FAF7] border border-stone-200 rounded-xl px-3 py-2">
            <span class="text-stone-500 font-medium">Language</span>
            <select id="ag-lang-select" class="bg-transparent font-semibold text-[#1A241E] focus:outline-none">
              ${GUIDE_LANGUAGES.map(
                (l) => `<option value="${escapeHtml(l.label)}" ${l.label === selectedLanguage ? 'selected' : ''}>${escapeHtml(l.label)}</option>`
              ).join('')}
            </select>
          </label>
          <label class="flex items-center gap-2 bg-[#F8FAF7] border border-stone-200 rounded-xl px-3 py-2">
            <span class="text-stone-500 font-medium">Voice</span>
            <select id="ag-voice-select" class="bg-transparent font-semibold text-[#1A241E] focus:outline-none">
              ${GUIDE_VOICES.map(
                (v) => `<option value="${escapeHtml(v.name)}" ${v.name === selectedVoice ? 'selected' : ''}>${escapeHtml(v.name)} (${escapeHtml(v.desc)})</option>`
              ).join('')}
            </select>
          </label>
        </div>
      </div>

      <div class="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <!-- Left Column: Active Workshop + Voice Controls + Chapter Stops -->
        <div class="lg:col-span-5 space-y-5">
          <div>
            <label for="ag-workshop-select" class="block text-xs font-semibold text-stone-600 mb-1.5">
              Select Artisan Workshop or Cultural Stop
            </label>
            <select
              id="ag-workshop-select"
              class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-[#F8FAF7] text-sm font-semibold text-[#1A241E]"
            >
              ${workshops
                .map(
                  (item) =>
                    `<option value="${escapeHtml(item.id)}" ${item.id === ws.id ? 'selected' : ''}>${escapeHtml(item.businessName)} · ${escapeHtml(item.location)}</option>`
                )
                .join('')}
            </select>
          </div>

          <!-- Active Workshop Preview -->
          <div class="rounded-2xl border border-stone-200 overflow-hidden bg-[#F8FAF7]">
            <div class="aspect-[16/9] bg-stone-100 overflow-hidden">
              <img
                src="${ws.imageUrl}"
                alt="${escapeHtml(ws.businessName)}"
                referrerpolicy="no-referrer"
                class="w-full h-full object-cover"
              />
            </div>
            <div class="p-4">
              <div class="flex items-center justify-between text-xs text-stone-500">
                <span class="font-medium text-[#6B4F3B]">${escapeHtml(ws.category)} · ${escapeHtml(ws.location)}</span>
                <span class="font-mono tabular-nums text-[#1E5631] font-semibold">${formatCurrency(ws.pricing)}</span>
              </div>
              <h3 class="font-display text-lg font-semibold text-[#1A241E] mt-1">${escapeHtml(ws.businessName)}</h3>
              <p class="text-xs text-stone-600 mt-1 line-clamp-2 leading-relaxed">${escapeHtml(ws.description)}</p>
              <div class="mt-2.5 pt-2.5 border-t border-stone-200/70 flex items-center justify-between text-[11px] text-stone-500">
                <span>${escapeHtml(ws.operatingHours)}</span>
                <span class="font-mono tabular-nums text-[#1E5631]">${savedForWorkshopCount}/4 saved offline</span>
              </div>
            </div>
          </div>

          <!-- Voice Activation Deck -->
          <div class="rounded-2xl border ${listeningMode !== 'off' ? 'border-[#D97736] bg-amber-50/50' : 'border-stone-200 bg-[#F8FAF7]'} p-4 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <div class="text-xs font-semibold text-[#1A241E]">
                ${
                  listeningMode === 'handsfree'
                    ? 'Hands-Free Voice Mode Active'
                    : listeningMode === 'once'
                      ? 'Listening for Your Question...'
                      : 'Voice Activation'
                }
              </div>
              <div class="flex items-center gap-1 h-4" aria-hidden="true">
                ${[0, 1, 2, 3, 4]
                  .map(
                    (idx) =>
                      `<span class="w-1 rounded-full transition-all duration-200 ${
                        listeningMode !== 'off'
                          ? 'bg-[#D97736] animate-pulse'
                          : isPlaying
                            ? 'bg-[#1E5631] animate-pulse'
                            : 'bg-stone-300'
                      }" style="height: ${
                        listeningMode !== 'off' || isPlaying ? `${8 + ((idx * 5) % 9)}px` : '5px'
                      }; animation-delay: ${idx * 110}ms;"></span>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                id="ag-mic-once-btn"
                type="button"
                ${!hasVoiceApi || isGenerating ? 'disabled' : ''}
                class="px-4 py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                ${listeningMode === 'once' ? 'Listening... (Tap to Cancel)' : 'Tap to Speak Question'}
              </button>
              <button
                id="ag-handsfree-btn"
                type="button"
                ${!hasVoiceApi ? 'disabled' : ''}
                class="px-4 py-2.5 rounded-xl border text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap ${
                  listeningMode === 'handsfree'
                    ? 'bg-[#D97736] border-[#D97736] text-white'
                    : 'bg-white border-stone-300 text-[#1A241E] hover:border-[#D97736]'
                }"
              >
                ${listeningMode === 'handsfree' ? 'Turn Off Hands-Free' : 'Enable Hands-Free Mode'}
              </button>
            </div>

            <div id="ag-live-transcript" class="text-xs text-stone-600 leading-relaxed min-h-[1.25rem]">
              ${escapeHtml(liveInterimTranscript || voiceStatusNote)}
            </div>

            ${
              lastHeardCommand
                ? `<div class="text-[11px] font-mono text-stone-500 border-t border-stone-200/70 pt-2">
                    Last heard: “${escapeHtml(lastHeardCommand)}”
                  </div>`
                : ''
            }
          </div>

          <!-- 4 Guided Audio Chapters -->
          <div class="space-y-2">
            <div class="text-xs font-semibold text-stone-500">Guided Tour Stops (Click or Speak Cue)</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              ${CHAPTERS.map((ch) => {
                const isActive = activeChapter === ch.id && Boolean(currentNarration);
                const isSaved = Boolean(offlineMap[makeCacheKey(ws.id, ch.id, selectedLanguage)]);
                return `
                  <button
                    type="button"
                    data-ag-chapter="${ch.id}"
                    ${isGenerating ? 'disabled' : ''}
                    class="text-left rounded-xl p-3 border transition-colors disabled:opacity-50 ${
                      isActive
                        ? 'bg-[#1E5631] border-[#1E5631] text-white'
                        : 'bg-white border-stone-200 hover:border-[#1E5631] text-[#1A241E]'
                    }"
                  >
                    <div class="flex items-center justify-between text-[11px] font-mono ${isActive ? 'text-emerald-200' : 'text-stone-400'}">
                      <span>${ch.number} · ${ch.voiceCue}</span>
                      ${isSaved ? `<span class="${isActive ? 'text-emerald-200' : 'text-[#1E5631]'}">Saved</span>` : ''}
                    </div>
                    <div class="text-xs font-semibold mt-1">${escapeHtml(ch.label)}</div>
                    <div class="text-[11px] mt-0.5 leading-snug ${isActive ? 'text-emerald-100/85' : 'text-stone-500'}">
                      ${escapeHtml(ch.hint)}
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <!-- Right Column: Live Player, Narration Script, Ask Form & History -->
        <div class="lg:col-span-7 space-y-6">
          <!-- Audio Player Surface -->
          <div class="rounded-2xl bg-[#143D22] text-white p-5 sm:p-6 space-y-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div class="text-[11px] font-mono uppercase tracking-wider text-emerald-200">
                  ${
                    isGenerating
                      ? 'Synthesizing Studio Audio...'
                      : currentNarration
                        ? `${escapeHtml(currentNarration.language)} · ${
                            currentAudioSource === 'gemini-tts'
                              ? `Gemini Voice (${escapeHtml(currentNarration.voiceName)})`
                              : currentAudioSource === 'browser-speech'
                                ? 'Device Speech Voice'
                                : 'Script Ready'
                          }`
                        : 'Select a Chapter or Ask Aloud'
                  }
                </div>
                <h3 class="font-display text-xl sm:text-2xl font-semibold mt-1">
                  ${escapeHtml(currentNarration?.title || `Ready at ${ws.businessName}`)}
                </h3>
              </div>

              <div class="flex items-center gap-1.5 text-xs">
                ${[0.9, 1.0, 1.15, 1.3]
                  .map(
                    (rate) => `
                  <button
                    type="button"
                    data-ag-rate="${rate}"
                    class="px-2 py-1 rounded-lg font-mono tabular-nums transition-colors ${
                      playbackRate === rate
                        ? 'bg-white text-[#143D22] font-semibold'
                        : 'bg-white/10 text-emerald-100 hover:bg-white/20'
                    }"
                  >
                    ${rate.toFixed(rate === 1 ? 1 : 2).replace(/\.00$/, '.0')}x
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>

            <!-- Progress Track -->
            <div class="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
              <div
                id="ag-progress-bar"
                class="h-full bg-[#D97736] transition-all duration-150"
                style="width: ${activeProgressPct}%"
              ></div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex flex-wrap items-center gap-2.5">
                <button
                  id="ag-play-pause-btn"
                  type="button"
                  ${!currentNarration || isGenerating ? 'disabled' : ''}
                  class="px-4 py-2 rounded-xl bg-[#D97736] hover:bg-[#c36629] disabled:opacity-40 text-white text-xs font-semibold transition-colors"
                >
                  ${isPlaying ? 'Pause' : currentAudioDataUrl || currentNarration ? 'Play Narration' : 'Start'}
                </button>
                <button
                  id="ag-replay-btn"
                  type="button"
                  ${!currentNarration || isGenerating ? 'disabled' : ''}
                  class="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs font-semibold transition-colors"
                >
                  Replay
                </button>
                <button
                  id="ag-stop-btn"
                  type="button"
                  ${!isPlaying ? 'disabled' : ''}
                  class="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs font-semibold transition-colors"
                >
                  Stop
                </button>
                <button
                  id="ag-start-overview-btn"
                  type="button"
                  ${isGenerating ? 'disabled' : ''}
                  class="px-3.5 py-2 rounded-xl bg-white text-[#143D22] hover:bg-emerald-50 disabled:opacity-40 text-xs font-semibold transition-colors"
                >
                  ${isGenerating ? 'Generating...' : 'Narrate Welcome Stop'}
                </button>
              </div>
              <span id="ag-time-readout" class="font-mono tabular-nums text-xs text-emerald-200">
                ${escapeHtml(activeTimeLabel)}
              </span>
            </div>

            ${
              currentAudioError
                ? `<div class="rounded-xl bg-black/25 border border-white/15 px-3.5 py-2 text-[11px] text-amber-200">
                    ${escapeHtml(currentAudioError)}
                  </div>`
                : ''
            }
          </div>

          <!-- Typed / Follow-Up Question Input -->
          <form id="ag-question-form" class="flex flex-col sm:flex-row gap-2.5">
            <input
              id="ag-question-input"
              type="text"
              value="${escapeHtml(typedQuestion)}"
              placeholder="Ask anything: “How long does the kiln firing take?” or “Can I take photos?”"
              class="flex-1 px-4 py-3 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1E5631]/25"
            />
            <button
              type="submit"
              ${isGenerating ? 'disabled' : ''}
              class="px-5 py-3 rounded-xl bg-[#1E5631] hover:bg-[#143D22] disabled:opacity-50 text-white text-sm font-semibold whitespace-nowrap"
            >
              ${isGenerating ? 'Thinking...' : 'Ask Audio Guide'}
            </button>
          </form>

          <!-- Transcript & Highlights -->
          ${
            currentNarration
              ? `
              <div class="rounded-2xl border border-stone-200 bg-[#F8FAF7] p-5 space-y-4">
                <div>
                  <div class="text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Spoken Transcript
                  </div>
                  <p class="text-sm sm:text-[15px] text-[#1A241E] mt-2 leading-relaxed whitespace-pre-line">
                    ${escapeHtml(currentNarration.script)}
                  </p>
                </div>

                ${
                  currentNarration.highlights.length > 0
                    ? `<div class="pt-4 border-t border-stone-200/80">
                        <div class="text-xs font-semibold text-stone-500 mb-2">Key Things to Notice</div>
                        <ul class="space-y-1.5 text-xs text-stone-700">
                          ${currentNarration.highlights.map((h) => `<li>· ${escapeHtml(h)}</li>`).join('')}
                        </ul>
                      </div>`
                    : ''
                }

                ${
                  currentNarration.followUpPrompts.length > 0
                    ? `<div class="pt-4 border-t border-stone-200/80">
                        <div class="text-xs font-semibold text-stone-500 mb-2">Tap or Say Next</div>
                        <div class="flex flex-wrap gap-2">
                          ${currentNarration.followUpPrompts
                            .map(
                              (q) =>
                                `<button type="button" data-ag-ask-chip="${escapeHtml(q)}" class="px-3 py-1.5 rounded-lg bg-white border border-stone-200 hover:border-[#1E5631] text-xs text-[#1A241E] transition-colors">
                                  “${escapeHtml(q)}”
                                </button>`
                            )
                            .join('')}
                        </div>
                      </div>`
                    : ''
                }
              </div>
              `
              : `
              <div class="rounded-2xl border border-stone-200 bg-[#F8FAF7] p-5 space-y-3">
                <div class="text-xs font-semibold uppercase tracking-wider text-stone-500">
                  Voice Command Cheat Sheet
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-stone-700">
                  <div><strong class="text-[#1E5631]">“Start tour”</strong> — Welcome narration</div>
                  <div><strong class="text-[#1E5631]">“Craft story”</strong> — Heritage &amp; lineage</div>
                  <div><strong class="text-[#1E5631]">“Technique”</strong> — Tools &amp; materials</div>
                  <div><strong class="text-[#1E5631]">“Etiquette”</strong> — Photos &amp; fair buying</div>
                  <div><strong class="text-[#1E5631]">“Pause” / “Repeat”</strong> — Player control</div>
                  <div><strong class="text-[#1E5631]">“Next workshop”</strong> — Move to next stop</div>
                </div>
              </div>
              `
          }

          <!-- Recent Narration Log -->
          ${
            guideHistory.length > 0
              ? `
              <div class="pt-4 border-t border-stone-200/80">
                <div class="flex items-center justify-between mb-2.5">
                  <div class="text-xs font-semibold text-stone-500">Recent Audio Guide Stops</div>
                  <button type="button" id="ag-clear-log-btn" class="text-xs text-stone-400 hover:text-stone-700">
                    Clear Log
                  </button>
                </div>
                <div class="space-y-2 max-h-56 overflow-y-auto pr-1">
                  ${guideHistory
                    .map(
                      (entry) => `
                    <div class="rounded-xl bg-[#F8FAF7] border border-stone-200/80 px-3.5 py-2.5 text-xs">
                      <div class="flex items-center justify-between gap-2 text-stone-500">
                        <span class="font-semibold text-[#1A241E] truncate">${escapeHtml(entry.title)} · ${escapeHtml(entry.workshopName)}</span>
                        <span class="font-mono tabular-nums shrink-0">${escapeHtml(entry.timestamp)}</span>
                      </div>
                      ${entry.question ? `<div class="text-[11px] text-[#6B4F3B] mt-0.5">Asked: “${escapeHtml(entry.question)}”</div>` : ''}
                      <p class="text-stone-600 mt-1 line-clamp-2 leading-relaxed">${escapeHtml(entry.script)}</p>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </div>
              `
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

export function bindAudioGuideEvents(root: HTMLElement) {
  root.querySelector('#ag-workshop-select')?.addEventListener('change', (e) => {
    const id = (e.target as HTMLSelectElement).value;
    selectAudioGuideWorkshop(id);
    notifyStore();
  });

  root.querySelector('#ag-lang-select')?.addEventListener('change', (e) => {
    selectedLanguage = (e.target as HTMLSelectElement).value;
    currentAudioDataUrl = null;
    notifyStore();
  });

  root.querySelector('#ag-voice-select')?.addEventListener('change', (e) => {
    selectedVoice = (e.target as HTMLSelectElement).value;
    notifyStore();
  });

  root.querySelector('#ag-mic-once-btn')?.addEventListener('click', () => {
    if (listeningMode === 'once') {
      stopVoiceRecognition();
      voiceStatusNote = 'Voice capture cancelled.';
      notifyStore();
    } else {
      startVoiceRecognition('once');
    }
  });

  root.querySelector('#ag-handsfree-btn')?.addEventListener('click', () => {
    startVoiceRecognition('handsfree');
  });

  root.querySelectorAll('[data-ag-chapter]').forEach((el) => {
    el.addEventListener('click', () => {
      const mode = (el.getAttribute('data-ag-chapter') || 'overview') as WorkshopAudioGuideMode;
      void runGuideChapter(mode);
    });
  });

  root.querySelector('#ag-start-overview-btn')?.addEventListener('click', () => {
    void runGuideChapter('overview');
  });

  root.querySelector('#ag-play-pause-btn')?.addEventListener('click', () => {
    togglePlayPause();
  });

  root.querySelector('#ag-replay-btn')?.addEventListener('click', () => {
    if (!currentNarration) return;
    if (currentAudioDataUrl) {
      playDataUrlAudio(currentAudioDataUrl);
    } else {
      playBrowserSpeech(currentNarration.script);
    }
  });

  root.querySelector('#ag-stop-btn')?.addEventListener('click', () => {
    stopAudioPlayback(true);
    resumeHandsFreeIfNeeded();
    notifyStore();
  });

  root.querySelectorAll('[data-ag-rate]').forEach((el) => {
    el.addEventListener('click', () => {
      const rate = Number(el.getAttribute('data-ag-rate') || 1);
      playbackRate = Number.isFinite(rate) ? rate : 1;
      if (activeAudioEl) {
        activeAudioEl.playbackRate = playbackRate;
      }
      notifyStore();
    });
  });

  root.querySelector('#ag-question-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = root.querySelector('#ag-question-input') as HTMLInputElement | null;
    const question = input?.value.trim() || '';
    if (!question) {
      showToast('Type or speak a question about this workshop.', 'info');
      return;
    }
    typedQuestion = question;
    void runGuideChapter('qa', question);
  });

  root.querySelectorAll('[data-ag-ask-chip]').forEach((el) => {
    el.addEventListener('click', () => {
      const q = el.getAttribute('data-ag-ask-chip') || '';
      if (!q) return;
      typedQuestion = q;
      void runGuideChapter('qa', q);
    });
  });

  root.querySelector('#ag-clear-log-btn')?.addEventListener('click', () => {
    guideHistory = [];
    notifyStore();
  });
}
