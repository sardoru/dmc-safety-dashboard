/**
 * Continuous Memphis PD Police Scanner Listener & Auto-Ingestion Worker.
 *
 * Connects 24/7 to a live scanner audio stream (Broadcastify Premium static
 * MP3 mount, Icecast/HLS relay, or local SDR/scanner stream), segments voiced
 * radio transmissions with energy-based VAD, transcribes them with OpenAI
 * (`gpt-4o-mini-transcribe` with Downtown Memphis street vocabulary), and feeds
 * each transmission + rolling 90 s dispatch context into the DMC geofenced
 * incident ingestion pipeline so verified Downtown Memphis reports appear
 * automatically on the dashboard map in real time.
 *
 * Usage:
 *   npm run scanner:worker
 *   npx tsx worker/scanner-worker.ts --dry-run
 *   npx tsx worker/scanner-worker.ts --transcript "Crump 12, assault in progress at Beale and 2nd"
 *
 * Environment variables (also auto-loaded from .env.local / .env.production.local if present):
 *   SCANNER_STREAM_URL        Direct audio stream URL (MP3/Icecast/HLS/file)
 *   BROADCASTIFY_FEED_ID      Default 215 (Memphis PD & Shelby County Sheriff)
 *   BROADCASTIFY_USERNAME     Optional Broadcastify Premium username (for audio.broadcastify.com/<id>.mp3)
 *   BROADCASTIFY_PASSWORD     Optional Broadcastify Premium password
 *   OPENAI_API_KEY            Required for audio transcription (and local parsing)
 *   OPENAI_TRANSCRIBE_MODEL   Default gpt-4o-mini-transcribe
 *   SCANNER_INGEST_URL        Optional remote POST /api/scanner/ingest URL (else writes directly via Supabase)
 *   SCANNER_INGEST_SECRET     Bearer token for SCANNER_INGEST_URL (falls back to CRON_SECRET)
 *   SUPABASE_URL              Required for direct-mode Supabase inserts
 *   SUPABASE_SERVICE_ROLE_KEY Required for direct-mode Supabase inserts
 *   SCANNER_CHANNEL_LABEL     Default "MPD & Shelby County Scanner"
 *   SCANNER_WORKER_ID         Default "default"
 *   SCANNER_HEALTH_PORT       Optional HTTP port (e.g. 8787) for /health checks
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { UpstreamError } from '../api/_lib/openai.js';
import { ingestScannerTransmission, upsertScannerStatus, type IngestOutcome, type ScannerHeartbeat } from '../api/_lib/scanner.js';
import {
  classifyScannerError,
  initialCircuitBreaker,
  recordCircuitFailure,
  recordCircuitSuccess,
  type CircuitBreakerState,
} from '../api/_lib/scannerHealth.js';
import { STREET_KEYWORDS } from '../api/_lib/voiceAgent.js';

// ── Env loader (local convenience; never overwrites real process.env) ────────
function loadDotEnv(filePath: string) {
  if (!existsSync(filePath)) return;
  for (const rawLine of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (process.env[key]) continue;
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val) process.env[key] = val;
  }
}

loadDotEnv(resolve(process.cwd(), '.env.local'));
loadDotEnv(resolve(process.cwd(), '.env.production.local'));
loadDotEnv(resolve(process.cwd(), '.env'));

// ── CLI flags ────────────────────────────────────────────────────────────────
function flagValue(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  return idx > 0 ? process.argv[idx + 1] : undefined;
}
const DRY_RUN = process.argv.includes('--dry-run');
const SINGLE_TRANSCRIPT = flagValue('--transcript');

// ── Audio & VAD tuning ───────────────────────────────────────────────────────
const SAMPLE_RATE = 16_000;
const BYTES_PER_SAMPLE = 2; // s16le mono
const FRAME_MS = 100;
const FRAME_BYTES = (SAMPLE_RATE * BYTES_PER_SAMPLE * FRAME_MS) / 1000; // 3,200 bytes
const VAD_THRESHOLD = Number(process.env.SCANNER_VAD_THRESHOLD) || 0.015;
const MIN_SPEECH_MS = Number(process.env.SCANNER_MIN_SPEECH_MS) || 1_200;
const SILENCE_HANGOVER_MS = Number(process.env.SCANNER_SILENCE_MS) || 1_600;
const MAX_SEGMENT_MS = Number(process.env.SCANNER_MAX_SEGMENT_MS) || 25_000;
const PRE_ROLL_FRAMES = 4; // 400 ms pre-roll so first syllable isn't clipped
const POST_ROLL_FRAMES = 3; // keep at most 300 ms trailing silence to avoid paying STT for dead air
const CONTEXT_WINDOW_MS = 90_000;
const HEARTBEAT_INTERVAL_MS = 45_000;
const QUOTA_BASE_COOLDOWN_MS = Number(process.env.SCANNER_QUOTA_COOLDOWN_MS) || 5 * 60_000;
const QUOTA_MAX_COOLDOWN_MS = Number(process.env.SCANNER_QUOTA_MAX_COOLDOWN_MS) || 15 * 60_000;

const FEED_ID = (process.env.BROADCASTIFY_FEED_ID || process.env.VITE_BROADCASTIFY_FEED_ID || '215').trim();
const CHANNEL_LABEL = (process.env.SCANNER_CHANNEL_LABEL || `MPD Scanner #${FEED_ID}`).trim();
const WORKER_ID = (process.env.SCANNER_WORKER_ID || 'default').trim();
const INGEST_URL = (process.env.SCANNER_INGEST_URL || '').trim();
const INGEST_SECRET = (process.env.SCANNER_INGEST_SECRET || process.env.CRON_SECRET || '').trim();
const TRANSCRIBE_MODEL = (process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-4o-mini-transcribe').trim();

const MEMPHIS_TRANSCRIBE_PROMPT =
  `Memphis Police Department (MPD) and Shelby County radio dispatch. Crump Station, North Main Station, Downtown Memphis. ` +
  `Streets and landmarks: ${STREET_KEYWORDS.join(', ')}, AutoZone Park, Peabody Hotel, National Civil Rights Museum, Central Station, 201 Poplar.`;

/** Common Whisper/STT artifacts emitted on quiet static bursts. */
const HALLUCINATION_RE =
  /^(thank\s*you(\s+for\s+watching)?|thanks\s+for\s+watching|subscribe|mbc\s+news|please\s+subscribe|bye|you|\.+|,+|\?+|music|\[.*\]|\(.*\))$/i;

