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

/**
 * Decodes a Google Maps encoded polyline string (1e-5 precision) into ordered GeoPoints.
 * Preserves full road geometry without aggressive simplification.
 */
export function decodeEncodedPolyline(encoded: string): GeoPoint[] {
  if (!encoded || typeof encoded !== 'string') return [];
  const points: GeoPoint[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;

    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);

    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }

  return points;
}

/**
 * Computes the signed shortest angular delta in degrees [-180, 180] from fromDeg to toDeg.
 */
export function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  const delta = ((toDeg - fromDeg + 540) % 360) - 180;
  return delta < -180 ? delta + 360 : delta;
}

/**
 * Smoothly rotates currentDeg toward targetDeg along the shortest arc,
 * clamped to maxTurnDeg per frame step.
 */
export function smoothHeadingDeg(
  currentDeg: number,
  targetDeg: number,
  maxTurnDeg: number
): number {
  const delta = shortestAngleDeltaDeg(currentDeg, targetDeg);
  if (Math.abs(delta) <= maxTurnDeg) {
    return ((targetDeg % 360) + 360) % 360;
  }
  const next = currentDeg + Math.sign(delta) * Math.max(0, maxTurnDeg);
  return ((next % 360) + 360) % 360;
}

/**
 * O(log n) interpolation along a polyline with precomputed cumulative segment distances.
 * Zero per-frame allocation of cumulative arrays.
 */
export function interpolateAlongCumulative(
  path: GeoPoint[],
  cumulative: number[],
  distanceMeters: number
): InterpolatedPosition {
  const n = path.length;
  if (n === 0) {
    return {
      point: { lat: 0, lng: 0 },
      headingDeg: 0,
      segmentIndex: 0,
      distanceTraveledMeters: 0,
      remainingMeters: 0,
      progress: 0,
    };
  }
  if (n === 1 || cumulative.length < 2) {
    return {
      point: path[0],
      headingDeg: 0,
      segmentIndex: 0,
      distanceTraveledMeters: 0,
      remainingMeters: 0,
      progress: 1,
    };
  }

  const total = cumulative[cumulative.length - 1];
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

  // Binary search for segment index such that cumulative[lo] <= clamped <= cumulative[lo + 1]
  let lo = 0;
  let hi = Math.min(n, cumulative.length) - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumulative[mid] <= clamped) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const segStart = cumulative[lo];
  const segEnd = cumulative[lo + 1];
  const segLen = Math.max(0.0001, segEnd - segStart);
  const t = Math.max(0, Math.min(1, (clamped - segStart) / segLen));
  const p1 = path[lo];
  const p2 = path[lo + 1];

  // If current micro-segment has near-zero length, look ahead for stable heading
  let headingDeg = computeHeadingDeg(p1, p2);
  if (segEnd - segStart < 0.5) {
    for (let k = lo + 1; k < n - 1; k += 1) {
      if (cumulative[k + 1] - cumulative[k] >= 0.5) {
        headingDeg = computeHeadingDeg(path[k], path[k + 1]);
        break;
      }
    }
  }

  return {
    point: {
      lat: p1.lat + (p2.lat - p1.lat) * t,
      lng: p1.lng + (p2.lng - p1.lng) * t,
    },
    headingDeg,
    segmentIndex: lo,
    distanceTraveledMeters: clamped,
    remainingMeters: Math.max(0, total - clamped),
    progress: clamped / total,
  };
}

/**
 * Slices a polyline between startMeters and endMeters (inclusive of interpolated endpoints)
 * for accurate completed-route vs remaining-route layered rendering.
 */
export function slicePolylineByDistance(
  path: GeoPoint[],
  cumulative: number[],
  startMeters: number,
  endMeters?: number
): GeoPoint[] {
  const n = path.length;
  if (n < 2 || cumulative.length < 2) return path.slice();
  const total = cumulative[cumulative.length - 1];
  const s = Math.max(0, Math.min(total, startMeters));
  const e = Math.max(s, Math.min(total, endMeters ?? total));
  if (e - s <= 0.05) return [];

  const startPos = interpolateAlongCumulative(path, cumulative, s);
  const endPos = interpolateAlongCumulative(path, cumulative, e);

  const out: GeoPoint[] = [startPos.point];
  for (let i = startPos.segmentIndex + 1; i <= endPos.segmentIndex; i += 1) {
    if (i < n) out.push(path[i]);
  }
  const last = out[out.length - 1];
  if (Math.abs(last.lat - endPos.point.lat) > 1e-7 || Math.abs(last.lng - endPos.point.lng) > 1e-7) {
    out.push(endPos.point);
  }
  return out;
}

/**
 * Planar equirectangular distance in meters from point p to line segment [a, b].
 * Accurate within <0.1% at urban city scales (Visakhapatnam).
 */
export function pointToSegmentDistanceMeters(p: GeoPoint, a: GeoPoint, b: GeoPoint): number {
  const refLatRad = toRad((a.lat + b.lat + p.lat) / 3);
  const metersPerDegLat = 111_320;
  const metersPerDegLng = 111_320 * Math.cos(refLatRad);

  const ax = (a.lng - p.lng) * metersPerDegLng;
  const ay = (a.lat - p.lat) * metersPerDegLat;
  const bx = (b.lng - p.lng) * metersPerDegLng;
  const by = (b.lat - p.lat) * metersPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(ax, ay);

  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(cx, cy);
}

/**
 * Finds the nearest projected distance along a polyline to a target GeoPoint.
 * Used for smooth non-teleporting reroutes and junction proximity checks.
 */
export function findNearestDistanceOnPolyline(
  path: GeoPoint[],
  cumulative: number[],
  target: GeoPoint
): { distanceMeters: number; offsetMeters: number; segmentIndex: number } {
  if (path.length < 2 || cumulative.length < 2) {
    return {
      distanceMeters: 0,
      offsetMeters: path.length === 1 ? haversineDistanceMeters(path[0], target) : Infinity,
      segmentIndex: 0,
    };
  }

  let bestOffset = Infinity;
  let bestDistAlong = 0;
  let bestSeg = 0;

  for (let i = 0; i < path.length - 1; i += 1) {
    const a = path[i];
    const b = path[i + 1];
    const refLatRad = toRad((a.lat + b.lat + target.lat) / 3);
    const mLat = 111_320;
    const mLng = 111_320 * Math.cos(refLatRad);

    const ax = (a.lng - target.lng) * mLng;
    const ay = (a.lat - target.lat) * mLat;
    const dx = (b.lng - a.lng) * mLng;
    const dy = (b.lat - a.lat) * mLat;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq <= 1e-6 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
    const offset = Math.hypot(ax + t * dx, ay + t * dy);

    if (offset < bestOffset) {
      bestOffset = offset;
      bestSeg = i;
      bestDistAlong = cumulative[i] + t * (cumulative[i + 1] - cumulative[i]);
    }
  }

  return { distanceMeters: bestDistAlong, offsetMeters: bestOffset, segmentIndex: bestSeg };
}

/**
 * Reverses a polyline path and returns a fresh array without mutating the original.
 */
export function reversePolyline(path: GeoPoint[]): GeoPoint[] {
  return path.slice().reverse();
}

