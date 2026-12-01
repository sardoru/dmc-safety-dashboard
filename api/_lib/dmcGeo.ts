/**
 * Server-side Downtown Memphis Commission (DMC / CBID) geofencing, landmark
 * gazetteer, and bounded Nominatim geocoding for automated police scanner
 * report ingestion.
 *
 * Area: Mississippi River (west) to Danny Thomas Blvd (east),
 * E.H. Crump Blvd (south) to A.W. Willis Ave (north).
 *
 * `DMC_POLYGON` is re-exported directly from `api/_lib/mpd.ts` (`DOWNTOWN_CORE`)
 * so the scanner geofence, MPD open-data layer, and map polygon overlay are
 * guaranteed to share the exact same canonical boundary.
 */
import { fetchWithTimeout } from './http.js';
import { DOWNTOWN_CORE } from './mpd.js';

export const DMC_POLYGON: [number, number][] = DOWNTOWN_CORE;

export const DMC_BOUNDS = {
  NORTH: 35.1610,
  SOUTH: 35.1270,
  WEST: -90.0650,
  EAST: -90.0380,
} as const;

export const DMC_VIEWBOX = `${DMC_BOUNDS.WEST},${DMC_BOUNDS.NORTH},${DMC_BOUNDS.EAST},${DMC_BOUNDS.SOUTH}`;

const POLYGON_ENVELOPE = DMC_POLYGON.reduce(
  (acc, [lat, lng]) => ({
    north: Math.max(acc.north, lat),
    south: Math.min(acc.south, lat),
    east: Math.max(acc.east, lng),
    west: Math.min(acc.west, lng),
  }),
  { north: -Infinity, south: Infinity, east: -Infinity, west: Infinity },
);

const EPS = 1e-9;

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

/** Exact ray-casting check (with boundary inclusion) against the canonical DMC polygon. */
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

/** Great-circle distance between two coordinates in meters. */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export interface DmcLandmark {
  name: string;
  address: string;
  lat: number;
  lng: number;
  aliases: string[];
}

/**
 * High-precision Downtown Memphis landmarks and core intersections inside `DMC_POLYGON`.
 * Checked first so common radio dispatch callouts ("Beale and 2nd", "FedExForum",
 * "Peabody Place", "Court Square", "201 Poplar", "Tom Lee Park") resolve instantly
 * without risking external geocoder ambiguity or rate limits.
 */
