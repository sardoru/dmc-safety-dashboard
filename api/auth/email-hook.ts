import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'node:crypto';
import type { Role } from '../_lib/auth.js';
import { brandedAuthEmail, sendEmail } from '../_lib/emails.js';
import { invitationEmail } from '../_lib/invitations.js';
import { sendError, sendJson } from '../_lib/http.js';
import { roleOf } from '../_lib/membership.js';
import { notifySuperAdmin } from '../_lib/superAdminNotify.js';
import { getAdmin } from '../_lib/supabaseAdmin.js';

// Supabase delivers the raw request body; we must verify the signature over the
// exact bytes, so readRawBody() consumes the stream before touching req.body.

interface EmailHookPayload {
  user: { id?: string; email: string };
  email_data: {
    token_hash: string;
    redirect_to?: string;
    email_action_type: string;
    site_url?: string;
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendError(res, 405, 'Method not allowed');
  }

  // Fail closed: without a configured secret anyone could make us send branded
  // sign-in emails that point wherever they like.
  const secret = process.env.SEND_EMAIL_HOOK_SECRET?.trim();
  if (!secret) return sendError(res, 503, 'Email hook is not configured');

  const raw = await readRawBody(req);
  if (!verifyStandardWebhook(raw, req.headers, secret)) {
    return sendError(res, 401, 'Invalid webhook signature');
  }

  let payload: EmailHookPayload;
  try {
    payload = JSON.parse(raw) as EmailHookPayload;
  } catch {
    return sendError(res, 400, 'Invalid JSON payload');
  }

  const email = payload.user?.email;
  const data = payload.email_data;
  if (!email || !data?.token_hash) {
    return sendError(res, 400, 'Missing user email or token');
  }

  const configuredSiteUrl = parseConfiguredSiteUrl();
  const safeSite = configuredSiteUrl
    ? configuredSiteUrl.origin
    : sanitizeOrigin(data.site_url, configuredSiteUrl);
  const fallback = safeSite ? `${safeSite}/auth/callback` : '/auth/callback';
  const base = sanitizeRedirect(data.redirect_to, fallback);
  const url = buildActionUrl(base, data.token_hash, data.email_action_type);

  // Invitations Supabase sends itself (e.g. "Invite user" in its dashboard) get
  // the same role-specific email as ours; everything else is a sign-in email.
  const email_built =
    data.email_action_type === 'invite'
      ? invitationEmail({ role: await invitedRole(payload.user), source: 'admin', account: 'new', email, url })
      : buildEmail(data.email_action_type, email, url);

  try {
    await sendEmail(email, email_built);
  } catch (err) {
    return sendError(res, 500, err instanceof Error ? err.message : 'Email send failed');
  }

  // Notify Super Admin on genuine new user signups (best-effort; never blocks auth flow).
  if (data.email_action_type === 'signup') {
    try {
      const admin = getAdmin();
      const role = await invitedRole(payload.user);
      const dedupeKey = payload.user?.id ? `signup:${payload.user.id}` : `signup-email:${email.toLowerCase()}`;
      await notifySuperAdmin(admin, {
        kind: 'user.signup',
        dedupeKey,
        subjectUserId: payload.user?.id ?? null,
        subjectEmail: email.toLowerCase(),
        subjectRole: role,
        title: `New user signed up: ${email.toLowerCase()}`,
        body: `${email.toLowerCase()} created a new account (${role}).`,
        meta: { joined_via: 'signup', role },
      });
    } catch {
      /* non-fatal */
    }
  }

  // 200 with empty body tells Supabase the email was handled.
  return sendJson(res, 200, {});
}

