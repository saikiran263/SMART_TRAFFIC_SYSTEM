import type {
  CityMetricsSnapshot,
  CityState,
  ExperimentRun,
  ExperimentStrategyResult,
  ScenarioPreset,
  StrategyMode,
  ZoneId,
} from '../types/city';
import { createInitialCityState } from '../data/cityPresets';
import { SeededRng, formatShortTime, formatSimTime, round1 } from '../utils/rng';
import { stepTransitSimulation, updateTransitForecasts } from '../engines/transitEngine';
import {
  createIncidentRecord,
  recalculateAllIncidentUrgencies,
  stepEmergencyMovement,
} from '../engines/emergencyEngine';
import {
  clearEmergencyPriorityAtIntersection,
  stepTrafficSimulation,
} from '../engines/trafficEngine';
import { evaluateZoneRisks, getCitywideRiskSummary } from '../engines/riskEngine';
import { appendTimelineEvent, approveDecision, dispatchOrchestratorEvent } from '../engines/orchestrator';
import { computeHeadingDeg } from '../utils/geoInterpolation';

/**
 * Computes current citywide KPI snapshot from live shared CityState.
 * Zero hardcoded metrics—every number derives directly from application state.
 */
export function computeCityMetrics(state: CityState): CityMetricsSnapshot {
  const stops = Object.values(state.busStops);
  const buses = Object.values(state.buses);
  const routes = Object.values(state.routes);
  const roads = Object.values(state.roads);
  const intersections = Object.values(state.intersections);
  const incidents = Object.values(state.incidents);
  const resources = Object.values(state.resources);

  const avgPassengerWaitMin = round1(
    stops.reduce((s, st) => s + st.avgWaitMin, 0) / Math.max(1, stops.length)
  );
  const maxPassengerWaitMin = round1(Math.max(0, ...stops.map((st) => st.maxWaitMin)));
  const overcrowdingRate = round1(
    (stops.filter((st) => st.overcrowded).length / Math.max(1, stops.length)) * 100
  );
  const passengersServed = stops.reduce((s, st) => s + st.passengersServed, 0);
  const unservedPassengers = stops.reduce((s, st) => s + st.unservedPassengers, 0);
  const totalOccupancy = buses.reduce((s, b) => s + b.occupancy, 0);
  const totalCap = buses.reduce((s, b) => s + b.capacity, 0);
  const fleetUtilization = round1((totalOccupancy / Math.max(1, totalCap)) * 100);
  const totalBusDistanceKm = round1(buses.reduce((s, b) => s + b.distanceTraveledKm, 0));
  const forecastMae = round1(
    routes.reduce((s, r) => s + r.forecastMae, 0) / Math.max(1, routes.length)
  );
  const forecastRmse = round1(
    routes.reduce((s, r) => s + r.forecastRmse, 0) / Math.max(1, routes.length)
  );

  const activeIncidents = incidents.filter((i) => i.status !== 'resolved');
  const servedCritical = incidents.filter(
    (i) => i.severity >= 4 && (i.assignedResourceIds.length > 0 || i.status === 'resolved')
  ).length;
  const unassignedIncidents = activeIncidents.filter(
    (i) => i.assignedResourceIds.length === 0
  ).length;
  const etas = incidents
    .map((i) => i.responseTimeMin ?? i.plannedRoute?.travelTimeMin)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const avgEstimatedResponseMin =
    etas.length > 0 ? round1(etas.reduce((s, v) => s + v, 0) / etas.length) : 0;

  const dispatchWaits = incidents
    .filter((i) => i.dispatchedAtTick !== undefined)
    .map((i) => ((i.dispatchedAtTick! - i.reportedAtTick) * state.config.tickSeconds) / 60);
  const avgDispatchWaitMin =
    dispatchWaits.length > 0
      ? round1(dispatchWaits.reduce((s, v) => s + v, 0) / dispatchWaits.length)
      : 0;

  const busyResources = resources.filter((r) => r.status === 'en_route' || r.status === 'on_scene').length;
  const emergencyResourceUtilization = round1((busyResources / Math.max(1, resources.length)) * 100);

  const allApproaches = intersections.flatMap((i) => Object.values(i.signal.approaches));
  const avgVehicleWaitSec = round1(
    allApproaches.reduce((s, a) => s + a.avgWaitSec, 0) / Math.max(1, allApproaches.length)
  );
  const maxQueueLength = Math.max(0, ...allApproaches.map((a) => a.queueLength));
  const vehicleThroughput = intersections.reduce((s, i) => s + i.signal.totalThroughput, 0);
  const totalAccumulatedDelaySec = allApproaches.reduce((s, a) => s + a.accumulatedDelaySec, 0);
  const avgCongestionPct = Math.round(
    (roads.reduce((s, r) => s + r.congestionLevel, 0) / Math.max(1, roads.length)) * 100
  );

  // Corridor delay measured across intersections holding active emergency priority requests
  const prioInters = intersections.filter((i) => i.signal.priorityRequests.length > 0);
  const emergencyCorridorDelaySec =
    prioInters.length > 0
      ? round1(
          prioInters.reduce(
            (s, i) =>
              s +
              Object.values(i.signal.approaches).reduce((sa, ap) => sa + ap.avgWaitSec, 0) / 4,
            0
          ) / prioInters.length
        )
      : 0;

  const pedWaiters = intersections.filter((i) => i.signal.pedestrianRequested);
  const pedestrianAvgWaitSec =
    pedWaiters.length > 0
      ? round1(pedWaiters.reduce((s, i) => s + i.signal.pedestrianWaitSec, 0) / pedWaiters.length)
      : 0;

  const riskSummary = getCitywideRiskSummary(state.zones);

  return {
    tick: state.tick,
    timeLabel: formatSimTime(state.simTimeSec),
    avgPassengerWaitMin,
    maxPassengerWaitMin,
    overcrowdingRate,
    passengersServed,
    unservedPassengers,
    fleetUtilization,
    totalBusDistanceKm,
    forecastMae,
    forecastRmse,
    avgEstimatedResponseMin,
    criticalIncidentsServed: servedCritical,
    unassignedIncidents,
    emergencyResourceUtilization,
    avgDispatchWaitMin,
    avgVehicleWaitSec,
    maxQueueLength,
    vehicleThroughput,
    totalAccumulatedDelaySec,
    avgCongestionPct,
    emergencyCorridorDelaySec,
    pedestrianAvgWaitSec,
    overallRiskScore: riskSummary.overallScore,
    activeCriticalAlerts: riskSummary.criticalCount,
  };
}