// ── PCM → WAV framing (zero disk I/O) ────────────────────────────────────────
export function pcm16ToWav(pcm: Buffer, sampleRate = SAMPLE_RATE): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function frameRms(frame: Buffer): number {
  const samples = Math.floor(frame.length / 2);
  if (!samples) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples; i++) {
    const s = frame.readInt16LE(i * 2) / 32768;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / samples);
}

/**
 * Strip excess trailing silence frames appended during VAD hangover so we don't
 * pay OpenAI transcription minutes for 1.6 s of dead radio carrier on every clip.
 */
export function trimTrailingSilenceFrames(
  frames: Buffer[],
  trailingSilenceFrames: number,
  keepFrames = POST_ROLL_FRAMES,
): Buffer[] {
  const drop = Math.max(0, trailingSilenceFrames - keepFrames);
  if (drop <= 0 || drop >= frames.length) return frames;
  return frames.slice(0, frames.length - drop);
}

/** Encode 16 kHz mono s16le PCM to compact MP3 (48 kbps) in memory for incident clip storage. */
async function pcm16ToMp3(pcm: Buffer): Promise<{ buffer: Buffer; contentType: 'audio/mpeg' | 'audio/wav' }> {
  return new Promise((resolveClip) => {
    const child = spawn(
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', 'pipe:0', '-b:a', '48k', '-f', 'mp3', 'pipe:1'],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    );
    const chunks: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.on('error', () => resolveClip({ buffer: pcm16ToWav(pcm), contentType: 'audio/wav' }));
    child.on('close', (code) => {
      if (code === 0 && chunks.length) {
        resolveClip({ buffer: Buffer.concat(chunks), contentType: 'audio/mpeg' });
      } else {
        resolveClip({ buffer: pcm16ToWav(pcm), contentType: 'audio/wav' });
      }
    });
    child.stdin.end(pcm);
  });
}

// ── Stream URL resolution ────────────────────────────────────────────────────
interface StreamConfig {
  url: string;
  headers?: string;
  authHeader?: string;
}

function resolveStreamConfig(): StreamConfig {
  const explicit = (process.env.SCANNER_STREAM_URL || '').trim();
  const user = (process.env.BROADCASTIFY_USERNAME || '').trim();
  const pass = (process.env.BROADCASTIFY_PASSWORD || '').trim();
  const authHeader = user && pass ? `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}` : undefined;

  if (explicit) {
    return { url: explicit, headers: authHeader ? `Authorization: ${authHeader}\r\n` : undefined, authHeader };
  }

  if (authHeader) {
    return {
      url: `https://audio.broadcastify.com/${FEED_ID}.mp3`,
      headers: `Authorization: ${authHeader}\r\n`,
      authHeader,
    };
  }

  throw new Error(
    'No scanner audio stream configured. Set SCANNER_STREAM_URL (e.g. Icecast/HLS/MP3 relay or local SDR stream) ' +
      'or set BROADCASTIFY_USERNAME and BROADCASTIFY_PASSWORD for Broadcastify Premium static audio (https://audio.broadcastify.com/215.mp3).',
  );
}

class TranscriptionError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

// ── OpenAI transcription ─────────────────────────────────────────────────────
async function transcribeWav(wav: Buffer): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new TranscriptionError('Missing OPENAI_API_KEY for scanner transcription', 401);

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'scanner.wav');
  form.append('model', TRANSCRIBE_MODEL);
  form.append('language', 'en');
  form.append('prompt', MEMPHIS_TRANSCRIBE_PROMPT);

  const resp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(20_000),
  });

  const data = (await resp.json().catch(() => ({}))) as { text?: string; error?: { message?: string } };
  if (!resp.ok) {
    throw new TranscriptionError(data.error?.message || `Transcription failed (HTTP ${resp.status})`, resp.status);
  }
  const text = (data.text || '').replace(/\s+/g, ' ').trim();
  if (!text || HALLUCINATION_RE.test(text)) return '';
  // Guard against STT echoing the vocabulary prompt back on quiet static bursts.
  if (/memphis police department \(mpd\) and shelby county radio dispatch/i.test(text) || /streets and landmarks:\s*beale street/i.test(text)) {
    return '';
  }
  return text;
}

