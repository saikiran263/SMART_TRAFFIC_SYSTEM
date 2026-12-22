import type {
  CityState,
  GeoPoint,
  RoutePlan,
  VehicleAnimationState,
  VehicleOperationalStatus,
} from '../types/city';
import {
  computeHeadingDeg,
  findNearestDistanceOnPolyline,
  haversineDistanceMeters,
  interpolateAlongCumulative,
  shortestAngleDeltaDeg,
  smoothHeadingDeg,
} from '../utils/geoInterpolation';

interface InternalVehicleRecord {
  state: VehicleAnimationState;
  route: RoutePlan;
  lastStopIndexVisited: number;
  lastRouteSignature: string;
}

const ACCEL_MPS2 = 2.6;
const DECEL_MPS2 = 4.2;
const MAX_TURN_DEG_PER_SEC = 155;
const BUS_BASE_SPEED_KMH = 34;
const EMERGENCY_BASE_SPEED_KMH = 58;
const STOP_DWELL_SEC = 2.4;

function computeRouteSignature(route: RoutePlan): string {
  const len = route.decodedPath.length;
  const first = len > 0 ? route.decodedPath[0] : null;
  const last = len > 0 ? route.decodedPath[len - 1] : null;
  return [
    route.routeId,
    route.routeStatus,
    len,
    Math.round(route.totalDistanceMeters),
    first ? `${first.lat.toFixed(4)},${first.lng.toFixed(4)}` : '0',
    last ? `${last.lat.toFixed(4)},${last.lng.toFixed(4)}` : '0',
  ].join('|');
}

/**
 * Pure TypeScript, decoupled VehicleAnimationEngine.
 * Uses a single authoritative RoutePlan per vehicle with precomputed cumulative
 * distances, smooth acceleration/deceleration, cornering slowdown, red-signal
 * waiting, stop dwell pauses, shortest-angle heading rotation, and non-teleporting rerouting.
 */
export class VehicleAnimationEngine {
  private entries = new Map<string, InternalVehicleRecord>();

  public getVehicleState(vehicleId: string): VehicleAnimationState | undefined {
    return this.entries.get(vehicleId)?.state;
  }

  public getAllStates(): VehicleAnimationState[] {
    return Array.from(this.entries.values(), (r) => r.state);
  }

  public getRoutePlan(vehicleId: string): RoutePlan | undefined {
    return this.entries.get(vehicleId)?.route;
  }

  public clear(): void {
    this.entries.clear();
  }

  public removeVehicle(vehicleId: string): void {
    this.entries.delete(vehicleId);
  }

