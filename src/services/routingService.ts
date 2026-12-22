import type {
  CityState,
  GeoPoint,
  LiveRoutePolylineCacheEntry,
  NavigationStep,
  RouteAlternativeSummary,
  RouteLeg,
  RoutePlan,
} from '../types/city';
import { computeServerRoadRoute } from './api';
import {
  computeCumulativeDistances,
  decodeEncodedPolyline,
  reversePolyline,
} from '../utils/geoInterpolation';
import {
  buildGraphRoutePlan,
  findAlternativeRoutes,
  isPolylineBlockedByClosures,
} from '../engines/routingEngine';

const ROUTE_STORAGE_PREFIX = 'nagarsetu_v3_routes_';

// Shared in-memory cache of road edge and corridor polylines keyed by canonical edge/route id
const memoryEdgeCache = new Map<string, LiveRoutePolylineCacheEntry>();
const inFlightRequests = new Map<string, Promise<LiveRoutePolylineCacheEntry | null>>();

export function getCanonicalEdgeKey(a: string, b: string): string {
  return a <= b ? `EDGE:${a}->${b}` : `EDGE:${b}->${a}`;
}

export function loadPersistedEdgeCache(cityId: string): Record<string, LiveRoutePolylineCacheEntry> {
  const out: Record<string, LiveRoutePolylineCacheEntry> = {};
  try {
    const raw = sessionStorage.getItem(`${ROUTE_STORAGE_PREFIX}${cityId}`);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as Record<string, LiveRoutePolylineCacheEntry>;
    for (const [k, v] of Object.entries(parsed)) {
      if (v && Array.isArray(v.path) && v.path.length >= 2) {
        out[k] = v;
        memoryEdgeCache.set(k, v);
      }
    }
  } catch {
    // ignore storage errors
  }
  return out;
}

export function persistEdgeCache(
  cityId: string,
  entries: Record<string, LiveRoutePolylineCacheEntry>
): void {
  try {
    const slim: Record<string, LiveRoutePolylineCacheEntry> = {};
    for (const [k, v] of Object.entries(entries)) {
      if (v && Array.isArray(v.path) && v.path.length >= 2) {
        // Keep up to 140 cached polylines to stay comfortably within sessionStorage quotas
        if (Object.keys(slim).length >= 140) break;
        slim[k] = {
          ...v,
          // Keep full path (no aggressive simplification)
          alternatives: undefined,
        };
      }
    }
    sessionStorage.setItem(`${ROUTE_STORAGE_PREFIX}${cityId}`, JSON.stringify(slim));
  } catch {
    // ignore quota errors
  }
}

export function getDirectedEdgePolyline(
  cache: Record<string, LiveRoutePolylineCacheEntry>,
  fromNodeId: string,
  toNodeId: string
): GeoPoint[] | undefined {
  const directKey = `EDGE:${fromNodeId}->${toNodeId}`;
  const direct = cache[directKey] ?? memoryEdgeCache.get(directKey);
  if (direct && direct.path.length >= 2) return direct.path;

  const reverseKey = `EDGE:${toNodeId}->${fromNodeId}`;
  const rev = cache[reverseKey] ?? memoryEdgeCache.get(reverseKey);
  if (rev && rev.path.length >= 2) return reversePolyline(rev.path);

  return undefined;
}

function buildEdgePolylinesLookup(
  cache: Record<string, LiveRoutePolylineCacheEntry>
): Record<string, GeoPoint[]> {
  const out: Record<string, GeoPoint[]> = {};
  for (const [k, v] of Object.entries(cache)) {
    if (v?.path?.length >= 2) {
      out[k] = v.path;
      if (k.startsWith('EDGE:')) {
        out[k.slice(5)] = v.path;
      }
    }
  }
  return out;
}

function normalizeLatLng(p: google.maps.LatLng | google.maps.LatLngLiteral): GeoPoint {
  return {
    lat: typeof (p as google.maps.LatLng).lat === 'function'
      ? (p as google.maps.LatLng).lat()
      : (p as google.maps.LatLngLiteral).lat,
    lng: typeof (p as google.maps.LatLng).lng === 'function'
      ? (p as google.maps.LatLng).lng()
      : (p as google.maps.LatLngLiteral).lng,
  };
}

export interface ComputeRouteInput {
  cacheKey: string;
  origin: GeoPoint;
  destination: GeoPoint;
  intermediates?: GeoPoint[];
  computeAlternativeRoutes?: boolean;
  routingPreference?: 'TRAFFIC_AWARE' | 'TRAFFIC_UNAWARE';
  routesLib?: google.maps.RoutesLibrary | null;
}