function buildEmail(actionType: string, email: string, url: string) {
  switch (actionType) {
    case 'recovery':
      return brandedAuthEmail({
        subject: 'Reset access to Core Downtown Memphis Safety Dashboard',
        heading: 'Reset your access',
        preview: 'Securely reset access to the Core Downtown Memphis Safety Dashboard.',
        intro: 'Use the button below to reset access to your Core Downtown Memphis Safety Dashboard account.',
        buttonLabel: 'Reset access',
        url,
      });
    case 'email_change':
      return brandedAuthEmail({
        subject: 'Confirm your new email · Core Downtown Memphis Safety',
        heading: 'Confirm your email change',
        preview: 'Confirm your new email for the Core Downtown Memphis Safety Dashboard.',
        intro: 'Confirm this address to finish updating the email on your Core Downtown Memphis Safety account.',
        buttonLabel: 'Confirm email',
        url,
      });
    case 'signup':
    case 'magiclink':
    case 'email':
    default:
      return brandedAuthEmail({
        subject: 'Your Core Downtown Memphis Safety sign-in link',
        heading: 'Sign in to Core Downtown Memphis Safety',
        preview: 'Your secure sign-in link for the Core Downtown Memphis Safety Dashboard.',
        intro:
          'Tap the button below to securely sign in to the Core Downtown Memphis Safety Dashboard. No password required.',
        buttonLabel: 'Sign in',
        url,
        footnote: `This link signs you in as ${email}.`,
      });
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The role a Supabase-sent invitation carries. By the time the hook runs,
 * Supabase has usually created the user and the sign-up trigger has claimed the
 * invite and written profiles.role — so that comes first (by the user's id, the
 * profile's key; by the lower-cased address without one). If the profile isn't
 * visible yet, the open invite; then member business, which is also the answer
 * when a lookup fails (the email must still go out).
 */
async function invitedRole(user: { id?: string; email: string }): Promise<Role> {
  try {
    const admin = getAdmin();
    const email = user.email.toLowerCase();
    const profiles = admin.from('profiles').select('role');
    const { data: profile, error } = await (user.id && UUID.test(user.id)
      ? profiles.eq('id', user.id)
      : profiles.eq('email', email)
    ).maybeSingle();
    if (!error && profile) return roleOf(profile.role);
    const { data: invites } = await admin
      .from('officer_invites')
      .select('role')
      .eq('email', email)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1);
    return roleOf(invites?.[0]?.role);
  } catch {
    return 'business';
  }
}

const APPROVED_REDIRECT_HOSTS = [
  '901safety.com',
  'www.901safety.com',
  'memphisdowntown.com',
  'www.memphisdowntown.com',
];

function parseConfiguredSiteUrl(): URL | null {
  const raw = process.env.SITE_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function allowedRedirectHosts(siteUrl: URL | null): Set<string> {
  const hosts = new Set<string>(APPROVED_REDIRECT_HOSTS);
  if (siteUrl) {
    hosts.add(siteUrl.hostname.toLowerCase());
  } else {
    hosts.add('localhost');
    hosts.add('127.0.0.1');
  }
  return hosts;
}

function isAllowedRedirectUrl(parsed: URL, siteUrl: URL | null, allowedHosts: Set<string>): boolean {
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (!allowedHosts.has(host)) return false;

  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol === 'http:') {
    if (!siteUrl) return host === 'localhost' || host === '127.0.0.1';
    return siteUrl.protocol === 'http:' && host === siteUrl.hostname.toLowerCase();
  }
  return false;
}

function sanitizeOrigin(candidate: string | undefined, siteUrl: URL | null): string {
  if (!candidate) return '';
  try {
    const parsed = new URL(candidate);
    if (isAllowedRedirectUrl(parsed, siteUrl, allowedRedirectHosts(siteUrl))) {
      return parsed.origin;
    }
  } catch {
    /* invalid URL */
  }
  return '';
}

function sanitizeRedirect(redirectTo?: string, fallbackUrl?: string): string {
  const fallback = fallbackUrl || '';
  if (!redirectTo) return fallback;
  try {
    const parsed = new URL(redirectTo);
    const siteUrl = parseConfiguredSiteUrl();
    if (isAllowedRedirectUrl(parsed, siteUrl, allowedRedirectHosts(siteUrl))) {
      return parsed.toString();
    }
  } catch {
    /* invalid URL */
  }
  return fallback;
}

function buildActionUrl(base: string, tokenHash: string, actionType: string): string {
  try {
    const u = new URL(base);
    u.searchParams.set('token_hash', tokenHash);
    u.searchParams.set('type', actionType);
    return u.toString();
  } catch {
    return `${base}${base.includes('?') ? '&' : '?'}token_hash=${encodeURIComponent(
      tokenHash,
    )}&type=${encodeURIComponent(actionType)}`;
  }
}

async function readRawBody(req: VercelRequest): Promise<string> {
  // Prefer the raw stream (correct for signature verification).
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
    }
    if (chunks.length) return Buffer.concat(chunks).toString('utf8');
  } catch {
    /* fall through */
  }
  // Fallback if the platform already parsed the body.
  if (req.body) return typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
  return '';
}

function verifyStandardWebhook(
  raw: string,
  headers: VercelRequest['headers'],
  secret: string,
): boolean {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signatureHeader = headers['webhook-signature'];
  if (
    typeof id !== 'string' ||
    typeof timestamp !== 'string' ||
    typeof signatureHeader !== 'string'
  ) {
    return false;
  }

  // Standard Webhooks: refuse replays outside a 5-minute window.
  const sentAt = Number(timestamp);
  if (!Number.isFinite(sentAt) || Math.abs(Date.now() / 1000 - sentAt) > 5 * 60) return false;

  const base64Secret = secret.replace(/^v1,whsec_/, '').replace(/^whsec_/, '');
  let key: Buffer;
  try {
    key = Buffer.from(base64Secret, 'base64');
  } catch {
    return false;
  }
  if (!key.length) return false;

  const signedContent = `${id}.${timestamp}.${raw}`;
  const expected = crypto.createHmac('sha256', key).update(signedContent).digest('base64');

  // Header is a space-separated list of "v1,<signature>" entries.
  const provided = signatureHeader.split(' ').map((p) => (p.includes(',') ? p.split(',')[1] : p));
  return provided.some((sig) => timingSafeEqual(sig, expected));
}

function timingSafeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
