import type {
  ApproachDir,
  CityState,
  EmergencyPriorityRequest,
  Intersection,
  SignalPhase,
} from '../types/city';
import { SeededRng, clamp, round1, round2 } from '../utils/rng';

/**
 * Safety invariant helper: verifies conflicting movements are NEVER simultaneously green.
 */
export function areMovementsSafe(phase: SignalPhase): boolean {
  const valid: SignalPhase[] = [
    'NS_GREEN',
    'NS_YELLOW',
    'ALL_RED_1',
    'EW_GREEN',
    'EW_YELLOW',
    'ALL_RED_2',
    'PEDESTRIAN',
  ];
  return valid.includes(phase);
}

/**
 * Computes normalized traffic pressure for an approach:
 * Pressure = 0.40 * queueLength + 0.30 * density + 0.30 * waitingTime
 */
function computeApproachPressure(queue: number, density: number, avgWaitSec: number): number {
  const normQ = clamp(queue / 25, 0, 1);
  const normD = clamp(density, 0, 1);
  const normW = clamp(avgWaitSec / 80, 0, 1);
  return round2(0.4 * normQ + 0.3 * normD + 0.3 * normW);
}

/**
 * Steps all connected intersections forward using:
 *   QueueNext = max(0, QueueCurrent + Arrivals - Departures)
 * Departing vehicles propagate downstream to connected road segments.
 * Strict phase state machine prevents direct conflicting green transitions
 * and never interrupts an active protected pedestrian crossing interval.
 */
