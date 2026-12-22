import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Layers,
  Maximize2,
  Navigation,
  RotateCcw,
  Satellite,
  Map as MapIcon,
  Mountain,
  AlertTriangle,
} from 'lucide-react';
import { useCity } from '../store/cityStore';
import type { MapLayerVisibility, SchematicPoint } from '../types/city';
import { getRiskColor } from '../engines/riskEngine';
import { GoogleCityMap } from './GoogleCityMap';

const LAYER_LABELS: Array<{ key: keyof MapLayerVisibility; label: string }> = [
  { key: 'junctions', label: 'Junctions' },
  { key: 'liveTraffic', label: 'Live Traffic Layer' },
  { key: 'congestion', label: 'Sim Congestion' },
  { key: 'signals', label: 'Traffic Signals' },
  { key: 'busStops', label: 'Bus Stops' },
  { key: 'passengerDemand', label: 'Passenger Demand' },
  { key: 'buses', label: 'Buses' },
  { key: 'ambulances', label: 'Ambulances' },
  { key: 'hospitals', label: 'Hospitals' },
  { key: 'incidents', label: 'Incidents' },
  { key: 'corridors', label: 'Emergency Corridors' },
  { key: 'roadClosures', label: 'Road Closures' },
];

function roadStrokeColor(congestion: number, blocked: boolean, showCongestion: boolean): string {
  if (blocked) return '#EF4444';
  if (!showCongestion) return '#334155';
  if (congestion >= 0.78) return '#EF4444';
  if (congestion >= 0.56) return '#F97316';
  if (congestion >= 0.36) return '#F59E0B';
  return '#22C55E';
}