  /**
   * Registers or updates a vehicle's authoritative RoutePlan.
   * Reroutes preserve current physical position and total distance traveled (no teleporting).
   */
  public syncVehicleRoute(
    vehicleId: string,
    kind: 'bus' | 'resource',
    route: RoutePlan,
    initialProgressRatio = 0,
    isAvailable = true
  ): VehicleAnimationState {
    const signature = computeRouteSignature(route);
    const existing = this.entries.get(vehicleId);

    // No-op when route geometry hasn't changed (debounce duplicate refreshes)
    if (existing && existing.lastRouteSignature === signature) {
      if (!isAvailable) {
        existing.state.operationalStatus = 'unavailable';
        existing.state.statusDetail = 'Offline / maintenance';
        existing.state.speedKmh = 0;
        existing.state.targetSpeedKmh = 0;
      }
      return existing.state;
    }

    const totalDist = route.totalDistanceMeters;
    const hasPath = route.decodedPath.length >= 2 && totalDist > 1;

    // First time registering this vehicle
    if (!existing) {
      const startDist = hasPath
        ? Math.max(0, Math.min(totalDist, totalDist * Math.max(0, Math.min(0.98, initialProgressRatio))))
        : 0;
      const interp = hasPath
        ? interpolateAlongCumulative(route.decodedPath, route.cumulativeDistances, startDist)
        : {
            point: route.origin,
            headingDeg: 0,
            segmentIndex: 0,
            distanceTraveledMeters: 0,
            remainingMeters: 0,
            progress: 0,
          };

      const status: VehicleOperationalStatus = !isAvailable
        ? 'unavailable'
        : route.routeStatus === 'no_route'
          ? 'no_route'
          : !hasPath
            ? 'arrived'
            : 'moving';

      const state: VehicleAnimationState = {
        vehicleId,
        kind,
        routeId: route.routeId,
        routeVersion: route.routeVersion,
        position: interp.point,
        headingDeg: interp.headingDeg,
        targetHeadingDeg: interp.headingDeg,
        speedKmh: status === 'moving' ? (kind === 'bus' ? 22 : 34) : 0,
        targetSpeedKmh: status === 'moving' ? (kind === 'bus' ? BUS_BASE_SPEED_KMH : EMERGENCY_BASE_SPEED_KMH) : 0,
        distanceOnRouteMeters: startDist,
        totalDistanceTraveledMeters: startDist,
        remainingDistanceMeters: Math.max(0, totalDist - startDist),
        progress: hasPath ? startDist / totalDist : route.routeStatus === 'completed' ? 1 : 0,
        currentSegmentIndex: interp.segmentIndex,
        etaSeconds: this.computeEtaSeconds(route, Math.max(0, totalDist - startDist), kind === 'bus' ? 26 : 45, 0),
        etaSource: this.deriveEtaSource(route),
        operationalStatus: status,
        statusDetail: this.deriveStatusDetail(status, route),
        dwellRemainingSec: 0,
        rerouteFlashSec: 0,
        lastUpdatedMs: Date.now(),
      };

      this.entries.set(vehicleId, {
        state,
        route,
        lastStopIndexVisited: -1,
        lastRouteSignature: signature,
      });
      return state;
    }

    // Existing vehicle: NON-TELEPORTING reroute transition!
    // Keep physical current position if new route starts far away; project cleanly onto new route
    const prevPos = existing.state.position;
    let newDistOnRoute = 0;
    let nextPos: GeoPoint = prevPos;
    let nextHeading = existing.state.headingDeg;
    let segIdx = 0;

    if (hasPath) {
      const projected = findNearestDistanceOnPolyline(
        route.decodedPath,
        route.cumulativeDistances,
        prevPos
      );
      // Only snap to the projected point if vehicle is already near the new route (<= 400m);
      // otherwise start from the beginning of the new corridor without teleporting backwards mid-trip
      if (projected.offsetMeters <= 400) {
        newDistOnRoute = projected.distanceMeters;
        const interp = interpolateAlongCumulative(
          route.decodedPath,
          route.cumulativeDistances,
          newDistOnRoute
        );
        nextPos = interp.point;
        nextHeading = interp.headingDeg;
        segIdx = interp.segmentIndex;
      } else {
        newDistOnRoute = 0;
        nextPos = prevPos; // Hold physical coordinate smoothly until blended on next step
        nextHeading = computeHeadingDeg(prevPos, route.decodedPath[0]);
      }
    }

    const wasMoving = existing.state.routeId !== route.routeId && hasPath;
    existing.route = route;
    existing.lastRouteSignature = signature;
    existing.lastStopIndexVisited = -1;
    existing.state.routeId = route.routeId;
    existing.state.routeVersion = route.routeVersion;
    existing.state.distanceOnRouteMeters = newDistOnRoute;
    existing.state.remainingDistanceMeters = Math.max(0, totalDist - newDistOnRoute);
    existing.state.progress = hasPath ? newDistOnRoute / totalDist : 1;
    existing.state.currentSegmentIndex = segIdx;
    existing.state.targetHeadingDeg = nextHeading;
    existing.state.position = nextPos;
    existing.state.etaSource = this.deriveEtaSource(route);
    existing.state.etaSeconds = this.computeEtaSeconds(
      route,
      Math.max(0, totalDist - newDistOnRoute),
      Math.max(12, existing.state.speedKmh),
      existing.state.dwellRemainingSec
    );

    if (!isAvailable) {
      existing.state.operationalStatus = 'unavailable';
      existing.state.statusDetail = 'Offline / maintenance';
      existing.state.speedKmh = 0;
      existing.state.targetSpeedKmh = 0;
    } else if (route.routeStatus === 'no_route') {
      existing.state.operationalStatus = 'no_route';
      existing.state.statusDetail = route.warning ?? 'No feasible route available';
      existing.state.speedKmh = 0;
      existing.state.targetSpeedKmh = 0;
    } else if (route.routeStatus === 'completed') {
      existing.state.operationalStatus = 'arrived';
      existing.state.statusDetail = 'On scene / arrived';
      existing.state.speedKmh = 0;
      existing.state.targetSpeedKmh = 0;
    } else if (wasMoving) {
      existing.state.rerouteFlashSec = 4.0;
      existing.state.operationalStatus = 'rerouting';
      existing.state.statusDetail = route.warning ?? 'Rerouted around disruption';
    }

    existing.state.lastUpdatedMs = Date.now();
    return existing.state;
  }

