import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireSuperAdmin } from '../_lib/auth.js';
import { methodNotAllowed, sendError, sendJson } from '../_lib/http.js';
import { getAdmin } from '../_lib/supabaseAdmin.js';

/**
 * Owner-only Super Admin comprehensive audit log endpoint (sardoru@gmail.com).
 *
 *   GET /api/admin/audit-log
 *     Query params:
 *       user      — filter by user_id or email (case-insensitive)
 *       category  — all | navigation | click | submission | auth | incident | bolo | scanner | profile | admin | legal | system
 *       eventType — filter by event_type
 *       sessionId — filter by exact session_id
 *       search    — substring search across user, action, path, target, event_type
 *       hours     — 24 | 72 | 168 | 720 | all (default 168 = 7 days)
 *       limit     — 1..500 (default 100)
 *       offset    — >= 0 (default 0)
 *       format    — json (default) | csv
 *
 * Strictly rejects every caller except the verified owner super-admin account
 * (sardoru@gmail.com with role='admin') with HTTP 403.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_CATEGORIES = new Set([
  'navigation',
  'click',
  'submission',
  'auth',
  'incident',
  'bolo',
  'scanner',
  'profile',
  'admin',
  'legal',
  'system',
]);

interface ActivityRow {
  id: string;
  session_id: string | null;
  user_id: string | null;
  user_email: string | null;
  user_role: string | null;
  user_name: string | null;
  category: string;
  event_type: string;
  action_label: string;
  path: string | null;
  target_type: string | null;
  target_id: string | null;
  target_label: string | null;
  meta: Record<string, unknown> | null;
  user_agent: string | null;
  created_at: string;
}

interface UserRollup {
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

function firstParam(val: string | string[] | undefined): string {
  return (Array.isArray(val) ? val[0] : val ?? '').trim();
}

function parseIntParam(val: string, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(val, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/** Escape a CSV cell and neutralize spreadsheet formula prefixes (=, +, -, @). */
function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function rowsToCsv(rows: ActivityRow[]): string {
  const header = [
    'timestamp',
    'user_name',
    'user_email',
    'user_role',
    'category',
    'event_type',
    'action_label',
    'path',
    'target_type',
    'target_id',
    'target_label',
    'session_id',
    'meta',
  ];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.created_at,
        r.user_name ?? '',
        r.user_email ?? '',
        r.user_role ?? '',
        r.category,
        r.event_type,
        r.action_label,
        r.path ?? '',
        r.target_type ?? '',
        r.target_id ?? '',
        r.target_label ?? '',
        r.session_id ?? '',
        JSON.stringify(r.meta ?? {}),
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /user_activity_logs/i.test(error.message ?? '')
  );
}