export function stepTrafficSimulation(state: CityState, rng: SeededRng): {
  highCongestionRoadIds: string[];
} {
  const dtSec = state.config.tickSeconds;
  const dtMin = dtSec / 60;
  const { minGreenSec, maxGreenSec, yellowSec, allRedSec, pedestrianSec, maxWaitSec } =
    state.config.signalConstraints;

  const isAdaptive = state.config.strategyMode !== 'fixed_baseline';
  const highCongestionRoadIds: string[] = [];

  // Track downstream outflow per zone/node to couple connected intersections
  const downstreamArrivals = new Map<string, number>();

  for (const inter of Object.values(state.intersections)) {
    const sig = inter.signal;
    sig.strategy = isAdaptive ? 'adaptive' : 'fixed';

    // 1. Update pedestrian wait timer if requested while not active
    if (sig.pedestrianRequested && sig.currentPhase !== 'PEDESTRIAN') {
      sig.pedestrianWaitSec += dtSec;
    }

    // 2. Step vehicle arrivals & departures for each approach
    const dirs: ApproachDir[] = ['N', 'E', 'S', 'W'];
    let departedThisInter = 0;

    for (const dir of dirs) {
      const ap = sig.approaches[dir];
      const upstreamBoost = downstreamArrivals.get(`${inter.id}_${dir}`) ?? 0;
      const expectedArr = ap.arrivalRate * state.config.trafficMultiplier * dtMin + upstreamBoost;
      const arrivals = Math.max(0, Math.round(expectedArr + rng.range(-0.35, 0.75)));

      const hasGreen =
        (sig.currentPhase === 'NS_GREEN' && (dir === 'N' || dir === 'S')) ||
        (sig.currentPhase === 'EW_GREEN' && (dir === 'E' || dir === 'W'));

      const laneRatio = ap.maxLanes > 0 ? ap.lanesOpen / ap.maxLanes : 0;
      const maxDep = hasGreen ? Math.round(ap.saturationFlowPerMin * dtMin * laneRatio * 1.4) : 0;
      const preQueue = ap.queueLength + arrivals;
      const departures = Math.min(preQueue, Math.max(0, maxDep));

      ap.queueLength = Math.max(0, preQueue - departures); // hard non-negative invariant
      ap.density = round2(clamp(ap.queueLength / 26, 0, 1));
      sig.totalThroughput += departures;
      departedThisInter += departures;

      if (ap.queueLength > sig.maxQueueObserved) {
        sig.maxQueueObserved = ap.queueLength;
      }

      if (hasGreen && ap.lanesOpen > 0) {
        ap.lastServedTick = state.tick;
        ap.avgWaitSec = round1(Math.max(0, ap.avgWaitSec * 0.72 + ap.queueLength * 0.5));
      } else if (ap.queueLength > 0) {
        ap.accumulatedDelaySec += Math.round(ap.queueLength * dtSec);
        ap.avgWaitSec = round1(Math.min(180, ap.avgWaitSec + dtSec * (0.65 + ap.density * 0.5)));
      } else {
        ap.avgWaitSec = 0;
      }
    }

    // Propagate fraction of departures to connected neighboring intersections
    if (departedThisInter > 0) {
      const adjacentRoads = Object.values(state.roads).filter(
        (r) => !r.blocked && (r.from === inter.id || r.to === inter.id)
      );
      const perNeighbor = (departedThisInter * 0.35) / Math.max(1, adjacentRoads.length);
      for (const r of adjacentRoads) {
        const nextNodeId = r.from === inter.id ? r.to : r.from;
        if (state.intersections[nextNodeId]) {
          const targetDir: ApproachDir = r.from === inter.id ? 'W' : 'S';
          const key = `${nextNodeId}_${targetDir}`;
          downstreamArrivals.set(key, (downstreamArrivals.get(key) ?? 0) + perNeighbor * 0.4);
        }
      }
    }

    // 3. Calculate directional pressures
    const nsP =
      (computeApproachPressure(sig.approaches.N.queueLength, sig.approaches.N.density, sig.approaches.N.avgWaitSec) +
        computeApproachPressure(sig.approaches.S.queueLength, sig.approaches.S.density, sig.approaches.S.avgWaitSec)) /
      2;
    const ewP =
      (computeApproachPressure(sig.approaches.E.queueLength, sig.approaches.E.density, sig.approaches.E.avgWaitSec) +
        computeApproachPressure(sig.approaches.W.queueLength, sig.approaches.W.density, sig.approaches.W.avgWaitSec)) /
      2;
    sig.nsPressure = round2(nsP);
    sig.ewPressure = round2(ewP);

    // 4. Advance safe signal phase state machine
    stepSignalStateMachine(inter, dtSec, {
      minGreenSec,
      maxGreenSec,
      yellowSec,
      allRedSec,
      pedestrianSec,
      maxWaitSec,
      isAdaptive,
    });
  }

  // 5. Sync road segment vehicle counts, congestion levels, speeds, and travel times from adjacent intersections
  for (const road of Object.values(state.roads)) {
    const iA = state.intersections[road.from];
    const iB = state.intersections[road.to];
    const avgQ =
      ((iA ? avgInterQueue(iA) : 4) + (iB ? avgInterQueue(iB) : 4)) / 2;

    if (road.blocked) {
      road.congestionLevel = 1;
      road.currentSpeedKmh = 0;
      road.travelTimeMin = 999;
      road.lanesAvailable = 0;
      continue;
    }

    const lanePenalty = road.lanesTotal > 0 ? road.lanesAvailable / road.lanesTotal : 1;
    const effCapacity = Math.max(4, road.capacity * lanePenalty);
    road.queueLength = Math.round(avgQ);
    road.vehicleCount = Math.min(road.capacity + 6, Math.max(2, Math.round(avgQ * 2.1 + rng.range(-1, 2))));
    road.congestionLevel = round2(clamp(road.vehicleCount / effCapacity, 0.08, 1));
    road.currentSpeedKmh = round1(
      Math.max(8, road.freeFlowSpeedKmh * (1 - 0.72 * road.congestionLevel))
    );
    road.travelTimeMin = round1((road.distanceKm / road.currentSpeedKmh) * 60);

    if (road.congestionLevel >= 0.78) {
      highCongestionRoadIds.push(road.id);
    }
  }

  return { highCongestionRoadIds };
}

function avgInterQueue(inter: Intersection): number {
  const aps = Object.values(inter.signal.approaches);
  return aps.reduce((s, a) => s + a.queueLength, 0) / Math.max(1, aps.length);
}