  /**
   * Advances all tracked vehicles by one animation frame (`dtSec` clamped for tab stability).
   * Respects simulation pause, speedMultiplier, red signals, congestion, corners, and stop dwell.
   */
  public step(
    dtSecRaw: number,
    cityState: CityState,
    options?: {
      running?: boolean;
      speedMultiplier?: number;
      reducedMotion?: boolean;
    }
  ): void {
    const dtSec = Math.max(0, Math.min(0.1, dtSecRaw));
    const running = options?.running ?? true;
    const speedMult = options?.speedMultiplier ?? 1;
    // Scale simulation time gently so motion is unmistakably alive yet realistic on city scale
    const effectiveDt = dtSec * Math.max(0.5, Math.min(6, speedMult * 2.2));
    const nowMs = Date.now();

    for (const rec of this.entries.values()) {
      const st = rec.state;
      const route = rec.route;
      st.lastUpdatedMs = nowMs;

      if (st.rerouteFlashSec > 0) {
        st.rerouteFlashSec = Math.max(0, st.rerouteFlashSec - dtSec);
      }

      if (!running) {
        continue;
      }

      if (st.operationalStatus === 'unavailable' || st.operationalStatus === 'no_route') {
        st.speedKmh = 0;
        st.targetSpeedKmh = 0;
        continue;
      }

      if (route.decodedPath.length < 2 || route.totalDistanceMeters <= 1) {
        if (st.kind === 'resource') {
          st.operationalStatus = 'arrived';
          st.statusDetail = 'Standby at station';
        }
        st.speedKmh = 0;
        continue;
      }

      const totalDist = route.totalDistanceMeters;
      const isEmergency = st.kind === 'resource';

      // Handle arrival for non-loop routes (emergency dispatches)
      if (!route.isLoop && st.distanceOnRouteMeters >= totalDist - 4) {
        st.distanceOnRouteMeters = totalDist;
        st.remainingDistanceMeters = 0;
        st.progress = 1;
        st.speedKmh = 0;
        st.targetSpeedKmh = 0;
        st.etaSeconds = 0;
        st.operationalStatus = 'arrived';
        st.statusDetail = 'Arrived at destination';
        const endPos = route.decodedPath[route.decodedPath.length - 1];
        st.position = endPos;
        continue;
      }

      // Handle active bus-stop boarding dwell pause
      if (st.dwellRemainingSec > 0) {
        st.dwellRemainingSec = Math.max(0, st.dwellRemainingSec - effectiveDt);
        st.speedKmh = Math.max(0, st.speedKmh - DECEL_MPS2 * 3.6 * effectiveDt);
        st.operationalStatus = 'boarding';
        st.statusDetail = st.nextStopLabel ? `Boarding at ${st.nextStopLabel}` : 'Boarding passengers';
        st.etaSeconds = this.computeEtaSeconds(
          route,
          st.remainingDistanceMeters,
          isEmergency ? 42 : 24,
          st.dwellRemainingSec
        );
        continue;
      }

      // Compute current tangent & lookahead heading for cornering slowdown
      const currentInterp = interpolateAlongCumulative(
        route.decodedPath,
        route.cumulativeDistances,
        st.distanceOnRouteMeters
      );
      const lookaheadInterp = interpolateAlongCumulative(
        route.decodedPath,
        route.cumulativeDistances,
        Math.min(totalDist, st.distanceOnRouteMeters + 65)
      );
      const cornerAngle = Math.abs(
        shortestAngleDeltaDeg(currentInterp.headingDeg, lookaheadInterp.headingDeg)
      );

      // Determine congestion cap from nearest road segment
      let roadCongestion = 0.25;
      let roadSpeedKmh = isEmergency ? EMERGENCY_BASE_SPEED_KMH : BUS_BASE_SPEED_KMH;
      if (route.roadIds.length > 0) {
        const approxRoadIdx = Math.min(
          route.roadIds.length - 1,
          Math.floor((st.distanceOnRouteMeters / Math.max(1, totalDist)) * route.roadIds.length)
        );
        const road = cityState.roads[route.roadIds[approxRoadIdx]];
        if (road && !road.blocked) {
          roadCongestion = road.congestionLevel;
          roadSpeedKmh = isEmergency
            ? Math.max(32, road.currentSpeedKmh * 1.45)
            : Math.max(14, road.currentSpeedKmh * 0.92);
        }
      }

      // Check upcoming signalized intersections synced directly with simulation phase!
      let blockedByRedSignal = false;
      let nearJunctionName: string | undefined;
      let waitingJunctionId: string | undefined;
      let waitingSignalReason: string | undefined;

      for (const jId of route.connectedJunctions) {
        const inter = cityState.intersections[jId];
        if (!inter) continue;
        const distToJ = haversineDistanceMeters(st.position, inter.geo);
        if (distToJ <= 165) {
          nearJunctionName = inter.name.replace(' Junction', '');
          // Determine approach axis (NS vs EW) from current vehicle heading
          const normH = ((currentInterp.headingDeg % 180) + 180) % 180;
          const isNS = normH < 45 || normH > 135;
          const phase = inter.signal.currentPhase;
          const isGreen = isNS ? phase === 'NS_GREEN' : phase === 'EW_GREEN';
          const isYellow = isNS ? phase === 'NS_YELLOW' : phase === 'EW_YELLOW';
          const hasPriority = inter.signal.priorityRequests.some(
            (pr) => pr.resourceId === st.vehicleId && (pr.status === 'active' || pr.status === 'waiting_clearance')
          );

          if (!isGreen && distToJ <= 80 && distToJ >= 12) {
            if (!isEmergency) {
              blockedByRedSignal = true;
              waitingJunctionId = jId;
              waitingSignalReason = isYellow
                ? `Stopping for yellow at ${nearJunctionName}`
                : `Waiting for signal at ${nearJunctionName}`;
            } else if (!hasPriority) {
              // Emergency vehicle slows cautiously without blowing through red blindly
              roadSpeedKmh = Math.min(roadSpeedKmh, 22);
              waitingJunctionId = jId;
              waitingSignalReason = `Clearing ${nearJunctionName} cautiously`;
            }
          }
          break;
        }
      }

      // Calculate target speed with physics caps
      let targetSpeedKmh = roadSpeedKmh;
      if (blockedByRedSignal) {
        targetSpeedKmh = 0;
      } else {
        if (cornerAngle > 35) targetSpeedKmh = Math.min(targetSpeedKmh, 18);
        else if (cornerAngle > 20) targetSpeedKmh = Math.min(targetSpeedKmh, 26);

        if (!route.isLoop && st.remainingDistanceMeters < 140) {
          targetSpeedKmh = Math.min(
            targetSpeedKmh,
            Math.max(10, (st.remainingDistanceMeters / 140) * roadSpeedKmh)
          );
        }
      }

      st.targetSpeedKmh = targetSpeedKmh;

      // Apply smooth acceleration / braking
      const curMps = st.speedKmh / 3.6;
      const targetMps = targetSpeedKmh / 3.6;
      let nextMps: number;
      if (curMps < targetMps) {
        nextMps = Math.min(targetMps, curMps + ACCEL_MPS2 * effectiveDt);
      } else {
        nextMps = Math.max(targetMps, curMps - DECEL_MPS2 * effectiveDt);
      }

      // Advance distance along polyline
      const stepDist = nextMps * effectiveDt;
      let nextDist = st.distanceOnRouteMeters + stepDist;
      st.totalDistanceTraveledMeters += stepDist;

      // Loop seamlessly for buses along outbound -> return route
      if (route.isLoop && nextDist >= totalDist) {
        nextDist = nextDist % totalDist;
        rec.lastStopIndexVisited = -1;
      } else {
        nextDist = Math.min(totalDist, nextDist);
      }

      // Check bus-stop dwell triggers when crossing an ordered stop waypoint
      let nextStopLabel: string | undefined;
      if (!isEmergency && route.orderedWaypoints.length > 0) {
        for (let wi = 0; wi < route.orderedWaypoints.length; wi += 1) {
          const wp = route.orderedWaypoints[wi];
          const d = haversineDistanceMeters(currentInterp.point, wp);
          if (d < 45 && wi !== rec.lastStopIndexVisited && st.speedKmh > 1) {
            rec.lastStopIndexVisited = wi;
            st.dwellRemainingSec = STOP_DWELL_SEC;
            nextStopLabel = route.waypointLabels[wi]?.replace(' Junction', '');
            break;
          }
          if (!nextStopLabel && d < 900 && wi > rec.lastStopIndexVisited) {
            nextStopLabel = route.waypointLabels[wi]?.replace(' Junction', '');
          }
        }
      }

      const nextInterp = interpolateAlongCumulative(
        route.decodedPath,
        route.cumulativeDistances,
        nextDist
      );

      // Blend smoothly if vehicle was previously >30m off the new route after a reroute
      const gap = haversineDistanceMeters(st.position, nextInterp.point);
      if (gap > 35 && !options?.reducedMotion) {
        const blend = Math.min(1, effectiveDt * 1.8);
        st.position = {
          lat: st.position.lat + (nextInterp.point.lat - st.position.lat) * blend,
          lng: st.position.lng + (nextInterp.point.lng - st.position.lng) * blend,
        };
      } else {
        st.position = nextInterp.point;
      }

      // Preserve heading while stopped; rotate smoothly along shortest arc while moving
      st.targetHeadingDeg = nextInterp.headingDeg;
      if (nextMps > 0.3) {
        st.headingDeg = options?.reducedMotion
          ? nextInterp.headingDeg
          : smoothHeadingDeg(st.headingDeg, nextInterp.headingDeg, MAX_TURN_DEG_PER_SEC * dtSec);
      }

      st.speedKmh = Number((nextMps * 3.6).toFixed(1));
      st.distanceOnRouteMeters = nextDist;
      st.remainingDistanceMeters = Math.max(0, totalDist - nextDist);
      st.progress = totalDist > 0 ? nextDist / totalDist : 0;
      st.currentSegmentIndex = nextInterp.segmentIndex;
      st.waitingAtJunctionId = waitingJunctionId;
      st.waitingSignalReason = waitingSignalReason;
      st.nextJunctionLabel = nearJunctionName;
      if (nextStopLabel) st.nextStopLabel = nextStopLabel;

      // Derive honest operational status
      let opStatus: VehicleOperationalStatus = 'moving';
      let detail = isEmergency ? 'En route via active corridor' : 'On schedule along road route';

      if (st.rerouteFlashSec > 0) {
        opStatus = 'rerouting';
        detail = route.warning ?? 'Rerouted around road closure';
      } else if (blockedByRedSignal) {
        opStatus = 'waiting_signal';
        detail = waitingSignalReason ?? 'Waiting for signal';
      } else if (!route.isLoop && st.remainingDistanceMeters < 180) {
        opStatus = 'arriving';
        detail = 'Approaching destination';
      } else if (st.distanceOnRouteMeters < 110 && st.speedKmh > 1) {
        opStatus = 'departing';
        detail = 'Departing origin';
      } else if (roadCongestion >= 0.7) {
        opStatus = 'delayed_congestion';
        detail = `Slow traffic (${Math.round(roadCongestion * 100)}% congestion)`;
      } else if (nearJunctionName) {
        opStatus = 'approaching_junction';
        detail = `Approaching ${nearJunctionName}`;
      } else if (!isEmergency && st.nextStopLabel) {
        opStatus = 'approaching_stop';
        detail = `Next stop: ${st.nextStopLabel}`;
      }

      st.operationalStatus = opStatus;
      st.statusDetail = detail;

      const avgSpeedForEta = isEmergency
        ? Math.max(30, roadSpeedKmh)
        : Math.max(16, roadSpeedKmh * 0.9);
      const signalWaitBias = blockedByRedSignal ? 12 : 0;
      st.etaSeconds = this.computeEtaSeconds(
        route,
        st.remainingDistanceMeters,
        avgSpeedForEta,
        st.dwellRemainingSec + signalWaitBias
      );
      st.etaSource = this.deriveEtaSource(route);
    }
  }

