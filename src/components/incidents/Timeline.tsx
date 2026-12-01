import { ArrowRightLeft, Car, CircleDot, Eye, Flag, Lock, MapPin, MessageSquareText, Radio, UserCheck, UserRound } from 'lucide-react';
import type { IncidentUpdate, SubjectDescription, VehicleDescription } from '../../types';
import { clockTime, cn, dayTime, timeAgo } from '../../lib/format';
import { describeSubject, describeVehicle } from '../../lib/incidentRows';

const KIND_ICON = {
  note: MessageSquareText,
  status: ArrowRightLeft,
  assignment: UserCheck,
  priority: Flag,
  system: Radio,
  sighting: Eye,
} as const;

interface TimelineProps {
  updates: IncidentUpdate[];
  now: number;
  /** Hide internal officer notes (reporters / community). */
  hideInternal?: boolean;
  emptyLabel?: string;
}

function extractSubjects(meta?: Record<string, unknown>): SubjectDescription[] {
  if (!meta) return [];
  const raw = Array.isArray(meta.subjects) ? meta.subjects : meta.subject ? [meta.subject] : [];
  return raw.filter((x): x is SubjectDescription => Boolean(x) && typeof x === 'object');
}

function extractVehicles(meta?: Record<string, unknown>): VehicleDescription[] {
  if (!meta) return [];
  const raw = Array.isArray(meta.vehicles) ? meta.vehicles : meta.vehicle ? [meta.vehicle] : [];
  return raw.filter((x): x is VehicleDescription => Boolean(x) && typeof x === 'object');
}

export default function Timeline({ updates, now, hideInternal, emptyLabel = 'No updates yet.' }: TimelineProps) {
  // Strictly chronological: oldest first so evolving suspect details read in arrival order.
  const list = (hideInternal ? updates.filter((u) => !u.internal) : updates).slice().sort((a, b) => a.createdAt - b.createdAt);
  if (!list.length) return <p className="py-2 text-[13px] text-subtle">{emptyLabel}</p>;
  return (
    <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-line">
      {list.map((u) => {
        const Icon = KIND_ICON[u.kind] ?? CircleDot;
        const subjects = extractSubjects(u.meta);
        const vehicles = extractVehicles(u.meta);
        const locNote = typeof u.meta?.location_note === 'string' ? u.meta.location_note.trim() : '';
        const weapons = u.meta?.weapons_seen === true;
        const injuries = u.meta?.injuries === true;
        return (
          <li key={u.id} className="relative flex gap-3">
            <span
              className={cn(
                'relative z-[1] flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border',
                u.kind === 'sighting'
                  ? 'border-amber-500/40 bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                  : u.kind === 'status'
                    ? 'border-accent/40 bg-accent-soft text-accent-strong'
                    : u.internal
                      ? 'border-line bg-surface-3 text-muted'
                      : 'border-line bg-surface text-ink-2',
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-subtle">
                <span className="font-semibold text-ink-2">{u.authorName}</span>
                <span title={dayTime(u.createdAt)}>{now - u.createdAt < 86_400_000 ? clockTime(u.createdAt) : dayTime(u.createdAt)}</span>
                <span>· {timeAgo(u.createdAt, now)}</span>
                {u.kind === 'sighting' && (
                  <span className="inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                    Follow-up
                  </span>
                )}
                {u.internal && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-surface-3 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
                    <Lock className="h-3 w-3" /> Internal
                  </span>
                )}
              </p>
              <p className={cn('mt-0.5 text-[13px] leading-relaxed', u.kind === 'note' || u.kind === 'sighting' ? 'text-ink' : 'text-ink-2')}>
                {u.body}
              </p>
              {(subjects.length > 0 || vehicles.length > 0 || locNote || weapons || injuries) && (
                <div className="mt-2 space-y-1.5">
                  {locNote && (
                    <div className="flex items-start gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[12px] text-ink-2">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-accent-strong" aria-hidden />
                      <span>{locNote}</span>
                    </div>
                  )}
                  {subjects.map((s, idx) => {
                    const text = describeSubject(s);
                    if (!text) return null;
                    return (
                      <div key={s.id || idx} className="flex items-start gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[12px] text-ink-2">
                        <UserRound className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-accent-strong" aria-hidden />
                        <span>
                          <strong className="font-semibold text-ink">Suspect:</strong> {text}
                        </span>
                      </div>
                    );
                  })}
                  {vehicles.map((v, idx) => {
                    const text = describeVehicle(v);
                    if (!text) return null;
                    return (
                      <div key={v.id || idx} className="flex items-start gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[12px] text-ink-2">
                        <Car className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-accent-strong" aria-hidden />
                        <span>
                          <strong className="font-semibold text-ink">Vehicle:</strong> {text}
                        </span>
                      </div>
                    );
                  })}
                  {(weapons || injuries) && (
                    <div className="flex flex-wrap gap-1.5">
                      {weapons && (
                        <span className="inline-flex h-5 items-center rounded-md bg-red-50 px-1.5 text-[11px] font-semibold text-red-700 ring-1 ring-inset ring-red-600/20 dark:bg-red-500/10 dark:text-red-300">
                          Weapon reported
                        </span>
                      )}
                      {injuries && (
                        <span className="inline-flex h-5 items-center rounded-md bg-red-50 px-1.5 text-[11px] font-semibold text-red-700 ring-1 ring-inset ring-red-600/20 dark:bg-red-500/10 dark:text-red-300">
                          Injuries reported
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
