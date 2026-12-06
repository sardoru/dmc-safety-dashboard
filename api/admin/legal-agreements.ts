import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireRole } from '../_lib/auth.js';
import { methodNotAllowed, sendError, sendJson } from '../_lib/http.js';
import { getAdmin } from '../_lib/supabaseAdmin.js';

/**
 * Administrative Portal — Stored Legal Agreements & Signed Acceptances Ledger.
 *
 *   GET /api/admin/legal-agreements
 *     Query params:
 *       search  — filter acceptances & pending members by email, name, role, or version
 *       version — filter acceptances by specific terms_version
 *       format  — json (default) | csv
 *
 * Returns:
 *   {
 *     acceptances: [...],     // every signed legal agreement record (newest first)
 *     versions: [...],        // immutable archived Terms of Service snapshots + SHA-256
 *     pendingMembers: [...],  // members who have not yet accepted the latest version
 *     summary: { totalMembers, acceptedCurrent, pendingCount, totalRecords, currentVersion }
 *   }
 */

const CURRENT_TERMS_VERSION = '2026-12-05';

interface ProfileMini {
  id: string;
  email: string | null;
  display_name: string | null;
  role: string | null;
  terms_version?: string | null;
  terms_accepted_at?: string | null;
  created_at?: string | null;
}

interface AcceptanceRecord {
  id: string;
  user_id: string;
  email: string | null;
  display_name: string;
  user_role: string | null;
  terms_version: string;
  accepted_at: string;
  acknowledgments: string[];
  agreement_sha256: string | null;
  user_agent: string | null;
}

