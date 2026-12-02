import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireRole } from '../_lib/auth.js';
import { callerContext } from '../_lib/caller.js';
import {
  formatSubjectSummary,
  formatVehicleSummary,
  mergeSubjectsChronologically,
  mergeVehiclesChronologically,
  sanitizeClientSubject,
  sanitizeClientVehicle,
} from '../_lib/followups.js';
import { methodNotAllowed, readBody, sendError, sendJson } from '../_lib/http.js';
import { cleanText } from '../_lib/incidents.js';
import { getAdmin } from '../_lib/supabaseAdmin.js';

/**
 * Chronological follow-up updates on an existing incident report.
 *
 *   GET  /api/reports/followup?reportId=<uuid>
 *     Returns the chronological (oldest → newest) timeline of updates for a report
 *     the caller is permitted to read (non-internal only for member businesses;
 *     transcripts and private metadata stay officer-only).
 *
 *   POST /api/reports/followup
 *     { reportId, note?, subject?, vehicle?, locationNote?, weaponsSeen?, injuries?, internal? }
 *     Appends a chronological follow-up entry to `report_updates` AND merges new
 *     suspect appearance / vehicle details / escalation flags onto `public.reports`
 *     so every map and dashboard view updates in real time.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeUpdateMetaForMember(meta: unknown): Record<string, unknown> {
  if (!meta || typeof meta !== 'object') return {};
  const src = meta as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of ['subject', 'subjects', 'vehicle', 'vehicles', 'location_note', 'weapons_seen', 'injuries', 'channel', 'source', 'accuracy_flag', 'accuracy_flag_label', 'accuracy_flag_cleared']) {
    if (src[key] !== undefined) out[key] = src[key];
  }
  return out;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['GET', 'POST'])) return;

  const guard = await requireRole(req, ['business', 'officer', 'admin']);
  if (!guard.ok) return sendError(res, guard.status, guard.error);

  let sb;
  try {
    sb = getAdmin();
  } catch (err) {
    return sendError(res, 503, err instanceof Error ? err.message : 'Supabase admin is not configured');
  }

  const isStaff = guard.user.role === 'officer' || guard.user.role === 'admin';

  if (req.method === 'GET') {
    const rawId = Array.isArray(req.query.reportId) ? req.query.reportId[0] : req.query.reportId;
    const reportId = typeof rawId === 'string' ? rawId.trim() : '';
    if (!UUID_RE.test(reportId)) return sendError(res, 400, 'Valid reportId is required');

    const { data: report, error: repErr } = await sb
      .from('reports')
      .select('id,visibility,reporter_id')
      .eq('id', reportId)
      .maybeSingle();

    if (repErr) return sendError(res, 502, repErr.message);
    if (!report) return sendError(res, 404, 'Report not found');

    const canRead = isStaff || report.visibility === 'community' || report.reporter_id === guard.user.id;
    if (!canRead) return sendError(res, 403, 'Not permitted to view updates for this report');

    let query = sb
      .from('report_updates')
      .select('id,report_id,author_id,author_name,author_role,kind,body,internal,meta,created_at')
      .eq('report_id', reportId)
      .order('created_at', { ascending: true })
      .limit(100);

    if (!isStaff) query = query.eq('internal', false);

    const { data: rows, error: updErr } = await query;
    if (updErr) return sendError(res, 502, updErr.message);

    const updates = (rows ?? []).map((row) => ({
      ...row,
      author_id: isStaff ? row.author_id : null,
      meta: isStaff ? (row.meta ?? {}) : sanitizeUpdateMetaForMember(row.meta),
    }));

    res.setHeader('Cache-Control', 'private, no-store');
    return sendJson(res, 200, { updates });
  }

  const body = readBody<Record<string, unknown>>(req);
  const reportId = typeof body.reportId === 'string' ? body.reportId.trim() : '';
  if (!UUID_RE.test(reportId)) return sendError(res, 400, 'Valid reportId is required');

  const note = cleanText(body.note, 1000);
  const locationNote = cleanText(body.locationNote, 200);
  const subject = sanitizeClientSubject(body.subject, 'fu-s');
  const vehicle = sanitizeClientVehicle(body.vehicle, 'fu-v');
  const weaponsSeen = body.weaponsSeen === true;
  const injuries = body.injuries === true;
  const internal = isStaff && body.internal === true;

  if (!note && !subject && !vehicle && !locationNote && !weaponsSeen && !injuries) {
    return sendError(res, 400, 'Provide a note, suspect details, vehicle details, or updated location');
  }

  const { data: report, error: repErr } = await sb
    .from('reports')
    .select('id,visibility,reporter_id,priority,subjects,vehicles,weapons_seen,injuries')
    .eq('id', reportId)
    .maybeSingle();

  if (repErr) return sendError(res, 502, repErr.message);
  if (!report) return sendError(res, 404, 'Report not found');

  const canContribute = isStaff || report.visibility === 'community' || report.reporter_id === guard.user.id;
  if (!canContribute) return sendError(res, 403, 'Not permitted to add follow-up information to this report');

  const ctx = await callerContext(guard.user.id, guard.user.role);
  const authorName =
    ctx.persona === 'business'
      ? ctx.businessName || ctx.displayName || 'Downtown business'
      : ctx.displayName || 'Public Safety';

  // 1. Merge structured follow-up fields onto the incident report (unless internal-only).
  const mergedSubjects = subject && !internal ? mergeSubjectsChronologically(report.subjects, [subject]) : report.subjects;
  const mergedVehicles = vehicle && !internal ? mergeVehiclesChronologically(report.vehicles, [vehicle]) : report.vehicles;

  const reportPatch: Record<string, unknown> = {};
  if (!internal) {
    if (subject) reportPatch.subjects = mergedSubjects;
    if (vehicle) reportPatch.vehicles = mergedVehicles;
    if (weaponsSeen && !report.weapons_seen) reportPatch.weapons_seen = true;
    if (injuries && !report.injuries) reportPatch.injuries = true;
    if ((weaponsSeen || injuries) && (typeof report.priority !== 'number' || report.priority > 1)) {
      reportPatch.priority = 1;
    }
  }

  if (Object.keys(reportPatch).length) {
    const { error: patchErr } = await sb.from('reports').update(reportPatch).eq('id', reportId);
    if (patchErr) return sendError(res, 502, patchErr.message);
  }

  // 2. Append chronological entry to `report_updates`.
  const summaryParts: string[] = [];
  if (note) summaryParts.push(note);
  if (locationNote) summaryParts.push(`Updated location: ${locationNote}`);
  if (subject) {
    const line = formatSubjectSummary(subject);
    if (line) summaryParts.push(`Suspect details: ${line}`);
  }
  if (vehicle) {
    const line = formatVehicleSummary(vehicle);
    if (line) summaryParts.push(`Vehicle details: ${line}`);
  }
  if (weaponsSeen) summaryParts.push('Weapon reported');
  if (injuries) summaryParts.push('Injuries reported');

  const kind = subject || vehicle || locationNote || weaponsSeen || injuries ? 'sighting' : 'note';
  const meta: Record<string, unknown> = {};
  if (subject) meta.subject = subject;
  if (vehicle) meta.vehicle = vehicle;
  if (locationNote) meta.location_note = locationNote;
  if (weaponsSeen) meta.weapons_seen = true;
  if (injuries) meta.injuries = true;

  const { data: inserted, error: insErr } = await sb
    .from('report_updates')
    .insert({
      report_id: reportId,
      author_id: guard.user.id,
      author_name: authorName,
      author_role: guard.user.role,
      kind,
      body: summaryParts.join(' · '),
      internal,
      meta,
    })
    .select('id,report_id,author_id,author_name,author_role,kind,body,internal,meta,created_at')
    .single();

  if (insErr || !inserted) return sendError(res, 502, insErr?.message || 'Could not save follow-up update');

  return sendJson(res, 200, {
    update: {
      ...inserted,
      author_id: isStaff ? inserted.author_id : null,
      meta: isStaff ? (inserted.meta ?? {}) : sanitizeUpdateMetaForMember(inserted.meta),
    },
    subjects: mergedSubjects,
    vehicles: mergedVehicles,
    weaponsSeen: Boolean(report.weapons_seen || (weaponsSeen && !internal)),
    injuries: Boolean(report.injuries || (injuries && !internal)),
    priority: (reportPatch.priority as number | undefined) ?? report.priority,
  });
}
