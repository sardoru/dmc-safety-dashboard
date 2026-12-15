/**
 * Scanner worker health classification, billing/quota error detection,
 * exponential-backoff circuit breaker, and owner outage alerting.
 *
 * Shared between:
 *   - `worker/scanner-worker.ts` (circuit breaker & honest status reporting)
 *   - `api/scanner/ingest.ts`    (truthful `online` / `health` / `issue` telemetry)
 *   - `api/cron/invites.ts`      (15-minute watchdog alerting owner on outages)
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPER_ADMIN_EMAIL } from './auth.js';
import { escapeHtml, sendEmail, type BrandedEmail } from './emails.js';

export type ScannerErrorKind = 'quota' | 'auth' | 'rate_limit' | 'transient';

export type ScannerHealthState = 'ok' | 'degraded' | 'error' | 'offline' | 'idle' | 'unconfigured';

export interface ScannerWorkerRow {
  worker_id: string;
  status: string;
  feed_label: string;
  last_heartbeat_at: string;
  last_transcript_at: string | null;
  last_incident_at: string | null;
  chunks_processed: number;
  transcripts_count: number;
  incidents_logged: number;
  filtered_out_of_bounds: number;
  last_error: string | null;
  updated_at?: string;
}

export interface EvaluatedScannerHealth {
  online: boolean;
  health: ScannerHealthState;
  reason:
    | 'healthy'
    | 'unconfigured'
    | 'billing_or_auth'
    | 'worker_error'
    | 'stalled_errors'
    | 'heartbeat_stale'
    | 'reconnecting'
    | 'idle';
  billingIssue: boolean;
  issue: string | null;
  heartbeatAgeMs: number | null;
  transcriptAgeMs: number | null;
}

const HEARTBEAT_STALE_MS = 180_000; // 3 minutes (worker heartbeats every 45 s)
const STALLED_ERROR_TRANSCRIPT_AGE_MS = 15 * 60_000; // 15 minutes with failing chunks & no new transcripts
const ALERT_OFFLINE_GRACE_MS = 10 * 60_000; // avoid alert noise on brief Railway redeploys

const QUOTA_RE =
  /no credits remaining|insufficient[_ ]quota|exceeded your current quota|billing(?:_not_active|\s+hard\s+limit|\s+limit)|platform\.openai\.com\/settings\/organization\/billing|add credits/i;
const AUTH_RE = /invalid[_ ]api[_ ]key|incorrect api key|authentication failed|unauthorized|api key.*revoked/i;
const RATE_LIMIT_RE = /rate[_ ]limit|too many requests/i;

/** Classify a transcription/parsing error so the worker can back off appropriately. */
export function classifyScannerError(message: string, httpStatus?: number): ScannerErrorKind {
  const text = (message || '').trim();
  if (httpStatus === 402 || QUOTA_RE.test(text)) return 'quota';
  if (httpStatus === 401 || AUTH_RE.test(text)) return 'auth';
  if (httpStatus === 429 || RATE_LIMIT_RE.test(text)) return 'rate_limit';
  return 'transient';
}

export function isFatalBillingOrAuthError(message: string | null | undefined, httpStatus?: number): boolean {
  if (!message && !httpStatus) return false;
  const kind = classifyScannerError(message ?? '', httpStatus);
  return kind === 'quota' || kind === 'auth';
}

export interface CircuitBreakerState {
  consecutiveErrors: number;
  lastErrorKind: ScannerErrorKind | null;
  pausedUntilMs: number;
  tripped: boolean;
}

export interface CircuitBreakerConfig {
  quotaBaseCooldownMs?: number;
  quotaMaxCooldownMs?: number;
  rateLimitBaseCooldownMs?: number;
  transientBaseCooldownMs?: number;
  transientMaxCooldownMs?: number;
  rateLimitTripThreshold?: number;
  transientTripThreshold?: number;
}

export function initialCircuitBreaker(): CircuitBreakerState {
  return { consecutiveErrors: 0, lastErrorKind: null, pausedUntilMs: 0, tripped: false };
}

/**
 * Advance the scanner error circuit breaker after a segment failure.
 *
 * - Quota / auth errors trip immediately (`status = 'error'`) and pause OpenAI
 *   calls for 5 → 10 → 15 minutes between single-segment recovery probes so we
 *   stop hammering OpenAI while still auto-recovering once credits are restored.
 * - Rate-limit / transient errors back off exponentially and trip `status = 'error'`
 *   after several consecutive failures.
 */
