import type {
  CityState,
  Decision,
  OrchestratorEventType,
  SelectedAsset,
  TimelineEvent,
  ZoneId,
} from '../types/city';
import { formatSimTime, round1 } from '../utils/rng';
import {
  applyFleetReallocation,
  computeFleetReallocationRecommendation,
  recalculateDisruptedBusRoutes,
  updateTransitForecasts,
} from './transitEngine';
import {
  computeEmergencyAllocations,
  diffAllocationPlans,
  validateResourceAssignment,
} from './emergencyEngine';
import {
  clearEmergencyPriorityForIncident,
  scheduleEmergencyCorridorPriority,
} from './trafficEngine';
import { evaluateZoneRisks } from './riskEngine';
import { findAlternativeRoutes } from './routingEngine';

let decisionSeq = 100;
let eventSeq = 100;

function nextDecisionId(): string {
  decisionSeq += 1;
  return `DEC-${decisionSeq}`;
}

function nextEventId(): string {
  eventSeq += 1;
  return `EVT-${eventSeq}`;
}

export function appendTimelineEvent(
  state: CityState,
  input: {
    zoneId: ZoneId | 'citywide';
    category: TimelineEvent['category'];
    eventType: string;
    severity: TimelineEvent['severity'];
    message: string;
    assetRef?: SelectedAsset;
  }
): void {
  const evt: TimelineEvent = {
    id: nextEventId(),
    tick: state.tick,
    timestampLabel: formatSimTime(state.simTimeSec),
    ...input,
  };
  state.timeline = [evt, ...state.timeline.slice(0, 149)];
}

/**
 * Loop-suppression guard preventing identical repeated recommendations within a cooldown window.
 */
function canEmitRecommendation(state: CityState, key: string, cooldownTicks = 6): boolean {
  const lastTick = state.lastRecommendationKeyTick[key];
  if (lastTick !== undefined && state.tick - lastTick < cooldownTicks) {
    return false;
  }
  state.lastRecommendationKeyTick[key] = state.tick;
  return true;
}

/**
 * Centralized event-driven orchestrator implementing conflict hierarchy:
 * 1. Hard safety constraints
 * 2. Approved critical emergency response
 * 3. Starvation & excessive waiting prevention
 * 4. Public transport service requirements
 * 5. General traffic efficiency
 * 6. Operating cost
 */
