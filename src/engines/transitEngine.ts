import type { CityState, TransitRoute } from '../types/city';
import { SeededRng, clamp, round1, round2 } from '../utils/rng';
import { findAlternativeRoutes, findRoadBetween } from './routingEngine';

export interface ForecastEvalPoint {
  slot: number;
  label: string;
  actual: number;
  predicted: number;
  split: 'train' | 'test';
}

export interface FleetRecommendation {
  busId: string;
  fromRouteId: string;
  toRouteId: string;
  repositioningMin: number;
  demandShortage: number;
  fromSpareCapacity: number;
  estimatedWaitReductionMin: number;
  reasoning: string;
}

/**
 * Seasonal historical averaging combined with recent residual adjustment.
 * Explicitly labeled as a statistical baseline model (not a black-box ML claim).
 * Chronological split: first 75% train, final 25% held-out test for MAE/RMSE.
 */
export function evaluateRouteForecast(
  route: TransitRoute,
  demandMultiplier: number,
  currentSlotIndex: number
): {
  series: ForecastEvalPoint[];
  mae: number;
  rmse: number;
  forecast15: number;
  forecast30: number;
  forecast60: number;
} {
  const hist = route.historicalDemand;
  const splitIdx = Math.floor(hist.length * 0.75);
  const trainMean =
    hist.slice(0, splitIdx).reduce((s, p) => s + p.actualDemand, 0) / Math.max(1, splitIdx);

  // Build smoothed seasonal shape using 3-point moving average on training window + trend residual
  const series: ForecastEvalPoint[] = [];
  let absErrSum = 0;
  let sqErrSum = 0;
  let testCount = 0;

  for (let i = 0; i < hist.length; i++) {
    const actual = Math.round(hist[i].actualDemand);
    // Seasonal anchor from prior slot(s) + mean reversion (causal, zero leakage on test set)
    const prev1 = i >= 1 ? hist[i - 1].actualDemand : trainMean;
    const prev2 = i >= 2 ? hist[i - 2].actualDemand : prev1;
    const samePhaseLag = i >= 12 ? hist[i - 12].actualDemand : trainMean;
    const predicted = Math.round(0.45 * prev1 + 0.25 * prev2 + 0.15 * trainMean + 0.15 * samePhaseLag);

    const isTest = i >= splitIdx;
    if (isTest) {
      const err = Math.abs(actual - predicted);
      absErrSum += err;
      sqErrSum += err * err;
      testCount += 1;
    }

    series.push({
      slot: hist[i].slot,
      label: hist[i].label,
      actual,
      predicted,
      split: isTest ? 'test' : 'train',
    });
  }

  const mae = testCount > 0 ? round1(absErrSum / testCount) : 0;
  const rmse = testCount > 0 ? round1(Math.sqrt(sqErrSum / testCount)) : 0;

  const idx = currentSlotIndex % hist.length;
  const recentAnchor = route.currentDemandPerHour;
  const seasonal15 = hist[(idx + 1) % hist.length].actualDemand * demandMultiplier;
  const seasonal30 = hist[(idx + 2) % hist.length].actualDemand * demandMultiplier;
  const seasonal60 = hist[(idx + 3) % hist.length].actualDemand * demandMultiplier;

  const disruptedPenalty = route.disrupted ? 0.85 : 1.0;

  // Convert hourly rate forecasts into expected passengers in each horizon window
  const forecast15 = Math.max(4, Math.round(((0.55 * recentAnchor + 0.45 * seasonal15) / 4) * disruptedPenalty));
  const forecast30 = Math.max(8, Math.round(((0.4 * recentAnchor + 0.6 * seasonal30) / 2) * disruptedPenalty));
  const forecast60 = Math.max(16, Math.round((0.3 * recentAnchor + 0.7 * seasonal60) * disruptedPenalty));

  return { series, mae, rmse, forecast15, forecast30, forecast60 };
}

export function updateTransitForecasts(state: CityState): void {
  const slotIdx = Math.floor(state.simTimeSec / 1800) % 24;
  for (const route of Object.values(state.routes)) {
    const stops = route.stopIds.map((id) => state.busStops[id]).filter(Boolean);
    const liveHourly =
      stops.reduce((s, st) => s + st.arrivalRatePerMin * st.peakMultiplier * state.config.demandMultiplier * 60, 0) /
      Math.max(1, stops.length / 2);
    route.currentDemandPerHour = Math.round(liveHourly);

    const evaluated = evaluateRouteForecast(route, state.config.demandMultiplier, slotIdx);
    route.forecast15Min = evaluated.forecast15;
    route.forecast30Min = evaluated.forecast30;
    route.forecast60Min = evaluated.forecast60;
    route.forecastMae = evaluated.mae;
    route.forecastRmse = evaluated.rmse;
  }
}

