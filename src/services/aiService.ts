import { GoogleGenAI } from '@google/genai';

async function postJson<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export interface ItineraryStop {
  timeOfDay: 'Morning' | 'Midday' | 'Afternoon' | 'Evening';
  timeLabel: string;
  title: string;
  location: string;
  description: string;
  estimatedCostUsd: number;
  localTip: string;
  category: 'destination' | 'homestay' | 'guide' | 'experience' | 'dining';
  matchedListingId?: string;
}

export interface ItineraryDay {
  dayNumber: number;
  theme: string;
  summary: string;
  recommendedStay: string;
  stops: ItineraryStop[];
}

export interface GeneratedItinerary {
  title: string;
  region: string;
  durationDays: number;
  pace: string;
  budgetTier: string;
  travelers: number;
  overview: string;
  estimatedTotalUsd: number;
  packingTips: string[];
  days: ItineraryDay[];
}

export async function generateCustomItinerary(params: {
  region: string;
  days: number;
  travelers: number;
  budgetTier: 'Value' | 'Balanced' | 'Comfort';
  pace: 'Relaxed' | 'Balanced' | 'Active';
  interests: string[];
  notes?: string;
  refinement?: string;
  currentItinerary?: GeneratedItinerary | null;
  catalog: {
    destinations: Array<{ id: string; name: string; region: string; category: string; entryFee: number }>;
    homestays: Array<{ id: string; name: string; location: string; pricePerNight: number }>;
    guides: Array<{ id: string; name: string; location: string; pricePerTour: number; expertise: string[] }>;
    experiences: Array<{ id: string; businessName: string; location: string; category: string; pricing: number }>;
  };
}) {
  return postJson<{ model: string; itinerary: GeneratedItinerary }>('/api/gemini/itinerary', params);
}

export async function sendChatMessage(params: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  mode: 'fast' | 'standard' | 'complex' | 'thinking';
  systemContext?: string;
}) {
  return postJson<{ model: string; text: string }>('/api/gemini/chat', params);
}

export async function runSearchGrounding(query: string) {
  return postJson<{ text: string; sources: Array<{ title: string; uri: string }> }>(
    '/api/gemini/search-grounding',
    { query }
  );
}

export async function runMapsGrounding(query: string, lat = 11.6854, lng = 76.132) {
  return postJson<{
    text: string;
    places: Array<{
      title: string;
      uri: string;
      reviewSnippets: Array<{ uri: string; text: string }>;
    }>;
  }>('/api/gemini/maps-grounding', { query, lat, lng });
}

export async function runSemanticEmbedSearch(params: {
  query?: string;
  queryMediaBase64?: string;
  queryMediaMimeType?: string;
  items: Array<{ id: string; type: string; text: string }>;
}) {
  return postJson<{ ranked: Array<{ id: string; type: string; score: number }> }>(
    '/api/gemini/embed-search',
    params
  );
}

export async function analyzeUploadedMedia(params: {
  prompt: string;
  base64Data: string;
  mimeType: string;
  kind: 'document' | 'image' | 'video';
}) {
  return postJson<{ model: string; text: string }>('/api/gemini/analyze-media', params);
}

export async function generateSpeechAudio(params: {
  text: string;
  voiceName?: string;
  dualSpeaker?: boolean;
  secondVoiceName?: string;
}) {
  return postJson<{ model: string; mimeType: string; audioBase64: string }>('/api/gemini/tts', params);
}

export type WorkshopAudioGuideMode = 'overview' | 'craft-story' | 'technique' | 'etiquette' | 'qa';

export interface WorkshopAudioGuideResponse {
  textModel: string;
  ttsModel: string | null;
  mode: WorkshopAudioGuideMode;
  language: string;
  voiceName: string;
  title: string;
  script: string;
  highlights: string[];
  followUpPrompts: string[];
  audioBase64: string | null;
  audioMimeType: string;
  audioError: string | null;
}