export function recordCircuitFailure(
  prev: CircuitBreakerState,
  kind: ScannerErrorKind,
  nowMs = Date.now(),
  cfg: CircuitBreakerConfig = {},
): { next: CircuitBreakerState; cooldownMs: number; newlyTripped: boolean } {
  const consecutiveErrors = prev.consecutiveErrors + 1;
  const quotaBase = cfg.quotaBaseCooldownMs ?? 5 * 60_000;
  const quotaMax = cfg.quotaMaxCooldownMs ?? 15 * 60_000;
  const rateBase = cfg.rateLimitBaseCooldownMs ?? 30_000;
  const transBase = cfg.transientBaseCooldownMs ?? 10_000;
  const transMax = cfg.transientMaxCooldownMs ?? 5 * 60_000;
  const rateTrip = cfg.rateLimitTripThreshold ?? 3;
  const transTrip = cfg.transientTripThreshold ?? 5;

  let cooldownMs = 0;
  let tripped = prev.tripped;

  if (kind === 'quota' || kind === 'auth') {
    const exp = Math.min(consecutiveErrors - 1, 3);
    cooldownMs = Math.min(quotaBase * 2 ** exp, quotaMax);
    tripped = true;
  } else if (kind === 'rate_limit') {
    const exp = Math.min(consecutiveErrors - 1, 4);
    cooldownMs = Math.min(rateBase * 2 ** exp, transMax);
    if (consecutiveErrors >= rateTrip) tripped = true;
  } else {
    if (consecutiveErrors >= 2) {
      const exp = Math.min(consecutiveErrors - 2, 5);
      cooldownMs = Math.min(transBase * 2 ** exp, transMax);
    }
    if (consecutiveErrors >= transTrip) tripped = true;
  }

  const pausedUntilMs = cooldownMs > 0 ? nowMs + cooldownMs : 0;
  const next: CircuitBreakerState = {
    consecutiveErrors,
    lastErrorKind: kind,
    pausedUntilMs,
    tripped,
  };
  return { next, cooldownMs, newlyTripped: !prev.tripped && tripped };
}

export function recordCircuitSuccess(prev: CircuitBreakerState): { next: CircuitBreakerState; recovered: boolean } {
  return { next: initialCircuitBreaker(), recovered: prev.tripped || prev.consecutiveErrors > 0 };
}

/**
 * Evaluate truthful scanner worker health from `public.scanner_worker_status`.
 * Catches both explicit `status === 'error'` AND legacy workers that kept
 * reporting `status === 'listening'` while failing on OpenAI billing/errors.
 */
