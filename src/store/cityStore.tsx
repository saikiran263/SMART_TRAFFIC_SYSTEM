import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AlertRecord,
  CityState,
  Decision,
  EmergencyResourceType,
  ExperimentRun,
  GeoPoint,
  IncidentType,
  LiveRoutePolylineCacheEntry,
  MapLayerVisibility,
  NavSection,
  RoutePlan,
  SelectedAsset,
  SimulationConfig,
  VehicleAnimationState,
  ZoneId,
} from '../types/city';
import {
  SCENARIO_PRESETS,
  cloneCityState,
  createInitialCityState,
} from '../data/cityPresets';
import {
  applyScenarioPreset,
  computeCityMetrics,
  runStrategyComparisonExperiment,
  stepSimulationTick,
} from '../simulation/engine';
import {
  appendTimelineEvent,
  approveDecision,
  dispatchOrchestratorEvent,
  manualOverrideDispatch,
  rejectDecision,
} from '../engines/orchestrator';
import { createIncidentRecord, recalculateAllIncidentUrgencies } from '../engines/emergencyEngine';
import { evaluateZoneRisks } from '../engines/riskEngine';
import { recalculateDisruptedBusRoutes, updateTransitForecasts } from '../engines/transitEngine';
import { fetchServerConfig } from '../services/api';
import { loadPersistedEdgeCache, persistEdgeCache } from '../services/routingService';
import { geoToSchematic } from '../utils/geoInterpolation';

const STORAGE_CONFIG_KEY = 'nagarsetu_v2_config';
const STORAGE_EXPERIMENTS_KEY = 'nagarsetu_v2_experiments';

const DEFAULT_LAYERS: MapLayerVisibility = {
  zones: false,
  junctions: true,
  roads: true,
  liveTraffic: true,
  congestion: true,
  intersections: true,
  signals: true,
  busStops: true,
  buses: true,
  ambulances: true,
  hospitals: true,
  incidents: true,
  corridors: true,
  roadClosures: true,
  passengerDemand: true,
};

export interface FollowVehicleTarget {
  kind: 'bus' | 'resource';
  id: string;
}

export interface NodeGeoResolutionUpdate {
  nodeId: string;
  geo: GeoPoint;
  placeId?: string;
  displayName?: string;
}

interface ActionResult {
  ok: boolean;
  error?: string;
}

interface CityContextValue {
  state: CityState;
  activeSection: NavSection;
  setActiveSection: (s: NavSection) => void;
  selectedAsset: SelectedAsset;
  setSelectedAsset: (asset: SelectedAsset) => void;
  focusedZoneId: ZoneId | null;
  focusZone: (zoneId: ZoneId | null) => void;
  focusedJunctionId: string | null;
  focusJunction: (junctionId: string | null) => void;
  layers: MapLayerVisibility;
  toggleLayer: (key: keyof MapLayerVisibility) => void;
  setLayer: (key: keyof MapLayerVisibility, value: boolean) => void;
  decisionModalId: string | null;
  setDecisionModalId: (id: string | null) => void;
  experiments: ExperimentRun[];
  lastToast: { id: number; type: 'info' | 'error' | 'success'; message: string } | null;
  dismissToast: () => void;
  notify: (type: 'info' | 'error' | 'success', message: string) => void;

  // V2/V3 Map & UI state
  mapType: 'roadmap' | 'satellite' | 'terrain';
  setMapType: (t: 'roadmap' | 'satellite' | 'terrain') => void;
  followVehicle: FollowVehicleTarget | null;
  setFollowVehicle: (v: FollowVehicleTarget | null) => void;
  followPausedByUser: boolean;
  setFollowPausedByUser: (paused: boolean) => void;
  recenterFollowVehicle: () => void;
  fitRouteRequest: { vehicleId: string; seq: number } | null;
  requestFitRoute: (vehicleId: string) => void;
  routePlans: Record<string, RoutePlan>;
  setVehicleRoutePlan: (vehicleId: string, plan: RoutePlan) => void;
  vehicleSnapshots: Record<string, VehicleAnimationState>;
  updateVehicleSnapshots: (snapshots: Record<string, VehicleAnimationState>) => void;
  preferredAlternativeByVehicle: Record<string, number>;
  selectVehicleAlternativeRoute: (vehicleId: string, altIndex: number) => void;
  reportIncidentMode: boolean;
  setReportIncidentMode: (on: boolean) => void;
  alertCentreOpen: boolean;
  setAlertCentreOpen: (open: boolean) => void;
  rightDrawerOpen: boolean;
  setRightDrawerOpen: (open: boolean) => void;
  timelineOpen: boolean;
  setTimelineOpen: (open: boolean) => void;
  alerts: AlertRecord[];
  acknowledgedAlertIds: Record<string, boolean>;
  acknowledgeAlert: (alertId: string) => void;
  liveRoutesCache: Record<string, LiveRoutePolylineCacheEntry>;
  cacheLiveRoute: (entry: LiveRoutePolylineCacheEntry) => void;
  applyResolvedNodeLocations: (updates: NodeGeoResolutionUpdate[]) => void;
  addCustomJunction: (input: { name: string; geo: GeoPoint; placeId?: string }) => void;

  // Camera jump request (consumed once by map, never fights user pan/zoom)
  cameraTarget: { geo: GeoPoint; zoom: number; seq: number } | null;
  flyToLocation: (geo: GeoPoint, zoom?: number) => void;
  resetMapOverview: () => void;

  // Simulation controls
  startSimulation: () => void;
  pauseSimulation: () => void;
  emergencyStop: () => void;
  stepOnce: () => void;
  resetSimulation: () => void;
  setSpeed: (speed: 1 | 2 | 5 | 10) => void;

  // Scenario & config
  loadScenario: (scenarioId: string) => void;
  updateConfig: (patch: Partial<SimulationConfig>, rebuild?: boolean) => void;
  resetConfigToDefaults: () => void;
  setCity: (cityId: SimulationConfig['cityId']) => void;
  refreshApiStatus: () => Promise<void>;

  // Transit actions
  adjustDemandMultiplier: (val: number) => void;
  toggleRouteDisruption: (routeId: string) => void;
  recomputeTransitAllocation: () => void;

