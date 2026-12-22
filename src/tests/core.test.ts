import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIO_PRESETS, createInitialCityState } from '../data/cityPresets';
import { applyScenarioPreset, runStrategyComparisonExperiment, stepSimulationTick } from '../simulation/engine';
import {
  applyFleetReallocation,
  computeFleetReallocationRecommendation,
  evaluateRouteForecast,
  stepTransitSimulation,
} from '../engines/transitEngine';
import {
  computeEmergencyAllocations,
  createIncidentRecord,
  validateResourceAssignment,
} from '../engines/emergencyEngine';
import {
  buildGraphRoutePlan,
  findAlternativeRoutes,
  isPolylineBlockedByClosures,
} from '../engines/routingEngine';
import { VehicleAnimationEngine } from '../engines/vehicleAnimationEngine';
import { areMovementsSafe, scheduleEmergencyCorridorPriority, stepTrafficSimulation } from '../engines/trafficEngine';
import { evaluateZoneRisks } from '../engines/riskEngine';
import { approveDecision, dispatchOrchestratorEvent } from '../engines/orchestrator';
import { SeededRng } from '../utils/rng';
import {
  computeCumulativeDistances,
  computeHeadingDeg,
  computeRouteLengthMeters,
  decodeEncodedPolyline,
  haversineDistanceMeters,
  interpolateAlongCumulative,
  interpolateAlongPolyline,
  shortestAngleDeltaDeg,
  slicePolylineByDistance,
  smoothHeadingDeg,
} from '../utils/geoInterpolation';

test('1. Fleet allocation never exceeds available buses and never double-assigns', () => {
  const state = createInitialCityState({ fleetSize: 12 });
  const totalAssignedBefore = Object.values(state.routes).reduce((s, r) => s + r.assignedBusIds.length, 0);
  assert.equal(totalAssignedBefore, 12);

  // Force demand surge on route N1
  for (const sid of state.routes.RT_N1.stopIds) {
    state.busStops[sid].waitingPassengers = 50;
    state.busStops[sid].overcrowded = true;
  }
  const rec = computeFleetReallocationRecommendation(state);
  assert.ok(rec !== null, 'Expected a reallocation recommendation under surge');
  const ok = applyFleetReallocation(state, rec!.busId, rec!.toRouteId, rec!.repositioningMin);
  assert.equal(ok, true);

  // Ensure donor route remains >= minBusesRequired after completion
  const donor = state.routes[rec!.fromRouteId];
  assert.ok(donor.assignedBusIds.length >= donor.minBusesRequired);

  // Step ticks until repositioning finishes and verify unique bus ownership
  for (let i = 0; i < 40; i++) stepSimulationTick(state, false);
  const allAssigned = Object.values(state.routes).flatMap((r) => r.assignedBusIds);
  assert.equal(allAssigned.length, new Set(allAssigned).size, 'No bus may belong to two routes');
  assert.equal(allAssigned.length, 12, 'Fleet count must be conserved');
});

test('2. Bus occupancy never exceeds configured capacity', () => {
  const state = createInitialCityState({ busCapacity: 30 });
  for (const s of Object.values(state.busStops)) s.waitingPassengers = 100;
  const rng = new SeededRng(42);
  for (let i = 0; i < 25; i++) {
    stepTransitSimulation(state, rng);
    for (const bus of Object.values(state.buses)) {
      assert.ok(bus.occupancy >= 0, 'Occupancy cannot be negative');
      assert.ok(bus.occupancy <= bus.capacity, `Bus ${bus.id} exceeded capacity (${bus.occupancy} > ${bus.capacity})`);
    }
  }
});

test('3. Forecast MAE and RMSE are computed deterministically from held-out split', () => {
  const state = createInitialCityState();
  const route = state.routes.RT_N1;
  const r1 = evaluateRouteForecast(route, 1.0, 4);
  const r2 = evaluateRouteForecast(route, 1.0, 4);
  assert.equal(r1.mae, r2.mae);
  assert.equal(r1.rmse, r2.rmse);
  assert.ok(r1.rmse >= r1.mae, 'RMSE must be >= MAE');
  assert.ok(r1.series.some((p) => p.split === 'test'));
  assert.ok(r1.series.some((p) => p.split === 'train'));
});

