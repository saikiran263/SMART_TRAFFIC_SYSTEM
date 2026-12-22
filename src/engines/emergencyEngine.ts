import type {
  CityState,
  EmergencyResource,
  EmergencyResourceType,
  Incident,
  IncidentType,
  RouteOption,
  UrgencyBreakdown,
  UrgencyWeights,
  ZoneId,
} from '../types/city';
import { clamp, formatSimTime, round1 } from '../utils/rng';
import { findAlternativeRoutes } from './routingEngine';

export interface AllocationProposal {
  incidentId: string;
  recommendedResourceId: string | null;
  routeOptions: RouteOption[];
  alternatives: Array<{
    resourceId: string;
    callsign: string;
    etaMin: number;
    feasible: boolean;
    reasonRejected: string;
  }>;
  unservedReason?: string;
  explanation: string;
}

/**
 * Explainable prototype operational urgency scoring model (NOT clinically validated triage).
 * Urgency = 100 * (wSev * severity + wEsc * escalation + wPeople * people + wWait * wait)
 */
export function computeUrgencyBreakdown(
  severity: number,
  escalationRisk: number,
  peopleAffected: number,
  waitedMin: number,
  weights: UrgencyWeights
): UrgencyBreakdown {
  const severityFactor = clamp(severity / 5, 0, 1);
  const escalationFactor = clamp(escalationRisk, 0, 1);
  const peopleAffectedFactor = clamp(Math.log1p(Math.max(0, peopleAffected)) / Math.log1p(15), 0, 1);
  const waitingFactor = clamp(waitedMin / 15, 0, 1);

  const wSum = weights.severity + weights.escalationRisk + weights.peopleAffected + weights.waitingFactor;
  const norm = wSum > 0 ? wSum : 1;

  const weightedScore =
    100 *
    ((weights.severity * severityFactor +
      weights.escalationRisk * escalationFactor +
      weights.peopleAffected * peopleAffectedFactor +
      weights.waitingFactor * waitingFactor) /
      norm);

  return {
    severityFactor: Number(severityFactor.toFixed(2)),
    escalationFactor: Number(escalationFactor.toFixed(2)),
    peopleAffectedFactor: Number(peopleAffectedFactor.toFixed(2)),
    waitingFactor: Number(waitingFactor.toFixed(2)),
    weightedScore: round1(clamp(weightedScore, 0, 100)),
  };
}

export function recalculateAllIncidentUrgencies(state: CityState): void {
  for (const inc of Object.values(state.incidents)) {
    if (inc.status === 'resolved') continue;
    const waitedMin = Math.max(0, ((state.tick - inc.reportedAtTick) * state.config.tickSeconds) / 60);
    inc.urgency = computeUrgencyBreakdown(
      inc.severity,
      inc.escalationRisk,
      inc.peopleAffected,
      waitedMin,
      state.config.urgencyWeights
    );
  }
}

export function createIncidentRecord(
  state: CityState,
  input: {
    title: string;
    type: IncidentType;
    nodeId: string;
    zoneId: ZoneId;
    severity: number;
    escalationRisk: number;
    peopleAffected: number;
    requiredResourceType: EmergencyResourceType;
    requiredCapacity: number;
    requiredResourceCount?: number;
  }
): Incident {
  const existingCount = Object.keys(state.incidents).length;
  const id = `INC-${String(existingCount + 1).padStart(2, '0')}`;
  const node = state.nodes[input.nodeId];
  const urgency = computeUrgencyBreakdown(
    input.severity,
    input.escalationRisk,
    input.peopleAffected,
    0,
    state.config.urgencyWeights
  );

  return {
    id,
    title: input.title,
    type: input.type,
    nodeId: input.nodeId,
    zoneId: input.zoneId,
    geo: node ? { ...node.geo } : { ...state.config.centerGeo },
    pos: node ? { ...node.pos } : { x: 500, y: 320 },
    reportedAtTick: state.tick,
    reportedTimeLabel: formatSimTime(state.simTimeSec),
    severity: clamp(Math.round(input.severity), 1, 5),
    escalationRisk: clamp(input.escalationRisk, 0, 1),
    peopleAffected: Math.max(1, Math.round(input.peopleAffected)),
    requiredResourceType: input.requiredResourceType,
    requiredResourceCount: input.requiredResourceCount ?? 1,
    requiredCapacity: Math.max(1, Math.round(input.requiredCapacity)),
    status: 'reported',
    assignedResourceIds: [],
    urgency,
    dataSource: 'MANUAL',
  };
}