function firstParam(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v ?? '').trim();
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function acceptancesToCsv(rows: AcceptanceRecord[]): string {
  const header = [
    'accepted_at',
    'display_name',
    'email',
    'role',
    'terms_version',
    'agreement_sha256',
    'acknowledgments',
    'user_agent',
    'record_id',
  ];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.accepted_at,
        r.display_name,
        r.email ?? '',
        r.user_role ?? '',
        r.terms_version,
        r.agreement_sha256 ?? '',
        r.acknowledgments.join('; '),
        r.user_agent ?? '',
        r.id,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

function isMissingSchema(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42703' ||
    err.code === '42P01' ||
    err.code === 'PGRST204' ||
    err.code === 'PGRST205' ||
    /legal_acceptances|legal_agreement_versions|acknowledgments|agreement_sha256|terms_version/i.test(err.message ?? '')
  );
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['GET'])) return;

  const guard = await requireRole(req, ['admin']);
  if (!guard.ok) return sendError(res, guard.status, guard.error);

  let sb;
  try {
    sb = getAdmin();
  } catch (err) {
    return sendError(res, 503, err instanceof Error ? err.message : 'Supabase admin is not configured');
  }

  const search = firstParam(req.query.search).toLowerCase();
  const versionFilter = firstParam(req.query.version);
  const format = firstParam(req.query.format).toLowerCase();

  // 1. Load member profiles to enrich records & identify pending members.
  let profiles: ProfileMini[] = [];
  const profRes = await sb
    .from('profiles')
    .select('id, email, display_name, role, terms_version, terms_accepted_at, created_at')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (!profRes.error) {
    profiles = (profRes.data ?? []) as ProfileMini[];
  } else if (isMissingSchema(profRes.error)) {
    const basic = await sb
      .from('profiles')
      .select('id, email, display_name, role, created_at')
      .order('created_at', { ascending: false })
      .limit(1000);
    profiles = (basic.data ?? []) as ProfileMini[];
  }
  const profileById = new Map<string, ProfileMini>();
  for (const p of profiles) profileById.set(p.id, p);

  // 2. Load signed legal acceptance records.
  let rawAcceptances: Record<string, unknown>[] = [];
  let migrationPending = false;
  const fullAcc = await sb
    .from('legal_acceptances')
    .select('id, user_id, email, display_name, user_role, terms_version, accepted_at, acknowledgments, agreement_sha256, user_agent')
    .order('accepted_at', { ascending: false })
    .limit(1000);

  if (!fullAcc.error) {
    rawAcceptances = (fullAcc.data ?? []) as Record<string, unknown>[];
  } else if (isMissingSchema(fullAcc.error)) {
    migrationPending = true;
    const baseAcc = await sb
      .from('legal_acceptances')
      .select('id, user_id, email, terms_version, accepted_at, user_agent')
      .order('accepted_at', { ascending: false })
      .limit(1000);
    if (!baseAcc.error) {
      rawAcceptances = (baseAcc.data ?? []) as Record<string, unknown>[];
    }
  } else {
    return sendError(res, 502, fullAcc.error.message);
  }

  const acceptances: AcceptanceRecord[] = rawAcceptances.map((r) => {
    const uid = String(r.user_id ?? '');
    const prof = profileById.get(uid);
    const email = (typeof r.email === 'string' && r.email) || prof?.email || null;
    const displayName =
      (typeof r.display_name === 'string' && r.display_name.trim()) ||
      (prof?.display_name && prof.display_name.trim()) ||
      (email ? email.split('@')[0] : 'Member');
    const role = (typeof r.user_role === 'string' && r.user_role) || prof?.role || null;
    const acks = Array.isArray(r.acknowledgments)
      ? r.acknowledgments.filter((x): x is string => typeof x === 'string')
      : ['emergency_non_affiliation_scanner', 'terms_privacy_indemnification_continual_use'];

    return {
      id: String(r.id),
      user_id: uid,
      email,
      display_name: displayName,
      user_role: role,
      terms_version: String(r.terms_version ?? CURRENT_TERMS_VERSION),
      accepted_at: String(r.accepted_at ?? ''),
      acknowledgments: acks,
      agreement_sha256: typeof r.agreement_sha256 === 'string' ? r.agreement_sha256 : null,
      user_agent: typeof r.user_agent === 'string' ? r.user_agent : null,
    };
  });

  // 3. Load archived Terms of Service versions.
  let versions: Record<string, unknown>[] = [];
  const verRes = await sb
    .from('legal_agreement_versions')
    .select('version, effective_date, title, content_sha256, agreement_json, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (!verRes.error) {
    versions = (verRes.data ?? []) as Record<string, unknown>[];
  } else if (isMissingSchema(verRes.error)) {
    migrationPending = true;
  }

  // 4. Identify members who have not yet accepted CURRENT_TERMS_VERSION.
  const acceptedCurrentIds = new Set<string>();
  for (const a of acceptances) {
    if (a.terms_version === CURRENT_TERMS_VERSION) acceptedCurrentIds.add(a.user_id);
  }
  for (const p of profiles) {
    if (p.terms_version === CURRENT_TERMS_VERSION) acceptedCurrentIds.add(p.id);
  }

  const pendingMembers = profiles
    .filter((p) => !acceptedCurrentIds.has(p.id))
    .map((p) => ({
      id: p.id,
      email: p.email,
      display_name: p.display_name || (p.email ? p.email.split('@')[0] : 'Member'),
      role: p.role,
      last_terms_version: p.terms_version ?? null,
      created_at: p.created_at ?? null,
    }));

  const filteredAcceptances = acceptances.filter((a) => {
    if (versionFilter && versionFilter !== 'all' && a.terms_version !== versionFilter) return false;
    if (search) {
      const hay = [a.display_name, a.email, a.user_role, a.terms_version, a.agreement_sha256]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const filteredPending = pendingMembers.filter((m) => {
    if (!search) return true;
    const hay = [m.display_name, m.email, m.role].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(search);
  });

  if (format === 'csv') {
    const csv = acceptancesToCsv(filteredAcceptances);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="dmc-legal-agreements-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(200).send(csv);
    return;
  }

  res.setHeader('Cache-Control', 'private, no-store');
  return sendJson(res, 200, {
    acceptances: filteredAcceptances,
    versions,
    pendingMembers: filteredPending,
    summary: {
      totalMembers: profiles.length,
      acceptedCurrent: acceptedCurrentIds.size,
      pendingCount: pendingMembers.length,
      totalRecords: acceptances.length,
      currentVersion: CURRENT_TERMS_VERSION,
    },
    migrationPending,
  });
}
