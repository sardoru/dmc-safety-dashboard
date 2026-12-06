import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireSuperAdmin } from '../_lib/auth.js';
import { methodNotAllowed, readBody, sendError, sendJson } from '../_lib/http.js';
import { flushPendingSignupEmails } from '../_lib/superAdminNotify.js';
import { getAdmin } from '../_lib/supabaseAdmin.js';

/**
 * Owner-only Super Admin Notification Inbox (sardoru@gmail.com).
 *
 *   GET  /api/admin/notifications
 *     → { notifications: [...], unreadCount: number, migrationPending?: boolean }
 *
 *   POST /api/admin/notifications
 *     { action: 'markRead', id }     → marks a single notification read
 *     { action: 'markAllRead' }      → marks all unread notifications read
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /super_admin_notifications/i.test(error.message ?? '')
  );
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['GET', 'POST'])) return;

  const guard = await requireSuperAdmin(req);
  if (!guard.ok) return sendError(res, guard.status, guard.error);

  let sb;
  try {
    sb = getAdmin();
  } catch (err) {
    return sendError(res, 503, err instanceof Error ? err.message : 'Supabase admin is not configured');
  }

  if (req.method === 'POST') {
    const body = readBody<{ action?: unknown; id?: unknown }>(req);
    const nowIso = new Date().toISOString();

    if (body.action === 'markAllRead') {
      const { error } = await sb
        .from('super_admin_notifications')
        .update({ read_at: nowIso })
        .is('read_at', null);
      if (error && !isMissingTableError(error)) return sendError(res, 502, error.message);
      return sendJson(res, 200, { ok: true });
    }

    if (body.action === 'markRead') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!UUID_RE.test(id)) return sendError(res, 400, 'Valid notification id is required');
      const { error } = await sb
        .from('super_admin_notifications')
        .update({ read_at: nowIso })
        .eq('id', id);
      if (error && !isMissingTableError(error)) return sendError(res, 502, error.message);
      return sendJson(res, 200, { ok: true });
    }

    return sendError(res, 400, 'Unknown action');
  }

  // GET: flush any unsent signup emails created by DB triggers, then return inbox.
  await flushPendingSignupEmails(sb);

  const { data, error } = await sb
    .from('super_admin_notifications')
    .select(
      'id, kind, subject_user_id, subject_email, subject_name, subject_role, title, body, meta, email_sent_at, read_at, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    if (isMissingTableError(error)) {
      // Graceful fallback before migration 0013 is applied: surface recent signups from profiles.
      const { data: recentProfiles } = await sb
        .from('profiles')
        .select('id, email, display_name, role, joined_via, created_at')
        .order('created_at', { ascending: false })
        .limit(20);

      const fallback = (recentProfiles ?? [])
        .filter((p) => String(p.email ?? '').toLowerCase() !== 'sardoru@gmail.com')
        .map((p) => ({
          id: String(p.id),
          kind: 'user.signup',
          subject_user_id: String(p.id),
          subject_email: p.email ? String(p.email) : null,
          subject_name: p.display_name ? String(p.display_name) : null,
          subject_role: p.role ? String(p.role) : 'business',
          title: `New user signed up: ${String(p.email ?? p.display_name ?? 'Member')}`,
          body: `${String(p.display_name || p.email || 'New member')} joined as ${String(p.role ?? 'business')}.`,
          meta: { joined_via: p.joined_via ?? 'invite' },
          email_sent_at: null,
          read_at: String(p.created_at),
          created_at: String(p.created_at),
        }));

      res.setHeader('Cache-Control', 'private, no-store');
      return sendJson(res, 200, { notifications: fallback, unreadCount: 0, migrationPending: true });
    }
    return sendError(res, 502, error.message);
  }

  const notifications = data ?? [];
  const unreadCount = notifications.filter((n) => !n.read_at).length;

  res.setHeader('Cache-Control', 'private, no-store');
  return sendJson(res, 200, { notifications, unreadCount, migrationPending: false });
}