/**
 * Steps passenger arrivals, bus movements, boarding (strictly bounded by capacity),
 * waiting time tracking, and overcrowding detection.
 */
export function stepTransitSimulation(state: CityState, rng: SeededRng): {
  overcrowdedStopIds: string[];
} {
  const dtSec = state.config.tickSeconds;
  const dtMin = dtSec / 60;
  const hourOfDay = 6 + (state.simTimeSec / 3600) % 18;
  // Rush-hour envelope peaking around 08:30 and 17:00
  const morningPeak = Math.exp(-Math.pow((hourOfDay - 8.5) / 1.8, 2));
  const eveningPeak = Math.exp(-Math.pow((hourOfDay - 17.0) / 1.8, 2));
  const timeOfDayFactor = 0.75 + 0.65 * Math.max(morningPeak, eveningPeak);

  // 1. Update passenger queues at every stop
  const overcrowdedStopIds: string[] = [];
  for (const stop of Object.values(state.busStops)) {
    const expectedArrivals = stop.arrivalRatePerMin * stop.peakMultiplier * timeOfDayFactor * state.config.demandMultiplier * dtMin;
    const stochasticArrivals = Math.max(0, Math.round(expectedArrivals + rng.range(-0.4, 0.9)));

    stop.waitingPassengers = Math.max(0, stop.waitingPassengers + stochasticArrivals);
    // Track accumulated wait delay accurately from active queue
    if (stop.waitingPassengers > 0) {
      stop.totalAccumulatedWaitMin += stop.waitingPassengers * dtMin;
      stop.avgWaitMin = round1(
        clamp(stop.totalAccumulatedWaitMin / Math.max(1, stop.waitingPassengers + stop.passengersServed * 0.25), 0.3, 45)
      );
      stop.maxWaitMin = round1(Math.max(stop.maxWaitMin, stop.waitingPassengers * 0.28 + (stop.overcrowded ? 3 : 0)));
    } else {
      stop.avgWaitMin = 0;
    }

    stop.overcrowded = stop.waitingPassengers >= 26 || stop.avgWaitMin >= 10;
    if (stop.overcrowded) {
      overcrowdedStopIds.push(stop.id);
    }

    if (state.tick % 4 === 0) {
      stop.queueHistory = [...stop.queueHistory.slice(-19), stop.waitingPassengers];
    }
  }

  // 2. Move buses along assigned route sequence (using detour sequence when blocked)
  for (const bus of Object.values(state.buses)) {
    if (bus.availability === 'maintenance') continue;

    if (bus.availability === 'repositioning') {
      bus.repositioningRemainingSec = Math.max(0, (bus.repositioningRemainingSec ?? 0) - dtSec);
      if (bus.repositioningRemainingSec <= 0 && bus.repositioningTargetRouteId) {
        const targetRoute = state.routes[bus.repositioningTargetRouteId];
        if (targetRoute) {
          // Remove from old route list and add to target route (prevent duplicates)
          for (const rt of Object.values(state.routes)) {
            rt.assignedBusIds = rt.assignedBusIds.filter((id) => id !== bus.id);
          }
          bus.routeId = targetRoute.id;
          targetRoute.assignedBusIds.push(bus.id);
          bus.routeStopIndex = 0;
          bus.direction = 1;
          bus.currentNodeId = targetRoute.nodeSequence[0];
          bus.nextNodeId = targetRoute.nodeSequence[1] ?? targetRoute.nodeSequence[0];
          bus.progressOnEdge = 0;
          const n = state.nodes[bus.currentNodeId];
          if (n) bus.pos = { ...n.pos };
        }
        bus.repositioningTargetRouteId = undefined;
        bus.availability = 'in_service';
      }
      continue;
    }

    const route = state.routes[bus.routeId];
    if (!route) continue;
    const seq = route.detourNodeSequence && route.detourNodeSequence.length >= 2
      ? route.detourNodeSequence
      : route.nodeSequence;
    if (seq.length < 2) continue;

    const currentNode = state.nodes[bus.currentNodeId];
    const nextNode = state.nodes[bus.nextNodeId];
    if (!currentNode || !nextNode) continue;

    const edgeRoad = findRoadBetween(state, bus.currentNodeId, bus.nextNodeId);
    const speedKmh = edgeRoad && !edgeRoad.blocked ? Math.max(10, edgeRoad.currentSpeedKmh * 0.78) : 14;
    const distKm = edgeRoad?.distanceKm ?? 1.0;
    const stepKm = (speedKmh / 3600) * dtSec * 3.2; // mild visual scaling so bus movement is observable per tick
    const progressStep = stepKm / Math.max(0.3, distKm);

    bus.distanceTraveledKm = round2(bus.distanceTraveledKm + (speedKmh / 3600) * dtSec);
    bus.progressOnEdge += progressStep;

    if (bus.progressOnEdge >= 1) {
      bus.progressOnEdge = 0;
      bus.currentNodeId = bus.nextNodeId;

      // Alighting and boarding at stop if present
      const stop = Object.values(state.busStops).find((s) => s.nodeId === bus.currentNodeId);
      if (stop) {
        const alight = Math.min(bus.occupancy, Math.round(bus.occupancy * rng.range(0.28, 0.52)));
        bus.occupancy = Math.max(0, bus.occupancy - alight);
        const remainingCapacity = Math.max(0, bus.capacity - bus.occupancy);
        const board = Math.min(stop.waitingPassengers, remainingCapacity);
        bus.occupancy = clamp(bus.occupancy + board, 0, bus.capacity); // strict invariant
        stop.waitingPassengers = Math.max(0, stop.waitingPassengers - board);
        stop.passengersServed += board;
        const leftover = Math.max(0, stop.waitingPassengers);
        if (leftover > 0 && remainingCapacity === 0) {
          stop.unservedPassengers += Math.min(leftover, 4);
        }
      }

      // Advance index along sequence, reversing at terminals
      let nextIndex = bus.routeStopIndex + bus.direction;
      if (nextIndex >= seq.length) {
        bus.direction = -1;
        nextIndex = seq.length - 2;
      } else if (nextIndex < 0) {
        bus.direction = 1;
        nextIndex = 1;
      }
      bus.routeStopIndex = clamp(nextIndex, 0, seq.length - 1);
      const upcomingIdx = clamp(bus.routeStopIndex + bus.direction, 0, seq.length - 1);
      bus.nextNodeId = seq[upcomingIdx] ?? seq[0];
    }

    const a = state.nodes[bus.currentNodeId]?.pos ?? bus.pos;
    const b = state.nodes[bus.nextNodeId]?.pos ?? a;
    bus.pos = {
      x: a.x + (b.x - a.x) * bus.progressOnEdge,
      y: a.y + (b.y - a.y) * bus.progressOnEdge,
    };
  }

  // 3. Recompute route overcrowding rate
  for (const route of Object.values(state.routes)) {
    const stops = route.stopIds.map((id) => state.busStops[id]).filter(Boolean);
    const overcrowdedCount = stops.filter((s) => s.overcrowded).length;
    route.overcrowdingRate = round2(overcrowdedCount / Math.max(1, stops.length));
  }

  return { overcrowdedStopIds };
}

