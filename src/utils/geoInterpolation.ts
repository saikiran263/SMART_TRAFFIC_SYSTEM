import type { GeoPoint } from '../types/city';

const EARTH_RADIUS_M = 6_371_000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Great-circle Haversine distance in meters between two lat/lng points.
 */
export function haversineDistanceMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Initial bearing / heading in degrees [0, 360) from point A to point B.
 */
export function computeHeadingDeg(a: GeoPoint, b: GeoPoint): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Computes cumulative segment distances (meters) along a polyline path.
 */
export function computeCumulativeDistances(path: GeoPoint[]): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < path.length; i += 1) {
    cum.push(cum[i - 1] + haversineDistanceMeters(path[i - 1], path[i]));
  }
  return cum;
}

export function computeRouteLengthMeters(path: GeoPoint[]): number {
  if (path.length < 2) return 0;
  const cum = computeCumulativeDistances(path);
  return cum[cum.length - 1];
}

export interface InterpolatedPosition {
  point: GeoPoint;
  headingDeg: number;
  segmentIndex: number;
  distanceTraveledMeters: number;
  remainingMeters: number;
  progress: number; // 0..1
}

/**
 * Interpolates a smooth geographic coordinate and heading along a route polyline
 * given total distance traveled in meters. Never teleports linearly off-path.
 */
export function interpolateAlongPolyline(
  path: GeoPoint[],
  distanceMeters: number
): InterpolatedPosition {
  if (path.length === 0) {
    return {
      point: { lat: 0, lng: 0 },
      headingDeg: 0,
      segmentIndex: 0,
      distanceTraveledMeters: 0,
      remainingMeters: 0,
      progress: 0,
    };
  }
  if (path.length === 1) {
    return {
      point: path[0],
      headingDeg: 0,
      segmentIndex: 0,
      distanceTraveledMeters: 0,
      remainingMeters: 0,
      progress: 1,
    };
  }

  const cum = computeCumulativeDistances(path);
  const total = cum[cum.length - 1];
  if (total <= 0) {
    return {
      point: path[0],
      headingDeg: 0,
      segmentIndex: 0,
      distanceTraveledMeters: 0,
      remainingMeters: 0,
      progress: 1,
    };
  }

  const clamped = Math.max(0, Math.min(total, distanceMeters));
  let segIdx = 0;
  for (let i = 1; i < cum.length; i += 1) {
    if (cum[i] >= clamped) {
      segIdx = i - 1;
      break;
    }
    segIdx = i - 1;
  }

  const segStart = cum[segIdx];
  const segLen = Math.max(0.0001, cum[segIdx + 1] - segStart);
  const t = Math.max(0, Math.min(1, (clamped - segStart) / segLen));
  const p1 = path[segIdx];
  const p2 = path[segIdx + 1];

  return {
    point: {
      lat: p1.lat + (p2.lat - p1.lat) * t,
      lng: p1.lng + (p2.lng - p1.lng) * t,
    },
    headingDeg: computeHeadingDeg(p1, p2),
    segmentIndex: segIdx,
    distanceTraveledMeters: clamped,
    remainingMeters: Math.max(0, total - clamped),
    progress: clamped / total,
  };
}

/**
 * Computes a clean lat/lng projection onto a 1000x640 schematic SVG canvas
 * so the honest fallback map reflects the real relative geography of Visakhapatnam.
 */
export function geoToSchematic(
  point: GeoPoint,
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number },
  width = 1000,
  height = 640,
  padding = 64
): { x: number; y: number } {
  const latSpan = Math.max(0.01, bounds.maxLat - bounds.minLat);
  const lngSpan = Math.max(0.01, bounds.maxLng - bounds.minLng);
  const usableW = width - padding * 2;
  const usableH = height - padding * 2;
  const x = padding + ((point.lng - bounds.minLng) / lngSpan) * usableW;
  const y = padding + ((bounds.maxLat - point.lat) / latSpan) * usableH;
  return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
}