export function evaluateScannerWorkerHealth(
  worker: ScannerWorkerRow | null | undefined,
  nowMs = Date.now(),
): EvaluatedScannerHealth {
  if (!worker) {
    return {
      online: false,
      health: 'unconfigured',
      reason: 'unconfigured',
      billingIssue: false,
      issue: null,
      heartbeatAgeMs: null,
      transcriptAgeMs: null,
    };
  }

  const hbMs = worker.last_heartbeat_at ? new Date(worker.last_heartbeat_at).getTime() : NaN;
  const heartbeatAgeMs = Number.isFinite(hbMs) ? Math.max(0, nowMs - hbMs) : null;
  const heartbeatFresh = heartbeatAgeMs !== null && heartbeatAgeMs < HEARTBEAT_STALE_MS;

  const trMs = worker.last_transcript_at ? new Date(worker.last_transcript_at).getTime() : NaN;
  const transcriptAgeMs = Number.isFinite(trMs) ? Math.max(0, nowMs - trMs) : null;

  const lastError = (worker.last_error || '').trim();
  const errorKind = lastError ? classifyScannerError(lastError) : null;
  const billingIssue = errorKind === 'quota';

  if (lastError && (errorKind === 'quota' || errorKind === 'auth')) {
    return {
      online: false,
      health: 'error',
      reason: 'billing_or_auth',
      billingIssue,
      issue: billingIssue
        ? 'OpenAI API credits are exhausted — police scanner auto-logging is paused until billing credits are added.'
        : 'OpenAI API authentication failed — check OPENAI_API_KEY on the scanner worker.',
      heartbeatAgeMs,
      transcriptAgeMs,
    };
  }

  if (worker.status === 'error') {
    return {
      online: false,
      health: 'error',
      reason: 'worker_error',
      billingIssue,
      issue: lastError || 'Scanner worker reported an error state and is not logging reports.',
      heartbeatAgeMs,
      transcriptAgeMs,
    };
  }

  // Catch workers stuck in 'listening' while continuously failing segments.
  const hasFailedChunks = Number(worker.chunks_processed ?? 0) > Number(worker.transcripts_count ?? 0);
  const transcriptsStalled = transcriptAgeMs === null || transcriptAgeMs >= STALLED_ERROR_TRANSCRIPT_AGE_MS;
  if (lastError && hasFailedChunks && transcriptsStalled) {
    return {
      online: false,
      health: 'error',
      reason: 'stalled_errors',
      billingIssue,
      issue: `Scanner ingestion stalled with errors: ${lastError}`,
      heartbeatAgeMs,
      transcriptAgeMs,
    };
  }

  if (!heartbeatFresh) {
    return {
      online: false,
      health: 'offline',
      reason: 'heartbeat_stale',
      billingIssue: false,
      issue: 'Scanner worker heartbeat is stale — the Railway worker may be stopped or unreachable.',
      heartbeatAgeMs,
      transcriptAgeMs,
    };
  }

  if (worker.status === 'reconnecting') {
    return {
      online: false,
      health: 'degraded',
      reason: 'reconnecting',
      billingIssue: false,
      issue: lastError || 'Scanner worker is reconnecting to the live audio stream.',
      heartbeatAgeMs,
      transcriptAgeMs,
    };
  }

  if (worker.status === 'idle') {
    return {
      online: false,
      health: 'idle',
      reason: 'idle',
      billingIssue: false,
      issue: lastError || 'Scanner worker is on standby (audio stream not configured).',
      heartbeatAgeMs,
      transcriptAgeMs,
    };
  }

  return {
    online: worker.status === 'listening',
    health: worker.status === 'listening' ? 'ok' : 'degraded',
    reason: 'healthy',
    billingIssue: false,
    issue: null,
    heartbeatAgeMs,
    transcriptAgeMs,
  };
}

function siteOrigin(): string {
  return (process.env.SITE_URL?.trim() || 'https://www.901safety.com').replace(/\/$/, '');
}

function formatCentralTime(iso: string | null | undefined): string {
  if (!iso) return 'None recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', { timeZone: 'America/Chicago', dateStyle: 'medium', timeStyle: 'short' }) + ' CT';
}

