/** Downtown Memphis geography helpers (geocoding via OpenStreetMap Nominatim). */
import {
  DMC_BOUNDS,
  DMC_CENTER,
  DMC_OUT_OF_BOUNDS_MESSAGE,
  DMC_POLYGON,
  DMC_VIEWBOX,
  isWithinDmcBounds,
} from '../constants/dmcBounds';

export { DMC_BOUNDS, DMC_OUT_OF_BOUNDS_MESSAGE, DMC_POLYGON, DMC_VIEWBOX, isWithinDmcBounds };

export const DOWNTOWN_CENTER: [number, number] = DMC_CENTER;

/**
 * Canonical outline of the Downtown Memphis Commission (DMC) district,
 * river to Danny Thomas Blvd and E.H. Crump Blvd to A.W. Willis Ave.
 */
export const DOWNTOWN_CORE: [number, number][] = DMC_POLYGON;

export interface Place {
  lat: number;
  lng: number;
  address?: string;
}

export function distanceMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistance(miles: number): string {
  if (!Number.isFinite(miles)) return '';
  const feet = miles * 5280;
  if (feet < 1000) return `${Math.max(10, Math.round(feet / 10) * 10)} ft`;
  return `${miles.toFixed(miles < 10 ? 1 : 0)} mi`;
}

const NOMINATIM = 'https://nominatim.openstreetmap.org';

/**
 * Geocode a street, intersection, or landmark strictly within the DMC district.
 * Returns null if no match is found inside `DMC_POLYGON`.
 */
export async function geocode(query: string): Promise<Place | null> {
  const q = query.trim();
  if (!q) return null;
  try {
    const res = await fetch(
      `${NOMINATIM}/search?format=json&limit=5&viewbox=${DMC_VIEWBOX}&bounded=1&q=${encodeURIComponent(
        /memphis/i.test(q) ? q : `${q}, Memphis, TN`,
      )}`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { lat: string; lon: string; display_name: string }[];
    if (Array.isArray(data)) {
      for (const hit of data) {
        const lat = parseFloat(hit.lat);
        const lng = parseFloat(hit.lon);
        if (isWithinDmcBounds(lat, lng)) {
          return { lat, lng, address: hit.display_name };
        }
      }
    }
  } catch {
    /* offline or rate-limited */
  }
  return null;
}

export async function reverseGeocode(lat: number, lng: number): Promise<string | undefined> {
  try {
    const res = await fetch(
      `${NOMINATIM}/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=0`,
      { headers: { Accept: 'application/json' } },
    );
    const data = (await res.json()) as { display_name?: string };
    return data?.display_name;
  } catch {
    return undefined;
  }
}

export function currentPosition(timeoutMs = 10_000): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Location is not available on this device'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => reject(new Error(err.code === err.PERMISSION_DENIED ? 'Location permission was denied' : 'Could not get your location')),
      { enableHighAccuracy: true, timeout: timeoutMs },
    );
  });
}

/** Simple jitter so overlapping pins at one address stay clickable. */
export function jitter(lat: number, lng: number, seed: string, meters = 12): [number, number] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  const angle = ((h >>> 0) % 360) * (Math.PI / 180);
  const d = meters / 111_320;
  return [lat + Math.sin(angle) * d, lng + (Math.cos(angle) * d) / Math.cos((lat * Math.PI) / 180)];
}
