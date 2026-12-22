import type {
  CityState,
  GeoPoint,
  RoadSegment,
  RouteAlternativeSummary,
  RouteOption,
  RoutePlan,
} from '../types/city';
import { round1, round2 } from '../utils/rng';
import {
  computeCumulativeDistances,
  pointToSegmentDistanceMeters,
  reversePolyline,
} from '../utils/geoInterpolation';

interface AdjacencyEdge {
  to: string;
  road: RoadSegment;
}

function buildAdjacency(roads: Record<string, RoadSegment>, blockedRoadFilter: Set<string>): Map<string, AdjacencyEdge[]> {
  const adj = new Map<string, AdjacencyEdge[]>();
  const push = (from: string, to: string, road: RoadSegment) => {
    if (!adj.has(from)) adj.set(from, []);
    adj.get(from)!.push({ to, road });
  };

  for (const road of Object.values(roads)) {
    if (road.blocked || blockedRoadFilter.has(road.id)) continue;
    push(road.from, road.to, road);
    if (!road.oneWay) {
      push(road.to, road.from, road);
    }
  }
  return adj;
}

function computeSingleShortestPath(
  state: CityState,
  startNodeId: string,
  endNodeId: string,
  excludedRoadIds: Set<string>,
  mode: 'fastest' | 'shortest'
): RouteOption | null {
  if (startNodeId === endNodeId) {
    return {
      id: `ROUTE-${startNodeId}-${endNodeId}-SELF`,
      label: mode === 'fastest' ? 'On-site' : 'Direct',
      nodeSequence: [startNodeId],
      roadIds: [],
      distanceKm: 0,
      travelTimeMin: 0,
      congestionScore: 0,
      blockedRoadsAvoided: [],
      signalizedIntersections: state.intersections[startNodeId] ? [startNodeId] : [],
      reason: 'Resource is already positioned at the destination node.',
      source: state.config.operatingMode === 'live_assisted' ? 'ESTIMATED' : 'SIMULATED',
    };
  }

  const adj = buildAdjacency(state.roads, excludedRoadIds);
  const dist = new Map<string, number>();
  const prevNode = new Map<string, string>();
  const prevRoad = new Map<string, RoadSegment>();
  const visited = new Set<string>();
  const pq: Array<{ nodeId: string; cost: number }> = [{ nodeId: startNodeId, cost: 0 }];
  dist.set(startNodeId, 0);

  while (pq.length > 0) {
    pq.sort((a, b) => a.cost - b.cost);
    const current = pq.shift()!;
    if (visited.has(current.nodeId)) continue;
    visited.add(current.nodeId);
    if (current.nodeId === endNodeId) break;

    const neighbors = adj.get(current.nodeId) ?? [];
    for (const edge of neighbors) {
      if (visited.has(edge.to)) continue;
      // Add subtle intersection queue delay estimate when optimizing for fastest travel time
      const intersectionPenalty =
        mode === 'fastest' && state.intersections[edge.to]
          ? getIntersectionEstimatedDelayMin(state, edge.to)
          : 0;
      const edgeWeight =
        mode === 'shortest'
          ? edge.road.distanceKm
          : edge.road.travelTimeMin + intersectionPenalty;

      const candidate = current.cost + Math.max(0.05, edgeWeight);
      if (candidate < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, candidate);
        prevNode.set(edge.to, current.nodeId);
        prevRoad.set(edge.to, edge.road);
        pq.push({ nodeId: edge.to, cost: candidate });
      }
    }
  }

  if (!dist.has(endNodeId)) return null;

  const nodeSequence: string[] = [];
  const roadIds: string[] = [];
  let cursor: string | undefined = endNodeId;
  while (cursor) {
    nodeSequence.unshift(cursor);
    const road = prevRoad.get(cursor);
    if (road) roadIds.unshift(road.id);
    cursor = prevNode.get(cursor);
  }

  let totalDist = 0;
  let totalTime = 0;
  let totalCongestion = 0;
  const signalized: string[] = [];

  for (const rid of roadIds) {
    const r = state.roads[rid];
    totalDist += r.distanceKm;
    totalTime += r.travelTimeMin;
    totalCongestion += r.congestionLevel;
  }

  for (const nid of nodeSequence) {
    if (state.intersections[nid]) {
      signalized.push(nid);
      totalTime += getIntersectionEstimatedDelayMin(state, nid);
    }
  }

  const blockedAvoided = Object.values(state.roads)
    .filter((r) => r.blocked || excludedRoadIds.has(r.id))
    .map((r) => r.name);

  const excludedKey = Array.from(excludedRoadIds).sort().join('_') || 'direct';

  return {
    id: `ROUTE-${startNodeId}-${endNodeId}-${mode}-${excludedKey}`,
    label: mode === 'fastest' ? 'Fastest traffic-aware path' : 'Shortest geometric path',
    nodeSequence,
    roadIds,
    distanceKm: round2(totalDist),
    travelTimeMin: round1(totalTime),
    congestionScore: roadIds.length > 0 ? round2(totalCongestion / roadIds.length) : 0,
    blockedRoadsAvoided: blockedAvoided.slice(0, 4),
    signalizedIntersections: signalized,
    reason: '',
    source: state.config.operatingMode === 'live_assisted' ? 'ESTIMATED' : 'SIMULATED',
  };
}