  // Emergency actions
  reportIncident: (input: {
    title: string;
    type: IncidentType;
    nodeId: string;
    zoneId: ZoneId;
    severity: number;
    escalationRisk: number;
    peopleAffected: number;
    requiredResourceType: EmergencyResourceType;
    requiredCapacity: number;
  }) => void;
  updateIncidentSeverity: (incidentId: string, severity: number) => void;
  toggleResourceAvailability: (resourceId: string) => void;
  recomputeEmergencyAllocation: () => void;
  resolveIncident: (incidentId: string) => void;
  acknowledgeZoneAlert: (zoneId: ZoneId) => void;

  // Traffic actions
  toggleRoadBlock: (roadId: string) => void;
  toggleRoadLane: (roadId: string) => void;
  requestPedestrianCrossing: (intersectionId: string) => void;
  adjustApproachArrival: (intersectionId: string, dir: 'N' | 'E' | 'S' | 'W', delta: number) => void;

  // Decisions
  handleApproveDecision: (decisionId: string) => ActionResult;
  handleRejectDecision: (decisionId: string, reason?: string) => void;
  handleManualOverride: (incidentId: string, resourceId: string, reason: string) => ActionResult;
  attachAiSummary: (decisionId: string, summary: string) => void;

  // Experiments
  runComparisonExperiment: (scenarioId?: string, durationTicks?: number) => ExperimentRun;
}

const CityContext = createContext<CityContextValue | null>(null);

function loadSavedConfig(): Partial<SimulationConfig> | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return undefined;
    return JSON.parse(raw) as Partial<SimulationConfig>;
  } catch {
    return undefined;
  }
}