/**
 * Executes a single controlled simulation step (Steps 1-13).
 */
export function stepSimulationTick(state: CityState, autoTrigger = true): CityState {
  const rng = new SeededRng(state.config.seed + state.tick * 7919);
  state.tick += 1;
  state.simTimeSec += state.config.tickSeconds;

  // 1-2. Update connected traffic intersections & downstream road congestion
  const { highCongestionRoadIds } = stepTrafficSimulation(state, rng);

  // 3-4. Update passenger queues, bus movement & boarding
  const { overcrowdedStopIds } = stepTransitSimulation(state, rng);

  // 5. Update emergency resource movement & passed intersections
  const { arrivedIncidentIds, passedIntersections } = stepEmergencyMovement(state);
  for (const pass of passedIntersections) {
    clearEmergencyPriorityAtIntersection(state, pass.intersectionId, pass.resourceId);
  }
  for (const incId of arrivedIncidentIds) {
    const inc = state.incidents[incId];
    if (inc) {
      appendTimelineEvent(state, {
        zoneId: inc.zoneId,
        category: 'emergency',
        eventType: 'AMBULANCE_ON_SCENE',
        severity: 'info',
        message: `Assigned resource arrived on scene for ${inc.id} (${inc.title}) in ${inc.responseTimeMin} min.`,
        assetRef: { kind: 'incident', id: inc.id },
      });
    }
  }

  // Sync smooth geographic positions & headings for buses and ambulances
  for (const bus of Object.values(state.buses)) {
    const fromNode = state.nodes[bus.currentNodeId];
    const toNode = state.nodes[bus.nextNodeId];
    if (fromNode && toNode) {
      const t = Math.max(0, Math.min(1, bus.progressOnEdge));
      bus.geo = {
        lat: fromNode.geo.lat + (toNode.geo.lat - fromNode.geo.lat) * t,
        lng: fromNode.geo.lng + (toNode.geo.lng - fromNode.geo.lng) * t,
      };
      bus.headingDeg = computeHeadingDeg(fromNode.geo, toNode.geo);
      const road = Object.values(state.roads).find(
        (r) =>
          (r.from === bus.currentNodeId && r.to === bus.nextNodeId) ||
          (r.to === bus.currentNodeId && r.from === bus.nextNodeId)
      );
      bus.speedKmh = bus.availability === 'in_service' ? (road?.blocked ? 0 : road?.currentSpeedKmh ?? 24) : 0;
    }
  }
  for (const res of Object.values(state.resources)) {
    if (res.status === 'en_route' && res.routeNodeSequence.length > res.routeIndex + 1) {
      const fromNode = state.nodes[res.routeNodeSequence[res.routeIndex]];
      const toNode = state.nodes[res.routeNodeSequence[res.routeIndex + 1]];
      if (fromNode && toNode) {
        const t = Math.max(0, Math.min(1, res.progressOnEdge));
        res.geo = {
          lat: fromNode.geo.lat + (toNode.geo.lat - fromNode.geo.lat) * t,
          lng: fromNode.geo.lng + (toNode.geo.lng - fromNode.geo.lng) * t,
        };
        res.headingDeg = computeHeadingDeg(fromNode.geo, toNode.geo);
        res.speedKmh = 46;
      }
    } else {
      const currNode = state.nodes[res.currentNodeId];
      if (currNode) {
        res.geo = { ...currNode.geo };
        res.speedKmh = 0;
      }
    }
  }

  // 6. Refresh transit forecasts periodically (not every tick)
  if (state.tick % 4 === 1) {
    updateTransitForecasts(state);
  }

  // 7. Refresh incident waiting-factor urgency scores
  recalculateAllIncidentUrgencies(state);

  // 8. Evaluate optimization triggers (adaptive / integrated modes)
  if (autoTrigger && state.config.strategyMode !== 'fixed_baseline') {
    if (overcrowdedStopIds.length > 0 && state.tick % 6 === 0) {
      dispatchOrchestratorEvent(state, 'OVERCROWDING_DETECTED', {
        zoneId: state.busStops[overcrowdedStopIds[0]]?.zoneId ?? 'north',
      });
    }
    if (highCongestionRoadIds.length > 0 && state.tick % 12 === 0) {
      const road = state.roads[highCongestionRoadIds[0]];
      appendTimelineEvent(state, {
        zoneId: road.zoneId,
        category: 'traffic',
        eventType: 'TRAFFIC_CONGESTION',
        severity: 'warning',
        message: `High congestion (${Math.round(road.congestionLevel * 100)}%) on ${road.name}. Adaptive signals adjusting green splits.`,
        assetRef: { kind: 'road', id: road.id },
      });
    }
  }

  // 9. Recalculate four-zone risk scores with hysteresis & critical override
  evaluateZoneRisks(state);

  // 10. Record metrics history (capped at 60 snapshots)
  const snapshot = computeCityMetrics(state);
  state.metrics = snapshot;
  state.metricsHistory = [...state.metricsHistory.slice(-59), snapshot];

  return state;
}