export function buildScannerOutageEmail(worker: ScannerWorkerRow, health: EvaluatedScannerHealth): BrandedEmail {
  const origin = siteOrigin();
  const systemUrl = `${origin}/admin?tab=system`;
  const billingUrl = 'https://platform.openai.com/settings/organization/billing/';
  const primaryUrl = health.billingIssue ? billingUrl : systemUrl;
  const primaryLabel = health.billingIssue ? 'Add OpenAI Billing Credits' : 'Inspect Admin System Health';

  const headline = health.billingIssue
    ? 'Scanner auto-logger paused: OpenAI credits exhausted'
    : health.health === 'offline'
      ? 'Scanner auto-logger offline: worker heartbeat stale'
      : 'Scanner auto-logger error: reports paused';

  const subject = `[901 Safety] ${headline}`;
  const body =
    health.issue ||
    'The Memphis PD police scanner auto-logger stopped ingesting Downtown reports into the Operations Center.';

  const details: [string, string][] = [
    ['Worker', `${worker.worker_id} (${worker.feed_label})`],
    ['Reported status', worker.status],
    ['Health check', `${health.health} (${health.reason})`],
    ['Last heartbeat', formatCentralTime(worker.last_heartbeat_at)],
    ['Last transcript', formatCentralTime(worker.last_transcript_at)],
    ['Last DMC report', formatCentralTime(worker.last_incident_at)],
    ['Chunks / transcripts', `${worker.chunks_processed ?? 0} chunks · ${worker.transcripts_count ?? 0} transcribed`],
  ];
  if (worker.last_error) details.push(['Last error', worker.last_error]);

  const NAVY = '#1B2A4A';
  const GOLD = '#C5A55A';
  const INK = '#1a1a1a';
  const MUTED = '#6b7280';
  const BG = '#f4f4f1';
  const CARD = '#ffffff';
  const BORDER = '#e5e5e0';

  const rowsHtml = details
    .map(
      ([k, v]) => `<tr>
        <td style="padding:8px 12px;border-bottom:1px solid ${BORDER};font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;color:${MUTED};text-transform:uppercase;letter-spacing:0.06em;width:140px;vertical-align:top;">${escapeHtml(k)}</td>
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
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(body)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};padding:28px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;width:100%;">
        <tr>
          <td style="background:${NAVY};border-radius:16px 16px 0 0;padding:22px 26px;">
            <div style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${GOLD};font-size:11px;font-weight:700;letter-spacing:0.22em;">SCANNER HEALTH ALERT</div>
            <div style="margin-top:6px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#ffffff;font-size:19px;font-weight:700;">Core Downtown Memphis Safety</div>
          </td>
        </tr>
        <tr><td style="height:4px;background:#dc2626;font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr>
          <td style="background:${CARD};border-left:1px solid ${BORDER};border-right:1px solid ${BORDER};padding:26px;">
            <h1 style="margin:0 0 10px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK};font-size:20px;font-weight:700;">${escapeHtml(headline)}</h1>
            <p style="margin:0 0 20px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#4b5563;font-size:14px;line-height:1.6;">${escapeHtml(body)}</p>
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
              Automated watchdog alert sent to ${escapeHtml(SUPER_ADMIN_EMAIL)} (max once per 24h per outage type).<br/>
              <a href="${escapeHtml(systemUrl)}" style="color:${NAVY};font-weight:600;">Admin → System</a> ·
              <a href="${escapeHtml(`${origin}/ops`)}" style="color:${NAVY};font-weight:600;">Operations Center</a>
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const text = [
    `SCANNER HEALTH ALERT — Core Downtown Memphis Safety`,
    '',
    headline,
    body,
    '',
    ...details.map(([k, v]) => `${k}: ${v}`),
    '',
    `${primaryLabel}: ${primaryUrl}`,
    `Admin System Health: ${systemUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export interface ScannerWatchdogResult {
  checked: boolean;
  health: ScannerHealthState;
  alerted: boolean;
  reason?: string;
}

/**
 * Watchdog run by the 15-minute Vercel cron (`/api/cron/invites`).
 * Checks `public.scanner_worker_status` and emails `SUPER_ADMIN_EMAIL` once per
 * UTC day per failure mode if the worker is errored or offline beyond grace.
 * Best-effort: never throws.
 */
export async function checkScannerHealthAndAlert(
  admin: SupabaseClient,
  opts: { nowMs?: number; send?: typeof sendEmail } = {},
): Promise<ScannerWatchdogResult> {
  const nowMs = opts.nowMs ?? Date.now();
  try {
    const { data: workers, error } = await admin
      .from('scanner_worker_status')
      .select('*')
      .order('last_heartbeat_at', { ascending: false })
      .limit(1);

    if (error || !Array.isArray(workers) || workers.length === 0) {
      return { checked: false, health: 'unconfigured', alerted: false };
    }

    const worker = workers[0] as ScannerWorkerRow;
    const evaluated = evaluateScannerWorkerHealth(worker, nowMs);

    const shouldAlert =
      evaluated.health === 'error' ||
      (evaluated.health === 'offline' &&
        evaluated.heartbeatAgeMs !== null &&
        evaluated.heartbeatAgeMs >= ALERT_OFFLINE_GRACE_MS);

    if (!shouldAlert) {
      return { checked: true, health: evaluated.health, alerted: false, reason: evaluated.reason };
    }

    if (!process.env.RESEND_API_KEY && !opts.send) {
      return { checked: true, health: evaluated.health, alerted: false, reason: evaluated.reason };
    }

    const dayKey = new Date(nowMs).toISOString().slice(0, 10);
    const idempotencyKey = `scanner-outage-${worker.worker_id}-${evaluated.reason}-${dayKey}`;
    const mail = buildScannerOutageEmail(worker, evaluated);
    const sender = opts.send ?? sendEmail;
    await sender(SUPER_ADMIN_EMAIL, mail, { idempotencyKey });
    return { checked: true, health: evaluated.health, alerted: true, reason: evaluated.reason };
  } catch (err) {
    console.warn('[scanner-watchdog] check failed:', err instanceof Error ? err.message : err);
    return { checked: false, health: 'unconfigured', alerted: false };
  }
}