export const DMC_LANDMARKS: DmcLandmark[] = [
  { name: 'FedExForum', address: '191 Beale St, Memphis, TN', lat: 35.1382, lng: -90.0505, aliases: ['fedex forum', 'fedexforum', 'the forum', '191 beale'] },
  { name: 'AutoZone Park', address: '200 Union Ave, Memphis, TN', lat: 35.1430, lng: -90.0492, aliases: ['autozone park', 'auto zone park', '200 union'] },
  { name: 'Orpheum Theatre', address: '203 S Main St, Memphis, TN', lat: 35.1404, lng: -90.0540, aliases: ['orpheum', 'orpheum theatre', 'orpheum theater', '203 s main', '203 south main'] },
  { name: 'Peabody Hotel', address: '149 Union Ave, Memphis, TN', lat: 35.1422, lng: -90.0518, aliases: ['peabody hotel', 'the peabody', '149 union'] },
  { name: 'Peabody Place', address: '150 Peabody Pl, Memphis, TN', lat: 35.1411, lng: -90.0522, aliases: ['peabody place', 'peabody pl'] },
  { name: 'Court Square', address: '62 N Main St, Memphis, TN', lat: 35.1466, lng: -90.0513, aliases: ['court square', 'court sq'] },
  { name: 'Tom Lee Park', address: 'Riverside Dr & Beale St, Memphis, TN', lat: 35.1342, lng: -90.0602, aliases: ['tom lee park', 'tom lee'] },
  { name: 'Bass Pro Shops at the Pyramid', address: '1 Bass Pro Dr, Memphis, TN', lat: 35.1559, lng: -90.0519, aliases: ['bass pro', 'the pyramid', 'memphis pyramid', '1 bass pro'] },
  { name: 'Renasant Convention Center', address: '255 N Main St, Memphis, TN', lat: 35.1528, lng: -90.0493, aliases: ['renasant convention center', 'cook convention center', 'convention center', '255 n main'] },
  { name: 'National Civil Rights Museum', address: '450 Mulberry St, Memphis, TN', lat: 35.1345, lng: -90.0575, aliases: ['civil rights museum', 'national civil rights museum', 'lorraine motel', '450 mulberry'] },
  { name: 'Central Station', address: '545 S Main St, Memphis, TN', lat: 35.1325, lng: -90.0586, aliases: ['central station', '545 s main', '545 south main'] },
  { name: '201 Poplar / Criminal Justice Center', address: '201 Poplar Ave, Memphis, TN', lat: 35.1490, lng: -90.0472, aliases: ['201 poplar', 'criminal justice center', 'shelby county jail'] },
  { name: 'City Hall / Civic Center Plaza', address: '125 N Main St, Memphis, TN', lat: 35.1489, lng: -90.0504, aliases: ['city hall', 'civic center plaza', '125 n main'] },
  { name: 'Beale St & 2nd St', address: 'Beale St & S 2nd St, Memphis, TN', lat: 35.1396, lng: -90.0528, aliases: ['beale and 2nd', 'beale and second', '2nd and beale', 'second and beale', 'beale st and s 2nd', 'beale st and 2nd'] },
  { name: 'Beale St & 3rd St', address: 'Beale St & B.B. King Blvd, Memphis, TN', lat: 35.1393, lng: -90.0512, aliases: ['beale and 3rd', 'beale and third', '3rd and beale', 'third and beale', 'beale and bb king', 'beale and b b king', 'bb king and beale'] },
  { name: 'Beale St & 4th St', address: 'Beale St & S 4th St, Memphis, TN', lat: 35.1389, lng: -90.0485, aliases: ['beale and 4th', 'beale and fourth', '4th and beale', 'fourth and beale'] },
  { name: 'Beale St & Main St', address: 'Beale St & S Main St, Memphis, TN', lat: 35.1399, lng: -90.0543, aliases: ['beale and main', 'main and beale', 'beale and south main', 'south main and beale'] },
  { name: 'Beale St & Front St', address: 'Beale St & S Front St, Memphis, TN', lat: 35.1402, lng: -90.0558, aliases: ['beale and front', 'front and beale'] },
  { name: 'Beale St & Riverside Dr', address: 'Beale St & Riverside Dr, Memphis, TN', lat: 35.1404, lng: -90.0574, aliases: ['beale and riverside', 'riverside and beale', 'beale street landing'] },
  { name: 'Main St & Gayoso Ave', address: 'S Main St & Gayoso Ave, Memphis, TN', lat: 35.1411, lng: -90.0537, aliases: ['main and gayoso', 'gayoso and main', 'south main and gayoso'] },
  { name: 'Main St & Union Ave', address: 'Main St & Union Ave, Memphis, TN', lat: 35.1430, lng: -90.0528, aliases: ['main and union', 'union and main'] },
  { name: 'Main St & Monroe Ave', address: 'Main St & Monroe Ave, Memphis, TN', lat: 35.1441, lng: -90.0524, aliases: ['main and monroe', 'monroe and main'] },
  { name: 'Main St & Madison Ave', address: 'Main St & Madison Ave, Memphis, TN', lat: 35.1452, lng: -90.0519, aliases: ['main and madison', 'madison and main'] },
  { name: 'Main St & Jefferson Ave', address: 'N Main St & Jefferson Ave, Memphis, TN', lat: 35.1474, lng: -90.0510, aliases: ['main and jefferson', 'jefferson and main'] },
  { name: 'Main St & Adams Ave', address: 'N Main St & Adams Ave, Memphis, TN', lat: 35.1486, lng: -90.0505, aliases: ['main and adams', 'adams and main'] },
  { name: 'Main St & Poplar Ave', address: 'N Main St & Poplar Ave, Memphis, TN', lat: 35.1503, lng: -90.0499, aliases: ['main and poplar', 'poplar and main'] },
  { name: 'Main St & Vance Ave', address: 'S Main St & Vance Ave, Memphis, TN', lat: 35.1369, lng: -90.0560, aliases: ['main and vance', 'vance and main', 'south main and vance'] },
  { name: 'Main St & Linden Ave', address: 'S Main St & Linden Ave, Memphis, TN', lat: 35.1384, lng: -90.0551, aliases: ['main and linden', 'linden and main'] },
  { name: 'Front St & Union Ave', address: 'S Front St & Union Ave, Memphis, TN', lat: 35.1433, lng: -90.0543, aliases: ['front and union', 'union and front'] },
  { name: 'Front St & Madison Ave', address: 'N Front St & Madison Ave, Memphis, TN', lat: 35.1455, lng: -90.0534, aliases: ['front and madison', 'madison and front'] },
  { name: 'Front St & Poplar Ave', address: 'N Front St & Poplar Ave, Memphis, TN', lat: 35.1506, lng: -90.0514, aliases: ['front and poplar', 'poplar and front'] },
  { name: 'Union Ave & B.B. King Blvd', address: 'Union Ave & B.B. King Blvd, Memphis, TN', lat: 35.1424, lng: -90.0500, aliases: ['union and bb king', 'union and b b king', 'union and 3rd', 'union and third', 'bb king and union'] },
  { name: 'Union Ave & Danny Thomas Blvd', address: 'Union Ave & Danny Thomas Blvd, Memphis, TN', lat: 35.1407, lng: -90.0434, aliases: ['union and danny thomas', 'danny thomas and union'] },
  { name: 'Poplar Ave & Danny Thomas Blvd', address: 'Poplar Ave & Danny Thomas Blvd, Memphis, TN', lat: 35.1483, lng: -90.0419, aliases: ['poplar and danny thomas', 'danny thomas and poplar'] },
  { name: 'Beale St & Danny Thomas Blvd', address: 'Beale St & Danny Thomas Blvd, Memphis, TN', lat: 35.1376, lng: -90.0437, aliases: ['beale and danny thomas', 'danny thomas and beale'] },
  { name: 'Crump Blvd & Main St', address: 'E.H. Crump Blvd & S Main St, Memphis, TN', lat: 35.1286, lng: -90.0576, aliases: ['crump and main', 'main and crump', 'eh crump and main'] },
  { name: 'Crump Blvd & Riverside Dr', address: 'E.H. Crump Blvd & Riverside Dr, Memphis, TN', lat: 35.1286, lng: -90.0593, aliases: ['crump and riverside', 'riverside and crump'] },
  { name: 'Beale Street District', address: 'Beale St, Memphis, TN', lat: 35.1394, lng: -90.0520, aliases: ['beale street', 'beale st'] },
  { name: 'South Main Arts District', address: 'S Main St, Memphis, TN', lat: 35.1355, lng: -90.0568, aliases: ['south main', 'south main district', 's main street'] },
  { name: 'Cotton Row', address: 'S Front St & Gayoso Ave, Memphis, TN', lat: 35.1415, lng: -90.0552, aliases: ['cotton row'] },
];

