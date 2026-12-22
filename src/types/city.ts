export type ZoneId = 'north' | 'east' | 'south' | 'west';

export type DataSourceTag = 'LIVE' | 'SIMULATED' | 'ESTIMATED' | 'MANUAL' | 'STALE';

export type OperatingMode = 'simulation' | 'live_assisted';

export type StrategyMode = 'fixed_baseline' | 'independent' | 'integrated';

export type NavSection =
  | 'overview'
  | 'transit'
  | 'emergency'
  | 'traffic'
  | 'scenarios'
  | 'analytics'
  | 'decisions'
  | 'settings';

export type AlertLevel = 'normal' | 'warning' | 'high' | 'critical';

export type IncidentType =
  | 'road_accident'
  | 'medical_emergency'
  | 'fire_emergency'
  | 'road_obstruction'
  | 'infrastructure_disruption';

export type IncidentStatus =
  | 'reported'
  | 'assessed'
  | 'recommendation_pending'
  | 'approved'
  | 'dispatched'
  | 'on_scene'
  | 'resolved';

export type EmergencyResourceType = 'ambulance' | 'fire_unit' | 'rescue_unit';

export type DecisionStatus =
  | 'recommended'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'executing'
  | 'completed'
  | 'superseded';

export type EngineSource = 'transit' | 'emergency' | 'traffic' | 'orchestrator';

export type SignalPhase = 'NS_GREEN' | 'NS_YELLOW' | 'ALL_RED_1' | 'EW_GREEN' | 'EW_YELLOW' | 'ALL_RED_2' | 'PEDESTRIAN';

export type ApproachDir = 'N' | 'E' | 'S' | 'W';

export type OrchestratorEventType =
  | 'DEMAND_SURGE'
  | 'OVERCROWDING_DETECTED'
  | 'INCIDENT_REPORTED'
  | 'INCIDENT_UPDATED'
  | 'RESOURCE_UNAVAILABLE'
  | 'ROAD_BLOCKED'
  | 'ROAD_REOPENED'
  | 'TRAFFIC_CONGESTION'
  | 'PEDESTRIAN_REQUEST'
  | 'EMERGENCY_DISPATCH_APPROVED'
  | 'AMBULANCE_PASSED_INTERSECTION'
  | 'INCIDENT_RESOLVED';

export type SelectedAsset =
  | { kind: 'zone'; id: ZoneId }
  | { kind: 'intersection'; id: string }
  | { kind: 'bus_stop'; id: string }
  | { kind: 'bus'; id: string }
  | { kind: 'resource'; id: string }
  | { kind: 'incident'; id: string }
  | { kind: 'road'; id: string }
  | { kind: 'hospital'; id: string }
  | null;

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface SchematicPoint {
  x: number; // 0..1000
  y: number; // 0..640
}

export interface RoadNode {
  id: string;
  name: string;
  searchQuery?: string;
  placeId?: string;
  geoVerified?: boolean;
  type: 'intersection' | 'stop' | 'hospital' | 'depot' | 'landmark';
  zoneId: ZoneId;
  geo: GeoPoint;
  pos: SchematicPoint;
  dataSource: DataSourceTag;
  lastUpdatedAt?: string;
}

export interface RoadSegment {
  id: string;
  name: string;
  from: string;
  to: string;
  zoneId: ZoneId;
  crossZone?: ZoneId;
  distanceKm: number;
  freeFlowSpeedKmh: number;
  currentSpeedKmh: number;
  travelTimeMin: number;
  capacity: number; // max vehicles simultaneously comfortable
  vehicleCount: number;
  queueLength: number;
  congestionLevel: number; // 0..1
  lanesTotal: number;
  lanesAvailable: number;
  oneWay?: boolean;
  blocked: boolean;
  blockReason?: string;
  dataSource: DataSourceTag;
}

