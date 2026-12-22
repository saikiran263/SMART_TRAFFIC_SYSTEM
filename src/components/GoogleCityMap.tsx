import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { useCity } from '../store/cityStore';
import type { GeoPoint, RoutePlan, VehicleAnimationState } from '../types/city';
import { getRiskColor } from '../engines/riskEngine';
import { VehicleAnimationEngine } from '../engines/vehicleAnimationEngine';
import {
  buildAuthoritativeBusRoutePlan,
  buildAuthoritativeEmergencyRoutePlan,
  fetchRoadGeometry,
  getDirectedEdgePolyline,
  prefetchRoadEdgePolylines,
} from '../services/routingService';
import {
  computeCumulativeDistances,
  slicePolylineByDistance,
} from '../utils/geoInterpolation';
import { buildVehicleSvgMarkup, type VehicleIconKind } from './VehicleMarkerIcons';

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

    const cacheKey = `nagarsetu_places_v3_${cityId}`;
    const cooldownKey = `nagarsetu_places_cooldown_${cityId}`;
    try {
      const cd = Number(sessionStorage.getItem(cooldownKey) ?? '0');
      if (cd > Date.now()) {
        inFlightRef.current = false;
        return;
      }
      const cached = localStorage.getItem(cacheKey) ?? sessionStorage.getItem(cacheKey);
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
          // Gentle spacing to avoid triggering demo Places QPS burst limits
          await new Promise((r) => setTimeout(r, 400));
        } catch (err) {
          const msg = String(err);
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('429')) {
            try {
              sessionStorage.setItem(cooldownKey, String(Date.now() + 15 * 60_000));
            } catch {
              // ignore
            }
            break;
          }
        }
      }

      if (!cancelled && updates.length > 0) {
        applyRef.current(updates);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(updates));
        } catch {
          // ignore storage quota error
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
 * Prefetches real road-following polylines for every Visakhapatnam road edge,
 * ordered multi-stop bus routes, and active emergency corridors (deduplicated & cached).
 */
function RoadGeometryPrefetcher() {
  const routesLib = useMapsLibrary('routes');
  const { state, liveRoutesCache, cacheLiveRoute } = useCity();
  const startedCityRef = useRef<string | null>(null);
  const fetchedCorridorsRef = useRef<Record<string, boolean>>({});
  const cacheRouteRef = useRef(cacheLiveRoute);
  cacheRouteRef.current = cacheLiveRoute;
  const cacheRef = useRef(liveRoutesCache);
  cacheRef.current = liveRoutesCache;

  // 1. Prefetch road-edge polylines once per city
  useEffect(() => {
    if (!routesLib) return;
    if (startedCityRef.current === state.config.cityId) return;
    startedCityRef.current = state.config.cityId;
    let cancelled = false;

    void prefetchRoadEdgePolylines(
      state,
      cacheRef.current,
      routesLib,
      (entry) => cacheRouteRef.current(entry),
      () => cancelled
    );

    return () => {
      cancelled = true;
    };
  }, [routesLib, state.config.cityId, state]);

  // 2. Fetch full multi-stop ordered bus routes & active emergency corridors
  useEffect(() => {
    if (!routesLib) return;
    let cancelled = false;

    const loadRoutes = async () => {
      // Emergency corridors first (highest operational priority)
      const activeIncidents = Object.values(state.incidents).filter(
        (i) => i.status !== 'resolved' && i.plannedRoute && i.plannedRoute.nodeSequence.length >= 2
      );
      for (const inc of activeIncidents) {
        if (cancelled) return;
        const seq = inc.plannedRoute!.nodeSequence;
        const key = `CORR:${inc.id}:${seq.join('-')}`;
        if (fetchedCorridorsRef.current[key] || cacheRef.current[key]?.path?.length >= 2) continue;
        fetchedCorridorsRef.current[key] = true;

        const pts = seq
          .map((nid) => state.nodes[nid]?.geo)
          .filter((g): g is GeoPoint => Boolean(g));
        if (pts.length < 2) continue;

        const entry = await fetchRoadGeometry({
          cacheKey: key,
          origin: pts[0],
          destination: pts[pts.length - 1],
          intermediates: pts.slice(1, -1),
          computeAlternativeRoutes: pts.length === 2,
          routingPreference: 'TRAFFIC_AWARE',
          routesLib,
        });
        if (entry && !cancelled) cacheRouteRef.current(entry);
      }

      // Multi-stop ordered bus routes
      for (const route of Object.values(state.routes)) {
        if (cancelled) return;
        const seq =
          route.detourNodeSequence && route.detourNodeSequence.length >= 2
            ? route.detourNodeSequence
            : route.nodeSequence;
        const key = `BUS:${route.id}:${seq.join('-')}`;
        if (fetchedCorridorsRef.current[key] || cacheRef.current[key]?.path?.length >= 2) continue;
        fetchedCorridorsRef.current[key] = true;

        const pts = seq
          .map((nid) => state.nodes[nid]?.geo)
          .filter((g): g is GeoPoint => Boolean(g));
        if (pts.length < 2) continue;

        const entry = await fetchRoadGeometry({
          cacheKey: key,
          origin: pts[0],
          destination: pts[pts.length - 1],
          intermediates: pts.slice(1, -1),
          computeAlternativeRoutes: false,
          routingPreference: 'TRAFFIC_UNAWARE',
          routesLib,
        });
        if (entry && !cancelled) cacheRouteRef.current(entry);
      }
    };

    void loadRoutes();
    return () => {
      cancelled = true;
    };
  }, [routesLib, state.incidents, state.routes, state.nodes]);

  return null;
}

/**
 * Draws road congestion overlays (using real road-edge polylines),
 * blocked road red dashed lines, focused junction ring, and native TrafficLayer.
 */
function RoadNetworkOverlays({ zoom }: { zoom: number }) {
  const map = useMap();
  const {
    state,
    layers,
    liveRoutesCache,
    focusedJunctionId,
    setSelectedAsset,
  } = useCity();

  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);
  const roadPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const focusCircleRef = useRef<google.maps.Circle | null>(null);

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

      // Strictly use real road-following polyline geometry on Google Maps (never draw straight chords across water/buildings)
      const cachedEdge = getDirectedEdgePolyline(liveRoutesCache, road.from, road.to);
      if (!cachedEdge) continue;

      const path = cachedEdge;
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

      // Subtle dark casing for blocked roads for crisp contrast
      if (road.blocked) {
        const casing = new google.maps.Polyline({
          path,
          strokeColor: '#0B1018',
          strokeOpacity: 0.75,
          strokeWeight: 8,
          map,
          clickable: false,
          zIndex: 28,
        });
        list.push(casing);
      }

      const line = new google.maps.Polyline({
        path,
        strokeColor: color,
        strokeOpacity: road.blocked ? 0 : zoom >= 13 ? 0.65 : 0.48,
        strokeWeight: road.blocked ? 5 : road.congestionLevel >= 0.6 ? 4 : 2.8,
        ...(road.blocked
          ? {
              icons: [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: 1,
                    strokeColor: '#EF4444',
                    scale: 3.5,
                  },
                  offset: '0',
                  repeat: '16px',
                },
              ],
            }
          : {}),
        map,
        clickable: true,
        zIndex: road.blocked ? 30 : 6,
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
    zoom,
    state.roads,
    state.nodes,
    layers.roads,
    layers.congestion,
    layers.roadClosures,
    liveRoutesCache,
    setSelectedAsset,
  ]);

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
      strokeOpacity: 0.7,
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