/**
 * Applies a scenario preset onto a fresh CityState deterministically.
 */
export function applyScenarioPreset(
  preset: ScenarioPreset,
  baseState?: CityState
): CityState {
  const nextConfig = {
    ...(baseState ? baseState.config : {}),
    demandMultiplier: preset.demandMultiplier,
    trafficMultiplier: preset.trafficMultiplier,
    fleetSize: preset.fleetSize ?? baseState?.config.fleetSize ?? 12,
    ambulanceCount: preset.ambulanceCount ?? baseState?.config.ambulanceCount ?? 4,
    activeScenarioId: preset.id,
  };
  const state = createInitialCityState(nextConfig);
  updateTransitForecasts(state);

  // Mark unavailable resources first
  if (preset.unavailableResourceIds) {
    for (const rid of preset.unavailableResourceIds) {
      const res = state.resources[rid];
      if (res) {
        res.available = false;
        res.status = 'unavailable';
        res.unavailableReason = 'Offline / maintenance (scenario condition)';
      }
    }
  }

  // Activate protected pedestrian crossing intervals if requested
  if (preset.pedestrianIntersectionIds) {
    for (const iid of preset.pedestrianIntersectionIds) {
      const inter = state.intersections[iid];
      if (inter) {
        inter.signal.pedestrianRequested = true;
        inter.signal.currentPhase = 'PEDESTRIAN';
        inter.signal.pedestrianActiveRemainingSec = state.config.signalConstraints.pedestrianSec;
        inter.signal.phaseRemainingSec = state.config.signalConstraints.pedestrianSec;
        inter.signal.lastAdjustmentReason = 'Protected pedestrian crossing interval active (scenario start).';
      }
    }
  }

  // Block roads if requested
  if (preset.blockRoadIds) {
    for (const rid of preset.blockRoadIds) {
      dispatchOrchestratorEvent(state, 'ROAD_BLOCKED', { roadId: rid });
    }
  }

  // Disrupt specific bus routes if requested
  if (preset.disruptRouteIds) {
    for (const rtId of preset.disruptRouteIds) {
      const rt = state.routes[rtId];
      if (rt) rt.disrupted = true;
    }
  }

  // Spawn incidents
  if (preset.incidents && preset.incidents.length > 0) {
    for (const incSpec of preset.incidents) {
      const inc = createIncidentRecord(state, incSpec);
      state.incidents[inc.id] = inc;
    }
    dispatchOrchestratorEvent(state, 'INCIDENT_REPORTED', {
      zoneId: preset.incidents[0].zoneId,
      message: `Scenario ${preset.code} loaded: ${preset.incidents.length} incident(s) active across the network.`,
    });
  } else {
    appendTimelineEvent(state, {
      zoneId: 'citywide',
      category: 'orchestrator',
      eventType: 'SCENARIO_LOADED',
      severity: 'info',
      message: `Scenario ${preset.code} (${preset.name}) initialized.`,
    });
  }

  // Warm up immediate live overcrowding display for rush hour / peak / transit overcrowding presets
  if (
    preset.id === 'rush_hour' ||
    preset.id === 'peak_emergency' ||
    preset.id === 'transit_overcrowding'
  ) {
    for (const stop of Object.values(state.busStops)) {
      stop.waitingPassengers = Math.round(stop.waitingPassengers * (preset.id === 'transit_overcrowding' ? 2.2 : 1.9));
      stop.overcrowded = stop.waitingPassengers >= 26;
    }
    dispatchOrchestratorEvent(state, 'DEMAND_SURGE', { zoneId: 'north' });
  }

  evaluateZoneRisks(state);
  state.metrics = computeCityMetrics(state);
  state.metricsHistory = [state.metrics];
  return state;
}

