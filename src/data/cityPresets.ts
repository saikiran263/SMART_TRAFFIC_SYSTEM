import type {
  Bus,
  BusStop,
  CityState,
  EmergencyResource,
  GeoPoint,
  Hospital,
  Intersection,
  RoadNode,
  RoadSegment,
  ScenarioPreset,
  SimulationConfig,
  TransitRoute,
  Zone,
  ZoneId,
} from '../types/city';
import { SeededRng, formatSimTime, round1 } from '../utils/rng';

export interface CityPresetMeta {
  id: 'visakhapatnam' | 'vizianagaram' | 'vijayawada';
  name: string;
  stateLabel: string;
  centerGeo: GeoPoint;
  defaultZoom: number;
  description: string;
}

export const CITY_PRESETS: CityPresetMeta[] = [
  {
    id: 'visakhapatnam',
    name: 'Visakhapatnam',
    stateLabel: 'Andhra Pradesh, India',
    centerGeo: { lat: 17.7215, lng: 83.285 },
    defaultZoom: 12,
    description:
      'Primary coastal command centre covering 12 named monitoring hubs (NAD, Maddilapalem, Gajuwaka, RTC Complex, Asilmetta, Siripuram, and more).',
  },
  {
    id: 'vizianagaram',
    name: 'Vizianagaram',
    stateLabel: 'Andhra Pradesh, India',
    centerGeo: { lat: 18.1067, lng: 83.3956 },
    defaultZoom: 13,
    description:
      'Alternative urban digital twin preset mapped onto the shared corridor topology.',
  },
  {
    id: 'vijayawada',
    name: 'Vijayawada',
    stateLabel: 'Andhra Pradesh, India',
    centerGeo: { lat: 16.5062, lng: 80.648 },
    defaultZoom: 12,
    description:
      'Alternative central junction preset mapped onto the shared corridor topology.',
  },
];

