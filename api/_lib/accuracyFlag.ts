/**
 * Accuracy / map-mismatch flagging for crime incidents.
 *
 * Stored as a structured prefix on `reports.location_note` (`[Flagged: Wrong Map]`,
 * `[Flagged: Wrong Information]`, or `[Flagged: Conflicting Information]`) so it
 * syncs automatically across `reports`, `community_reports`, Realtime, TV Wall,
 * and maps with zero schema migration required.
 */

export type AccuracyFlagReason = 'wrong_map' | 'wrong_info' | 'conflicting_info';

export interface AccuracyFlagInfo {
  reason: AccuracyFlagReason;
  label: string;
  description: string;
}

export const ACCURACY_FLAGS: Record<AccuracyFlagReason, AccuracyFlagInfo> = {
  wrong_map: {
    reason: 'wrong_map',
    label: 'Wrong Map',
    description: 'Wrong address or pin placement on the map',
  },
  wrong_info: {
    reason: 'wrong_info',
    label: 'Wrong Information',
    description: 'Inaccurate incident description or details',
  },
  conflicting_info: {
    reason: 'conflicting_info',
    label: 'Conflicting Information',
    description: 'Details conflict with what is actually on scene',
  },
};

export const ACCURACY_FLAG_LIST: AccuracyFlagInfo[] = [
  ACCURACY_FLAGS.wrong_map,
  ACCURACY_FLAGS.wrong_info,
  ACCURACY_FLAGS.conflicting_info,
];

const LABEL_TO_REASON: Record<string, AccuracyFlagReason> = {
  'wrong map': 'wrong_map',
  'wrong information': 'wrong_info',
  'conflicting information': 'conflicting_info',
};

const FLAG_PREFIX_RE = /^\s*\[Flagged:\s*(Wrong Map|Wrong Information|Conflicting Information)\]\s*(?:[·—-]\s*)?/i;

export function isAccuracyFlagReason(value: unknown): value is AccuracyFlagReason {
  return value === 'wrong_map' || value === 'wrong_info' || value === 'conflicting_info';
}

export function extractAccuracyFlag(locationNote: string | null | undefined): AccuracyFlagInfo | null {
  if (!locationNote) return null;
  const m = locationNote.match(FLAG_PREFIX_RE);
  if (!m) return null;
  const reason = LABEL_TO_REASON[m[1].toLowerCase()];
  return reason ? ACCURACY_FLAGS[reason] : null;
}

export function stripAccuracyFlag(locationNote: string | null | undefined): string {
  if (!locationNote) return '';
  return locationNote.replace(FLAG_PREFIX_RE, '').trim();
}

export function applyAccuracyFlagToLocationNote(
  existingNote: string | null | undefined,
  reason: AccuracyFlagReason,
  correctionNote?: string | null,
): string {
  const label = ACCURACY_FLAGS[reason].label;
  const cleanedExisting = stripAccuracyFlag(existingNote);
  const cleanedNew = (correctionNote ?? '').trim();
  const tail = cleanedNew || cleanedExisting;
  const combined = tail ? `[Flagged: ${label}] · ${tail}` : `[Flagged: ${label}]`;
  return combined.length > 260 ? `${combined.slice(0, 257).trimEnd()}…` : combined;
}

export function removeAccuracyFlagFromLocationNote(existingNote: string | null | undefined): string | null {
  const cleaned = stripAccuracyFlag(existingNote);
  return cleaned || null;
}