interface MarkerRecord {
  marker: google.maps.marker.AdvancedMarkerElement;
  rootEl: HTMLDivElement;
  iconWrapEl: HTMLDivElement;
  labelEl: HTMLDivElement;
  lastStyleKey: string;
}

/**
 * Single centralized animation controller + layered authoritative route rendering.
 * Runs ONE requestAnimationFrame loop that imperatively updates AdvancedMarkerElement
 * positions & SVG rotation with ZERO marker recreation and ZERO full React re-renders per frame.
 */
function VehicleAnimationLayer({ zoom }: { zoom: number }) {
  const map = useMap();
  const markerLib = useMapsLibrary('marker');
  const {
    state,
    layers,
    selectedAsset,
    setSelectedAsset,
    liveRoutesCache,
    followVehicle,
    followPausedByUser,
    setVehicleRoutePlan,
    updateVehicleSnapshots,
    preferredAlternativeByVehicle,
    routePlans,
  } = useCity();

  const engineRef = useRef<VehicleAnimationEngine>(new VehicleAnimationEngine());
  const markersRef = useRef<Map<string, MarkerRecord>>(new Map());
  const layeredPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const endpointMarkersRef = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);

  const stateRef = useRef(state);
  stateRef.current = state;
  const followRef = useRef(followVehicle);
  followRef.current = followVehicle;
  const followPausedRef = useRef(followPausedByUser);
  followPausedRef.current = followPausedByUser;
  const selectedRef = useRef(selectedAsset);
  selectedRef.current = selectedAsset;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const updateSnapshotsRef = useRef(updateVehicleSnapshots);
  updateSnapshotsRef.current = updateVehicleSnapshots;
  const setRoutePlanRef = useRef(setVehicleRoutePlan);
  setRoutePlanRef.current = setVehicleRoutePlan;
  const versionMapRef = useRef<Record<string, number>>({});

  // Sync authoritative RoutePlans whenever state topology, incidents, closures, or cached polylines change
  const roadsBlockedSig = useMemo(
    () =>
      Object.values(state.roads)
        .filter((r) => r.blocked)
        .map((r) => r.id)
        .sort()
        .join(','),
    [state.roads]
  );

  const incidentsSig = useMemo(
    () =>
      Object.values(state.incidents)
        .filter((i) => i.status !== 'resolved')
        .map((i) => `${i.id}:${i.status}:${i.plannedRoute?.nodeSequence.join('-') ?? ''}`)
        .join('|'),
    [state.incidents]
  );

  useEffect(() => {
    const engine = engineRef.current;

    // 1. Buses
    const buses = Object.values(state.buses);
    buses.forEach((bus, idx) => {
      const nextVer = (versionMapRef.current[bus.id] ?? 0) + 1;
      const plan = buildAuthoritativeBusRoutePlan(
        state,
        bus.routeId,
        bus.id,
        liveRoutesCache,
        nextVer
      );
      const prevPlan = engine.getRoutePlan(bus.id);
      if (
        !prevPlan ||
        prevPlan.decodedPath.length !== plan.decodedPath.length ||
        prevPlan.routeStatus !== plan.routeStatus ||
        prevPlan.dataSource !== plan.dataSource
      ) {
        versionMapRef.current[bus.id] = nextVer;
        const spreadRatio = ((idx * 0.27) + bus.progressOnEdge * 0.1) % 0.92;
        engine.syncVehicleRoute(bus.id, 'bus', plan, spreadRatio, bus.availability !== 'maintenance');
        setRoutePlanRef.current(bus.id, plan);
      }
    });

    // 2. Emergency Resources (Ambulances / Fire / Rescue)
    Object.values(state.resources).forEach((res) => {
      const nextVer = (versionMapRef.current[res.id] ?? 0) + 1;
      let plan = buildAuthoritativeEmergencyRoutePlan(state, res.id, liveRoutesCache, nextVer);

      // Respect operator-selected alternative route if available
      const prefIdx = preferredAlternativeByVehicle[res.id];
      if (
        typeof prefIdx === 'number' &&
        prefIdx > 0 &&
        plan.alternativeRoutes[prefIdx] &&
        !plan.alternativeRoutes[prefIdx].blockedByClosures &&
        plan.alternativeRoutes[prefIdx].decodedPath.length >= 2
      ) {
        const chosen = plan.alternativeRoutes[prefIdx];
        plan = {
          ...plan,
          routeId: `${plan.routeId}-ALT${prefIdx}`,
          decodedPath: chosen.decodedPath,
          cumulativeDistances: computeCumulativeDistances(chosen.decodedPath),
          totalDistanceMeters: chosen.distanceMeters,
          estimatedDurationSeconds: chosen.durationSeconds,
          staticDurationSeconds: chosen.staticDurationSeconds,
          trafficDelaySeconds: chosen.trafficDelaySeconds,
          activeAlternativeIndex: prefIdx,
        };
      }

      const prevPlan = engine.getRoutePlan(res.id);
      if (
        !prevPlan ||
        prevPlan.routeId !== plan.routeId ||
        prevPlan.decodedPath.length !== plan.decodedPath.length ||
        prevPlan.routeStatus !== plan.routeStatus ||
        prevPlan.dataSource !== plan.dataSource
      ) {
        versionMapRef.current[res.id] = nextVer;
        engine.syncVehicleRoute(res.id, 'resource', plan, 0, res.available);
        setRoutePlanRef.current(res.id, plan);
      }
    });
  }, [
    state.buses,
    state.resources,
    state.routes,
    state.nodes,
    roadsBlockedSig,
    incidentsSig,
    liveRoutesCache,
    preferredAlternativeByVehicle,
    state,
  ]);

  // Draw clean layered polylines for selected vehicle & active emergency corridors
  const drawLayeredRoutes = useRef<() => void>(() => {});
  drawLayeredRoutes.current = () => {
    layeredPolylinesRef.current.forEach((p) => p.setMap(null));
    layeredPolylinesRef.current = [];
    endpointMarkersRef.current.forEach((m) => {
      m.map = null;
    });
    endpointMarkersRef.current = [];
    if (!map) return;

    const curLayers = layersRef.current;
    const curSel = selectedRef.current;
    const curZoom = zoomRef.current;
    const engine = engineRef.current;
    const createdLines: google.maps.Polyline[] = [];
    const createdEndpoints: google.maps.marker.AdvancedMarkerElement[] = [];

    const addEndpointMarker = (pos: GeoPoint, kind: 'origin' | 'dest', label: string) => {
      if (!markerLib?.AdvancedMarkerElement) return;
      const el = document.createElement('div');
      el.className = 'flex items-center justify-center rounded-full shadow-md border-2 border-[#0B1018]';
      el.style.width = kind === 'origin' ? '12px' : '16px';
      el.style.height = kind === 'origin' ? '12px' : '16px';
      el.style.backgroundColor = kind === 'origin' ? '#38BDF8' : '#22C55E';
      el.title = label;
      const mk = new markerLib.AdvancedMarkerElement({
        map,
        position: pos,
        content: el,
        zIndex: 42,
      });
      createdEndpoints.push(mk);
    };

    const drawRouteStack = (
      plan: RoutePlan,
      vehicleState: VehicleAnimationState | undefined,
      color: string,
      isEmphasized: boolean
    ) => {
      if (plan.decodedPath.length < 2 || plan.routeStatus === 'no_route') return;

      // Muted grey alternative routes first (when vehicle is selected)
      if (isEmphasized && plan.alternativeRoutes.length > 1) {
        plan.alternativeRoutes.forEach((alt, idx) => {
          if (idx === (plan.activeAlternativeIndex ?? 0) || alt.decodedPath.length < 2) return;
          createdLines.push(
            new google.maps.Polyline({
              path: alt.decodedPath,
              strokeColor: alt.blockedByClosures ? '#7F1D1D' : '#64748B',
              strokeOpacity: alt.blockedByClosures ? 0.55 : 0.45,
              strokeWeight: 3.5,
              map,
              clickable: false,
              zIndex: 20,
            })
          );
        });
      }

      const distAlong = vehicleState?.distanceOnRouteMeters ?? 0;
      const hasSplit = isEmphasized && distAlong > 5 && plan.cumulativeDistances.length >= 2;
      const completedPath = hasSplit
        ? slicePolylineByDistance(plan.decodedPath, plan.cumulativeDistances, 0, distAlong)
        : [];
      const remainingPath = hasSplit
        ? slicePolylineByDistance(plan.decodedPath, plan.cumulativeDistances, distAlong)
        : plan.decodedPath;

      // 1. Subtle dark outer outline
      createdLines.push(
        new google.maps.Polyline({
          path: plan.decodedPath,
          strokeColor: '#020617',
          strokeOpacity: isEmphasized ? 0.72 : 0.42,
          strokeWeight: isEmphasized ? 9 : 5.5,
          map,
          clickable: false,
          zIndex: isEmphasized ? 34 : 24,
        })
      );

      // 2. Muted completed segment
      if (completedPath.length >= 2) {
        createdLines.push(
          new google.maps.Polyline({
            path: completedPath,
            strokeColor: '#475569',
            strokeOpacity: 0.78,
            strokeWeight: 5,
            map,
            clickable: false,
            zIndex: isEmphasized ? 36 : 25,
          })
        );
      }

      // 3. Remaining route line with crisp directional arrows
      if (remainingPath.length >= 2) {
        createdLines.push(
          new google.maps.Polyline({
            path: remainingPath,
            strokeColor: color,
            strokeOpacity: isEmphasized ? 0.96 : 0.7,
            strokeWeight: isEmphasized ? 5.5 : 3.2,
            icons: isEmphasized
              ? [
                  {
                    icon: {
                      path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                      scale: 2.3,
                      fillColor: '#F8FAFC',
                      fillOpacity: 0.95,
                      strokeColor: color,
                      strokeWeight: 0.8,
                    },
                    offset: '28px',
                    repeat: '110px',
                  },
                ]
              : undefined,
            map,
            clickable: false,
            zIndex: isEmphasized ? 38 : 26,
          })
        );
      }

      if (isEmphasized) {
        addEndpointMarker(plan.origin, 'origin', `Origin: ${plan.waypointLabels[0] ?? 'Start'}`);
        if (!plan.isLoop) {
          addEndpointMarker(
            plan.destination,
            'dest',
            `Destination: ${plan.waypointLabels[plan.waypointLabels.length - 1] ?? 'End'}`
          );
        }
      }
    };

    // Active emergency corridors (always visible when layer enabled)
    if (curLayers.corridors) {
      Object.values(stateRef.current.resources).forEach((res) => {
        if (res.status !== 'en_route' && !(curSel?.kind === 'resource' && curSel.id === res.id)) {
          return;
        }
        const plan = engine.getRoutePlan(res.id);
        if (!plan || plan.decodedPath.length < 2) return;
        const selected = curSel?.kind === 'resource' && curSel.id === res.id;
        drawRouteStack(
          plan,
          engine.getVehicleState(res.id),
          res.type === 'fire_unit' ? '#EF4444' : '#3B82F6',
          selected || res.status === 'en_route'
        );
      });
    }

    // Selected bus route (always highlighted) + subtle unselected bus routes at neighborhood zoom+
    if (curSel?.kind === 'bus') {
      const plan = engine.getRoutePlan(curSel.id);
      if (plan) {
        drawRouteStack(plan, engine.getVehicleState(curSel.id), '#38BDF8', true);
      }
    } else if (curLayers.buses && curZoom >= 14 && !curSel) {
      const shownRoutes = new Set<string>();
      Object.values(stateRef.current.buses).forEach((bus) => {
        if (shownRoutes.has(bus.routeId)) return;
        shownRoutes.add(bus.routeId);
        const plan = engine.getRoutePlan(bus.id);
        if (plan) {
          createdLines.push(
            new google.maps.Polyline({
              path: plan.decodedPath,
              strokeColor: '#38BDF8',
              strokeOpacity: 0.2,
              strokeWeight: 2,
              map,
              clickable: false,
              zIndex: 8,
            })
          );
        }
      });
    }

    layeredPolylinesRef.current = createdLines;
    endpointMarkersRef.current = createdEndpoints;
  };

  useEffect(() => {
    drawLayeredRoutes.current();
    return () => {
      layeredPolylinesRef.current.forEach((p) => p.setMap(null));
      layeredPolylinesRef.current = [];
      endpointMarkersRef.current.forEach((m) => {
        m.map = null;
      });
      endpointMarkersRef.current = [];
    };
  }, [map, markerLib, routePlans, selectedAsset, layers.corridors, layers.buses, zoom]);

  // Single centralized requestAnimationFrame loop driving ALL vehicle markers imperatively
  useEffect(() => {
    if (!map || !markerLib?.AdvancedMarkerElement) return;
    const AdvancedMarkerElement = markerLib.AdvancedMarkerElement;
    const markers = markersRef.current;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastTs = performance.now();
    let lastSnapshotPushTs = 0;
    let lastPolylineSplitTs = 0;
    let lastCameraPanTs = 0;

    const ensureMarker = (
      id: string,
      kind: 'bus' | 'resource',
      iconKind: VehicleIconKind,
      color: string,
      label: string,
      selected: boolean,
      activePulse: boolean,
      pos: GeoPoint,
      showBadge: boolean
    ): MarkerRecord => {
      const styleKey = `${iconKind}|${color}|${label}|${selected ? 1 : 0}|${activePulse ? 1 : 0}|${showBadge ? 1 : 0}`;
      let rec = markers.get(id);
      if (!rec) {
        const rootEl = document.createElement('div');
        rootEl.style.cssText =
          'position:relative;display:flex;align-items:center;justify-content:center;cursor:pointer;user-select:none;';
        const iconWrapEl = document.createElement('div');
        iconWrapEl.style.cssText =
          'width:30px;height:30px;display:flex;align-items:center;justify-content:center;transform-origin:center center;will-change:transform;';
        const labelEl = document.createElement('div');
        labelEl.style.cssText =
          'position:absolute;top:29px;left:50%;transform:translateX(-50%);padding:1px 5px;border-radius:4px;font-family:"IBM Plex Mono",monospace;font-size:9px;font-weight:700;white-space:nowrap;border:1px solid #263344;background:rgba(11,16,24,0.92);color:#F1F5F9;box-shadow:0 1px 4px rgba(0,0,0,0.5);pointer-events:none;';
        rootEl.appendChild(iconWrapEl);
        rootEl.appendChild(labelEl);

        const marker = new AdvancedMarkerElement({
          map,
          position: pos,
          content: rootEl,
          title: `${label} · SIMULATED TRACKING`,
          gmpClickable: true,
          zIndex: selected ? 65 : kind === 'resource' ? 42 : 28,
        });
        marker.addEventListener('gmp-click', () => {
          setSelectedAsset({ kind, id });
        });
        rec = { marker, rootEl, iconWrapEl, labelEl, lastStyleKey: '' };
        markers.set(id, rec);
      }

      if (rec.lastStyleKey !== styleKey) {
        rec.lastStyleKey = styleKey;
        const size = selected ? 34 : kind === 'resource' ? 30 : zoomRef.current >= 13 ? 28 : 22;
        rec.iconWrapEl.style.width = `${size}px`;
        rec.iconWrapEl.style.height = `${size}px`;
        rec.iconWrapEl.innerHTML = buildVehicleSvgMarkup(iconKind, color, size, selected, activePulse);
        rec.labelEl.textContent = label;
        rec.labelEl.style.top = `${size + 1}px`;
        rec.labelEl.style.display = showBadge ? 'block' : 'none';
        rec.marker.zIndex = selected ? 65 : kind === 'resource' ? 42 : 28;
      }

      return rec;
    };

    const frame = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const curState = stateRef.current;
      const curLayers = layersRef.current;
      const curSel = selectedRef.current;
      const curZoom = zoomRef.current;

      engineRef.current.step(dtSec, curState, {
        running: curState.running && !curState.emergencyStopped,
        speedMultiplier: curState.config.speedMultiplier,
        reducedMotion: prefersReducedMotion,
      });

      const aliveIds = new Set<string>();

      // Update Bus markers imperatively
      if (curLayers.buses) {
        for (const bus of Object.values(curState.buses)) {
          const anim = engineRef.current.getVehicleState(bus.id);
          if (!anim) continue;
          aliveIds.add(bus.id);
          const occPct = bus.occupancy / Math.max(1, bus.capacity);
          const color = occPct >= 0.9 ? '#EF4444' : occPct >= 0.7 ? '#F59E0B' : '#22C55E';
          const selected = curSel?.kind === 'bus' && curSel.id === bus.id;
          const showBadge = selected || curZoom >= 13;
          const rec = ensureMarker(
            bus.id,
            'bus',
            'bus',
            color,
            bus.label,
            selected,
            false,
            anim.position,
            showBadge
          );
          rec.marker.position = anim.position;
          rec.iconWrapEl.style.transform = `rotate(${anim.headingDeg.toFixed(1)}deg)`;
        }
      }

      // Update Emergency Resource markers imperatively
      if (curLayers.ambulances) {
        for (const res of Object.values(curState.resources)) {
          const anim = engineRef.current.getVehicleState(res.id);
          if (!anim) continue;
          aliveIds.add(res.id);
          const selected = curSel?.kind === 'resource' && curSel.id === res.id;
          const activePulse = res.status === 'en_route';
          const color =
            res.status === 'unavailable'
              ? '#475569'
              : res.type === 'fire_unit'
                ? '#EF4444'
                : '#2563EB';
          const iconKind: VehicleIconKind =
            res.type === 'fire_unit' ? 'fire_unit' : res.type === 'rescue_unit' ? 'rescue_unit' : 'ambulance';
          const rec = ensureMarker(
            res.id,
            'resource',
            iconKind,
            color,
            res.callsign,
            selected,
            activePulse,
            anim.position,
            selected || curZoom >= 12 || activePulse
          );
          rec.marker.position = anim.position;
          rec.iconWrapEl.style.transform = `rotate(${anim.headingDeg.toFixed(1)}deg)`;
        }
      }

      // Clean up markers for removed/hidden vehicles
      for (const [id, rec] of markers.entries()) {
        if (!aliveIds.has(id)) {
          rec.marker.map = null;
          markers.delete(id);
        }
      }

      // Smooth smart Follow Vehicle camera (with subtle look-ahead along heading)
      const follow = followRef.current;
      if (follow && !followPausedRef.current && now - lastCameraPanTs >= 120) {
        const anim = engineRef.current.getVehicleState(follow.id);
        if (anim && anim.position) {
          lastCameraPanTs = now;
          const rad = (anim.headingDeg * Math.PI) / 180;
          const lookAheadDeg = anim.speedKmh > 5 ? 0.0007 : 0;
          map.panTo({
            lat: anim.position.lat + Math.cos(rad) * lookAheadDeg,
            lng: anim.position.lng + Math.sin(rad) * lookAheadDeg,
          });
        }
      }

      // Update completed/remaining split polyline gently (~2 Hz) when a vehicle is selected
      if (
        (curSel?.kind === 'bus' || curSel?.kind === 'resource') &&
        now - lastPolylineSplitTs >= 500
      ) {
        lastPolylineSplitTs = now;
        drawLayeredRoutes.current();
      }

      // Throttled snapshot push (~4 Hz) to React UI for Tracking Drawer ETA / Speed / Timeline
      if (now - lastSnapshotPushTs >= 250) {
        lastSnapshotPushTs = now;
        const snaps: Record<string, VehicleAnimationState> = {};
        for (const s of engineRef.current.getAllStates()) {
          snaps[s.vehicleId] = { ...s };
        }
        updateSnapshotsRef.current(snaps);
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      for (const rec of markers.values()) {
        rec.marker.map = null;
      }
      markers.clear();
    };
  }, [map, markerLib, setSelectedAsset]);

  return null;
}

