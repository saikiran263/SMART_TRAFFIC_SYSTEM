import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Compass,
  Crosshair,
  HelpCircle,
  MapPin,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useCity } from '../store/cityStore';
import { getRiskColor, getRiskLabel } from '../engines/riskEngine';
import { IntersectionDiagram } from './IntersectionDiagram';

export function RightPanel() {
  const {
    state,
    selectedAsset,
    setSelectedAsset,
    focusedJunctionId,
    focusJunction,
    focusedZoneId,
    focusZone,
    followVehicle,
    setFollowVehicle,
    setDecisionModalId,
    handleApproveDecision,
    handleRejectDecision,
    acknowledgeZoneAlert,
    resolveIncident,
    toggleRoadBlock,
    toggleRoadLane,
    toggleResourceAvailability,
    requestPedestrianCrossing,
    setActiveSection,
    flyToLocation,
  } = useCity();

  const [junctionTab, setJunctionTab] = useState<'overview' | 'traffic' | 'transit' | 'emergency' | 'decisions'>('overview');

  const clearSelection = () => {
    setSelectedAsset(null);
    setFollowVehicle(null);
  };

  // --- JUNCTION FOCUS MODE (V2 Primary Focus) ---
  if (focusedJunctionId && state.intersections[focusedJunctionId]) {
    const inter = state.intersections[focusedJunctionId];
    const risk = inter.risk;
    const score = Math.round(risk?.score ?? 0);
    const level = risk?.alertLevel ?? 'normal';
    const color = getRiskColor(level);
    const totalQueue = Object.values(inter.signal.approaches).reduce((s, a) => s + a.queueLength, 0);

    const nearbyRoads = Object.values(state.roads).filter(
      (r) => r.from === inter.id || r.to === inter.id
    );
    const nearbyStops = Object.values(state.busStops).filter((s) => s.nodeId === inter.id);
    const nearbyBuses = Object.values(state.buses).filter(
      (b) => b.currentNodeId === inter.id || b.nextNodeId === inter.id
    );
    const nearbyIncidents = Object.values(state.incidents).filter(
      (i) => i.status !== 'resolved' && (i.nodeId === inter.id || i.zoneId === inter.zoneId)
    );
    const nearbyResources = Object.values(state.resources).filter(
      (r) =>
        r.currentNodeId === inter.id ||
        r.zoneId === inter.zoneId ||
        (r.assignedIncidentId && state.incidents[r.assignedIncidentId]?.nodeId === inter.id)
    );
    const junctionDecisions = state.decisions.filter(
      (d) =>
        (d.status === 'pending_approval' || d.status === 'recommended') &&
        (d.targetId === inter.id ||
          d.payload?.intersectionId === inter.id ||
          d.zoneId === inter.zoneId)
    );

    return (
      <aside className="w-full xl:w-[368px] shrink-0 bg-[#111925] border-l border-[#263344] flex flex-col overflow-hidden">
        <div className="p-3 border-b border-[#263344] space-y-2.5 bg-[#0B1018]/40">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => focusJunction(null)}
              className="flex items-center gap-1 text-xs text-[#38BDF8] hover:text-sky-300 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>City Overview</span>
            </button>
            <button
              type="button"
              onClick={() => flyToLocation(inter.geo, 15)}
              className="flex items-center gap-1 px-2 py-0.5 rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] text-[10px] text-[#F1F5F9] cursor-pointer"
            >
              <Crosshair className="w-3 h-3 text-[#38BDF8]" />
              <span>Zoom</span>
            </button>
          </div>

          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#F1F5F9] leading-tight truncate">
                {inter.name}
              </h2>
              <p className="text-[11px] text-[#94A3B8] mt-0.5">
                {getRiskLabel(level)} · {risk?.primaryFactor ?? 'Normal flow'} · SIM
              </p>
            </div>
            <div className="text-right shrink-0">
              <div className="text-2xl font-mono font-semibold tabular-nums leading-none" style={{ color }}>
                {score}
              </div>
              <div className="text-[9px] text-[#94A3B8] uppercase tracking-wider mt-0.5">Risk</div>
            </div>
          </div>

          {risk?.criticalIncidentOverride && (
            <div className="px-2.5 py-1.5 rounded bg-red-950/45 border border-[#EF4444]/40 text-[11px] text-red-200">
              Critical override active: {risk.primaryFactor}
            </div>
          )}

          {/* Junction risk factor breakdown */}
          {risk && (
            <div className="grid grid-cols-5 gap-1 text-[10px]">
              {[
                { label: 'Cong', val: risk.congestion },
                { label: 'Queue', val: risk.queuePressure },
                { label: 'Crowd', val: risk.overcrowding },
                { label: 'Emerg', val: risk.emergencyUrgency },
                { label: 'Disrp', val: risk.roadDisruption },
              ].map((f) => (
                <div key={f.label} className="bg-[#182332] border border-[#263344]/70 rounded px-1 py-1 text-center">
                  <div className="text-[#94A3B8] text-[9px]">{f.label}</div>
                  <div className="font-mono tabular-nums text-[#F1F5F9]">{Math.round(f.val * 100)}%</div>
                </div>
              ))}
            </div>
          )}

          {/* 5 contextual tabs */}
          <div className="flex gap-0.5 bg-[#0B1018] p-0.5 rounded border border-[#263344]" role="tablist">
            {(['overview', 'traffic', 'transit', 'emergency', 'decisions'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={junctionTab === tab}
                onClick={() => setJunctionTab(tab)}
                className={`flex-1 py-1 text-[10px] font-medium rounded capitalize transition-colors cursor-pointer whitespace-nowrap ${
                  junctionTab === tab
                    ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          {junctionTab === 'overview' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
                  <div className="text-[10px] text-[#94A3B8]">Signal Phase</div>
                  <div className="font-mono text-sm font-semibold text-[#38BDF8]">
                    {inter.signal.currentPhase}
                  </div>
                  <div className="text-[10px] text-[#94A3B8]">
                    {Math.ceil(inter.signal.phaseRemainingSec)}s remaining
                  </div>
                </div>
                <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
                  <div className="text-[10px] text-[#94A3B8]">Total Queue</div>
                  <div className="font-mono text-sm font-semibold text-[#F1F5F9]">{totalQueue} veh</div>
                  <div className="text-[10px] text-[#94A3B8]">
                    Throughput {inter.signal.totalThroughput}
                  </div>
                </div>
                <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
                  <div className="text-[10px] text-[#94A3B8]">Waiting Pax</div>
                  <div className="font-mono text-sm font-semibold text-[#F1F5F9]">
                    {nearbyStops.reduce((s, st) => s + st.waitingPassengers, 0)}
                  </div>
                  <div className="text-[10px] text-[#94A3B8]">{nearbyStops.length} stop(s)</div>
                </div>
                <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
                  <div className="text-[10px] text-[#94A3B8]">Open Incidents</div>
                  <div
                    className={`font-mono text-sm font-semibold ${
                      nearbyIncidents.length > 0 ? 'text-[#EF4444]' : 'text-[#22C55E]'
                    }`}
                  >
                    {nearbyIncidents.length}
                  </div>
                  <div className="text-[10px] text-[#94A3B8]">Hub + corridor</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#F1F5F9]">
                  Connected Roads ({nearbyRoads.length})
                </div>
                <div className="divide-y divide-[#263344] border border-[#263344] rounded bg-[#0B1018]/60">
                  {nearbyRoads.map((rd) => (
                    <button
                      key={rd.id}
                      type="button"
                      onClick={() => setSelectedAsset({ kind: 'road', id: rd.id })}
                      className="w-full px-2.5 py-2 flex items-center justify-between text-left hover:bg-[#182332] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs text-[#F1F5F9] truncate">{rd.name}</div>
                        <div className="text-[10px] text-[#94A3B8]">
                          {rd.blocked ? 'CLOSED' : `${rd.currentSpeedKmh} km/h · ${rd.lanesAvailable}/${rd.lanesTotal} lanes`}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs tabular-nums shrink-0 ${
                          rd.blocked
                            ? 'text-[#EF4444]'
                            : rd.congestionLevel >= 0.7
                              ? 'text-orange-400'
                              : rd.congestionLevel >= 0.45
                                ? 'text-[#F59E0B]'
                                : 'text-[#22C55E]'
                        }`}
                      >
                        {rd.blocked ? 'BLK' : `${Math.round(rd.congestionLevel * 100)}%`}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-[10px] font-mono text-[#64748B]">
                {inter.geo.lat.toFixed(4)}, {inter.geo.lng.toFixed(4)} ·{' '}
                {inter.geoVerified ? 'Google Places Verified' : 'Reference Anchor'}
              </div>
            </>
          )}

          {junctionTab === 'traffic' && (
            <div className="space-y-3">
              <IntersectionDiagram intersection={inter} />
              <button
                type="button"
                onClick={() => requestPedestrianCrossing(inter.id)}
                className="w-full py-2 text-xs font-medium rounded border border-[#38BDF8]/50 bg-[#38BDF8]/10 text-[#38BDF8] hover:bg-[#38BDF8]/20 cursor-pointer"
              >
                Request Protected Pedestrian Crossing
              </button>
              <div className="p-2.5 rounded border border-[#263344] bg-[#0B1018]/60 text-[11px] text-[#94A3B8] space-y-1">
                <div>
                  <span className="text-[#F1F5F9] font-medium">Strategy:</span>{' '}
                  {inter.signal.strategy.toUpperCase()} · SIMULATED
                </div>
                <div>
                  <span className="text-[#F1F5F9] font-medium">Last change:</span>{' '}
                  {inter.signal.lastAdjustmentReason}
                </div>
                <div>
                  Max queue observed:{' '}
                  <span className="font-mono text-[#F1F5F9]">{inter.signal.maxQueueObserved}</span> veh
                </div>
              </div>
            </div>
          )}

          {junctionTab === 'transit' && (
            <div className="space-y-3">
              <div className="text-[11px] font-semibold text-[#F1F5F9]">
                Stops at Hub ({nearbyStops.length})
              </div>
              {nearbyStops.length === 0 ? (
                <div className="p-3 rounded border border-[#263344] bg-[#0B1018]/60 text-[#94A3B8] text-[11px]">
                  No bus stop anchored directly at this junction.
                </div>
              ) : (
                <div className="space-y-2">
                  {nearbyStops.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedAsset({ kind: 'bus_stop', id: s.id })}
                      className="w-full p-2.5 rounded border border-[#263344] bg-[#182332]/70 hover:bg-[#1e2d40] text-left cursor-pointer flex items-center justify-between"
                    >
                      <div>
                        <div className="font-medium text-[#F1F5F9]">{s.name}</div>
                        <div className="text-[10px] text-[#94A3B8]">
                          Avg wait {s.avgWaitMin}m · {s.overcrowded ? 'Overcrowded' : 'Normal'}
                        </div>
                      </div>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          s.overcrowded ? 'text-orange-400' : 'text-[#38BDF8]'
                        }`}
                      >
                        {s.waitingPassengers} pax
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="text-[11px] font-semibold text-[#F1F5F9] pt-1">
                Buses Passing Hub ({nearbyBuses.length})
              </div>
              <div className="divide-y divide-[#263344] border border-[#263344] rounded bg-[#0B1018]/60">
                {nearbyBuses.length === 0 ? (
                  <div className="p-3 text-[11px] text-[#94A3B8]">No buses currently approaching.</div>
                ) : (
                  nearbyBuses.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        focusJunction(null);
                        setSelectedAsset({ kind: 'bus', id: b.id });
                      }}
                      className="w-full px-2.5 py-2 flex items-center justify-between hover:bg-[#182332] cursor-pointer text-left"
                    >
                      <div>
                        <div className="text-xs font-medium text-[#F1F5F9]">Bus {b.label}</div>
                        <div className="text-[10px] text-[#94A3B8] capitalize">
                          {b.availability.replace('_', ' ')} · {Math.round(b.speedKmh ?? 22)} km/h
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-[#38BDF8] tabular-nums">
                        {b.occupancy}/{b.capacity}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {junctionTab === 'emergency' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#F1F5F9]">
                  Incidents ({nearbyIncidents.length})
                </span>
                <button
                  type="button"
                  onClick={() => setActiveSection('emergency')}
                  className="text-[11px] text-[#38BDF8] hover:underline cursor-pointer"
                >
                  Open Console
                </button>
              </div>
              {nearbyIncidents.length === 0 ? (
                <div className="p-3 rounded border border-[#263344] bg-[#0B1018]/60 text-[11px] text-[#94A3B8]">
                  No active incidents near {inter.name}.
                </div>
              ) : (
                nearbyIncidents.map((inc) => (
                  <div
                    key={inc.id}
                    className="p-2.5 rounded border border-[#EF4444]/40 bg-red-950/20 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          focusJunction(null);
                          setSelectedAsset({ kind: 'incident', id: inc.id });
                        }}
                        className="text-left text-xs font-semibold text-[#F1F5F9] hover:text-[#38BDF8] cursor-pointer"
                      >
                        {inc.id}: {inc.title}
                      </button>
                      <span className="font-mono text-xs text-[#EF4444] shrink-0">
                        U:{inc.urgency.weightedScore}
                      </span>
                    </div>
                    <div className="text-[10px] text-[#94A3B8]">
                      Sev {inc.severity}/5 · {inc.peopleAffected} pax ·{' '}
                      <span className="capitalize">{inc.status.replace('_', ' ')}</span>
                    </div>
                  </div>
                ))
              )}

              <div className="text-[11px] font-semibold text-[#F1F5F9] pt-1">
                Nearby Units ({nearbyResources.length})
              </div>
              <div className="divide-y divide-[#263344] border border-[#263344] rounded bg-[#0B1018]/60">
                {nearbyResources.map((res) => (
                  <div key={res.id} className="px-2.5 py-2 flex items-center justify-between">
                    <div>
                      <div className="text-xs font-medium text-[#F1F5F9]">{res.callsign}</div>
                      <div className="text-[10px] text-[#94A3B8] capitalize">
                        {res.status.replace('_', ' ')}
                        {res.etaMin !== undefined ? ` · ETA ${res.etaMin}m` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleResourceAvailability(res.id)}
                      className="text-[10px] text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      {res.available ? 'Offline' : 'Online'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {junctionTab === 'decisions' && (
            <div className="space-y-2">
              {junctionDecisions.length === 0 ? (
                <div className="p-3 rounded border border-[#263344] bg-[#0B1018]/60 text-[11px] text-[#94A3B8]">
                  No pending operator decisions for {inter.name}.
                </div>
              ) : (
                junctionDecisions.map((d) => (
                  <div
                    key={d.id}
                    className="p-2.5 rounded border border-[#F59E0B]/40 bg-amber-950/15 space-y-2"
                  >
                    <div className="text-xs font-medium text-[#F1F5F9]">{d.recommendedAction}</div>
                    <div className="text-[10px] text-[#94A3B8]">{d.estimatedBenefit}</div>
                    <div className="flex items-center gap-1.5">
                      {d.requiresApproval && (
                        <button
                          type="button"
                          onClick={() => handleApproveDecision(d.id)}
                          className="px-2 py-1 text-[10px] font-semibold rounded bg-[#22C55E] hover:bg-green-400 text-[#0B1018] cursor-pointer"
                        >
                          Approve
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDecisionModalId(d.id)}
                        className="px-2 py-1 text-[10px] rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
                      >
                        Explain
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </aside>
    );
  }

  // --- LEGACY ZONE FOCUS FALLBACK (if triggered via older events) ---
  if (focusedZoneId && state.zones[focusedZoneId]) {
    const zone = state.zones[focusedZoneId];
    const zoneIntersections = zone.intersectionIds
      .map((id) => state.intersections[id])
      .filter(Boolean);
    return (
      <aside className="w-full xl:w-[368px] shrink-0 bg-[#111925] border-l border-[#263344] flex flex-col overflow-hidden">
        <div className="p-3 border-b border-[#263344] flex items-center justify-between">
          <button
            type="button"
            onClick={() => focusZone(null)}
            className="flex items-center gap-1 text-xs text-[#38BDF8] hover:text-sky-300 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>City Overview</span>
          </button>
          {zone.alertLevel !== 'normal' && !zone.acknowledged && (
            <button
              type="button"
              onClick={() => acknowledgeZoneAlert(zone.id)}
              className="text-[10px] px-2 py-0.5 rounded border border-[#EF4444]/50 text-red-200 cursor-pointer"
            >
              Ack
            </button>
          )}
        </div>
        <div className="p-3 space-y-2 overflow-y-auto flex-1">
          <h2 className="text-sm font-semibold text-[#F1F5F9]">{zone.name}</h2>
          <p className="text-[11px] text-[#94A3B8]">Select a junction inside this area:</p>
          <div className="space-y-1.5">
            {zoneIntersections.map((j) => (
              <button
                key={j.id}
                type="button"
                onClick={() => focusJunction(j.id)}
                className="w-full p-2.5 rounded border border-[#263344] bg-[#182332] hover:bg-[#1e2d40] flex items-center justify-between text-left cursor-pointer"
              >
                <span className="text-xs font-medium text-[#F1F5F9]">{j.name}</span>
                <span
                  className="font-mono text-xs tabular-nums"
                  style={{ color: getRiskColor(j.risk?.alertLevel ?? 'normal') }}
                >
                  {Math.round(j.risk?.score ?? 0)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </aside>
    );
  }

  // --- VEHICLE / ASSET DETAIL VIEW ---
  if (selectedAsset && selectedAsset.kind !== 'zone') {
    const isFollowingBus =
      selectedAsset.kind === 'bus' &&
      followVehicle?.kind === 'bus' &&
      followVehicle.id === selectedAsset.id;
    const isFollowingRes =
      selectedAsset.kind === 'resource' &&
      followVehicle?.kind === 'resource' &&
      followVehicle.id === selectedAsset.id;

    return (
      <aside className="w-full xl:w-[368px] shrink-0 bg-[#111925] border-l border-[#263344] flex flex-col overflow-hidden">
        <div className="px-3.5 py-3 border-b border-[#263344] flex items-center justify-between bg-[#0B1018]/40">
          <span className="text-xs font-semibold text-[#F1F5F9] capitalize">
            {selectedAsset.kind.replace('_', ' ')} Focus
          </span>
          <button
            type="button"
            onClick={clearSelection}
            aria-label="Close asset detail"
            className="p-1 text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
          {selectedAsset.kind === 'intersection' && state.intersections[selectedAsset.id] && (() => {
            const inter = state.intersections[selectedAsset.id];
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">{inter.name}</h3>
                    <p className="text-[11px] text-[#94A3B8]">
                      {inter.signal.strategy.toUpperCase()} signal · SIMULATED
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => focusJunction(inter.id)}
                    className="px-2 py-1 text-[10px] font-semibold rounded bg-[#38BDF8] text-[#0B1018] cursor-pointer"
                  >
                    Full Hub View
                  </button>
                </div>
                <IntersectionDiagram intersection={inter} />
                <button
                  type="button"
                  onClick={() => requestPedestrianCrossing(inter.id)}
                  className="w-full py-2 text-xs font-medium rounded border border-[#38BDF8]/50 bg-[#38BDF8]/10 text-[#38BDF8] hover:bg-[#38BDF8]/20 cursor-pointer"
                >
                  Request Protected Pedestrian Crossing
                </button>
              </div>
            );
          })()}

          {selectedAsset.kind === 'bus' && state.buses[selectedAsset.id] && (() => {
            const bus = state.buses[selectedAsset.id];
            const route = state.routes[bus.routeId];
            const pct = Math.round((bus.occupancy / Math.max(1, bus.capacity)) * 100);
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">Bus {bus.label}</h3>
                    <p className="text-[11px] text-[#94A3B8]">
                      Route {route?.code} · {route?.name} · SIMULATED
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFollowVehicle(isFollowingBus ? null : { kind: 'bus', id: bus.id })
                    }
                    className={`flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded border cursor-pointer ${
                      isFollowingBus
                        ? 'bg-[#38BDF8] text-[#0B1018] border-[#38BDF8]'
                        : 'bg-[#182332] text-[#F1F5F9] border-[#263344] hover:bg-[#1e2d40]'
                    }`}
                  >
                    <Compass className="w-3 h-3" />
                    <span>{isFollowingBus ? 'Following' : 'Follow'}</span>
                  </button>
                </div>
                <div className="p-3 rounded border border-[#263344] bg-[#182332]/70 space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#94A3B8]">Occupancy</span>
                    <span className="font-mono tabular-nums text-[#F1F5F9]">
                      {bus.occupancy} / {bus.capacity} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-[#0B1018] rounded overflow-hidden">
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: pct >= 90 ? '#EF4444' : pct >= 70 ? '#F59E0B' : '#22C55E',
                      }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                    <div>
                      <span className="text-[#94A3B8] block text-[10px]">Speed</span>
                      <span className="font-mono text-[#F1F5F9]">
                        {Math.round(bus.speedKmh ?? 22)} km/h
                      </span>
                    </div>
                    <div>
                      <span className="text-[#94A3B8] block text-[10px]">Heading</span>
                      <span className="font-mono text-[#F1F5F9]">
                        {Math.round(bus.headingDeg ?? 0)}°
                      </span>
                    </div>
                    <div>
                      <span className="text-[#94A3B8] block text-[10px]">Next Hub</span>
                      <span className="text-[#F1F5F9] truncate block">
                        {state.intersections[bus.nextNodeId]?.name.replace(' Junction', '') ??
                          bus.nextNodeId}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#94A3B8] block text-[10px]">Distance</span>
                      <span className="font-mono text-[#F1F5F9]">{bus.distanceTraveledKm} km</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {selectedAsset.kind === 'resource' && state.resources[selectedAsset.id] && (() => {
            const res = state.resources[selectedAsset.id];
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#F1F5F9]">
                      {res.callsign} ({res.id})
                    </h3>
                    <p className="text-[11px] text-[#94A3B8] capitalize">
                      {res.type} · SIMULATED
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFollowVehicle(isFollowingRes ? null : { kind: 'resource', id: res.id })
                    }
                    className={`flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded border cursor-pointer ${
                      isFollowingRes
                        ? 'bg-[#3B82F6] text-white border-[#3B82F6]'
                        : 'bg-[#182332] text-[#F1F5F9] border-[#263344] hover:bg-[#1e2d40]'
                    }`}
                  >
                    <Compass className="w-3 h-3" />
                    <span>{isFollowingRes ? 'Following' : 'Follow'}</span>
                  </button>
                </div>
                <div className="p-3 rounded border border-[#263344] bg-[#182332]/70 space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Status</span>
                    <span className="text-[#F1F5F9] font-medium capitalize">
                      {res.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Capacity</span>
                    <span className="font-mono text-[#F1F5F9]">{res.capacity} patients</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Speed / Heading</span>
                    <span className="font-mono text-[#F1F5F9]">
                      {Math.round(res.speedKmh ?? 0)} km/h · {Math.round(res.headingDeg ?? 0)}°
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#94A3B8]">Assignment</span>
                    <span className="font-mono text-[#38BDF8]">
                      {res.assignedIncidentId ?? 'Standby'}
                    </span>
                  </div>
                  {res.etaMin !== undefined && (
                    <div className="flex justify-between">
                      <span className="text-[#94A3B8]">ETA</span>
                      <span className="font-mono text-[#22C55E]">{res.etaMin} min</span>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => toggleResourceAvailability(res.id)}
                  className="w-full py-2 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
                >
                  {res.available ? 'Mark Unavailable (Maintenance)' : 'Restore to Available'}
                </button>
              </div>
            );
          })()}

          {selectedAsset.kind === 'bus_stop' && state.busStops[selectedAsset.id] && (() => {
            const stop = state.busStops[selectedAsset.id];
            return (
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">{stop.name}</h3>
                  <p className="text-[11px] text-[#94A3B8]">{stop.dataSource}</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
                    <div className="text-[10px] text-[#94A3B8]">Waiting</div>
                    <div
                      className={`text-lg font-mono font-semibold tabular-nums ${
                        stop.overcrowded ? 'text-orange-400' : 'text-[#38BDF8]'
                      }`}
                    >
                      {stop.waitingPassengers} pax
                    </div>
                  </div>
                  <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
                    <div className="text-[10px] text-[#94A3B8]">Avg Wait</div>
                    <div className="text-lg font-mono font-semibold tabular-nums text-[#F1F5F9]">
                      {stop.avgWaitMin}m
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection('transit')}
                  className="w-full py-2 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
                >
                  Open Transit Intelligence
                </button>
              </div>
            );
          })()}

          {selectedAsset.kind === 'incident' && state.incidents[selectedAsset.id] && (() => {
            const inc = state.incidents[selectedAsset.id];
            return (
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">
                    {inc.id}: {inc.title}
                  </h3>
                  <p className="text-[11px] text-[#94A3B8] capitalize">
                    {inc.type.replace('_', ' ')} · {inc.reportedTimeLabel}
                  </p>
                </div>
                <div className="p-3 rounded border border-[#EF4444]/40 bg-red-950/20 space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-red-200">Prototype Urgency Score</span>
                    <span className="font-mono text-sm font-semibold text-[#EF4444] tabular-nums">
                      {inc.urgency.weightedScore} / 100
                    </span>
                  </div>
                  <div className="flex justify-between text-[#94A3B8]">
                    <span>Severity {inc.severity}/5</span>
                    <span>Escalation {Math.round(inc.escalationRisk * 100)}%</span>
                    <span>{inc.peopleAffected} pax</span>
                  </div>
                </div>
                {inc.plannedRoute && (
                  <div className="p-2.5 rounded border border-[#3B82F6]/40 bg-blue-950/20 text-[11px] space-y-1">
                    <div className="font-semibold text-[#38BDF8]">Recommended Response Corridor</div>
                    <div className="text-[#F1F5F9]">
                      ETA <span className="font-mono">{inc.plannedRoute.travelTimeMin} min</span> ·{' '}
                      <span className="font-mono">{inc.plannedRoute.distanceKm} km</span> ·{' '}
                      {inc.plannedRoute.signalizedIntersections.length} signals
                    </div>
                    <div className="text-[#94A3B8]">{inc.plannedRoute.reason}</div>
                  </div>
                )}
                {inc.status !== 'resolved' && (
                  <button
                    type="button"
                    onClick={() => resolveIncident(inc.id)}
                    className="w-full py-2 text-xs font-semibold rounded bg-[#22C55E] hover:bg-green-400 text-[#0B1018] cursor-pointer"
                  >
                    Resolve Incident &amp; Release Unit
                  </button>
                )}
              </div>
            );
          })()}

          {selectedAsset.kind === 'road' && state.roads[selectedAsset.id] && (() => {
            const road = state.roads[selectedAsset.id];
            return (
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">{road.name}</h3>
                  <p className="text-[11px] text-[#94A3B8]">
                    {road.distanceKm} km · {road.dataSource}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2 rounded border border-[#263344] bg-[#182332]/70">
                    <div className="text-[#94A3B8]">Congestion</div>
                    <div className="font-mono text-base text-[#F1F5F9]">
                      {Math.round(road.congestionLevel * 100)}%
                    </div>
                  </div>
                  <div className="p-2 rounded border border-[#263344] bg-[#182332]/70">
                    <div className="text-[#94A3B8]">Est. Speed</div>
                    <div className="font-mono text-base text-[#F1F5F9]">
                      {road.currentSpeedKmh} km/h
                    </div>
                  </div>
                  <div className="p-2 rounded border border-[#263344] bg-[#182332]/70">
                    <div className="text-[#94A3B8]">Lanes Open</div>
                    <div className="font-mono text-base text-[#F1F5F9]">
                      {road.lanesAvailable}/{road.lanesTotal}
                    </div>
                  </div>
                  <div className="p-2 rounded border border-[#263344] bg-[#182332]/70">
                    <div className="text-[#94A3B8]">Travel Time</div>
                    <div className="font-mono text-base text-[#F1F5F9]">
                      {road.blocked ? 'Blocked' : `${road.travelTimeMin}m`}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => toggleRoadBlock(road.id)}
                    className={`w-full py-2 text-xs font-semibold rounded cursor-pointer ${
                      road.blocked
                        ? 'bg-[#22C55E] hover:bg-green-400 text-[#0B1018]'
                        : 'bg-[#EF4444] hover:bg-red-500 text-white'
                    }`}
                  >
                    {road.blocked ? 'Reopen Road Segment' : 'Block Road Segment'}
                  </button>
                  {!road.blocked && (
                    <button
                      type="button"
                      onClick={() => toggleRoadLane(road.id)}
                      className="w-full py-2 text-xs font-medium rounded border border-[#263344] bg-[#182332] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
                    >
                      {road.lanesAvailable < road.lanesTotal
                        ? 'Reopen Closed Lane'
                        : 'Simulate Lane Closure'}
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {selectedAsset.kind === 'hospital' && state.hospitals[selectedAsset.id] && (() => {
            const h = state.hospitals[selectedAsset.id];
            return (
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#F1F5F9]">{h.name}</h3>
                  <p className="text-[11px] text-[#94A3B8]">Simulated hospital capacity · AP</p>
                </div>
                <div className="p-3 rounded border border-[#263344] bg-[#182332]/70 flex justify-between items-center">
                  <span className="text-[#94A3B8]">Trauma Beds Available</span>
                  <span className="font-mono text-lg text-[#38BDF8] tabular-nums">
                    {h.traumaBedsAvailable} / {h.totalBeds}
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
      </aside>
    );
  }

  // --- DEFAULT CITYWIDE SUMMARY (12 MONITORED JUNCTIONS) ---
  const junctions = Object.values(state.intersections).sort(
    (a, b) => (b.risk?.score ?? 0) - (a.risk?.score ?? 0)
  );
  const criticalJunctions = junctions.filter((j) => j.risk?.alertLevel === 'critical');
  const pendingDecisions = state.decisions.filter(
    (d) => d.status === 'pending_approval' || d.status === 'recommended'
  );
  const availAmb = Object.values(state.resources).filter(
    (r) => r.available && r.status === 'available'
  ).length;
  const totalAmb = Object.values(state.resources).length;
  const openIncidents = Object.values(state.incidents).filter((i) => i.status !== 'resolved').length;

  return (
    <aside className="w-full xl:w-[368px] shrink-0 bg-[#111925] border-l border-[#263344] flex flex-col overflow-hidden">
      <div className="px-3.5 py-3 border-b border-[#263344] flex items-center justify-between bg-[#0B1018]/40">
        <div>
          <h2 className="text-sm font-semibold text-[#F1F5F9]">Network Intelligence</h2>
          <p className="text-[11px] text-[#94A3B8]">
            {junctions.length} monitored hubs · click map to focus
          </p>
        </div>
        <div className="text-right">
          <div className="text-xl font-mono font-semibold tabular-nums text-[#F1F5F9] leading-none">
            {state.metrics.overallRiskScore}
          </div>
          <div className="text-[9px] uppercase tracking-wider text-[#94A3B8] mt-0.5">Avg Risk</div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3.5">
        {/* Critical Junction Overrides */}
        {criticalJunctions.length > 0 && (
          <section className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#EF4444]">
              <ShieldAlert className="w-4 h-4" />
              <span>Critical Junctions ({criticalJunctions.length})</span>
            </div>
            {criticalJunctions.map((j) => (
              <div
                key={j.id}
                className="p-2.5 rounded border border-[#EF4444]/50 bg-red-950/30 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-red-100 truncate">{j.name}</span>
                  <span className="font-mono text-xs text-red-300 tabular-nums shrink-0">
                    {Math.round(j.risk?.score ?? 0)}
                  </span>
                </div>
                <p className="text-[11px] text-red-200/85 leading-snug">
                  {j.risk?.primaryFactor ?? 'Critical operational risk detected.'}
                </p>
                <button
                  type="button"
                  onClick={() => focusJunction(j.id)}
                  className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded bg-[#EF4444] hover:bg-red-500 text-white cursor-pointer"
                >
                  <MapPin className="w-3 h-3" />
                  <span>Focus Hub</span>
                </button>
              </div>
            ))}
          </section>
        )}

        {/* Operational KPIs */}
        <section className="grid grid-cols-2 gap-2">
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
            <div className="text-[10px] text-[#94A3B8]">Ambulances Ready</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-[#38BDF8]">
              {availAmb} / {totalAmb}
            </div>
          </div>
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
            <div className="text-[10px] text-[#94A3B8]">Open Incidents</div>
            <div
              className={`text-lg font-mono font-semibold tabular-nums ${
                openIncidents > 0 ? 'text-[#EF4444]' : 'text-[#22C55E]'
              }`}
            >
              {openIncidents}
            </div>
          </div>
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
            <div className="text-[10px] text-[#94A3B8]">Avg Bus Wait</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-[#F1F5F9]">
              {state.metrics.avgPassengerWaitMin}m
            </div>
          </div>
          <div className="p-2.5 rounded border border-[#263344] bg-[#182332]/70">
            <div className="text-[10px] text-[#94A3B8]">Avg Congestion</div>
            <div className="text-lg font-mono font-semibold tabular-nums text-[#F1F5F9]">
              {state.metrics.avgCongestionPct}%
            </div>
          </div>
        </section>

        {/* Ranked Junction Hubs */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#F1F5F9]">
              Monitored Junctions ({junctions.length})
            </span>
            <button
              type="button"
              onClick={() => setActiveSection('traffic')}
              className="text-[10px] text-[#38BDF8] hover:underline cursor-pointer"
            >
              Table View
            </button>
          </div>
          <div className="divide-y divide-[#263344]/70 border border-[#263344] rounded bg-[#0B1018]/60 max-h-60 overflow-y-auto">
            {junctions.map((j) => {
              const color = getRiskColor(j.risk?.alertLevel ?? 'normal');
              return (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => focusJunction(j.id)}
                  className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#182332] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#F1F5F9] truncate">{j.name}</div>
                    <div className="text-[10px] text-[#94A3B8] truncate">
                      {j.risk?.primaryFactor ?? 'Normal flow'} · {j.signal.currentPhase}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums shrink-0" style={{ color }}>
                    {Math.round(j.risk?.score ?? 0)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Approval Queue */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#F1F5F9]">
              Pending Approvals ({pendingDecisions.length})
            </span>
            <button
              type="button"
              onClick={() => setActiveSection('decisions')}
              className="text-[10px] text-[#38BDF8] hover:underline cursor-pointer"
            >
              History
            </button>
          </div>
          {pendingDecisions.length === 0 ? (
            <div className="p-2.5 rounded border border-[#263344] bg-[#0B1018]/60 text-[11px] text-[#94A3B8]">
              No pending approvals. Load a scenario from the bottom dock or report an incident.
            </div>
          ) : (
            <div className="space-y-2">
              {pendingDecisions.slice(0, 4).map((d) => (
                <div
                  key={d.id}
                  className="p-2.5 rounded border border-[#263344] bg-[#182332]/70 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-medium text-[#F1F5F9] leading-snug">
                      {d.recommendedAction}
                    </div>
                    <span className="text-[9px] font-mono text-[#94A3B8] shrink-0 uppercase">
                      {d.sourceEngine}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#94A3B8] line-clamp-2">
                    {d.estimatedBenefit}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {d.requiresApproval && (
                      <button
                        type="button"
                        onClick={() => handleApproveDecision(d.id)}
                        className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded bg-[#22C55E] hover:bg-green-400 text-[#0B1018] cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>Approve</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDecisionModalId(d.id)}
                      className="flex items-center gap-1 px-2 py-1 text-[10px] rounded border border-[#263344] bg-[#111925] text-[#F1F5F9] hover:bg-[#1e2d40] cursor-pointer"
                    >
                      <HelpCircle className="w-3 h-3" />
                      <span>Why?</span>
                    </button>
                    {d.requiresApproval && (
                      <button
                        type="button"
                        onClick={() => handleRejectDecision(d.id)}
                        className="px-2 py-1 text-[10px] rounded text-[#94A3B8] hover:text-[#EF4444] cursor-pointer"
                      >
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Active Plan Diffs */}
        {state.activePlanDiff.length > 0 && (
          <section className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F59E0B]">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Latest Replan Changes</span>
            </div>
            <ul className="space-y-1 text-[11px] text-[#F1F5F9] p-2.5 rounded border border-[#F59E0B]/30 bg-amber-950/15">
              {state.activePlanDiff.map((line, i) => (
                <li key={i} className="font-mono">
                  {line}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}