export async function requestWorkshopAudioGuide(params: {
  workshop: {
    id: string;
    businessName: string;
    category: string;
    location: string;
    address?: string;
    description: string;
    operatingHours?: string;
    pricing?: number;
  };
  mode: WorkshopAudioGuideMode;
  question?: string;
  language?: string;
  voiceName?: string;
  includeAudio?: boolean;
}) {
  return postJson<WorkshopAudioGuideResponse>('/api/gemini/workshop-audio-guide', params);
}

export async function transcribeAudioClip(audioBase64: string, mimeType: string) {
  return postJson<{ model: string; transcript: string }>('/api/gemini/transcribe', {
    audioBase64,
    mimeType,
  });
}

export async function generateNanoBananaImage(params: {
  prompt: string;
  aspectRatio: string;
  imageSize: '1K' | '2K' | '4K';
}) {
  return postJson<{ model: string; mimeType: string; imageBase64: string }>(
    '/api/gemini/generate-image',
    params
  );
}

export async function generateLyriaMusic(prompt: string, mode: 'clip' | 'pro' = 'clip') {
  return postJson<{ model: string; mimeType: string; audioBase64: string }>(
    '/api/gemini/generate-music',
    { prompt, mode }
  );
}

export async function generateOmniVideo(params: {
  prompt: string;
  aspectRatio: '16:9' | '9:16';
  imageBase64?: string;
  imageMimeType?: string;
}) {
  return postJson<{ model: string; mimeType: string; videoBase64: string }>(
    '/api/gemini/generate-video',
    params
  );
}

export async function startDeepResearch(query: string) {
  return postJson<{ id: string; status: string }>('/api/gemini/deep-research', { query });
}

export async function pollDeepResearch(id: string) {
  const res = await fetch(`/api/gemini/deep-research/${encodeURIComponent(id)}`);
  const data = (await res.json().catch(() => ({}))) as {
    id: string;
    status: string;
    report?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Deep research poll failed (${res.status})`);
  }
  return data;
}

// Live Audio WebSocket Helper (16kHz PCM mic capture + 24kHz gapless PCM playback)
export interface LiveSessionHandle {
  sendText: (text: string) => void;
  stop: () => void;
}

function floatTo16BitPcmBase64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64Pcm24kToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length / 2;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const lo = binary.charCodeAt(i * 2);
    const hi = binary.charCodeAt(i * 2 + 1);
    let val = (hi << 8) | lo;
    if (val >= 0x8000) val -= 0x10000;
    out[i] = val / 0x8000;
  }
  return out;
}

export async function startLiveAudioSession(params: {
  endpoint: '/ws/live-voice' | '/ws/live-translate' | '/ws/live-transcribe';
  targetLanguage?: string;
  onStatus: (status: string) => void;
  onTranscript: (text: string, role: 'user' | 'model') => void;
  onError: (msg: string) => void;
}): Promise<LiveSessionHandle> {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const query = params.targetLanguage
    ? `?targetLanguage=${encodeURIComponent(params.targetLanguage)}`
    : '';
  const ws = new WebSocket(`${protocol}//${window.location.host}${params.endpoint}${query}`);

  const micStream = await navigator.mediaDevices.getUserMedia({
    audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true },
  });

  const inputCtx = new AudioContext({ sampleRate: 16000 });
  const source = inputCtx.createMediaStreamSource(micStream);
  const processor = inputCtx.createScriptProcessor(4096, 1, 1);

  const outputCtx = new AudioContext({ sampleRate: 24000 });
  let nextPlayTime = outputCtx.currentTime;
  const activeSources: AudioBufferSourceNode[] = [];

  const flushPlayback = () => {
    while (activeSources.length) {
      try {
        activeSources.pop()?.stop();
      } catch {
        // ignore
      }
    }
    nextPlayTime = outputCtx.currentTime;
  };

  processor.onaudioprocess = (ev) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    const channelData = ev.inputBuffer.getChannelData(0);
    const b64 = floatTo16BitPcmBase64(channelData);
    ws.send(JSON.stringify({ type: 'audio', data: b64 }));
  };

  source.connect(processor);
  processor.connect(inputCtx.destination);

  ws.onopen = () => params.onStatus('Connected — waiting for Gemini Live session...');
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as {
        type: string;
        model?: string;
        text?: string;
        data?: string;
        message?: string;
      };
      if (msg.type === 'ready') {
        params.onStatus(`Live (${msg.model || 'Gemini Live'}) — Speak naturally`);
      } else if (msg.type === 'interrupted') {
        flushPlayback();
      } else if (msg.type === 'input_transcript' && msg.text) {
        params.onTranscript(msg.text, 'user');
      } else if ((msg.type === 'transcript' || msg.type === 'text') && msg.text) {
        params.onTranscript(msg.text, 'model');
      } else if (msg.type === 'audio' && msg.data) {
        const samples = base64Pcm24kToFloat32(msg.data);
        const audioBuf = outputCtx.createBuffer(1, samples.length, 24000);
        audioBuf.getChannelData(0).set(samples);
        const node = outputCtx.createBufferSource();
        node.buffer = audioBuf;
        node.connect(outputCtx.destination);
        const startAt = Math.max(outputCtx.currentTime + 0.02, nextPlayTime);
        node.start(startAt);
        nextPlayTime = startAt + audioBuf.duration;
        activeSources.push(node);
      } else if (msg.type === 'error' && msg.message) {
        params.onError(msg.message);
      } else if (msg.type === 'closed') {
        params.onStatus('Session ended');
      }
    } catch {
      // ignore malformed message
    }
  };

  ws.onerror = () => params.onError('WebSocket connection error.');

  const stop = () => {
    flushPlayback();
    try {
      processor.disconnect();
      source.disconnect();
    } catch {
      // ignore
    }
    micStream.getTracks().forEach((t) => t.stop());
    inputCtx.close().catch(() => {});
    outputCtx.close().catch(() => {});
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close();
    }
    params.onStatus('Disconnected');
  };

  return {
    sendText: (text: string) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'text', text }));
      }
    },
    stop,
  };
}

