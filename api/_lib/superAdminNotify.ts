import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPER_ADMIN_EMAIL } from './auth.js';
import { escapeHtml, sendEmail, type BrandedEmail } from './emails.js';

export type SuperAdminNotificationKind = 'user.signup' | 'waitlist.request' | 'legal.accepted';

export interface NotifySuperAdminInput {
  kind: SuperAdminNotificationKind;
  dedupeKey: string;
  subjectUserId?: string | null;
  subjectEmail?: string | null;
  subjectName?: string | null;
  subjectRole?: string | null;
  title: string;
  body: string;
  meta?: Record<string, unknown>;
}

const NAVY = '#1B2A4A';
const NAVY_DARK = '#111A33';
const GOLD = '#C5A55A';
const INK = '#1a1a1a';
const MUTED = '#6b7280';
const BG = '#f4f4f1';
const CARD = '#ffffff';
const BORDER = '#e5e5e0';

function siteOrigin(): string {
  return (process.env.SITE_URL?.trim() || 'https://www.901safety.com').replace(/\/$/, '');
}

export function buildSuperAdminEmail(input: NotifySuperAdminInput): BrandedEmail {
  const origin = siteOrigin();
  const auditUrl = `${origin}/audit`;
  const legalUrl = `${origin}/admin?tab=legal`;
  const accessUrl = `${origin}/admin?tab=access`;
  const primaryUrl =
    input.kind === 'legal.accepted' ? legalUrl : input.kind === 'waitlist.request' ? accessUrl : auditUrl;
  const primaryLabel =
    input.kind === 'legal.accepted'
      ? 'View Signed Legal Agreements'
      : input.kind === 'waitlist.request'
        ? 'Review Join Request'
        : 'Open Super Admin Audit Log';

  const badge =
    input.kind === 'legal.accepted'
      ? 'LEGAL AGREEMENT SIGNED'
      : input.kind === 'waitlist.request'
        ? 'NEW ACCESS REQUEST'
        : 'NEW USER SIGN-UP';

  const subjectPrefix =
    input.kind === 'legal.accepted'
      ? 'Legal agreement signed'
      : input.kind === 'waitlist.request'
        ? 'New join request'
        : 'New user signed up';

  const subjectTarget = input.subjectEmail || input.subjectName || 'New member';
  const subject = `[901 Safety] ${subjectPrefix}: ${subjectTarget}`;

  const details: [string, string][] = [];
  if (input.subjectName) details.push(['Name', input.subjectName]);
  if (input.subjectEmail) details.push(['Email', input.subjectEmail]);
  if (input.subjectRole) details.push(['Role', input.subjectRole]);
  const meta = input.meta ?? {};
  if (typeof meta.organization === 'string' && meta.organization) details.push(['Organization', meta.organization]);
  if (typeof meta.joined_via === 'string' && meta.joined_via) details.push(['Joined via', meta.joined_via]);
  if (typeof meta.code === 'string' && meta.code) details.push(['Access code', meta.code]);
  if (typeof meta.version === 'string' && meta.version) details.push(['Terms version', `v${meta.version}`]);
  if (typeof meta.note === 'string' && meta.note) details.push(['Note', meta.note]);
  details.push(['Timestamp', new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' }) + ' CT']);

  const rowsHtml = details
    .map(
      ([k, v]) => `<tr>
        <td style="padding:8px 12px;border-bottom:1px solid ${BORDER};font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;color:${MUTED};text-transform:uppercase;letter-spacing:0.06em;width:130px;vertical-align:top;">${escapeHtml(k)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid ${BORDER};font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;color:${INK};word-break:break-word;">${escapeHtml(v)}</td>
      </tr>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${BG};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.body)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};padding:28px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;">
        <tr>
          <td style="background:${NAVY};border-radius:16px 16px 0 0;padding:22px 26px;">
            <div style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${GOLD};font-size:11px;font-weight:700;letter-spacing:0.22em;">${escapeHtml(badge)}</div>
            <div style="margin-top:6px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#ffffff;font-size:19px;font-weight:700;">Core Downtown Memphis Safety</div>
          </td>
        </tr>
        <tr><td style="height:4px;background:${GOLD};font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr>
          <td style="background:${CARD};border-left:1px solid ${BORDER};border-right:1px solid ${BORDER};padding:26px;">
            <h1 style="margin:0 0 10px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK};font-size:20px;font-weight:700;">${escapeHtml(input.title)}</h1>
            <p style="margin:0 0 20px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#4b5563;font-size:14px;line-height:1.6;">${escapeHtml(input.body)}</p>

            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${BORDER};border-radius:10px;border-collapse:collapse;margin-bottom:24px;background:#fafaf7;">
              ${rowsHtml}
            </table>

            <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
              <tr>
                <td align="center">
                  <a href="${escapeHtml(primaryUrl)}" target="_blank"
                     style="display:inline-block;background:${NAVY};color:#ffffff;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:700;text-decoration:none;padding:13px 28px;border-radius:10px;">${escapeHtml(primaryLabel)}</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="background:${CARD};border:1px solid ${BORDER};border-top:none;border-radius:0 0 16px 16px;padding:16px 26px;">
            <p style="margin:0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${MUTED};font-size:11.5px;line-height:1.6;">
              Owner Super Admin alert sent exclusively to ${escapeHtml(SUPER_ADMIN_EMAIL)}.<br/>
              <a href="${escapeHtml(auditUrl)}" style="color:${NAVY_DARK};font-weight:600;">Audit Log</a> ·
              <a href="${escapeHtml(legalUrl)}" style="color:${NAVY_DARK};font-weight:600;">Legal Agreements</a>
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const textLines = [
    `${badge} — Core Downtown Memphis Safety Dashboard`,
    '',
    input.title,
    input.body,
    '',
    ...details.map(([k, v]) => `${k}: ${v}`),
    '',
    `${primaryLabel}: ${primaryUrl}`,
    `Owner Audit Log: ${auditUrl}`,
    `Legal Agreements: ${legalUrl}`,
  ];

  return { subject, html, text: textLines.join('\n') };
}

/**
 * Persists an owner-only notification row (deduplicated by `dedupeKey`) and
 * sends a branded email alert to `sardoru@gmail.com`. Best-effort: never throws.
 */
export async function notifySuperAdmin(
  admin: SupabaseClient,
  input: NotifySuperAdminInput,
): Promise<{ notified: boolean; emailed: boolean }> {
  const emailLower = (input.subjectEmail ?? '').trim().toLowerCase();
  if (emailLower === SUPER_ADMIN_EMAIL) {
    return { notified: false, emailed: false };
  }

  let alreadyEmailed = false;
  let rowId: string | null = null;

  try {
    const { data: existing } = await admin
      .from('super_admin_notifications')
      .select('id, email_sent_at')
      .eq('dedupe_key', input.dedupeKey)
      .maybeSingle();

    if (existing) {
      rowId = String(existing.id);
      alreadyEmailed = Boolean(existing.email_sent_at);
    } else {
      const { data: inserted } = await admin
        .from('super_admin_notifications')
        .insert({
          kind: input.kind,
          dedupe_key: input.dedupeKey,
          subject_user_id: input.subjectUserId ?? null,
          subject_email: emailLower || null,
          subject_name: input.subjectName ?? null,
          subject_role: input.subjectRole ?? null,
          title: input.title.slice(0, 240),
          body: input.body.slice(0, 600),
          meta: input.meta ?? {},
        })
        .select('id')
        .maybeSingle();
      if (inserted?.id) rowId = String(inserted.id);
    }
  } catch (err) {
    console.warn('[super-admin-notify] db write skipped:', err instanceof Error ? err.message : err);
  }

  let emailed = false;
  if (!alreadyEmailed && process.env.RESEND_API_KEY) {
    try {
      const mail = buildSuperAdminEmail(input);
      await sendEmail(SUPER_ADMIN_EMAIL, mail, { idempotencyKey: `owner-${input.dedupeKey}` });
      emailed = true;
      if (rowId) {
        await admin
          .from('super_admin_notifications')
          .update({ email_sent_at: new Date().toISOString() })
          .eq('id', rowId);
      }
    } catch (err) {
      console.warn('[super-admin-notify] email send failed:', err instanceof Error ? err.message : err);
    }
  }

  return { notified: true, emailed };
}

/**
 * Dispatches owner emails for any DB-trigger-created signup notifications whose
 * `email_sent_at` is still null (e.g., signups that bypassed `/api/join`).
 */
export async function flushPendingSignupEmails(admin: SupabaseClient): Promise<number> {
  if (!process.env.RESEND_API_KEY) return 0;
  try {
    const { data: pending, error } = await admin
      .from('super_admin_notifications')
      .select('id, kind, dedupe_key, subject_user_id, subject_email, subject_name, subject_role, title, body, meta')
      .is('email_sent_at', null)
      .order('created_at', { ascending: false })
      .limit(10);

    if (error || !pending || pending.length === 0) return 0;

    let sent = 0;
    for (const row of pending) {
      const emailLower = String(row.subject_email ?? '').toLowerCase();
      if (emailLower === SUPER_ADMIN_EMAIL) continue;
      const dedupeKey = String(row.dedupe_key || row.id);
      try {
        const mail = buildSuperAdminEmail({
          kind: (row.kind as SuperAdminNotificationKind) || 'user.signup',
          dedupeKey,
          subjectUserId: row.subject_user_id ? String(row.subject_user_id) : null,
          subjectEmail: emailLower || null,
          subjectName: row.subject_name ? String(row.subject_name) : null,
          subjectRole: row.subject_role ? String(row.subject_role) : null,
          title: String(row.title ?? 'New user signed up'),
          body: String(row.body ?? ''),
          meta: (row.meta as Record<string, unknown>) ?? {},
        });
        await sendEmail(SUPER_ADMIN_EMAIL, mail, { idempotencyKey: `owner-${dedupeKey}` });
        await admin
          .from('super_admin_notifications')
          .update({ email_sent_at: new Date().toISOString() })
          .eq('id', row.id);
        sent++;
      } catch (err) {
        console.warn('[super-admin-notify] pending email send failed:', err instanceof Error ? err.message : err);
      }
    }
    return sent;
  } catch {
    return 0;
  }
}
