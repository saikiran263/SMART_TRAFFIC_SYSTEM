import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { useCity } from '../store/cityStore';
import type { GeoPoint } from '../types/city';
import { getRiskColor } from '../engines/riskEngine';
import {
  computeHeadingDeg,
  computeRouteLengthMeters,
  interpolateAlongPolyline,
} from '../utils/geoInterpolation';

interface LiveMapInnerProps {
  onMapError?: () => void;
}

/**
 * Resolves real Visakhapatnam coordinates via Google Places API (New)
 * Place.searchByText() once per city session (no LLM-invented exact coordinates).
 */
function PlacesCoordinateResolver() {
  const placesLib = useMapsLibrary('places');
  const { state, applyResolvedNodeLocations } = useCity();
  const resolvedCityRef = useRef<string | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const applyRef = useRef(applyResolvedNodeLocations);
  applyRef.current = applyResolvedNodeLocations;

  const cityId = state.config.cityId;

  useEffect(() => {
    if (!placesLib || inFlightRef.current || resolvedCityRef.current === cityId) return;

    const pendingNodes = Object.values(state.nodes).filter(
      (n) => !n.geoVerified && Boolean(n.searchQuery)
    );
    if (pendingNodes.length === 0) {
      resolvedCityRef.current = cityId;
      return;
    }

    let cancelled = false;
    inFlightRef.current = true;
    resolvedCityRef.current = cityId;

    const cacheKey = `nagarsetu_places_v2_${cityId}`;
    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as Array<{
          nodeId: string;
          geo: GeoPoint;
          placeId?: string;
          displayName?: string;
        }>;
        if (Array.isArray(parsed) && parsed.length > 0) {
          applyRef.current(parsed);
          inFlightRef.current = false;
          return;
        }
      }
    } catch {
      // proceed to live Places resolution
    }

    const resolveAll = async () => {
      const updates: Array<{
        nodeId: string;
        geo: GeoPoint;
        placeId?: string;
        displayName?: string;
      }> = [];

      const { Place } = placesLib;
      for (const node of pendingNodes) {
        if (cancelled) break;
        try {
          const { places } = await Place.searchByText({
            textQuery: node.searchQuery!,
            fields: ['id', 'displayName', 'location'],
            maxResultCount: 1,
            region: 'IN',
            language: 'en',
          });
          const match = places?.[0];
          if (match?.location) {
            updates.push({
              nodeId: node.id,
              geo: { lat: match.location.lat(), lng: match.location.lng() },
              placeId: match.id,
              displayName: match.displayName ?? node.name,
            });
          }
        } catch (err) {
          const msg = String(err);
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            break;
          }
        }
      }

      if (!cancelled && updates.length > 0) {
        applyRef.current(updates);
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify(updates));
        } catch {
          // ignore session storage error
        }
      }
      inFlightRef.current = false;
    };

    void resolveAll();

    return () => {
      cancelled = true;
    };
  }, [placesLib, cityId, state.nodes]);

  return null;
}

/**
 * Imperative Google Maps layers stored cleanly in useRef (TrafficLayer, Polylines, Circles).
 */
