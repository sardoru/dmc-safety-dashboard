import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
  AuthenticationResponseJSON,
  AuthenticatorTransportFuture,
} from '@simplewebauthn/server';
import { getAdmin } from '../_lib/supabaseAdmin.js';
import { mintSession } from '../_lib/auth.js';
import { rpInfo, b64urlToBytes, challengeFromAssertion } from '../_lib/webauthn.js';
import { sendError, sendJson, methodNotAllowed, readBody } from '../_lib/http.js';
import { clientIp, limiter, normalizeEmail, siteUrl } from '../_lib/membership.js';

/**
 * Cross-device Passkey QR code sign-in.
 *
 * Works even on wall displays, kiosks, or browsers without WebAuthn
 * (`window.PublicKeyCredential`). The waiting screen starts a short-lived QR
 * session and polls with a secret that never enters the QR code; a phone scans
 * the QR code, confirms the matching 4-character verification code, and proves
 * identity with a real WebAuthn passkey assertion.
 *
 * Stored in the existing server-only `webauthn_challenges` table (no extra
 * migration required):
 *   challenge = "qr:<pending|approved>:<sha256(token)>:<sha256(pollSecret)>:<code>"
 *   email     = optional email hint while pending; verified auth email once approved
 *   user_id   = null while pending; passkey owner id once approved
 *
 * Actions (POST /api/passkeys/qr):
 *   start   { email? }             → { id, token, pollSecret, code, qrPath, qrUrl, expiresAt }
 *   poll    { id, pollSecret }     → { status: 'pending', expiresAt }
 *                                  | { status: 'approved', access_token, refresh_token }
 *                                  | { status: 'expired' }
 *   cancel  { id, pollSecret }     → { ok: true }
 *   inspect { id, token }          → { valid: true, code, expiresAt }
 *   options { id, token }          → WebAuthn PublicKeyCredentialRequestOptionsJSON
 *   approve { id, token, assertion } → { approved: true }
 */

const QR_TTL_MS = 5 * 60_000;
const APPROVED_CLAIM_TTL_MS = 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const startLimit = limiter(20, 5 * 60_000);
const pollLimit = limiter(240, 5 * 60_000);
const phoneLimit = limiter(40, 5 * 60_000);

interface ParsedQrRow {
  state: 'pending' | 'approved';
  tokenHash: string;
  pollHash: string;
  code: string;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function safeHashEqual(rawSecret: string, expectedHex: string): boolean {
  const actual = createHash('sha256').update(rawSecret).digest();
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function makeVerifyCode(): string {
  const bytes = randomBytes(4);
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

function encodeQrChallenge(
  state: 'pending' | 'approved',
  tokenHash: string,
  pollHash: string,
  code: string,
): string {
  return `qr:${state}:${tokenHash}:${pollHash}:${code}`;
}

function parseQrChallenge(value: unknown): ParsedQrRow | null {
  if (typeof value !== 'string') return null;
  const parts = value.split(':');
  if (parts.length !== 5 || parts[0] !== 'qr') return null;
  const [, state, tokenHash, pollHash, code] = parts;
  if (state !== 'pending' && state !== 'approved') return null;
  if (!/^[0-9a-f]{64}$/.test(tokenHash) || !/^[0-9a-f]{64}$/.test(pollHash)) return null;
  if (!/^[A-Z0-9]{4}$/.test(code)) return null;
  return { state, tokenHash, pollHash, code };
}

function qrOrigin(req: VercelRequest): string {
  const configured = siteUrl();
  if (configured) return configured;
  const fwdHost = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  const host = fwdHost.split(',')[0].trim();
  const proto = ((req.headers['x-forwarded-proto'] as string) || 'https').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
}

function readString(value: unknown, maxLen = 256): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLen ? trimmed : null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['POST'])) return;
  res.setHeader('Cache-Control', 'no-store');

  const body = readBody<Record<string, unknown>>(req);
  const action = typeof body.action === 'string' ? body.action : '';
  const ip = clientIp(req.headers);

  let admin: ReturnType<typeof getAdmin>;
  try {
    admin = getAdmin();
  } catch {
    return sendError(res, 503, 'Passkey QR sign-in is not available on this deployment.');
  }