/**
 * Runs a fair head-to-head experiment comparing:
 * A. fixed_baseline (fixed signals, fixed buses, basic non-priority emergency)
 * B. independent (adaptive signals + transit reallocation, no cross-engine coordination)
 * C. integrated (full NagarSetu orchestrator with emergency corridor priority & rerouting)
 *
 * Uses IDENTICAL initial conditions, seed, scenario preset, and duration.
 */
export function runStrategyComparisonExperiment(
  preset: ScenarioPreset,
  baseConfig: CityState['config'],
  durationTicks = 40
): ExperimentRun {
  const strategies: Array<{ mode: StrategyMode; label: string }> = [
    { mode: 'fixed_baseline', label: 'A. Fixed Baseline' },
    { mode: 'independent', label: 'B. Independent Engines' },
    { mode: 'integrated', label: 'C. NagarSetu Integrated' },
  ];

  const results = {} as Record<StrategyMode, ExperimentStrategyResult>;

  for (const s of strategies) {
    const simState = applyScenarioPreset(preset, {
      config: {
        ...baseConfig,
        strategyMode: s.mode,
      },
    } as CityState);

    const timeSeries: ExperimentStrategyResult['timeSeries'] = [];

    for (let t = 0; t < durationTicks; t++) {
      // Auto-approve pending decisions on tick 2+ to model automated operational response fairly
      if (t >= 2) {
        const pendings = simState.decisions.filter((d) => d.status === 'pending_approval');
        for (const p of pendings) {
          if (s.mode === 'fixed_baseline' && p.actionType === 'fleet_reallocation') {
            continue; // Fixed baseline keeps static bus allocation
          }
          approveDecision(simState, p.id);
        }
      }

      stepSimulationTick(simState, s.mode !== 'fixed_baseline');

      if (t % 4 === 0 || t === durationTicks - 1) {
        const mm = String(Math.floor(simState.simTimeSec / 60)).padStart(2, '0');
        const ss = String(simState.simTimeSec % 60).padStart(2, '0');
        timeSeries.push({
          tick: simState.tick,
          label: `${mm}:${ss}`,
          avgPassengerWaitMin: simState.metrics.avgPassengerWaitMin,
          avgVehicleWaitSec: simState.metrics.avgVehicleWaitSec,
          avgCongestionPct: simState.metrics.avgCongestionPct,
          overallRiskScore: simState.metrics.overallRiskScore,
          maxQueueLength: simState.metrics.maxQueueLength,
        });
      }
    }

    const zoneBreakdown = {} as ExperimentStrategyResult['zoneBreakdown'];
    (['north', 'east', 'south', 'west'] as ZoneId[]).forEach((zid) => {
      const z = simState.zones[zid];
      const zRoads = z.roadIds.map((id) => simState.roads[id]).filter(Boolean);
      const zStops = z.busStopIds.map((id) => simState.busStops[id]).filter(Boolean);
      const zInters = z.intersectionIds.map((id) => simState.intersections[id]).filter(Boolean);
      zoneBreakdown[zid] = {
        riskScore: z.riskScore,
        avgCongestionPct: Math.round(
          (zRoads.reduce((sum, r) => sum + r.congestionLevel, 0) / Math.max(1, zRoads.length)) * 100
        ),
        waitingPassengers: zStops.reduce((sum, st) => sum + st.waitingPassengers, 0),
        avgQueueLength: round1(
          zInters.reduce(
            (sum, i) =>
              sum +
              Object.values(i.signal.approaches).reduce((sa, a) => sa + a.queueLength, 0) / 4,
            0
          ) / Math.max(1, zInters.length)
        ),
        openIncidents: z.incidentIds.length,
      };
    });

    results[s.mode] = {
      strategy: s.mode,
      label: s.label,
      metrics: simState.metrics,
      timeSeries,
      zoneBreakdown,
    };
  }

  return {
    id: `EXP-${Date.now().toString(36).toUpperCase()}`,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    scenarioId: preset.id,
    scenarioName: `${preset.code}. ${preset.name}`,
    seed: baseConfig.seed,
    durationTicks,
    configSummary: {
      demandMultiplier: preset.demandMultiplier,
      trafficMultiplier: preset.trafficMultiplier,
      fleetSize: preset.fleetSize ?? baseConfig.fleetSize,
      busCapacity: baseConfig.busCapacity,
    },
    results,
  };
}