function ImperativeMapOverlays() {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const {
    state,
    layers,
    liveRoutesCache,
    cacheLiveRoute,
    focusedJunctionId,
    setSelectedAsset,
  } = useCity();

  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);
  const roadPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const corridorPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const focusCircleRef = useRef<google.maps.Circle | null>(null);
  const fetchedKeysRef = useRef<Record<string, boolean>>({});
  const inFlightKeysRef = useRef<Record<string, boolean>>({});
  const cacheRouteRef = useRef(cacheLiveRoute);
  cacheRouteRef.current = cacheLiveRoute;

  // Toggle native Google Maps Traffic Layer
  useEffect(() => {
    if (!map) return;
    if (!trafficLayerRef.current) {
      trafficLayerRef.current = new google.maps.TrafficLayer();
    }
    trafficLayerRef.current.setMap(layers.liveTraffic ? map : null);
    return () => {
      trafficLayerRef.current?.setMap(null);
    };
  }, [map, layers.liveTraffic]);

  // Draw road corridor congestion overlays
  useEffect(() => {
    roadPolylinesRef.current.forEach((p) => p.setMap(null));
    roadPolylinesRef.current = [];

    if (!map || (!layers.roads && !layers.congestion && !layers.roadClosures)) return;

    const list: google.maps.Polyline[] = [];
    for (const road of Object.values(state.roads)) {
      if (road.blocked && !layers.roadClosures) continue;
      if (!road.blocked && !layers.congestion && !layers.roads) continue;
      const from = state.nodes[road.from];
      const to = state.nodes[road.to];
      if (!from || !to) continue;

      const cacheKey = `${road.from}->${road.to}`;
      const cached = liveRoutesCache[cacheKey];
      const path = cached?.path ?? [from.geo, to.geo];

      const color = road.blocked
        ? '#EF4444'
        : layers.congestion
          ? road.congestionLevel >= 0.78
            ? '#EF4444'
            : road.congestionLevel >= 0.56
              ? '#F97316'
              : road.congestionLevel >= 0.36
                ? '#F59E0B'
                : '#22C55E'
          : '#334155';

      const line = new google.maps.Polyline({
        path,
        strokeColor: color,
        strokeOpacity: road.blocked ? 0.95 : layers.congestion ? 0.65 : 0.35,
        strokeWeight: road.blocked ? 5 : road.congestionLevel >= 0.6 ? 4 : 2.5,
        map,
        clickable: true,
        zIndex: road.blocked ? 30 : 5,
      });
      line.addListener('click', () => {
        setSelectedAsset({ kind: 'road', id: road.id });
      });
      list.push(line);
    }
    roadPolylinesRef.current = list;

    return () => {
      list.forEach((p) => p.setMap(null));
    };
  }, [
    map,
    state.roads,
    state.nodes,
    layers.roads,
    layers.congestion,
    layers.roadClosures,
    liveRoutesCache,
    setSelectedAsset,
  ]);

  // Draw active emergency corridor polylines & fetch real road paths via Routes SDK
  useEffect(() => {
    corridorPolylinesRef.current.forEach((p) => p.setMap(null));
    corridorPolylinesRef.current = [];
    if (!map || !layers.corridors) return;

    const activeIncidents = Object.values(state.incidents).filter(
      (i) => i.status !== 'resolved' && i.plannedRoute && i.plannedRoute.nodeSequence.length >= 2
    );

    const lines: google.maps.Polyline[] = [];
    for (const inc of activeIncidents) {
      const nodesSeq = inc.plannedRoute!.nodeSequence;
      const routeKey = `CORR:${inc.id}:${nodesSeq.join('-')}`;
      const cached = liveRoutesCache[routeKey];

      const fallbackPath = nodesSeq
        .map((nid) => state.nodes[nid]?.geo)
        .filter((p): p is GeoPoint => Boolean(p));

      const path = cached?.path ?? fallbackPath;
      if (path.length >= 2) {
        const line = new google.maps.Polyline({
          path,
          strokeColor: inc.status === 'dispatched' ? '#3B82F6' : '#38BDF8',
          strokeOpacity: inc.status === 'dispatched' ? 0.95 : 0.72,
          strokeWeight: inc.status === 'dispatched' ? 6 : 4,
          map,
          zIndex: 40,
        });
        lines.push(line);
      }

      // Fetch real road-following polyline once per unique corridor key
      if (
        routesLib &&
        !cached &&
        !fetchedKeysRef.current[routeKey] &&
        !inFlightKeysRef.current[routeKey] &&
        fallbackPath.length >= 2
      ) {
        inFlightKeysRef.current[routeKey] = true;
        const origin = fallbackPath[0];
        const destination = fallbackPath[fallbackPath.length - 1];
        const intermediates = fallbackPath
          .slice(1, -1)
          .map((loc) => ({ location: loc }));

        routesLib.Route.computeRoutes({
          origin,
          destination,
          ...(intermediates.length > 0 ? { intermediates } : {}),
          travelMode: 'DRIVING' as google.maps.TravelMode,
          fields: ['path', 'distanceMeters', 'durationMillis'],
        })
          .then(({ routes }) => {
            fetchedKeysRef.current[routeKey] = true;
            delete inFlightKeysRef.current[routeKey];
            const first = routes?.[0];
            if (first?.path && first.path.length > 1) {
              const pts = first.path.map((p: google.maps.LatLng | google.maps.LatLngLiteral) => ({
                lat: typeof (p as google.maps.LatLng).lat === 'function'
                  ? (p as google.maps.LatLng).lat()
                  : (p as google.maps.LatLngLiteral).lat,
                lng: typeof (p as google.maps.LatLng).lng === 'function'
                  ? (p as google.maps.LatLng).lng()
                  : (p as google.maps.LatLngLiteral).lng,
              }));
              cacheRouteRef.current({
                key: routeKey,
                path: pts,
                distanceMeters: first.distanceMeters ?? 0,
                durationSeconds: Math.round((first.durationMillis ?? 0) / 1000),
                fetchedAt: new Date().toLocaleTimeString(),
                source: 'LIVE',
              });
            }
          })
          .catch((err) => {
            fetchedKeysRef.current[routeKey] = true;
            delete inFlightKeysRef.current[routeKey];
            const msg = String(err);
            if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
              window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            }
          });
      }
    }

    corridorPolylinesRef.current = lines;
    return () => {
      lines.forEach((p) => p.setMap(null));
    };
  }, [map, routesLib, state.incidents, state.nodes, layers.corridors, liveRoutesCache]);

  // Draw monitoring hub radius ring around focused junction (not big city sectors)
  useEffect(() => {
    focusCircleRef.current?.setMap(null);
    focusCircleRef.current = null;
    if (!map || !focusedJunctionId) return;
    const inter = state.intersections[focusedJunctionId];
    if (!inter) return;

    const circle = new google.maps.Circle({
      center: inter.geo,
      radius: inter.monitoringRadiusMeters ?? 650,
      strokeColor: getRiskColor(inter.risk?.alertLevel ?? 'normal'),
      strokeOpacity: 0.75,
      strokeWeight: 1.5,
      fillColor: getRiskColor(inter.risk?.alertLevel ?? 'normal'),
      fillOpacity: 0.08,
      clickable: false,
      map,
    });
    focusCircleRef.current = circle;
    return () => {
      circle.setMap(null);
    };
  }, [map, focusedJunctionId, state.intersections]);

  return null;
}