  /**
   * Computes dynamic ETA avoiding double-counting traffic delay.
   * For LIVE_TRAFFIC routes, scales the provider's traffic-aware duration by remaining ratio
   * and only adds explicit simulated stop/signal waiting seconds.
   */
  public computeEtaSeconds(
    route: RoutePlan,
    remainingMeters: number,
    fallbackSpeedKmh: number,
    extraWaitSec = 0
  ): number {
    if (remainingMeters <= 1) return Math.round(Math.max(0, extraWaitSec));

    if (
      route.dataSource === 'LIVE_TRAFFIC' &&
      route.estimatedDurationSeconds > 0 &&
      route.totalDistanceMeters > 0
    ) {
      const ratio = Math.max(0, Math.min(1, remainingMeters / route.totalDistanceMeters));
      return Math.max(1, Math.round(route.estimatedDurationSeconds * ratio + extraWaitSec));
    }

    const speedMps = Math.max(3.5, fallbackSpeedKmh / 3.6);
    return Math.max(1, Math.round(remainingMeters / speedMps + extraWaitSec));
  }

  private deriveEtaSource(route: RoutePlan): VehicleAnimationState['etaSource'] {
    if (route.dataSource === 'LIVE_TRAFFIC') return 'LIVE_TRAFFIC';
    if (route.dataSource === 'STALE') return 'STALE';
    if (route.dataSource === 'ROAD_ROUTE' || route.dataSource === 'ESTIMATED') return 'ESTIMATED';
    return 'SIMULATED';
  }

  private deriveStatusDetail(status: VehicleOperationalStatus, route: RoutePlan): string {
    switch (status) {
      case 'unavailable':
        return 'Offline / maintenance';
      case 'no_route':
        return route.warning ?? 'No feasible route available';
      case 'arrived':
        return 'On scene / standby';
      default:
        return route.dataSource === 'LIVE_TRAFFIC'
          ? 'Tracking along traffic-aware road route'
          : 'Tracking along road network';
    }
  }
}
