import type { AlertLevel, CityState, Intersection, Zone, ZoneId } from '../types/city';
import { clamp, round1, round2 } from '../utils/rng';

/**
 * Computes normalized junction-level risk scores using the V2 formula:
 *
 * Junction Risk = 100 * (
 *   0.30 * trafficCongestion +
 *   0.20 * queuePressure +
 *   0.15 * passengerOvercrowding +
 *   0.25 * emergencyUrgency +
 *   0.10 * roadDisruption
 * )
 *
 * Also updates the four backing operational zone aggregates so all existing
 * analytics, tests, and cross-engine invariants stay 100% consistent.
 * Critical incidents independently trigger a red alert regardless of weighted average.
 * Hysteresis prevents rapid alert flickering near threshold boundaries.
 */
export function computeJunctionRisk(
  inter: Intersection,
  state: CityState
): NonNullable<Intersection['risk']> {
  const { riskThresholds } = state.config;
  const connectedRoads = Object.values(state.roads).filter(
    (r) => r.from === inter.id || r.to === inter.id
  );
  const nearbyStops = Object.values(state.busStops).filter((s) => s.nodeId === inter.id);
  const activeIncidents = Object.values(state.incidents).filter(
    (inc) => inc.nodeId === inter.id && inc.status !== 'resolved'
  );

  // 1. Traffic congestion (0..1)
  const congestion =
    connectedRoads.length > 0
      ? clamp(
          connectedRoads.reduce((sum, r) => sum + (r.blocked ? 1 : r.congestionLevel), 0) /
            connectedRoads.length,
          0,
          1
        )
      : 0;

  // 2. Queue pressure (0..1) across the 4 approaches
  const approaches = Object.values(inter.signal.approaches);
  const avgQueue =
    approaches.length > 0
      ? approaches.reduce((sum, a) => sum + a.queueLength, 0) / approaches.length
      : 0;
  const maxApproachWait =
    approaches.length > 0 ? Math.max(...approaches.map((a) => a.avgWaitSec)) : 0;
  const queuePressure = clamp((avgQueue / 18) * 0.65 + (maxApproachWait / 75) * 0.35, 0, 1);

  // 3. Passenger overcrowding (0..1)
  const overcrowding =
    nearbyStops.length > 0
      ? clamp(
          nearbyStops.reduce(
            (sum, s) => sum + (s.overcrowded ? 0.7 : 0) + clamp(s.waitingPassengers / 40, 0, 1) * 0.3,
            0
          ) / nearbyStops.length,
          0,
          1
        )
      : 0;

  // 4. Emergency urgency (0..1)
  const emergencyUrgency =
    activeIncidents.length > 0
      ? clamp(Math.max(...activeIncidents.map((i) => i.urgency.weightedScore / 100)), 0, 1)
      : 0;

  // 5. Road disruption (0..1)
  const blockedCount = connectedRoads.filter((r) => r.blocked).length;
  const reducedCount = connectedRoads.filter((r) => !r.blocked && r.lanesAvailable < r.lanesTotal).length;
  const roadDisruption =
    connectedRoads.length > 0
      ? clamp((blockedCount * 1.0 + reducedCount * 0.45) / Math.max(1, connectedRoads.length * 0.5), 0, 1)
      : 0;

  const weighted =
    100 *
    (0.3 * congestion +
      0.2 * queuePressure +
      0.15 * overcrowding +
      0.25 * emergencyUrgency +
      0.1 * roadDisruption);

  const criticalInc = activeIncidents.find((i) => i.severity >= 5 || i.urgency.weightedScore >= 78);
  const criticalIncidentOverride = Boolean(criticalInc);

  const score = criticalIncidentOverride
    ? Math.max(round1(weighted), riskThresholds.critical + 5)
    : round1(clamp(weighted, 0, 100));

  const prevScore = inter.risk?.score;
  const trend: 'rising' | 'stable' | 'falling' =
    prevScore === undefined || Math.abs(score - prevScore) < 1.2
      ? 'stable'
      : score > prevScore
        ? 'rising'
        : 'falling';

  const factors = [
    { name: 'Emergency urgency', val: 0.25 * emergencyUrgency },
    { name: 'Traffic congestion', val: 0.3 * congestion },
    { name: 'Queue pressure', val: 0.2 * queuePressure },
    { name: 'Passenger overcrowding', val: 0.15 * overcrowding },
    { name: 'Road disruption', val: 0.1 * roadDisruption },
  ].sort((a, b) => b.val - a.val);

  const rawLevel = scoreToLevel(score, riskThresholds.warning, riskThresholds.high, riskThresholds.critical);
  const prevLevel = inter.risk?.alertLevel ?? 'normal';
  let alertLevel: AlertLevel = rawLevel;
  if (criticalIncidentOverride) {
    alertLevel = 'critical';
  } else if (levelRank(rawLevel) < levelRank(prevLevel)) {
    const buffered = scoreToLevel(
      score + 4,
      riskThresholds.warning,
      riskThresholds.high,
      riskThresholds.critical
    );
    if (levelRank(buffered) >= levelRank(prevLevel)) {
      alertLevel = prevLevel;
    }
  }

  return {
    score,
    alertLevel,
    congestion: round2(congestion),
    queuePressure: round2(queuePressure),
    overcrowding: round2(overcrowding),
    emergencyUrgency: round2(emergencyUrgency),
    roadDisruption: round2(roadDisruption),
    criticalIncidentOverride,
    primaryFactor: criticalInc
      ? `Critical incident ${criticalInc.id}`
      : factors[0].val > 0.02
        ? factors[0].name
        : 'Balanced flow',
    trend,
    previousScore: prevScore,
    lastUpdatedLabel: state.metrics?.timeLabel ?? '06:00:00',
    acknowledged: inter.risk?.acknowledged ?? false,
  };
}