function SchematicFallbackMap() {
  const {
    state,
    layers,
    selectedAsset,
    setSelectedAsset,
    focusedJunctionId,
    focusJunction,
    reportIncidentMode,
    setReportIncidentMode,
    reportIncident,
    notify,
  } = useCity();

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const viewBox = useMemo(() => {
    const focused = focusedJunctionId ? state.intersections[focusedJunctionId] : null;
    const base = focused
      ? { x: focused.pos.x - 200, y: focused.pos.y - 130, w: 400, h: 260 }
      : { x: 0, y: 0, w: 1000, h: 640 };
    const vw = base.w / zoom;
    const vh = base.h / zoom;
    const cx = base.x + base.w / 2 + pan.x;
    const cy = base.y + base.h / 2 + pan.y;
    return `${cx - vw / 2} ${cy - vh / 2} ${vw} ${vh}`;
  }, [focusedJunctionId, state.intersections, zoom, pan]);

  // Reset pan/zoom when operator explicitly selects/clears a focused junction
  useEffect(() => {
    setPan({ x: 0, y: 0 });
    setZoom(1);
  }, [focusedJunctionId]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('button, [data-interactive="true"]')) return;
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging || !dragStart.current) return;
    const scale = (focusedJunctionId ? 0.45 : 1.0) / zoom;
    setPan({
      x: dragStart.current.px - (e.clientX - dragStart.current.x) * scale,
      y: dragStart.current.py - (e.clientY - dragStart.current.y) * scale,
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragStart.current = null;
  };

  const activeCorridors = useMemo(() => {
    return Object.values(state.incidents)
      .filter((i) => i.status !== 'resolved' && i.plannedRoute && i.plannedRoute.nodeSequence.length >= 2)
      .map((i) => ({
        incidentId: i.id,
        active: i.status === 'dispatched' || i.status === 'on_scene',
        nodes: i.plannedRoute!.nodeSequence,
      }));
  }, [state.incidents]);

  return (
    <svg
      viewBox={viewBox}
      className={`w-full h-full ${reportIncidentMode ? 'cursor-crosshair' : dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      role="img"
      aria-label={`${state.config.cityName} schematic digital twin map with 12 monitored junctions`}
    >
      <defs>
        <pattern id="ns-grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#152030" strokeWidth="0.7" />
        </pattern>
      </defs>
      <rect x="-400" y="-400" width="1800" height="1440" fill="url(#ns-grid)" />

      {/* Bay of Bengal subtle coastline orientation cue for Visakhapatnam */}
      {state.config.cityId === 'visakhapatnam' && (
        <path
          d="M 940 -80 Q 870 180 790 360 Q 720 490 610 690 L 1180 690 L 1180 -80 Z"
          fill="#0d1b2d"
          stroke="#1b3554"
          strokeWidth="1"
          opacity="0.75"
        />
      )}

      {/* Road Network Edges */}
      {(layers.roads || layers.congestion || layers.roadClosures) &&
        Object.values(state.roads).map((road) => {
          if (road.blocked && !layers.roadClosures) return null;
          const a = state.nodes[road.from]?.pos;
          const b = state.nodes[road.to]?.pos;
          if (!a || !b) return null;
          const selected = selectedAsset?.kind === 'road' && selectedAsset.id === road.id;
          const stroke = roadStrokeColor(road.congestionLevel, road.blocked, layers.congestion);
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          return (
            <g
              key={road.id}
              data-interactive="true"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedAsset({ kind: 'road', id: road.id });
              }}
              style={{ cursor: 'pointer' }}
            >
              <line
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={selected ? '#38BDF8' : stroke}
                strokeWidth={selected ? 7 : road.blocked ? 4.5 : 2.8 + road.congestionLevel * 2.5}
                strokeOpacity={road.blocked ? 0.95 : 0.72}
                strokeLinecap="round"
                strokeDasharray={road.blocked ? '7 5' : undefined}
              />
              {road.blocked && (
                <g transform={`translate(${mx}, ${my})`}>
                  <circle r="9" fill="#450a0a" stroke="#EF4444" strokeWidth="1.6" />
                  <path d="M -3.5 -3.5 L 3.5 3.5 M 3.5 -3.5 L -3.5 3.5" stroke="#FCA5A5" strokeWidth="1.8" />
                </g>
              )}
            </g>
          );
        })}

      {/* Emergency Corridors */}
      {layers.corridors &&
        activeCorridors.map((corr) => {
          const pts = corr.nodes
            .map((nid) => state.nodes[nid]?.pos)
            .filter((p): p is SchematicPoint => Boolean(p));
          if (pts.length < 2) return null;
          return (
            <polyline
              key={corr.incidentId}
              points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke={corr.active ? '#3B82F6' : '#38BDF8'}
              strokeWidth={corr.active ? 5 : 3}
              strokeDasharray={corr.active ? '10 4' : '6 5'}
              strokeOpacity="0.9"
              pointerEvents="none"
            />
          );
        })}

      {/* Monitoring radius ring for focused junction */}
      {focusedJunctionId && state.intersections[focusedJunctionId] && (
        <circle
          cx={state.intersections[focusedJunctionId].pos.x}
          cy={state.intersections[focusedJunctionId].pos.y}
          r="56"
          fill={getRiskColor(state.intersections[focusedJunctionId].risk?.alertLevel ?? 'normal')}
          fillOpacity="0.09"
          stroke={getRiskColor(state.intersections[focusedJunctionId].risk?.alertLevel ?? 'normal')}
          strokeWidth="1.5"
          strokeDasharray="4 4"
          pointerEvents="none"
        />
      )}

      {/* Hospitals */}
      {layers.hospitals &&
        Object.values(state.hospitals).map((h) => (
          <g
            key={h.id}
            data-interactive="true"
            transform={`translate(${h.pos.x}, ${h.pos.y})`}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedAsset({ kind: 'hospital', id: h.id });
            }}
            style={{ cursor: 'pointer' }}
          >
            <rect x="-10" y="-10" width="20" height="20" rx="3" fill="#0c2640" stroke="#38BDF8" strokeWidth="1.5" />
            <text x="0" y="3.5" textAnchor="middle" fill="#BAE6FD" fontSize="10" fontWeight="700">
              H
            </text>
          </g>
        ))}

      {/* 12 Monitored Junction Hubs */}
      {layers.junctions &&
        Object.values(state.intersections).map((inter) => {
          const level = inter.risk?.alertLevel ?? 'normal';
          const color = getRiskColor(level);
          const selected =
            selectedAsset?.kind === 'intersection' && selectedAsset.id === inter.id;
          const phase = inter.signal.currentPhase;
          const nsColor = phase === 'NS_GREEN' ? '#22C55E' : phase === 'NS_YELLOW' ? '#F59E0B' : '#EF4444';
          const ewColor = phase === 'EW_GREEN' ? '#22C55E' : phase === 'EW_YELLOW' ? '#F59E0B' : '#EF4444';
          const incCount = Object.values(state.incidents).filter(
            (i) => i.nodeId === inter.id && i.status !== 'resolved'
          ).length;

          return (
            <g
              key={inter.id}
              data-interactive="true"
              transform={`translate(${inter.pos.x}, ${inter.pos.y})`}
              onClick={(e) => {
                e.stopPropagation();
                if (reportIncidentMode) {
                  reportIncident({
                    title: `Field incident near ${inter.name}`,
                    type: 'road_accident',
                    nodeId: inter.id,
                    zoneId: inter.zoneId,
                    severity: 4,
                    escalationRisk: 0.72,
                    peopleAffected: 3,
                    requiredResourceType: 'ambulance',
                    requiredCapacity: 1,
                  });
                  setReportIncidentMode(false);
                  notify('success', `Incident reported at ${inter.name}.`);
                  return;
                }
                focusJunction(inter.id);
              }}
              style={{ cursor: 'pointer' }}
            >
              {level === 'critical' && (
                <circle r="19" fill="none" stroke="#EF4444" strokeWidth="1.6" strokeOpacity="0.65" />
              )}
              <circle
                r={selected ? 13 : 10.5}
                fill="#111925"
                stroke={selected ? '#38BDF8' : color}
                strokeWidth={selected ? 2.6 : 1.8}
              />
              {layers.signals ? (
                <>
                  <rect x="-1.8" y="-6.5" width="3.6" height="13" rx="1" fill={nsColor} />
                  <rect x="-6.5" y="-1.8" width="13" height="3.6" rx="1" fill={ewColor} />
                </>
              ) : (
                <circle r="4" fill={color} />
              )}
              {incCount > 0 && (
                <g transform="translate(10, -10)">
                  <circle r="7" fill="#DC2626" stroke="#0B1018" strokeWidth="1.2" />
                  <text y="3" textAnchor="middle" fill="#FFFFFF" fontSize="8" fontWeight="700">
                    {incCount}
                  </text>
                </g>
              )}
              <text
                x="0"
                y="23"
                textAnchor="middle"
                fill="#F1F5F9"
                stroke="#0B1018"
                strokeWidth="4"
                paintOrder="stroke"
                fontSize="9.5"
                fontWeight="600"
              >
                {inter.name.replace(' Junction', '')}{' '}
              </text>
            </g>
          );
        })}

      {/* Bus Stops */}
      {layers.busStops &&
        Object.values(state.busStops).map((stop) => (
          <g
            key={stop.id}
            data-interactive="true"
            transform={`translate(${stop.pos.x + 17}, ${stop.pos.y - 12})`}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedAsset({ kind: 'bus_stop', id: stop.id });
            }}
            style={{ cursor: 'pointer' }}
          >
            <rect
              x="-9"
              y="-6.5"
              width="18"
              height="13"
              rx="2"
              fill={stop.overcrowded ? '#7C2D12' : '#111925'}
              stroke={stop.overcrowded ? '#F97316' : '#38BDF8'}
              strokeWidth="1.2"
            />
            <text
              x="0"
              y="3"
              textAnchor="middle"
              fill={stop.overcrowded ? '#FED7AA' : '#BAE6FD'}
              fontSize="7.8"
              fontFamily="IBM Plex Mono, monospace"
              fontWeight="600"
            >
              {layers.passengerDemand ? stop.waitingPassengers : 'BS'}
            </text>
          </g>
        ))}

      {/* Simulated Buses */}
      {layers.buses &&
        Object.values(state.buses).map((bus) => {
          const occPct = bus.occupancy / Math.max(1, bus.capacity);
          const fill = occPct >= 0.9 ? '#EF4444' : occPct >= 0.7 ? '#F59E0B' : '#22C55E';
          const selected = selectedAsset?.kind === 'bus' && selectedAsset.id === bus.id;
          return (
            <g
              key={bus.id}
              data-interactive="true"
              transform={`translate(${bus.pos.x}, ${bus.pos.y})`}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedAsset({ kind: 'bus', id: bus.id });
              }}
              style={{ cursor: 'pointer' }}
            >
              <rect
                x="-10"
                y="-5.5"
                width="20"
                height="11"
                rx="2.5"
                fill={fill}
                stroke={selected ? '#FFFFFF' : '#0B1018'}
                strokeWidth={selected ? 2 : 1.1}
              />
              <text
                x="0"
                y="2.8"
                textAnchor="middle"
                fill="#0B1018"
                fontSize="6.8"
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {bus.label}
              </text>
            </g>
          );
        })}

      {/* Simulated Ambulances */}
      {layers.ambulances &&
        Object.values(state.resources).map((res) => {
          const fill =
            res.status === 'unavailable'
              ? '#475569'
              : res.status === 'en_route' || res.status === 'on_scene'
                ? '#3B82F6'
                : '#0284C7';
          return (
            <g
              key={res.id}
              data-interactive="true"
              transform={`translate(${res.pos.x - 14}, ${res.pos.y - 14})`}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedAsset({ kind: 'resource', id: res.id });
              }}
              style={{ cursor: 'pointer' }}
            >
              <circle r="8.5" fill={fill} stroke="#BAE6FD" strokeWidth="1.2" />
              <text
                x="0"
                y="2.8"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="6.8"
                fontWeight="700"
                fontFamily="IBM Plex Mono, monospace"
              >
                {res.callsign}
              </text>
            </g>
          );
        })}

      {/* Active Incidents */}
      {layers.incidents &&
        Object.values(state.incidents)
          .filter((i) => i.status !== 'resolved')
          .map((inc) => {
            const critical = inc.severity >= 4 || inc.urgency.weightedScore >= 70;
            return (
              <g
                key={inc.id}
                data-interactive="true"
                transform={`translate(${inc.pos.x}, ${inc.pos.y - 26})`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedAsset({ kind: 'incident', id: inc.id });
                }}
                style={{ cursor: 'pointer' }}
              >
                <polygon
                  points="0,-11 10,7 -10,7"
                  fill={critical ? '#DC2626' : '#EA580C'}
                  stroke="#FECACA"
                  strokeWidth="1.4"
                />
                <text x="0" y="3.8" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="700">
                  !
                </text>
                <text
                  x="0"
                  y="-14"
                  textAnchor="middle"
                  fill="#FECACA"
                  stroke="#0B1018"
                  strokeWidth="3.5"
                  paintOrder="stroke"
                  fontSize="8.5"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {inc.id}
                </text>
              </g>
            );
          })}
    </svg>
  );
}

export function CityMap() {
  const {
    state,
    layers,
    toggleLayer,
    mapType,
    setMapType,
    focusedJunctionId,
    resetMapOverview,
    followVehicle,
    setFollowVehicle,
    followPausedByUser,
    recenterFollowVehicle,
    requestFitRoute,
    reportIncidentMode,
    setReportIncidentMode,
    focusJunction,
  } = useCity();

  const [layersOpen, setLayersOpen] = useState(false);
  const [mapsRuntimeFailed, setMapsRuntimeFailed] = useState(false);

  const hasBrowserKey = Boolean(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY &&
      String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY).trim().length > 0
  );
  const useLiveGoogleMap = hasBrowserKey && !mapsRuntimeFailed;

  const verifiedCount = Object.values(state.intersections).filter((i) => i.geoVerified).length;
  const totalCount = Object.keys(state.intersections).length;

  return (
    <div
      data-testid="city-map-container"
      className="relative flex-1 min-h-[380px] bg-[#0B1018] overflow-hidden select-none"
    >
      {/* Top-left Status & Mode Indicator */}
      <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
        {focusedJunctionId ? (
          <button
            type="button"
            onClick={resetMapOverview}
            className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#111925]/95 border border-[#38BDF8]/50 text-sky-200 hover:bg-[#182332] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Back to City Overview</span>
          </button>
        ) : (
          <div className="px-2.5 py-1 text-[11px] bg-[#111925]/92 border border-[#263344] rounded text-[#94A3B8] flex items-center gap-1.5">
            <span className="text-[#F1F5F9] font-semibold">{state.config.cityName}</span>
            <span>·</span>
            <span>{totalCount} Hubs</span>
            <span>·</span>
            <span
              className={`font-mono font-semibold ${
                useLiveGoogleMap ? 'text-sky-400' : 'text-amber-300'
              }`}
            >
              {useLiveGoogleMap
                ? verifiedCount > 0
                  ? `GOOGLE MAPS · ${verifiedCount}/${totalCount} PLACES`
                  : 'GOOGLE MAPS LIVE'
                : 'SCHEMATIC FALLBACK · SIMULATED TRACKING'}
            </span>
          </div>
        )}

        {followVehicle && (
          <div className="pointer-events-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFollowVehicle(null)}
              className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded bg-blue-950/90 border border-blue-400/60 text-blue-100 hover:bg-blue-900 cursor-pointer"
            >
              <Crosshair className="w-3 h-3" />
              <span>
                {followPausedByUser
                  ? `Paused · ${followVehicle.id}`
                  : `Following ${followVehicle.id}`} · Exit
              </span>
            </button>
            {followPausedByUser && (
              <button
                type="button"
                onClick={recenterFollowVehicle}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded bg-sky-500 text-[#0B1018] hover:bg-sky-400 cursor-pointer shadow"
              >
                <Navigation className="w-3 h-3" />
                <span>Recenter</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => requestFitRoute(followVehicle.id)}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-[#111925]/95 border border-[#263344] text-slate-200 hover:bg-[#182332] cursor-pointer"
            >
              <Maximize2 className="w-3 h-3 text-[#38BDF8]" />
              <span>Fit Route</span>
            </button>
          </div>
        )}

        {reportIncidentMode && (
          <div className="pointer-events-auto px-2.5 py-1 text-[11px] font-medium rounded bg-red-950/95 border border-red-500 text-red-100 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Click near any junction on the map to report an incident</span>
            <button
              type="button"
              onClick={() => setReportIncidentMode(false)}
              className="underline ml-1 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {/* Top-right Map Controls */}
      <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-1.5">
        <div className="flex items-center gap-1 bg-[#111925]/92 border border-[#263344] rounded p-1">
          <button
            type="button"
            onClick={() => setReportIncidentMode(!reportIncidentMode)}
            aria-label="Report incident on map"
            className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
              reportIncidentMode
                ? 'bg-red-600/30 text-red-200 border border-red-500/50'
                : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182332]'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Report</span>
          </button>
          <span className="w-px h-4 bg-[#263344]" />
          {useLiveGoogleMap && (
            <>
              <button
                type="button"
                onClick={() => setMapType('roadmap')}
                title="Map view"
                aria-label="Map view"
                className={`p-1 rounded cursor-pointer ${
                  mapType === 'roadmap' ? 'bg-sky-500/20 text-sky-300' : 'text-[#94A3B8] hover:bg-[#182332]'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setMapType('satellite')}
                title="Satellite view"
                aria-label="Satellite view"
                className={`p-1 rounded cursor-pointer ${
                  mapType === 'satellite' ? 'bg-sky-500/20 text-sky-300' : 'text-[#94A3B8] hover:bg-[#182332]'
                }`}
              >
                <Satellite className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setMapType('terrain')}
                title="Terrain view"
                aria-label="Terrain view"
                className={`p-1 rounded cursor-pointer ${
                  mapType === 'terrain' ? 'bg-sky-500/20 text-sky-300' : 'text-[#94A3B8] hover:bg-[#182332]'
                }`}
              >
                <Mountain className="w-3.5 h-3.5" />
              </button>
              <span className="w-px h-4 bg-[#263344]" />
            </>
          )}
          <button
            type="button"
            onClick={() => setLayersOpen((v) => !v)}
            aria-label="Toggle map layers"
            aria-expanded={layersOpen}
            className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded cursor-pointer ${
              layersOpen ? 'bg-sky-500/20 text-sky-200' : 'text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182332]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Layers</span>
          </button>
          <button
            type="button"
            onClick={resetMapOverview}
            title="Reset map overview"
            aria-label="Reset map overview"
            className="p-1 text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#182332] rounded cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {layersOpen && (
          <div className="bg-[#111925]/95 border border-[#263344] rounded p-2.5 w-48 grid grid-cols-1 gap-1.5 text-xs shadow-xl">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#94A3B8] pb-1 border-b border-[#263344]">
              Map Layers
            </div>
            {LAYER_LABELS.map((item) => (
              <label key={item.key} className="flex items-center gap-2 text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={layers[item.key]}
                  onChange={() => toggleLayer(item.key)}
                  className="accent-sky-400 rounded"
                />
                <span className="text-[11px]">{item.label}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Compact Junction Quick-Jump Chips + Legend (positioned clearly above Google Maps attribution bar) */}
      <div className="absolute inset-x-3 bottom-8 z-20 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-1 overflow-x-auto max-w-[72%] pointer-events-auto pb-0.5">
          {Object.values(state.intersections)
            .slice(0, 6)
            .map((inter) => {
              const color = getRiskColor(inter.risk?.alertLevel ?? 'normal');
              const active = focusedJunctionId === inter.id;
              return (
                <button
                  key={inter.id}
                  type="button"
                  onClick={() => focusJunction(active ? null : inter.id)}
                  className={`px-2 py-1 text-[10px] font-medium rounded border whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                    active
                      ? 'bg-[#182332] border-[#38BDF8] text-white'
                      : 'bg-[#111925]/92 border-[#263344] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                  <span>{inter.name.replace(' Junction', '')}</span>
                  <span className="font-mono tabular-nums text-[#94A3B8]">
                    {Math.round(inter.risk?.score ?? 0)}
                  </span>
                </button>
              );
            })}
        </div>

        <div className="hidden xl:flex items-center gap-2.5 px-2.5 py-1 bg-[#111925]/92 border border-[#263344] rounded text-[10px] text-[#94A3B8] whitespace-nowrap">
          <span className="flex items-center gap-1">
            <span className="w-2 h-1 rounded bg-[#22C55E]" /> Free
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-1 rounded bg-[#F59E0B]" /> Mod
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-1 rounded bg-[#EF4444]" /> High/Block
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-1 rounded bg-[#3B82F6]" /> Corridor
          </span>
        </div>
      </div>

      {/* Main Map Surface */}
      <div className="w-full h-full">
        {useLiveGoogleMap ? (
          <GoogleCityMap onMapError={() => setMapsRuntimeFailed(true)} />
        ) : (
          <SchematicFallbackMap />
        )}
      </div>
    </div>
  );
}