/**
 * Priority-aware constrained resource matching.
 * Hard rules:
 * - Never double-book a resource across two incidents.
 * - Never assign an unavailable or incompatible resource.
 * - Never automatically reassign or cancel an active dispatched response.
 * - Explicitly report incidents that cannot currently be served.
 */
export function computeEmergencyAllocations(state: CityState): AllocationProposal[] {
  recalculateAllIncidentUrgencies(state);

  const openIncidents = Object.values(state.incidents)
    .filter((i) => i.status !== 'resolved')
    .sort((a, b) => b.urgency.weightedScore - a.urgency.weightedScore);

  const reservedInPlan = new Set<string>();
  const proposals: AllocationProposal[] = [];

  for (const inc of openIncidents) {
    // Already actively dispatched or on scene — protect active commitment
    if (
      (inc.status === 'approved' || inc.status === 'dispatched' || inc.status === 'on_scene') &&
      inc.assignedResourceIds.length > 0
    ) {
      for (const rid of inc.assignedResourceIds) {
        reservedInPlan.add(rid);
      }
      continue;
    }

    const candidates = Object.values(state.resources).map((res) =>
      evaluateResourceCandidate(state, inc, res, reservedInPlan)
    );

    const feasible = candidates
      .filter((c) => c.feasible)
      .sort((a, b) => a.etaMin - b.etaMin);

    if (feasible.length === 0) {
      const reasons = candidates.map((c) => `${c.callsign}: ${c.reasonRejected}`).slice(0, 3).join('; ');
      inc.unservedReason = `No feasible ${inc.requiredResourceType} currently available (${reasons}).`;
      proposals.push({
        incidentId: inc.id,
        recommendedResourceId: null,
        routeOptions: [],
        alternatives: candidates.map((c) => ({
          resourceId: c.resource.id,
          callsign: c.callsign,
          etaMin: c.etaMin,
          feasible: false,
          reasonRejected: c.reasonRejected,
        })),
        unservedReason: inc.unservedReason,
        explanation: `Incident ${inc.id} (${inc.title}, urgency ${inc.urgency.weightedScore}) cannot currently be served. All resources are either committed, unavailable, incompatible, lack required capacity (${inc.requiredCapacity}), or have no unblocked route.`,
      });
      continue;
    }

    const winner = feasible[0];
    reservedInPlan.add(winner.resource.id);
    inc.unservedReason = undefined;
    inc.plannedRoute = winner.routes[0];
    inc.alternativeRoutes = winner.routes.slice(1);

    const alternatives = candidates
      .filter((c) => c.resource.id !== winner.resource.id)
      .map((c) => ({
        resourceId: c.resource.id,
        callsign: c.callsign,
        etaMin: c.etaMin,
        feasible: c.feasible,
        reasonRejected: c.feasible
          ? `Longer traffic-aware ETA (${c.etaMin} min vs ${winner.etaMin} min for ${winner.callsign}).`
          : c.reasonRejected,
      }));

    proposals.push({
      incidentId: inc.id,
      recommendedResourceId: winner.resource.id,
      routeOptions: winner.routes,
      alternatives,
      explanation: `Recommend ${winner.resource.id} (${winner.callsign}) for ${inc.id} (${inc.title}, urgency ${inc.urgency.weightedScore}) because it is available, compatible (${winner.resource.type}), meets capacity (${winner.resource.capacity} ≥ ${inc.requiredCapacity}), and has the lowest traffic-aware ETA (${winner.etaMin} min over ${winner.routes[0].distanceKm} km).`,
    });
  }

  return proposals;
}