export function evaluateZoneRisks(state: CityState): void {
  const { riskWeights, riskThresholds } = state.config;

  // Evaluate every monitored junction hub first
  for (const inter of Object.values(state.intersections)) {
    inter.risk = computeJunctionRisk(inter, state);
  }

  const totalW =
    riskWeights.congestion +
    riskWeights.overcrowding +
    riskWeights.emergencyUrgency +
    riskWeights.resourceShortage +
    riskWeights.roadDisruption;
  const norm = totalW > 0 ? totalW : 1;

  const zoneIds: ZoneId[] = ['north', 'east', 'south', 'west'];

  for (const zoneId of zoneIds) {
    const zone = state.zones[zoneId];
    const zoneRoads = zone.roadIds.map((id) => state.roads[id]).filter(Boolean);
    const zoneStops = zone.busStopIds.map((id) => state.busStops[id]).filter(Boolean);
    const zoneIncidents = Object.values(state.incidents).filter(
      (inc) => inc.zoneId === zoneId && inc.status !== 'resolved'
    );
    const zoneResources = Object.values(state.resources).filter((r) => r.zoneId === zoneId);
    const availableCityResources = Object.values(state.resources).filter(
      (r) => r.available && r.status === 'available'
    );

    zone.incidentIds = zoneIncidents.map((i) => i.id);
    zone.resourceIds = zoneResources.map((r) => r.id);

    const avgCongestion =
      zoneRoads.length > 0
        ? zoneRoads.reduce((sum, r) => sum + (r.blocked ? 1 : r.congestionLevel), 0) / zoneRoads.length
        : 0;
    const congestion = clamp(avgCongestion, 0, 1);

    const overcrowdedFraction =
      zoneStops.length > 0 ? zoneStops.filter((s) => s.overcrowded).length / zoneStops.length : 0;
    const avgWaitFactor =
      zoneStops.length > 0
        ? clamp(zoneStops.reduce((sum, s) => sum + s.avgWaitMin, 0) / zoneStops.length / 15, 0, 1)
        : 0;
    const overcrowding = clamp(overcrowdedFraction * 0.65 + avgWaitFactor * 0.35, 0, 1);

    const maxIncidentUrgency =
      zoneIncidents.length > 0
        ? Math.max(...zoneIncidents.map((i) => i.urgency.weightedScore / 100))
        : 0;
    const emergencyUrgency = clamp(maxIncidentUrgency, 0, 1);

    const localAvail = zoneResources.filter((r) => r.available && r.status === 'available').length;
    const unservedCount = zoneIncidents.filter(
      (i) => i.assignedResourceIds.length < i.requiredResourceCount
    ).length;
    let resourceShortage = 0;
    if (zoneIncidents.length > 0) {
      resourceShortage = clamp(
        unservedCount > 0
          ? 0.75 + Math.min(0.25, unservedCount * 0.12)
          : availableCityResources.length === 0
            ? 0.9
            : localAvail === 0
              ? 0.45
              : 0.1,
        0,
        1
      );
    } else if (localAvail === 0 && zoneResources.length > 0) {
      resourceShortage = 0.35;
    }

    const blockedCount = zoneRoads.filter((r) => r.blocked).length;
    const reducedLaneCount = zoneRoads.filter((r) => !r.blocked && r.lanesAvailable < r.lanesTotal).length;
    const roadDisruption =
      zoneRoads.length > 0
        ? clamp((blockedCount * 1.4 + reducedLaneCount * 0.5) / Math.max(2, zoneRoads.length * 0.5), 0, 1)
        : 0;

    const weightedScore =
      100 *
      ((riskWeights.congestion * congestion +
        riskWeights.overcrowding * overcrowding +
        riskWeights.emergencyUrgency * emergencyUrgency +
        riskWeights.resourceShortage * resourceShortage +
        riskWeights.roadDisruption * roadDisruption) /
        norm);

    const criticalInc = zoneIncidents.find((i) => i.severity >= 5 || i.urgency.weightedScore >= 78);
    const criticalIncidentOverride = Boolean(criticalInc);

    const finalScore = criticalIncidentOverride
      ? Math.max(round1(weightedScore), riskThresholds.critical + 5)
      : round1(clamp(weightedScore, 0, 100));

    zone.riskBreakdown = {
      congestion: round2(congestion),
      overcrowding: round2(overcrowding),
      emergencyUrgency: round2(emergencyUrgency),
      resourceShortage: round2(resourceShortage),
      roadDisruption: round2(roadDisruption),
      weightedScore: round1(clamp(weightedScore, 0, 100)),
      criticalIncidentOverride,
      overrideReason: criticalInc
        ? `Critical incident ${criticalInc.id} (${criticalInc.title}, severity ${criticalInc.severity}/5) forces red alert independently of weighted average.`
        : undefined,
    };

    const rawLevel = scoreToLevel(finalScore, riskThresholds.warning, riskThresholds.high, riskThresholds.critical);
    const prevLevel = zone.alertLevel;

    if (criticalIncidentOverride) {
      zone.alertLevel = 'critical';
      zone.consecutiveAlertTicks += 1;
    } else if (levelRank(rawLevel) > levelRank(prevLevel)) {
      zone.consecutiveAlertTicks += 1;
      if (zone.consecutiveAlertTicks >= 1 || rawLevel === 'critical') {
        zone.alertLevel = rawLevel;
      }
    } else if (levelRank(rawLevel) < levelRank(prevLevel)) {
      const dropBuffer = 4;
      const bufferedLevel = scoreToLevel(
        finalScore + dropBuffer,
        riskThresholds.warning,
        riskThresholds.high,
        riskThresholds.critical
      );
      if (levelRank(bufferedLevel) < levelRank(prevLevel)) {
        zone.alertLevel = rawLevel;
        zone.consecutiveAlertTicks = 0;
        if (rawLevel === 'normal') {
          zone.acknowledged = false;
        }
      }
    } else {
      zone.consecutiveAlertTicks = Math.max(zone.consecutiveAlertTicks, rawLevel === 'normal' ? 0 : 1);
    }

    zone.riskScore = finalScore;
  }
}