  // ── 1. START: display screen requests a new QR code session ────────────────
  if (action === 'start') {
    if (startLimit(ip)) {
      return sendError(res, 429, 'Too many QR sign-in requests — wait a moment and try again.');
    }

    const email = normalizeEmail(body.email);
    const token = randomBytes(24).toString('base64url');
    const pollSecret = randomBytes(24).toString('base64url');
    const code = makeVerifyCode();
    const tokenHash = sha256Hex(token);
    const pollHash = sha256Hex(pollSecret);
    const expiresAt = new Date(Date.now() + QR_TTL_MS).toISOString();

    await admin
      .from('webauthn_challenges')
      .delete()
      .eq('type', 'authentication')
      .lt('expires_at', new Date().toISOString());

    const { data, error } = await admin
      .from('webauthn_challenges')
      .insert({
        email,
        challenge: encodeQrChallenge('pending', tokenHash, pollHash, code),
        type: 'authentication',
        expires_at: expiresAt,
      })
      .select('id, expires_at')
      .single();

    if (error || !data?.id) {
      return sendError(res, 500, 'Could not start QR passkey sign-in.');
    }

    const id = String(data.id);
    const qrPath = `/auth/qr?s=${encodeURIComponent(`${id}.${token}`)}`;
    const origin = qrOrigin(req);
    const qrUrl = origin ? `${origin}${qrPath}` : qrPath;

    return sendJson(res, 200, {
      id,
      token,
      pollSecret,
      code,
      qrPath,
      qrUrl,
      expiresAt: String(data.expires_at ?? expiresAt),
    });
  }

  // ── 2. POLL: display screen checks whether the phone approved ──────────────
  if (action === 'poll') {
    const id = readString(body.id, 64);
    const pollSecret = readString(body.pollSecret, 128);
    if (!id || !UUID_RE.test(id) || !pollSecret) {
      return sendError(res, 400, 'Missing QR session credentials.');
    }
    if (pollLimit(`${ip}|${id}`)) {
      return sendError(res, 429, 'Polling too fast — wait a moment.');
    }

    const { data: row } = await admin
      .from('webauthn_challenges')
      .select('id, email, challenge, expires_at')
      .eq('id', id)
      .eq('type', 'authentication')
      .maybeSingle();

    const parsed = parseQrChallenge(row?.challenge);
    if (!row || !parsed || !safeHashEqual(pollSecret, parsed.pollHash)) {
      return sendJson(res, 200, { status: 'expired' });
    }

    if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
      await admin.from('webauthn_challenges').delete().eq('id', row.id);
      return sendJson(res, 200, { status: 'expired' });
    }

    if (parsed.state === 'pending') {
      return sendJson(res, 200, { status: 'pending', expiresAt: row.expires_at });
    }

    // Approved! Atomically consume the row so tokens can only ever be minted once.
    const { data: claimed } = await admin
      .from('webauthn_challenges')
      .delete()
      .eq('id', row.id)
      .eq('challenge', row.challenge as string)
      .select('id')
      .maybeSingle();

    if (!claimed) {
      return sendJson(res, 200, { status: 'expired' });
    }

    const ownerEmail = typeof row.email === 'string' ? row.email : null;
    if (!ownerEmail) {
      return sendError(res, 400, 'Account is missing an email.');
    }