/**
 * Smooth camera controller that ONLY reacts to explicit operator actions
 * (flyToLocation / resetMapOverview / Follow Vehicle) and never fights pan/zoom.
 */
function CameraController() {
  const map = useMap();
  const { cameraTarget, followVehicle, state } = useCity();
  const lastSeqRef = useRef<number>(0);

  useEffect(() => {
    if (!map || !cameraTarget || cameraTarget.seq === lastSeqRef.current) return;
    lastSeqRef.current = cameraTarget.seq;
    map.panTo(cameraTarget.geo);
    map.setZoom(cameraTarget.zoom);
  }, [map, cameraTarget]);

  useEffect(() => {
    if (!map || !followVehicle) return;
    const geo =
      followVehicle.kind === 'bus'
        ? state.buses[followVehicle.id]?.geo
        : state.resources[followVehicle.id]?.geo;
    if (geo) {
      map.panTo(geo);
    }
  }, [map, followVehicle, state.buses, state.resources]);

  return null;
}

function LiveMapInner({ onMapError }: LiveMapInnerProps) {
  const map = useMap();
  const {
    state,
    layers,
    selectedAsset,
    setSelectedAsset,
    focusJunction,
    mapType,
    reportIncidentMode,
    setReportIncidentMode,
    reportIncident,
    notify,
    liveRoutesCache,
  } = useCity();

  const [zoom, setZoom] = useState(state.config.cityId === 'visakhapatnam' ? 12 : 13);
  const [animProgress, setAnimProgress] = useState(0);

  // Separate requestAnimationFrame loop for buttery-smooth vehicle interpolation
  useEffect(() => {
    if (!state.running || state.emergencyStopped) {
      setAnimProgress(0);
      return;
    }
    let rafId = 0;
    const startedAt = performance.now();
    const tickDurationMs = Math.max(180, Math.round(1100 / state.config.speedMultiplier));
    const loop = (now: number) => {
      const frac = Math.min(1, (now - startedAt) / tickDurationMs);
      setAnimProgress(frac);
      if (frac < 1) rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [state.tick, state.running, state.emergencyStopped, state.config.speedMultiplier]);

  // Listen to zoom changes without resetting camera
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('zoom_changed', () => {
      const z = map.getZoom();
      if (typeof z === 'number') setZoom(z);
    });
    return () => google.maps.event.removeListener(listener);
  }, [map]);

  // Sync mapTypeId cleanly
  useEffect(() => {
    if (!map) return;
    map.setMapTypeId(mapType);
  }, [map, mapType]);

  // Catch map click in Report Incident mode -> drops incident on nearest monitored junction
  const handleMapClick = (e: { detail?: { latLng?: google.maps.LatLngLiteral | null } }) => {
    if (!reportIncidentMode || !e.detail?.latLng) return;
    const clicked = e.detail.latLng;
    const nearest = Object.values(state.intersections).sort((a, b) => {
      const da = Math.hypot(a.geo.lat - clicked.lat, a.geo.lng - clicked.lng);
      const db = Math.hypot(b.geo.lat - clicked.lat, b.geo.lng - clicked.lng);
      return da - db;
    })[0];
    if (!nearest) return;
    reportIncident({
      title: `Field incident near ${nearest.name}`,
      type: 'road_accident',
      nodeId: nearest.id,
      zoneId: nearest.zoneId,
      severity: 4,
      escalationRisk: 0.72,
      peopleAffected: 3,
      requiredResourceType: 'ambulance',
      requiredCapacity: 1,
    });
    setReportIncidentMode(false);
    notify('success', `Incident placed at nearest hub: ${nearest.name}.`);
  };

  // Smooth interpolated bus positions
  const animatedBuses = useMemo(() => {
    return Object.values(state.buses).map((bus) => {
      const from = state.nodes[bus.currentNodeId]?.geo;
      const to = state.nodes[bus.nextNodeId]?.geo;
      if (!from || !to) {
        return { bus, geo: bus.geo ?? state.config.centerGeo, headingDeg: bus.headingDeg ?? 0 };
      }
      const stepDelta = state.running && !state.emergencyStopped ? animProgress * 0.14 : 0;
      const t = Math.min(1, bus.progressOnEdge + stepDelta);
      const geo: GeoPoint = {
        lat: from.lat + (to.lat - from.lat) * t,
        lng: from.lng + (to.lng - from.lng) * t,
      };
      return { bus, geo, headingDeg: computeHeadingDeg(from, to) };
    });
  }, [state.buses, state.nodes, state.running, state.emergencyStopped, state.config.centerGeo, animProgress]);

  // Smooth interpolated ambulance positions along live Routes polyline if cached
  const animatedAmbulances = useMemo(() => {
    return Object.values(state.resources).map((res) => {
      if (res.status === 'en_route' && res.routeNodeSequence.length >= 2) {
        const corrKey = res.assignedIncidentId
          ? `CORR:${res.assignedIncidentId}:${res.routeNodeSequence.join('-')}`
          : '';
        const cached = corrKey ? liveRoutesCache[corrKey] : undefined;
        const path =
          cached?.path ??
          res.routeNodeSequence
            .map((nid) => state.nodes[nid]?.geo)
            .filter((p): p is GeoPoint => Boolean(p));
        if (path.length >= 2) {
          const totalLen = computeRouteLengthMeters(path);
          const baseProgress =
            (res.routeIndex + res.progressOnEdge) / Math.max(1, res.routeNodeSequence.length - 1);
          const interp = interpolateAlongPolyline(
            path,
            totalLen * Math.min(1, baseProgress + (state.running ? animProgress * 0.04 : 0))
          );
          return { res, geo: interp.point, headingDeg: interp.headingDeg };
        }
      }
      return {
        res,
        geo: res.geo ?? state.nodes[res.currentNodeId]?.geo ?? state.config.centerGeo,
        headingDeg: res.headingDeg ?? 0,
      };
    });
  }, [state.resources, state.nodes, state.running, state.config.centerGeo, animProgress, liveRoutesCache]);

  const showNeighborhoodDetails = zoom >= 13;
  const showJunctionDetails = zoom >= 15;

  // Fallback detector if tile layer fails immediately
  useEffect(() => {
    const handler = () => onMapError?.();
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, [onMapError]);

  return (
    <GoogleMap
      style={{ width: '100%', height: '100%' }}
      defaultCenter={state.config.centerGeo}
      defaultZoom={state.config.cityId === 'visakhapatnam' ? 12 : 13}
      mapId="DEMO_MAP_ID"
      colorScheme="DARK"
      gestureHandling="greedy"
      disableDefaultUI={true}
      clickableIcons={false}
      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
      onClick={handleMapClick}
    >
      <PlacesCoordinateResolver />
      <ImperativeMapOverlays />
      <CameraController />

      {/* Hospitals */}
      {layers.hospitals &&
        showNeighborhoodDetails &&
        Object.values(state.hospitals).map((h) => (
          <AdvancedMarker
            key={h.id}
            position={h.geo}
            title={h.name}
            onClick={() => setSelectedAsset({ kind: 'hospital', id: h.id })}
            zIndex={15}
          >
            <div className="flex flex-col items-center cursor-pointer select-none">
              <div className="w-6 h-6 rounded bg-[#0c2640] border border-sky-400 flex items-center justify-center text-[11px] font-bold text-sky-200 shadow-md">
                H
              </div>
              {showJunctionDetails && (
                <span className="mt-0.5 px-1 py-0.5 rounded bg-[#0B1018]/90 border border-[#263344] text-[9px] text-slate-200 whitespace-nowrap">
                  {h.name}
                </span>
              )}
            </div>
          </AdvancedMarker>
        ))}

      {/* Monitored Junction Hubs (always visible, detail scales with zoom) */}
      {layers.junctions &&
        Object.values(state.intersections).map((inter) => {
          const level = inter.risk?.alertLevel ?? 'normal';
          const color = getRiskColor(level);
          const selected =
            selectedAsset?.kind === 'intersection' && selectedAsset.id === inter.id;
          const incCount = Object.values(state.incidents).filter(
            (i) => i.nodeId === inter.id && i.status !== 'resolved'
          ).length;
          const phase = inter.signal.currentPhase;
          const nsColor =
            phase === 'NS_GREEN' ? '#22C55E' : phase === 'NS_YELLOW' ? '#F59E0B' : '#EF4444';
          const ewColor =
            phase === 'EW_GREEN' ? '#22C55E' : phase === 'EW_YELLOW' ? '#F59E0B' : '#EF4444';

          return (
            <AdvancedMarker
              key={inter.id}
              position={inter.geo}
              title={`${inter.name} · Risk ${inter.risk?.score ?? 0}`}
              onClick={() => focusJunction(inter.id)}
              zIndex={selected ? 50 : incCount > 0 ? 35 : 20}
            >
              <div className="flex flex-col items-center cursor-pointer select-none group">
                <div className="relative flex items-center justify-center">
                  {level === 'critical' && (
                    <span
                      className="absolute w-7 h-7 rounded-full border-2 border-red-500 ns-pulse-ring pointer-events-none"
                      aria-hidden="true"
                    />
                  )}
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center border-2 bg-[#111925] shadow-md transition-transform ${
                      selected ? 'scale-125' : 'group-hover:scale-110'
                    }`}
                    style={{ borderColor: selected ? '#38BDF8' : color }}
                  >
                    {layers.signals && showJunctionDetails ? (
                      <div className="relative w-3.5 h-3.5 flex items-center justify-center">
                        <span
                          className="absolute w-1 h-3 rounded-sm"
                          style={{ backgroundColor: nsColor }}
                        />
                        <span
                          className="absolute w-3 h-1 rounded-sm"
                          style={{ backgroundColor: ewColor }}
                        />
                      </div>
                    ) : (
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                    )}
                  </div>
                  {incCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-600 border border-[#0B1018] text-[9px] font-bold text-white flex items-center justify-center">
                      {incCount}
                    </span>
                  )}
                </div>
                {(showNeighborhoodDetails || incCount > 0 || selected) && (
                  <span className="mt-0.5 px-1.5 py-0.5 rounded bg-[#0B1018]/90 border border-[#263344] text-[10px] font-medium text-slate-100 whitespace-nowrap shadow">
                    {inter.name.replace(' Junction', '')}{' '}
                    <span className="font-mono tabular-nums" style={{ color }}>
                      {Math.round(inter.risk?.score ?? 0)}
                    </span>
                  </span>
                )}
              </div>
            </AdvancedMarker>
          );
        })}

      {/* Bus Stops & Passenger Demand badges (visible at neighborhood zoom+) */}
      {layers.busStops &&
        showNeighborhoodDetails &&
        Object.values(state.busStops).map((stop) => {
          const offsetGeo = { lat: stop.geo.lat + 0.0012, lng: stop.geo.lng + 0.0014 };
          return (
            <AdvancedMarker
              key={stop.id}
              position={offsetGeo}
              title={`${stop.name}: ${stop.waitingPassengers} waiting`}
              onClick={() => setSelectedAsset({ kind: 'bus_stop', id: stop.id })}
              zIndex={18}
            >
              <div
                className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-semibold cursor-pointer shadow ${
                  stop.overcrowded
                    ? 'bg-orange-950/95 border-orange-500 text-orange-200'
                    : 'bg-[#111925]/95 border-[#38BDF8]/60 text-sky-200'
                }`}
              >
                {layers.passengerDemand ? `${stop.waitingPassengers}p` : 'BS'}
              </div>
            </AdvancedMarker>
          );
        })}

      {/* Animated Simulated Buses */}
      {layers.buses &&
        animatedBuses.map(({ bus, geo, headingDeg }) => {
          const occPct = bus.occupancy / Math.max(1, bus.capacity);
          const color = occPct >= 0.9 ? '#EF4444' : occPct >= 0.7 ? '#F59E0B' : '#22C55E';
          const selected = selectedAsset?.kind === 'bus' && selectedAsset.id === bus.id;
          return (
            <AdvancedMarker
              key={bus.id}
              position={geo}
              title={`Bus ${bus.label} (${Math.round(occPct * 100)}% full · SIMULATED)`}
              onClick={() => setSelectedAsset({ kind: 'bus', id: bus.id })}
              zIndex={selected ? 55 : 25}
            >
              {showNeighborhoodDetails || selected ? (
                <div
                  className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold text-[#0B1018] shadow cursor-pointer ${
                    selected ? 'ring-2 ring-white scale-110' : ''
                  }`}
                  style={{
                    backgroundColor: color,
                    borderColor: '#0B1018',
                  }}
                >
                  <span
                    className="inline-block text-[8px]"
                    style={{ transform: `rotate(${Math.round(headingDeg)}deg)` }}
                  >
                    ▲
                  </span>
                  <span>{bus.label}</span>
                </div>
              ) : (
                <div
                  className="w-2.5 h-2.5 rounded-full border border-[#0B1018] shadow cursor-pointer"
                  style={{ backgroundColor: color }}
                />
              )}
            </AdvancedMarker>
          );
        })}

      {/* Animated Simulated Ambulances */}
      {layers.ambulances &&
        animatedAmbulances.map(({ res, geo }) => {
          const active = res.status === 'en_route' || res.status === 'on_scene';
          const bg =
            res.status === 'unavailable'
              ? '#475569'
              : active
                ? '#3B82F6'
                : '#0284C7';
          const selected = selectedAsset?.kind === 'resource' && selectedAsset.id === res.id;
          return (
            <AdvancedMarker
              key={res.id}
              position={{ lat: geo.lat - 0.001, lng: geo.lng - 0.0012 }}
              title={`${res.callsign} (${res.status} · SIMULATED)`}
              onClick={() => setSelectedAsset({ kind: 'resource', id: res.id })}
              zIndex={selected ? 60 : 38}
            >
              <div
                className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-[8px] font-mono font-bold text-white shadow-md cursor-pointer ${
                  selected ? 'border-white scale-125' : 'border-sky-200'
                }`}
                style={{ backgroundColor: bg }}
              >
                {res.callsign}
              </div>
            </AdvancedMarker>
          );
        })}

      {/* Active Incident Markers */}
      {layers.incidents &&
        Object.values(state.incidents)
          .filter((i) => i.status !== 'resolved')
          .map((inc) => {
            const critical = inc.severity >= 4 || inc.urgency.weightedScore >= 70;
            const selected =
              selectedAsset?.kind === 'incident' && selectedAsset.id === inc.id;
            return (
              <AdvancedMarker
                key={inc.id}
                position={{ lat: inc.geo.lat + 0.0022, lng: inc.geo.lng }}
                title={`${inc.id}: ${inc.title}`}
                onClick={() => setSelectedAsset({ kind: 'incident', id: inc.id })}
                zIndex={selected ? 70 : 48}
              >
                <div className="relative flex flex-col items-center cursor-pointer select-none">
                  {critical && (
                    <span
                      className="absolute -top-0.5 w-8 h-8 rounded-full border-2 border-red-500 ns-pulse-ring pointer-events-none"
                      aria-hidden="true"
                    />
                  )}
                  <div
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold text-white shadow-lg ${
                      critical ? 'bg-red-600 border-red-200' : 'bg-orange-600 border-orange-200'
                    } ${selected ? 'ring-2 ring-white scale-110' : ''}`}
                  >
                    ! {inc.id}
                  </div>
                </div>
              </AdvancedMarker>
            );
          })}
    </GoogleMap>
  );
}

export function GoogleCityMap({ onMapError }: LiveMapInnerProps) {
  return <LiveMapInner onMapError={onMapError} />;
}