// ── Ingestion transport (HTTP endpoint or direct Supabase) ───────────────────
function createDirectSupabase(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const directSupabase = INGEST_URL ? null : createDirectSupabase();

async function sendIngest(payload: {
  transcript: string;
  context: string[];
  channel: string;
  feedId: string;
  receivedAt: string;
  dryRun: boolean;
  audioBuffer?: Buffer;
  audioContentType?: 'audio/mpeg' | 'audio/wav';
  audioDurationSeconds?: number;
}): Promise<IngestOutcome> {
  if (INGEST_URL) {
    if (!INGEST_SECRET) throw new Error('SCANNER_INGEST_URL is set, but SCANNER_INGEST_SECRET / CRON_SECRET is missing');
    const resp = await fetch(INGEST_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${INGEST_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        transcript: payload.transcript,
        context: payload.context,
        channel: payload.channel,
        feedId: payload.feedId,
        receivedAt: payload.receivedAt,
        dryRun: payload.dryRun,
        audioBase64: payload.audioBuffer ? payload.audioBuffer.toString('base64') : undefined,
        audioContentType: payload.audioContentType,
        audioDurationSeconds: payload.audioDurationSeconds,
      }),
      signal: AbortSignal.timeout(28_000),
    });
    const data = (await resp.json().catch(() => ({}))) as IngestOutcome & { error?: string };
    if (!resp.ok) throw new Error(data.error || `Ingest API returned HTTP ${resp.status}`);
    return data;
  }

  return ingestScannerTransmission(payload, { supabase: payload.dryRun ? null : directSupabase });
}

async function sendHeartbeat(beat: ScannerHeartbeat): Promise<void> {
  if (DRY_RUN) return;
  try {
    if (INGEST_URL && INGEST_SECRET) {
      await fetch(INGEST_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${INGEST_SECRET}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ type: 'heartbeat', ...beat }),
        signal: AbortSignal.timeout(10_000),
      });
    } else if (directSupabase) {
      await upsertScannerStatus(directSupabase, beat);
    }
  } catch (err) {
    console.warn('[scanner-worker] heartbeat failed:', err instanceof Error ? err.message : err);
  }
}

