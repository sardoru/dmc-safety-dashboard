import { useCallback, useEffect, useState } from 'react';

/**
 * Reports a member has closed out of their Operations Center queue.
 *
 * This only tidies that member's own list on this device: the report itself
 * is untouched, so its status, the map, Live activity and everyone else's
 * queue stay exactly as they were. Kept in localStorage, per signed-in user.
 */

const STORAGE_PREFIX = 'dt-ops-hidden-v1';
/** Forget hides after this long, so the stored list can't grow forever. */
const KEEP_MS = 60 * 86_400_000;

type HiddenMap = Record<string, number>;

function storageKey(userId: string | null): string {
  return `${STORAGE_PREFIX}:${userId ?? 'anon'}`;
}

function read(key: string): HiddenMap {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const cutoff = Date.now() - KEEP_MS;
    const out: HiddenMap = {};
    for (const [id, at] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof at === 'number' && at > cutoff) out[id] = at;
    }
    return out;
  } catch {
    return {};
  }
}

function write(key: string, value: HiddenMap): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the hide still holds for this visit */
  }
}

export function useHiddenReports(userId: string | null) {
  const key = storageKey(userId);
  const [state, setState] = useState<{ key: string; hidden: HiddenMap }>(() => ({ key, hidden: read(key) }));

  // A different member signed in: load their list.
  const hidden = state.key === key ? state.hidden : read(key);
  if (state.key !== key) setState({ key, hidden });

  const update = useCallback(
    (fn: (cur: HiddenMap) => HiddenMap) => {
      setState((s) => {
        const base = s.key === key ? s.hidden : read(key);
        const next = fn(base);
        write(key, next);
        return { key, hidden: next };
      });
    },
    [key],
  );

  // Keep tabs on the same device in step.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) setState({ key, hidden: read(key) });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);

  const hide = useCallback((id: string) => update((cur) => ({ ...cur, [id]: Date.now() })), [update]);

  const unhide = useCallback(
    (ids: string | string[]) =>
      update((cur) => {
        const next = { ...cur };
        for (const id of Array.isArray(ids) ? ids : [ids]) delete next[id];
        return next;
      }),
    [update],
  );

  const isHidden = useCallback((id: string) => id in hidden, [hidden]);

  return { hidden, isHidden, hide, unhide };
}