export const DEFAULT_CONFIG: SimulationConfig = {
  cityId: 'visakhapatnam',
  cityName: 'Visakhapatnam',
  centerGeo: { lat: 17.7215, lng: 83.285 },
  operatingMode: 'simulation',
  strategyMode: 'integrated',
  seed: 202604,
  tickSeconds: 5,
  speedMultiplier: 1,
  apiRefreshIntervalSec: 60,
  autoFocusCritical: false,
  demandMultiplier: 1.0,
  trafficMultiplier: 1.0,
  busCapacity: 45,
  fleetSize: 12,
  ambulanceCount: 4,
  riskWeights: {
    congestion: 0.3,
    queuePressure: 0.2,
    overcrowding: 0.15,
    emergencyUrgency: 0.25,
    resourceShortage: 0.1,
    roadDisruption: 0.1,
  },
  riskThresholds: {
    warning: 30,
    high: 55,
    critical: 75,
  },
  urgencyWeights: {
    severity: 0.4,
    escalationRisk: 0.3,
    peopleAffected: 0.2,
    waitingFactor: 0.1,
  },
  signalConstraints: {
    minGreenSec: 12,
    maxGreenSec: 45,
    yellowSec: 4,
    allRedSec: 2,
    pedestrianSec: 10,
    maxWaitSec: 75,
  },
  activeScenarioId: 'normal',
};

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'normal',
    code: 'A',
    name: 'Normal City Operations',
    subtitle: 'Balanced traffic, demand, and emergency capacity',
    description:
      'Standard flow across all 12 Visakhapatnam monitoring junctions with 12 buses and 4 ambulances active.',
    demandMultiplier: 1.0,
    trafficMultiplier: 1.0,
    highlightFeature: 'Steady-state monitoring',
  },
  {
    id: 'rush_hour',
    code: 'B',
    name: 'Morning Rush Hour',
    subtitle: 'High transit demand and arterial congestion',
    description:
      'Surges passenger demand (2.1×) and vehicle arrivals (1.8×) along RTC Complex, Maddilapalem, Asilmetta, and NAD Junction.',
    demandMultiplier: 2.1,
    trafficMultiplier: 1.8,
    highlightFeature: 'Overcrowding forecast & fleet reallocation',
  },
  {
    id: 'multi_accident',
    code: 'C',
    name: 'Multiple Simultaneous Accidents',
    subtitle: '3 incidents (NAD, Gajuwaka, Asilmetta), 2 ambulances ready',
    description:
      'Triggers simultaneous incidents at NAD Junction, Gajuwaka Junction, and Asilmetta Junction while two ambulances are offline to demonstrate priority ranking and unserved incident tracking.',
    demandMultiplier: 1.2,
    trafficMultiplier: 1.35,
    unavailableResourceIds: ['AMB-03', 'AMB-04'],
    incidents: [
      {
        title: 'Multi-vehicle collision at NAD Junction',
        type: 'road_accident',
        nodeId: 'I_W1',
        zoneId: 'west',
        severity: 5,
        escalationRisk: 0.85,
        peopleAffected: 7,
        requiredResourceType: 'ambulance',
        requiredCapacity: 2,
      },
      {
        title: 'Medical emergency at Gajuwaka Junction',
        type: 'medical_emergency',
        nodeId: 'I_W2',
        zoneId: 'west',
        severity: 4,
        escalationRisk: 0.72,
        peopleAffected: 2,
        requiredResourceType: 'ambulance',
        requiredCapacity: 1,
      },
      {
        title: 'Two-wheeler crash at Asilmetta Junction',
        type: 'road_accident',
        nodeId: 'I_C1',
        zoneId: 'north',
        severity: 3,
        escalationRisk: 0.45,
        peopleAffected: 3,
        requiredResourceType: 'ambulance',
        requiredCapacity: 1,
      },
    ],
    highlightFeature: 'Priority ranking & unserved incident handling',
  },
  {
    id: 'road_blockage',
    code: 'D',
    name: 'Major Road Closure',
    subtitle: 'Asilmetta–Jagadamba arterial closure forcing reroutes',
    description:
      'Blocks the primary Asilmetta–Jagadamba corridor. Automatically invalidates active routes and recalculates bus detours and emergency paths.',
    demandMultiplier: 1.25,
    trafficMultiplier: 1.45,
    blockRoadIds: ['R_C1_C2'],
    disruptRouteIds: ['RT_N1'],
    incidents: [
      {
        title: 'Fallen tree & debris blocking Asilmetta Rd',
        type: 'road_obstruction',
        nodeId: 'I_C1',
        zoneId: 'north',
        severity: 3,
        escalationRisk: 0.35,
        peopleAffected: 2,
        requiredResourceType: 'ambulance',
        requiredCapacity: 1,
      },
    ],
    highlightFeature: 'Graph invalidation & dynamic rerouting',
  },
  {
    id: 'peak_emergency',
    code: 'E',
    name: 'Emergency During Congestion',
    subtitle: 'Cross-engine peak crisis coordination',
    description:
      'Combines rush-hour passenger overcrowding, elevated queues, and a critical highway collision at Siripuram/MVP corridor.',
    demandMultiplier: 2.0,
    trafficMultiplier: 1.9,
    incidents: [
      {
        title: 'Bus–truck collision near MVP Colony',
        type: 'road_accident',
        nodeId: 'I_E2',
        zoneId: 'east',
        severity: 5,
        escalationRisk: 0.9,
        peopleAffected: 9,
        requiredResourceType: 'ambulance',
        requiredCapacity: 2,
      },
    ],
    highlightFeature: 'Integrated transit, emergency & signal priority',
  },
  {
    id: 'transit_overcrowding',
    code: 'F',
    name: 'Public Transport Overcrowding',
    subtitle: 'Peak boarding surge at Maddilapalem & RTC Complex',
    description:
      'Surges commuter arrivals (2.5×) on Maddilapalem, RTC Complex, and Dwaraka Nagar stops to trigger demand forecasting and fleet redistribution.',
    demandMultiplier: 2.5,
    trafficMultiplier: 1.35,
    disruptRouteIds: ['RT_E1'],
    highlightFeature: 'Demand surge & dynamic fleet allocation',
  },
  {
    id: 'resource_failure',
    code: 'G',
    name: 'Ambulance Unavailable',
    subtitle: 'Nearest ambulance goes offline mid-recommendation',
    description:
      'Creates a medical emergency at RTC Complex and takes AMB-01 offline so the optimizer invalidates stale plans and recomputes a revised allocation.',
    demandMultiplier: 1.1,
    trafficMultiplier: 1.25,
    unavailableResourceIds: ['AMB-01'],
    incidents: [
      {
        title: 'Acute trauma call at RTC Complex',
        type: 'medical_emergency',
        nodeId: 'I_S2',
        zoneId: 'south',
        severity: 5,
        escalationRisk: 0.82,
        peopleAffected: 2,
        requiredResourceType: 'ambulance',
        requiredCapacity: 1,
      },
    ],
    highlightFeature: 'Stale plan invalidation & dynamic recomputation',
  },
  {
    id: 'pedestrian_conflict',
    code: 'H',
    name: 'Pedestrian Priority Conflict',
    subtitle: 'Hard safety clearance before signal priority',
    description:
      'Triggers a protected pedestrian crossing interval at Asilmetta, Jagadamba, and Siripuram alongside an emergency dispatch to show safety locks never break.',
    demandMultiplier: 1.2,
    trafficMultiplier: 1.4,
    pedestrianIntersectionIds: ['I_C1', 'I_C2', 'I_E1'],
    incidents: [
      {
        title: 'Emergency medical transfer at Jagadamba',
        type: 'medical_emergency',
        nodeId: 'I_C2',
        zoneId: 'south',
        severity: 4,
        escalationRisk: 0.78,
        peopleAffected: 1,
        requiredResourceType: 'ambulance',
        requiredCapacity: 1,
      },
    ],
    highlightFeature: 'Hard safety constraint enforcement',
  },
  {
    id: 'multi_zone_crisis',
    code: 'I',
    name: 'Multi-Junction Crisis',
    subtitle: 'Simultaneous red alerts across 3 hubs + road closure',
    description:
      'Triggers severe emergencies at Siripuram, Gajuwaka, and Dwaraka Nagar plus a blocked east connector so operators manage independent critical alerts.',
    demandMultiplier: 1.75,
    trafficMultiplier: 1.7,
    blockRoadIds: ['R_E1_S2'],
    incidents: [
      {
        title: 'Electrical fire near MVP Colony',
        type: 'fire_emergency',
        nodeId: 'I_E2',
        zoneId: 'east',
        severity: 5,
        escalationRisk: 0.92,
        peopleAffected: 8,
        requiredResourceType: 'ambulance',
        requiredCapacity: 2,
      },
      {
        title: 'Severe crash at Gajuwaka Junction',
        type: 'road_accident',
        nodeId: 'I_W2',
        zoneId: 'west',
        severity: 5,
        escalationRisk: 0.85,
        peopleAffected: 5,
        requiredResourceType: 'ambulance',
        requiredCapacity: 2,
      },
      {
        title: 'Gas leak evacuation at Dwaraka Nagar',
        type: 'infrastructure_disruption',
        nodeId: 'I_S1',
        zoneId: 'south',
        severity: 4,
        escalationRisk: 0.76,
        peopleAffected: 12,
        requiredResourceType: 'ambulance',
        requiredCapacity: 2,
      },
    ],
    highlightFeature: 'Simultaneous multi-junction red alerts',
  },
];

function offsetGeo(center: GeoPoint, x: number, y: number, spanLng = 0.14, spanLat = 0.085): GeoPoint {
  // Approximate schematic-to-city-offset coordinates used strictly as SIMULATED
  // fallback placeholders until Google Places API resolves live verified locations.
  const dLng = ((x - 500) / 1000) * spanLng;
  const dLat = ((320 - y) / 640) * spanLat;
  return {
    lat: Number((center.lat + dLat).toFixed(6)),
    lng: Number((center.lng + dLng).toFixed(6)),
  };
}