// ── Worker runtime state & rolling dispatch context ──────────────────────────
const startedAt = Date.now();
const metrics = {
  status: 'idle' as 'listening' | 'reconnecting' | 'error' | 'idle',
  chunksProcessed: 0,
  transcriptsCount: 0,
  incidentsLogged: 0,
  filteredOutOfBounds: 0,
  lastTranscriptAt: undefined as string | undefined,
  lastIncidentAt: undefined as string | undefined,
  lastError: null as string | null,
};

const recentContext: { at: number; text: string }[] = [];
const segmentQueue: Buffer[] = [];
let processingQueue = false;
let breaker: CircuitBreakerState = initialCircuitBreaker();

function currentHeartbeat(): ScannerHeartbeat {
  return {
    workerId: WORKER_ID,
    status: metrics.status,
    feedLabel: CHANNEL_LABEL,
    lastTranscriptAt: metrics.lastTranscriptAt,
    lastIncidentAt: metrics.lastIncidentAt,
    chunksProcessed: metrics.chunksProcessed,
    transcriptsCount: metrics.transcriptsCount,
    incidentsLogged: metrics.incidentsLogged,
    filteredOutOfBounds: metrics.filteredOutOfBounds,
    lastError: metrics.lastError,
  };
}

function errorHttpStatus(err: unknown): number | undefined {
  if (err instanceof TranscriptionError) return err.status;
  if (err instanceof UpstreamError) return err.upstreamStatus ?? err.status;
  return undefined;
}

function currentContextLines(now = Date.now()): string[] {
  while (recentContext.length && now - recentContext[0].at > CONTEXT_WINDOW_MS) {
    recentContext.shift();
  }
  return recentContext.slice(-6).map((c) => c.text);
}

async function handleTranscript(
  transcript: string,
  audio?: { buffer: Buffer; contentType: 'audio/mpeg' | 'audio/wav'; durationSeconds: number },
): Promise<IngestOutcome> {
  const nowIso = new Date().toISOString();
  const context = currentContextLines();
  recentContext.push({ at: Date.now(), text: transcript });
  metrics.transcriptsCount += 1;
  metrics.lastTranscriptAt = nowIso;

  console.log(`[scanner-worker] transcript: ${transcript}`);
  const outcome = await sendIngest({
    transcript,
    context,
    channel: CHANNEL_LABEL,
    feedId: FEED_ID,
    receivedAt: nowIso,
    dryRun: DRY_RUN,
    audioBuffer: audio?.buffer,
    audioContentType: audio?.contentType,
    audioDurationSeconds: audio?.durationSeconds,
  });

  if (outcome.action === 'created' || outcome.action === 'updated') {
    metrics.incidentsLogged += 1;
    metrics.lastIncidentAt = nowIso;
    console.log(
      `[scanner-worker] ${outcome.action.toUpperCase()} DMC incident (${outcome.reportId ?? 'n/a'}): ` +
        `[${outcome.parsed.category} P${outcome.parsed.priority}] ${outcome.parsed.title} @ ${outcome.address} ` +
        `(${outcome.lat.toFixed(5)}, ${outcome.lng.toFixed(5)} via ${outcome.matchedBy}${outcome.audioPath ? `, clip=${outcome.audioPath}` : ''})`,
    );
  } else if (outcome.action === 'dry_run') {
    console.log(
      `[scanner-worker] DRY-RUN DMC match: [${outcome.parsed.category} P${outcome.parsed.priority}] ` +
        `${outcome.parsed.title} @ ${outcome.address} (${outcome.lat.toFixed(5)}, ${outcome.lng.toFixed(5)})`,
    );
  } else if (outcome.action === 'filtered') {
    metrics.filteredOutOfBounds += 1;
    console.log(`[scanner-worker] FILTERED (${outcome.reason}): "${outcome.locationHint}"`);
  } else if (outcome.action === 'ignored') {
    if (outcome.reason === 'outside_downtown_hint') {
      metrics.filteredOutOfBounds += 1;
    }
    console.log(`[scanner-worker] ignored (${outcome.reason})`);
  }

  return outcome;
}