/**
 * Smooth camera controller that ONLY reacts to explicit operator actions
 * (flyToLocation / resetMapOverview / Fit Route / Follow Vehicle) and automatically
 * pauses Follow when the operator manually drags the map.
 */
function CameraController() {
  const map = useMap();
  const {
    cameraTarget,
    fitRouteRequest,
    routePlans,
    followVehicle,
    setFollowPausedByUser,
  } = useCity();
  const lastSeqRef = useRef<number>(0);
  const lastFitSeqRef = useRef<number>(0);
  const followRef = useRef(followVehicle);
  followRef.current = followVehicle;

  useEffect(() => {
    if (!map || !cameraTarget || cameraTarget.seq === lastSeqRef.current) return;
    lastSeqRef.current = cameraTarget.seq;
    map.panTo(cameraTarget.geo);
    map.setZoom(cameraTarget.zoom);
  }, [map, cameraTarget]);

  // Fit entire authoritative route cleanly in viewport
  useEffect(() => {
    if (!map || !fitRouteRequest || fitRouteRequest.seq === lastFitSeqRef.current) return;
    lastFitSeqRef.current = fitRouteRequest.seq;
    const plan = routePlans[fitRouteRequest.vehicleId];
    if (!plan || plan.decodedPath.length < 2) return;
    const bounds = new google.maps.LatLngBounds();
    for (const p of plan.decodedPath) bounds.extend(p);
    map.fitBounds(bounds, { top: 64, right: 64, bottom: 90, left: 64 });
  }, [map, fitRouteRequest, routePlans]);

  // Pause Follow Vehicle immediately when operator drags/pans manually
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('dragstart', () => {
      if (followRef.current) {
        setFollowPausedByUser(true);
      }
    });
    return () => google.maps.event.removeListener(listener);
  }, [map, setFollowPausedByUser]);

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
  } = useCity();

  const [zoom, setZoom] = useState(state.config.cityId === 'visakhapatnam' ? 12 : 13);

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

  const showNeighborhoodDetails = zoom >= 13;
  const showJunctionDetails = zoom >= 15;

  // Keep live Google Map active; only App.tsx handles the non-blocking quota warning banner
  void onMapError;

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
      <RoadGeometryPrefetcher />
      <RoadNetworkOverlays zoom={zoom} />
      <VehicleAnimationLayer zoom={zoom} />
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
