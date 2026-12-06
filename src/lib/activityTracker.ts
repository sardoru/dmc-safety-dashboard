import { supabase, supabaseConfigured } from './supabase';
import type { Role } from '../types';

export type ActivityCategory =
  | 'navigation'
  | 'click'
  | 'submission'
  | 'auth'
  | 'incident'
  | 'bolo'
  | 'scanner'
  | 'profile'
  | 'admin'
  | 'legal'
  | 'system';

export interface ActivityPayload {
  category: ActivityCategory;
  eventType: string;
  actionLabel: string;
  path?: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  meta?: Record<string, unknown>;
}

interface QueuedActivity extends ActivityPayload {
  sessionId: string;
  occurredAt: string;
}

export interface SuperAdminAuditRow {
  id: string;
  session_id: string | null;
  user_id: string | null;
  user_email: string | null;
  user_role: string | null;
  user_name: string | null;
  category: ActivityCategory;
  event_type: string;
  action_label: string;
  path: string | null;
  target_type: string | null;
  target_id: string | null;
  target_label: string | null;
  meta: Record<string, unknown>;
  user_agent: string | null;
  created_at: string;
}

export interface SuperAdminUserRollup {
  key: string;
  userId: string | null;
  email: string | null;
  name: string;
  role: string | null;
  totalEvents: number;
  clicks: number;
  submissions: number;
  navigations: number;
  lastSeenAt: string;
}

export interface SuperAdminAuditSummary {
  totalEvents: number;
  uniqueUsers: number;
  clicks: number;
  submissions: number;
  navigations: number;
  authEvents: number;
  adminEvents: number;
  last24h: number;
}

export interface SuperAdminAuditResponse {
  entries: SuperAdminAuditRow[];
  total: number;
  summary: SuperAdminAuditSummary;
  users: SuperAdminUserRollup[];
  migrationPending?: boolean;
}

const SESSION_KEY = 'dt-audit-session-id';
const DEMO_STORAGE_KEY = 'dt-demo-super-audit-v1';
const FLUSH_INTERVAL_MS = 2500;
const MAX_QUEUE_BEFORE_FLUSH = 15;

interface ActiveActor {
  userId: string | null;
  email: string | null;
  role: Role | null;
  displayName: string;
  isDemo: boolean;
}

let activeActor: ActiveActor | null = null;
const queue: QueuedActivity[] = [];
let flushTimer: number | null = null;
let flushing = false;
let lastDedupKey = '';
let lastDedupAt = 0;

function getSessionId(): string {
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const fresh =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    sessionStorage.setItem(SESSION_KEY, fresh);
    return fresh;
  } catch {
    return 'session-ephemeral';
  }
}

export function setActivityActor(actor: ActiveActor | null): void {
  activeActor = actor;
}

function seedDemoAuditRows(): SuperAdminAuditRow[] {
  const now = Date.now();
  const ago = (mins: number) => new Date(now - mins * 60_000).toISOString();
  return [
    {
      id: 'demo-act-1',
      session_id: 's8f4a21c9b01',
      user_id: 'demo-user-business',
      user_email: 'dana@riverbluff.example',
      user_role: 'business',
      user_name: 'Dana Whitfield',
      category: 'submission',
      event_type: 'report.created',
      action_label: 'Submitted suspicious_person report at 115 S Main St',
      path: '/report',
      target_type: 'report',
      target_id: 'DT-4F2A',
      target_label: 'Repeated trespasser outside patio entrance',
      meta: { kind: 'voice', priority: 2, visibility: 'community', address: '115 S Main St' },
      user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)',
      created_at: ago(8),
    },
    {
      id: 'demo-act-2',
      session_id: 's8f4a21c9b01',
      user_id: 'demo-user-business',
      user_email: 'dana@riverbluff.example',
      user_role: 'business',
      user_name: 'Dana Whitfield',
      category: 'click',
      event_type: 'ui.click',
      action_label: 'Clicked "Talk" (Voice Report)',
      path: '/home',
      target_type: 'link',
      target_id: '/report?mode=voice',
      target_label: 'Talk',
      meta: { tag: 'a', href: '/report?mode=voice' },
      user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)',
      created_at: ago(10),
    },
    {
      id: 'demo-act-3',
      session_id: 's9c10e44b122',
      user_id: 'demo-user-officer',
      user_email: 't.hayes@downtownsafety.example',
      user_role: 'officer',
      user_name: 'Officer T. Hayes',
      category: 'incident',
      event_type: 'report.status_changed',
      action_label: 'Changed report status: active → responding',
      path: '/ops',
      target_type: 'report',
      target_id: 'DT-4F2A',
      target_label: 'Repeated trespasser outside patio entrance',
      meta: { from: 'active', to: 'responding', address: '115 S Main St' },
      user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      created_at: ago(6),
    },
    {
      id: 'demo-act-4',
      session_id: 's9c10e44b122',
      user_id: 'demo-user-officer',
      user_email: 't.hayes@downtownsafety.example',
      user_role: 'officer',
      user_name: 'Officer T. Hayes',
      category: 'scanner',
      event_type: 'scanner.play',
      action_label: 'Started live Memphis PD scanner stream',
      path: '/ops',
      target_type: 'scanner',
      target_id: '215',
      target_label: 'Memphis PD scanner #215',
      meta: { feedId: '215' },
      user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      created_at: ago(18),
    },
    {
      id: 'demo-act-5',
      session_id: 's9c10e44b122',
      user_id: 'demo-user-officer',
      user_email: 't.hayes@downtownsafety.example',
      user_role: 'officer',
      user_name: 'Officer T. Hayes',
      category: 'navigation',
      event_type: 'page.view',
      action_label: 'Viewed Operations Center (/ops)',
      path: '/ops',
      target_type: 'route',
      target_id: '/ops',
      target_label: '/ops',
      meta: {},
      user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      created_at: ago(22),
    },
    {
      id: 'demo-act-6',
      session_id: 's8f4a21c9b01',
      user_id: 'demo-user-business',
      user_email: 'dana@riverbluff.example',
      user_role: 'business',
      user_name: 'Dana Whitfield',
      category: 'legal',
      event_type: 'legal.accepted',
      action_label: 'Accepted Legal Terms & Privacy Policy (v2026-12-05)',
      path: '/home',
      target_type: 'legal',
      target_id: '2026-12-05',
      target_label: 'Terms & Privacy Policy v2026-12-05',
      meta: { version: '2026-12-05' },
      user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)',
      created_at: ago(35),
    },
    {
      id: 'demo-act-7',
      session_id: 's7a22d90e310',
      user_id: 'demo-user-admin',
      user_email: 'sardoru@gmail.com',
      user_role: 'admin',
      user_name: 'Owner (Super Admin)',
      category: 'admin',
      event_type: 'code.created',
      action_label: 'Created invite access code DTPS-9HNC',
      path: '/admin',
      target_type: 'audit',
      target_id: 'DTPS-9HNC',
      target_label: 'New officer — night shift',
      meta: { role: 'officer', seats: 1 },
      user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      created_at: ago(64),
    },
  ];
}