function generateHistoricalDemand(baseHourly: number, seed: number, peakBoost: number) {
  const rng = new SeededRng(seed);
  const series: TransitRoute['historicalDemand'] = [];
  const slots = [
    { slot: 0, label: '06:00', mult: 0.55 },
    { slot: 1, label: '06:30', mult: 0.72 },
    { slot: 2, label: '07:00', mult: 0.98 },
    { slot: 3, label: '07:30', mult: 1.25 * peakBoost },
    { slot: 4, label: '08:00', mult: 1.48 * peakBoost },
    { slot: 5, label: '08:30', mult: 1.56 * peakBoost },
    { slot: 6, label: '09:00', mult: 1.42 * peakBoost },
    { slot: 7, label: '09:30', mult: 1.15 },
    { slot: 8, label: '10:00', mult: 0.92 },
    { slot: 9, label: '10:30', mult: 0.84 },
    { slot: 10, label: '11:00', mult: 0.78 },
    { slot: 11, label: '11:30', mult: 0.82 },
    { slot: 12, label: '12:00', mult: 0.95 },
    { slot: 13, label: '12:30', mult: 1.02 },
    { slot: 14, label: '13:00', mult: 0.94 },
    { slot: 15, label: '13:30', mult: 0.88 },
    { slot: 16, label: '14:00', mult: 0.85 },
    { slot: 17, label: '14:30', mult: 0.91 },
    { slot: 18, label: '15:00', mult: 1.05 },
    { slot: 19, label: '15:30', mult: 1.18 },
    { slot: 20, label: '16:00', mult: 1.32 * peakBoost },
    { slot: 21, label: '16:30', mult: 1.45 * peakBoost },
    { slot: 22, label: '17:00', mult: 1.52 * peakBoost },
    { slot: 23, label: '17:30', mult: 1.34 * peakBoost },
  ];

  for (const s of slots) {
    const noise = rng.range(0.88, 1.12);
    series.push({
      slot: s.slot,
      label: s.label,
      dayType: 'weekday',
      actualDemand: Math.max(12, Math.round(baseHourly * s.mult * noise)),
    });
  }
  return series;
}

const CITY_NODE_NAMES: Record<string, Record<string, { name: string; query: string }>> = {
  visakhapatnam: {
    I_N1: { name: 'Maddilapalem Junction', query: 'Maddilapalem Junction, Visakhapatnam, Andhra Pradesh, India' },
    I_N2: { name: 'Hanumanthawaka Junction', query: 'Hanumanthawaka Junction, Visakhapatnam, Andhra Pradesh, India' },
    I_C1: { name: 'Asilmetta Junction', query: 'Asilmetta Junction, Visakhapatnam, Andhra Pradesh, India' },
    I_C2: { name: 'Jagadamba Junction', query: 'Jagadamba Junction, Visakhapatnam, Andhra Pradesh, India' },
    I_E1: { name: 'Siripuram Junction', query: 'Siripuram Junction, Visakhapatnam, Andhra Pradesh, India' },
    I_E2: { name: 'MVP Colony', query: 'MVP Colony, Visakhapatnam, Andhra Pradesh, India' },
    I_S1: { name: 'Dwaraka Nagar', query: 'Dwaraka Nagar, Visakhapatnam, Andhra Pradesh, India' },
    I_S2: { name: 'RTC Complex', query: 'RTC Complex, Dwaraka Nagar, Visakhapatnam, Andhra Pradesh, India' },
    I_W1: { name: 'NAD Junction', query: 'NAD Junction, Visakhapatnam, Andhra Pradesh, India' },
    I_W2: { name: 'Gajuwaka Junction', query: 'Gajuwaka Junction, Visakhapatnam, Andhra Pradesh, India' },
    I_V1: { name: 'Gopalapatnam', query: 'Gopalapatnam, Visakhapatnam, Andhra Pradesh, India' },
    I_V2: { name: 'Kurmannapalem', query: 'Kurmannapalem, Visakhapatnam, Andhra Pradesh, India' },
    H_1: { name: 'King George Hospital', query: 'King George Hospital, Visakhapatnam, Andhra Pradesh, India' },
    H_2: { name: 'SevenHills Hospital', query: 'SevenHills Hospital, Visakhapatnam, Andhra Pradesh, India' },
    H_3: { name: 'Apollo Hospitals Vizag', query: 'Apollo Hospitals, Arilova, Visakhapatnam, Andhra Pradesh, India' },
  },
  vizianagaram: {
    I_N1: { name: 'Balaji Junction', query: 'Balaji Junction, Vizianagaram, Andhra Pradesh, India' },
    I_N2: { name: 'Kothapeta Circle', query: 'Kothapeta, Vizianagaram, Andhra Pradesh, India' },
    I_C1: { name: 'Fort Junction', query: 'Vizianagaram Fort, Vizianagaram, Andhra Pradesh, India' },
    I_C2: { name: 'Clock Tower Square', query: 'Clock Tower, Vizianagaram, Andhra Pradesh, India' },
    I_E1: { name: 'Collectorate Crossing', query: 'Collectorate, Vizianagaram, Andhra Pradesh, India' },
    I_E2: { name: 'Ring Bypass East', query: 'NH 26, Vizianagaram, Andhra Pradesh, India' },
    I_S1: { name: 'Railway Overbridge', query: 'Vizianagaram Railway Station, Andhra Pradesh, India' },
    I_S2: { name: 'RTC Complex Gate', query: 'RTC Complex, Vizianagaram, Andhra Pradesh, India' },
    I_W1: { name: 'Kothagraharam Cross', query: 'Kothagraharam, Vizianagaram, Andhra Pradesh, India' },
    I_W2: { name: 'Cantonment West', query: 'Cantonment, Vizianagaram, Andhra Pradesh, India' },
    I_V1: { name: 'Phool Bagh Cross', query: 'Phool Bagh, Vizianagaram, Andhra Pradesh, India' },
    I_V2: { name: 'Dharmapuri Junction', query: 'Dharmapuri, Vizianagaram, Andhra Pradesh, India' },
    H_1: { name: 'Maharaja Govt Hospital', query: 'Maharaja Hospital, Vizianagaram, Andhra Pradesh, India' },
    H_2: { name: 'Tirumala Trauma Care', query: 'Tirumala Hospital, Vizianagaram, Andhra Pradesh, India' },
    H_3: { name: 'KIMS City Medical', query: 'Vizianagaram Hospital, Andhra Pradesh, India' },
  },
  vijayawada: {
    I_N1: { name: 'Eluru Rd Cross', query: 'Eluru Road, Vijayawada, Andhra Pradesh, India' },
    I_N2: { name: 'Gunadala Circle', query: 'Gunadala, Vijayawada, Andhra Pradesh, India' },
    I_C1: { name: 'Benz Circle', query: 'Benz Circle, Vijayawada, Andhra Pradesh, India' },
    I_C2: { name: 'Besant Rd Square', query: 'Besant Road, Vijayawada, Andhra Pradesh, India' },
    I_E1: { name: 'Auto Nagar Gate', query: 'Auto Nagar, Vijayawada, Andhra Pradesh, India' },
    I_E2: { name: 'Bypass East Jn', query: 'Ramavarappadu, Vijayawada, Andhra Pradesh, India' },
    I_S1: { name: 'PNBS Overbridge', query: 'Pandit Nehru Bus Station, Vijayawada, Andhra Pradesh, India' },
    I_S2: { name: 'Canal Rd Gate', query: 'Bandar Road, Vijayawada, Andhra Pradesh, India' },
    I_W1: { name: 'Gollapudi Cross', query: 'Gollapudi, Vijayawada, Andhra Pradesh, India' },
    I_W2: { name: 'Bhavanipuram West', query: 'Bhavanipuram, Vijayawada, Andhra Pradesh, India' },
    I_V1: { name: 'Patamata Junction', query: 'Patamata, Vijayawada, Andhra Pradesh, India' },
    I_V2: { name: 'Kanuru Cross', query: 'Kanuru, Vijayawada, Andhra Pradesh, India' },
    H_1: { name: 'GGH General Hospital', query: 'Government General Hospital, Vijayawada, Andhra Pradesh, India' },
    H_2: { name: 'Ramesh Hospitals', query: 'Ramesh Hospitals, Vijayawada, Andhra Pradesh, India' },
    H_3: { name: 'Manipal Hospital', query: 'Manipal Hospital, Tadepalli, Vijayawada, Andhra Pradesh, India' },
  },
};

