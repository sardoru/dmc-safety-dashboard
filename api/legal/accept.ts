import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getUser } from '../_lib/auth.js';
import { methodNotAllowed, readBody, sendError, sendJson } from '../_lib/http.js';
import { audit } from '../_lib/membership.js';
import { flushPendingSignupEmails, notifySuperAdmin } from '../_lib/superAdminNotify.js';
import { getAdmin } from '../_lib/supabaseAdmin.js';

/**
 * Authenticated endpoint recording a member's affirmative acceptance of the
 * Platform Legal Framework, Terms of Service, Privacy Policy, Disclaimer, and
 * Indemnification — storing both the acceptance ledger row and the exact
 * agreement version text/SHA-256 snapshot for the Administrative Portal.
 *
 *   POST /api/legal/accept
 *   { version, effectiveDate, title, acknowledgments, agreementSnapshot }
 *   → { ok: true, terms_version, terms_accepted_at, agreement_sha256 }
 */

function cleanText(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function isMissingColumnOrTable(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42703' ||
    err.code === '42P01' ||
    err.code === 'PGRST204' ||
    err.code === 'PGRST205' ||
    /legal_agreement_versions|acknowledgments|agreement_sha256|display_name|user_role/i.test(err.message ?? '')
  );
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['POST'])) return;

  const user = await getUser(req);
  if (!user) return sendError(res, 401, 'Not authenticated');

  const body = readBody<{
    version?: unknown;
    effectiveDate?: unknown;
    title?: unknown;
    acknowledgments?: unknown;
    agreementSnapshot?: unknown;
  }>(req);

  const version = cleanText(body.version, 64);
  if (!version) return sendError(res, 400, 'Valid terms version is required');

  const effectiveDate = cleanText(body.effectiveDate, 80) || version;
  const title = cleanText(body.title, 200) || 'Platform Legal Framework, Terms of Service & Privacy Policy';
  const acknowledgments = Array.isArray(body.acknowledgments)
    ? body.acknowledgments
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim().slice(0, 120))
        .slice(0, 10)
    : ['emergency_non_affiliation_scanner', 'terms_privacy_indemnification_continual_use'];

  const snapshot =
    body.agreementSnapshot && typeof body.agreementSnapshot === 'object'
      ? body.agreementSnapshot
      : { version, effectiveDate, title };

  const sha256 = crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  const acceptedAt = new Date().toISOString();
  const ua = cleanText(typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '', 300) || null;

  let sb;
  try {
    sb = getAdmin();
  } catch (err) {
    return sendError(res, 503, err instanceof Error ? err.message : 'Supabase admin is not configured');
  }

  const { data: profile } = await sb
    .from('profiles')
    .select('display_name, email, role')
    .eq('id', user.id)
    .maybeSingle();

  const email = (user.email ?? profile?.email ?? '').trim().toLowerCase() || null;
  const displayName =
    cleanText(profile?.display_name, 120) ||
    (email ? email.split('@')[0] : '') ||
    'Member';

  // 1. Archive the exact verbatim Terms of Service version (immutable once stored).
  const { error: verErr } = await sb.from('legal_agreement_versions').upsert(
    {
      version,
      effective_date: effectiveDate,
      title,
      content_sha256: sha256,
      agreement_json: snapshot,
    },
    { onConflict: 'version', ignoreDuplicates: true },
  );
  if (verErr && !isMissingColumnOrTable(verErr)) {
    console.warn('[legal/accept] version archive warning:', verErr.message);
  }

  // 2. Update the member's profile with their current accepted version.
  const { error: profErr } = await sb
    .from('profiles')
    .update({ terms_version: version, terms_accepted_at: acceptedAt })
    .eq('id', user.id);
  if (profErr && !isMissingColumnOrTable(profErr)) {
    return sendError(res, 502, profErr.message);
  }

  // 3. Append the immutable signed acceptance record (no IP addresses stored).
  const fullRow = {
    user_id: user.id,
    email,
    display_name: displayName,
    user_role: user.role,
    terms_version: version,
    accepted_at: acceptedAt,
    acknowledgments,
    agreement_sha256: sha256,
    user_agent: ua,
  };
  let { error: accErr } = await sb.from('legal_acceptances').insert(fullRow);
  if (accErr && isMissingColumnOrTable(accErr)) {
    // Graceful fallback if deployed before migration 0013 columns exist.
    const fallback = await sb.from('legal_acceptances').insert({
      user_id: user.id,
      email,
      terms_version: version,
      accepted_at: acceptedAt,
      user_agent: ua,
    });
    accErr = fallback.error;
  }
  if (accErr && !isMissingColumnOrTable(accErr)) {
    return sendError(res, 502, accErr.message);
  }

  // 4. Write administrative audit trail + notify Super Admin (in-dashboard + email).
  await audit(sb, user, 'legal.accepted', email ?? user.id, {
    version,
    role: user.role,
    sha256: sha256.slice(0, 16),
  });

  await notifySuperAdmin(sb, {
    kind: 'legal.accepted',
    dedupeKey: `legal:${user.id}:${version}`,
    subjectUserId: user.id,
    subjectEmail: email,
    subjectName: displayName,
    subjectRole: user.role,
    title: `Terms accepted: ${displayName} (${email ?? user.role})`,
    body: `${displayName} (${email ?? 'member'}) accepted Legal Terms & Privacy Policy v${version} as ${user.role}.`,
    meta: { version, role: user.role, sha256: sha256.slice(0, 16), acknowledgments },
  });

  await flushPendingSignupEmails(sb);

  return sendJson(res, 200, {
    ok: true,
    terms_version: version,
    terms_accepted_at: acceptedAt,
    agreement_sha256: sha256,
  });
}