function buildRollups(rows: ActivityRow[]): {
  summary: {
    totalEvents: number;
    uniqueUsers: number;
    clicks: number;
    submissions: number;
    navigations: number;
    authEvents: number;
    adminEvents: number;
    last24h: number;
  };
  users: UserRollup[];
} {
  const dayCutoff = Date.now() - 86_400_000;
  let clicks = 0;
  let submissions = 0;
  let navigations = 0;
  let authEvents = 0;
  let adminEvents = 0;
  let last24h = 0;

  const byUser = new Map<string, UserRollup>();

  for (const r of rows) {
    if (r.category === 'click') clicks++;
    else if (r.category === 'submission' || r.category === 'incident' || r.category === 'bolo') submissions++;
    else if (r.category === 'navigation') navigations++;
    else if (r.category === 'auth' || r.category === 'legal') authEvents++;
    else if (r.category === 'admin') adminEvents++;

    if (Date.parse(r.created_at) >= dayCutoff) last24h++;

    const key = r.user_id || (r.user_email ? r.user_email.toLowerCase() : r.user_name || 'system');
    const existing = byUser.get(key);
    if (!existing) {
      byUser.set(key, {
        key,
        userId: r.user_id,
        email: r.user_email,
        name: r.user_name || r.user_email || 'System',
        role: r.user_role,
        totalEvents: 1,
        clicks: r.category === 'click' ? 1 : 0,
        submissions: r.category === 'submission' || r.category === 'incident' || r.category === 'bolo' ? 1 : 0,
        navigations: r.category === 'navigation' ? 1 : 0,
        lastSeenAt: r.created_at,
      });
    } else {
      existing.totalEvents++;
      if (r.category === 'click') existing.clicks++;
      if (r.category === 'submission' || r.category === 'incident' || r.category === 'bolo') existing.submissions++;
      if (r.category === 'navigation') existing.navigations++;
      if (r.created_at > existing.lastSeenAt) existing.lastSeenAt = r.created_at;
    }
  }

  const users = Array.from(byUser.values()).sort((a, b) => (b.lastSeenAt > a.lastSeenAt ? 1 : -1));
  return {
    summary: {
      totalEvents: rows.length,
      uniqueUsers: users.length,
      clicks,
      submissions,
      navigations,
      authEvents,
      adminEvents,
      last24h,
    },
    users,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['GET'])) return;

  const guard = await requireSuperAdmin(req);
  if (!guard.ok) return sendError(res, guard.status, guard.error);

  let sb;
  try {
    sb = getAdmin();
  } catch (err) {
    return sendError(res, 503, err instanceof Error ? err.message : 'Supabase admin is not configured');
  }

  const userFilter = firstParam(req.query.user);
  const categoryFilter = firstParam(req.query.category).toLowerCase();
  const eventTypeFilter = firstParam(req.query.eventType);
  const sessionFilter = firstParam(req.query.sessionId);
  const search = firstParam(req.query.search).toLowerCase();
  const hoursRaw = firstParam(req.query.hours) || '168';
  const format = firstParam(req.query.format).toLowerCase();
  const limit = parseIntParam(firstParam(req.query.limit), format === 'csv' ? 500 : 100, 1, 500);
  const offset = parseIntParam(firstParam(req.query.offset), 0, 0, 50_000);

  let sinceIso: string | null = null;
  if (hoursRaw !== 'all') {
    const hrs = parseIntParam(hoursRaw, 168, 1, 8760);
    sinceIso = new Date(Date.now() - hrs * 3_600_000).toISOString();
  }

  // Pull a bounded window from user_activity_logs for accurate summary + user rollups + search.
  let query = sb
    .from('user_activity_logs')
    .select(
      'id, session_id, user_id, user_email, user_role, user_name, category, event_type, action_label, path, target_type, target_id, target_label, meta, user_agent, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(2000);

  if (sinceIso) query = query.gte('created_at', sinceIso);

  const { data, error } = await query;

  if (error) {
    if (isMissingTableError(error)) {
      // Fallback to existing audit_log if migration 0012 hasn't been pushed yet.
      const { data: legacy } = await sb
        .from('audit_log')
        .select('id, actor_id, actor_label, action, target, meta, created_at')
        .order('created_at', { ascending: false })
        .limit(200);

      const fallbackRows: ActivityRow[] = (legacy ?? []).map((row) => ({
        id: String(row.id),
        session_id: null,
        user_id: row.actor_id ? String(row.actor_id) : null,
        user_email: null,
        user_role: row.actor_id ? 'admin' : 'system',
        user_name: String(row.actor_label ?? 'System'),
        category: String(row.action ?? '').startsWith('legal.') ? 'legal' : 'admin',
        event_type: String(row.action ?? 'admin.action'),
        action_label: `${String(row.actor_label ?? 'System')} · ${String(row.action ?? '')}`,
        path: '/admin',
        target_type: 'audit',
        target_id: row.target ? String(row.target) : null,
        target_label: row.target ? String(row.target) : null,
        meta: (row.meta as Record<string, unknown>) ?? {},
        user_agent: null,
        created_at: String(row.created_at),
      }));

      const { summary, users } = buildRollups(fallbackRows);
      return sendJson(res, 200, {
        entries: fallbackRows.slice(offset, offset + limit),
        total: fallbackRows.length,
        summary,
        users,
        migrationPending: true,
      });
    }
    return sendError(res, 502, error.message);
  }

  const allWindowRows = (data ?? []) as ActivityRow[];
  const { summary, users } = buildRollups(allWindowRows);

  const filtered = allWindowRows.filter((r) => {
    if (userFilter) {
      if (UUID_RE.test(userFilter)) {
        if (r.user_id !== userFilter) return false;
      } else {
        const needle = userFilter.toLowerCase();
        const emailMatch = (r.user_email ?? '').toLowerCase() === needle;
        const nameMatch = (r.user_name ?? '').toLowerCase() === needle;
        if (!emailMatch && !nameMatch) return false;
      }
    }
    if (categoryFilter && categoryFilter !== 'all' && VALID_CATEGORIES.has(categoryFilter)) {
      if (r.category !== categoryFilter) return false;
    }
    if (eventTypeFilter && r.event_type !== eventTypeFilter) return false;
    if (sessionFilter && r.session_id !== sessionFilter) return false;
    if (search) {
      const hay = [
        r.user_email,
        r.user_name,
        r.user_role,
        r.category,
        r.event_type,
        r.action_label,
        r.path,
        r.target_type,
        r.target_id,
        r.target_label,
        r.session_id,
        JSON.stringify(r.meta ?? {}),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  if (format === 'csv') {
    const csv = rowsToCsv(filtered.slice(offset, offset + limit));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="dmc-super-admin-audit-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(csv);
    return;
  }

  res.setHeader('Cache-Control', 'private, no-store');
  return sendJson(res, 200, {
    entries: filtered.slice(offset, offset + limit),
    total: filtered.length,
    summary,
    users,
    migrationPending: false,
  });
}