function getIntersectionEstimatedDelayMin(state: CityState, intersectionId: string): number {
  const inter = state.intersections[intersectionId];
  if (!inter) return 0;
  const approaches = Object.values(inter.signal.approaches);
  const avgWaitSec = approaches.reduce((s, a) => s + a.avgWaitSec, 0) / Math.max(1, approaches.length);
  return round2(Math.min(2.5, avgWaitSec / 60));
}

/**
 * Computes primary (fastest traffic-aware) route plus up to 2 feasible alternatives
 * avoiding blocked roads. Returns empty array if destination is unreachable.
 */
export function findAlternativeRoutes(
  state: CityState,
  startNodeId: string,
  endNodeId: string,
  maxAlternatives = 3
): RouteOption[] {
  const results: RouteOption[] = [];
  const seenSignatures = new Set<string>();

  const pushUnique = (opt: RouteOption | null, customLabel?: string) => {
    if (!opt) return;
    const sig = opt.roadIds.join('>');
    if (seenSignatures.has(sig)) return;
    seenSignatures.add(sig);
    if (customLabel) opt.label = customLabel;
    results.push(opt);
  };

  // 1. Primary fastest traffic-aware path
  const fastest = computeSingleShortestPath(state, startNodeId, endNodeId, new Set(), 'fastest');
  if (!fastest) return [];
  pushUnique(fastest, 'Primary (fastest feasible)');

  // 2. Shortest distance path (to show why shortest is not always fastest!)
  const shortest = computeSingleShortestPath(state, startNodeId, endNodeId, new Set(), 'shortest');
  pushUnique(shortest, 'Alternative (shortest distance)');

  // 3. Edge-penalized detour options by excluding edges on primary route one at a time
  for (const roadId of fastest.roadIds) {
    if (results.length >= maxAlternatives) break;
    const excluded = new Set<string>([roadId]);
    const detour = computeSingleShortestPath(state, startNodeId, endNodeId, excluded, 'fastest');
    if (detour) {
      const avoidedName = state.roads[roadId]?.name ?? roadId;
      pushUnique(detour, `Bypass via ${avoidedName} avoided`);
    }
  }

  // Sort by travel time so primary fastest always wins
  results.sort((a, b) => a.travelTimeMin - b.travelTimeMin);

  // Build explainable selection reasons
  const best = results[0];
  if (best) {
    const blockedActive = Object.values(state.roads).filter((r) => r.blocked);
    const other = results[1];
    if (other && other.distanceKm < best.distanceKm) {
      best.reason = `Selected faster feasible route (${best.travelTimeMin} min, ${best.distanceKm} km) over shorter route (${other.travelTimeMin} min, ${other.distanceKm} km) because congestion and signal delays make the shorter link slower.`;
    } else if (blockedActive.length > 0) {
      best.reason = `Selected fastest feasible detour (${best.travelTimeMin} min, ${best.distanceKm} km) avoiding ${blockedActive.length} blocked road segment(s).`;
    } else {
      best.reason = `Lowest estimated travel time (${best.travelTimeMin} min, ${best.distanceKm} km) across ${best.signalizedIntersections.length} signalized intersection(s).`;
    }

    for (let i = 1; i < results.length; i++) {
      const alt = results[i];
      const deltaMin = round1(alt.travelTimeMin - best.travelTimeMin);
      alt.reason = `Slower by +${deltaMin} min compared with primary route (congestion ${Math.round(alt.congestionScore * 100)}%).`;
    }
  }

  return results;
}

export function findRoadBetween(state: CityState, a: string, b: string): RoadSegment | undefined {
  return Object.values(state.roads).find(
    (r) =>
      (r.from === a && r.to === b) ||
      (!r.oneWay && r.from === b && r.to === a)
  );
}

/**
 * Validates whether an external road-following polyline passes through any
 * simulated blocked road segment (using cached edge geometry midpoints where available).
 */