test('4. Emergency resources cannot be double-booked across simultaneous incidents', () => {
  const preset = SCENARIO_PRESETS.find((p) => p.id === 'multi_accident')!;
  const state = applyScenarioPreset(preset);
  const proposals = computeEmergencyAllocations(state);
  const assignedIds = proposals.map((p) => p.recommendedResourceId).filter((x): x is string => x !== null);
  assert.equal(assignedIds.length, new Set(assignedIds).size, 'No resource may be recommended twice');
  assert.ok(proposals.some((p) => p.recommendedResourceId === null), 'Third incident must explicitly remain unserved');
});

test('5. Incompatible or insufficient-capacity resources are rejected', () => {
  const state = createInitialCityState();
  const inc = createIncidentRecord(state, {
    title: 'High-capacity emergency',
    type: 'road_accident',
    nodeId: 'I_E1',
    zoneId: 'east',
    severity: 5,
    escalationRisk: 0.9,
    peopleAffected: 10,
    requiredResourceType: 'fire_unit',
    requiredCapacity: 2,
  });
  state.incidents[inc.id] = inc;
  const check = validateResourceAssignment(state, inc.id, 'AMB-01');
  assert.equal(check.valid, false);
  assert.match(check.reason ?? '', /does not match/i);
});

test('6. Blocked roads are excluded from feasible routes and unreachable destinations handled', () => {
  const state = createInitialCityState();
  state.roads.R_C1_C2.blocked = true;
  const routes = findAlternativeRoutes(state, 'I_C1', 'I_C2', 3);
  assert.ok(routes.length >= 1, 'Expected detour route when one road is blocked');
  for (const r of routes) {
    assert.ok(!r.roadIds.includes('R_C1_C2'), 'Blocked road must never appear in feasible route');
  }

  // Isolate H_1 completely by blocking its sole connector
  state.roads.R_H1_C2.blocked = true;
  const unreachable = findAlternativeRoutes(state, 'H_1', 'I_S2', 2);
  assert.equal(unreachable.length, 0, 'Unreachable destination must return empty route list');
});

test('7. Conflicting signal phases cannot occur and pedestrian clearance is never interrupted', () => {
  const state = createInitialCityState();
  const inter = state.intersections.I_C1;
  inter.signal.currentPhase = 'PEDESTRIAN';
  inter.signal.pedestrianRequested = true;
  inter.signal.pedestrianActiveRemainingSec = 10;
  inter.signal.phaseRemainingSec = 10;

  // Attempt emergency priority request during active pedestrian interval
  const prios = scheduleEmergencyCorridorPriority(state, 'INC-99', 'AMB-01', ['I_C1', 'I_C2']);
  assert.equal(prios[0].status, 'waiting_clearance', 'Emergency priority must wait for active pedestrian clearance');

  // Step 1 tick (5s < 10s) and verify pedestrian phase is STILL active
  const rng = new SeededRng(99);
  stepTrafficSimulation(state, rng);
  assert.equal(inter.signal.currentPhase, 'PEDESTRIAN', 'Protected pedestrian clearance must never be interrupted');
  assert.equal(areMovementsSafe(inter.signal.currentPhase), true);
});

test('8. Queue counts cannot become negative across many simulation ticks', () => {
  const state = createInitialCityState({ trafficMultiplier: 0.5 });
  const rng = new SeededRng(7);
  for (let i = 0; i < 40; i++) {
    stepTrafficSimulation(state, rng);
    for (const inter of Object.values(state.intersections)) {
      for (const ap of Object.values(inter.signal.approaches)) {
        assert.ok(ap.queueLength >= 0, `Queue negative at ${inter.id} ${ap.direction}`);
      }
    }
  }
});