/**
 * Fetches a road-following polyline via the server-side Google Routes API proxy first,
 * falling back to the loaded Google Maps JS SDK Routes library (`Route.computeRoutes`)
 * when only a browser-restricted `VITE_GOOGLE_MAPS_API_KEY` is active.
 */
export async function fetchRoadGeometry(
  input: ComputeRouteInput
): Promise<LiveRoutePolylineCacheEntry | null> {
  const cachedMem = memoryEdgeCache.get(input.cacheKey);
  if (cachedMem && cachedMem.path.length >= 2) return cachedMem;

  const existing = inFlightRequests.get(input.cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<LiveRoutePolylineCacheEntry | null> => {
    // 1. Try secure server-side Google Routes API v2 proxy
    const serverRes = await computeServerRoadRoute({
      origin: input.origin,
      destination: input.destination,
      intermediates: input.intermediates,
      computeAlternativeRoutes: input.computeAlternativeRoutes ?? true,
      routingPreference: input.routingPreference ?? 'TRAFFIC_AWARE',
    });

    if (serverRes.ok && serverRes.routes && serverRes.routes.length > 0) {
      const primary = serverRes.routes[0];
      const decoded = decodeEncodedPolyline(primary.encodedPolyline);
      if (decoded.length >= 2) {
        const alternatives: RouteAlternativeSummary[] = serverRes.routes.map((r, idx) => {
          const altPath = idx === 0 ? decoded : decodeEncodedPolyline(r.encodedPolyline);
          return {
            id: `${input.cacheKey}-ALT-${idx}`,
            description: r.description || `Route option ${idx + 1}`,
            distanceMeters: r.distanceMeters,
            durationSeconds: r.durationSeconds,
            staticDurationSeconds: r.staticDurationSeconds,
            trafficDelaySeconds: r.trafficDelaySeconds,
            encodedPolyline: r.encodedPolyline,
            decodedPath: altPath,
            warnings: r.warnings,
          };
        });

        const legs: RouteLeg[] = (primary.legs ?? []).map((l) => ({
          distanceMeters: l.distanceMeters,
          durationSeconds: l.durationSeconds,
          staticDurationSeconds: l.staticDurationSeconds,
          steps: (l.steps ?? []) as NavigationStep[],
        }));

        const entry: LiveRoutePolylineCacheEntry = {
          key: input.cacheKey,
          path: decoded,
          distanceMeters: primary.distanceMeters,
          durationSeconds: primary.durationSeconds,
          staticDurationSeconds: primary.staticDurationSeconds,
          trafficDelaySeconds: primary.trafficDelaySeconds,
          encodedPolyline: primary.encodedPolyline,
          legs,
          steps: legs.flatMap((l) => l.steps),
          alternatives,
          fetchedAt: serverRes.fetchedAt ?? new Date().toISOString(),
          source: serverRes.source === 'LIVE' ? 'LIVE' : 'ESTIMATED',
        };
        memoryEdgeCache.set(input.cacheKey, entry);
        return entry;
      }
    }

    // 2. Fallback to Google Maps JS SDK Routes library (browser key restricted to Maps JS SDK)
    if (input.routesLib?.Route?.computeRoutes) {
      try {
        const reqIntermediates = (input.intermediates ?? []).map((loc) => ({ location: loc }));
        const req: google.maps.routes.ComputeRoutesRequest = {
          origin: input.origin,
          destination: input.destination,
          ...(reqIntermediates.length > 0 ? { intermediates: reqIntermediates } : {}),
          travelMode: 'DRIVING' as google.maps.TravelMode,
          ...(reqIntermediates.length === 0 && input.computeAlternativeRoutes
            ? { computeAlternativeRoutes: true }
            : {}),
          fields: ['path', 'distanceMeters', 'durationMillis', 'staticDurationMillis'],
        };

        const { routes } = await input.routesLib.Route.computeRoutes(req);
        const first = routes?.[0];
        if (first?.path && first.path.length >= 2) {
          const pts = first.path.map((p) =>
            normalizeLatLng(p as google.maps.LatLng | google.maps.LatLngLiteral)
          );
          const durationSeconds = Math.round((first.durationMillis ?? 0) / 1000);
          const staticDurationSeconds =
            Math.round(((first as { staticDurationMillis?: number }).staticDurationMillis ?? first.durationMillis ?? 0) / 1000) ||
            durationSeconds;
          const trafficDelaySeconds = Math.max(0, durationSeconds - staticDurationSeconds);

          const alternatives: RouteAlternativeSummary[] = (routes ?? [])
            .map((rt, idx) => {
              const altPts = (rt.path ?? []).map((p) =>
                normalizeLatLng(p as google.maps.LatLng | google.maps.LatLngLiteral)
              );
              const altDur = Math.round((rt.durationMillis ?? 0) / 1000);
              const altStatic =
                Math.round(((rt as { staticDurationMillis?: number }).staticDurationMillis ?? rt.durationMillis ?? 0) / 1000) ||
                altDur;
              return {
                id: `${input.cacheKey}-JSALT-${idx}`,
                description: idx === 0 ? 'Primary road route' : `Alternative route ${idx + 1}`,
                distanceMeters: rt.distanceMeters ?? 0,
                durationSeconds: altDur,
                staticDurationSeconds: altStatic,
                trafficDelaySeconds: Math.max(0, altDur - altStatic),
                decodedPath: altPts,
              };
            })
            .filter((a) => a.decodedPath.length >= 2);

          const entry: LiveRoutePolylineCacheEntry = {
            key: input.cacheKey,
            path: pts,
            distanceMeters: first.distanceMeters ?? 0,
            durationSeconds,
            staticDurationSeconds,
            trafficDelaySeconds,
            alternatives,
            fetchedAt: new Date().toISOString(),
            source: 'LIVE',
          };
          memoryEdgeCache.set(input.cacheKey, entry);
          return entry;
        }
      } catch (err) {
        const msg = String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
          return null;
        }
      }
    }

    return null;
  })();

  inFlightRequests.set(input.cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightRequests.delete(input.cacheKey);
  }
}