// Genie 4 Playable Worlds (Server-minted ephemeral token + client WebRTC)
export interface GenieWorldHandle {
  sendAction: (keys: string[]) => void;
  stop: () => Promise<void>;
}

export async function startGenieWorld(params: {
  prompt: string;
  videoEl: HTMLVideoElement;
  onStatus: (status: string) => void;
}): Promise<GenieWorldHandle> {
  params.onStatus('Requesting ephemeral Genie 4 session token...');
  const { token, model } = await postJson<{ token: string; model: string }>('/api/gemini/genie-session', {});

  const clientAi = new GoogleGenAI({
    apiKey: token,
    apiVersion: 'v1beta',
  }) as unknown as {
    interactions?: {
      connect?: (opts: Record<string, unknown>) => Promise<{
        send?: (payload: Record<string, unknown>) => void;
        complete?: () => Promise<void>;
        close?: () => void;
      }>;
    };
  };

  if (!clientAi.interactions?.connect) {
    throw new Error(
      'Your browser SDK build could not open a Genie 4 Live WebRTC connection. Ensure a paid Gemini API key with Genie 4 preview access is configured in Settings > Secrets.'
    );
  }

  params.onStatus('Connecting WebRTC world stream...');
  const session = await clientAi.interactions.connect({
    model,
    input: [{ type: 'text', text: params.prompt }],
    callbacks: {
      ontrack: (ev: RTCTrackEvent) => {
        if (ev.streams?.[0]) {
          params.videoEl.srcObject = ev.streams[0];
          params.videoEl.play().catch(() => {});
          params.onStatus('World active — use W/A/S/D or arrow buttons to explore');
        }
      },
      onclose: () => params.onStatus('Genie 4 world closed'),
    },
  });

  const onKeyDown = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
      session.send?.({ action: { keys: [key] } });
    }
  };
  window.addEventListener('keydown', onKeyDown);

  return {
    sendAction: (keys: string[]) => {
      session.send?.({ action: { keys } });
    },
    stop: async () => {
      window.removeEventListener('keydown', onKeyDown);
      params.videoEl.srcObject = null;
      try {
        if (session.complete) {
          await session.complete();
        } else {
          session.close?.();
        }
      } catch {
        // ignore teardown error
      }
      params.onStatus('Disconnected');
    },
  };
}