export function createInitialCityState(overrideConfig?: Partial<SimulationConfig>): CityState {
  const config: SimulationConfig = {
    ...DEFAULT_CONFIG,
    ...overrideConfig,
    riskWeights: { ...DEFAULT_CONFIG.riskWeights, ...(overrideConfig?.riskWeights ?? {}) },
    riskThresholds: { ...DEFAULT_CONFIG.riskThresholds, ...(overrideConfig?.riskThresholds ?? {}) },
    urgencyWeights: { ...DEFAULT_CONFIG.urgencyWeights, ...(overrideConfig?.urgencyWeights ?? {}) },
    signalConstraints: {
      ...DEFAULT_CONFIG.signalConstraints,
      ...(overrideConfig?.signalConstraints ?? {}),
    },
  };

  const preset = CITY_PRESETS.find((c) => c.id === config.cityId) ?? CITY_PRESETS[0];
  config.cityName = preset.name;
  config.centerGeo = preset.centerGeo;
  const labels = CITY_NODE_NAMES[config.cityId] ?? CITY_NODE_NAMES.visakhapatnam;
  const rng = new SeededRng(config.seed);

  // 12 named monitored junction hubs (Visakhapatnam schematic layout relative positions
  // used until live Google Places API resolves verified coordinates).
  const intersectionSpecs: Array<{
    id: string;
    zoneId: ZoneId;
    x: number;
    y: number;
    initialPhase: 'NS_GREEN' | 'EW_GREEN';
  }> = [
    { id: 'I_N1', zoneId: 'north', x: 585, y: 185, initialPhase: 'NS_GREEN' }, // Maddilapalem
    { id: 'I_N2', zoneId: 'north', x: 705, y: 95, initialPhase: 'EW_GREEN' }, // Hanumanthawaka
    { id: 'I_C1', zoneId: 'north', x: 580, y: 315, initialPhase: 'NS_GREEN' }, // Asilmetta
    { id: 'I_C2', zoneId: 'south', x: 615, y: 415, initialPhase: 'EW_GREEN' }, // Jagadamba
    { id: 'I_E1', zoneId: 'east', x: 725, y: 325, initialPhase: 'NS_GREEN' }, // Siripuram
    { id: 'I_E2', zoneId: 'east', x: 830, y: 210, initialPhase: 'EW_GREEN' }, // MVP Colony
    { id: 'I_S1', zoneId: 'south', x: 475, y: 295, initialPhase: 'NS_GREEN' }, // Dwaraka Nagar
    { id: 'I_S2', zoneId: 'south', x: 530, y: 365, initialPhase: 'EW_GREEN' }, // RTC Complex
    { id: 'I_W1', zoneId: 'west', x: 315, y: 240, initialPhase: 'EW_GREEN' }, // NAD Junction
    { id: 'I_W2', zoneId: 'west', x: 210, y: 445, initialPhase: 'NS_GREEN' }, // Gajuwaka
    { id: 'I_V1', zoneId: 'west', x: 215, y: 175, initialPhase: 'EW_GREEN' }, // Gopalapatnam
    { id: 'I_V2', zoneId: 'west', x: 105, y: 515, initialPhase: 'NS_GREEN' }, // Kurmannapalem
  ];

  const nodes: Record<string, RoadNode> = {};
  const intersections: Record<string, Intersection> = {};
  const spanLng = config.cityId === 'visakhapatnam' ? 0.16 : 0.06;
  const spanLat = config.cityId === 'visakhapatnam' ? 0.095 : 0.04;

  for (const spec of intersectionSpecs) {
    const geo = offsetGeo(config.centerGeo, spec.x, spec.y, spanLng, spanLat);
    const meta = labels[spec.id];
    nodes[spec.id] = {
      id: spec.id,
      name: meta.name,
      searchQuery: meta.query,
      geoVerified: false,
      type: 'intersection',
      zoneId: spec.zoneId,
      geo,
      pos: { x: spec.x, y: spec.y },
      dataSource: 'SIMULATED',
    };

    const mkApproach = (dir: 'N' | 'E' | 'S' | 'W', baseArr: number) => {
      const q = rng.int(3, 10);
      return {
        direction: dir,
        arrivalRate: round1(baseArr * config.trafficMultiplier),
        queueLength: q,
        density: Math.min(1, q / 24),
        avgWaitSec: round1(q * 2.4),
        accumulatedDelaySec: q * 6,
        saturationFlowPerMin: 24,
        lanesOpen: 2,
        maxLanes: 2,
        lastServedTick: 0,
      };
    };

    intersections[spec.id] = {
      id: spec.id,
      nodeId: spec.id,
      name: meta.name,
      zoneId: spec.zoneId,
      geo,
      pos: { x: spec.x, y: spec.y },
      geoVerified: false,
      monitoringRadiusMeters: 650,
      dataSource: 'SIMULATED',
      signal: {
        id: `SIG_${spec.id}`,
        intersectionId: spec.id,
        currentPhase: spec.initialPhase,
        phaseRemainingSec: rng.int(10, 22),
        phaseElapsedSec: rng.int(4, 14),
        cycleCount: 1,
        approaches: {
          N: mkApproach('N', rng.range(4.2, 7.6)),
          E: mkApproach('E', rng.range(3.8, 7.4)),
          S: mkApproach('S', rng.range(4.0, 7.2)),
          W: mkApproach('W', rng.range(3.5, 6.9)),
        },
        pedestrianRequested: false,
        pedestrianWaitSec: 0,
        pedestrianActiveRemainingSec: 0,
        priorityRequests: [],
        strategy: config.strategyMode === 'fixed_baseline' ? 'fixed' : 'adaptive',
        recommendedNextPhase: spec.initialPhase === 'NS_GREEN' ? 'EW_GREEN' : 'NS_GREEN',
        lastAdjustmentReason: 'Initial balanced signal cycle',
        totalThroughput: rng.int(45, 95),
        maxQueueObserved: 11,
        nsPressure: 0.35,
        ewPressure: 0.32,
        dataSource: 'SIMULATED',
      },
    };
  }

  // 3 simulated hospital facilities
  const hospitalSpecs: Array<{
    id: string;
    zoneId: ZoneId;
    x: number;
    y: number;
    beds: number;
    avail: number;
  }> = [
    { id: 'H_1', zoneId: 'south', x: 560, y: 495, beds: 28, avail: 11 }, // KGH
    { id: 'H_2', zoneId: 'east', x: 760, y: 385, beds: 20, avail: 7 }, // SevenHills
    { id: 'H_3', zoneId: 'north', x: 650, y: 120, beds: 22, avail: 8 }, // Apollo
  ];

  const hospitals: Record<string, Hospital> = {};
  for (const hs of hospitalSpecs) {
    const geo = offsetGeo(config.centerGeo, hs.x, hs.y, spanLng, spanLat);
    const meta = labels[hs.id];
    nodes[hs.id] = {
      id: hs.id,
      name: meta.name,
      searchQuery: meta.query,
      geoVerified: false,
      type: 'hospital',
      zoneId: hs.zoneId,
      geo,
      pos: { x: hs.x, y: hs.y },
      dataSource: 'SIMULATED',
    };
    hospitals[hs.id] = {
      id: hs.id,
      nodeId: hs.id,
      name: meta.name,
      zoneId: hs.zoneId,
      geo,
      pos: { x: hs.x, y: hs.y },
      traumaBedsAvailable: hs.avail,
      totalBeds: hs.beds,
      dataSource: 'SIMULATED',
    };
  }

  // Connected arterial network linking all 12 Visakhapatnam junctions + 3 hospitals
  const roadDefs: Array<{
    id: string;
    name: string;
    from: string;
    to: string;
    zoneId: ZoneId;
    crossZone?: ZoneId;
    dist: number;
    speed: number;
    cap: number;
    lanes: number;
  }> = [
    { id: 'R_N1_N2', name: 'NH-16 Maddilapalem–Hanumanthawaka', from: 'I_N1', to: 'I_N2', zoneId: 'north', dist: 2.8, speed: 50, cap: 40, lanes: 3 },
    { id: 'R_N1_C1', name: 'Maddilapalem–Asilmetta Arterial', from: 'I_N1', to: 'I_C1', zoneId: 'north', dist: 2.4, speed: 42, cap: 34, lanes: 2 },
    { id: 'R_N2_E2', name: 'Hanumanthawaka–MVP Bypass', from: 'I_N2', to: 'I_E2', zoneId: 'north', crossZone: 'east', dist: 3.1, speed: 48, cap: 32, lanes: 2 },
    { id: 'R_C1_C2', name: 'Asilmetta–Jagadamba Corridor', from: 'I_C1', to: 'I_C2', zoneId: 'north', crossZone: 'south', dist: 1.6, speed: 32, cap: 26, lanes: 2 },
    { id: 'R_N1_E2', name: 'Maddilapalem–MVP Sector Rd', from: 'I_N1', to: 'I_E2', zoneId: 'east', crossZone: 'north', dist: 2.9, speed: 40, cap: 28, lanes: 2 },
    { id: 'R_C1_E1', name: 'VIP Rd (Asilmetta–Siripuram)', from: 'I_C1', to: 'I_E1', zoneId: 'east', crossZone: 'north', dist: 2.1, speed: 38, cap: 30, lanes: 2 },
    { id: 'R_E1_E2', name: 'Siripuram–MVP Beach Link', from: 'I_E1', to: 'I_E2', zoneId: 'east', dist: 2.4, speed: 44, cap: 30, lanes: 2 },
    { id: 'R_C2_E1', name: 'Siripuram–Jagadamba Rd', from: 'I_C2', to: 'I_E1', zoneId: 'east', crossZone: 'south', dist: 1.9, speed: 36, cap: 28, lanes: 2 },
    { id: 'R_E1_S2', name: 'Waltair Main Rd–RTC', from: 'I_E1', to: 'I_S2', zoneId: 'east', crossZone: 'south', dist: 2.3, speed: 38, cap: 28, lanes: 2 },
    { id: 'R_C1_S2', name: 'Asilmetta–RTC Complex Rd', from: 'I_C1', to: 'I_S2', zoneId: 'south', crossZone: 'north', dist: 1.0, speed: 30, cap: 28, lanes: 2 },
    { id: 'R_C2_S2', name: 'Jagadamba–RTC Spine', from: 'I_C2', to: 'I_S2', zoneId: 'south', dist: 1.5, speed: 34, cap: 30, lanes: 2 },
    { id: 'R_S1_S2', name: 'Dwaraka Nagar–RTC Rd', from: 'I_S1', to: 'I_S2', zoneId: 'south', dist: 1.1, speed: 32, cap: 28, lanes: 2 },
    { id: 'R_N1_S1', name: 'NH-16 Maddilapalem–Dwaraka Nagar', from: 'I_N1', to: 'I_S1', zoneId: 'south', crossZone: 'north', dist: 2.6, speed: 42, cap: 34, lanes: 3 },
    { id: 'R_S1_W1', name: 'NH-16 Dwaraka Nagar–NAD', from: 'I_S1', to: 'I_W1', zoneId: 'west', crossZone: 'south', dist: 4.5, speed: 50, cap: 40, lanes: 3 },
    { id: 'R_N1_W1', name: 'NAD–Maddilapalem Link', from: 'I_N1', to: 'I_W1', zoneId: 'west', crossZone: 'north', dist: 4.8, speed: 46, cap: 32, lanes: 2 },
    { id: 'R_W1_V1', name: 'NAD–Gopalapatnam Rd', from: 'I_W1', to: 'I_V1', zoneId: 'west', dist: 2.6, speed: 44, cap: 28, lanes: 2 },
    { id: 'R_W1_W2', name: 'NH-16 NAD–Gajuwaka Corridor', from: 'I_W1', to: 'I_W2', zoneId: 'west', dist: 6.2, speed: 52, cap: 40, lanes: 3 },
    { id: 'R_W2_V2', name: 'Gajuwaka–Kurmannapalem Highway', from: 'I_W2', to: 'I_V2', zoneId: 'west', dist: 3.4, speed: 52, cap: 36, lanes: 3 },
    { id: 'R_W2_C2', name: 'Port Connectivity–Jagadamba Rd', from: 'I_W2', to: 'I_C2', zoneId: 'south', crossZone: 'west', dist: 6.5, speed: 44, cap: 30, lanes: 2 },
    { id: 'R_V1_N2', name: 'Simhachalam–Hanumanthawaka Rd', from: 'I_V1', to: 'I_N2', zoneId: 'north', crossZone: 'west', dist: 7.4, speed: 46, cap: 28, lanes: 2 },
    // Hospital access roads
    { id: 'R_H1_C2', name: 'KGH Hospital Approach', from: 'H_1', to: 'I_C2', zoneId: 'south', dist: 1.4, speed: 36, cap: 20, lanes: 2 },
    { id: 'R_H2_E1', name: 'SevenHills Access Rd', from: 'H_2', to: 'I_E1', zoneId: 'east', dist: 1.1, speed: 38, cap: 20, lanes: 2 },
    { id: 'R_H3_N2', name: 'Apollo Arilova Link', from: 'H_3', to: 'I_N2', zoneId: 'north', dist: 1.3, speed: 42, cap: 20, lanes: 2 },
  ];

  const roads: Record<string, RoadSegment> = {};
  for (const r of roadDefs) {
    const initialVehicles = Math.max(
      2,
      Math.round(r.cap * rng.range(0.22, 0.44) * config.trafficMultiplier)
    );
    const congestion = Math.min(1, initialVehicles / r.cap);
    const speed = Math.max(8, r.speed * (1 - 0.62 * congestion));
    roads[r.id] = {
      id: r.id,
      name: r.name,
      from: r.from,
      to: r.to,
      zoneId: r.zoneId,
      crossZone: r.crossZone,
      distanceKm: r.dist,
      freeFlowSpeedKmh: r.speed,
      currentSpeedKmh: round1(speed),
      travelTimeMin: round1((r.dist / speed) * 60),
      capacity: r.cap,
      vehicleCount: initialVehicles,
      queueLength: Math.round(initialVehicles * 0.3),
      congestionLevel: Number(congestion.toFixed(2)),
      lanesTotal: r.lanes,
      lanesAvailable: r.lanes,
      blocked: false,
      dataSource: 'SIMULATED',
    };
  }

  // 12 monitored bus stops (one at each Visakhapatnam hub)
  const stopSpecs: Array<{
    id: string;
    nodeId: string;
    name: string;
    zoneId: ZoneId;
    baseRate: number;
    peakMult: number;
  }> = [
    { id: 'BS_01', nodeId: 'I_N1', name: 'Maddilapalem Bus Bay', zoneId: 'north', baseRate: 2.9, peakMult: 1.55 },
    { id: 'BS_02', nodeId: 'I_N2', name: 'Hanumanthawaka Stop', zoneId: 'north', baseRate: 2.2, peakMult: 1.3 },
    { id: 'BS_03', nodeId: 'I_C1', name: 'Asilmetta Stop', zoneId: 'north', baseRate: 3.1, peakMult: 1.5 },
    { id: 'BS_04', nodeId: 'I_C2', name: 'Jagadamba Centre Stop', zoneId: 'south', baseRate: 2.8, peakMult: 1.45 },
    { id: 'BS_05', nodeId: 'I_E1', name: 'Siripuram Circle Stop', zoneId: 'east', baseRate: 2.3, peakMult: 1.3 },
    { id: 'BS_06', nodeId: 'I_E2', name: 'MVP Colony Double Rd', zoneId: 'east', baseRate: 2.0, peakMult: 1.25 },
    { id: 'BS_07', nodeId: 'I_S1', name: 'Dwaraka Nagar Stop', zoneId: 'south', baseRate: 2.7, peakMult: 1.45 },
    { id: 'BS_08', nodeId: 'I_S2', name: 'RTC Complex Terminal', zoneId: 'south', baseRate: 3.7, peakMult: 1.65 },
    { id: 'BS_09', nodeId: 'I_W1', name: 'NAD Junction Hub', zoneId: 'west', baseRate: 3.2, peakMult: 1.55 },
    { id: 'BS_10', nodeId: 'I_W2', name: 'Gajuwaka Depot Stop', zoneId: 'west', baseRate: 2.8, peakMult: 1.45 },
    { id: 'BS_11', nodeId: 'I_V1', name: 'Gopalapatnam Stop', zoneId: 'west', baseRate: 1.9, peakMult: 1.2 },
    { id: 'BS_12', nodeId: 'I_V2', name: 'Kurmannapalem Stop', zoneId: 'west', baseRate: 1.8, peakMult: 1.2 },
  ];

  const busStops: Record<string, BusStop> = {};
  for (const s of stopSpecs) {
    const host = nodes[s.nodeId];
    const initWait = rng.int(6, 17);
    busStops[s.id] = {
      id: s.id,
      nodeId: s.nodeId,
      name: s.name,
      zoneId: s.zoneId,
      geo: host.geo,
      pos: host.pos,
      waitingPassengers: initWait,
      avgWaitMin: round1(initWait * 0.22),
      maxWaitMin: round1(initWait * 0.35),
      totalAccumulatedWaitMin: initWait * 0.22,
      arrivalRatePerMin: s.baseRate,
      peakMultiplier: s.peakMult,
      overcrowded: initWait >= 28,
      passengersServed: rng.int(18, 42),
      unservedPassengers: 0,
      queueHistory: [Math.max(2, initWait - 4), Math.max(3, initWait - 2), initWait],
      dataSource: 'SIMULATED',
    };
  }

  // 4 public transport routes covering all 12 hubs
  const routes: Record<string, TransitRoute> = {
    RT_N1: {
      id: 'RT_N1',
      code: '28',
      name: 'Maddilapalem–Jagadamba–RTC',
      zones: ['north', 'south'],
      color: '#22C55E',
      stopIds: ['BS_01', 'BS_03', 'BS_04', 'BS_08'],
      nodeSequence: ['I_N1', 'I_C1', 'I_C2', 'I_S2'],
      roadIds: ['R_N1_C1', 'R_C1_C2', 'R_C2_S2'],
      distanceKm: 5.5,
      minBusesRequired: 2,
      baselineBuses: 3,
      assignedBusIds: [],
      disrupted: false,
      historicalDemand: generateHistoricalDemand(148, config.seed + 11, 1.12),
      currentDemandPerHour: 162,
      forecast15Min: 42,
      forecast30Min: 86,
      forecast60Min: 174,
      forecastMae: 0,
      forecastRmse: 0,
      overcrowdingRate: 0.14,
      dataSource: 'SIMULATED',
    },
    RT_E1: {
      id: 'RT_E1',
      code: '10K',
      name: 'Hanumanthawaka–MVP–Siripuram–RTC',
      zones: ['north', 'east', 'south'],
      color: '#38BDF8',
      stopIds: ['BS_02', 'BS_06', 'BS_05', 'BS_08'],
      nodeSequence: ['I_N2', 'I_E2', 'I_E1', 'I_S2'],
      roadIds: ['R_N2_E2', 'R_E1_E2', 'R_E1_S2'],
      distanceKm: 7.8,
      minBusesRequired: 2,
      baselineBuses: 3,
      assignedBusIds: [],
      disrupted: false,
      historicalDemand: generateHistoricalDemand(115, config.seed + 23, 1.05),
      currentDemandPerHour: 124,
      forecast15Min: 31,
      forecast30Min: 64,
      forecast60Min: 128,
      forecastMae: 0,
      forecastRmse: 0,
      overcrowdingRate: 0.08,
      dataSource: 'SIMULATED',
    },
    RT_S1: {
      id: 'RT_S1',
      code: '900K',
      name: 'Dwaraka Nagar–RTC–Siripuram–Jagadamba',
      zones: ['south', 'east'],
      color: '#F59E0B',
      stopIds: ['BS_07', 'BS_08', 'BS_05', 'BS_04'],
      nodeSequence: ['I_S1', 'I_S2', 'I_E1', 'I_C2'],
      roadIds: ['R_S1_S2', 'R_E1_S2', 'R_C2_E1'],
      distanceKm: 5.3,
      minBusesRequired: 2,
      baselineBuses: 3,
      assignedBusIds: [],
      disrupted: false,
      historicalDemand: generateHistoricalDemand(132, config.seed + 37, 1.08),
      currentDemandPerHour: 140,
      forecast15Min: 35,
      forecast30Min: 71,
      forecast60Min: 142,
      forecastMae: 0,
      forecastRmse: 0,
      overcrowdingRate: 0.1,
      dataSource: 'SIMULATED',
    },
    RT_W1: {
      id: 'RT_W1',
      code: '400',
      name: 'Kurmannapalem–Gajuwaka–NAD–Dwaraka',
      zones: ['west', 'south'],
      color: '#A78BFA',
      stopIds: ['BS_12', 'BS_10', 'BS_09', 'BS_07', 'BS_08'],
      nodeSequence: ['I_V2', 'I_W2', 'I_W1', 'I_S1', 'I_S2'],
      roadIds: ['R_W2_V2', 'R_W1_W2', 'R_S1_W1', 'R_S1_S2'],
      distanceKm: 15.2,
      minBusesRequired: 2,
      baselineBuses: 3,
      assignedBusIds: [],
      disrupted: false,
      historicalDemand: generateHistoricalDemand(110, config.seed + 53, 1.04),
      currentDemandPerHour: 118,
      forecast15Min: 29,
      forecast30Min: 58,
      forecast60Min: 116,
      forecastMae: 0,
      forecastRmse: 0,
      overcrowdingRate: 0.06,
      dataSource: 'SIMULATED',
    },
  };

  const routeKeys = Object.keys(routes);
  const buses: Record<string, Bus> = {};
  const fleetCount = Math.max(4, Math.min(18, config.fleetSize));
  for (let i = 0; i < fleetCount; i++) {
    const id = `BUS-${String(i + 1).padStart(2, '0')}`;
    const routeId = routeKeys[i % routeKeys.length];
    const route = routes[routeId];
    const startIdx = Math.floor(i / routeKeys.length) % route.nodeSequence.length;
    const nextIdx = (startIdx + 1) % route.nodeSequence.length;
    const currNode = nodes[route.nodeSequence[startIdx]];
    const nextNode = nodes[route.nodeSequence[nextIdx]];
    const prog = rng.range(0.1, 0.7);
    buses[id] = {
      id,
      label: `B${String(i + 1).padStart(2, '0')}`,
      routeId,
      capacity: config.busCapacity,
      occupancy: Math.min(config.busCapacity, rng.int(12, Math.floor(config.busCapacity * 0.72))),
      currentNodeId: currNode.id,
      nextNodeId: nextNode.id,
      progressOnEdge: prog,
      routeStopIndex: startIdx,
      direction: 1,
      pos: {
        x: currNode.pos.x + (nextNode.pos.x - currNode.pos.x) * prog,
        y: currNode.pos.y + (nextNode.pos.y - currNode.pos.y) * prog,
      },
      geo: {
        lat: currNode.geo.lat + (nextNode.geo.lat - currNode.geo.lat) * prog,
        lng: currNode.geo.lng + (nextNode.geo.lng - currNode.geo.lng) * prog,
      },
      headingDeg: 0,
      speedKmh: 28,
      availability: 'in_service',
      distanceTraveledKm: round1(rng.range(1.2, 4.8)),
      dataSource: 'SIMULATED',
    };
    route.assignedBusIds.push(id);
  }

  // Ambulances stationed at major hospitals & hubs
  const ambSpecs: Array<{ id: string; home: string; zoneId: ZoneId; capacity: number }> = [
    { id: 'AMB-01', home: 'H_3', zoneId: 'north', capacity: 2 },
    { id: 'AMB-02', home: 'H_2', zoneId: 'east', capacity: 2 },
    { id: 'AMB-03', home: 'H_1', zoneId: 'south', capacity: 2 },
    { id: 'AMB-04', home: 'I_W1', zoneId: 'west', capacity: 2 },
    { id: 'AMB-05', home: 'I_S2', zoneId: 'south', capacity: 2 },
    { id: 'AMB-06', home: 'I_E2', zoneId: 'east', capacity: 2 },
  ];
  const resources: Record<string, EmergencyResource> = {};
  const ambCount = Math.max(2, Math.min(6, config.ambulanceCount));
  for (let i = 0; i < ambCount; i++) {
    const sp = ambSpecs[i];
    const home = nodes[sp.home];
    resources[sp.id] = {
      id: sp.id,
      callsign: `A${String(i + 1).padStart(2, '0')}`,
      type: 'ambulance',
      homeNodeId: sp.home,
      currentNodeId: sp.home,
      zoneId: sp.zoneId,
      pos: { ...home.pos },
      geo: { ...home.geo },
      headingDeg: 0,
      speedKmh: 0,
      capacity: sp.capacity,
      available: true,
      status: 'available',
      routeNodeSequence: [],
      routeIndex: 0,
      progressOnEdge: 0,
      dataSource: 'SIMULATED',
    };
  }

  // Internal operational sectors (backing data aggregates only — NEVER rendered as big colored city polygons)
  const makeZone = (id: ZoneId, name: string, shortLabel: string): Zone => ({
    id,
    name,
    shortLabel,
    boundary: [],
    center: { x: 500, y: 320 },
    geoCenter: config.centerGeo,
    riskScore: 15,
    alertLevel: 'normal',
    consecutiveAlertTicks: 0,
    acknowledged: false,
    riskBreakdown: {
      congestion: 0.2,
      overcrowding: 0.12,
      emergencyUrgency: 0,
      resourceShortage: 0,
      roadDisruption: 0,
      weightedScore: 10,
      criticalIncidentOverride: false,
    },
    roadIds: Object.values(roads)
      .filter((r) => r.zoneId === id || r.crossZone === id)
      .map((r) => r.id),
    intersectionIds: Object.values(intersections)
      .filter((i) => i.zoneId === id)
      .map((i) => i.id),
    busStopIds: Object.values(busStops)
      .filter((b) => b.zoneId === id)
      .map((b) => b.id),
    routeIds: Object.values(routes)
      .filter((r) => r.zones.includes(id))
      .map((r) => r.id),
    incidentIds: [],
    resourceIds: Object.values(resources)
      .filter((r) => r.zoneId === id)
      .map((r) => r.id),
  });

  const zones: Record<ZoneId, Zone> = {
    north: makeZone('north', 'Central-North Hubs', 'CN'),
    east: makeZone('east', 'Coastal-East Hubs', 'CE'),
    south: makeZone('south', 'Core Transit Hubs', 'CT'),
    west: makeZone('west', 'Industrial-West Hubs', 'IW'),
  };

  const initialMetrics = {
    tick: 0,
    timeLabel: formatSimTime(0),
    avgPassengerWaitMin: 2.1,
    maxPassengerWaitMin: 4.5,
    overcrowdingRate: 0,
    passengersServed: Object.values(busStops).reduce((a, s) => a + s.passengersServed, 0),
    unservedPassengers: 0,
    fleetUtilization: 48,
    totalBusDistanceKm: round1(Object.values(buses).reduce((a, b) => a + b.distanceTraveledKm, 0)),
    forecastMae: 0,
    forecastRmse: 0,
    avgEstimatedResponseMin: 0,
    criticalIncidentsServed: 0,
    unassignedIncidents: 0,
    emergencyResourceUtilization: 0,
    avgDispatchWaitMin: 0,
    avgVehicleWaitSec: 12.4,
    maxQueueLength: 11,
    vehicleThroughput: Object.values(intersections).reduce((a, i) => a + i.signal.totalThroughput, 0),
    totalAccumulatedDelaySec: Object.values(intersections).reduce(
      (a, i) =>
        a + Object.values(i.signal.approaches).reduce((sa, ap) => sa + ap.accumulatedDelaySec, 0),
      0
    ),
    avgCongestionPct: Math.round(
      (Object.values(roads).reduce((a, r) => a + r.congestionLevel, 0) / Object.keys(roads).length) *
        100
    ),
    emergencyCorridorDelaySec: 0,
    pedestrianAvgWaitSec: 0,
    overallRiskScore: 16,
    activeCriticalAlerts: 0,
  };

  return {
    version: 1,
    tick: 0,
    simTimeSec: 0,
    running: false,
    emergencyStopped: false,
    config,
    zones,
    nodes,
    roads,
    intersections,
    busStops,
    routes,
    buses,
    hospitals,
    incidents: {},
    resources,
    decisions: [],
    timeline: [
      {
        id: 'EVT-INIT-1',
        tick: 0,
        timestampLabel: formatSimTime(0),
        zoneId: 'citywide',
        category: 'orchestrator',
        eventType: 'SYSTEM_INITIALIZED',
        severity: 'info',
        message: `${preset.name} V2 digital twin initialized with ${Object.keys(intersections).length} monitored junctions, ${Object.keys(roads).length} road corridors, ${fleetCount} buses, and ${ambCount} ambulances (SIMULATED).`,
      },
    ],
    metrics: initialMetrics,
    metricsHistory: [initialMetrics],
    lastRecommendationKeyTick: {},
    lastApiStatus: {
      geminiConfigured: false,
      routesApiConfigured: false,
      mapsJsConfigured: false,
      connectivity: 'simulation_only',
    },
    dataSourceSummary: {
      roadGraph: 'SIMULATED',
      trafficQueues: 'SIMULATED',
      signalPhases: 'SIMULATED',
      transitDemand: 'SIMULATED',
      emergencyAssets: 'SIMULATED',
      routeEtas: config.operatingMode === 'live_assisted' ? 'ESTIMATED' : 'SIMULATED',
    },
    activePlanDiff: [],
  };
}

export function cloneCityState(state: CityState): CityState {
  return JSON.parse(JSON.stringify(state)) as CityState;
}