/**
 * Concurrency-limited batch loader for road edge polylines so Visakhapatnam's
 * 23 road segments load cleanly following real streets without triggering quota spikes.
 */
export async function prefetchRoadEdgePolylines(
  state: CityState,
  existingCache: Record<string, LiveRoutePolylineCacheEntry>,
  routesLib: google.maps.RoutesLibrary | null | undefined,
  onEntry: (entry: LiveRoutePolylineCacheEntry) => void,
  isCancelled: () => boolean
): Promise<void> {
  const seen = new Set<string>();
  const jobs: Array<{ key: string; from: GeoPoint; to: GeoPoint }> = [];

  for (const road of Object.values(state.roads)) {
    const key = getCanonicalEdgeKey(road.from, road.to);
    if (seen.has(key)) continue;
    seen.add(key);

    if (existingCache[key]?.path?.length >= 2 || memoryEdgeCache.has(key)) continue;
    const fromNode = state.nodes[road.from];
    const toNode = state.nodes[road.to];
    if (!fromNode || !toNode) continue;

    jobs.push({ key, from: fromNode.geo, to: toNode.geo });
  }

  if (jobs.length === 0) return;

  const CONCURRENCY = 2;
  let idx = 0;

  const worker = async () => {
    while (idx < jobs.length && !isCancelled()) {
      const job = jobs[idx++];
      const entry = await fetchRoadGeometry({
        cacheKey: job.key,
        origin: job.from,
        destination: job.to,
        computeAlternativeRoutes: false,
        routingPreference: 'TRAFFIC_UNAWARE',
        routesLib,
      });
      if (entry && !isCancelled()) {
        onEntry(entry);
      }
      // Gentle pause to respect client QPS
      await new Promise((r) => setTimeout(r, 140));
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, () => worker()));
}

/**
 * Builds an authoritative RoutePlan for a bus route preserving ordered stops
 * and using real road-following polyline geometry (either full multi-waypoint Google Route
 * or stitched real road-edge polylines). Never creates straight-line chords across buildings.
 */