export interface ApproachState {
  direction: ApproachDir;
  arrivalRate: number; // vehicles per minute
  queueLength: number; // waiting vehicles
  density: number; // 0..1
  avgWaitSec: number;
  accumulatedDelaySec: number;
  saturationFlowPerMin: number;
  lanesOpen: number;
  maxLanes: number;
  upstreamRoadId?: string;
  downstreamRoadId?: string;
  lastServedTick: number;
}

export interface EmergencyPriorityRequest {
  id: string;
  incidentId: string;
  resourceId: string;
  requestedDir: 'NS' | 'EW';
  etaSeconds: number;
  status: 'scheduled' | 'waiting_clearance' | 'active' | 'passed' | 'blocked_by_safety';
  reason: string;
}

export interface SignalState {
  id: string;
  intersectionId: string;
  currentPhase: SignalPhase;
  phaseRemainingSec: number;
  phaseElapsedSec: number;
  cycleCount: number;
  approaches: Record<ApproachDir, ApproachState>;
  pedestrianRequested: boolean;
  pedestrianWaitSec: number;
  pedestrianActiveRemainingSec: number;
  priorityRequests: EmergencyPriorityRequest[];
  strategy: 'fixed' | 'adaptive';
  recommendedNextPhase: 'NS_GREEN' | 'EW_GREEN' | 'PEDESTRIAN';
  lastAdjustmentReason: string;
  totalThroughput: number;
  maxQueueObserved: number;
  nsPressure: number;
  ewPressure: number;
  dataSource: DataSourceTag;
}

export interface JunctionRiskSummary {
  score: number; // 0..100
  alertLevel: AlertLevel;
  congestion: number; // 0..1
  queuePressure: number; // 0..1
  overcrowding: number; // 0..1
  emergencyUrgency: number; // 0..1
  roadDisruption: number; // 0..1
  criticalIncidentOverride: boolean;
  primaryFactor: string;
  trend: 'rising' | 'stable' | 'falling';
  previousScore?: number;
  lastUpdatedLabel?: string;
  acknowledged?: boolean;
}

export interface Intersection {
  id: string;
  nodeId: string;
  name: string;
  zoneId: ZoneId;
  geo: GeoPoint;
  pos: SchematicPoint;
  geoVerified?: boolean;
  placeId?: string;
  monitoringRadiusMeters?: number;
  dataSource?: DataSourceTag;
  risk?: JunctionRiskSummary;
  signal: SignalState;
}

export interface BusStop {
  id: string;
  nodeId: string;
  name: string;
  zoneId: ZoneId;
  geo: GeoPoint;
  pos: SchematicPoint;
  waitingPassengers: number;
  avgWaitMin: number;
  maxWaitMin: number;
  totalAccumulatedWaitMin: number;
  arrivalRatePerMin: number;
  peakMultiplier: number;
  overcrowded: boolean;
  passengersServed: number;
  unservedPassengers: number;
  queueHistory: number[]; // recent waiting counts
  dataSource: DataSourceTag;
}

export interface TransitRoute {
  id: string;
  code: string;
  name: string;
  zones: ZoneId[];
  color: string;
  stopIds: string[];
  nodeSequence: string[];
  roadIds: string[];
  distanceKm: number;
  minBusesRequired: number;
  baselineBuses: number;
  assignedBusIds: string[];
  disrupted: boolean;
  disruptionReason?: string;
  detourNodeSequence?: string[];
  // Historical demand profile (24 half-hour/hourly slots simulated)
  historicalDemand: Array<{
    slot: number;
    label: string;
    dayType: 'weekday' | 'weekend';
    actualDemand: number;
  }>;
  currentDemandPerHour: number;
  forecast15Min: number;
  forecast30Min: number;
  forecast60Min: number;
  forecastMae: number;
  forecastRmse: number;
  overcrowdingRate: number; // 0..1
  dataSource: DataSourceTag;
}

export interface Bus {
  id: string;
  label: string;
  routeId: string;
  capacity: number;
  occupancy: number;
  currentNodeId: string;
  nextNodeId: string;
  progressOnEdge: number; // 0..1
  routeStopIndex: number;
  direction: 1 | -1;
  pos: SchematicPoint;
  geo?: GeoPoint;
  headingDeg?: number;
  speedKmh?: number;
  dwellRemainingSec?: number;
  availability: 'in_service' | 'repositioning' | 'standby' | 'maintenance';
  distanceTraveledKm: number;
  repositioningTargetRouteId?: string;
  repositioningRemainingSec?: number;
  dataSource: DataSourceTag;
}