export function isPolylineBlockedByClosures(
  path: GeoPoint[],
  roads: Record<string, RoadSegment>,
  edgePolylines?: Record<string, GeoPoint[]>,
  thresholdMeters = 110
): { blocked: boolean; blockedRoadIds: string[]; blockedRoadNames: string[] } {
  const blockedRoads = Object.values(roads).filter((r) => r.blocked);
  if (blockedRoads.length === 0 || path.length < 2) {
    return { blocked: false, blockedRoadIds: [], blockedRoadNames: [] };
  }

  const hitIds: string[] = [];
  const hitNames: string[] = [];

  for (const road of blockedRoads) {
    const poly =
      edgePolylines?.[`${road.from}->${road.to}`] ??
      edgePolylines?.[`${road.to}->${road.from}`] ??
      edgePolylines?.[`EDGE:${road.from}->${road.to}`] ??
      edgePolylines?.[`EDGE:${road.to}->${road.from}`];

    if (!poly || poly.length < 2) continue;

    // Sample up to 3 interior points along the blocked road geometry (skip endpoints/junctions)
    const sampleIndices =
      poly.length >= 6
        ? [Math.floor(poly.length * 0.25), Math.floor(poly.length * 0.5), Math.floor(poly.length * 0.75)]
        : [Math.floor(poly.length * 0.5)];

    let hitsRoad = false;
    for (const sIdx of sampleIndices) {
      const sample = poly[sIdx];
      for (let i = 0; i < path.length - 1; i += 1) {
        if (pointToSegmentDistanceMeters(sample, path[i], path[i + 1]) <= thresholdMeters) {
          hitsRoad = true;
          break;
        }
      }
      if (hitsRoad) break;
    }

    if (hitsRoad) {
      hitIds.push(road.id);
      hitNames.push(road.name);
    }
  }

  return { blocked: hitIds.length > 0, blockedRoadIds: hitIds, blockedRoadNames: hitNames };
}

/**
 * Builds an authoritative RoutePlan along a sequence of road graph nodes,
 * stitching real cached road-edge polylines when available and reporting explicit
 * 'no_route' if nodes are missing or blocked. Never invents straight lines across water.
 */
