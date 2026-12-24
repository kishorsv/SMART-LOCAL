import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';

function createAiClient(apiVersion?: 'v1' | 'v1beta') {
  if (!GEMINI_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey: GEMINI_API_KEY,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

let cachedV1Ai: GoogleGenAI | null = null;
let cachedV1BetaAi: GoogleGenAI | null = null;
let hydrogenOverloadUntil = 0;

function getAi(): GoogleGenAI {
  if (!cachedV1Ai) cachedV1Ai = createAiClient();
  return cachedV1Ai;
}

function getBetaAi(): GoogleGenAI {
  if (!cachedV1BetaAi) cachedV1BetaAi = createAiClient('v1beta');
  return cachedV1BetaAi;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return {
      status: 429,
      message:
        'Gemini API quota or rate limit reached. If this is a paid-tier model, configure a paid GEMINI_API_KEY in Settings > Secrets and try again.',
    };
  }
  if (lower.includes('403') || lower.includes('permission') || lower.includes('api key') || lower.includes('billing')) {
    return {
      status: 403,
      message:
        'This model requires billing or a valid GEMINI_API_KEY with access enabled. Update GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (
    lower.includes('503') ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return {
      status: 503,
      message:
        'Gemini is temporarily experiencing high demand. Please try generating your itinerary again in a few moments.',
    };
  }
  if (lower.includes('404') || lower.includes('not found')) {
    return {
      status: 404,
      message: `Requested Gemini model or endpoint was unavailable: ${raw}`,
    };
  }
  return { status: 500, message: raw || 'Unexpected Gemini API error.' };
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(GEMINI_API_KEY),
      timestamp: new Date().toISOString(),
    });
  });

  // Real-time Tourism Exchange Rates Proxy (10-min cache + dual live upstream feeds)
  interface CachedRatesPayload {
    base: string;
    rates: Record<string, number>;
    provider: string;
    updatedAtUtc: string;
    fetchedAtMs: number;
    live: boolean;
  }

  const FX_CACHE_DIR = path.join(__dirname, '.fx_cache');
  const FX_CACHE_FILE = path.join(FX_CACHE_DIR, 'rates.json');

  function loadPersistedFxRates(): CachedRatesPayload | null {
    try {
      if (!fs.existsSync(FX_CACHE_FILE)) return null;
      const raw = fs.readFileSync(FX_CACHE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<CachedRatesPayload>;
      if (parsed?.rates && typeof parsed.rates.INR === 'number' && parsed.rates.INR > 0) {
        return {
          base: parsed.base || 'USD',
          rates: { ...parsed.rates, USD: 1 },
          provider: parsed.provider || 'Saved Server FX Cache',
          updatedAtUtc: parsed.updatedAtUtc || new Date().toUTCString(),
          fetchedAtMs: typeof parsed.fetchedAtMs === 'number' ? parsed.fetchedAtMs : Date.now(),
          live: Boolean(parsed.live),
        };
      }
    } catch {
      // Ignore corrupt or inaccessible cache file
    }
    return null;
  }

  function savePersistedFxRates(payload: CachedRatesPayload): void {
    try {
      fs.mkdirSync(FX_CACHE_DIR, { recursive: true });
      fs.writeFileSync(FX_CACHE_FILE, JSON.stringify(payload), 'utf-8');
    } catch {
      // Ignore read-only filesystem or disk errors
    }
  }

  let cachedCurrencyRates: CachedRatesPayload | null = loadPersistedFxRates();
  const CURRENCY_CACHE_TTL_MS = 10 * 60 * 1000;
  const FALLBACK_USD_RATES: Record<string, number> = {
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

  async function fetchLiveUsdRates(): Promise<CachedRatesPayload> {
    const controller1 = new AbortController();
    const timer1 = setTimeout(() => controller1.abort(), 5000);
    try {
      const r1 = await fetch('https://open.er-api.com/v6/latest/USD', { signal: controller1.signal });
      if (r1.ok) {
        const data = (await r1.json()) as {
          result?: string;
          time_last_update_utc?: string;
          rates?: Record<string, number>;
        };
        if (data?.rates && typeof data.rates.INR === 'number') {
          return {
            base: 'USD',
            rates: { ...data.rates, USD: 1 },
            provider: 'ExchangeRate-API (Live)',
            updatedAtUtc: data.time_last_update_utc || new Date().toUTCString(),
            fetchedAtMs: Date.now(),
            live: true,
          };
        }
      }
    } catch {
      // Fall through to secondary live provider
    } finally {
      clearTimeout(timer1);
    }

    const controller2 = new AbortController();
    const timer2 = setTimeout(() => controller2.abort(), 5000);
    try {
      const r2 = await fetch('https://api.frankfurter.dev/v1/latest?base=USD', { signal: controller2.signal });
      if (r2.ok) {
        const data = (await r2.json()) as {
          date?: string;
          rates?: Record<string, number>;
        };
        if (data?.rates && typeof data.rates.INR === 'number') {
          return {
            base: 'USD',
            rates: { ...FALLBACK_USD_RATES, ...data.rates, USD: 1 },
            provider: 'Frankfurter / ECB (Live)',
            updatedAtUtc: data.date ? `${data.date} (ECB Reference)` : new Date().toUTCString(),
            fetchedAtMs: Date.now(),
            live: true,
          };
        }
      }
    } catch {
      // Fall through to cache / baseline
    } finally {
      clearTimeout(timer2);
    }

    if (cachedCurrencyRates) {
      return {
        ...cachedCurrencyRates,
        live: false,
      };
    }

    return {
      base: 'USD',
      rates: { ...FALLBACK_USD_RATES },
      provider: 'Offline Reference Rates',
      updatedAtUtc: new Date().toUTCString(),
      fetchedAtMs: Date.now(),
      live: false,
    };
  }

  app.get('/api/currency/rates', async (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheValid =
      cachedCurrencyRates &&
      cachedCurrencyRates.live &&
      Date.now() - cachedCurrencyRates.fetchedAtMs < CURRENCY_CACHE_TTL_MS;

    if (!forceRefresh && cacheValid && cachedCurrencyRates) {
      res.setHeader('X-FX-Cache-Status', 'HIT');
      res.setHeader('Cache-Control', 'public, max-age=600, stale-while-revalidate=86400');
      return res.json(cachedCurrencyRates);
    }

    const payload = await fetchLiveUsdRates();
    if (payload.live) {
      cachedCurrencyRates = payload;
      savePersistedFxRates(payload);
      res.setHeader('X-FX-Cache-Status', 'MISS-LIVE');
    } else if (cachedCurrencyRates) {
      res.setHeader('X-FX-Cache-Status', 'STALE-FALLBACK');
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=86400');
      return res.json({
        ...cachedCurrencyRates,
        live: false,
      });
    } else {
      cachedCurrencyRates = payload;
      res.setHeader('X-FX-Cache-Status', 'BASELINE');
    }
    res.setHeader('Cache-Control', 'public, max-age=600, stale-while-revalidate=86400');
    res.json(payload);
  });

  // 0. Structured Custom Local Trip Itinerary Builder (Gemini Interactions API)
  app.post('/api/gemini/itinerary', async (req, res) => {
    try {
      const {
        region = 'All Highland Regions',
        days = 3,
        travelers = 2,
        budgetTier = 'Balanced',
        pace = 'Balanced',
        interests = [],
        notes = '',
        refinement = '',
        currentItinerary = null,
        catalog = {},
      } = req.body as {
        region?: string;
        days?: number;
        travelers?: number;
        budgetTier?: string;
        pace?: string;
        interests?: string[];
        notes?: string;
        refinement?: string;
        currentItinerary?: unknown;
        catalog?: {
          destinations?: Array<{ id: string; name: string; region: string; category: string; entryFee: number }>;
          homestays?: Array<{ id: string; name: string; location: string; pricePerNight: number }>;
          guides?: Array<{ id: string; name: string; location: string; pricePerTour: number; expertise: string[] }>;
          experiences?: Array<{ id: string; businessName: string; location: string; category: string; pricing: number }>;
        };
      };

      const safeDays = Math.max(1, Math.min(7, Math.round(Number(days) || 3)));
      const safeTravelers = Math.max(1, Math.min(12, Math.round(Number(travelers) || 2)));
      const interestList = Array.isArray(interests)
        ? interests.map((x) => String(x).slice(0, 60)).slice(0, 8)
        : [];

      const catalogSummary = JSON.stringify({
        destinations: (catalog.destinations || []).slice(0, 12),
        homestays: (catalog.homestays || []).slice(0, 10),
        guides: (catalog.guides || []).slice(0, 10),
        experiences: (catalog.experiences || []).slice(0, 12),
      });

      const promptParts = [
        `Build a realistic, deeply local ${safeDays}-day travel schedule for ${safeTravelers} traveler(s).`,
        `Target region: ${String(region).slice(0, 80)}.`,
        `Budget tier: ${String(budgetTier).slice(0, 40)}. Travel pace: ${String(pace).slice(0, 40)}.`,
        interestList.length > 0 ? `Traveler interests: ${interestList.join(', ')}.` : '',
        notes ? `Special notes: ${String(notes).slice(0, 500)}.` : '',
        `Available local portal listings (prioritize matching these real IDs in matchedListingId when relevant): ${catalogSummary}`,
      ];

      if (refinement && currentItinerary) {
        promptParts.push(
          `Existing itinerary JSON to refine: ${JSON.stringify(currentItinerary).slice(0, 8000)}`,
          `User refinement request: ${String(refinement).slice(0, 600)}. Update the schedule thoughtfully while keeping realistic timing and costs.`
        );
      }

      const itinerarySchema = {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Evocative editorial trip title (4-8 words).' },
          region: { type: 'string' },
          durationDays: { type: 'integer' },
          pace: { type: 'string' },
          budgetTier: { type: 'string' },
          travelers: { type: 'integer' },
          overview: { type: 'string', description: 'Concise 2-sentence overview of the route and rhythm.' },
          estimatedTotalUsd: { type: 'number', description: 'Total estimated trip cost in USD for all travelers.' },
          packingTips: {
            type: 'array',
            items: { type: 'string' },
            description: '3 to 4 practical local packing or etiquette tips.',
          },
          days: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                dayNumber: { type: 'integer' },
                theme: { type: 'string', description: 'Short thematic title for the day.' },
                summary: { type: 'string', description: '1-sentence summary of the day.' },
                recommendedStay: { type: 'string', description: 'Recommended local homestay name for this night.' },
                stops: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      timeOfDay: {
                        type: 'string',
                        enum: ['Morning', 'Midday', 'Afternoon', 'Evening'],
                      },
                      timeLabel: { type: 'string', description: 'Clock window such as 07:30 AM - 10:00 AM.' },
                      title: { type: 'string' },
                      location: { type: 'string' },
                      description: { type: 'string', description: 'Specific, vivid 1-2 sentence activity description.' },
                      estimatedCostUsd: { type: 'number' },
                      localTip: { type: 'string', description: 'Practical insider tip from local hosts or guides.' },
                      category: {
                        type: 'string',
                        enum: ['destination', 'homestay', 'guide', 'experience', 'dining'],
                      },
                      matchedListingId: {
                        type: 'string',
                        description: 'Exact listing id from the provided portal catalog if this stop uses one, else empty string.',
                      },
                    },
                    required: [
                      'timeOfDay',
                      'timeLabel',
                      'title',
                      'location',
                      'description',
                      'estimatedCostUsd',
                      'localTip',
                      'category',
                      'matchedListingId',
                    ],
                  },
                },
              },
              required: ['dayNumber', 'theme', 'summary', 'recommendedStay', 'stops'],
            },
          },
        },
        required: [
          'title',
          'region',
          'durationDays',
          'pace',
          'budgetTier',
          'travelers',
          'overview',
          'estimatedTotalUsd',
          'packingTips',
          'days',
        ],
      };

      const runItineraryInteraction = (modelName: string) =>
        getAi().interactions.create({
          model: modelName,
          input: promptParts.filter(Boolean).join('\n'),
          system_instruction:
            'You are the expert regional trip architect for Smart Local Tourism Business Portal. Craft practical, unhurried, culturally respectful day-by-day local schedules with 3 to 4 stops per day (Morning, Midday, Afternoon, Evening). Whenever a stop fits a provided portal destination, homestay, guide, or cultural workshop, set matchedListingId to its exact id from the catalog; otherwise set matchedListingId to an empty string.',
          store: false,
          ...(modelName === 'gemini-4-hydrogen'
            ? { generation_config: { thinking_level: 'low' as const } }
            : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: itinerarySchema,
          },
        });

      const withHardTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeoutPromise = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error(`Request timed out after ${ms}ms`)), ms);
        });
        // Prevent unhandled rejection if the underlying SDK call settles after timeout
        promise.catch(() => {});
        return Promise.race([promise, timeoutPromise]).finally(() => {
          if (timer) clearTimeout(timer);
        });
      };

      const hydrogenInCooldown = Date.now() < hydrogenOverloadUntil;
      const attemptConfigs = hydrogenInCooldown
        ? [{ model: 'gemini-3.5-flash-lite', timeoutMs: 25_000 }]
        : [
            { model: 'gemini-4-hydrogen', timeoutMs: 9_000 },
            { model: 'gemini-3.5-flash-lite', timeoutMs: 25_000 },
          ];

      let interaction: Awaited<ReturnType<typeof runItineraryInteraction>> | null = null;
      let usedModel = attemptConfigs[0].model;
      let lastErr: unknown = null;

      for (let i = 0; i < attemptConfigs.length; i++) {
        const { model: candidateModel, timeoutMs } = attemptConfigs[i];
        try {
          interaction = await withHardTimeout(runItineraryInteraction(candidateModel), timeoutMs);
          usedModel = candidateModel;
          break;
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          const lower = msg.toLowerCase();
          const isTransient =
            lower.includes('503') ||
            lower.includes('high demand') ||
            lower.includes('unavailable') ||
            lower.includes('timed out') ||
            lower.includes('timeout');
          if (candidateModel === 'gemini-4-hydrogen' && isTransient) {
            hydrogenOverloadUntil = Date.now() + 60_000;
          }
          if (!isTransient || i === attemptConfigs.length - 1) {
            throw err;
          }
        }
      }

      if (!interaction) {
        throw lastErr || new Error('Gemini did not return an itinerary response.');
      }

      const rawJson = interaction.output_text?.trim();
      if (!rawJson) {
        return res.status(502).json({ error: 'Gemini returned an empty itinerary response.' });
      }

      const itinerary = JSON.parse(rawJson);
      res.json({
        model: usedModel,
        itinerary,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 1. Multi-turn Chatbot & Intelligence (Fast / Standard / Complex / Deep Thinking)
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const { messages, mode = 'standard', systemContext = '' } = req.body as {
        messages: Array<{ role: 'user' | 'model'; text: string }>;
        mode?: 'fast' | 'standard' | 'complex' | 'thinking';
        systemContext?: string;
      };
      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'messages array is required.' });
      }

      const modelMap: Record<string, string> = {
        fast: 'gemini-3.5-flash-lite',
        standard: 'gemini-4-hydrogen',
        complex: 'gemini-4-neon',
        thinking: 'gemini-4-carbon',
      };
      const model = modelMap[mode] || 'gemini-4-hydrogen';

      const contents = messages.map((m) => ({
        role: m.role === 'model' ? 'model' : 'user',
        parts: [{ text: String(m.text || '').slice(0, 8000) }],
      }));

      const config: Record<string, unknown> = {
        systemInstruction:
          'You are the local tourism concierge for Smart Local Tourism Business Portal. Give practical, warm, accurate guidance on local destinations, eco-homestays, certified guides, cultural workshops, and sustainable travel planning. ' +
          (systemContext ? `Portal context: ${String(systemContext).slice(0, 2000)}` : ''),
      };

      if (mode === 'thinking') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
      }

      const response = await getAi().models.generateContent({
        model,
        contents,
        config,
      });

      res.json({
        model,
        text: response.text || '',
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. Google Search Grounding
  app.post('/api/gemini/search-grounding', async (req, res) => {
    try {
      const { query } = req.body as { query: string };
      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: 'query is required.' });
      }

      const response = await getAi().models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Answer this travel and local tourism question with current, verified information: ${query.slice(0, 2000)}`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const chunks =
        (response.candidates?.[0]?.groundingMetadata?.groundingChunks as Array<{
          web?: { uri?: string; title?: string };
        }>) || [];

      const sources = chunks
        .filter((c) => c.web?.uri)
        .map((c) => ({
          title: c.web?.title || c.web?.uri || 'Source',
          uri: c.web?.uri || '',
        }));

      res.json({
        text: response.text || '',
        sources,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Google Maps Grounding
  app.post('/api/gemini/maps-grounding', async (req, res) => {
    try {
      const { query, lat = 11.6854, lng = 76.132 } = req.body as {
        query: string;
        lat?: number;
        lng?: number;
      };
      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: 'query is required.' });
      }

      const response = await getAi().models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Recommend real nearby places, attractions, local eateries, or viewpoints for a traveler asking: ${query.slice(0, 2000)}`,
        config: {
          tools: [{ googleMaps: {} }],
          toolConfig: {
            retrievalConfig: {
              latLng: {
                latitude: Number(lat),
                longitude: Number(lng),
              },
            },
          },
        },
      });

      const metadata = response.candidates?.[0]?.groundingMetadata as
        | {
            groundingChunks?: Array<{
              maps?: {
                uri?: string;
                title?: string;
                placeAnswerSources?: {
                  reviewSnippets?: Array<{ uri?: string; reviewText?: string }>;
                };
              };
            }>;
          }
        | undefined;

      const places = (metadata?.groundingChunks || [])
        .filter((c) => c.maps?.uri)
        .map((c) => ({
          title: c.maps?.title || 'Google Maps Place',
          uri: c.maps?.uri || '',
          reviewSnippets:
            c.maps?.placeAnswerSources?.reviewSnippets?.map((s) => ({
              uri: s.uri || c.maps?.uri || '',
              text: s.reviewText || '',
            })) || [],
        }));

      res.json({
        text: response.text || '',
        places,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. Smart Semantic & Multimodal Search via gemini-embedding-2
  app.post('/api/gemini/embed-search', async (req, res) => {
    try {
      const { query, queryMediaBase64, queryMediaMimeType, items } = req.body as {
        query?: string;
        queryMediaBase64?: string;
        queryMediaMimeType?: string;
        items: Array<{ id: string; type: string; text: string }>;
      };

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'items array is required.' });
      }

      const queryParts: Array<Record<string, unknown>> = [];
      if (query && query.trim()) {
        queryParts.push({ text: query.trim().slice(0, 2000) });
      }
      if (queryMediaBase64 && queryMediaMimeType) {
        queryParts.push({
          inlineData: {
            mimeType: queryMediaMimeType,
            data: queryMediaBase64,
          },
        });
      }
      if (queryParts.length === 0) {
        return res.status(400).json({ error: 'Provide a search query or uploaded image/audio clip.' });
      }

      const ai = getAi();
      const queryEmbedRes = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: [{ role: 'user', parts: queryParts }],
      });
      const queryVector = queryEmbedRes.embeddings?.[0]?.values || [];
      if (queryVector.length === 0) {
        return res.status(500).json({ error: 'Failed to generate query embedding.' });
      }

      const batchContents = items.slice(0, 40).map((item) => item.text.slice(0, 1200));
      const itemEmbedRes = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: batchContents,
      });

      const ranked = items
        .slice(0, 40)
        .map((item, idx) => {
          const vec = itemEmbedRes.embeddings?.[idx]?.values || [];
          const score = cosineSimilarity(queryVector, vec);
          return { id: item.id, type: item.type, score: Number(score.toFixed(4)) };
        })
        .sort((a, b) => b.score - a.score);

      res.json({ ranked });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. Analyze Documents, Images & Video
  app.post('/api/gemini/analyze-media', async (req, res) => {
    try {
      const { prompt, base64Data, mimeType, kind = 'document' } = req.body as {
        prompt: string;
        base64Data: string;
        mimeType: string;
        kind?: 'document' | 'image' | 'video';
      };

      if (!base64Data || !mimeType) {
        return res.status(400).json({ error: 'base64Data and mimeType are required.' });
      }

      const model = kind === 'document' ? 'gemini-4-hydrogen' : 'gemini-4-neon';
      const response = await getAi().models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: base64Data } },
              {
                text:
                  (prompt || 'Analyze this travel document or media and summarize key insights, itinerary details, pricing, and recommendations.').slice(
                    0,
                    3000
                  ),
              },
            ],
          },
        ],
      });

      res.json({
        model,
        text: response.text || '',
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 6. Text-to-Speech (Single & Dual Speaker via v1beta returning WAV directly)
  app.post('/api/gemini/tts', async (req, res) => {
    try {
      const {
        text,
        voiceName = 'Kore',
        dualSpeaker = false,
        secondVoiceName = 'Puck',
      } = req.body as {
        text: string;
        voiceName?: string;
        dualSpeaker?: boolean;
        secondVoiceName?: string;
      };

      if (!text || typeof text !== 'string') {
        return res.status(400).json({ error: 'text is required.' });
      }

      const model = dualSpeaker ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';
      const speechConfig = dualSpeaker
        ? {
            multiSpeakerVoiceConfig: {
              speakerVoiceConfigs: [
                {
                  speaker: 'Guide',
                  voiceConfig: { prebuiltVoiceConfig: { voiceName } },
                },
                {
                  speaker: 'Traveler',
                  voiceConfig: { prebuiltVoiceConfig: { voiceName: secondVoiceName } },
                },
              ],
            },
          }
        : {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          };

      const response = await getBetaAi().models.generateContent({
        model,
        contents: [{ parts: [{ text: text.slice(0, 3000) }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig,
        },
      });

      const part = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!part?.inlineData?.data) {
        return res.status(500).json({ error: 'No audio was returned by the TTS model.' });
      }

      res.json({
        model,
        mimeType: part.inlineData.mimeType || 'audio/wav',
        audioBase64: part.inlineData.data,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 6b. Voice-Activated Artisan Workshop Audio Guide (Script/Q&A + Gemini 3.8 TTS WAV)
  app.post('/api/gemini/workshop-audio-guide', async (req, res) => {
    try {
      const {
        workshop,
        mode = 'overview',
        question = '',
        language = 'English',
        voiceName = 'Kore',
        includeAudio = true,
      } = req.body as {
        workshop?: {
          id?: string;
          businessName?: string;
          category?: string;
          location?: string;
          address?: string;
          description?: string;
          operatingHours?: string;
          pricing?: number;
        };
        mode?: 'overview' | 'craft-story' | 'technique' | 'etiquette' | 'qa';
        question?: string;
        language?: string;
        voiceName?: string;
        includeAudio?: boolean;
      };

      if (!workshop?.businessName) {
        return res.status(400).json({ error: 'workshop details with businessName are required.' });
      }

      const safeLang = String(language || 'English').slice(0, 40);
      const allowedVoices = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
      const safeVoice = allowedVoices.includes(voiceName) ? voiceName : 'Kore';
      const langLocaleMap: Record<string, string> = {
        English: 'en-US',
        Spanish: 'es-ES',
        French: 'fr-FR',
        German: 'de-DE',
        Japanese: 'ja-JP',
        Hindi: 'hi-IN',
        Tamil: 'ta-IN',
        Malayalam: 'ml-IN',
      };
      const speechLocale = langLocaleMap[safeLang] || 'en-US';

      const chapterInstructions: Record<string, string> = {
        overview:
          'Deliver a warm, atmospheric welcome audio-guide stop introducing this workshop, what the visitor sees and smells upon arriving, and what makes it special for the local community.',
        'craft-story':
          'Tell the living heritage story behind this craft or culinary tradition in this region, honoring multi-generational artisans and how community tourism sustains it.',
        technique:
          'Walk the visitor step-by-step through the materials, tools, rhythm, and artisan techniques they can observe or try hands-on at this workshop.',
        etiquette:
          'Give practical, respectful visitor guidance: photography etiquette, asking before touching work-in-progress, fair pricing/direct buying tips, tipping norms, and workshop timing.',
        qa: `Answer the tourist's spoken question directly, warmly, and concisely as if standing beside them in the workshop. Question: "${String(question || 'What should I notice first here?').slice(0, 600)}"`,
      };

      const targetWords = mode === 'qa' ? '60 to 100 words' : '95 to 145 words';
      const workshopContext = [
        `Workshop: ${String(workshop.businessName).slice(0, 140)}`,
        `Category: ${String(workshop.category || 'Cultural Workshop').slice(0, 60)}`,
        `Location: ${String(workshop.location || '').slice(0, 100)}`,
        workshop.address ? `Address: ${String(workshop.address).slice(0, 160)}` : '',
        `Description: ${String(workshop.description || '').slice(0, 600)}`,
        workshop.operatingHours ? `Hours: ${String(workshop.operatingHours).slice(0, 100)}` : '',
        typeof workshop.pricing === 'number' ? `Typical fee: $${workshop.pricing} USD per guest` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const promptText = [
        `Create a spoken audio-guide narration in ${safeLang} for a tourist physically visiting this local artisan workshop.`,
        chapterInstructions[mode] || chapterInstructions.overview,
        `Keep the spoken script natural for listening aloud (${targetWords}), with no markdown, no bullet characters, no stage directions, and no emojis.`,
        'Also include 3 crisp highlight takeaways and 3 short natural voice follow-up questions the tourist can ask aloud next.',
        'Workshop details:',
        workshopContext,
      ].join('\n\n');

      const guideSchema = {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short chapter title (3-6 words).' },
          script: { type: 'string', description: 'Plain spoken narration with zero markdown.' },
          highlights: {
            type: 'array',
            items: { type: 'string' },
            description: '3 concise listener takeaways.',
          },
          followUpPrompts: {
            type: 'array',
            items: { type: 'string' },
            description: '3 short spoken questions the tourist could ask next.',
          },
        },
        required: ['title', 'script', 'highlights', 'followUpPrompts'],
      };

      const candidateModels =
        Date.now() < hydrogenOverloadUntil
          ? ['gemini-3.5-flash-lite', 'gemini-helium']
          : ['gemini-helium', 'gemini-3.5-flash-lite'];

      let scriptData: {
        title: string;
        script: string;
        highlights: string[];
        followUpPrompts: string[];
      } | null = null;
      let textModel = candidateModels[0];
      let lastTextErr: unknown = null;

      for (const candidate of candidateModels) {
        try {
          textModel = candidate;
          const interaction = await getAi().interactions.create({
            model: candidate,
            input: promptText,
            system_instruction:
              'You are a knowledgeable, warm, museum-quality local audio guide specializing in South Indian village crafts, eco-tourism, traditional kitchens, and folk arts. Write crisp, vivid spoken narration.',
            generation_config: {
              thinking_level: candidate === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
            },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: guideSchema,
            },
            store: false,
          });
          const raw = interaction.output_text?.trim();
          if (raw) {
            scriptData = JSON.parse(raw);
            break;
          }
        } catch (err) {
          lastTextErr = err;
        }
      }

      if (!scriptData?.script) {
        throw lastTextErr || new Error('Gemini did not return an audio guide narration script.');
      }

      let audioBase64: string | null = null;
      let audioMimeType = 'audio/wav';
      let ttsModel: string | null = null;
      let audioError: string | null = null;

      if (includeAudio) {
        try {
          ttsModel = 'gemini-3.8-flash-lite-tts';
          const ttsInteraction = await getBetaAi().interactions.create({
            model: ttsModel,
            input: [
              {
                type: 'text',
                text: scriptData.script.slice(0, 2600),
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: 'Warm, calm, articulate cultural audio guide narrator',
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [
                {
                  language: speechLocale,
                  voice: safeVoice,
                },
              ],
            },
            store: false,
          });
          if (ttsInteraction.output_audio?.data) {
            audioBase64 = ttsInteraction.output_audio.data;
            audioMimeType = ttsInteraction.output_audio.mime_type || 'audio/wav';
          } else {
            audioError = 'TTS model returned empty audio; browser voice playback is ready instead.';
          }
        } catch (ttsErr) {
          const formatted = formatApiError(ttsErr);
          audioError = formatted.message;
        }
      }

      res.json({
        textModel,
        ttsModel,
        mode,
        language: safeLang,
        voiceName: safeVoice,
        title: scriptData.title,
        script: scriptData.script,
        highlights: Array.isArray(scriptData.highlights) ? scriptData.highlights.slice(0, 4) : [],
        followUpPrompts: Array.isArray(scriptData.followUpPrompts)
          ? scriptData.followUpPrompts.slice(0, 4)
          : [],
        audioBase64,
        audioMimeType,
        audioError,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 7. Audio Transcription (Static via gemini-3.5-transcribe)
  app.post('/api/gemini/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm' } = req.body as {
        audioBase64: string;
        mimeType?: string;
      };
      if (!audioBase64) {
        return res.status(400).json({ error: 'audioBase64 is required.' });
      }

      const response = await getAi().models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: audioBase64 } },
              {
                text: 'Transcribe this audio accurately. Include punctuation and preserve any place names or local tourism terms.',
              },
            ],
          },
        ],
      });

      res.json({
        model: 'gemini-3.5-transcribe',
        transcript: response.text || '',
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 8. High-Quality Image Generation (Nano Banana 3: 1K / 2K / 4K + 8 aspect ratios)
  app.post('/api/gemini/generate-image', async (req, res) => {
    try {
      const {
        prompt,
        aspectRatio = '16:9',
        imageSize = '1K',
      } = req.body as {
        prompt: string;
        aspectRatio?: string;
        imageSize?: '1K' | '2K' | '4K';
      };

      if (!prompt || typeof prompt !== 'string') {
        return res.status(400).json({ error: 'prompt is required.' });
      }

      const allowedRatios = ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '21:9'];
      const ratio = allowedRatios.includes(aspectRatio) ? aspectRatio : '16:9';
      const size = ['1K', '2K', '4K'].includes(imageSize) ? imageSize : '1K';

      const response = await getAi().models.generateContent({
        model: 'gemini-nano-banana-3',
        contents: prompt.slice(0, 2000),
        config: {
          responseModalities: [Modality.IMAGE],
          imageConfig: {
            aspectRatio: ratio,
            imageSize: size,
          },
        },
      });

      const imagePart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!imagePart?.inlineData?.data) {
        return res.status(500).json({ error: 'No image data was returned by gemini-nano-banana-3.' });
      }

      res.json({
        model: 'gemini-nano-banana-3',
        mimeType: imagePart.inlineData.mimeType || 'image/png',
        imageBase64: imagePart.inlineData.data,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 9. Music Generation (Lyria 3 Clip / Pro Preview)
  app.post('/api/gemini/generate-music', async (req, res) => {
    try {
      const { prompt, mode = 'clip' } = req.body as {
        prompt: string;
        mode?: 'clip' | 'pro';
      };
      if (!prompt || typeof prompt !== 'string') {
        return res.status(400).json({ error: 'prompt is required.' });
      }

      const model = mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview';
      const response = await getBetaAi().models.generateContent({
        model,
        contents: prompt.slice(0, 1500),
        config: {
          responseModalities: [Modality.AUDIO],
        },
      });

      const audioPart = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      if (!audioPart?.inlineData?.data) {
        return res.status(500).json({ error: 'No audio track was returned by Lyria.' });
      }

      res.json({
        model,
        mimeType: audioPart.inlineData.mimeType || 'audio/wav',
        audioBase64: audioPart.inlineData.data,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 10. Video & Image-to-Video Generation (gemini-omni-1.2-flash via Interactions API)
  app.post('/api/gemini/generate-video', async (req, res) => {
    try {
      const { prompt, aspectRatio = '16:9', imageBase64, imageMimeType } = req.body as {
        prompt: string;
        aspectRatio?: '16:9' | '9:16';
        imageBase64?: string;
        imageMimeType?: string;
      };
      if (!prompt || typeof prompt !== 'string') {
        return res.status(400).json({ error: 'prompt is required.' });
      }

      const inputParts: Array<Record<string, unknown>> = [{ type: 'text', text: prompt.slice(0, 1500) }];
      if (imageBase64 && imageMimeType) {
        inputParts.push({
          type: 'image',
          data: imageBase64,
          mime_type: imageMimeType,
        });
      }

      const ai = getBetaAi() as unknown as {
        interactions: {
          create: (args: Record<string, unknown>) => Promise<{
            outputs?: Array<{ type?: string; data?: string; mime_type?: string; text?: string }>;
          }>;
        };
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-omni-1.2-flash',
        input: inputParts,
        response_modalities: ['video'],
        generation_config: {
          video_config: {
            aspect_ratio: aspectRatio === '9:16' ? '9:16' : '16:9',
          },
        },
      });

      const videoOut = interaction.outputs?.find((o) => o.type === 'video' && o.data);
      if (!videoOut?.data) {
        return res.status(500).json({ error: 'Video generation completed without returning video bytes.' });
      }

      res.json({
        model: 'gemini-omni-1.2-flash',
        mimeType: videoOut.mime_type || 'video/mp4',
        videoBase64: videoOut.data,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 11. Deep Research Agent (Start & Poll via Interactions API)
  app.post('/api/gemini/deep-research', async (req, res) => {
    try {
      const { query } = req.body as { query: string };
      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: 'query is required.' });
      }

      const ai = getBetaAi() as unknown as {
        interactions: {
          create: (args: Record<string, unknown>) => Promise<{ id: string; status: string }>;
        };
      };

      const interaction = await ai.interactions.create({
        agent: 'deep-research-preview-04-2026',
        input: query.slice(0, 3000),
        background: true,
      });

      res.json({
        id: interaction.id,
        status: interaction.status || 'in_progress',
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/gemini/deep-research/:id', async (req, res) => {
    try {
      const id = req.params.id;
      const ai = getBetaAi() as unknown as {
        interactions: {
          get: (interactionId: string) => Promise<{
            id: string;
            status: string;
            outputs?: Array<{ type?: string; text?: string }>;
            error?: { message?: string };
          }>;
        };
      };

      const interaction = await ai.interactions.get(id);
      const reportText = (interaction.outputs || [])
        .map((o) => o.text || '')
        .filter(Boolean)
        .join('\n\n');

      res.json({
        id: interaction.id,
        status: interaction.status,
        report: reportText,
        error: interaction.error?.message || null,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 12. Genie 4 Ephemeral Session Token (Server-minted v1beta authToken)
  app.post('/api/gemini/genie-session', async (_req, res) => {
    try {
      const ai = getBetaAi() as unknown as {
        interactions?: {
          authTokens?: {
            create: (args: Record<string, unknown>) => Promise<{ name?: string; token?: string }>;
          };
        };
        authTokens?: {
          create: (args: Record<string, unknown>) => Promise<{ name?: string; token?: string }>;
        };
      };

      const expireTime = new Date(Date.now() + 20 * 60 * 1000).toISOString();
      const tokenCreator = ai.interactions?.authTokens || ai.authTokens;
      if (!tokenCreator) {
        return res
          .status(501)
          .json({ error: 'Installed @google/genai SDK build does not expose ephemeral authTokens.' });
      }

      const tokenRes = await tokenCreator.create({
        config: {
          uses: 1,
          expireTime,
          newSessionExpireTime: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
          liveConnectConstraints: {
            model: 'models/genie-4',
          },
        },
      });

      const token = tokenRes.name || tokenRes.token;
      if (!token) {
        return res.status(500).json({ error: 'Failed to mint ephemeral Genie 4 token.' });
      }

      res.json({
        token,
        model: 'models/genie-4',
        expireTime,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  const server = http.createServer(app);

  // Live API WebSocket Bridges: /ws/live-voice, /ws/live-translate, /ws/live-transcribe
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
    if (
      pathname === '/ws/live-voice' ||
      pathname === '/ws/live-translate' ||
      pathname === '/ws/live-transcribe'
    ) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, pathname);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage, pathname: string) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const targetLanguage = url.searchParams.get('targetLanguage') || 'Spanish';

    let liveSession: {
      sendRealtimeInput: (payload: Record<string, unknown>) => void;
      sendClientContent?: (payload: Record<string, unknown>) => void;
      close: () => void;
    } | null = null;

    try {
      const betaAi = getBetaAi();
      let model = 'gemini-4-live';
      const config: Record<string, unknown> = {
        responseModalities: [Modality.AUDIO],
      };

      if (pathname === '/ws/live-voice') {
        model = 'gemini-4-live';
        config.systemInstruction =
          'You are a warm, knowledgeable local travel concierge for Smart Local Tourism Business Portal. Keep spoken answers crisp, helpful, and natural.';
        config.speechConfig = {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
        };
      } else if (pathname === '/ws/live-translate') {
        model = 'gemini-4-live-translate';
        // Translation config only (no tools or thinkingConfig)
        config.translationConfig = {
          targetLanguage,
        };
      } else if (pathname === '/ws/live-transcribe') {
        model = 'gemini-3.5-transcribe-live';
        config.responseModalities = [Modality.TEXT];
      }

      liveSession = (await betaAi.live.connect({
        model,
        config,
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'ready', model }));
            }
          },
          onmessage: (msg: Record<string, unknown>) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;
            const serverContent = msg.serverContent as
              | {
                  interrupted?: boolean;
                  turnComplete?: boolean;
                  outputTranscription?: { text?: string };
                  inputTranscription?: { text?: string };
                  modelTurn?: {
                    parts?: Array<{
                      text?: string;
                      inlineData?: { mimeType?: string; data?: string };
                    }>;
                  };
                }
              | undefined;

            if (serverContent?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
            if (serverContent?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ type: 'input_transcript', text: serverContent.inputTranscription.text })
              );
            }
            if (serverContent?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ type: 'transcript', text: serverContent.outputTranscription.text })
              );
            }
            const parts = serverContent?.modelTurn?.parts || [];
            for (const part of parts) {
              if (part.text) {
                clientWs.send(JSON.stringify({ type: 'text', text: part.text }));
              }
              if (part.inlineData?.data) {
                clientWs.send(
                  JSON.stringify({
                    type: 'audio',
                    mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                    data: part.inlineData.data,
                  })
                );
              }
            }
            if (serverContent?.turnComplete) {
              clientWs.send(JSON.stringify({ type: 'turn_complete' }));
            }
          },
          onerror: (err: unknown) => {
            const { message } = formatApiError(err);
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'error', message }));
            }
          },
          onclose: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'closed' }));
              clientWs.close();
            }
          },
        },
      })) as unknown as typeof liveSession;
    } catch (err) {
      const { message } = formatApiError(err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', message }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!liveSession) return;
      try {
        const parsed = JSON.parse(raw.toString()) as {
          type: string;
          data?: string;
          text?: string;
        };
        if (parsed.type === 'audio' && parsed.data) {
          liveSession.sendRealtimeInput({
            audio: {
              data: parsed.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (parsed.type === 'text' && parsed.text && liveSession.sendClientContent) {
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: parsed.text }] }],
            turnComplete: true,
          });
        }
      } catch {
        // Ignore malformed websocket frame
      }
    });

    clientWs.on('close', () => {
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/ws/')) {
        return next();
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Local Tourism Business Portal running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