export interface Hospital {
  id: string;
  nodeId: string;
  name: string;
  zoneId: ZoneId;
  geo: GeoPoint;
  pos: SchematicPoint;
  traumaBedsAvailable: number;
  totalBeds: number;
  dataSource: DataSourceTag;
}

export interface RouteOption {
  id: string;
  label: string;
  nodeSequence: string[];
  roadIds: string[];
  distanceKm: number;
  travelTimeMin: number;
  congestionScore: number; // 0..1
  blockedRoadsAvoided: string[];
  signalizedIntersections: string[];
  reason: string;
  source: DataSourceTag;
}

export interface UrgencyBreakdown {
  severityFactor: number; // 0..1
  escalationFactor: number; // 0..1
  peopleAffectedFactor: number; // 0..1
  waitingFactor: number; // 0..1
  weightedScore: number; // 0..100
}

export interface Incident {
  id: string;
  title: string;
  type: IncidentType;
  nodeId: string;
  zoneId: ZoneId;
  geo: GeoPoint;
  pos: SchematicPoint;
  reportedAtTick: number;
  reportedTimeLabel: string;
  severity: number; // 1..5 operator-assessed
  escalationRisk: number; // 0..1
  peopleAffected: number;
  requiredResourceType: EmergencyResourceType;
  requiredResourceCount: number;
  requiredCapacity: number;
  status: IncidentStatus;
  assignedResourceIds: string[];
  plannedRoute?: RouteOption;
  alternativeRoutes?: RouteOption[];
  urgency: UrgencyBreakdown;
  unservedReason?: string;
  resolvedAtTick?: number;
  dispatchedAtTick?: number;
  responseTimeMin?: number;
  dataSource: DataSourceTag;
}

export interface EmergencyResource {
  id: string;
  callsign: string;
  type: EmergencyResourceType;
  homeNodeId: string;
  currentNodeId: string;
  zoneId: ZoneId;
  pos: SchematicPoint;
  geo?: GeoPoint;
  headingDeg?: number;
  speedKmh?: number;
  capacity: number; // patient / crew capacity
  available: boolean; // operator toggleable / operational status
  unavailableReason?: string;
  status: 'available' | 'reserved' | 'en_route' | 'on_scene' | 'returning' | 'unavailable';
  assignedIncidentId?: string;
  routeNodeSequence: string[];
  routeIndex: number;
  progressOnEdge: number;
  etaMin?: number;
  estimatedAvailableTick?: number;
  dataSource: DataSourceTag;
}

export interface ZoneRiskBreakdown {
  congestion: number; // 0..1
  overcrowding: number; // 0..1
  emergencyUrgency: number; // 0..1
  resourceShortage: number; // 0..1
  roadDisruption: number; // 0..1
  weightedScore: number; // 0..100
  criticalIncidentOverride: boolean;
  overrideReason?: string;
}

export interface Zone {
  id: ZoneId;
  name: string;
  shortLabel: string;
  boundary: SchematicPoint[];
  center: SchematicPoint;
  geoCenter: GeoPoint;
  riskScore: number; // 0..100
  alertLevel: AlertLevel;
  consecutiveAlertTicks: number;
  acknowledged: boolean;
  riskBreakdown: ZoneRiskBreakdown;
  roadIds: string[];
  intersectionIds: string[];
  busStopIds: string[];
  routeIds: string[];
  incidentIds: string[];
  resourceIds: string[];
}

export interface DecisionAlternative {
  label: string;
  score: number;
  etaOrCost: string;
  reasonRejected: string;
}

