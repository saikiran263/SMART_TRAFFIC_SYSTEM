import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Bounded in-memory route cache, in-flight coalescing, and sliding-window rate guard
interface CachedRoute {
  expiresAt: number;
  createdAt: number;
  payload: Record<string, unknown>;
}
const routeCache = new Map<string, CachedRoute>();
const inFlightRoutes = new Map<string, Promise<Record<string, unknown>>>();
const ROUTE_CACHE_MAX = 250;
const ROUTE_TRAFFIC_TTL_MS = 60_000;
const ROUTE_STATIC_TTL_MS = 10 * 60_000;
const routeRequestTimestamps: number[] = [];
const ROUTE_WINDOW_MS = 60_000;
const ROUTE_MAX_PER_WINDOW = 120;

function pruneRouteCache(now: number) {
  for (const [k, v] of routeCache.entries()) {
    if (v.expiresAt <= now) routeCache.delete(k);
  }
  while (routeCache.size > ROUTE_CACHE_MAX) {
    const oldestKey = routeCache.keys().next().value;
    if (!oldestKey) break;
    routeCache.delete(oldestKey);
  }
}

function parseGoogleDurationSeconds(dur?: string): number {
  if (!dur) return 0;
  const num = Number(String(dur).replace(/s$/i, ''));
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'nagarsetu-command-centre', timestamp: new Date().toISOString() });
  });

  app.get('/api/config', (_req: Request, res: Response) => {
    const geminiKey = process.env.GEMINI_API_KEY;
    const routesKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
    const mapsJsKey = process.env.VITE_GOOGLE_MAPS_API_KEY;
    res.json({
      geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
      routesApiConfigured: Boolean(routesKey && routesKey.trim().length > 0),
      mapsJsConfigured: Boolean(mapsJsKey && mapsJsKey.trim().length > 0),
    });
  });

  // Optional Gemini summarization of structured deterministic decision records
  app.post('/api/ai/explain-decision', async (req: Request, res: Response) => {
    const decision = req.body?.decision;
    if (!decision || typeof decision !== 'object' || typeof decision.id !== 'string') {
      res.status(400).json({ error: 'Valid structured decision record is required.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini summary service is not configured. Using deterministic decision explanation.',
        available: false,
      });
      return;
    }

    try {
      const sanitizedRecord = {
        id: String(decision.id).slice(0, 64),
        sourceEngine: String(decision.sourceEngine ?? '').slice(0, 48),
        zoneId: String(decision.zoneId ?? '').slice(0, 32),
        triggerEvent: String(decision.triggerEvent ?? '').slice(0, 80),
        recommendedAction: String(decision.recommendedAction ?? '').slice(0, 300),
        reasoning: String(decision.reasoning ?? '').slice(0, 800),
        constraintsChecked: Array.isArray(decision.constraintsChecked)
          ? decision.constraintsChecked.slice(0, 10).map((c: unknown) => String(c).slice(0, 140))
          : [],
        alternativesConsidered: Array.isArray(decision.alternativesConsidered)
          ? decision.alternativesConsidered.slice(0, 6).map((a: unknown) => ({
              label: String((a as Record<string, unknown>)?.label ?? '').slice(0, 120),
              score: Number((a as Record<string, unknown>)?.score ?? 0),
              reasonRejected: String((a as Record<string, unknown>)?.reasonRejected ?? '').slice(0, 200),
            }))
          : [],
        estimatedBenefit: String(decision.estimatedBenefit ?? '').slice(0, 240),
        potentialTradeOffs: String(decision.potentialTradeOffs ?? '').slice(0, 240),
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are an urban operations briefing assistant for NagarSetu. Summarize ONLY the facts present in the provided structured decision record in 2 to 4 crisp, plain-English sentences for a municipal control-room operator. Never invent numbers, confidence percentages, travel times, medical triage claims, or override safety constraints. State the recommended action, why it won over alternatives, any hard constraint respected, and the trade-off.',
        input: JSON.stringify(sanitizedRecord),
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const summary = interaction.output_text?.trim();
      if (!summary) {
        res.status(502).json({ error: 'Gemini returned an empty summary response.' });
        return;
      }

      res.json({
        summary,
        source: 'LIVE_GEMINI_SUMMARY',
        model: 'gemini-helium',
        disclaimer: 'Natural-language summary generated strictly from the deterministic decision record.',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gemini request failed.';
      res.status(502).json({
        error: `Unable to generate AI summary: ${message}`,
        available: true,
      });
    }
  });

  // Server-side proxy for Google Routes API v2 (preserves encoded polyline, legs, steps & waypoints)
  app.post('/api/routes', async (req: Request, res: Response) => {
    const routesKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!routesKey || routesKey.trim().length === 0) {
      res.status(503).json({
        available: false,
        source: 'SIMULATED',
        error: 'Google Routes API key is not configured. Using local graph routing.',
      });
      return;
    }

    const {
      origin,
      destination,
      intermediates,
      computeAlternativeRoutes = true,
      routingPreference = 'TRAFFIC_AWARE',
    } = req.body ?? {};

    const validCoord = (p: unknown): p is { lat: number; lng: number } =>
      Boolean(
        p &&
          typeof p === 'object' &&
          typeof (p as { lat: unknown }).lat === 'number' &&
          typeof (p as { lng: unknown }).lng === 'number' &&
          Number.isFinite((p as { lat: number }).lat) &&
          Number.isFinite((p as { lng: number }).lng) &&
          Math.abs((p as { lat: number }).lat) <= 90 &&
          Math.abs((p as { lng: number }).lng) <= 180
      );

    if (!validCoord(origin) || !validCoord(destination)) {
      res.status(400).json({ error: 'Valid origin and destination lat/lng coordinates are required.' });
      return;
    }

    const cleanIntermediates: Array<{ lat: number; lng: number }> = [];
    if (Array.isArray(intermediates)) {
      if (intermediates.length > 15) {
        res.status(400).json({ error: 'Maximum of 15 intermediate waypoints allowed.' });
        return;
      }
      for (const wp of intermediates) {
        if (!validCoord(wp)) {
          res.status(400).json({ error: 'All intermediate waypoints must have valid lat/lng coordinates.' });
          return;
        }
        cleanIntermediates.push({ lat: wp.lat, lng: wp.lng });
      }
    }

    const safePref =
      routingPreference === 'TRAFFIC_AWARE_OPTIMAL' || routingPreference === 'TRAFFIC_UNAWARE'
        ? routingPreference
        : 'TRAFFIC_AWARE';
    const wantAlternatives = Boolean(computeAlternativeRoutes) && cleanIntermediates.length === 0;

    const coordKey = (p: { lat: number; lng: number }) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
    const cacheKey = [
      safePref,
      wantAlternatives ? 'alt' : 'single',
      coordKey(origin),
      ...cleanIntermediates.map(coordKey),
      coordKey(destination),
    ].join('|');

    const now = Date.now();
    pruneRouteCache(now);

    const cached = routeCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      res.json({
        cached: true,
        fetchedAt: new Date(cached.createdAt).toISOString(),
        ...cached.payload,
      });
      return;
    }

    // Coalesce concurrent identical requests
    const pending = inFlightRoutes.get(cacheKey);
    if (pending) {
      try {
        const result = await pending;
        res.json({ coalesced: true, ...result });
      } catch (err) {
        res.status(502).json({
          available: true,
          source: 'STALE',
          error: err instanceof Error ? err.message : 'Unable to reach Routes API.',
        });
      }
      return;
    }

    // Sliding-window rate limit guard
    while (routeRequestTimestamps.length > 0 && now - routeRequestTimestamps[0] > ROUTE_WINDOW_MS) {
      routeRequestTimestamps.shift();
    }
    if (routeRequestTimestamps.length >= ROUTE_MAX_PER_WINDOW) {
      res.status(429).json({
        error: 'Rate limit active for live route refresh. Wait briefly or use cached/simulated estimates.',
        source: 'STALE',
      });
      return;
    }
    routeRequestTimestamps.push(now);

    const fieldMask = [
      'routes.duration',
      'routes.staticDuration',
      'routes.distanceMeters',
      'routes.description',
      'routes.warnings',
      'routes.polyline.encodedPolyline',
      'routes.legs.distanceMeters',
      'routes.legs.duration',
      'routes.legs.staticDuration',
      'routes.legs.steps.navigationInstruction',
      'routes.legs.steps.distanceMeters',
      'routes.legs.steps.staticDuration',
    ].join(',');

    const requestBody: Record<string, unknown> = {
      origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
      destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
      travelMode: 'DRIVE',
      routingPreference: safePref,
      polylineQuality: 'HIGH_QUALITY',
      polylineEncoding: 'ENCODED_POLYLINE',
      computeAlternativeRoutes: wantAlternatives,
    };

    if (cleanIntermediates.length > 0) {
      requestBody.intermediates = cleanIntermediates.map((wp) => ({
        location: { latLng: { latitude: wp.lat, longitude: wp.lng } },
      }));
    }

    const fetchPromise = (async (): Promise<Record<string, unknown>> => {
      const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': routesKey,
          'X-Goog-FieldMask': fieldMask,
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const errBody = await response.text();
        const err = new Error(`Routes API request failed (${response.status}): ${errBody.slice(0, 180)}`) as Error & { status?: number };
        err.status = response.status;
        throw err;
      }

      const data = (await response.json()) as {
        routes?: Array<{
          distanceMeters?: number;
          duration?: string;
          staticDuration?: string;
          description?: string;
          warnings?: string[];
          polyline?: { encodedPolyline?: string };
          legs?: Array<{
            distanceMeters?: number;
            duration?: string;
            staticDuration?: string;
            steps?: Array<{
              distanceMeters?: number;
              staticDuration?: string;
              navigationInstruction?: { instructions?: string };
            }>;
          }>;
        }>;
      };

      const routes = (data.routes ?? []).map((r, index) => {
        const durationSeconds = parseGoogleDurationSeconds(r.duration);
        const staticDurationSeconds = parseGoogleDurationSeconds(r.staticDuration) || durationSeconds;
        const trafficDelaySeconds = Math.max(0, durationSeconds - staticDurationSeconds);
        const legs = (r.legs ?? []).map((leg) => ({
          distanceMeters: leg.distanceMeters ?? 0,
          durationSeconds: parseGoogleDurationSeconds(leg.duration),
          staticDurationSeconds: parseGoogleDurationSeconds(leg.staticDuration),
          steps: (leg.steps ?? [])
            .map((st) => ({
              instruction: String(st.navigationInstruction?.instructions ?? '').slice(0, 200),
              distanceMeters: st.distanceMeters ?? 0,
              durationSeconds: parseGoogleDurationSeconds(st.staticDuration),
              staticDurationSeconds: parseGoogleDurationSeconds(st.staticDuration),
            }))
            .filter((st) => st.instruction.length > 0 || st.distanceMeters > 0),
        }));

        return {
          index,
          description: r.description ?? `Route option ${index + 1}`,
          distanceMeters: r.distanceMeters ?? 0,
          durationSeconds,
          staticDurationSeconds,
          trafficDelaySeconds,
          encodedPolyline: r.polyline?.encodedPolyline ?? '',
          warnings: r.warnings ?? [],
          legs,
        };
      });

      const payload = {
        available: true,
        source: safePref === 'TRAFFIC_UNAWARE' ? 'ROAD_ROUTE' : 'LIVE',
        routes,
        fetchedAt: new Date(Date.now()).toISOString(),
      };

      const ttl = safePref === 'TRAFFIC_UNAWARE' ? ROUTE_STATIC_TTL_MS : ROUTE_TRAFFIC_TTL_MS;
      routeCache.set(cacheKey, { expiresAt: Date.now() + ttl, createdAt: Date.now(), payload });
      return payload;
    })();

    inFlightRoutes.set(cacheKey, fetchPromise);

    try {
      const payload = await fetchPromise;
      res.json(payload);
    } catch (error) {
      const status = (error as { status?: number })?.status;
      res.status(status === 429 ? 429 : 502).json({
        available: true,
        source: 'STALE',
        error: error instanceof Error ? error.message : 'Unable to reach Routes API.',
      });
    } finally {
      inFlightRoutes.delete(cacheKey);
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NagarSetu server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start NagarSetu server:', err);
  process.exit(1);
});