/**
 * Checks whether a route's primary roads are blocked and computes a detour via routing engine.
 */
export function recalculateDisruptedBusRoutes(state: CityState): string[] {
  const affectedRouteIds: string[] = [];
  for (const route of Object.values(state.routes)) {
    const hasBlockedRoad = route.roadIds.some((rid) => state.roads[rid]?.blocked);
    if (hasBlockedRoad) {
      route.disrupted = true;
      const start = route.nodeSequence[0];
      const end = route.nodeSequence[route.nodeSequence.length - 1];
      const alts = findAlternativeRoutes(state, start, end, 2);
      if (alts.length > 0) {
        route.detourNodeSequence = alts[0].nodeSequence;
        route.disruptionReason = `Primary corridor blocked; detour active via ${alts[0].nodeSequence.map((n) => state.nodes[n]?.name ?? n).join(' → ')}.`;
      } else {
        route.detourNodeSequence = undefined;
        route.disruptionReason = 'Primary corridor blocked; no feasible detour currently available.';
      }
      affectedRouteIds.push(route.id);
    } else if (route.detourNodeSequence) {
      // Automatically clear detour once roads reopen
      route.detourNodeSequence = undefined;
      route.disrupted = false;
      route.disruptionReason = undefined;
    }
  }
  return affectedRouteIds;
}

/**
 * Constrained greedy fleet allocation optimizer.
 * Ensures:
 * - No bus is allocated to two routes simultaneously.
 * - Never exceeds available fleet.
 * - Donor route never drops below minBusesRequired.
 */