function scoreToLevel(score: number, warning: number, high: number, critical: number): AlertLevel {
  if (score >= critical) return 'critical';
  if (score >= high) return 'high';
  if (score >= warning) return 'warning';
  return 'normal';
}

function levelRank(level: AlertLevel): number {
  switch (level) {
    case 'critical':
      return 3;
    case 'high':
      return 2;
    case 'warning':
      return 1;
    default:
      return 0;
  }
}

export function getRiskLabel(level: AlertLevel): string {
  switch (level) {
    case 'critical':
      return 'Critical';
    case 'high':
      return 'High Risk';
    case 'warning':
      return 'Warning';
    default:
      return 'Healthy';
  }
}

export function getRiskColor(level: AlertLevel): string {
  switch (level) {
    case 'critical':
      return '#EF4444';
    case 'high':
      return '#F97316';
    case 'warning':
      return '#F59E0B';
    default:
      return '#22C55E';
  }
}

export function getCitywideRiskSummary(zones: Record<ZoneId, Zone>): {
  overallScore: number;
  criticalCount: number;
  highCount: number;
  warningCount: number;
  worstZone: Zone;
} {
  const list = Object.values(zones);
  const overallScore = round1(list.reduce((s, z) => s + z.riskScore, 0) / Math.max(1, list.length));
  const criticalCount = list.filter((z) => z.alertLevel === 'critical').length;
  const highCount = list.filter((z) => z.alertLevel === 'high').length;
  const warningCount = list.filter((z) => z.alertLevel === 'warning').length;
  const worstZone = [...list].sort((a, b) => b.riskScore - a.riskScore)[0];
  return { overallScore, criticalCount, highCount, warningCount, worstZone };
}