export function dispatchOrchestratorEvent(
  state: CityState,
  eventType: OrchestratorEventType,
  context: {
    zoneId?: ZoneId | 'citywide';
    incidentId?: string;
    roadId?: string;
    resourceId?: string;
    intersectionId?: string;
    message?: string;
  } = {}
): void {
  state.version += 1;

  switch (eventType) {
    case 'DEMAND_SURGE':
    case 'OVERCROWDING_DETECTED': {
      updateTransitForecasts(state);
      const rec = computeFleetReallocationRecommendation(state);
      if (rec && canEmitRecommendation(state, `FLEET-${rec.busId}-${rec.toRouteId}`, 8)) {
        const targetZone = state.routes[rec.toRouteId]?.zones[0] ?? 'north';
        const fromCode = state.routes[rec.fromRouteId]?.code ?? rec.fromRouteId;
        const toCode = state.routes[rec.toRouteId]?.code ?? rec.toRouteId;
        const dec: Decision = {
          id: nextDecisionId(),
          stateVersion: state.version,
          createdAtTick: state.tick,
          timestampLabel: formatSimTime(state.simTimeSec),
          triggerEvent: eventType,
          zoneId: targetZone,
          sourceEngine: state.config.strategyMode === 'integrated' ? 'orchestrator' : 'transit',
          actionType: 'fleet_reallocation',
          targetId: rec.toRouteId,
          recommendedAction: `Reassign Bus ${state.buses[rec.busId]?.label ?? rec.busId} from Route ${fromCode} to Route ${toCode}`,
          inputSummary: {
            demandShortagePax: rec.demandShortage,
            donorSpareCapacityPax: rec.fromSpareCapacity,
            repositioningMin: rec.repositioningMin,
          },
          reasoning: rec.reasoning,
          alternativesConsidered: [
            {
              label: `Keep Bus ${state.buses[rec.busId]?.label ?? rec.busId} on Route ${fromCode}`,
              score: 42,
              etaOrCost: '0 min repo',
              reasonRejected: `Leaves Route ${toCode} overcrowded with ~${rec.demandShortage} unserved demand pressure.`,
            },
          ],
          constraintsChecked: [
            `Donor Route ${fromCode} retains ≥ minimum required buses`,
            'No bus assigned to two routes simultaneously',
            'Vehicle occupancy never exceeds configured capacity',
          ],
          estimatedBenefit: `Estimated waiting-time reduction of ~${rec.estimatedWaitReductionMin} min on Route ${toCode}.`,
          potentialTradeOffs: `Route ${fromCode} operates with 1 fewer bus (${rec.repositioningMin} min repositioning deadhead).`,
          requiresApproval: true,
          status: 'pending_approval',
          payload: {
            busId: rec.busId,
            fromRouteId: rec.fromRouteId,
            toRouteId: rec.toRouteId,
          },
        };
        // Supersede older pending reallocation targeting the same route
        for (const d of state.decisions) {
          if (d.actionType === 'fleet_reallocation' && d.targetId === rec.toRouteId && d.status === 'pending_approval') {
            d.status = 'superseded';
          }
        }
        state.decisions = [dec, ...state.decisions.slice(0, 99)];
        appendTimelineEvent(state, {
          zoneId: targetZone,
          category: 'transit',
          eventType,
          severity: 'warning',
          message:
            context.message ??
            `Overcrowding detected on Route ${toCode}. Recommended moving ${rec.busId} from Route ${fromCode}.`,
          assetRef: { kind: 'zone', id: targetZone },
        });
      }
      break;
    }

    case 'INCIDENT_REPORTED':
    case 'INCIDENT_UPDATED':
    case 'RESOURCE_UNAVAILABLE': {
      const prevPlan: Record<string, string | null> = {};
      for (const d of state.decisions) {
        if (d.actionType === 'emergency_dispatch' && d.status === 'pending_approval' && d.payload?.incidentId) {
          prevPlan[d.payload.incidentId] = d.payload.resourceId ?? null;
          d.status = 'superseded';
        }
      }

      // Compute fresh constrained emergency allocation plan
      const proposals = computeEmergencyAllocations(state);
      const diffs = diffAllocationPlans(prevPlan, proposals);
      if (diffs.length > 0) {
        state.activePlanDiff = diffs;
      }

      // In integrated mode, also assess transit disruption if incident blocks a road node
      if (state.config.strategyMode === 'integrated') {
        recalculateDisruptedBusRoutes(state);
      }

      for (const p of proposals) {
        const inc = state.incidents[p.incidentId];
        if (!inc || inc.status === 'resolved') continue;

        if (!p.recommendedResourceId) {
          inc.status = 'recommendation_pending';
          const dec: Decision = {
            id: nextDecisionId(),
            stateVersion: state.version,
            createdAtTick: state.tick,
            timestampLabel: formatSimTime(state.simTimeSec),
            triggerEvent: eventType,
            zoneId: inc.zoneId,
            sourceEngine: 'emergency',
            actionType: 'incident_escalation',
            targetId: inc.id,
            recommendedAction: `Escalation required: ${inc.id} has no available compatible resource`,
            inputSummary: {
              urgencyScore: inc.urgency.weightedScore,
              severity: inc.severity,
              peopleAffected: inc.peopleAffected,
            },
            reasoning: p.explanation,
            alternativesConsidered: p.alternatives.map((a) => ({
              label: `${a.callsign} (${a.resourceId})`,
              score: 0,
              etaOrCost: Number.isFinite(a.etaMin) ? `${a.etaMin} min` : 'Unavailable',
              reasonRejected: a.reasonRejected,
            })),
            constraintsChecked: [
              'Active emergency commitments are protected from auto-cancellation',
              'No double-booking allowed',
              'Incompatible or unavailable units rejected',
            ],
            estimatedBenefit: 'Preserves operator visibility of unserved critical demand.',
            potentialTradeOffs: 'Incident waits until a compatible resource becomes available or manual override occurs.',
            requiresApproval: false,
            status: 'recommended',
            payload: { incidentId: inc.id },
          };
          state.decisions = [dec, ...state.decisions.slice(0, 99)];
          continue;
        }

        inc.status = 'recommendation_pending';
        const bestRoute = p.routeOptions[0];
        const resObj = state.resources[p.recommendedResourceId];
        const dec: Decision = {
          id: nextDecisionId(),
          stateVersion: state.version,
          createdAtTick: state.tick,
          timestampLabel: formatSimTime(state.simTimeSec),
          triggerEvent: eventType,
          zoneId: inc.zoneId,
          sourceEngine: state.config.strategyMode === 'integrated' ? 'orchestrator' : 'emergency',
          actionType: 'emergency_dispatch',
          targetId: inc.id,
          recommendedAction: `Dispatch ${p.recommendedResourceId} (${resObj?.callsign ?? p.recommendedResourceId}) to ${inc.id}`,
          inputSummary: {
            urgencyScore: inc.urgency.weightedScore,
            severity: inc.severity,
            peopleAffected: inc.peopleAffected,
            etaMin: bestRoute?.travelTimeMin ?? 0,
            distanceKm: bestRoute?.distanceKm ?? 0,
          },
          reasoning: p.explanation,
          alternativesConsidered: [
            ...p.alternatives.map((a) => ({
              label: `${a.callsign} (${a.resourceId})`,
              score: Number.isFinite(a.etaMin) ? Math.max(0, Math.round(100 - a.etaMin * 6)) : 0,
              etaOrCost: Number.isFinite(a.etaMin) ? `${a.etaMin} min ETA` : 'Infeasible',
              reasonRejected: a.reasonRejected,
            })),
            ...p.routeOptions.slice(1).map((r) => ({
              label: r.label,
              score: Math.max(0, Math.round(100 - r.travelTimeMin * 6)),
              etaOrCost: `${r.travelTimeMin} min / ${r.distanceKm} km`,
              reasonRejected: r.reason,
            })),
          ],
          constraintsChecked: [
            'Resource compatibility verified',
            `Capacity satisfied (${resObj?.capacity ?? 0} ≥ ${inc.requiredCapacity})`,
            'No double-booking across incidents',
            `Blocked roads excluded (${bestRoute?.blockedRoadsAvoided.length ?? 0} avoided)`,
            'Human approval required before dispatch & signal priority',
          ],
          estimatedBenefit: `Fastest feasible response ETA of ${bestRoute?.travelTimeMin ?? 0} min across ${bestRoute?.signalizedIntersections.length ?? 0} signalized intersection(s).`,
          potentialTradeOffs:
            state.config.strategyMode === 'integrated'
              ? 'Activating emergency signal priority may briefly extend cross-street vehicle waiting.'
              : 'Signal priority inactive in non-integrated mode.',
          requiresApproval: true,
          status: 'pending_approval',
          payload: {
            incidentId: inc.id,
            resourceId: p.recommendedResourceId,
            routeOption: bestRoute,
          },
        };
        state.decisions = [dec, ...state.decisions.slice(0, 99)];
      }

      appendTimelineEvent(state, {
        zoneId: context.zoneId ?? 'citywide',
        category: 'emergency',
        eventType,
        severity: eventType === 'RESOURCE_UNAVAILABLE' ? 'warning' : 'critical',
        message:
          context.message ??
          (eventType === 'RESOURCE_UNAVAILABLE'
            ? `Resource ${context.resourceId} marked unavailable. Stale recommendations superseded and plan recomputed.`
            : `Emergency allocation recomputed (${proposals.length} incident proposal(s) evaluated).`),
        assetRef: context.incidentId ? { kind: 'incident', id: context.incidentId } : undefined,
      });
      break;
    }

    case 'ROAD_BLOCKED': {
      const road = context.roadId ? state.roads[context.roadId] : undefined;
      if (road) {
        road.blocked = true;
        road.lanesAvailable = 0;
        road.congestionLevel = 1;
        road.currentSpeedKmh = 0;
        road.travelTimeMin = 999;
      }

      // 1. Recalculate affected bus routes
      const detouredRoutes = recalculateDisruptedBusRoutes(state);

      // 2. Reroute any en-route ambulances whose planned route crosses the blocked road
      let reroutedAmbulances = 0;
      for (const res of Object.values(state.resources)) {
        if (res.status === 'en_route' && res.assignedIncidentId) {
          const inc = state.incidents[res.assignedIncidentId];
          if (!inc) continue;
          const remainingSeq = res.routeNodeSequence.slice(res.routeIndex);
          const crossesBlocked =
            road &&
            remainingSeq.some((nid, idx) => {
              const next = remainingSeq[idx + 1];
              if (!next) return false;
              return (
                (nid === road.from && next === road.to) || (nid === road.to && next === road.from)
              );
            });
          if (crossesBlocked) {
            const newRoutes = findAlternativeRoutes(state, res.currentNodeId, inc.nodeId, 3);
            if (newRoutes.length > 0) {
              res.routeNodeSequence = newRoutes[0].nodeSequence;
              res.routeIndex = 0;
              res.progressOnEdge = 0;
              res.etaMin = newRoutes[0].travelTimeMin;
              inc.plannedRoute = newRoutes[0];
              inc.alternativeRoutes = newRoutes.slice(1);
              if (state.config.strategyMode === 'integrated') {
                clearEmergencyPriorityForIncident(state, inc.id);
                scheduleEmergencyCorridorPriority(state, inc.id, res.id, newRoutes[0].nodeSequence);
              }
              reroutedAmbulances += 1;
              const dec: Decision = {
                id: nextDecisionId(),
                stateVersion: state.version,
                createdAtTick: state.tick,
                timestampLabel: formatSimTime(state.simTimeSec),
                triggerEvent: 'ROAD_BLOCKED',
                zoneId: road?.zoneId ?? 'citywide',
                sourceEngine: 'orchestrator',
                actionType: 'route_reroute',
                targetId: res.id,
                recommendedAction: `Rerouted active ambulance ${res.callsign} around blocked ${road?.name ?? context.roadId}`,
                inputSummary: {
                  newEtaMin: newRoutes[0].travelTimeMin,
                  distanceKm: newRoutes[0].distanceKm,
                },
                reasoning: newRoutes[0].reason,
                alternativesConsidered: newRoutes.slice(1).map((r) => ({
                  label: r.label,
                  score: Math.max(0, Math.round(100 - r.travelTimeMin * 6)),
                  etaOrCost: `${r.travelTimeMin} min / ${r.distanceKm} km`,
                  reasonRejected: r.reason,
                })),
                constraintsChecked: ['Blocked road segment excluded', 'Signal priority rescheduled onto detour corridor'],
                estimatedBenefit: `Avoids blockage on ${road?.name ?? context.roadId}; new ETA ${newRoutes[0].travelTimeMin} min.`,
                potentialTradeOffs: 'Detour corridor absorbs redirected emergency & bus traffic.',
                requiresApproval: false,
                status: 'executing',
                payload: { incidentId: inc.id, resourceId: res.id, routeOption: newRoutes[0] },
              };
              state.decisions = [dec, ...state.decisions.slice(0, 99)];
            } else {
              inc.unservedReason = 'Destination became unreachable due to road blockage.';
            }
          }
        }
      }

      // 3. Recompute pending emergency recommendations avoiding the newly blocked road
      const hasPending = Object.values(state.incidents).some(
        (i) => i.status === 'reported' || i.status === 'recommendation_pending'
      );
      if (hasPending) {
        dispatchOrchestratorEvent(state, 'INCIDENT_UPDATED', {
          zoneId: road?.zoneId ?? 'citywide',
          message: `Pending emergency routes updated to bypass blocked ${road?.name ?? context.roadId}.`,
        });
      }

      appendTimelineEvent(state, {
        zoneId: road?.zoneId ?? 'citywide',
        category: 'orchestrator',
        eventType: 'ROAD_BLOCKED',
        severity: 'warning',
        message: `Road blocked: ${road?.name ?? context.roadId}. ${detouredRoutes.length} bus route(s) detoured, ${reroutedAmbulances} active ambulance(s) rerouted.`,
        assetRef: road ? { kind: 'road', id: road.id } : undefined,
      });
      break;
    }

    case 'ROAD_REOPENED': {
      const road = context.roadId ? state.roads[context.roadId] : undefined;
      if (road) {
        road.blocked = false;
        road.lanesAvailable = road.lanesTotal;
        road.blockReason = undefined;
        road.congestionLevel = 0.25;
        road.currentSpeedKmh = round1(road.freeFlowSpeedKmh * 0.8);
        road.travelTimeMin = round1((road.distanceKm / road.currentSpeedKmh) * 60);
      }
      recalculateDisruptedBusRoutes(state);
      appendTimelineEvent(state, {
        zoneId: road?.zoneId ?? 'citywide',
        category: 'traffic',
        eventType: 'ROAD_REOPENED',
        severity: 'resolved',
        message: `Road reopened: ${road?.name ?? context.roadId}. Bus routes and travel times restored.`,
        assetRef: road ? { kind: 'road', id: road.id } : undefined,
      });
      break;
    }

    case 'PEDESTRIAN_REQUEST': {
      const inter = context.intersectionId ? state.intersections[context.intersectionId] : undefined;
      if (inter) {
        inter.signal.pedestrianRequested = true;
        appendTimelineEvent(state, {
          zoneId: inter.zoneId,
          category: 'traffic',
          eventType: 'PEDESTRIAN_REQUEST',
          severity: 'info',
          message: `Protected pedestrian crossing requested at ${inter.name}. Will activate after safe yellow + all-red clearance.`,
          assetRef: { kind: 'intersection', id: inter.id },
        });
      }
      break;
    }

    case 'INCIDENT_RESOLVED': {
      const inc = context.incidentId ? state.incidents[context.incidentId] : undefined;
      if (!inc) break;
      inc.status = 'resolved';
      inc.resolvedAtTick = state.tick;
      if (inc.responseTimeMin === undefined) {
        inc.responseTimeMin = round1(
          Math.max(0.5, ((state.tick - inc.reportedAtTick) * state.config.tickSeconds) / 60)
        );
      }
      // Clear emergency signal priorities for this incident
      clearEmergencyPriorityForIncident(state, inc.id);

      // Release assigned resources
      for (const rid of inc.assignedResourceIds) {
        const res = state.resources[rid];
        if (res && res.assignedIncidentId === inc.id) {
          res.assignedIncidentId = undefined;
          res.status = 'available';
          res.routeNodeSequence = [];
          res.routeIndex = 0;
          res.progressOnEdge = 0;
          res.etaMin = undefined;
        }
      }

      // Mark matching pending decisions as completed/superseded
      for (const d of state.decisions) {
        if (d.payload?.incidentId === inc.id) {
          d.status = d.status === 'executing' || d.status === 'approved' ? 'completed' : 'superseded';
        }
      }

      appendTimelineEvent(state, {
        zoneId: inc.zoneId,
        category: 'emergency',
        eventType: 'INCIDENT_RESOLVED',
        severity: 'resolved',
        message: `Incident ${inc.id} resolved (${inc.title}). Released ${inc.assignedResourceIds.length} resource(s) and cleared signal priority requests.`,
        assetRef: { kind: 'incident', id: inc.id },
      });

      // Recompute plan if other unserved incidents are waiting!
      const waitingIncidents = Object.values(state.incidents).filter(
        (i) => i.status !== 'resolved' && i.assignedResourceIds.length === 0
      );
      if (waitingIncidents.length > 0) {
        dispatchOrchestratorEvent(state, 'INCIDENT_UPDATED', {
          zoneId: 'citywide',
          message: `Resource released; recomputing allocation for ${waitingIncidents.length} remaining incident(s).`,
        });
      }
      break;
    }

    default:
      break;
  }

  evaluateZoneRisks(state);
}