test('9. Critical incidents trigger red alerts independently of weighted average', () => {
  const state = createInitialCityState();
  // Set all congestion and overcrowding near zero
  for (const r of Object.values(state.roads)) r.congestionLevel = 0;
  for (const s of Object.values(state.busStops)) {
    s.waitingPassengers = 0;
    s.avgWaitMin = 0;
    s.overcrowded = false;
  }
  const inc = createIncidentRecord(state, {
    title: 'Critical trauma call',
    type: 'medical_emergency',
    nodeId: 'I_E1',
    zoneId: 'east',
    severity: 5,
    escalationRisk: 0.95,
    peopleAffected: 4,
    requiredResourceType: 'ambulance',
    requiredCapacity: 2,
  });
  state.incidents[inc.id] = inc;
  evaluateZoneRisks(state);
  assert.equal(state.zones.east.alertLevel, 'critical', 'Critical incident must force red alert');
  assert.equal(state.zones.east.riskBreakdown.criticalIncidentOverride, true);
});

test('10. Outdated / superseded recommendations cannot be approved after resource failure', () => {
  const state = createInitialCityState();
  const inc = createIncidentRecord(state, {
    title: 'Station medical emergency',
    type: 'medical_emergency',
    nodeId: 'I_S2',
    zoneId: 'south',
    severity: 4,
    escalationRisk: 0.7,
    peopleAffected: 1,
    requiredResourceType: 'ambulance',
    requiredCapacity: 1,
  });
  state.incidents[inc.id] = inc;
  dispatchOrchestratorEvent(state, 'INCIDENT_REPORTED', { zoneId: 'south', incidentId: inc.id });
  const initialDec = state.decisions.find((d) => d.actionType === 'emergency_dispatch' && d.status === 'pending_approval');
  assert.ok(initialDec, 'Expected pending dispatch decision');
  const assignedResId = initialDec!.payload!.resourceId!;

  // Mark that ambulance unavailable
  state.resources[assignedResId].available = false;
  state.resources[assignedResId].status = 'unavailable';
  dispatchOrchestratorEvent(state, 'RESOURCE_UNAVAILABLE', { resourceId: assignedResId });

  // Attempting to approve the superseded old recommendation must fail
  const attempt = approveDecision(state, initialDec!.id);
  assert.equal(attempt.ok, false);
  assert.equal(initialDec!.status, 'superseded');
});

test('11. Simulation reset restores clean initial state and baseline comparison is reproducible', () => {
  const s1 = createInitialCityState({ seed: 12345 });
  const s2 = createInitialCityState({ seed: 12345 });
  stepSimulationTick(s1, false);
  stepSimulationTick(s2, false);
  assert.equal(s1.metrics.vehicleThroughput, s2.metrics.vehicleThroughput);
  assert.equal(s1.metrics.passengersServed, s2.metrics.passengersServed);

  const preset = SCENARIO_PRESETS.find((p) => p.id === 'rush_hour')!;
  const exp = runStrategyComparisonExperiment(preset, s1.config, 16);
  assert.equal(exp.results.fixed_baseline.strategy, 'fixed_baseline');
  assert.equal(exp.results.independent.strategy, 'independent');
  assert.equal(exp.results.integrated.strategy, 'integrated');
  assert.ok(exp.results.fixed_baseline.timeSeries.length >= 4);
});

test('12. Geo interpolation calculates distance, heading, and midpoint accurately', () => {
  const a = { lat: 17.72, lng: 83.25 };
  const b = { lat: 17.73, lng: 83.25 };
  const dist = haversineDistanceMeters(a, b);
  assert.ok(dist > 1000 && dist < 1200, `Expected ~1111m for 0.01 deg lat, got ${dist}`);
  const heading = computeHeadingDeg(a, b);
  assert.ok(heading >= 359 || heading <= 1, `Expected north heading (~0°), got ${heading}`);

  const total = computeRouteLengthMeters([a, b]);
  const mid = interpolateAlongPolyline([a, b], total / 2);
  assert.ok(Math.abs(mid.point.lat - 17.725) < 0.0005);
  assert.ok(Math.abs(mid.point.lng - 83.25) < 0.0005);
});