export function buildAuthoritativeBusRoutePlan(
  state: CityState,
  routeId: string,
  vehicleId: string,
  cache: Record<string, LiveRoutePolylineCacheEntry>,
  routeVersion = 1
): RoutePlan {
  const route = state.routes[routeId];
  if (!route) {
    return buildGraphRoutePlan(state, vehicleId, 'bus', [], { routeVersion });
  }

  const baseSeq =
    route.detourNodeSequence && route.detourNodeSequence.length >= 2
      ? route.detourNodeSequence
      : route.nodeSequence;
  // Construct clean outbound -> return loop so buses travel seamlessly along connected roads
  const loopSeq =
    baseSeq.length >= 2 && baseSeq[0] !== baseSeq[baseSeq.length - 1]
      ? [...baseSeq, ...baseSeq.slice(0, -1).reverse()]
      : baseSeq;

  const cacheKey = `BUS:${routeId}:${baseSeq.join('-')}`;
  const fullCached = cache[cacheKey] ?? memoryEdgeCache.get(cacheKey);
  const edgeLookup = buildEdgePolylinesLookup(cache);

  // Validate cached external route against simulated blocked roads
  if (fullCached && fullCached.path.length >= 2) {
    const blockedCheck = isPolylineBlockedByClosures(fullCached.path, state.roads, edgeLookup);
    if (!blockedCheck.blocked) {
      const cum = computeCumulativeDistances(fullCached.path);
      const totalDist = cum[cum.length - 1];
      const waypoints = baseSeq
        .map((nid) => state.nodes[nid]?.geo)
        .filter((g): g is GeoPoint => Boolean(g));
      const labels = baseSeq.map((nid) => state.nodes[nid]?.name ?? nid);
      const dur = fullCached.durationSeconds || Math.round(totalDist / 7.5);
      const staticDur = fullCached.staticDurationSeconds || dur;
      return {
        routeId: `${routeId}-v${routeVersion}`,
        vehicleId,
        vehicleKind: 'bus',
        origin: fullCached.path[0],
        destination: fullCached.path[fullCached.path.length - 1],
        orderedWaypoints: waypoints,
        waypointLabels: labels,
        encodedPolyline: fullCached.encodedPolyline,
        decodedPath: fullCached.path,
        cumulativeDistances: cum,
        routeLegs: fullCached.legs ?? [],
        navigationSteps: fullCached.steps ?? [],
        totalDistanceMeters: fullCached.distanceMeters || totalDist,
        estimatedDurationSeconds: dur,
        staticDurationSeconds: staticDur,
        trafficDelaySeconds: Math.max(0, dur - staticDur),
        connectedJunctions: baseSeq.filter((nid) => Boolean(state.intersections[nid])),
        roadIds: route.roadIds,
        routeVersion,
        dataSource: fullCached.source === 'LIVE' ? 'LIVE_TRAFFIC' : 'ROAD_ROUTE',
        fetchedAt: fullCached.fetchedAt,
        routeStatus: 'active',
        alternativeRoutes: fullCached.alternatives ?? [],
        isLoop: true,
      };
    }
  }

  // Fallback to stitched real road-edge polylines respecting closures
  return buildGraphRoutePlan(state, vehicleId, 'bus', loopSeq, {
    edgePolylines: edgeLookup,
    routeId: `${routeId}-v${routeVersion}`,
    routeVersion,
    isLoop: true,
  });
}

/**
 * Builds an authoritative RoutePlan for an emergency dispatch vehicle (ambulance / fire / rescue),
 * validating any external Google Routes API geometry against simulated road closures.
 */