export function computeFleetReallocationRecommendation(
  state: CityState
): FleetRecommendation | null {
  const routes = Object.values(state.routes);
  if (routes.length < 2) return null;

  // Score route demand pressure
  const routeStats = routes.map((route) => {
    const activeBuses = Object.values(state.buses).filter(
      (b) => b.routeId === route.id && b.availability !== 'maintenance'
    );
    const totalCapacityPerHr = activeBuses.reduce((s, b) => s + b.capacity * 2.2, 0);
    const waiting = route.stopIds.reduce((s, sid) => s + (state.busStops[sid]?.waitingPassengers ?? 0), 0);
    const demand = route.forecast60Min;
    const shortage = demand - totalCapacityPerHr + waiting * 1.4;
    const spare = totalCapacityPerHr - demand;
    return { route, activeBuses, totalCapacityPerHr, waiting, demand, shortage, spare };
  });

  // Sort needy routes descending by shortage
  const needy = [...routeStats]
    .filter((rs) => rs.shortage > 20 || rs.waiting >= 36)
    .sort((a, b) => b.shortage - a.shortage);

  if (needy.length === 0) return null;
  const target = needy[0];

  // Candidate donor routes must retain minBusesRequired after donating 1 bus
  // and have meaningfully lower demand pressure than the target route.
  const donors = routeStats
    .filter(
      (rs) =>
        rs.route.id !== target.route.id &&
        rs.activeBuses.length > rs.route.minBusesRequired &&
        (rs.waiting < 30 || rs.shortage < target.shortage - 40)
    )
    .sort((a, b) => a.shortage - b.shortage || b.spare - a.spare);

  if (donors.length === 0) return null;
  const donor = donors[0];

  // Pick donor bus with lowest current occupancy and shortest repositioning travel time
  let bestBus = donor.activeBuses[0];
  let bestScore = Infinity;
  let bestRepoMin = 6;
  const targetStart = target.route.nodeSequence[0];

  for (const bus of donor.activeBuses) {
    if (bus.availability !== 'in_service') continue;
    const alts = findAlternativeRoutes(state, bus.currentNodeId, targetStart, 1);
    const repoMin = alts[0]?.travelTimeMin ?? 9;
    const occRatio = bus.occupancy / Math.max(1, bus.capacity);
    const score = repoMin * 0.65 + occRatio * 10;
    if (score < bestScore) {
      bestScore = score;
      bestBus = bus;
      bestRepoMin = repoMin;
    }
  }

  if (!bestBus || bestBus.availability !== 'in_service') return null;

  const estWaitReduction = round1(clamp((target.waiting * 0.08) + 1.2, 0.8, 7.5));
  return {
    busId: bestBus.id,
    fromRouteId: donor.route.id,
    toRouteId: target.route.id,
    repositioningMin: round1(bestRepoMin),
    demandShortage: Math.round(target.shortage),
    fromSpareCapacity: Math.round(Math.max(0, donor.spare)),
    estimatedWaitReductionMin: estWaitReduction,
    reasoning: `Route ${target.route.code} requires an additional bus because 60-min forecast demand (${target.demand} pax) and waiting queue (${target.waiting} pax) exceed current capacity (${Math.round(target.totalCapacityPerHr)} pax/hr). Bus ${bestBus.label} (${bestBus.id}) on Route ${donor.route.code} is recommended because Route ${donor.route.code} remains above its minimum service floor (${donor.activeBuses.length - 1} ≥ ${donor.route.minBusesRequired} buses) and repositioning takes ~${round1(bestRepoMin)} min.`,
  };
}

/**
 * Applies an approved fleet reallocation, guaranteeing unique bus ownership.
 */
export function applyFleetReallocation(
  state: CityState,
  busId: string,
  toRouteId: string,
  repositioningMin: number
): boolean {
  const bus = state.buses[busId];
  const targetRoute = state.routes[toRouteId];
  if (!bus || !targetRoute || bus.availability === 'maintenance') return false;

  const donorRoute = state.routes[bus.routeId];
  if (donorRoute) {
    const remaining = donorRoute.assignedBusIds.filter((id) => id !== busId).length;
    if (remaining < donorRoute.minBusesRequired && donorRoute.id !== toRouteId) {
      return false;
    }
  }

  bus.availability = 'repositioning';
  bus.repositioningTargetRouteId = toRouteId;
  bus.repositioningRemainingSec = Math.max(10, Math.round(repositioningMin * 12)); // scaled for observable prototype sim
  return true;
}