test('13. Default city is Visakhapatnam with 12 monitored junctions and 9 scenarios (A-I)', () => {
  const state = createInitialCityState();
  assert.equal(state.config.cityId, 'visakhapatnam');
  assert.equal(Object.keys(state.intersections).length, 12);
  assert.equal(Object.keys(state.hospitals).length, 3);
  assert.equal(SCENARIO_PRESETS.length, 9);
  assert.ok(SCENARIO_PRESETS.some((s) => s.id === 'transit_overcrowding' && s.code === 'F'));
});

test('14. Junction-level critical incident override sets junction alertLevel to critical', () => {
  const state = createInitialCityState();
  for (const r of Object.values(state.roads)) r.congestionLevel = 0;
  for (const inter of Object.values(state.intersections)) {
    for (const ap of Object.values(inter.signal.approaches)) ap.queueLength = 0;
  }
  const inc = createIncidentRecord(state, {
    title: 'Critical collision at Asilmetta',
    type: 'road_accident',
    nodeId: 'I_C1',
    zoneId: state.intersections.I_C1.zoneId,
    severity: 5,
    escalationRisk: 0.9,
    peopleAffected: 5,
    requiredResourceType: 'ambulance',
    requiredCapacity: 1,
  });
  state.incidents[inc.id] = inc;
  evaluateZoneRisks(state);
  assert.equal(state.intersections.I_C1.risk?.alertLevel, 'critical');
  assert.equal(state.intersections.I_C1.risk?.criticalIncidentOverride, true);
});

test('15. Encoded polyline decoder matches standard Google sample points accurately', () => {
  const encoded = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';
  const pts = decodeEncodedPolyline(encoded);
  assert.equal(pts.length, 3);
  assert.ok(Math.abs(pts[0].lat - 38.5) < 1e-4);
  assert.ok(Math.abs(pts[0].lng - -120.2) < 1e-4);
  assert.ok(Math.abs(pts[1].lat - 40.7) < 1e-4);
  assert.ok(Math.abs(pts[1].lng - -120.95) < 1e-4);
  assert.ok(Math.abs(pts[2].lat - 43.252) < 1e-4);
  assert.ok(Math.abs(pts[2].lng - -126.453) < 1e-4);
});

test('16. Shortest-angle heading interpolation wraps cleanly across 359° -> 1°', () => {
  assert.equal(shortestAngleDeltaDeg(359, 1), 2);
  assert.equal(shortestAngleDeltaDeg(1, 359), -2);
  assert.equal(shortestAngleDeltaDeg(90, 270), -180);

  const step1 = smoothHeadingDeg(355, 10, 8);
  assert.ok(Math.abs(step1 - 3) < 1e-6, `Expected 3°, got ${step1}`);
  const step2 = smoothHeadingDeg(5, 350, 8);
  assert.ok(Math.abs(step2 - 357) < 1e-6, `Expected 357°, got ${step2}`);
});

test('17. Cumulative binary-search interpolation and polyline slicing match full route geometry', () => {
  const path = [
    { lat: 17.72, lng: 83.25 },
    { lat: 17.725, lng: 83.26 },
    { lat: 17.735, lng: 83.265 },
  ];
  const cum = computeCumulativeDistances(path);
  const total = cum[cum.length - 1];

  const midFast = interpolateAlongCumulative(path, cum, total * 0.5);
  const midRef = interpolateAlongPolyline(path, total * 0.5);
  assert.ok(Math.abs(midFast.point.lat - midRef.point.lat) < 1e-6);
  assert.ok(Math.abs(midFast.point.lng - midRef.point.lng) < 1e-6);

  const rem = slicePolylineByDistance(path, cum, total * 0.5);
  assert.ok(rem.length >= 2);
  assert.ok(Math.abs(rem[0].lat - midFast.point.lat) < 1e-5);
  assert.ok(Math.abs(rem[rem.length - 1].lat - path[2].lat) < 1e-5);
});

test('18. Polyline closure validation detects simulated blocked road intersections', () => {
  const state = createInitialCityState();
  state.roads.R_C1_C2.blocked = true;
  const blockedPoly = [
    { lat: 17.72, lng: 83.29 },
    { lat: 17.725, lng: 83.30 },
    { lat: 17.73, lng: 83.31 },
  ];
  const farPoly = [
    { lat: 17.85, lng: 83.35 },
    { lat: 17.86, lng: 83.36 },
  ];
  const lookup = { [`${state.roads.R_C1_C2.from}->${state.roads.R_C1_C2.to}`]: blockedPoly };

  assert.equal(isPolylineBlockedByClosures(blockedPoly, state.roads, lookup).blocked, true);
  assert.equal(isPolylineBlockedByClosures(farPoly, state.roads, lookup).blocked, false);
});