export function buildAuthoritativeEmergencyRoutePlan(
  state: CityState,
  resourceId: string,
  cache: Record<string, LiveRoutePolylineCacheEntry>,
  routeVersion = 1
): RoutePlan {
  const res = state.resources[resourceId];
  if (!res) {
    return buildGraphRoutePlan(state, resourceId, 'ambulance', [], { routeVersion });
  }

  const incident = res.assignedIncidentId ? state.incidents[res.assignedIncidentId] : undefined;
  const nodeSeq = res.routeNodeSequence;
  const edgeLookup = buildEdgePolylinesLookup(cache);

  if (nodeSeq.length < 2) {
    return {
      routeId: `EMG-${resourceId}-IDLE`,
      vehicleId: resourceId,
      vehicleKind: res.type === 'ambulance' ? 'ambulance' : 'emergency',
      origin: res.geo ?? state.nodes[res.currentNodeId]?.geo ?? state.config.centerGeo,
      destination: res.geo ?? state.nodes[res.currentNodeId]?.geo ?? state.config.centerGeo,
      orderedWaypoints: [],
      waypointLabels: [state.nodes[res.currentNodeId]?.name ?? res.currentNodeId],
      decodedPath: [],
      cumulativeDistances: [],
      routeLegs: [],
      navigationSteps: [],
      totalDistanceMeters: 0,
      estimatedDurationSeconds: 0,
      staticDurationSeconds: 0,
      trafficDelaySeconds: 0,
      connectedJunctions: [],
      roadIds: [],
      routeVersion,
      dataSource: 'SIMULATION_GRAPH',
      fetchedAt: new Date().toISOString(),
      routeStatus: res.status === 'on_scene' ? 'completed' : 'active',
      alternativeRoutes: [],
    };
  }

  const corrKey = incident
    ? `CORR:${incident.id}:${nodeSeq.join('-')}`
    : `EMG:${resourceId}:${nodeSeq.join('-')}`;
  const cached = cache[corrKey] ?? memoryEdgeCache.get(corrKey);

  // Build graph alternatives so operator always has realistic options
  const graphAlts = findAlternativeRoutes(
    state,
    nodeSeq[0],
    nodeSeq[nodeSeq.length - 1],
    3
  );
  const altSummaries: RouteAlternativeSummary[] = graphAlts.map((alt, i) => {
    const altPlan = buildGraphRoutePlan(state, resourceId, 'ambulance', alt.nodeSequence, {
      edgePolylines: edgeLookup,
      routeVersion,
    });
    return {
      id: alt.id,
      description: i === 0 ? alt.label : `${alt.label} (${alt.travelTimeMin}m)`,
      distanceMeters: Math.round(alt.distanceKm * 1000),
      durationSeconds: Math.round(alt.travelTimeMin * 60),
      staticDurationSeconds: Math.round(alt.travelTimeMin * 50),
      trafficDelaySeconds: Math.round(alt.travelTimeMin * 10),
      decodedPath: altPlan.decodedPath,
      nodeSequence: alt.nodeSequence,
    };
  });

  if (cached && cached.path.length >= 2) {
    const check = isPolylineBlockedByClosures(cached.path, state.roads, edgeLookup);
    if (!check.blocked) {
      const cum = computeCumulativeDistances(cached.path);
      const totalDist = cum[cum.length - 1];
      const dur = cached.durationSeconds || Math.round(totalDist / 13.5);
      const staticDur = cached.staticDurationSeconds || dur;
      const mergedAlts =
        cached.alternatives && cached.alternatives.length > 1
          ? cached.alternatives.map((a) => ({
              ...a,
              blockedByClosures:
                a.decodedPath.length >= 2
                  ? isPolylineBlockedByClosures(a.decodedPath, state.roads, edgeLookup).blocked
                  : false,
            }))
          : altSummaries;

      return {
        routeId: `CORR-${resourceId}-v${routeVersion}`,
        vehicleId: resourceId,
        vehicleKind: res.type === 'ambulance' ? 'ambulance' : 'emergency',
        origin: cached.path[0],
        destination: cached.path[cached.path.length - 1],
        orderedWaypoints: nodeSeq
          .map((nid) => state.nodes[nid]?.geo)
          .filter((g): g is GeoPoint => Boolean(g)),
        waypointLabels: nodeSeq.map((nid) => state.nodes[nid]?.name ?? nid),
        encodedPolyline: cached.encodedPolyline,
        decodedPath: cached.path,
        cumulativeDistances: cum,
        routeLegs: cached.legs ?? [],
        navigationSteps: cached.steps ?? [],
        totalDistanceMeters: cached.distanceMeters || totalDist,
        estimatedDurationSeconds: dur,
        staticDurationSeconds: staticDur,
        trafficDelaySeconds: Math.max(0, dur - staticDur),
        connectedJunctions: nodeSeq.filter((nid) => Boolean(state.intersections[nid])),
        roadIds: incident?.plannedRoute?.roadIds ?? [],
        routeVersion,
        dataSource: cached.source === 'LIVE' ? 'LIVE_TRAFFIC' : 'ROAD_ROUTE',
        fetchedAt: cached.fetchedAt,
        routeStatus: res.status === 'on_scene' ? 'completed' : 'active',
        alternativeRoutes: mergedAlts,
      };
    }

    // External Google route intersects a simulated road closure -> use validated graph detour!
    const graphFallback = buildGraphRoutePlan(state, resourceId, 'ambulance', nodeSeq, {
      edgePolylines: edgeLookup,
      routeId: `CORR-${resourceId}-DETOUR-v${routeVersion}`,
      routeVersion,
      alternatives: altSummaries,
    });
    return {
      ...graphFallback,
      routeStatus: graphFallback.routeStatus === 'no_route' ? 'no_route' : 'blocked_fallback',
      warning: `External route crossed simulated closure (${check.blockedRoadNames.join(', ')}). Using validated detour.`,
    };
  }

  return buildGraphRoutePlan(state, resourceId, 'ambulance', nodeSeq, {
    edgePolylines: edgeLookup,
    routeId: `CORR-${resourceId}-v${routeVersion}`,
    routeVersion,
    alternatives: altSummaries,
  });
}