/**
 * Approves a pending decision after verifying freshness (stateVersion / hard invariants).
 */
export function approveDecision(
  state: CityState,
  decisionId: string
): { ok: boolean; error?: string } {
  const dec = state.decisions.find((d) => d.id === decisionId);
  if (!dec) return { ok: false, error: 'Decision record not found.' };
  if (dec.status === 'superseded') {
    return {
      ok: false,
      error: 'This recommendation was superseded by newer city state changes. Please approve the latest plan.',
    };
  }
  if (dec.status !== 'pending_approval' && dec.status !== 'recommended') {
    return { ok: false, error: `Decision is already ${dec.status}.` };
  }

  if (dec.actionType === 'fleet_reallocation' && dec.payload?.busId && dec.payload?.toRouteId) {
    const repoMin = Number(dec.inputSummary.repositioningMin ?? 5);
    const applied = applyFleetReallocation(state, dec.payload.busId, dec.payload.toRouteId, repoMin);
    if (!applied) {
      dec.status = 'superseded';
      return {
        ok: false,
        error: 'Fleet reallocation rejected by hard constraint (bus unavailable or donor below minimum service floor).',
      };
    }
    dec.status = 'executing';
    appendTimelineEvent(state, {
      zoneId: dec.zoneId,
      category: 'operator',
      eventType: 'OPERATOR_APPROVED_FLEET',
      severity: 'info',
      message: `Approved fleet reallocation: ${dec.recommendedAction}.`,
    });
    state.version += 1;
    evaluateZoneRisks(state);
    return { ok: true };
  }

  if (dec.actionType === 'emergency_dispatch' && dec.payload?.incidentId && dec.payload?.resourceId) {
    const check = validateResourceAssignment(state, dec.payload.incidentId, dec.payload.resourceId);
    if (!check.valid) {
      dec.status = 'superseded';
      return {
        ok: false,
        error: `Stale recommendation rejected: ${check.reason}`,
      };
    }

    const inc = state.incidents[dec.payload.incidentId];
    const res = state.resources[dec.payload.resourceId];
    const route = check.routes[0];

    inc.status = 'dispatched';
    inc.dispatchedAtTick = state.tick;
    inc.assignedResourceIds = [res.id];
    inc.plannedRoute = route;
    inc.alternativeRoutes = check.routes.slice(1);
    inc.unservedReason = undefined;

    res.status = 'en_route';
    res.assignedIncidentId = inc.id;
    res.routeNodeSequence = route.nodeSequence;
    res.routeIndex = 0;
    res.progressOnEdge = 0;
    res.etaMin = route.travelTimeMin;

    dec.status = 'executing';

    // Schedule emergency priority corridor ONLY in integrated mode
    let prioNote = '';
    if (state.config.strategyMode === 'integrated') {
      const prios = scheduleEmergencyCorridorPriority(state, inc.id, res.id, route.nodeSequence);
      const waitingPed = prios.filter((p) => p.status === 'waiting_clearance').length;
      prioNote =
        waitingPed > 0
          ? ` Priority scheduled at ${prios.length} intersection(s) (${waitingPed} waiting for pedestrian clearance).`
          : ` Priority corridor scheduled across ${prios.length} intersection(s).`;
    }

    appendTimelineEvent(state, {
      zoneId: inc.zoneId,
      category: 'operator',
      eventType: 'EMERGENCY_DISPATCH_APPROVED',
      severity: 'info',
      message: `Operator approved dispatch: ${res.callsign} → ${inc.id} (ETA ${route.travelTimeMin} min).${prioNote}`,
      assetRef: { kind: 'incident', id: inc.id },
    });

    state.version += 1;
    evaluateZoneRisks(state);
    return { ok: true };
  }

  dec.status = 'approved';
  state.version += 1;
  return { ok: true };
}