function evaluateResourceCandidate(
  state: CityState,
  inc: Incident,
  res: EmergencyResource,
  reservedInPlan: Set<string>
): {
  resource: EmergencyResource;
  callsign: string;
  feasible: boolean;
  etaMin: number;
  routes: RouteOption[];
  reasonRejected: string;
} {
  if (!res.available || res.status === 'unavailable') {
    return {
      resource: res,
      callsign: res.callsign,
      feasible: false,
      etaMin: Infinity,
      routes: [],
      reasonRejected: res.unavailableReason ?? 'Marked unavailable',
    };
  }
  if (res.status !== 'available') {
    return {
      resource: res,
      callsign: res.callsign,
      feasible: false,
      etaMin: Infinity,
      routes: [],
      reasonRejected: `Already committed (${res.assignedIncidentId ?? res.status})`,
    };
  }
  if (reservedInPlan.has(res.id)) {
    return {
      resource: res,
      callsign: res.callsign,
      feasible: false,
      etaMin: Infinity,
      routes: [],
      reasonRejected: 'Assigned to higher-urgency incident in current plan',
    };
  }
  if (res.type !== inc.requiredResourceType) {
    return {
      resource: res,
      callsign: res.callsign,
      feasible: false,
      etaMin: Infinity,
      routes: [],
      reasonRejected: `Incompatible type (${res.type} ≠ ${inc.requiredResourceType})`,
    };
  }
  if (res.capacity < inc.requiredCapacity) {
    return {
      resource: res,
      callsign: res.callsign,
      feasible: false,
      etaMin: Infinity,
      routes: [],
      reasonRejected: `Insufficient capacity (${res.capacity} < ${inc.requiredCapacity})`,
    };
  }

  const routes = findAlternativeRoutes(state, res.currentNodeId, inc.nodeId, 3);
  if (routes.length === 0) {
    return {
      resource: res,
      callsign: res.callsign,
      feasible: false,
      etaMin: Infinity,
      routes: [],
      reasonRejected: 'No unblocked route to incident',
    };
  }

  return {
    resource: res,
    callsign: res.callsign,
    feasible: true,
    etaMin: routes[0].travelTimeMin,
    routes,
    reasonRejected: '',
  };
}

/**
 * Checks whether a single emergency resource can be safely assigned to an incident.
 * Used by both manual override and automated proposal approval to enforce hard invariants.
 */
export function validateResourceAssignment(
  state: CityState,
  incidentId: string,
  resourceId: string
): { valid: boolean; reason?: string; routes: RouteOption[] } {
  const inc = state.incidents[incidentId];
  const res = state.resources[resourceId];
  if (!inc || inc.status === 'resolved') {
    return { valid: false, reason: 'Incident does not exist or is already resolved.', routes: [] };
  }
  if (!res) {
    return { valid: false, reason: 'Selected resource does not exist.', routes: [] };
  }
  if (!res.available || res.status === 'unavailable') {
    return { valid: false, reason: `${res.callsign} is unavailable.`, routes: [] };
  }
  if (res.assignedIncidentId && res.assignedIncidentId !== incidentId) {
    return {
      valid: false,
      reason: `${res.callsign} is already assigned to ${res.assignedIncidentId} (double-booking prohibited).`,
      routes: [],
    };
  }
  if (res.type !== inc.requiredResourceType) {
    return {
      valid: false,
      reason: `${res.callsign} type (${res.type}) does not match required (${inc.requiredResourceType}).`,
      routes: [],
    };
  }
  if (res.capacity < inc.requiredCapacity) {
    return {
      valid: false,
      reason: `${res.callsign} capacity (${res.capacity}) is below required (${inc.requiredCapacity}).`,
      routes: [],
    };
  }
  const routes = findAlternativeRoutes(state, res.currentNodeId, inc.nodeId, 3);
  if (routes.length === 0) {
    return { valid: false, reason: 'No unblocked route exists from resource to incident.', routes: [] };
  }
  return { valid: true, routes };
}