export function loadDemoAuditRows(): SuperAdminAuditRow[] {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SuperAdminAuditRow[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    /* ignore */
  }
  const seeded = seedDemoAuditRows();
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seeded));
  } catch {
    /* ignore */
  }
  return seeded;
}

function appendDemoEvents(items: QueuedActivity[]): void {
  if (!activeActor || items.length === 0) return;
  const existing = loadDemoAuditRows();
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : null;
  const nextRows: SuperAdminAuditRow[] = items.map((e) => ({
    id: `demo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    session_id: e.sessionId,
    user_id: activeActor?.userId ?? null,
    user_email: activeActor?.email ?? null,
    user_role: activeActor?.role ?? null,
    user_name: activeActor?.displayName ?? 'Member',
    category: e.category,
    event_type: e.eventType,
    action_label: e.actionLabel,
    path: e.path ?? null,
    target_type: e.targetType ?? null,
    target_id: e.targetId ?? null,
    target_label: e.targetLabel ?? null,
    meta: e.meta ?? {},
    user_agent: ua,
    created_at: e.occurredAt,
  }));
  const merged = [...nextRows.reverse(), ...existing].slice(0, 500);
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    /* ignore */
  }
}

export async function flushActivities(useKeepalive = false): Promise<void> {
  if (flushTimer !== null) {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (queue.length === 0) return;
  if (flushing && !useKeepalive) return;

  const batch = queue.splice(0, 50);

  if (!supabaseConfigured || activeActor?.isDemo) {
    appendDemoEvents(batch);
    return;
  }

  flushing = true;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;

    const res = await fetch('/api/activity', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ events: batch }),
      keepalive: useKeepalive,
    });

    // Plain `vite dev` doesn't serve `/api/*` — fall back directly to Supabase RPC.
    if (res.status === 404 && !useKeepalive) {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : '';
      await supabase.rpc('log_user_activities', {
        p_events: batch.map((e) => ({ ...e, userAgent: ua })),
      });
    }
  } catch {
    // Non-fatal: telemetry should never disrupt user workflows.
  } finally {
    flushing = false;
    if (queue.length > 0 && !useKeepalive) {
      flushTimer = window.setTimeout(() => void flushActivities(false), FLUSH_INTERVAL_MS);
    }
  }
}

/** Queue a user activity event for the Owner Super Admin Audit Log. */
export function trackActivity(payload: ActivityPayload): void {
  if (!activeActor || !activeActor.userId) return;

  const path =
    payload.path ??
    (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/');

  // Deduplicate rapid accidental double-fires within 150ms.
  const dedupKey = `${payload.category}:${payload.eventType}:${payload.targetId ?? ''}:${payload.actionLabel}:${path}`;
  const now = Date.now();
  if (dedupKey === lastDedupKey && now - lastDedupAt < 150) return;
  lastDedupKey = dedupKey;
  lastDedupAt = now;

  queue.push({
    ...payload,
    path: path.slice(0, 240),
    actionLabel: payload.actionLabel.slice(0, 240),
    sessionId: getSessionId(),
    occurredAt: new Date(now).toISOString(),
  });

  if (queue.length >= MAX_QUEUE_BEFORE_FLUSH) {
    void flushActivities(false);
    return;
  }

  if (flushTimer === null) {
    flushTimer = window.setTimeout(() => void flushActivities(false), FLUSH_INTERVAL_MS);
  }
}