    try {
      const session = await mintSession(ownerEmail);
      return sendJson(res, 200, { status: 'approved', ...session });
    } catch (err) {
      return sendError(res, 500, err instanceof Error ? err.message : 'Could not create session.');
    }
  }

  // ── 3. CANCEL: display screen closed the QR modal ──────────────────────────
  if (action === 'cancel') {
    const id = readString(body.id, 64);
    const pollSecret = readString(body.pollSecret, 128);
    if (!id || !UUID_RE.test(id) || !pollSecret) {
      return sendJson(res, 200, { ok: true });
    }

    const { data: row } = await admin
      .from('webauthn_challenges')
      .select('id, challenge')
      .eq('id', id)
      .eq('type', 'authentication')
      .maybeSingle();

    const parsed = parseQrChallenge(row?.challenge);
    if (row && parsed && safeHashEqual(pollSecret, parsed.pollHash)) {
      await admin.from('webauthn_challenges').delete().eq('id', row.id);
    }
    return sendJson(res, 200, { ok: true });
  }

  // ── Phone-side actions: inspect / options / approve ────────────────────────
  if (action === 'inspect' || action === 'options' || action === 'approve') {
    if (phoneLimit(ip)) {
      return sendError(res, 429, 'Too many attempts — wait a moment and try again.');
    }

    const id = readString(body.id, 64);
    const token = readString(body.token, 128);
    if (!id || !UUID_RE.test(id) || !token) {
      return sendError(res, 400, 'Invalid or incomplete QR sign-in link.');
    }

    const { data: qrRow } = await admin
      .from('webauthn_challenges')
      .select('id, email, challenge, expires_at')
      .eq('id', id)
      .eq('type', 'authentication')
      .maybeSingle();

    const parsed = parseQrChallenge(qrRow?.challenge);
    if (
      !qrRow ||
      !parsed ||
      parsed.state !== 'pending' ||
      !safeHashEqual(token, parsed.tokenHash) ||
      new Date(String(qrRow.expires_at)).getTime() <= Date.now()
    ) {
      return sendError(res, 400, 'This QR code has expired or was already used. Generate a new code on the other screen.');
    }

    // ── 4. INSPECT: show verification code on the phone before passkey prompt ─
    if (action === 'inspect') {
      return sendJson(res, 200, {
        valid: true,
        code: parsed.code,
        expiresAt: qrRow.expires_at,
      });
    }

    // ── 5. OPTIONS: issue a WebAuthn challenge bound to this QR session ───────
    if (action === 'options') {
      const { rpID } = rpInfo(req);
      const hintEmail = typeof qrRow.email === 'string' ? qrRow.email : null;

      let allowCredentials:
        | { id: string; transports?: AuthenticatorTransportFuture[] }[]
        | undefined;

      if (hintEmail) {
        const { data: profile } = await admin
          .from('profiles')
          .select('id')
          .eq('email', hintEmail.toLowerCase())
          .maybeSingle();
        if (profile) {
          const { data: keys } = await admin
            .from('passkeys')
            .select('credential_id, transports')
            .eq('user_id', profile.id);
          if (keys && keys.length > 0) {
            allowCredentials = keys.map((k) => {
              const stored = (k.transports as AuthenticatorTransportFuture[] | null) ?? [];
              const transports = stored.length
                ? Array.from(new Set<AuthenticatorTransportFuture>([...stored, 'hybrid']))
                : undefined;
              return { id: k.credential_id as string, transports };
            });
          }
        }
      }

      const options = await generateAuthenticationOptions({
        rpID,
        userVerification: 'preferred',
        allowCredentials,
      });

      const { error } = await admin.from('webauthn_challenges').insert({
        // Bind this WebAuthn challenge strictly to this QR session.
        email: `qr-bind:${parsed.tokenHash}`,
        challenge: options.challenge,
        type: 'authentication',
      });
      if (error) return sendError(res, 500, 'Could not start passkey verification.');

      return sendJson(res, 200, options);
    }

    // ── 6. APPROVE: verify the phone's WebAuthn passkey assertion ────────────
    const assertion = body.assertion as AuthenticationResponseJSON | undefined;
    if (!assertion?.id) return sendError(res, 400, 'Missing passkey assertion.');

    const challenge = challengeFromAssertion(assertion);
    if (!challenge) return sendError(res, 400, 'Malformed passkey assertion.');

    const { rpID, origin } = rpInfo(req);

    // Confirm we issued this WebAuthn challenge specifically for THIS QR session.
    const { data: challengeRow } = await admin
      .from('webauthn_challenges')
      .select('id')
      .eq('challenge', challenge)
      .eq('email', `qr-bind:${parsed.tokenHash}`)
      .eq('type', 'authentication')
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();

    if (!challengeRow) {
      return sendError(res, 400, 'Verification session expired — try again.');
    }

    // Identify the passkey + its owner from auth.users (never trust profiles.email).
    const { data: passkey } = await admin
      .from('passkeys')
      .select('id, user_id, public_key, counter, transports')
      .eq('credential_id', assertion.id)
      .maybeSingle();
    if (!passkey) return sendError(res, 400, 'Unknown passkey.');

    const { data: owner } = await admin.auth.admin.getUserById(passkey.user_id as string);
    const ownerEmail = owner?.user?.email;
    if (!ownerEmail) return sendError(res, 400, 'Account is missing an email.');

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: assertion,
        expectedChallenge: challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: assertion.id,
          publicKey: b64urlToBytes(passkey.public_key as string),
          counter: Number(passkey.counter ?? 0),
          transports: (passkey.transports as AuthenticatorTransportFuture[]) ?? undefined,
        },
        requireUserVerification: false,
      });
    } catch (err) {
      return sendError(res, 400, err instanceof Error ? err.message : 'Passkey verification failed.');
    }

    if (!verification.verified) {
      return sendError(res, 400, 'Passkey could not be verified.');
    }

    await admin
      .from('passkeys')
      .update({
        counter: verification.authenticationInfo.newCounter,
        last_used_at: new Date().toISOString(),
      })
      .eq('id', passkey.id);

    await admin.from('webauthn_challenges').delete().eq('id', challengeRow.id);

    // Atomically flip the QR session from pending → approved with a 60 s claim window.
    const { data: updated, error: updateError } = await admin
      .from('webauthn_challenges')
      .update({
        challenge: encodeQrChallenge('approved', parsed.tokenHash, parsed.pollHash, parsed.code),
        user_id: passkey.user_id,
        email: ownerEmail,
        expires_at: new Date(Date.now() + APPROVED_CLAIM_TTL_MS).toISOString(),
      })
      .eq('id', qrRow.id)
      .eq('challenge', qrRow.challenge as string)
      .gt('expires_at', new Date().toISOString())
      .select('id')
      .maybeSingle();

    if (updateError || !updated) {
      return sendError(res, 400, 'This QR code expired or was already used.');
    }

    return sendJson(res, 200, { approved: true });
  }

  return sendError(res, 400, 'Unknown action.');
}