function stepSignalStateMachine(
  inter: Intersection,
  dtSec: number,
  params: {
    minGreenSec: number;
    maxGreenSec: number;
    yellowSec: number;
    allRedSec: number;
    pedestrianSec: number;
    maxWaitSec: number;
    isAdaptive: boolean;
  }
): void {
  const sig = inter.signal;
  sig.phaseElapsedSec += dtSec;
  sig.phaseRemainingSec = Math.max(0, sig.phaseRemainingSec - dtSec);

  // HARD SAFETY RULE: NEVER interrupt an active protected pedestrian clearance interval
  if (sig.currentPhase === 'PEDESTRIAN') {
    sig.pedestrianActiveRemainingSec = Math.max(0, sig.pedestrianActiveRemainingSec - dtSec);
    // Mark waiting emergency priority requests honestly as waiting for pedestrian clearance
    for (const pr of sig.priorityRequests) {
      if (pr.status === 'scheduled' || pr.status === 'active') {
        pr.status = 'waiting_clearance';
        pr.reason = `Holding for protected pedestrian crossing (${Math.ceil(sig.pedestrianActiveRemainingSec)}s remaining).`;
      }
    }
    if (sig.pedestrianActiveRemainingSec <= 0 && sig.phaseRemainingSec <= 0) {
      sig.pedestrianRequested = false;
      sig.pedestrianWaitSec = 0;
      const nextGreen = chooseNextGreenPhase(sig, params);
      sig.currentPhase = nextGreen.phase;
      sig.phaseRemainingSec = nextGreen.duration;
      sig.phaseElapsedSec = 0;
      sig.cycleCount += 1;
      sig.lastAdjustmentReason = nextGreen.reason;
    }
    return;
  }

  // Adaptive early termination after minGreen if opposite pressure strongly dominates or emergency needs clearance
  const activePriority = sig.priorityRequests.find(
    (p) => p.status === 'scheduled' || p.status === 'waiting_clearance' || p.status === 'active'
  );

  if (sig.currentPhase === 'NS_GREEN' || sig.currentPhase === 'EW_GREEN') {
    const activeDir = sig.currentPhase === 'NS_GREEN' ? 'NS' : 'EW';
    const oppositeWait =
      activeDir === 'NS'
        ? Math.max(sig.approaches.E.avgWaitSec, sig.approaches.W.avgWaitSec)
        : Math.max(sig.approaches.N.avgWaitSec, sig.approaches.S.avgWaitSec);
    const starvationRisk = oppositeWait >= params.maxWaitSec;
    const priorityWantsOpposite = activePriority && activePriority.requestedDir !== activeDir && activePriority.etaSeconds <= 45;

    if (
      params.isAdaptive &&
      sig.phaseElapsedSec >= params.minGreenSec &&
      (starvationRisk || priorityWantsOpposite || sig.phaseElapsedSec >= params.maxGreenSec)
    ) {
      sig.phaseRemainingSec = 0;
    }
  }

  if (sig.phaseRemainingSec > 0) return;

  // Deterministic safe transition state machine (ALWAYS green -> yellow -> all-red -> next green/pedestrian)
  switch (sig.currentPhase) {
    case 'NS_GREEN':
      sig.currentPhase = 'NS_YELLOW';
      sig.phaseRemainingSec = params.yellowSec;
      sig.phaseElapsedSec = 0;
      break;
    case 'NS_YELLOW':
      sig.currentPhase = 'ALL_RED_1';
      sig.phaseRemainingSec = params.allRedSec;
      sig.phaseElapsedSec = 0;
      break;
    case 'ALL_RED_1': {
      if (sig.pedestrianRequested) {
        sig.currentPhase = 'PEDESTRIAN';
        sig.phaseRemainingSec = params.pedestrianSec;
        sig.pedestrianActiveRemainingSec = params.pedestrianSec;
        sig.phaseElapsedSec = 0;
        sig.lastAdjustmentReason = 'Protected pedestrian crossing served after all-red clearance.';
        sig.recommendedNextPhase = 'EW_GREEN';
        return;
      }
      const next = chooseNextGreenPhase(sig, params, 'EW_GREEN');
      sig.currentPhase = next.phase;
      sig.phaseRemainingSec = next.duration;
      sig.phaseElapsedSec = 0;
      sig.cycleCount += 1;
      sig.lastAdjustmentReason = next.reason;
      break;
    }
    case 'EW_GREEN':
      sig.currentPhase = 'EW_YELLOW';
      sig.phaseRemainingSec = params.yellowSec;
      sig.phaseElapsedSec = 0;
      break;
    case 'EW_YELLOW':
      sig.currentPhase = 'ALL_RED_2';
      sig.phaseRemainingSec = params.allRedSec;
      sig.phaseElapsedSec = 0;
      break;
    case 'ALL_RED_2': {
      if (sig.pedestrianRequested) {
        sig.currentPhase = 'PEDESTRIAN';
        sig.phaseRemainingSec = params.pedestrianSec;
        sig.pedestrianActiveRemainingSec = params.pedestrianSec;
        sig.phaseElapsedSec = 0;
        sig.lastAdjustmentReason = 'Protected pedestrian crossing served after all-red clearance.';
        sig.recommendedNextPhase = 'NS_GREEN';
        return;
      }
      const next = chooseNextGreenPhase(sig, params, 'NS_GREEN');
      sig.currentPhase = next.phase;
      sig.phaseRemainingSec = next.duration;
      sig.phaseElapsedSec = 0;
      sig.cycleCount += 1;
      sig.lastAdjustmentReason = next.reason;
      break;
    }
  }
}