function loadSavedExperiments(): ExperimentRun[] {
  try {
    const raw = localStorage.getItem(STORAGE_EXPERIMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

function buildBootState(): CityState {
  const saved = loadSavedConfig();
  const base = createInitialCityState(saved);
  updateTransitForecasts(base);
  evaluateZoneRisks(base);
  base.metrics = computeCityMetrics(base);
  base.metricsHistory = [base.metrics];
  return base;
}

function recomputeSchematicPositionsFromGeo(state: CityState): void {
  const nodeList = Object.values(state.nodes);
  if (nodeList.length < 2) return;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const n of nodeList) {
    if (n.geo.lat < minLat) minLat = n.geo.lat;
    if (n.geo.lat > maxLat) maxLat = n.geo.lat;
    if (n.geo.lng < minLng) minLng = n.geo.lng;
    if (n.geo.lng > maxLng) maxLng = n.geo.lng;
  }
  const latPad = Math.max(0.008, (maxLat - minLat) * 0.12);
  const lngPad = Math.max(0.01, (maxLng - minLng) * 0.1);
  const bounds = {
    minLat: minLat - latPad,
    maxLat: maxLat + latPad,
    minLng: minLng - lngPad,
    maxLng: maxLng + lngPad,
  };
  for (const node of nodeList) {
    node.pos = geoToSchematic(node.geo, bounds, 1000, 640, 56);
  }
  for (const inter of Object.values(state.intersections)) {
    const n = state.nodes[inter.id];
    if (n) {
      inter.pos = { ...n.pos };
      inter.geo = { ...n.geo };
    }
  }
  for (const stop of Object.values(state.busStops)) {
    const n = state.nodes[stop.nodeId];
    if (n) {
      stop.pos = { ...n.pos };
      stop.geo = { ...n.geo };
    }
  }
  for (const h of Object.values(state.hospitals)) {
    const n = state.nodes[h.nodeId];
    if (n) {
      h.pos = { ...n.pos };
      h.geo = { ...n.geo };
    }
  }
  for (const inc of Object.values(state.incidents)) {
    const n = state.nodes[inc.nodeId];
    if (n) {
      inc.pos = { ...n.pos };
      inc.geo = { ...n.geo };
    }
  }
  for (const res of Object.values(state.resources)) {
    const n = state.nodes[res.currentNodeId];
    if (n) {
      res.pos = { ...n.pos };
      res.geo = { ...n.geo };
    }
  }
}

export function CityProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CityState>(() => buildBootState());
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [selectedAsset, setSelectedAssetState] = useState<SelectedAsset>(null);
  const [layers, setLayers] = useState<MapLayerVisibility>(DEFAULT_LAYERS);
  const [decisionModalId, setDecisionModalId] = useState<string | null>(null);
  const [experiments, setExperiments] = useState<ExperimentRun[]>(() => loadSavedExperiments());
  const [lastToast, setLastToast] = useState<{
    id: number;
    type: 'info' | 'error' | 'success';
    message: string;
  } | null>(null);

  // V2/V3 interactive states
  const [mapType, setMapType] = useState<'roadmap' | 'satellite' | 'terrain'>('roadmap');
  const [followVehicle, setFollowVehicleState] = useState<FollowVehicleTarget | null>(null);
  const [followPausedByUser, setFollowPausedByUser] = useState(false);
  const [fitRouteRequest, setFitRouteRequest] = useState<{ vehicleId: string; seq: number } | null>(null);
  const [routePlans, setRoutePlans] = useState<Record<string, RoutePlan>>({});
  const [vehicleSnapshots, setVehicleSnapshots] = useState<Record<string, VehicleAnimationState>>({});
  const [preferredAlternativeByVehicle, setPreferredAlternativeByVehicle] = useState<Record<string, number>>({});
  const [reportIncidentMode, setReportIncidentMode] = useState(false);
  const [alertCentreOpen, setAlertCentreOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(true);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [acknowledgedAlertIds, setAcknowledgedAlertIds] = useState<Record<string, boolean>>({});
  const [liveRoutesCache, setLiveRoutesCache] = useState<Record<string, LiveRoutePolylineCacheEntry>>(
    () => loadPersistedEdgeCache(state.config.cityId)
  );
  const [cameraTarget, setCameraTarget] = useState<{ geo: GeoPoint; zoom: number; seq: number } | null>(null);

  const timerRef = useRef<number | null>(null);
  const toastSeq = useRef(0);
  const cameraSeq = useRef(0);
  const fitSeq = useRef(0);
  const persistCacheTimerRef = useRef<number | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const setFollowVehicle = useCallback((v: FollowVehicleTarget | null) => {
    setFollowVehicleState(v);
    setFollowPausedByUser(false);
  }, []);

  const recenterFollowVehicle = useCallback(() => {
    setFollowPausedByUser(false);
    if (followVehicle) {
      const snap = vehicleSnapshots[followVehicle.id];
      const fallbackGeo =
        followVehicle.kind === 'bus'
          ? state.buses[followVehicle.id]?.geo
          : state.resources[followVehicle.id]?.geo;
      const geo = snap?.position ?? fallbackGeo;
      if (geo) {
        cameraSeq.current += 1;
        setCameraTarget({ geo, zoom: 15, seq: cameraSeq.current });
      }
    }
  }, [followVehicle, state.buses, state.resources, vehicleSnapshots]);

  const requestFitRoute = useCallback((vehicleId: string) => {
    fitSeq.current += 1;
    setFitRouteRequest({ vehicleId, seq: fitSeq.current });
    setFollowPausedByUser(true);
  }, []);

  const setVehicleRoutePlan = useCallback((vehicleId: string, plan: RoutePlan) => {
    setRoutePlans((prev) => {
      const existing = prev[vehicleId];
      if (
        existing &&
        existing.routeId === plan.routeId &&
        existing.routeStatus === plan.routeStatus &&
        existing.decodedPath.length === plan.decodedPath.length &&
        existing.dataSource === plan.dataSource
      ) {
        return prev;
      }
      return { ...prev, [vehicleId]: plan };
    });
  }, []);

  const updateVehicleSnapshots = useCallback((snapshots: Record<string, VehicleAnimationState>) => {
    setVehicleSnapshots(snapshots);
  }, []);

  const selectVehicleAlternativeRoute = useCallback((vehicleId: string, altIndex: number) => {
    setPreferredAlternativeByVehicle((prev) => ({ ...prev, [vehicleId]: altIndex }));
  }, []);

  const notify = useCallback((type: 'info' | 'error' | 'success', message: string) => {
    toastSeq.current += 1;
    setLastToast({ id: toastSeq.current, type, message });
  }, []);

  const dismissToast = useCallback(() => setLastToast(null), []);

  const flyToLocation = useCallback((geo: GeoPoint, zoom = 14) => {
    cameraSeq.current += 1;
    setCameraTarget({ geo, zoom, seq: cameraSeq.current });
  }, []);

  const resetMapOverview = useCallback(() => {
    setFollowVehicle(null);
    setFollowPausedByUser(false);
    setSelectedAssetState(null);
    cameraSeq.current += 1;
    setCameraTarget({
      geo: state.config.centerGeo,
      zoom: state.config.cityId === 'visakhapatnam' ? 12 : 13,
      seq: cameraSeq.current,
    });
  }, [setFollowVehicle, state.config.centerGeo, state.config.cityId]);

  const refreshApiStatus = useCallback(async () => {
    const status = await fetchServerConfig();
    const clientKeyPresent = Boolean(
      import.meta.env.VITE_GOOGLE_MAPS_API_KEY &&
        String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY).trim().length > 0
    );
    setState((prev) => ({
      ...prev,
      lastApiStatus: {
        ...status,
        mapsJsConfigured: status.mapsJsConfigured || clientKeyPresent,
        connectivity:
          status.mapsJsConfigured || clientKeyPresent || status.routesApiConfigured
            ? 'connected'
            : 'simulation_only',
        lastSuccessfulUpdate: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      },
    }));
  }, []);

  useEffect(() => {
    void refreshApiStatus();
  }, [refreshApiStatus]);

  useEffect(() => {
    if (!lastToast) return;
    const t = window.setTimeout(() => setLastToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [lastToast]);

  // Controlled simulation execution loop (strictly guarded against duplicate timers)
  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }

    if (!state.running || state.emergencyStopped) return;

    const intervalMs = Math.max(180, Math.round(1100 / state.config.speedMultiplier));
    timerRef.current = window.setInterval(() => {
      setState((prev) => {
        if (!prev.running || prev.emergencyStopped) return prev;
        const next = cloneCityState(prev);
        stepSimulationTick(next, true);
        return next;
      });
    }, intervalMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [state.running, state.emergencyStopped, state.config.speedMultiplier]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(state.config));
    } catch {
      // ignore storage quota errors
    }
  }, [state.config]);

  const focusedZoneId: ZoneId | null = selectedAsset?.kind === 'zone' ? selectedAsset.id : null;
  const focusedJunctionId: string | null =
    selectedAsset?.kind === 'intersection' ? selectedAsset.id : null;

  const setSelectedAsset = useCallback(
    (asset: SelectedAsset) => {
      setSelectedAssetState(asset);
      if (asset) {
        setRightDrawerOpen(true);
        if (asset.kind === 'intersection' && state.intersections[asset.id]) {
          flyToLocation(state.intersections[asset.id].geo, 15);
        } else if (asset.kind === 'incident' && state.incidents[asset.id]) {
          flyToLocation(state.incidents[asset.id].geo, 15);
        }
      }
    },
    [flyToLocation, state.incidents, state.intersections]
  );

  const focusZone = useCallback((zoneId: ZoneId | null) => {
    setSelectedAssetState(zoneId ? { kind: 'zone', id: zoneId } : null);
  }, []);

  const focusJunction = useCallback(
    (junctionId: string | null) => {
      if (!junctionId) {
        setSelectedAssetState(null);
        resetMapOverview();
        return;
      }
      const inter = state.intersections[junctionId];
      if (!inter) return;
      setSelectedAssetState({ kind: 'intersection', id: junctionId });
      setRightDrawerOpen(true);
      setFollowVehicle(null);
      flyToLocation(inter.geo, 15);
    },
    [flyToLocation, resetMapOverview, state.intersections]
  );

  const toggleLayer = useCallback((key: keyof MapLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const setLayer = useCallback((key: keyof MapLayerVisibility, value: boolean) => {
    setLayers((prev) => ({ ...prev, [key]: value }));
  }, []);

  const cacheLiveRoute = useCallback(
    (entry: LiveRoutePolylineCacheEntry) => {
      setLiveRoutesCache((prev) => {
        const next = { ...prev, [entry.key]: entry };
        if (persistCacheTimerRef.current !== null) {
          window.clearTimeout(persistCacheTimerRef.current);
        }
        persistCacheTimerRef.current = window.setTimeout(() => {
          persistEdgeCache(state.config.cityId, next);
          persistCacheTimerRef.current = null;
        }, 1200);
        return next;
      });
    },
    [state.config.cityId]
  );

  const applyResolvedNodeLocations = useCallback((updates: NodeGeoResolutionUpdate[]) => {
    if (updates.length === 0) return;
    setState((prev) => {
      const next = cloneCityState(prev);
      let changed = false;
      for (const u of updates) {
        const node = next.nodes[u.nodeId];
        if (!node) continue;
        node.geo = u.geo;
        node.geoVerified = true;
        node.placeId = u.placeId;
        node.dataSource = 'LIVE';
        node.lastUpdatedAt = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        if (next.intersections[u.nodeId]) {
          next.intersections[u.nodeId].geo = u.geo;
          next.intersections[u.nodeId].geoVerified = true;
          next.intersections[u.nodeId].placeId = u.placeId;
          next.intersections[u.nodeId].dataSource = 'LIVE';
        }
        changed = true;
      }
      if (!changed) return prev;
      recomputeSchematicPositionsFromGeo(next);
      next.dataSourceSummary.roadGraph = 'LIVE';
      next.lastApiStatus.lastSuccessfulUpdate = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      next.lastApiStatus.connectivity = 'connected';
      return next;
    });
  }, []);

  const addCustomJunction = useCallback(
    (input: { name: string; geo: GeoPoint; placeId?: string }) => {
      let createdId = '';
      setState((prev) => {
        const next = cloneCityState(prev);
        const existing = Object.values(next.intersections).find(
          (i) => i.placeId && input.placeId && i.placeId === input.placeId
        );
        if (existing) {
          createdId = existing.id;
          return prev;
        }
        const id = `J_CUSTOM_${Object.keys(next.intersections).length + 1}`;
        createdId = id;
        // Connect to nearest existing junction
        const nearest = Object.values(next.intersections).sort((a, b) => {
          const da = Math.hypot(a.geo.lat - input.geo.lat, a.geo.lng - input.geo.lng);
          const db = Math.hypot(b.geo.lat - input.geo.lat, b.geo.lng - input.geo.lng);
          return da - db;
        })[0];

        next.nodes[id] = {
          id,
          name: input.name,
          placeId: input.placeId,
          geoVerified: true,
          type: 'intersection',
          zoneId: nearest?.zoneId ?? 'north',
          geo: input.geo,
          pos: { x: 500, y: 320 },
          dataSource: 'LIVE',
          lastUpdatedAt: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
        };

        const mkApp = (direction: 'N' | 'E' | 'S' | 'W') => ({
          direction,
          arrivalRate: 4.5,
          queueLength: 4,
          density: 0.2,
          avgWaitSec: 10,
          accumulatedDelaySec: 20,
          saturationFlowPerMin: 24,
          lanesOpen: 2,
          maxLanes: 2,
          lastServedTick: next.tick,
        });

        next.intersections[id] = {
          id,
          nodeId: id,
          name: input.name,
          zoneId: nearest?.zoneId ?? 'north',
          geo: input.geo,
          pos: { x: 500, y: 320 },
          geoVerified: true,
          placeId: input.placeId,
          monitoringRadiusMeters: 600,
          dataSource: 'LIVE',
          signal: {
            id: `SIG_${id}`,
            intersectionId: id,
            currentPhase: 'NS_GREEN',
            phaseRemainingSec: 16,
            phaseElapsedSec: 4,
            cycleCount: 1,
            approaches: { N: mkApp('N'), E: mkApp('E'), S: mkApp('S'), W: mkApp('W') },
            pedestrianRequested: false,
            pedestrianWaitSec: 0,
            pedestrianActiveRemainingSec: 0,
            priorityRequests: [],
            strategy: next.config.strategyMode === 'fixed_baseline' ? 'fixed' : 'adaptive',
            recommendedNextPhase: 'EW_GREEN',
            lastAdjustmentReason: 'Added by operator via Google Places search',
            totalThroughput: 0,
            maxQueueObserved: 4,
            nsPressure: 0.2,
            ewPressure: 0.2,
            dataSource: 'SIMULATED',
          },
        };

        if (nearest) {
          const rid = `R_${id}_${nearest.id}`;
          next.roads[rid] = {
            id: rid,
            name: `${input.name}–${nearest.name} Link`,
            from: id,
            to: nearest.id,
            zoneId: nearest.zoneId,
            distanceKm: 1.8,
            freeFlowSpeedKmh: 40,
            currentSpeedKmh: 30,
            travelTimeMin: 3.6,
            capacity: 26,
            vehicleCount: 8,
            queueLength: 2,
            congestionLevel: 0.31,
            lanesTotal: 2,
            lanesAvailable: 2,
            blocked: false,
            dataSource: 'SIMULATED',
          };
          next.zones[nearest.zoneId].intersectionIds.push(id);
          next.zones[nearest.zoneId].roadIds.push(rid);
        }

        recomputeSchematicPositionsFromGeo(next);
        evaluateZoneRisks(next);
        appendTimelineEvent(next, {
          zoneId: nearest?.zoneId ?? 'citywide',
          category: 'operator',
          eventType: 'JUNCTION_ADDED',
          severity: 'info',
          message: `Added verified monitoring hub "${input.name}" from Google Places search.`,
          assetRef: { kind: 'intersection', id },
        });
        return next;
      });
      if (createdId) {
        flyToLocation(input.geo, 15);
        setSelectedAssetState({ kind: 'intersection', id: createdId });
        notify('success', `Monitoring hub "${input.name}" added.`);
      }
    },
    [flyToLocation, notify]
  );

  const acknowledgeAlert = useCallback((alertId: string) => {
    setAcknowledgedAlertIds((prev) => ({ ...prev, [alertId]: true }));
  }, []);

  // Derived unified alert inbox from single authoritative CityState
  const alerts: AlertRecord[] = useMemo(() => {
    const list: AlertRecord[] = [];
    for (const inc of Object.values(state.incidents)) {
      if (inc.status === 'resolved') continue;
      const relatedDec = state.decisions.find(
        (d) =>
          d.payload?.incidentId === inc.id &&
          (d.status === 'pending_approval' || d.status === 'recommended')
      );
      const isCrit = inc.severity >= 4 || inc.urgency.weightedScore >= 70;
      const alertId = `ALT-INC-${inc.id}`;
      list.push({
        id: alertId,
        category: 'emergency',
        severity: isCrit ? 'critical' : 'high',
        title: `${inc.id}: ${inc.title}`,
        description:
          inc.unservedReason ??
          `Severity ${inc.severity}/5 · ${inc.peopleAffected} affected · Urgency ${inc.urgency.weightedScore}`,
        triggerCondition: inc.unservedReason
          ? 'No compatible resource available'
          : `Urgency score ${inc.urgency.weightedScore}/100`,
        locationLabel: state.nodes[inc.nodeId]?.name ?? inc.nodeId,
        junctionId: inc.nodeId,
        zoneId: inc.zoneId,
        geo: inc.geo,
        timestampLabel: inc.reportedTimeLabel,
        status:
          inc.status === 'dispatched' || inc.status === 'on_scene'
            ? 'response_underway'
            : acknowledgedAlertIds[alertId]
              ? 'acknowledged'
              : relatedDec
                ? 'action_pending'
                : 'new',
        relatedDecisionId: relatedDec?.id,
        assetRef: { kind: 'incident', id: inc.id },
      });
    }
    for (const inter of Object.values(state.intersections)) {
      if (!inter.risk || inter.risk.alertLevel === 'normal' || inter.risk.criticalIncidentOverride) {
        continue;
      }
      if (inter.risk.alertLevel === 'high' || inter.risk.alertLevel === 'critical') {
        const alertId = `ALT-JNC-${inter.id}`;
        list.push({
          id: alertId,
          category: 'traffic',
          severity: inter.risk.alertLevel,
          title: `${inter.name} Risk ${inter.risk.score}`,
          description: `Primary driver: ${inter.risk.primaryFactor}`,
          triggerCondition: `Junction risk score reached ${inter.risk.score}/100`,
          locationLabel: inter.name,
          junctionId: inter.id,
          zoneId: inter.zoneId,
          geo: inter.geo,
          timestampLabel: inter.risk.lastUpdatedLabel ?? state.metrics.timeLabel,
          status: acknowledgedAlertIds[alertId] ? 'acknowledged' : 'new',
          assetRef: { kind: 'intersection', id: inter.id },
        });
      }
    }
    for (const road of Object.values(state.roads)) {
      if (!road.blocked) continue;
      const alertId = `ALT-RD-${road.id}`;
      const fromNode = state.nodes[road.from];
      list.push({
        id: alertId,
        category: 'road',
        severity: 'high',
        title: `Road Closure: ${road.name}`,
        description: road.blockReason ?? 'Corridor blocked; rerouting active.',
        triggerCondition: 'Corridor capacity dropped to 0',
        locationLabel: road.name,
        junctionId: road.from,
        zoneId: road.zoneId,
        geo: fromNode?.geo,
        timestampLabel: state.metrics.timeLabel,
        status: acknowledgedAlertIds[alertId] ? 'acknowledged' : 'new',
        assetRef: { kind: 'road', id: road.id },
      });
    }
    for (const stop of Object.values(state.busStops)) {
      if (!stop.overcrowded) continue;
      const alertId = `ALT-BS-${stop.id}`;
      list.push({
        id: alertId,
        category: 'transit',
        severity: stop.waitingPassengers >= 38 ? 'high' : 'warning',
        title: `Overcrowding: ${stop.name}`,
        description: `${stop.waitingPassengers} passengers waiting (avg ${stop.avgWaitMin} min)`,
        triggerCondition: 'Waiting count exceeded overcrowding threshold',
        locationLabel: stop.name,
        junctionId: stop.nodeId,
        zoneId: stop.zoneId,
        geo: stop.geo,
        timestampLabel: state.metrics.timeLabel,
        status: acknowledgedAlertIds[alertId] ? 'acknowledged' : 'new',
        assetRef: { kind: 'bus_stop', id: stop.id },
      });
    }
    for (const res of Object.values(state.resources)) {
      if (res.available) continue;
      const alertId = `ALT-RES-${res.id}`;
      list.push({
        id: alertId,
        category: 'resource',
        severity: 'warning',
        title: `${res.callsign} (${res.id}) Offline`,
        description: res.unavailableReason ?? 'Resource unavailable for dispatch.',
        triggerCondition: 'Resource status set to unavailable',
        locationLabel: state.nodes[res.currentNodeId]?.name ?? res.currentNodeId,
        zoneId: res.zoneId,
        geo: res.geo,
        timestampLabel: state.metrics.timeLabel,
        status: acknowledgedAlertIds[alertId] ? 'acknowledged' : 'new',
        assetRef: { kind: 'resource', id: res.id },
      });
    }
    const sevRank: Record<string, number> = { critical: 0, high: 1, warning: 2, normal: 3 };
    return list.sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9));
  }, [
    acknowledgedAlertIds,
    state.busStops,
    state.decisions,
    state.incidents,
    state.intersections,
    state.metrics.timeLabel,
    state.nodes,
    state.resources,
    state.roads,
  ]);

  const mutate = useCallback((fn: (draft: CityState) => void) => {
    setState((prev) => {
      const next = cloneCityState(prev);
      fn(next);
      next.metrics = computeCityMetrics(next);
      return next;
    });
  }, []);

  const startSimulation = useCallback(() => {
    mutate((draft) => {
      draft.emergencyStopped = false;
      draft.running = true;
    });
  }, [mutate]);

  const pauseSimulation = useCallback(() => {
    mutate((draft) => {
      draft.running = false;
    });
  }, [mutate]);

  const emergencyStop = useCallback(() => {
    mutate((draft) => {
      draft.running = false;
      draft.emergencyStopped = true;
      appendTimelineEvent(draft, {
        zoneId: 'citywide',
        category: 'operator',
        eventType: 'EMERGENCY_STOP',
        severity: 'warning',
        message: 'Simulation paused by emergency stop. All state, queues, and pending decisions preserved.',
      });
    });
    notify('info', 'Simulation paused (emergency stop). State preserved.');
  }, [mutate, notify]);

  const stepOnce = useCallback(() => {
    mutate((draft) => {
      draft.running = false;
      draft.emergencyStopped = false;
      stepSimulationTick(draft, true);
    });
  }, [mutate]);

  const resetSimulation = useCallback(() => {
    setState((prev) => {
      const preset = SCENARIO_PRESETS.find((s) => s.id === 'normal')!;
      const fresh = applyScenarioPreset(preset, {
        ...prev,
        config: {
          ...prev.config,
          demandMultiplier: 1.0,
          trafficMultiplier: 1.0,
          activeScenarioId: 'normal',
        },
      });
      fresh.lastApiStatus = prev.lastApiStatus;
      return fresh;
    });
    setSelectedAssetState(null);
    setFollowVehicle(null);
    setDecisionModalId(null);
    setAcknowledgedAlertIds({});
    notify('info', 'Simulation reset to initial city state.');
  }, [notify]);

  const setSpeed = useCallback(
    (speed: 1 | 2 | 5 | 10) => {
      mutate((draft) => {
        draft.config.speedMultiplier = speed;
      });
    },
    [mutate]
  );

  const loadScenario = useCallback(
    (scenarioId: string) => {
      const preset = SCENARIO_PRESETS.find((s) => s.id === scenarioId);
      if (!preset) return;
      setState((prev) => {
        const next = applyScenarioPreset(preset, prev);
        next.lastApiStatus = prev.lastApiStatus;
        next.running = prev.running;
        // Preserve already verified Google Places coordinates across scenario switches!
        for (const [nid, oldNode] of Object.entries(prev.nodes)) {
          if (oldNode.geoVerified && next.nodes[nid]) {
            next.nodes[nid].geo = { ...oldNode.geo };
            next.nodes[nid].geoVerified = true;
            next.nodes[nid].placeId = oldNode.placeId;
            next.nodes[nid].dataSource = 'LIVE';
            if (next.intersections[nid]) {
              next.intersections[nid].geo = { ...oldNode.geo };
              next.intersections[nid].geoVerified = true;
              next.intersections[nid].placeId = oldNode.placeId;
              next.intersections[nid].dataSource = 'LIVE';
            }
          }
        }
        recomputeSchematicPositionsFromGeo(next);
        evaluateZoneRisks(next);
        next.metrics = computeCityMetrics(next);
        return next;
      });
      setAcknowledgedAlertIds({});
      setFollowVehicle(null);
      if (state.config.autoFocusCritical && preset.incidents && preset.incidents.length > 0) {
        const firstIncNode = state.nodes[preset.incidents[0].nodeId];
        if (firstIncNode) {
          flyToLocation(firstIncNode.geo, 14);
          setSelectedAssetState({ kind: 'intersection', id: firstIncNode.id });
        }
      }
      notify('success', `Scenario ${preset.code}: ${preset.name} loaded.`);
    },
    [flyToLocation, notify, state.config.autoFocusCritical, state.nodes]
  );

  const updateConfig = useCallback((patch: Partial<SimulationConfig>, rebuild = false) => {
    setState((prev) => {
      const merged: SimulationConfig = {
        ...prev.config,
        ...patch,
        riskWeights: { ...prev.config.riskWeights, ...(patch.riskWeights ?? {}) },
        riskThresholds: { ...prev.config.riskThresholds, ...(patch.riskThresholds ?? {}) },
        urgencyWeights: { ...prev.config.urgencyWeights, ...(patch.urgencyWeights ?? {}) },
        signalConstraints: {
          ...prev.config.signalConstraints,
          ...(patch.signalConstraints ?? {}),
        },
      };
      if (rebuild) {
        const fresh = createInitialCityState(merged);
        updateTransitForecasts(fresh);
        evaluateZoneRisks(fresh);
        fresh.metrics = computeCityMetrics(fresh);
        fresh.metricsHistory = [fresh.metrics];
        fresh.lastApiStatus = prev.lastApiStatus;
        return fresh;
      }
      const next = cloneCityState(prev);
      next.config = merged;
      next.dataSourceSummary.routeEtas =
        merged.operatingMode === 'live_assisted' && prev.lastApiStatus.routesApiConfigured
          ? 'LIVE'
          : merged.operatingMode === 'live_assisted'
            ? 'ESTIMATED'
            : 'SIMULATED';
      recalculateAllIncidentUrgencies(next);
      updateTransitForecasts(next);
      evaluateZoneRisks(next);
      next.metrics = computeCityMetrics(next);
      return next;
    });
  }, []);

  const resetConfigToDefaults = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_CONFIG_KEY);
    } catch {
      // ignore
    }
    setState((prev) => {
      const fresh = createInitialCityState();
      updateTransitForecasts(fresh);
      evaluateZoneRisks(fresh);
      fresh.metrics = computeCityMetrics(fresh);
      fresh.metricsHistory = [fresh.metrics];
      fresh.lastApiStatus = prev.lastApiStatus;
      return fresh;
    });
    notify('info', 'Settings reset to factory defaults.');
  }, [notify]);

  const setCity = useCallback(
    (cityId: SimulationConfig['cityId']) => {
      updateConfig({ cityId }, true);
      setSelectedAssetState(null);
      setFollowVehicle(null);
      setRoutePlans({});
      setVehicleSnapshots({});
      setPreferredAlternativeByVehicle({});
      setLiveRoutesCache(loadPersistedEdgeCache(cityId));
      cameraSeq.current += 1;
      const center =
        cityId === 'visakhapatnam'
          ? { lat: 17.7215, lng: 83.285 }
          : cityId === 'vizianagaram'
            ? { lat: 18.1067, lng: 83.3956 }
            : { lat: 16.5062, lng: 80.648 };
      setCameraTarget({
        geo: center,
        zoom: cityId === 'vizianagaram' ? 13 : 12,
        seq: cameraSeq.current,
      });
      notify('success', `Switched city digital twin to ${cityId.charAt(0).toUpperCase() + cityId.slice(1)}.`);
    },
    [notify, updateConfig]
  );

  const adjustDemandMultiplier = useCallback(
    (val: number) => {
      mutate((draft) => {
        draft.config.demandMultiplier = Math.max(0.5, Math.min(3.0, Number(val.toFixed(2))));
        if (val >= 1.6) {
          for (const stop of Object.values(draft.busStops)) {
            if (stop.zoneId === 'north' || stop.zoneId === 'south') {
              stop.waitingPassengers = Math.min(60, Math.round(stop.waitingPassengers * 1.18 + 4));
              stop.overcrowded = stop.waitingPassengers >= 26;
            }
          }
          dispatchOrchestratorEvent(draft, 'DEMAND_SURGE', {
            zoneId: 'north',
            message: `Passenger demand increased to ${val.toFixed(1)}×. Re-evaluating route capacity & fleet allocation.`,
          });
        } else {
          updateTransitForecasts(draft);
          evaluateZoneRisks(draft);
        }
      });
    },
    [mutate]
  );

  const toggleRouteDisruption = useCallback(
    (routeId: string) => {
      mutate((draft) => {
        const route = draft.routes[routeId];
        if (!route) return;
        route.disrupted = !route.disrupted;
        if (route.disrupted) {
          route.disruptionReason = 'Manual operator service disruption active.';
          appendTimelineEvent(draft, {
            zoneId: route.zones[0] ?? 'citywide',
            category: 'transit',
            eventType: 'ROUTE_DISRUPTED',
            severity: 'warning',
            message: `Route ${route.code} (${route.name}) marked disrupted by operator.`,
          });
          dispatchOrchestratorEvent(draft, 'OVERCROWDING_DETECTED', { zoneId: route.zones[0] ?? 'north' });
        } else {
          route.disruptionReason = undefined;
          recalculateDisruptedBusRoutes(draft);
          appendTimelineEvent(draft, {
            zoneId: route.zones[0] ?? 'citywide',
            category: 'transit',
            eventType: 'ROUTE_RESTORED',
            severity: 'resolved',
            message: `Route ${route.code} (${route.name}) restored to normal service.`,
          });
        }
        evaluateZoneRisks(draft);
      });
    },
    [mutate]
  );

  const recomputeTransitAllocation = useCallback(() => {
    mutate((draft) => {
      draft.lastRecommendationKeyTick = {};
      dispatchOrchestratorEvent(draft, 'DEMAND_SURGE', {
        zoneId: 'citywide',
        message: 'Operator triggered manual transit forecast & fleet allocation recomputation.',
      });
    });
    notify('info', 'Transit forecast and fleet allocation recomputed.');
  }, [mutate, notify]);

  const reportIncident = useCallback(
    (input: {
      title: string;
      type: IncidentType;
      nodeId: string;
      zoneId: ZoneId;
      severity: number;
      escalationRisk: number;
      peopleAffected: number;
      requiredResourceType: EmergencyResourceType;
      requiredCapacity: number;
    }) => {
      let createdId = '';
      mutate((draft) => {
        const inc = createIncidentRecord(draft, input);
        createdId = inc.id;
        draft.incidents[inc.id] = inc;
        dispatchOrchestratorEvent(draft, 'INCIDENT_REPORTED', {
          zoneId: inc.zoneId,
          incidentId: inc.id,
          message: `New incident ${inc.id} reported at ${draft.nodes[inc.nodeId]?.name ?? inc.nodeId}: ${inc.title} (severity ${inc.severity}/5).`,
        });
      });
      setReportIncidentMode(false);
      notify('success', `Reported ${createdId || 'new incident'} and updated emergency recommendations.`);
    },
    [mutate, notify]
  );

  const updateIncidentSeverity = useCallback(
    (incidentId: string, severity: number) => {
      mutate((draft) => {
        const inc = draft.incidents[incidentId];
        if (!inc || inc.status === 'resolved') return;
        inc.severity = Math.max(1, Math.min(5, severity));
        dispatchOrchestratorEvent(draft, 'INCIDENT_UPDATED', {
          zoneId: inc.zoneId,
          incidentId,
          message: `Incident ${incidentId} severity updated to ${inc.severity}/5. Urgency ranking recomputed.`,
        });
      });
    },
    [mutate]
  );

  const toggleResourceAvailability = useCallback(
    (resourceId: string) => {
      mutate((draft) => {
        const res = draft.resources[resourceId];
        if (!res) return;
        if (res.available) {
          res.available = false;
          res.status = 'unavailable';
          res.unavailableReason = 'Marked offline by operator';
          res.assignedIncidentId = undefined;
          dispatchOrchestratorEvent(draft, 'RESOURCE_UNAVAILABLE', {
            zoneId: res.zoneId,
            resourceId,
          });
        } else {
          res.available = true;
          res.status = 'available';
          res.unavailableReason = undefined;
          dispatchOrchestratorEvent(draft, 'INCIDENT_UPDATED', {
            zoneId: res.zoneId,
            message: `${res.callsign} (${res.id}) returned to available status. Recomputing emergency plan.`,
          });
        }
      });
    },
    [mutate]
  );

  const recomputeEmergencyAllocation = useCallback(() => {
    mutate((draft) => {
      dispatchOrchestratorEvent(draft, 'INCIDENT_UPDATED', {
        zoneId: 'citywide',
        message: 'Emergency allocation plan recomputed manually.',
      });
    });
    notify('info', 'Emergency priority ranking and allocations recomputed.');
  }, [mutate, notify]);

  const resolveIncident = useCallback(
    (incidentId: string) => {
      mutate((draft) => {
        dispatchOrchestratorEvent(draft, 'INCIDENT_RESOLVED', { incidentId });
      });
      notify('success', `Incident ${incidentId} resolved; resources released.`);
    },
    [mutate, notify]
  );

  const acknowledgeZoneAlert = useCallback(
    (zoneId: ZoneId) => {
      mutate((draft) => {
        draft.zones[zoneId].acknowledged = true;
        appendTimelineEvent(draft, {
          zoneId,
          category: 'operator',
          eventType: 'ALERT_ACKNOWLEDGED',
          severity: 'info',
          message: `Operator acknowledged active alert in ${draft.zones[zoneId].name}.`,
        });
      });
    },
    [mutate]
  );

  const toggleRoadBlock = useCallback(
    (roadId: string) => {
      mutate((draft) => {
        const road = draft.roads[roadId];
        if (!road) return;
        if (road.blocked) {
          dispatchOrchestratorEvent(draft, 'ROAD_REOPENED', { roadId });
        } else {
          road.blockReason = 'Blocked by operator';
          dispatchOrchestratorEvent(draft, 'ROAD_BLOCKED', { roadId });
        }
      });
    },
    [mutate]
  );

  const toggleRoadLane = useCallback(
    (roadId: string) => {
      mutate((draft) => {
        const road = draft.roads[roadId];
        if (!road || road.blocked) return;
        road.lanesAvailable = road.lanesAvailable > 1 ? road.lanesAvailable - 1 : road.lanesTotal;
        appendTimelineEvent(draft, {
          zoneId: road.zoneId,
          category: 'traffic',
          eventType: 'LANE_DISRUPTION',
          severity: road.lanesAvailable < road.lanesTotal ? 'warning' : 'resolved',
          message: `${road.name} now operating with ${road.lanesAvailable}/${road.lanesTotal} lanes.`,
          assetRef: { kind: 'road', id: road.id },
        });
        evaluateZoneRisks(draft);
      });
    },
    [mutate]
  );

  const requestPedestrianCrossing = useCallback(
    (intersectionId: string) => {
      mutate((draft) => {
        dispatchOrchestratorEvent(draft, 'PEDESTRIAN_REQUEST', { intersectionId });
      });
      notify('info', 'Protected pedestrian crossing requested.');
    },
    [mutate, notify]
  );

  const adjustApproachArrival = useCallback(
    (intersectionId: string, dir: 'N' | 'E' | 'S' | 'W', delta: number) => {
      mutate((draft) => {
        const ap = draft.intersections[intersectionId]?.signal.approaches[dir];
        if (!ap) return;
        ap.arrivalRate = Math.max(0.5, Math.min(24, Number((ap.arrivalRate + delta).toFixed(1))));
        ap.queueLength = Math.max(0, ap.queueLength + (delta > 0 ? 3 : -2));
        ap.density = Math.min(1, ap.queueLength / 26);
        evaluateZoneRisks(draft);
      });
    },
    [mutate]
  );

  const handleApproveDecision = useCallback(
    (decisionId: string): ActionResult => {
      const next = cloneCityState(stateRef.current);
      const result = approveDecision(next, decisionId);
      if (result.ok) {
        next.metrics = computeCityMetrics(next);
        stateRef.current = next;
        setState(next);
        notify('success', `Decision ${decisionId} approved and executing.`);
      } else if (result.error) {
        notify('error', result.error);
      }
      return result;
    },
    [notify]
  );

  const handleRejectDecision = useCallback(
    (decisionId: string, reason?: string) => {
      mutate((draft) => {
        rejectDecision(draft, decisionId, reason);
      });
      notify('info', `Decision ${decisionId} rejected.`);
    },
    [mutate, notify]
  );

  const handleManualOverride = useCallback(
    (incidentId: string, resourceId: string, reason: string): ActionResult => {
      const next = cloneCityState(stateRef.current);
      const result = manualOverrideDispatch(next, incidentId, resourceId, reason);
      if (result.ok) {
        next.metrics = computeCityMetrics(next);
        stateRef.current = next;
        setState(next);
        notify('success', `Manual override applied: ${resourceId} dispatched to ${incidentId}.`);
      } else if (result.error) {
        notify('error', result.error);
      }
      return result;
    },
    [notify]
  );

  const attachAiSummary = useCallback((decisionId: string, summary: string) => {
    setState((prev) => {
      const next = cloneCityState(prev);
      const dec = next.decisions.find((d: Decision) => d.id === decisionId);
      if (dec) {
        dec.aiSummary = summary;
        dec.aiSummarySource = 'LIVE_GEMINI_SUMMARY';
      }
      return next;
    });
  }, []);

  const runComparisonExperiment = useCallback(
    (scenarioId?: string, durationTicks = 40): ExperimentRun => {
      const preset =
        SCENARIO_PRESETS.find((s) => s.id === (scenarioId ?? state.config.activeScenarioId)) ??
        SCENARIO_PRESETS[1];
      const run = runStrategyComparisonExperiment(preset, state.config, durationTicks);
      setExperiments((prev) => {
        const updated = [run, ...prev.slice(0, 11)];
        try {
          localStorage.setItem(STORAGE_EXPERIMENTS_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
      notify('success', `Completed 3-strategy comparison for ${preset.name}.`);
      return run;
    },
    [notify, state.config]
  );

  return (
    <CityContext.Provider
      value={{
        state,
        activeSection,
        setActiveSection,
        selectedAsset,
        setSelectedAsset,
        focusedZoneId,
        focusZone,
        focusedJunctionId,
        focusJunction,
        layers,
        toggleLayer,
        setLayer,
        decisionModalId,
        setDecisionModalId,
        experiments,
        lastToast,
        dismissToast,
        notify,
        mapType,
        setMapType,
        followVehicle,
        setFollowVehicle,
        followPausedByUser,
        setFollowPausedByUser,
        recenterFollowVehicle,
        fitRouteRequest,
        requestFitRoute,
        routePlans,
        setVehicleRoutePlan,
        vehicleSnapshots,
        updateVehicleSnapshots,
        preferredAlternativeByVehicle,
        selectVehicleAlternativeRoute,
        reportIncidentMode,
        setReportIncidentMode,
        alertCentreOpen,
        setAlertCentreOpen,
        rightDrawerOpen,
        setRightDrawerOpen,
        timelineOpen,
        setTimelineOpen,
        alerts,
        acknowledgedAlertIds,
        acknowledgeAlert,
        liveRoutesCache,
        cacheLiveRoute,
        applyResolvedNodeLocations,
        addCustomJunction,
        cameraTarget,
        flyToLocation,
        resetMapOverview,
        startSimulation,
        pauseSimulation,
        emergencyStop,
        stepOnce,
        resetSimulation,
        setSpeed,
        loadScenario,
        updateConfig,
        resetConfigToDefaults,
        setCity,
        refreshApiStatus,
        adjustDemandMultiplier,
        toggleRouteDisruption,
        recomputeTransitAllocation,
        reportIncident,
        updateIncidentSeverity,
        toggleResourceAvailability,
        recomputeEmergencyAllocation,
        resolveIncident,
        acknowledgeZoneAlert,
        toggleRoadBlock,
        toggleRoadLane,
        requestPedestrianCrossing,
        adjustApproachArrival,
        handleApproveDecision,
        handleRejectDecision,
        handleManualOverride,
        attachAiSummary,
        runComparisonExperiment,
      }}
    >
      {children}
    </CityContext.Provider>
  );
}

export function useCity() {
  const ctx = useContext(CityContext);
  if (!ctx) throw new Error('useCity must be used inside CityProvider');
  return ctx;
}
