import type { Decision, GeoPoint, LiveApiStatus } from '../types/city';

export async function fetchServerConfig(): Promise<LiveApiStatus> {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      geminiConfigured?: boolean;
      routesApiConfigured?: boolean;
      mapsJsConfigured?: boolean;
    };
    const routes = Boolean(data.routesApiConfigured);
    const maps = Boolean(data.mapsJsConfigured);
    return {
      geminiConfigured: Boolean(data.geminiConfigured),
      routesApiConfigured: routes,
      mapsJsConfigured: maps,
      connectivity: routes || maps ? 'connected' : 'simulation_only',
    };
  } catch {
    return {
      geminiConfigured: false,
      routesApiConfigured: false,
      mapsJsConfigured: false,
      connectivity: 'simulation_only',
    };
  }
}

export async function requestDecisionAiSummary(
  decision: Decision
): Promise<{ ok: boolean; summary?: string; error?: string; model?: string }> {
  try {
    const res = await fetch('/api/ai/explain-decision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    const data = (await res.json()) as {
      summary?: string;
      error?: string;
      model?: string;
    };
    if (!res.ok || !data.summary) {
      return { ok: false, error: data.error ?? `Request failed (${res.status})` };
    }
    return { ok: true, summary: data.summary, model: data.model };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach AI summary service.',
    };
  }
}

export interface ServerComputedRoute {
  index: number;
  description: string;
  distanceMeters: number;
  durationSeconds: number;
  staticDurationSeconds: number;
  trafficDelaySeconds: number;
  encodedPolyline: string;
  warnings: string[];
  legs: Array<{
    distanceMeters: number;
    durationSeconds: number;
    staticDurationSeconds: number;
    steps: Array<{
      instruction: string;
      distanceMeters: number;
      durationSeconds: number;
      staticDurationSeconds?: number;
    }>;
  }>;
}

export interface ServerRouteResponse {
  ok: boolean;
  source: 'LIVE' | 'ROAD_ROUTE' | 'SIMULATED' | 'STALE';
  routes?: ServerComputedRoute[];
  fetchedAt?: string;
  cached?: boolean;
  error?: string;
}

export async function computeServerRoadRoute(params: {
  origin: GeoPoint;
  destination: GeoPoint;
  intermediates?: GeoPoint[];
  computeAlternativeRoutes?: boolean;
  routingPreference?: 'TRAFFIC_AWARE' | 'TRAFFIC_AWARE_OPTIMAL' | 'TRAFFIC_UNAWARE';
}): Promise<ServerRouteResponse> {
  try {
    const res = await fetch('/api/routes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as {
      source?: 'LIVE' | 'ROAD_ROUTE' | 'SIMULATED' | 'STALE';
      routes?: ServerComputedRoute[];
      fetchedAt?: string;
      cached?: boolean;
      error?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        source: data.source ?? 'SIMULATED',
        error: data.error ?? 'Live route lookup unavailable.',
      };
    }
    return {
      ok: true,
      source: data.source ?? 'LIVE',
      routes: data.routes ?? [],
      fetchedAt: data.fetchedAt,
      cached: data.cached,
    };
  } catch (err) {
    return {
      ok: false,
      source: 'STALE',
      error: err instanceof Error ? err.message : 'Network error calling route proxy.',
    };
  }
}

export async function fetchLiveRouteEstimate(
  origin: GeoPoint,
  destination: GeoPoint
): Promise<{
  ok: boolean;
  source: 'LIVE' | 'SIMULATED' | 'STALE';
  routes?: Array<{
    description: string;
    distanceMeters: number;
    durationSeconds: number;
    staticDurationSeconds: number;
    encodedPolyline?: string;
    trafficDelaySeconds?: number;
  }>;
  fetchedAt?: string;
  error?: string;
}> {
  const result = await computeServerRoadRoute({ origin, destination });
  return {
    ok: result.ok,
    source: result.source === 'ROAD_ROUTE' ? 'LIVE' : result.source,
    routes: result.routes,
    fetchedAt: result.fetchedAt,
    error: result.error,
  };
}
