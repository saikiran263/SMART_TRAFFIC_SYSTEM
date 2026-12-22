import type { CityState, RoadSegment, RouteOption } from '../types/city';
import { round1, round2 } from '../utils/rng';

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
    push(road.to, road.from, road);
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
    (r) => (r.from === a && r.to === b) || (r.from === b && r.to === a)
  );
}
