import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  ACCURACY_FLAGS,
  applyAccuracyFlagToLocationNote,
  isAccuracyFlagReason,
  removeAccuracyFlagFromLocationNote,
} from '../_lib/accuracyFlag.js';
import { requireRole } from '../_lib/auth.js';
import { callerContext } from '../_lib/caller.js';
import { methodNotAllowed, readBody, sendError, sendJson } from '../_lib/http.js';
import { cleanText } from '../_lib/incidents.js';
import { getAdmin } from '../_lib/supabaseAdmin.js';

/**
 * Flag an incident with inaccurate/conflicting details or a wrong map address,
 * lowering its priority to P4 (Low) on the map and queue and recording the reason
 * chronologically on the timeline.
 *
 *   POST /api/reports/flag
 *     Flag:  { reportId, reason: 'wrong_map' | 'wrong_info' | 'conflicting_info', note? }
 *     Clear: { reportId, clear: true }   (officers & admins only)
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['POST'])) return;

  const guard = await requireRole(req, ['business', 'officer', 'admin']);
  if (!guard.ok) return sendError(res, guard.status, guard.error);

  const body = readBody<Record<string, unknown>>(req);
  const reportId = typeof body.reportId === 'string' ? body.reportId.trim() : '';
  if (!UUID_RE.test(reportId)) return sendError(res, 400, 'Valid reportId is required');

  const isStaff = guard.user.role === 'officer' || guard.user.role === 'admin';
  const clear = body.clear === true;

  if (clear) {
    if (!isStaff) return sendError(res, 403, 'Only officers and admins can clear an accuracy flag');
  } else if (!isAccuracyFlagReason(body.reason)) {
    return sendError(res, 400, 'Reason must be wrong_map, wrong_info, or conflicting_info');
  }

  let sb;
  try {
    sb = getAdmin();
  } catch (err) {
    return sendError(res, 503, err instanceof Error ? err.message : 'Supabase admin is not configured');
  }

  const { data: report, error: repErr } = await sb
    .from('reports')
    .select('id,visibility,reporter_id,priority,happening_now,location_note')
    .eq('id', reportId)
    .maybeSingle();

  if (repErr) return sendError(res, 502, repErr.message);
  if (!report) return sendError(res, 404, 'Report not found');

  const canAccess = isStaff || report.visibility === 'community' || report.reporter_id === guard.user.id;
  if (!canAccess) return sendError(res, 403, 'Not permitted to flag this report');

  const ctx = await callerContext(guard.user.id, guard.user.role);
  const authorName =
    ctx.persona === 'business'
      ? ctx.businessName || ctx.displayName || 'Downtown business'
      : ctx.displayName || 'Public Safety';

  if (clear) {
    const nextLocationNote = removeAccuracyFlagFromLocationNote(report.location_note);
    const { error: patchErr } = await sb
      .from('reports')
      .update({ location_note: nextLocationNote })
      .eq('id', reportId);
    if (patchErr) return sendError(res, 502, patchErr.message);

    const { data: inserted } = await sb
      .from('report_updates')
      .insert({
        report_id: reportId,
        author_id: guard.user.id,
        author_name: authorName,
        author_role: guard.user.role,
        kind: 'priority',
        body: 'Accuracy flag cleared — verified by Public Safety.',
        internal: false,
        meta: { accuracy_flag_cleared: true },
      })
      .select('id,report_id,author_id,author_name,author_role,kind,body,internal,meta,created_at')
      .single();

    return sendJson(res, 200, {
      update: inserted ?? null,
      priority: report.priority,
      happeningNow: Boolean(report.happening_now),
      locationNote: nextLocationNote,
      flag: null,
    });
  }

  const reason = body.reason as keyof typeof ACCURACY_FLAGS;
  const info = ACCURACY_FLAGS[reason];
  const note = cleanText(body.note, 220);
  const prevPriority = typeof report.priority === 'number' ? report.priority : 3;
  const nextPriority = 4;
  const nextLocationNote = applyAccuracyFlagToLocationNote(report.location_note, reason, note);

  const { error: patchErr } = await sb
    .from('reports')
    .update({
      priority: nextPriority,
      happening_now: false,
      location_note: nextLocationNote,
    })
    .eq('id', reportId);

  if (patchErr) return sendError(res, 502, patchErr.message);

  const summary =
    prevPriority < 4
      ? `Flagged as ${info.label} — priority lowered from P${prevPriority} to P4 (Low)`
      : `Flagged as ${info.label} — kept at P4 (Low) on map`;
  const updateBody = note ? `${summary}. ${note}` : summary;

  const { data: inserted, error: insErr } = await sb
    .from('report_updates')
    .insert({
      report_id: reportId,
      author_id: guard.user.id,
      author_name: authorName,
      author_role: guard.user.role,
      kind: 'priority',
      body: updateBody,
      internal: false,
      meta: {
        accuracy_flag: reason,
        accuracy_flag_label: info.label,
        previous_priority: prevPriority,
        new_priority: nextPriority,
        ...(note ? { note } : {}),
      },
    })
    .select('id,report_id,author_id,author_name,author_role,kind,body,internal,meta,created_at')
    .single();

  if (insErr) {
    // Report update succeeded even if timeline insert failed (e.g. legacy DB without report_updates).
    return sendJson(res, 200, {
      update: null,
      priority: nextPriority,
      happeningNow: false,
      locationNote: nextLocationNote,
      flag: info,
    });
  }

  return sendJson(res, 200, {
    update: {
      ...inserted,
      author_id: isStaff ? inserted.author_id : null,
    },
    priority: nextPriority,
    happeningNow: false,
    locationNote: nextLocationNote,
    flag: info,
  });
}
