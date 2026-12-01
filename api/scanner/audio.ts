import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireRole } from '../_lib/auth.js';
import { methodNotAllowed, sendError, sendJson } from '../_lib/http.js';
import { SCANNER_AUDIO_BUCKET } from '../_lib/scanner.js';
import { getAdmin } from '../_lib/supabaseAdmin.js';

/**
 * Signed audio clips for police-scanner-logged incident reports.
 *
 *   GET /api/scanner/audio?reportId=<uuid>
 *     → { clips: [{ id, url, createdAt, channel, durationSeconds, transcript? }] }
 *
 * Clips are stored in the private Supabase Storage bucket `scanner-audio` under
 * `<reportId>/<timestamp>.mp3` and referenced by `report_updates.meta.audio_path`.
 * Officers and admins can read clips for any report; member businesses can read
 * clips only for community-visible reports (and never receive raw transcripts).
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNED_URL_TTL_SEC = 900; // 15 minutes

interface UpdateMeta {
  audio_path?: unknown;
  audio_duration_seconds?: unknown;
  channel?: unknown;
  transcript?: unknown;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['GET'])) return;

  const guard = await requireRole(req, ['business', 'officer', 'admin']);
  if (!guard.ok) return sendError(res, guard.status, guard.error);

  const rawId = Array.isArray(req.query.reportId) ? req.query.reportId[0] : req.query.reportId;
  const reportId = typeof rawId === 'string' ? rawId.trim() : '';
  if (!UUID_RE.test(reportId)) return sendError(res, 400, 'Valid reportId is required');

  let sb;
  try {
    sb = getAdmin();
  } catch (err) {
    return sendError(res, 503, err instanceof Error ? err.message : 'Supabase admin is not configured');
  }

  const { data: report, error: repErr } = await sb
    .from('reports')
    .select('id,visibility,reporter_id')
    .eq('id', reportId)
    .maybeSingle();

  if (repErr) return sendError(res, 502, repErr.message);
  if (!report) return sendError(res, 404, 'Report not found');

  const isStaff = guard.user.role === 'officer' || guard.user.role === 'admin';
  const canRead = isStaff || report.visibility === 'community' || report.reporter_id === guard.user.id;
  if (!canRead) return sendError(res, 403, 'Not permitted to access audio for this report');

  const { data: updates, error: updErr } = await sb
    .from('report_updates')
    .select('id,created_at,meta')
    .eq('report_id', reportId)
    .order('created_at', { ascending: true })
    .limit(20);

  if (updErr) return sendError(res, 502, updErr.message);

  const rawClips: {
    id: string;
    path: string;
    createdAt: string;
    channel: string;
    durationSeconds?: number;
    transcript?: string;
  }[] = [];

  for (const u of updates ?? []) {
    const meta = (u.meta && typeof u.meta === 'object' ? u.meta : {}) as UpdateMeta;
    const path = typeof meta.audio_path === 'string' ? meta.audio_path.trim() : '';
    if (!path || !path.startsWith(`${reportId}/`) || path.includes('..')) continue;
    rawClips.push({
      id: String(u.id),
      path,
      createdAt: String(u.created_at),
      channel: typeof meta.channel === 'string' && meta.channel.trim() ? meta.channel.trim() : 'MPD Police Scanner',
      durationSeconds:
        typeof meta.audio_duration_seconds === 'number' && Number.isFinite(meta.audio_duration_seconds)
          ? meta.audio_duration_seconds
          : undefined,
      transcript: isStaff && typeof meta.transcript === 'string' ? meta.transcript : undefined,
    });
  }

  if (!rawClips.length) {
    res.setHeader('Cache-Control', 'private, max-age=30');
    return sendJson(res, 200, { clips: [] });
  }

  const signed = await Promise.all(
    rawClips.map(async (c) => {
      const { data, error } = await sb.storage.from(SCANNER_AUDIO_BUCKET).createSignedUrl(c.path, SIGNED_URL_TTL_SEC);
      if (error || !data?.signedUrl) return null;
      return {
        id: c.id,
        url: data.signedUrl,
        createdAt: c.createdAt,
        channel: c.channel,
        durationSeconds: c.durationSeconds,
        transcript: c.transcript,
      };
    }),
  );

  res.setHeader('Cache-Control', 'private, no-store');
  return sendJson(res, 200, { clips: signed.filter(Boolean) });
}