export interface Decision {
  id: string;
  stateVersion: number;
  createdAtTick: number;
  timestampLabel: string;
  triggerEvent: OrchestratorEventType | string;
  zoneId: ZoneId | 'citywide';
  sourceEngine: EngineSource;
  actionType:
    | 'fleet_reallocation'
    | 'emergency_dispatch'
    | 'route_reroute'
    | 'signal_priority'
    | 'traffic_timing'
    | 'incident_escalation'
    | 'incident_resolution';
  targetId: string;
  recommendedAction: string;
  inputSummary: Record<string, string | number>;
  reasoning: string;
  alternativesConsidered: DecisionAlternative[];
  constraintsChecked: string[];
  estimatedBenefit: string;
  potentialTradeOffs: string;
  requiresApproval: boolean;
  status: DecisionStatus;
  overrideReason?: string;
  aiSummary?: string;
  aiSummarySource?: 'LIVE_GEMINI_SUMMARY';
  payload?: {
    busId?: string;
    fromRouteId?: string;
    toRouteId?: string;
    incidentId?: string;
    resourceId?: string;
    routeOption?: RouteOption;
    intersectionId?: string;
    recommendedPhase?: 'NS_GREEN' | 'EW_GREEN' | 'PEDESTRIAN';
  };
}

export interface TimelineEvent {
  id: string;
  tick: number;
  timestampLabel: string;
  zoneId: ZoneId | 'citywide';
  category: 'transit' | 'emergency' | 'traffic' | 'orchestrator' | 'operator';
  eventType: string;
  severity: 'info' | 'warning' | 'critical' | 'resolved';
  message: string;
  assetRef?: SelectedAsset;
}

export interface RiskWeights {
  congestion: number;
  queuePressure?: number;
  overcrowding: number;
  emergencyUrgency: number;
  resourceShortage: number;
  roadDisruption: number;
}

export interface RiskThresholds {
  warning: number; // default 30
  high: number; // default 55
  critical: number; // default 75
}

export interface UrgencyWeights {
  severity: number;
  escalationRisk: number;
  peopleAffected: number;
  waitingFactor: number;
}

export interface SignalConstraints {
  minGreenSec: number;
  maxGreenSec: number;
  yellowSec: number;
  allRedSec: number;
  pedestrianSec: number;
  maxWaitSec: number;
}

export interface SimulationConfig {
  cityId: 'vizianagaram' | 'visakhapatnam' | 'vijayawada';
  cityName: string;
  centerGeo: GeoPoint;
  operatingMode: OperatingMode;
  strategyMode: StrategyMode;
  seed: number;
  tickSeconds: number; // simulated seconds per tick
  speedMultiplier: 1 | 2 | 5 | 10;
  apiRefreshIntervalSec: number;
  autoFocusCritical: boolean;
  demandMultiplier: number; // 0.5..3
  trafficMultiplier: number; // 0.5..3
  busCapacity: number; // 20..80
  fleetSize: number; // 6..18
  ambulanceCount: number; // 2..6
  riskWeights: RiskWeights;
  riskThresholds: RiskThresholds;
  urgencyWeights: UrgencyWeights;
  signalConstraints: SignalConstraints;
  activeScenarioId: string;
}

export interface LiveApiStatus {
  geminiConfigured: boolean;
  routesApiConfigured: boolean;
  mapsJsConfigured: boolean;
  lastSuccessfulUpdate?: string;
  connectivity: 'simulation_only' | 'connected' | 'degraded' | 'unavailable';
  lastError?: string;
}

export interface CityMetricsSnapshot {
  tick: number;
  timeLabel: string;
  // Transit
  avgPassengerWaitMin: number;
  maxPassengerWaitMin: number;
  overcrowdingRate: number; // 0..100
  passengersServed: number;
  unservedPassengers: number;
  fleetUtilization: number; // 0..100
  totalBusDistanceKm: number;
  forecastMae: number;
  forecastRmse: number;
  // Emergency
  avgEstimatedResponseMin: number;
  criticalIncidentsServed: number;
  unassignedIncidents: number;
  emergencyResourceUtilization: number; // 0..100
  avgDispatchWaitMin: number;
  // Traffic
  avgVehicleWaitSec: number;
  maxQueueLength: number;
  vehicleThroughput: number;
  totalAccumulatedDelaySec: number;
  avgCongestionPct: number;
  emergencyCorridorDelaySec: number;
  pedestrianAvgWaitSec: number;
  // Citywide
  overallRiskScore: number;
  activeCriticalAlerts: number;
}

