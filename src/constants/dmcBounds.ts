import type { PathOptions } from 'leaflet';

/**
 * Canonical Downtown Memphis Commission (Center City Business Improvement District)
 * geographic boundaries and spatial validation helpers.
 *
 * Area: Mississippi River (west) to Danny Thomas Blvd (east),
 * E.H. Crump Blvd (south) to A.W. Willis Ave (north).
 */

export const DMC_CENTER: [number, number] = [35.1446, -90.0509];

/** Canonical bounding box for Nominatim bounded geocoding and quick envelope checks. */
export const DMC_BOUNDS = {
  NORTH: 35.1610,
  SOUTH: 35.1270,
  WEST: -90.0650,
  EAST: -90.0380,
} as const;

/** Nominatim `viewbox` parameter (`west,north,east,south`) covering the DMC district. */
export const DMC_VIEWBOX = `${DMC_BOUNDS.WEST},${DMC_BOUNDS.NORTH},${DMC_BOUNDS.EAST},${DMC_BOUNDS.SOUTH}`;

/**
 * Canonical polygon tracing the Mississippi River, A.W. Willis Ave,
 * Danny Thomas Blvd, and E.H. Crump Blvd (`[lat, lng]` pairs).
 * Kept in sync with `DOWNTOWN_CORE` in `api/_lib/mpd.ts`.
 */
export const DMC_POLYGON: [number, number][] = [
  [35.1612, -90.0545],
  [35.1622, -90.0446],
  [35.1588, -90.0398],
  [35.1381, -90.0396],
  [35.1262, -90.0436],
  [35.1263, -90.0596],
  [35.1371, -90.0618],
  [35.1503, -90.0604],
];

/** Exact envelope of `DMC_POLYGON`, used as a fast pre-filter before ray casting. */
const POLYGON_ENVELOPE = DMC_POLYGON.reduce(
  (acc, [lat, lng]) => ({
    north: Math.max(acc.north, lat),
    south: Math.min(acc.south, lat),
    east: Math.max(acc.east, lng),
    west: Math.min(acc.west, lng),
  }),
  { north: -Infinity, south: Infinity, east: -Infinity, west: Infinity },
);

export const DMC_OUT_OF_BOUNDS_MESSAGE =
  'Location must be within the Downtown Memphis (DMC) district boundary (Mississippi River to Danny Thomas Blvd, E.H. Crump Blvd to A.W. Willis Ave).';

const EPS = 1e-9;

/** True when `[lat, lng]` lies on the line segment between `a` and `b`. */
function onSegment(lat: number, lng: number, a: [number, number], b: [number, number]): boolean {
  const [ay, ax] = a;
  const [by, bx] = b;
  const cross = (lat - ay) * (bx - ax) - (lng - ax) * (by - ay);
  if (Math.abs(cross) > EPS) return false;
  return (
    lat >= Math.min(ay, by) - EPS &&
    lat <= Math.max(ay, by) + EPS &&
    lng >= Math.min(ax, bx) - EPS &&
    lng <= Math.max(ax, bx) + EPS
  );
}

/**
 * Returns true if `[lat, lng]` lies inside (or on the border of) the canonical
 * DMC district polygon (`DMC_POLYGON`).
 */
export function isWithinDmcBounds(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (
    lat < POLYGON_ENVELOPE.south - EPS ||
    lat > POLYGON_ENVELOPE.north + EPS ||
    lng < POLYGON_ENVELOPE.west - EPS ||
    lng > POLYGON_ENVELOPE.east + EPS
  ) {
    return false;
  }

  let inside = false;
  for (let i = 0, j = DMC_POLYGON.length - 1; i < DMC_POLYGON.length; j = i++) {
    const a = DMC_POLYGON[i];
    const b = DMC_POLYGON[j];
    if (onSegment(lat, lng, a, b)) return true;
    const [yi, xi] = a;
    const [yj, xj] = b;
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Shared Leaflet path styling for the DMC district boundary polygon overlay. */
export function dmcPolygonPathOptions(dark: boolean, emphasized = false): PathOptions {
  return {
    color: '#C5A55A',
    weight: emphasized ? 2 : 1.5,
    dashArray: '6 6',
    fillColor: '#C5A55A',
    fillOpacity: emphasized ? (dark ? 0.06 : 0.08) : dark ? 0.04 : 0.05,
  };
}