async function drainQueue(): Promise<void> {
  if (processingQueue) return;
  processingQueue = true;
  try {
    while (segmentQueue.length) {
      const nowMs = Date.now();
      if (breaker.pausedUntilMs > nowMs) {
        // Drop queued audio during backoff so we don't hammer OpenAI or pile up stale clips.
        segmentQueue.length = 0;
        break;
      }

      const pcm = segmentQueue.shift()!;
      metrics.chunksProcessed += 1;
      try {
        const wav = pcm16ToWav(pcm);
        const transcript = await transcribeWav(wav);
        if (transcript) {
          const durationSeconds = Math.max(1, Math.round((pcm.length / (SAMPLE_RATE * BYTES_PER_SAMPLE)) * 10) / 10);
          const encoded = await pcm16ToMp3(pcm);
          await handleTranscript(transcript, { ...encoded, durationSeconds });
        }
        const rec = recordCircuitSuccess(breaker);
        breaker = rec.next;
        metrics.lastError = null;
        if (rec.recovered) {
          metrics.status = 'listening';
          console.log('[scanner-worker] OpenAI ingestion recovered — resuming normal listening');
          void sendHeartbeat(currentHeartbeat());
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const kind = classifyScannerError(msg, errorHttpStatus(err));
        const step = recordCircuitFailure(breaker, kind, Date.now(), {
          quotaBaseCooldownMs: QUOTA_BASE_COOLDOWN_MS,
          quotaMaxCooldownMs: QUOTA_MAX_COOLDOWN_MS,
        });
        breaker = step.next;
        metrics.lastError = msg;

        if (breaker.tripped) {
          metrics.status = 'error';
        }
        if (step.cooldownMs > 0) {
          segmentQueue.length = 0;
          console.error(
            `[scanner-worker] segment error (${kind}, #${breaker.consecutiveErrors}): ${msg} — ` +
              `pausing OpenAI calls for ${Math.round(step.cooldownMs / 1000)}s before next probe`,
          );
        } else {
          console.error(`[scanner-worker] segment error (${kind}):`, msg);
        }

        if (step.newlyTripped || kind === 'quota' || kind === 'auth') {
          void sendHeartbeat(currentHeartbeat());
        }
        if (step.cooldownMs > 0) break;
      }
    }
  } finally {
    processingQueue = false;
  }
}

function enqueueSegment(pcm: Buffer) {
  if (breaker.pausedUntilMs > Date.now()) return;
  // Keep memory bounded if upstream APIs slow down.
  if (segmentQueue.length >= 20) segmentQueue.shift();
  segmentQueue.push(pcm);
  void drainQueue();
}

// ── Shared live MP3 stream proxy (/stream) for inline dashboard playback ────
const MAX_STREAM_LISTENERS = 100;
const streamClients = new Set<ServerResponse>();
let relayAbort: AbortController | null = null;
let relayIdleTimer: ReturnType<typeof setTimeout> | null = null;
let relayRunning = false;

function stopStreamRelay() {
  if (relayIdleTimer) {
    clearTimeout(relayIdleTimer);
    relayIdleTimer = null;
  }
  relayAbort?.abort();
  relayAbort = null;
  relayRunning = false;
}

function scheduleRelayIdleStop() {
  if (streamClients.size > 0 || relayIdleTimer) return;
  relayIdleTimer = setTimeout(() => {
    relayIdleTimer = null;
    if (streamClients.size === 0) stopStreamRelay();
  }, 15_000);
}

async function ensureStreamRelay() {
  if (relayIdleTimer) {
    clearTimeout(relayIdleTimer);
    relayIdleTimer = null;
  }
  if (relayRunning) return;
  let cfg: StreamConfig;
  try {
    cfg = resolveStreamConfig();
  } catch {
    return;
  }
  if (!/^https?:\/\//i.test(cfg.url)) return;

  relayRunning = true;
  let backoff = 1_500;
  while (relayRunning && streamClients.size > 0 && !stopping) {
    const ctrl = new AbortController();
    relayAbort = ctrl;
    try {
      const headers: Record<string, string> = { 'User-Agent': '901safety.com-scanner-relay/1.0' };
      if (cfg.authHeader) headers.Authorization = cfg.authHeader;
      const resp = await fetch(cfg.url, { headers, redirect: 'follow', signal: ctrl.signal });
      if (!resp.ok || !resp.body) throw new Error(`Upstream HTTP ${resp.status}`);
      backoff = 1_500;
      const reader = resp.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done || !relayRunning || streamClients.size === 0) break;
        if (value && value.length) {
          const buf = Buffer.from(value);
          for (const client of streamClients) {
            if (client.writableEnded || client.destroyed) {
              streamClients.delete(client);
              continue;
            }
            // Drop frame for sluggish clients rather than buffering unbounded RAM.
            if (client.writableLength < 256_000) {
              client.write(buf);
            }
          }
        }
      }
      await reader.cancel().catch(() => {});
    } catch (err) {
      if (!ctrl.signal.aborted) {
        console.warn('[scanner-worker] stream relay reconnect:', err instanceof Error ? err.message : err);
      }
    } finally {
      if (relayAbort === ctrl) relayAbort = null;
    }
    if (!relayRunning || streamClients.size === 0 || stopping) break;
    await new Promise((r) => setTimeout(r, backoff));
    backoff = Math.min(backoff * 2, 15_000);
  }
  relayRunning = false;
}