export interface ExperimentStrategyResult {
  strategy: StrategyMode;
  label: string;
  metrics: CityMetricsSnapshot;
  timeSeries: Array<{
    tick: number;
    label: string;
    avgPassengerWaitMin: number;
    avgVehicleWaitSec: number;
    avgCongestionPct: number;
    overallRiskScore: number;
    maxQueueLength: number;
  }>;
  zoneBreakdown: Record<
    ZoneId,
    {
      riskScore: number;
      avgCongestionPct: number;
      waitingPassengers: number;
      avgQueueLength: number;
      openIncidents: number;
    }
  >;
}

export interface ExperimentRun {
  id: string;
  timestamp: string;
  scenarioId: string;
  scenarioName: string;
  seed: number;
  durationTicks: number;
  configSummary: {
    demandMultiplier: number;
    trafficMultiplier: number;
    fleetSize: number;
    busCapacity: number;
  };
  results: {
    fixed_baseline: ExperimentStrategyResult;
    independent: ExperimentStrategyResult;
    integrated: ExperimentStrategyResult;
  };
}

export interface CityState {
  version: number; // monotonically incremented on state mutations affecting approvals
  tick: number;
  simTimeSec: number; // seconds since 06:00:00
  running: boolean;
  emergencyStopped: boolean;
  config: SimulationConfig;
  zones: Record<ZoneId, Zone>;
  nodes: Record<string, RoadNode>;
  roads: Record<string, RoadSegment>;
  intersections: Record<string, Intersection>;
  busStops: Record<string, BusStop>;
  routes: Record<string, TransitRoute>;
  buses: Record<string, Bus>;
  hospitals: Record<string, Hospital>;
  incidents: Record<string, Incident>;
  resources: Record<string, EmergencyResource>;
  decisions: Decision[];
  timeline: TimelineEvent[];
  metrics: CityMetricsSnapshot;
  metricsHistory: CityMetricsSnapshot[];
  lastRecommendationKeyTick: Record<string, number>; // loop suppression
  lastApiStatus: LiveApiStatus;
  dataSourceSummary: Record<string, DataSourceTag>;
  activePlanDiff: string[]; // latest recomputation diff messages
}

export interface ScenarioPreset {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  description: string;
  demandMultiplier: number;
  trafficMultiplier: number;
  fleetSize?: number;
  ambulanceCount?: number;
  blockRoadIds?: string[];
  pedestrianIntersectionIds?: string[];
  incidents?: Array<{
    title: string;
    type: IncidentType;
    nodeId: string;
    zoneId: ZoneId;
    severity: number;
    escalationRisk: number;
    peopleAffected: number;
    requiredResourceType: EmergencyResourceType;
    requiredCapacity: number;
  }>;
  unavailableResourceIds?: string[];
  disruptRouteIds?: string[];
  highlightFeature: string;
}

export interface MapLayerVisibility {
  zones: boolean;
  junctions: boolean;
  roads: boolean;
  liveTraffic: boolean;
  congestion: boolean;
  intersections: boolean;
  signals: boolean;
  busStops: boolean;
  buses: boolean;
  ambulances: boolean;
  hospitals: boolean;
  incidents: boolean;
  corridors: boolean;
  roadClosures: boolean;
  passengerDemand: boolean;
}

export interface AlertRecord {
  id: string;
  category: 'emergency' | 'traffic' | 'transit' | 'resource' | 'road' | 'system';
  severity: AlertLevel;
  title: string;
  description: string;
  triggerCondition: string;
  locationLabel: string;
  junctionId?: string;
  zoneId: ZoneId | 'citywide';
  geo?: GeoPoint;
  timestampLabel: string;
  status: 'new' | 'acknowledged' | 'action_pending' | 'response_underway' | 'resolved';
  relatedDecisionId?: string;
  assetRef?: SelectedAsset;
}