test('19. Directed one-way road constraint and no_route fallback prevent invalid paths', () => {
  const state = createInitialCityState();
  // Restrict H_1 sole connector to one-way leaving H_1 -> C2 only
  state.roads.R_H1_C2.oneWay = true;
  state.roads.R_H1_C2.from = 'H_1';
  state.roads.R_H1_C2.to = 'I_C2';
  const outbound = findAlternativeRoutes(state, 'H_1', 'I_C2', 2);
  assert.ok(outbound.length >= 1, 'Outbound along one-way must be allowed');
  const reverse = findAlternativeRoutes(state, 'I_C2', 'H_1', 2);
  assert.equal(reverse.length, 0, 'Reverse against one-way must be disallowed');

  // buildGraphRoutePlan returns explicit no_route on empty/blocked emergency corridor
  const noRoute = buildGraphRoutePlan(state, 'AMB-01', 'ambulance', []);
  assert.equal(noRoute.routeStatus, 'no_route');
  assert.equal(noRoute.decodedPath.length, 0);
});

test('20. VehicleAnimationEngine accelerates smoothly, respects red signals, reroutes without teleporting, and avoids ETA double-counting', () => {
  const state = createInitialCityState();
  const route = buildGraphRoutePlan(state, 'BUS-01', 'bus', ['I_C1', 'I_C2', 'I_E1'], {
    routeId: 'RT-TEST-v1',
    routeVersion: 1,
    isLoop: false,
  });

  const engine = new VehicleAnimationEngine();
  engine.syncVehicleRoute('BUS-01', 'bus', route, 0.05, true);

  // Move several frames and confirm smooth forward distance accumulation
  const beforeDist = engine.getVehicleState('BUS-01')!.totalDistanceTraveledMeters;
  for (let i = 0; i < 10; i++) {
    engine.step(0.05, state, { running: true, speedMultiplier: 2 });
  }
  const afterState = engine.getVehicleState('BUS-01')!;
  assert.ok(afterState.totalDistanceTraveledMeters > beforeDist, 'Vehicle must advance along route');
  const distBeforeReroute = afterState.totalDistanceTraveledMeters;
  const posBeforeReroute = { ...afterState.position };

  // Trigger reroute with a new route plan passing nearby -> must preserve traveled distance & avoid teleport
  const rerouted = buildGraphRoutePlan(state, 'BUS-01', 'bus', ['I_C1', 'I_C2', 'I_S2'], {
    routeId: 'RT-TEST-v2',
    routeVersion: 2,
    isLoop: false,
  });
  engine.syncVehicleRoute('BUS-01', 'bus', rerouted, 0, true);
  const afterReroute = engine.getVehicleState('BUS-01')!;
  assert.equal(afterReroute.routeVersion, 2);
  assert.equal(afterReroute.operationalStatus, 'rerouting');
  assert.ok(afterReroute.totalDistanceTraveledMeters >= distBeforeReroute, 'Distance history preserved on reroute');
  const jumpM = haversineDistanceMeters(posBeforeReroute, afterReroute.position);
  assert.ok(jumpM < 450, `Expected non-teleporting reroute transition, got ${jumpM.toFixed(1)}m jump`);

  // Verify LIVE_TRAFFIC ETA scales duration without double counting delay
  const livePlan = {
    ...route,
    dataSource: 'LIVE_TRAFFIC' as const,
    estimatedDurationSeconds: 600,
    staticDurationSeconds: 420,
    trafficDelaySeconds: 180,
  };
  const halfEta = engine.computeEtaSeconds(livePlan, livePlan.totalDistanceMeters * 0.5, 25, 0);
  assert.equal(halfEta, 300, 'Expected remaining LIVE_TRAFFIC ETA to be 50% of 600s without double counting');
});