/**
 * Memphis neighborhoods, suburbs, and major corridors well outside the DMC district.
 * Prevents fuzzy geocoding from falsely pinning non-downtown calls inside the polygon.
 */
const OUTSIDE_DOWNTOWN_RE =
  /\b(cordova|germantown|collierville|bartlett|millington|lakeland|arlington|west memphis|southaven|horn lake|olive branch|whitehaven|frayser|raleigh|hickory hill|orange mound|berclair|nutbush|binghampton|east memphis|midtown|overton square|overton park|cooper[- ]young|graceland|memphis international airport|shelby farms|wolfchase|winchester|elvis presley|lamar ave|getwell|airways blvd|brooks rd|shelby dr|holmes rd|raines rd|knight arnold|mt\.?\s*moriah|mount moriah|ridgeway|quince|park ave|spottswood|highland st|mendenhall|perkins|white station|kirby pkwy|hacks cross|sycamore view|stage rd|covington pike|austin peay|thomas st|chelsea ave|jackson ave|summer ave|macon rd|walnut grove|sam cooper|tillman|hollywood st|cleveland st|bellevue blvd|mclean|cooper st|east parkway|south parkway|north parkway)\b/i;

function normalizeGeoKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/&|\/|\bat\b|\bnear\b|\bby\b/g, ' and ')
    .replace(/\b(street|st\.?)\b/g, '')
    .replace(/\b(avenue|ave\.?)\b/g, '')
    .replace(/\b(boulevard|blvd\.?)\b/g, '')
    .replace(/\b(drive|dr\.?)\b/g, '')
    .replace(/\b(road|rd\.?)\b/g, '')
    .replace(/\b(place|pl\.?)\b/g, '')
    .replace(/\b(memphis|tn|tennessee)\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when a location string explicitly names a Memphis/Shelby area outside the DMC district. */
export function looksOutsideDowntown(locationHint: string): boolean {
  const q = locationHint.trim();
  if (!q) return false;
  // Never falsely block an exact downtown landmark/intersection.
  if (resolveDowntownLandmark(q)) return false;
  return OUTSIDE_DOWNTOWN_RE.test(q);
}

/** Match a Downtown Memphis landmark or core intersection from the curated DMC gazetteer. */
export function resolveDowntownLandmark(locationHint: string): { lat: number; lng: number; address: string; matched: 'gazetteer' } | null {
  const norm = normalizeGeoKey(locationHint);
  if (!norm) return null;

  // 1. Exact alias match (highest specificity — prefers intersections over bare street names).
  for (const lm of DMC_LANDMARKS) {
    for (const alias of lm.aliases) {
      if (norm === normalizeGeoKey(alias)) {
        if (isWithinDmcBounds(lm.lat, lm.lng)) {
          return { lat: lm.lat, lng: lm.lng, address: lm.address, matched: 'gazetteer' };
        }
      }
    }
  }

  // 2. Substring match on multi-word landmarks/intersections (skip generic bare street aliases if a house number is given).
  const hasBlockOrNumber = /^\d{2,5}\b/.test(locationHint.trim());
  if (!hasBlockOrNumber) {
    let best: { lm: DmcLandmark; score: number } | null = null;
    for (const lm of DMC_LANDMARKS) {
      for (const alias of lm.aliases) {
        const na = normalizeGeoKey(alias);
        if (na.length < 6) continue;
        if (norm.includes(na) && (!best || na.length > best.score)) {
          best = { lm, score: na.length };
        }
      }
    }
    if (best && isWithinDmcBounds(best.lm.lat, best.lm.lng)) {
      return { lat: best.lm.lat, lng: best.lm.lng, address: best.lm.address, matched: 'gazetteer' };
    }
  }

  return null;
}

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

export interface GeocodeResult {
  lat: number;
  lng: number;
  address: string;
  matched: 'gazetteer' | 'nominatim';
}

/** Clean police dispatch phrasing ("200 block of Peabody Pl" → "200 Peabody Pl") for Nominatim. */
export function normalizeDispatchAddress(raw: string): string {
  return raw
    .replace(/\b(\d+)\s+block\s+of\s+/i, '$1 ')
    .replace(/\b(\d+)\s+blk\s+(?:of\s+)?/i, '$1 ')
    .replace(/\s*\/\/\s*/g, ' & ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Geocode a police scanner location strictly within the canonical DMC district polygon.
 * Returns `null` if the location looks outside downtown or no match falls inside `DMC_POLYGON`.
 */
export async function geocodeWithinDmc(
  locationHint: string,
  fetchFn: typeof fetch = fetch,
): Promise<GeocodeResult | null> {
  const cleaned = normalizeDispatchAddress(locationHint);
  if (!cleaned) return null;
  if (looksOutsideDowntown(cleaned)) return null;

  const landmark = resolveDowntownLandmark(cleaned);
  if (landmark) return landmark;

  const query = /memphis/i.test(cleaned) ? cleaned : `${cleaned}, Memphis, TN`;
  const url = `${NOMINATIM_URL}?format=json&limit=5&viewbox=${DMC_VIEWBOX}&bounded=1&q=${encodeURIComponent(query)}`;

  try {
    const resp =
      fetchFn === fetch
        ? await fetchWithTimeout(
            url,
            {
              headers: {
                Accept: 'application/json',
                'User-Agent': '901safety.com (Core Downtown Memphis Safety Dashboard)',
              },
            },
            8_000,
          )
        : await fetchFn(url, {
            headers: {
              Accept: 'application/json',
              'User-Agent': '901safety.com (Core Downtown Memphis Safety Dashboard)',
            },
          });

    if (!resp.ok) return null;
    const hits = (await resp.json()) as { lat?: string; lon?: string; display_name?: string }[];
    if (!Array.isArray(hits)) return null;

    for (const hit of hits) {
      const lat = Number(hit.lat);
      const lng = Number(hit.lon);
      if (isWithinDmcBounds(lat, lng)) {
        return {
          lat,
          lng,
          address: hit.display_name || cleaned,
          matched: 'nominatim',
        };
      }
    }
  } catch {
    /* network or rate-limit failure */
  }
  return null;
}
