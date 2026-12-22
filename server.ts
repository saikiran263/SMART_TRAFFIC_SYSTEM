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

// Simple in-memory route cache and rate limit guard for Mode B Live Traffic-Assisted API calls
interface CachedRoute {
  expiresAt: number;
  payload: unknown;
}
const routeCache = new Map<string, CachedRoute>();
const ROUTE_CACHE_TTL_MS = 60_000;
let lastRouteRequestAt = 0;
const ROUTE_MIN_INTERVAL_MS = 1_500;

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

  // Server-side proxy for Google Routes API v2 (avoids browser CORS and keeps key server-side)
  app.post('/api/routes', async (req: Request, res: Response) => {
    const routesKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!routesKey || routesKey.trim().length === 0) {
      res.status(503).json({
        available: false,
        source: 'SIMULATED',
        error: 'Google Routes API key is not configured. Using local graph routing.',
      });
      return;
    }

    const { origin, destination } = req.body ?? {};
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

    const cacheKey = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}`;
    const now = Date.now();
    const cached = routeCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      res.json({ cached: true, fetchedAt: new Date(cached.expiresAt - ROUTE_CACHE_TTL_MS).toISOString(), ...(cached.payload as object) });
      return;
    }

    if (now - lastRouteRequestAt < ROUTE_MIN_INTERVAL_MS) {
      res.status(429).json({
        error: 'Rate limit active for live route refresh. Wait briefly or use cached/simulated estimates.',
        source: 'STALE',
      });
      return;
    }
    lastRouteRequestAt = now;

    try {
      const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': routesKey,
          'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters,routes.description,routes.warnings,routes.polyline.encodedPolyline',
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
          destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE',
          computeAlternativeRoutes: true,
        }),
      });

      if (!response.ok) {
        const errBody = await response.text();
        res.status(response.status === 429 ? 429 : 502).json({
          available: true,
          source: 'STALE',
          error: `Routes API request failed (${response.status}).`,
          detail: errBody.slice(0, 200),
        });
        return;
      }

      const data = (await response.json()) as {
        routes?: Array<{
          distanceMeters?: number;
          duration?: string;
          staticDuration?: string;
          description?: string;
          warnings?: string[];
        }>;
      };

      const routes = (data.routes ?? []).map((r, index) => ({
        index,
        description: r.description ?? `Route option ${index + 1}`,
        distanceMeters: r.distanceMeters ?? 0,
        durationSeconds: Number(String(r.duration ?? '0s').replace('s', '')) || 0,
        staticDurationSeconds: Number(String(r.staticDuration ?? '0s').replace('s', '')) || 0,
        warnings: r.warnings ?? [],
      }));

      const payload = {
        available: true,
        source: 'LIVE',
        routes,
        fetchedAt: new Date(now).toISOString(),
      };
      routeCache.set(cacheKey, { expiresAt: now + ROUTE_CACHE_TTL_MS, payload });
      res.json(payload);
    } catch (error) {
      res.status(502).json({
        available: true,
        source: 'STALE',
        error: error instanceof Error ? error.message : 'Unable to reach Routes API.',
      });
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