// ── Continuous ffmpeg stream loop with VAD ───────────────────────────────────
let stopping = false;
let activeChild: ReturnType<typeof spawn> | null = null;

function startHealthServer() {
  const port = Number(process.env.PORT || process.env.SCANNER_HEALTH_PORT);
  if (!port || !Number.isFinite(port)) return;
  const server = createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    if (urlPath === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(
        JSON.stringify({
          ok: metrics.status === 'listening' && !breaker.tripped,
          workerId: WORKER_ID,
          feedLabel: CHANNEL_LABEL,
          uptimeSec: Math.round((Date.now() - startedAt) / 1000),
          queueDepth: segmentQueue.length,
          listeners: streamClients.size,
          consecutiveErrors: breaker.consecutiveErrors,
          errorKind: breaker.lastErrorKind,
          pausedUntil: breaker.pausedUntilMs > Date.now() ? new Date(breaker.pausedUntilMs).toISOString() : null,
          ...metrics,
        }),
      );
      return;
    }

    if (urlPath === '/stream') {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Max-Age': '86400',
        });
        res.end();
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405);
        res.end();
        return;
      }
      if (streamClients.size >= MAX_STREAM_LISTENERS) {
        res.writeHead(503, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' });
        res.end('Scanner stream at listener capacity');
        return;
      }
      try {
        resolveStreamConfig();
      } catch {
        res.writeHead(503, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' });
        res.end('Scanner stream is not configured');
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      streamClients.add(res);
      void ensureStreamRelay();

      const cleanup = () => {
        streamClients.delete(res);
        scheduleRelayIdleStop();
      };
      req.on('close', cleanup);
      res.on('close', cleanup);
      res.on('error', cleanup);
      return;
    }

    res.writeHead(404);
    res.end();
  });
  server.listen(port, '0.0.0.0', () => console.log(`[scanner-worker] HTTP server listening on 0.0.0.0:${port} (/health, /stream)`));
}