/**
 * Moves dispatched ambulances along their planned routes and reports intersections passed.
 */
export function stepEmergencyMovement(state: CityState): {
  arrivedIncidentIds: string[];
  passedIntersections: Array<{ resourceId: string; intersectionId: string }>;
} {
  const dtSec = state.config.tickSeconds;
  const arrivedIncidentIds: string[] = [];
  const passedIntersections: Array<{ resourceId: string; intersectionId: string }> = [];

  for (const res of Object.values(state.resources)) {
    if (res.status !== 'en_route' && res.status !== 'returning') continue;
    const seq = res.routeNodeSequence;
    if (seq.length < 2 || res.routeIndex >= seq.length - 1) {
      if (res.status === 'en_route' && res.assignedIncidentId) {
        res.status = 'on_scene';
        const inc = state.incidents[res.assignedIncidentId];
        if (inc && inc.status !== 'resolved') {
          inc.status = 'on_scene';
          inc.responseTimeMin = round1(
            Math.max(0.5, ((state.tick - inc.reportedAtTick) * state.config.tickSeconds) / 60)
          );
          arrivedIncidentIds.push(inc.id);
        }
      } else if (res.status === 'returning') {
        res.status = 'available';
        res.routeNodeSequence = [];
        res.routeIndex = 0;
        res.etaMin = undefined;
      }
      continue;
    }

    const fromId = seq[res.routeIndex];
    const toId = seq[res.routeIndex + 1];
    const a = state.nodes[fromId]?.pos ?? res.pos;
    const b = state.nodes[toId]?.pos ?? a;

    // Ambulances travel faster than general traffic when corridor priority is active
    const stepProgress = 0.24 * (dtSec / 5);
    res.progressOnEdge += stepProgress;

    if (res.progressOnEdge >= 1) {
      res.progressOnEdge = 0;
      res.routeIndex += 1;
      res.currentNodeId = toId;
      res.pos = { ...b };
      if (state.intersections[toId]) {
        passedIntersections.push({ resourceId: res.id, intersectionId: toId });
      }
      const remainingHops = Math.max(0, seq.length - 1 - res.routeIndex);
      res.etaMin = round1(remainingHops * 1.1);

      if (res.routeIndex >= seq.length - 1) {
        if (res.status === 'en_route' && res.assignedIncidentId) {
          res.status = 'on_scene';
          res.etaMin = 0;
          const inc = state.incidents[res.assignedIncidentId];
          if (inc && inc.status !== 'resolved') {
            inc.status = 'on_scene';
            inc.responseTimeMin = round1(
              Math.max(0.5, ((state.tick - inc.reportedAtTick) * state.config.tickSeconds) / 60)
            );
            arrivedIncidentIds.push(inc.id);
          }
        } else if (res.status === 'returning') {
          res.status = 'available';
          res.assignedIncidentId = undefined;
          res.routeNodeSequence = [];
          res.routeIndex = 0;
          res.etaMin = undefined;
        }
      }
    } else {
      res.pos = {
        x: a.x + (b.x - a.x) * res.progressOnEdge,
        y: a.y + (b.y - a.y) * res.progressOnEdge,
      };
    }
  }

  return { arrivedIncidentIds, passedIntersections };
}

export function diffAllocationPlans(
  prevAssignments: Record<string, string | null>,
  newProposals: AllocationProposal[]
): string[] {
  const diffs: string[] = [];
  for (const p of newProposals) {
    const prev = prevAssignments[p.incidentId];
    if (prev !== p.recommendedResourceId) {
      if (!prev && p.recommendedResourceId) {
        diffs.push(`${p.incidentId}: newly assigned → ${p.recommendedResourceId}`);
      } else if (prev && !p.recommendedResourceId) {
        diffs.push(`${p.incidentId}: ${prev} dropped → now UNSERVED`);
      } else if (prev && p.recommendedResourceId) {
        diffs.push(`${p.incidentId}: reassigned ${prev} → ${p.recommendedResourceId}`);
      }
    }
  }
  return diffs;
}