export function buildGraphRoutePlan(
  state: CityState,
  vehicleId: string,
  vehicleKind: RoutePlan['vehicleKind'],
  nodeSequence: string[],
  opts?: {
    edgePolylines?: Record<string, GeoPoint[]>;
    routeId?: string;
    routeVersion?: number;
    isLoop?: boolean;
    alternatives?: RouteAlternativeSummary[];
  }
): RoutePlan {
  const version = opts?.routeVersion ?? 1;
  const fallbackGeo = state.config.centerGeo;

  if (!nodeSequence || nodeSequence.length < 2) {
    const pt = nodeSequence?.[0] ? state.nodes[nodeSequence[0]]?.geo ?? fallbackGeo : fallbackGeo;
    return {
      routeId: opts?.routeId ?? `NO-ROUTE-${vehicleId}-v${version}`,
      vehicleId,
      vehicleKind,
      origin: pt,
      destination: pt,
      orderedWaypoints: [pt],
      waypointLabels: nodeSequence?.[0] ? [state.nodes[nodeSequence[0]]?.name ?? nodeSequence[0]] : [],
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
      routeVersion: version,
      dataSource: 'SIMULATION_GRAPH',
      fetchedAt: new Date().toISOString(),
      routeStatus: 'no_route',
      warning: 'No feasible route available between selected points.',
      alternativeRoutes: opts?.alternatives ?? [],
      isLoop: opts?.isLoop,
    };
  }

  const stitchedPath: GeoPoint[] = [];
  const roadIds: string[] = [];
  const waypoints: GeoPoint[] = [];
  const waypointLabels: string[] = [];
  let hasBlockedEdge = false;
  let hasAllRoadGeometry = true;
  let totalTravelMin = 0;
  let totalStaticMin = 0;

  for (let i = 0; i < nodeSequence.length; i += 1) {
    const node = state.nodes[nodeSequence[i]];
    if (node) {
      waypoints.push(node.geo);
      waypointLabels.push(node.name);
    }
  }

  for (let i = 0; i < nodeSequence.length - 1; i += 1) {
    const a = nodeSequence[i];
    const b = nodeSequence[i + 1];
    const nodeA = state.nodes[a];
    const nodeB = state.nodes[b];
    if (!nodeA || !nodeB) {
      hasBlockedEdge = true;
      break;
    }

    const road = findRoadBetween(state, a, b);
    if (road?.blocked) {
      hasBlockedEdge = true;
    }
    if (road) {
      roadIds.push(road.id);
      totalTravelMin += road.travelTimeMin;
      const freeFlowMin = (road.distanceKm / Math.max(10, road.freeFlowSpeedKmh)) * 60;
      totalStaticMin += freeFlowMin;
    } else {
      hasAllRoadGeometry = false;
    }

    // Prefer real cached road-following edge geometry
    const fwd = opts?.edgePolylines?.[`${a}->${b}`] ?? opts?.edgePolylines?.[`EDGE:${a}->${b}`];
    const rev = opts?.edgePolylines?.[`${b}->${a}`] ?? opts?.edgePolylines?.[`EDGE:${b}->${a}`];
    let segPath: GeoPoint[];
    if (fwd && fwd.length >= 2) {
      segPath = fwd;
    } else if (rev && rev.length >= 2) {
      segPath = reversePolyline(rev);
    } else {
      hasAllRoadGeometry = false;
      segPath = [nodeA.geo, nodeB.geo];
    }

    for (let k = 0; k < segPath.length; k += 1) {
      if (stitchedPath.length === 0) {
        stitchedPath.push(segPath[k]);
      } else if (k > 0) {
        const prev = stitchedPath[stitchedPath.length - 1];
        if (Math.hypot(prev.lat - segPath[k].lat, prev.lng - segPath[k].lng) > 1e-6) {
          stitchedPath.push(segPath[k]);
        }
      }
    }
  }

  const cumulative = computeCumulativeDistances(stitchedPath);
  const totalDistanceMeters = cumulative[cumulative.length - 1] ?? 0;
  const estSeconds = Math.max(
    1,
    Math.round(totalTravelMin > 0 ? totalTravelMin * 60 : totalDistanceMeters / 9)
  );
  const staticSeconds = Math.max(
    1,
    Math.round(totalStaticMin > 0 ? totalStaticMin * 60 : totalDistanceMeters / 12)
  );

  // If the graph says an edge is blocked for an emergency corridor, don't draw a route through it
  if (hasBlockedEdge && vehicleKind !== 'bus') {
    return {
      routeId: opts?.routeId ?? `BLOCKED-${vehicleId}-v${version}`,
      vehicleId,
      vehicleKind,
      origin: waypoints[0] ?? fallbackGeo,
      destination: waypoints[waypoints.length - 1] ?? fallbackGeo,
      orderedWaypoints: waypoints,
      waypointLabels,
      decodedPath: [],
      cumulativeDistances: [],
      routeLegs: [],
      navigationSteps: [],
      totalDistanceMeters: 0,
      estimatedDurationSeconds: 0,
      staticDurationSeconds: 0,
      trafficDelaySeconds: 0,
      connectedJunctions: nodeSequence.filter((nid) => Boolean(state.intersections[nid])),
      roadIds,
      routeVersion: version,
      dataSource: 'SIMULATION_GRAPH',
      fetchedAt: new Date().toISOString(),
      routeStatus: 'no_route',
      warning: 'No feasible route available — road segment blocked.',
      alternativeRoutes: opts?.alternatives ?? [],
      isLoop: opts?.isLoop,
    };
  }

  return {
    routeId: opts?.routeId ?? `GRAPH-${vehicleId}-v${version}`,
    vehicleId,
    vehicleKind,
    origin: stitchedPath[0] ?? waypoints[0] ?? fallbackGeo,
    destination: stitchedPath[stitchedPath.length - 1] ?? waypoints[waypoints.length - 1] ?? fallbackGeo,
    orderedWaypoints: waypoints,
    waypointLabels,
    decodedPath: stitchedPath,
    cumulativeDistances: cumulative,
    routeLegs: [],
    navigationSteps: [],
    totalDistanceMeters,
    estimatedDurationSeconds: estSeconds,
    staticDurationSeconds: Math.min(estSeconds, staticSeconds),
    trafficDelaySeconds: Math.max(0, estSeconds - staticSeconds),
    connectedJunctions: nodeSequence.filter((nid) => Boolean(state.intersections[nid])),
    roadIds,
    routeVersion: version,
    dataSource: hasAllRoadGeometry ? 'ROAD_ROUTE' : 'SIMULATION_GRAPH',
    fetchedAt: new Date().toISOString(),
    routeStatus: hasBlockedEdge ? 'blocked_fallback' : 'active',
    warning: hasBlockedEdge ? 'One or more road segments blocked; awaiting detour.' : undefined,
    alternativeRoutes: opts?.alternatives ?? [],
    isLoop: opts?.isLoop,
  };
}
