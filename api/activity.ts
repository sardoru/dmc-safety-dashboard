import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getUser } from './_lib/auth.js';
import { methodNotAllowed, readBody, sendError, sendJson } from './_lib/http.js';
import { flushPendingSignupEmails } from './_lib/superAdminNotify.js';
import { getAdmin } from './_lib/supabaseAdmin.js';

/**
 * Authenticated user activity ingestion endpoint.
 *
 *   POST /api/activity
 *   { events: [{ sessionId, category, eventType, actionLabel, path, targetType, targetId, targetLabel, meta, occurredAt }] }
 *
 * Binds every row strictly to the verified JWT user (never trusts client-supplied
 * user_id, email, or role), strips sensitive keys from meta, and stores no IP
 * addresses (honoring the Platform Privacy Policy).
 */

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

const SENSITIVE_KEY_RE = /(pass(word|phrase)?|secret|token|cookie|authorization|api[_-]?key|credential|ssn)/i;

const MAX_BATCH = 50;

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function sanitizeMeta(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 24) break;
    if (SENSITIVE_KEY_RE.test(k)) continue;
    const key = k.slice(0, 64);
    if (v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
      out[key] = v;
      count++;
    } else if (typeof v === 'string') {
      out[key] = v.slice(0, 300);
      count++;
    } else if (Array.isArray(v)) {
      out[key] = v.slice(0, 12).map((item) =>
        typeof item === 'string'
          ? item.slice(0, 120)
          : typeof item === 'number' || typeof item === 'boolean'
            ? item
            : String(item).slice(0, 120),
      );
      count++;
    }
  }
  return out;
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /user_activity_logs/i.test(error.message ?? '')
  );
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['POST'])) return;

  const user = await getUser(req);
  if (!user) return sendError(res, 401, 'Not authenticated');

  const body = readBody<{ events?: unknown }>(req);
  if (!Array.isArray(body.events) || body.events.length === 0) {
    return sendError(res, 400, 'events array is required');
  }

  let sb;
  try {
    sb = getAdmin();
  } catch {
    return sendJson(res, 200, { ok: true, stored: 0 });
  }

  const { data: profile } = await sb
    .from('profiles')
    .select('display_name')
    .eq('id', user.id)
    .maybeSingle();

  const email = user.email ? user.email.trim().toLowerCase() : null;
  const userName =
    cleanText(profile?.display_name, 120) ||
    (email ? email.split('@')[0] : null) ||
    'Member';
  const ua = cleanText(
    typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    300,
  );

  const rows: Record<string, unknown>[] = [];
  for (const rawItem of body.events.slice(0, MAX_BATCH)) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
    const item = rawItem as Record<string, unknown>;
    const rawCat = typeof item.category === 'string' ? item.category.trim().toLowerCase() : 'click';
    const category = VALID_CATEGORIES.has(rawCat) ? rawCat : 'click';
    const eventType = cleanText(item.eventType, 80);
    const actionLabel = cleanText(item.actionLabel, 240);
    if (!eventType || !actionLabel) continue;

    // Preserve client timestamp only if within a reasonable skew window (±15 min).
    let createdAt: string | undefined;
    if (typeof item.occurredAt === 'string') {
      const parsed = Date.parse(item.occurredAt);
      if (Number.isFinite(parsed) && Math.abs(Date.now() - parsed) < 15 * 60_000) {
        createdAt = new Date(parsed).toISOString();
      }
    }

    rows.push({
      session_id: cleanText(item.sessionId, 64),
      user_id: user.id,
      user_email: email,
      user_role: user.role,
      user_name: userName,
      category,
      event_type: eventType,
      action_label: actionLabel,
      path: cleanText(item.path, 240),
      target_type: cleanText(item.targetType, 60),
      target_id: cleanText(item.targetId, 160),
      target_label: cleanText(item.targetLabel, 240),
      meta: sanitizeMeta(item.meta),
      user_agent: ua,
      ...(createdAt ? { created_at: createdAt } : {}),
    });
  }

  if (rows.length === 0) {
    return sendJson(res, 200, { ok: true, stored: 0 });
  }

  const { error } = await sb.from('user_activity_logs').insert(rows);
  if (error) {
    if (isMissingTableError(error)) {
      return sendJson(res, 200, { ok: true, stored: 0, migrationPending: true });
    }
    return sendError(res, 502, error.message);
  }

  // When a newly signed-up user starts a session, ensure any DB-trigger signup
  // alert for the Super Admin has its email dispatched.
  if (rows.some((r) => r.event_type === 'auth.session_started')) {
    await flushPendingSignupEmails(sb);
  }

  return sendJson(res, 200, { ok: true, stored: rows.length });
}