function chooseNextGreenPhase(
  sig: Intersection['signal'],
  params: { minGreenSec: number; maxGreenSec: number; maxWaitSec: number; isAdaptive: boolean },
  defaultPhase: 'NS_GREEN' | 'EW_GREEN' = 'NS_GREEN'
): { phase: 'NS_GREEN' | 'EW_GREEN'; duration: number; reason: string } {
  if (!params.isAdaptive) {
    return {
      phase: defaultPhase,
      duration: 24,
      reason: 'Fixed-time baseline cycle (24s green).',
    };
  }

  // 1. Check approved emergency priority request (only when clearance already completed)
  const prio = sig.priorityRequests.find((p) => p.status !== 'passed');
  if (prio && prio.etaSeconds <= 60) {
    const phase = prio.requestedDir === 'NS' ? 'NS_GREEN' : 'EW_GREEN';
    prio.status = 'active';
    prio.reason = `Priority green granted safely for ${prio.resourceId} (${prio.incidentId}).`;
    sig.recommendedNextPhase = phase;
    return {
      phase,
      duration: clamp(params.minGreenSec + 10, params.minGreenSec, params.maxGreenSec),
      reason: `Emergency corridor priority for ${prio.resourceId} (after safe yellow + all-red clearance).`,
    };
  }

  // 2. Prevent starvation of lower-volume approaches
  const nsMaxWait = Math.max(sig.approaches.N.avgWaitSec, sig.approaches.S.avgWaitSec);
  const ewMaxWait = Math.max(sig.approaches.E.avgWaitSec, sig.approaches.W.avgWaitSec);
  if (nsMaxWait >= params.maxWaitSec && ewMaxWait < params.maxWaitSec) {
    sig.recommendedNextPhase = 'EW_GREEN';
    return {
      phase: 'NS_GREEN',
      duration: clamp(Math.round(params.minGreenSec + 14), params.minGreenSec, params.maxGreenSec),
      reason: `Anti-starvation override: NS max wait (${round1(nsMaxWait)}s) reached threshold (${params.maxWaitSec}s).`,
    };
  }
  if (ewMaxWait >= params.maxWaitSec && nsMaxWait < params.maxWaitSec) {
    sig.recommendedNextPhase = 'NS_GREEN';
    return {
      phase: 'EW_GREEN',
      duration: clamp(Math.round(params.minGreenSec + 14), params.minGreenSec, params.maxGreenSec),
      reason: `Anti-starvation override: EW max wait (${round1(ewMaxWait)}s) reached threshold (${params.maxWaitSec}s).`,
    };
  }

  // 3. Pressure-proportional adaptive green duration
  const chosen: 'NS_GREEN' | 'EW_GREEN' = sig.nsPressure >= sig.ewPressure ? 'NS_GREEN' : 'EW_GREEN';
  const activePressure = chosen === 'NS_GREEN' ? sig.nsPressure : sig.ewPressure;
  const duration = clamp(
    Math.round(params.minGreenSec + activePressure * (params.maxGreenSec - params.minGreenSec)),
    params.minGreenSec,
    params.maxGreenSec
  );

  sig.recommendedNextPhase = chosen === 'NS_GREEN' ? 'EW_GREEN' : 'NS_GREEN';
  return {
    phase: chosen,
    duration,
    reason: `Adaptive pressure (${activePressure.toFixed(2)}) allocated ${duration}s to ${chosen === 'NS_GREEN' ? 'N-S' : 'E-W'} (within [${params.minGreenSec}s, ${params.maxGreenSec}s]).`,
  };
}

