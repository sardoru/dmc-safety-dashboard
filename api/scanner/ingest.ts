import { timingSafeEqual } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireRole } from '../_lib/auth.js';
import { methodNotAllowed, readBody, sendError, sendJson } from '../_lib/http.js';
import { UpstreamError } from '../_lib/openai.js';
import { ingestScannerTransmission, upsertScannerStatus, type ScannerHeartbeat } from '../_lib/scanner.js';
import { evaluateScannerWorkerHealth, type ScannerWorkerRow } from '../_lib/scannerHealth.js';
import { getAdmin } from '../_lib/supabaseAdmin.js';

/**
 * Police scanner auto-ingestion & worker status endpoint.
 *
 *   GET  /api/scanner/ingest
 *     Authenticated officers/admins (or worker bearer secret) → live scanner
 *     worker heartbeat, metrics, and recent auto-logged DMC incident count.
 *
 *   POST /api/scanner/ingest
 *     Authorized by `Authorization: Bearer <SCANNER_INGEST_SECRET || CRON_SECRET>`
 *     (or an authenticated admin for manual testing).
 *     - `{ type: 'heartbeat', ... }` updates `public.scanner_worker_status`.
 *     - `{ transcript, context?, channel?, feedId?, receivedAt?, dryRun? }`
 *       parses the dispatch, strictly enforces DMC polygon boundaries, deduplicates
 *       recent reports, and writes verified downtown incidents to `public.reports`
 *       so they appear immediately on the map via Supabase Realtime.
 */

function bearerToken(req: VercelRequest): string {
  const h = req.headers.authorization;
  if (typeof h !== 'string' || !h.startsWith('Bearer ')) return '';
  return h.slice(7).trim();
}

function secretMatches(provided: string, expected: string): boolean {
  if (!provided || !expected || expected.length < 16) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isWorkerAuthorized(req: VercelRequest): boolean {
  const token = bearerToken(req);
  if (!token) return false;
  const scannerSecret = process.env.SCANNER_INGEST_SECRET?.trim() || '';
  const cronSecret = process.env.CRON_SECRET?.trim() || '';
  return secretMatches(token, scannerSecret) || secretMatches(token, cronSecret);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (methodNotAllowed(req, res, ['GET', 'POST'])) return;

  const workerAuth = isWorkerAuthorized(req);
  if (!workerAuth) {
    const allowedRoles: ('officer' | 'admin')[] = req.method === 'GET' ? ['officer', 'admin'] : ['admin'];
    const guard = await requireRole(req, allowedRoles);
    if (!guard.ok) return sendError(res, guard.status, guard.error);
  }

  let sb;
  try {
    sb = getAdmin();
  } catch (err) {
    return sendError(res, 503, err instanceof Error ? err.message : 'Supabase admin is not configured');
  }

  if (req.method === 'GET') {
    const since24h = new Date(Date.now() - 86_400_000).toISOString();
    const [{ data: workers, error: wErr }, { count: recentCount }] = await Promise.all([
      sb
        .from('scanner_worker_status')
        .select('*')
        .order('last_heartbeat_at', { ascending: false })
        .limit(5),
      sb
        .from('reports')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', since24h)
        .or('source.eq.scanner,business_name.ilike.MPD Police Scanner%'),
    ]);

    const worker = !wErr && Array.isArray(workers) && workers.length ? (workers[0] as ScannerWorkerRow) : null;
    const evaluated = evaluateScannerWorkerHealth(worker);

    return sendJson(res, 200, {
      configured: Boolean(process.env.SCANNER_INGEST_SECRET || process.env.CRON_SECRET),
      online: evaluated.online,
      health: evaluated.health,
      reason: evaluated.reason,
      billingIssue: evaluated.billingIssue,
      issue: evaluated.issue,
      worker,
      loggedLast24h: recentCount ?? 0,
    });
  }

  const body = readBody<Record<string, unknown>>(req);

  if (body.type === 'heartbeat') {
    const beat: ScannerHeartbeat = {
      workerId: typeof body.workerId === 'string' ? body.workerId : 'default',
      status:
        body.status === 'listening' || body.status === 'reconnecting' || body.status === 'error' || body.status === 'idle'
          ? body.status
          : 'listening',
      feedLabel: typeof body.feedLabel === 'string' ? body.feedLabel : undefined,
      lastTranscriptAt: typeof body.lastTranscriptAt === 'string' ? body.lastTranscriptAt : undefined,
      lastIncidentAt: typeof body.lastIncidentAt === 'string' ? body.lastIncidentAt : undefined,
      chunksProcessed: typeof body.chunksProcessed === 'number' ? body.chunksProcessed : undefined,
      transcriptsCount: typeof body.transcriptsCount === 'number' ? body.transcriptsCount : undefined,
      incidentsLogged: typeof body.incidentsLogged === 'number' ? body.incidentsLogged : undefined,
      filteredOutOfBounds: typeof body.filteredOutOfBounds === 'number' ? body.filteredOutOfBounds : undefined,
      lastError: typeof body.lastError === 'string' ? body.lastError : body.lastError === null ? null : undefined,
    };
    await upsertScannerStatus(sb, beat);
    return sendJson(res, 200, { ok: true });
  }

  const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
  if (!transcript) return sendError(res, 400, 'transcript is required');

  const context = Array.isArray(body.context)
    ? body.context.filter((x): x is string => typeof x === 'string').slice(-6)
    : undefined;

  const audioBuffer =
    typeof body.audioBase64 === 'string' && body.audioBase64.length > 0 && body.audioBase64.length <= 7_000_000
      ? Buffer.from(body.audioBase64, 'base64')
      : undefined;
  const audioContentType = body.audioContentType === 'audio/wav' ? 'audio/wav' : 'audio/mpeg';
  const audioDurationSeconds =
    typeof body.audioDurationSeconds === 'number' && Number.isFinite(body.audioDurationSeconds)
      ? body.audioDurationSeconds
      : undefined;

  try {
    const outcome = await ingestScannerTransmission(
      {
        transcript,
        context,
        channel: typeof body.channel === 'string' ? body.channel : undefined,
        feedId: typeof body.feedId === 'string' ? body.feedId : undefined,
        receivedAt: typeof body.receivedAt === 'string' || typeof body.receivedAt === 'number' ? body.receivedAt : undefined,
        dryRun: body.dryRun === true,
        audioBuffer,
        audioContentType,
        audioDurationSeconds,
      },
      { supabase: sb },
    );
    return sendJson(res, 200, outcome);
  } catch (err) {
    if (err instanceof UpstreamError) return sendError(res, err.status, err.message);
    return sendError(res, 502, err instanceof Error ? err.message : 'Scanner ingestion failed');
  }
}