export function rejectDecision(state: CityState, decisionId: string, reason?: string): void {
  const dec = state.decisions.find((d) => d.id === decisionId);
  if (!dec) return;
  dec.status = 'rejected';
  if (reason) dec.overrideReason = reason;
  appendTimelineEvent(state, {
    zoneId: dec.zoneId,
    category: 'operator',
    eventType: 'DECISION_REJECTED',
    severity: 'warning',
    message: `Operator rejected decision ${dec.id}${reason ? `: ${reason}` : '.'}`,
  });
  state.version += 1;
}

export function manualOverrideDispatch(
  state: CityState,
  incidentId: string,
  resourceId: string,
  reason: string
): { ok: boolean; error?: string } {
  const check = validateResourceAssignment(state, incidentId, resourceId);
  if (!check.valid) return { ok: false, error: check.reason };

  const inc = state.incidents[incidentId];
  const res = state.resources[resourceId];
  const route = check.routes[0];

  // Supersede previous pending decision for this incident
  for (const d of state.decisions) {
    if (d.payload?.incidentId === incidentId && d.status === 'pending_approval') {
      d.status = 'superseded';
      d.overrideReason = `Overridden manually: ${reason}`;
    }
  }

  inc.status = 'dispatched';
  inc.dispatchedAtTick = state.tick;
  inc.assignedResourceIds = [res.id];
  inc.plannedRoute = route;
  inc.alternativeRoutes = check.routes.slice(1);
  inc.unservedReason = undefined;

  res.status = 'en_route';
  res.assignedIncidentId = inc.id;
  res.routeNodeSequence = route.nodeSequence;
  res.routeIndex = 0;
  res.progressOnEdge = 0;
  res.etaMin = route.travelTimeMin;

  if (state.config.strategyMode === 'integrated') {
    scheduleEmergencyCorridorPriority(state, inc.id, res.id, route.nodeSequence);
  }

  const dec: Decision = {
    id: nextDecisionId(),
    stateVersion: state.version,
    createdAtTick: state.tick,
    timestampLabel: formatSimTime(state.simTimeSec),
    triggerEvent: 'MANUAL_OVERRIDE',
    zoneId: inc.zoneId,
    sourceEngine: 'orchestrator',
    actionType: 'emergency_dispatch',
    targetId: inc.id,
    recommendedAction: `Manual override dispatch: ${res.callsign} → ${inc.id}`,
    inputSummary: { etaMin: route.travelTimeMin, distanceKm: route.distanceKm },
    reasoning: `Operator manually assigned ${res.callsign} to ${inc.id}. Reason: ${reason}`,
    alternativesConsidered: [],
    constraintsChecked: ['Compatibility verified', 'No double-booking', 'Unblocked route confirmed'],
    estimatedBenefit: `Dispatched with ETA ${route.travelTimeMin} min.`,
    potentialTradeOffs: 'Manual override bypasses automated lowest-ETA ranking.',
    requiresApproval: false,
    status: 'executing',
    overrideReason: reason,
    payload: { incidentId: inc.id, resourceId: res.id, routeOption: route },
  };
  state.decisions = [dec, ...state.decisions.slice(0, 99)];

  appendTimelineEvent(state, {
    zoneId: inc.zoneId,
    category: 'operator',
    eventType: 'MANUAL_OVERRIDE',
    severity: 'warning',
    message: `Manual override: ${res.callsign} dispatched to ${inc.id} (${reason}).`,
    assetRef: { kind: 'incident', id: inc.id },
  });

  state.version += 1;
  evaluateZoneRisks(state);
  return { ok: true };
}