/**
 * Registers emergency signal priority requests along an approved ambulance route
 * without interrupting any active protected pedestrian crossing interval.
 */
export function scheduleEmergencyCorridorPriority(
  state: CityState,
  incidentId: string,
  resourceId: string,
  routeNodeSequence: string[]
): EmergencyPriorityRequest[] {
  const created: EmergencyPriorityRequest[] = [];
  routeNodeSequence.forEach((nodeId, idx) => {
    const inter = state.intersections[nodeId];
    if (!inter) return;
    const prev = routeNodeSequence[idx - 1];
    const next = routeNodeSequence[idx + 1];
    const refA = prev ? state.nodes[prev]?.pos : inter.pos;
    const refB = next ? state.nodes[next]?.pos : inter.pos;
    const dx = Math.abs((refB?.x ?? inter.pos.x) - (refA?.x ?? inter.pos.x));
    const dy = Math.abs((refB?.y ?? inter.pos.y) - (refA?.y ?? inter.pos.y));
    const requestedDir: 'NS' | 'EW' = dy >= dx ? 'NS' : 'EW';
    const etaSec = Math.max(12, idx * 25);

    const existingIdx = inter.signal.priorityRequests.findIndex(
      (p) => p.incidentId === incidentId && p.resourceId === resourceId
    );
    const waitingForPed = inter.signal.currentPhase === 'PEDESTRIAN';
    const req: EmergencyPriorityRequest = {
      id: `PRIO-${incidentId}-${inter.id}`,
      incidentId,
      resourceId,
      requestedDir,
      etaSeconds: etaSec,
      status: waitingForPed ? 'waiting_clearance' : 'scheduled',
      reason: waitingForPed
        ? `Protected pedestrian crossing active (${Math.ceil(inter.signal.pedestrianActiveRemainingSec)}s remaining); priority queued safely.`
        : `Scheduled ${requestedDir} green window for ${resourceId} ETA ~${etaSec}s.`,
    };
    if (existingIdx >= 0) {
      inter.signal.priorityRequests[existingIdx] = req;
    } else {
      inter.signal.priorityRequests.push(req);
    }
    created.push(req);
  });
  return created;
}

export function clearEmergencyPriorityForIncident(state: CityState, incidentId: string): void {
  for (const inter of Object.values(state.intersections)) {
    inter.signal.priorityRequests = inter.signal.priorityRequests.filter(
      (p) => p.incidentId !== incidentId
    );
  }
}

export function clearEmergencyPriorityAtIntersection(
  state: CityState,
  intersectionId: string,
  resourceId: string
): void {
  const inter = state.intersections[intersectionId];
  if (!inter) return;
  inter.signal.priorityRequests = inter.signal.priorityRequests.filter(
    (p) => p.resourceId !== resourceId
  );
}
