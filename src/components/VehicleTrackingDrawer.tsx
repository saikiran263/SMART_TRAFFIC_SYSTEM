import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Compass,
  Flag,
  Maximize2,
  Navigation,
  RefreshCw,
  Route,
  ShieldAlert,
  Timer,
  X,
} from 'lucide-react';
import { useCity } from '../store/cityStore';
import { VehicleTopDownSvg } from './VehicleMarkerIcons';
import type { RoutePlan, VehicleOperationalStatus } from '../types/city';

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Arrived';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return secs > 0 && mins < 10 ? `${mins}m ${secs}s` : `${mins} min`;
}

function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;
}

function getStatusBadge(status: VehicleOperationalStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'moving':
      return { label: 'Moving', className: 'bg-sky-500/20 text-sky-300 border-sky-400/40' };
    case 'departing':
      return { label: 'Departing', className: 'bg-sky-500/20 text-sky-200 border-sky-400/40' };
    case 'approaching_junction':
      return { label: 'Approaching Junction', className: 'bg-amber-500/20 text-amber-200 border-amber-400/40' };
    case 'waiting_signal':
      return { label: 'Waiting for Signal', className: 'bg-amber-500/25 text-amber-300 border-amber-400/50' };
    case 'approaching_stop':
      return { label: 'Approaching Stop', className: 'bg-teal-500/20 text-teal-200 border-teal-400/40' };
    case 'boarding':
      return { label: 'Boarding', className: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' };
    case 'delayed_congestion':
      return { label: 'Delayed by Congestion', className: 'bg-orange-500/20 text-orange-300 border-orange-400/50' };
    case 'rerouting':
      return { label: 'Rerouting', className: 'bg-violet-500/25 text-violet-200 border-violet-400/50' };
    case 'arriving':
      return { label: 'Arriving', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' };
    case 'arrived':
      return { label: 'Arrived / On Scene', className: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' };
    case 'no_route':
      return { label: 'No Route', className: 'bg-red-500/25 text-red-200 border-red-400/50' };
    default:
      return { label: 'Unavailable', className: 'bg-slate-600/30 text-slate-300 border-slate-500/40' };
  }
}

function getSourceTagLabel(plan?: RoutePlan): { text: string; tone: string } {
  if (!plan) return { text: 'SIMULATED TRACKING', tone: 'text-slate-300 border-slate-600' };
  if (plan.dataSource === 'LIVE_TRAFFIC') {
    return { text: 'LIVE TRAFFIC', tone: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/30' };
  }
  if (plan.dataSource === 'ROAD_ROUTE') {
    return { text: 'ROAD ROUTE', tone: 'text-sky-300 border-sky-500/40 bg-sky-950/30' };
  }
  if (plan.dataSource === 'STALE') {
    return { text: 'STALE', tone: 'text-amber-300 border-amber-500/40 bg-amber-950/30' };
  }
  return { text: 'ESTIMATED ETA', tone: 'text-amber-200 border-amber-500/40 bg-amber-950/20' };
}

interface VehicleTrackingDrawerProps {
  kind: 'bus' | 'resource';
  vehicleId: string;
  onClose: () => void;
}

export function VehicleTrackingDrawer({
  kind,
  vehicleId,
  onClose,
}: VehicleTrackingDrawerProps) {
  const {
    state,
    followVehicle,
    setFollowVehicle,
    followPausedByUser,
    recenterFollowVehicle,
    requestFitRoute,
    flyToLocation,
    routePlans,
    vehicleSnapshots,
    toggleResourceAvailability,
    preferredAlternativeByVehicle,
    selectVehicleAlternativeRoute,
    setSelectedAsset,
  } = useCity();

  const [showAlternatives, setShowAlternatives] = useState(false);

  const bus = kind === 'bus' ? state.buses[vehicleId] : undefined;
  const res = kind === 'resource' ? state.resources[vehicleId] : undefined;
  if (!bus && !res) return null;

  const snap = vehicleSnapshots[vehicleId];
  const plan = routePlans[vehicleId];
  const route = bus ? state.routes[bus.routeId] : undefined;
  const incident = res?.assignedIncidentId ? state.incidents[res.assignedIncidentId] : undefined;

  const isFollowing = followVehicle?.kind === kind && followVehicle?.id === vehicleId;
  const status: VehicleOperationalStatus =
    snap?.operationalStatus ??
    (res && !res.available
      ? 'unavailable'
      : plan?.routeStatus === 'no_route'
        ? 'no_route'
        : res?.status === 'on_scene'
          ? 'arrived'
          : 'moving');
  const statusMeta = getStatusBadge(status);
  const srcMeta = getSourceTagLabel(plan);

  const speedKmh = Math.round(snap?.speedKmh ?? bus?.speedKmh ?? res?.speedKmh ?? 0);
  const headingDeg = Math.round(snap?.headingDeg ?? bus?.headingDeg ?? res?.headingDeg ?? 0);
  const totalDistM = plan?.totalDistanceMeters ?? (route ? route.distanceKm * 1000 : 0);
  const traveledM = snap?.distanceOnRouteMeters ?? 0;
  const remainingM = snap?.remainingDistanceMeters ?? Math.max(0, totalDistM - traveledM);
  const progressPct = Math.max(0, Math.min(100, Math.round((snap?.progress ?? 0) * 100)));
  const etaSeconds =
    snap?.etaSeconds ??
    plan?.estimatedDurationSeconds ??
    (res?.etaMin !== undefined ? res.etaMin * 60 : 0);

  const occPct = bus ? Math.round((bus.occupancy / Math.max(1, bus.capacity)) * 100) : 0;
  const vehicleColor = bus
    ? occPct >= 90
      ? '#EF4444'
      : occPct >= 70
        ? '#F59E0B'
        : '#22C55E'
    : res?.type === 'fire_unit'
      ? '#EF4444'
      : '#3B82F6';

  const waypointLabels = plan?.waypointLabels ?? [];
  const nextStopNodeId = bus?.nextNodeId;
  const nextStopRecord = nextStopNodeId
    ? Object.values(state.busStops).find((st) => st.nodeId === nextStopNodeId)
    : undefined;

  const destinationGeo = plan?.destination ?? incident?.geo;
  const priorityRequests = res
    ? Object.values(state.intersections).flatMap((inter) =>
        inter.signal.priorityRequests
          .filter((pr) => pr.resourceId === res.id)
          .map((pr) => ({ intersection: inter.name, ...pr }))
      )
    : [];

  const activeAltIndex = preferredAlternativeByVehicle[vehicleId] ?? 0;
  const alternatives = plan?.alternativeRoutes ?? [];

  const title = bus ? `Bus ${bus.label}` : `${res!.callsign} (${res!.id})`;
  const subtitle = bus
    ? `Route ${route?.code ?? bus.routeId} · ${route?.name ?? 'Transit Corridor'}`
    : `${res!.type.replace('_', ' ')} · ${incident ? `Responding to ${incident.id}` : 'Standby Unit'}`;

  // Derive concise journey timeline waypoints (origin, intermediate stops/junctions, destination)
  const timelineStops = waypointLabels.slice(0, 6);
  const completedIdx =
    timelineStops.length > 1
      ? Math.min(timelineStops.length - 1, Math.floor((progressPct / 100) * timelineStops.length))
      : 0;

  return (
    <aside
      data-testid="vehicle-tracking-drawer"
      className="w-full xl:w-[368px] shrink-0 bg-[#111925] border-l border-[#263344] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="p-3 border-b border-[#263344] bg-[#0B1018]/60 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-lg border border-[#263344] bg-[#182332] flex items-center justify-center shrink-0">
              <VehicleTopDownSvg
                kind={bus ? 'bus' : res?.type === 'ambulance' ? 'ambulance' : 'fire_unit'}
                color={vehicleColor}
                size={28}
                selected
                activePulse={Boolean(res && res.status === 'en_route')}
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#F1F5F9] truncate">{title}</h2>
              <p className="text-[11px] text-[#94A3B8] truncate capitalize">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close vehicle tracking drawer"
            className="p-1 rounded text-[#94A3B8] hover:text-white hover:bg-[#182332] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Operational Status + Honest Data Source Labels */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`px-2 py-0.5 text-[10px] font-semibold rounded border ${statusMeta.className}`}>
            {statusMeta.label}
          </span>
          <span className={`px-1.5 py-0.5 text-[9px] font-mono rounded border ${srcMeta.tone}`}>
            {srcMeta.text}
          </span>
          <span className="px-1.5 py-0.5 text-[9px] font-mono rounded border border-[#263344] bg-[#182332] text-[#94A3B8]">
            SIMULATED TRACKING
          </span>
        </div>

        {/* Action Controls Bar */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="follow-vehicle-btn"
            onClick={() => setFollowVehicle(isFollowing ? null : { kind, id: vehicleId })}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
              isFollowing
                ? 'bg-[#38BDF8] text-[#0B1018] border-[#38BDF8]'
                : 'bg-[#182332] text-[#F1F5F9] border-[#263344] hover:bg-[#1e2d40]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{isFollowing ? 'Stop Following' : 'Follow Vehicle'}</span>
          </button>

          {isFollowing && followPausedByUser ? (
            <button
              type="button"
              data-testid="recenter-vehicle-btn"
              onClick={recenterFollowVehicle}
              className="flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-semibold rounded border border-sky-400/60 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30 cursor-pointer"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Recenter</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="fit-route-btn"
              onClick={() => requestFitRoute(vehicleId)}
              disabled={!plan || plan.decodedPath.length < 2}
              className="flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] disabled:opacity-45 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>Fit Route</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (destinationGeo) flyToLocation(destinationGeo, 15);
            }}
            disabled={!destinationGeo}
            className="flex-1 flex items-center justify-center gap-1 py-1 px-2 text-[10px] font-medium rounded border border-[#263344] bg-[#0B1018] text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182332] disabled:opacity-40 cursor-pointer"
          >
            <Flag className="w-3 h-3 text-[#22C55E]" />
            <span>Focus Destination</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAlternatives((v) => !v)}
            className={`flex-1 flex items-center justify-center gap-1 py-1 px-2 text-[10px] font-medium rounded border cursor-pointer ${
              showAlternatives
                ? 'border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#38BDF8]'
                : 'border-[#263344] bg-[#0B1018] text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182332]'
            }`}
          >
            <Route className="w-3 h-3" />
            <span>Alternatives ({alternatives.length})</span>
          </button>
        </div>
      </div>

      {/* Scrollable Telemetry & Timeline Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {/* Alert Banners for No Route / Rerouting */}
        {plan?.routeStatus === 'no_route' && (
          <div className="p-2.5 rounded border border-red-500/50 bg-red-950/35 text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
            <div>
              <div className="font-semibold">No feasible route available</div>
              <div className="text-[11px] text-red-200/80 mt-0.5">
                {plan.warning ?? 'Road segment blocked or disconnected from destination.'}
              </div>
            </div>
          </div>
        )}

        {(plan?.routeStatus === 'blocked_fallback' || status === 'rerouting') && (
          <div className="p-2.5 rounded border border-violet-400/50 bg-violet-950/30 text-violet-100 flex items-start gap-2">
            <RefreshCw className="w-4 h-4 shrink-0 mt-0.5 text-violet-300" />
            <div>
              <div className="font-semibold">Rerouting active</div>
              <div className="text-[11px] text-violet-200/85 mt-0.5">
                {plan?.warning ?? snap?.statusDetail ?? 'Detouring smoothly around road disruption.'}
              </div>
            </div>
          </div>
        )}

        {/* Primary Telemetry Grid */}
        <div className="grid grid-cols-2 gap-2">
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/75">
            <div className="flex items-center gap-1 text-[10px] text-[#94A3B8]">
              <Clock className="w-3 h-3 text-[#38BDF8]" />
              <span>Dynamic ETA</span>
            </div>
            <div className="font-mono text-base font-semibold text-[#F1F5F9] tabular-nums mt-0.5">
              {formatEta(etaSeconds)}
            </div>
            <div className="text-[9px] text-[#64748B] font-mono mt-0.5">
              {snap?.etaSource === 'LIVE_TRAFFIC' ? 'Traffic-aware' : 'Estimated'}
            </div>
          </div>
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/75">
            <div className="flex items-center gap-1 text-[10px] text-[#94A3B8]">
              <Route className="w-3 h-3 text-[#22C55E]" />
              <span>Remaining</span>
            </div>
            <div className="font-mono text-base font-semibold text-[#F1F5F9] tabular-nums mt-0.5">
              {formatDistance(remainingM)}
            </div>
            <div className="text-[9px] text-[#64748B] font-mono mt-0.5">
              of {formatDistance(totalDistM)}
            </div>
          </div>
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/75">
            <div className="text-[10px] text-[#94A3B8]">Current Speed</div>
            <div className="font-mono text-sm font-semibold text-[#F1F5F9] tabular-nums mt-0.5">
              {speedKmh} km/h
            </div>
            <div className="text-[9px] text-[#64748B] font-mono">Heading {headingDeg}°</div>
          </div>
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/75">
            <div className="text-[10px] text-[#94A3B8]">Distance Traveled</div>
            <div className="font-mono text-sm font-semibold text-[#F1F5F9] tabular-nums mt-0.5">
              {formatDistance(snap?.totalDistanceTraveledMeters ?? traveledM)}
            </div>
            <div className="text-[9px] text-[#64748B] font-mono">
              Route v{plan?.routeVersion ?? 1}
            </div>
          </div>
        </div>

        {/* Live Journey Progress Bar */}
        <div className="p-2.5 rounded border border-[#263344] bg-[#0B1018]/60 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#94A3B8] font-medium">Journey Progress</span>
            <span className="font-mono text-[#38BDF8] tabular-nums">{progressPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-[#182332] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${progressPct}%`,
                backgroundColor: bus ? '#38BDF8' : '#3B82F6',
              }}
            />
          </div>
          <div className="text-[10px] text-[#94A3B8] truncate">
            {snap?.statusDetail ?? (plan?.dataSource === 'ROAD_ROUTE' ? 'Following road geometry' : 'En route')}
          </div>
        </div>

        {/* Route Alternatives Drawer Panel */}
        {showAlternatives && (
          <div className="p-2.5 rounded border border-[#38BDF8]/35 bg-[#0B1018]/70 space-y-2">
            <div className="text-[11px] font-semibold text-[#38BDF8]">
              Available Route Options
            </div>
            {alternatives.length === 0 ? (
              <div className="text-[11px] text-[#94A3B8]">
                Single authoritative road route active for this corridor.
              </div>
            ) : (
              <div className="space-y-1.5">
                {alternatives.map((alt, idx) => {
                  const active = idx === activeAltIndex;
                  return (
                    <button
                      key={alt.id}
                      type="button"
                      disabled={alt.blockedByClosures}
                      onClick={() => selectVehicleAlternativeRoute(vehicleId, idx)}
                      className={`w-full p-2 rounded border text-left transition-colors cursor-pointer disabled:opacity-45 ${
                        active
                          ? 'border-[#38BDF8] bg-[#38BDF8]/15'
                          : 'border-[#263344] bg-[#182332] hover:bg-[#1e2d40]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#F1F5F9] truncate">
                          {alt.description}
                        </span>
                        <span className="font-mono text-[10px] text-[#38BDF8] shrink-0">
                          {formatEta(alt.durationSeconds)}
                        </span>
                      </div>
                      <div className="text-[10px] text-[#94A3B8] mt-0.5 flex items-center justify-between">
                        <span>{formatDistance(alt.distanceMeters)}</span>
                        {alt.blockedByClosures ? (
                          <span className="text-red-400 font-semibold">Blocked</span>
                        ) : alt.trafficDelaySeconds > 15 ? (
                          <span className="text-amber-300">+{Math.round(alt.trafficDelaySeconds / 60)}m delay</span>
                        ) : (
                          <span className="text-emerald-300">Clear</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Vehicle-Specific Details: BUS */}
        {bus && (
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/65 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#94A3B8] font-medium">Passenger Occupancy</span>
              <span className="font-mono text-[#F1F5F9] tabular-nums">
                {bus.occupancy} / {bus.capacity} ({occPct}%)
              </span>
            </div>
            <div className="h-2 rounded bg-[#0B1018] overflow-hidden">
              <div
                className="h-full transition-all"
                style={{
                  width: `${occPct}%`,
                  backgroundColor: vehicleColor,
                }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
              <div>
                <span className="text-[#94A3B8] block text-[10px]">Next Scheduled Stop</span>
                <span className="text-[#F1F5F9] truncate block">
                  {snap?.nextStopLabel ??
                    nextStopRecord?.name ??
                    state.nodes[bus.nextNodeId]?.name.replace(' Junction', '') ??
                    '—'}
                </span>
              </div>
              <div>
                <span className="text-[#94A3B8] block text-[10px]">Waiting Passengers</span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    nextStopRecord?.overcrowded ? 'text-orange-400' : 'text-[#38BDF8]'
                  }`}
                >
                  {nextStopRecord ? `${nextStopRecord.waitingPassengers} pax` : '—'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Vehicle-Specific Details: AMBULANCE / EMERGENCY */}
        {res && (
          <div className="space-y-2.5">
            {incident ? (
              <div className="p-2.5 rounded border border-[#EF4444]/40 bg-red-950/20 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-red-200">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Assigned: {incident.id}</span>
                  </span>
                  <span className="font-mono text-[10px] text-red-300">
                    Urgency {incident.urgency.weightedScore}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAsset({ kind: 'incident', id: incident.id })}
                  className="text-left text-[11px] text-[#F1F5F9] hover:text-[#38BDF8] cursor-pointer block"
                >
                  {incident.title}
                </button>
                <div className="text-[10px] text-[#94A3B8] flex items-center justify-between">
                  <span>Dispatched: {incident.reportedTimeLabel}</span>
                  <span className="text-[#22C55E] font-mono">
                    Response ETA {formatEta(etaSeconds)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/65 text-[11px] text-[#94A3B8]">
                Unit currently on standby ({res.capacity} patient capacity).
              </div>
            )}

            {priorityRequests.length > 0 && (
              <div className="p-2.5 rounded border border-[#3B82F6]/35 bg-blue-950/20 space-y-1.5">
                <div className="text-[11px] font-semibold text-sky-300">
                  Upcoming Signal Priority Requests
                </div>
                {priorityRequests.map((pr) => (
                  <div key={pr.id} className="flex items-center justify-between text-[10px]">
                    <span className="text-[#F1F5F9] truncate">{pr.intersection}</span>
                    <span className="font-mono text-sky-300 capitalize">
                      {pr.status.replace('_', ' ')} ({Math.round(pr.etaSeconds)}s)
                    </span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => toggleResourceAvailability(res.id)}
              className="w-full py-1.5 text-[11px] font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
            >
              {res.available ? 'Mark Unavailable (Maintenance)' : 'Restore to Available'}
            </button>
          </div>
        )}

        {/* Route Intelligence */}
        <div className="p-2.5 rounded border border-[#263344] bg-[#0B1018]/60 space-y-1.5 text-[11px]">
          <div className="font-semibold text-[#F1F5F9] flex items-center gap-1.5">
            <Timer className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>Route Intelligence</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#94A3B8]">Traffic Delay</span>
            <span className="font-mono text-[#F1F5F9]">
              {plan && plan.trafficDelaySeconds > 0
                ? `+${Math.round(plan.trafficDelaySeconds / 60)} min`
                : 'Minimal'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#94A3B8]">Signal Wait Status</span>
            <span className={status === 'waiting_signal' ? 'text-amber-300 font-medium' : 'text-[#22C55E]'}>
              {status === 'waiting_signal'
                ? snap?.waitingSignalReason ?? 'Waiting at red'
                : 'Clear flow'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#94A3B8]">Geometry Source</span>
            <span className="font-mono text-[#38BDF8] text-[10px]">
              {plan?.decodedPath.length ?? 0} pts · {plan?.dataSource ?? 'GRAPH'}
            </span>
          </div>
        </div>

        {/* Journey Timeline */}
        {timelineStops.length > 0 && (
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/50 space-y-2">
            <div className="text-[11px] font-semibold text-[#F1F5F9]">Journey Timeline</div>
            <div className="space-y-1.5">
              {timelineStops.map((label, idx) => {
                const done = idx < completedIdx;
                const current = idx === completedIdx;
                return (
                  <div key={`${label}-${idx}`} className="flex items-center gap-2 text-[11px]">
                    {done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E] shrink-0" />
                    ) : current ? (
                      <span className="w-3.5 h-3.5 rounded-full border-2 border-[#38BDF8] bg-[#38BDF8]/30 shrink-0" />
                    ) : (
                      <span className="w-3.5 h-3.5 rounded-full border border-[#475569] bg-[#0B1018] shrink-0" />
                    )}
                    <span
                      className={`truncate ${
                        done
                          ? 'text-[#64748B] line-through'
                          : current
                            ? 'text-[#F1F5F9] font-semibold'
                            : 'text-[#94A3B8]'
                      }`}
                    >
                      {label.replace(' Junction', '')}
                    </span>
                    {idx === 0 && (
                      <span className="ml-auto text-[9px] font-mono text-[#64748B]">ORIGIN</span>
                    )}
                    {idx === timelineStops.length - 1 && idx > 0 && (
                      <span className="ml-auto text-[9px] font-mono text-[#22C55E]">DEST</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
