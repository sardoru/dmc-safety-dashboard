/**
 * Shared helpers for chronologically merging follow-up suspect and vehicle
 * descriptions onto an existing incident report without losing earlier details.
 */
import type { CategoryLabel } from './incidents.js';

export type ClientSubject = {
  id: string;
  ageRange?: string;
  sex?: string;
  height?: string;
  build?: string;
  hair?: string;
  clothingTop?: string;
  clothingBottom?: string;
  footwear?: string;
  distinguishing?: string;
  behavior?: string;
  direction?: string;
};

export type ClientVehicle = {
  id: string;
  make?: string;
  model?: string;
  color?: string;
  bodyType?: string;
  plate?: string;
  plateState?: string;
  direction?: string;
  notes?: string;
};

const SUBJECT_FIELDS: (keyof Omit<ClientSubject, 'id'>)[] = [
  'ageRange',
  'sex',
  'height',
  'build',
  'hair',
  'clothingTop',
  'clothingBottom',
  'footwear',
  'distinguishing',
  'behavior',
  'direction',
];

const VEHICLE_FIELDS: (keyof Omit<ClientVehicle, 'id'>)[] = [
  'color',
  'make',
  'model',
  'bodyType',
  'plate',
  'plateState',
  'direction',
  'notes',
];

function appendDistinct(existing: string | undefined, incoming: string | undefined, max = 260): string | undefined {
  const inc = (incoming ?? '').trim().replace(/\s+/g, ' ');
  const cur = (existing ?? '').trim().replace(/\s+/g, ' ');
  if (!inc) return cur || undefined;
  if (!cur) return inc.slice(0, max);
  // Avoid duplicating already-captured phrasing (case-insensitive substring check).
  const curLow = cur.toLowerCase();
  const incLow = inc.toLowerCase();
  if (curLow === incLow || curLow.includes(incLow)) return cur;
  if (incLow.includes(curLow)) return inc.slice(0, max);
  return `${cur}; ${inc}`.slice(0, max);
}

/** Keep only valid string keys from an incoming client subject object. */
export function sanitizeClientSubject(raw: unknown, idPrefix = 'fu-s'): ClientSubject | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const out: ClientSubject = {
    id: typeof src.id === 'string' && src.id.trim() ? src.id.trim().slice(0, 60) : `${idPrefix}-${Date.now()}`,
  };
  let hasField = false;
  for (const k of SUBJECT_FIELDS) {
    const v = typeof src[k] === 'string' ? src[k].trim().replace(/\s+/g, ' ').slice(0, 200) : '';
    if (v) {
      out[k] = v;
      hasField = true;
    }
  }
  return hasField ? out : null;
}

/** Keep only valid string keys from an incoming client vehicle object. */
export function sanitizeClientVehicle(raw: unknown, idPrefix = 'fu-v'): ClientVehicle | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const out: ClientVehicle = {
    id: typeof src.id === 'string' && src.id.trim() ? src.id.trim().slice(0, 60) : `${idPrefix}-${Date.now()}`,
  };
  let hasField = false;
  for (const k of VEHICLE_FIELDS) {
    const v = typeof src[k] === 'string' ? src[k].trim().replace(/\s+/g, ' ').slice(0, 200) : '';
    if (v) {
      out[k] = v;
      hasField = true;
    }
  }
  return hasField ? out : null;
}

/**
 * Chronologically merge follow-up subject descriptions into an existing report's
 * `subjects` array. When the report has 1 suspect and the follow-up provides 1
 * suspect with compatible sex (or unspecified), enriches that suspect in place
 * while appending distinct new details; otherwise appends a new subject entry.
 */
export function mergeSubjectsChronologically(
  existingRaw: unknown,
  incoming: ClientSubject[],
  maxSubjects = 6,
): ClientSubject[] {
  const existing: ClientSubject[] = Array.isArray(existingRaw)
    ? existingRaw
        .map((x, idx) => sanitizeClientSubject(x, `ex-s-${idx}`))
        .filter((x): x is ClientSubject => Boolean(x))
    : [];

  if (!incoming.length) return existing;
  const out = existing.map((s) => ({ ...s }));

  for (const inc of incoming) {
    if (
      out.length === 1 &&
      incoming.length === 1 &&
      (!out[0].sex || !inc.sex || out[0].sex.toLowerCase() === inc.sex.toLowerCase())
    ) {
      const target = out[0];
      for (const k of SUBJECT_FIELDS) {
        const merged = appendDistinct(target[k], inc[k]);
        if (merged) target[k] = merged;
      }
      continue;
    }
    if (out.length < maxSubjects) {
      out.push({ ...inc });
    }
  }

  return out;
}

/** Chronologically merge follow-up vehicle descriptions into an existing report's `vehicles` array. */
export function mergeVehiclesChronologically(
  existingRaw: unknown,
  incoming: ClientVehicle[],
  maxVehicles = 6,
): ClientVehicle[] {
  const existing: ClientVehicle[] = Array.isArray(existingRaw)
    ? existingRaw
        .map((x, idx) => sanitizeClientVehicle(x, `ex-v-${idx}`))
        .filter((x): x is ClientVehicle => Boolean(x))
    : [];

  if (!incoming.length) return existing;
  const out = existing.map((v) => ({ ...v }));

  for (const inc of incoming) {
    // Match by plate if present, else enrich a single existing vehicle.
    const byPlate = inc.plate
      ? out.find((v) => v.plate && v.plate.toLowerCase() === inc.plate!.toLowerCase())
      : undefined;
    const target = byPlate ?? (out.length === 1 && incoming.length === 1 ? out[0] : undefined);
    if (target) {
      for (const k of VEHICLE_FIELDS) {
        const merged = appendDistinct(target[k], inc[k]);
        if (merged) target[k] = merged;
      }
      continue;
    }
    if (out.length < maxVehicles) {
      out.push({ ...inc });
    }
  }

  return out;
}

/** Concise one-line human summary of a follow-up subject description for the chronological timeline. */
export function formatSubjectSummary(s: ClientSubject): string {
  const clothing = [s.clothingTop, s.clothingBottom, s.footwear].filter(Boolean).join(', ');
  return [
    [s.sex, s.ageRange].filter(Boolean).join(', '),
    [s.height, s.build].filter(Boolean).join(', '),
    s.hair,
    clothing,
    s.distinguishing,
    s.behavior && `behavior: ${s.behavior}`,
    s.direction && `heading ${s.direction}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Concise one-line human summary of a follow-up vehicle description for the chronological timeline. */
export function formatVehicleSummary(v: ClientVehicle): string {
  const name = [v.color, v.make, v.model, v.bodyType].filter(Boolean).join(' ');
  return [
    name,
    v.plate && `plate ${v.plate}${v.plateState ? ` (${v.plateState})` : ''}`,
    v.notes,
    v.direction && `heading ${v.direction}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Format a HH:MM UTC/Memphis-style timestamped line appended to a report's chronological transcript. */
export function appendChronologicalTranscript(existing: string | null | undefined, addition: string, atMs = Date.now()): string {
  const add = addition.trim();
  if (!add) return (existing ?? '').trim();
  const stamp = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Chicago',
  }).format(atMs);
  const line = `[${stamp}] ${add}`;
  const cur = (existing ?? '').trim();
  return cur ? `${cur}\n${line}` : line;
}

export type FollowupCategoryHint = CategoryLabel;