async function runStreamLoop(): Promise<void> {
  startHealthServer();

  let stream: { url: string; headers?: string };
  try {
    stream = resolveStreamConfig();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    metrics.status = 'idle';
    metrics.lastError = msg;
    console.warn(`[scanner-worker] standby — ${msg}`);
    await sendHeartbeat({
      workerId: WORKER_ID,
      status: 'idle',
      feedLabel: CHANNEL_LABEL,
      lastError: msg,
    });
    // Stay alive on standby when running as a hosted service (Railway/Docker with PORT set)
    // so the container stays healthy until stream credentials are added and trigger a restart.
    if (process.env.PORT || process.env.SCANNER_HEALTH_PORT) {
      const idleBeat = setInterval(() => {
        void sendHeartbeat({ workerId: WORKER_ID, status: 'idle', feedLabel: CHANNEL_LABEL, lastError: msg });
      }, HEARTBEAT_INTERVAL_MS);
      await new Promise<void>((resolveStop) => {
        const check = setInterval(() => {
          if (stopping) {
            clearInterval(check);
            clearInterval(idleBeat);
            resolveStop();
          }
        }, 500);
      });
      return;
    }
    throw err;
  }

  console.log(
    `[scanner-worker] starting (${WORKER_ID}) — feed="${CHANNEL_LABEL}" ` +
      `mode=${INGEST_URL ? `http(${INGEST_URL})` : directSupabase ? 'direct-supabase' : 'dry-run'} ` +
      `vad=${VAD_THRESHOLD}`,
  );

  const heartbeatTimer = setInterval(() => {
    void sendHeartbeat(currentHeartbeat());
  }, HEARTBEAT_INTERVAL_MS);

  let backoffMs = 2_000;

  while (!stopping) {
    if (!breaker.tripped) {
      metrics.status = 'listening';
    }
    void sendHeartbeat(currentHeartbeat());

    const args: string[] = ['-hide_banner', '-loglevel', 'error'];
    if (/^https?:\/\//i.test(stream.url)) {
      args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
      if (stream.headers) args.push('-headers', stream.headers);
    }
    args.push('-i', stream.url, '-vn', '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 's16le', 'pipe:1');

    await new Promise<void>((resolveExit) => {
      const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      activeChild = child;

      let leftover = Buffer.alloc(0);
      const preRoll: Buffer[] = [];
      let speechFrames: Buffer[] = [];
      let inSpeech = false;
      let speechMs = 0;
      let silenceMs = 0;

      const flushSpeech = () => {
        if (inSpeech && speechMs >= MIN_SPEECH_MS && speechFrames.length) {
          const trailingSilenceFrames = Math.floor(silenceMs / FRAME_MS);
          const trimmed = trimTrailingSilenceFrames(speechFrames, trailingSilenceFrames);
          enqueueSegment(Buffer.concat(trimmed));
        }
        inSpeech = false;
        speechFrames = [];
        speechMs = 0;
        silenceMs = 0;
      };

      child.stdout.on('data', (chunk: Buffer) => {
        backoffMs = 2_000;
        let buf = leftover.length ? Buffer.concat([leftover, chunk]) : chunk;
        while (buf.length >= FRAME_BYTES) {
          const frame = buf.subarray(0, FRAME_BYTES);
          buf = buf.subarray(FRAME_BYTES);
          const rms = frameRms(frame);

          if (rms >= VAD_THRESHOLD) {
            if (!inSpeech) {
              inSpeech = true;
              speechFrames = [...preRoll];
              speechMs = 0;
              silenceMs = 0;
            }
            speechFrames.push(Buffer.from(frame));
            speechMs += FRAME_MS;
            silenceMs = 0;
            if (speechMs >= MAX_SEGMENT_MS) flushSpeech();
          } else if (inSpeech) {
            speechFrames.push(Buffer.from(frame));
            silenceMs += FRAME_MS;
            if (silenceMs >= SILENCE_HANGOVER_MS || speechMs + silenceMs >= MAX_SEGMENT_MS) {
              flushSpeech();
            }
          } else {
            preRoll.push(Buffer.from(frame));
            if (preRoll.length > PRE_ROLL_FRAMES) preRoll.shift();
          }
        }
        leftover = Buffer.from(buf);
      });

      child.stderr.on('data', (d: Buffer) => {
        const line = d.toString('utf8').trim();
        if (line) {
          metrics.lastError = line;
          console.error('[scanner-worker][ffmpeg]', line);
        }
      });

      child.on('error', (err) => {
        metrics.status = 'error';
        metrics.lastError = err.message;
        console.error('[scanner-worker] ffmpeg spawn error:', err.message);
        resolveExit();
      });

      child.on('close', (code) => {
        flushSpeech();
        activeChild = null;
        if (!stopping) {
          if (!breaker.tripped) metrics.status = 'reconnecting';
          console.warn(`[scanner-worker] stream closed (code ${code ?? 'null'}), reconnecting in ${backoffMs} ms…`);
        }
        resolveExit();
      });
    });

    if (stopping) break;
    await new Promise((r) => setTimeout(r, backoffMs));
    backoffMs = Math.min(backoffMs * 2, 30_000);
  }

  clearInterval(heartbeatTimer);
  metrics.status = 'idle';
  await sendHeartbeat({ workerId: WORKER_ID, status: 'idle', feedLabel: CHANNEL_LABEL });
}

// ── Entrypoint (only run when executed directly, not when imported in tests) ─
const isDirectRun =
  typeof process.argv[1] === 'string' &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  for (const sig of ['SIGINT', 'SIGTERM'] as const) {
    process.on(sig, () => {
      stopping = true;
      stopStreamRelay();
      activeChild?.kill('SIGTERM');
    });
  }

  if (SINGLE_TRANSCRIPT) {
    handleTranscript(SINGLE_TRANSCRIPT)
      .then((outcome) => {
        console.log(JSON.stringify(outcome, null, 2));
        process.exit(0);
      })
      .catch((err) => {
        console.error(err);
        process.exit(1);
      });
  } else {
    runStreamLoop().catch((err) => {
      console.error('[scanner-worker] fatal:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
  }
}