export interface LiveRoutePolylineCacheEntry {
  key: string;
  path: GeoPoint[];
  distanceMeters: number;
  durationSeconds: number;
  staticDurationSeconds?: number;
  trafficDelaySeconds?: number;
  encodedPolyline?: string;
  legs?: RouteLeg[];
  steps?: NavigationStep[];
  alternatives?: RouteAlternativeSummary[];
  fetchedAt: string;
  source: DataSourceTag;
}

export interface NavigationStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  staticDurationSeconds?: number;
}

export interface RouteLeg {
  distanceMeters: number;
  durationSeconds: number;
  staticDurationSeconds: number;
  steps: NavigationStep[];
}

export interface RouteAlternativeSummary {
  id: string;
  description: string;
  distanceMeters: number;
  durationSeconds: number;
  staticDurationSeconds: number;
  trafficDelaySeconds: number;
  encodedPolyline?: string;
  decodedPath: GeoPoint[];
  warnings?: string[];
  nodeSequence?: string[];
  blockedByClosures?: boolean;
}

export type RoutePlanDataSource =
  | 'LIVE_TRAFFIC'
  | 'ROAD_ROUTE'
  | 'SIMULATION_GRAPH'
  | 'ESTIMATED'
  | 'STALE';

export type RoutePlanStatus = 'active' | 'rerouting' | 'blocked_fallback' | 'no_route' | 'completed';

/**
 * Authoritative route plan shared identically between map polyline rendering
 * and the VehicleAnimationEngine. Single source of truth for road-following geometry.
 */
export interface RoutePlan {
  routeId: string;
  vehicleId: string;
  vehicleKind: 'bus' | 'ambulance' | 'emergency' | 'reposition';
  origin: GeoPoint;
  destination: GeoPoint;
  orderedWaypoints: GeoPoint[];
  waypointLabels: string[];
  encodedPolyline?: string;
  decodedPath: GeoPoint[];
  cumulativeDistances: number[];
  routeLegs: RouteLeg[];
  navigationSteps: NavigationStep[];
  totalDistanceMeters: number;
  estimatedDurationSeconds: number;
  staticDurationSeconds: number;
  trafficDelaySeconds: number;
  connectedJunctions: string[];
  roadIds: string[];
  routeVersion: number;
  dataSource: RoutePlanDataSource;
  fetchedAt: string;
  routeStatus: RoutePlanStatus;
  warning?: string;
  alternativeRoutes: RouteAlternativeSummary[];
  activeAlternativeIndex?: number;
  isLoop?: boolean;
}

export type VehicleOperationalStatus =
  | 'departing'
  | 'moving'
  | 'approaching_junction'
  | 'waiting_signal'
  | 'approaching_stop'
  | 'boarding'
  | 'delayed_congestion'
  | 'rerouting'
  | 'arriving'
  | 'arrived'
  | 'unavailable'
  | 'no_route';

export interface VehicleAnimationState {
  vehicleId: string;
  kind: 'bus' | 'resource';
  routeId: string;
  routeVersion: number;
  position: GeoPoint;
  headingDeg: number;
  targetHeadingDeg: number;
  speedKmh: number;
  targetSpeedKmh: number;
  distanceOnRouteMeters: number;
  totalDistanceTraveledMeters: number;
  remainingDistanceMeters: number;
  progress: number; // 0..1 along current RoutePlan
  currentSegmentIndex: number;
  etaSeconds: number;
  etaSource: 'LIVE_TRAFFIC' | 'ESTIMATED' | 'SIMULATED' | 'STALE';
  operationalStatus: VehicleOperationalStatus;
  statusDetail: string;
  dwellRemainingSec: number;
  waitingAtJunctionId?: string;
  waitingSignalReason?: string;
  nextStopLabel?: string;
  nextJunctionLabel?: string;
  rerouteFlashSec: number;
  lastUpdatedMs: number;
}

