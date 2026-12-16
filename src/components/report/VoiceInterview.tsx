import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Crosshair,
  Keyboard,
  LoaderCircle,
  LogIn,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { ElevenSession } from '../../lib/elevenSession';
import { LiveSession, type CapturedReport, type LiveCallbacks, type LiveStatus } from '../../lib/live';
import { ApiError, apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useVoice } from '../../context/VoiceContext';
import type { Place } from '../../lib/geo';
import { cn, shortAddress } from '../../lib/format';
import BrandImage from '../brand/BrandImage';
import { Button, ButtonLink } from '../ui/Button';
import { Banner } from '../ui/Feedback';
import { Switch } from '../ui/Form';
import VoiceOrb, { type OrbMode } from '../voice/VoiceOrb';
import DraftPreview from './DraftPreview';
import type { AutoIngestState, GpsStatus, ReportDraft } from './draft';

interface Line {
  id: number;
  role: 'caller' | 'interviewer';
  text: string;
  live?: boolean;
}

interface VoiceInterviewProps {
  draft: ReportDraft;
  onCapture: (report: CapturedReport) => void;
  onTranscript: (text: string) => void;
  onSessionStart?: () => void;
  onReview: () => void;
  onUseForm: () => void;
  handsFree?: boolean;
  onHandsFreeChange?: (enabled: boolean) => void;
  gpsStatus?: GpsStatus;
  gpsPlace?: Place | null;
  onRefreshGps?: () => void;
  autoIngest?: AutoIngestState;
  onCancelAutoIngest?: () => void;
  onSendAutoIngestNow?: () => void;
}

interface VoiceConfig {
  configured: boolean;
  /** `elevenlabs`: the Eleven v4 agent. `gpt-live`: the OpenAI fallback. */
  provider?: 'elevenlabs' | 'gpt-live' | null;
  model?: string | null;
}

/** Either voice line — both take the same callbacks. */
interface VoiceLine {
  start(): Promise<void>;
  stop(): Promise<void>;
  setMuted(muted: boolean): void;
  setHandsFree(enabled: boolean): void;
}

interface ConfigProblem {
  /** `auth`: the sign-in expired. `unreachable`: the check itself failed. */
  kind: 'auth' | 'unreachable';
  detail: string;
}

function mmss(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Two-way voice reporting: an ElevenLabs agent speaking with Eleven v4 (or the
 * OpenAI GPT-Live line where that agent isn't set up). The interviewer greets
 * first, asks the follow-up questions, and files the structured report —
 * which appears in the draft beside the conversation.
 */
export default function VoiceInterview({
  draft,
  onCapture,
  onTranscript,
  onSessionStart,
  onReview,
  onUseForm,
  handsFree = false,
  onHandsFreeChange,
  gpsStatus = 'idle',
  gpsPlace = null,
  onRefreshGps,
  autoIngest,
  onCancelAutoIngest,
  onSendAutoIngestNow,
}: VoiceInterviewProps) {
  const { isDemo, role } = useAuth();
  const { unlock, prefs, info } = useVoice();
  const wide = useMediaQuery('(min-width: 640px)');
  const [config, setConfig] = useState<VoiceConfig | null>(null);
  const [problem, setProblem] = useState<ConfigProblem | null>(null);
  const [checkNonce, setCheckNonce] = useState(0);
  const [status, setStatus] = useState<LiveStatus>('idle');
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState('');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [filedCount, setFiledCount] = useState(0);
  const [countdownNow, setCountdownNow] = useState(() => Date.now());

  const session = useRef<VoiceLine | null>(null);
  const levels = useRef({ user: 0, assistant: 0 });
  const seq = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const onCaptureRef = useRef(onCapture);
  const onTranscriptRef = useRef(onTranscript);
  useEffect(() => {
    onCaptureRef.current = onCapture;
    onTranscriptRef.current = onTranscript;
  }, [onCapture, onTranscript]);

  // Which voice line does this deployment have? A failed check is reported as
  // what it is (an expired sign-in, an unreachable server) — not as "not set up".
  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    apiFetch<VoiceConfig>('/api/voice-session')
      .then((c) => {
        if (cancelled) return;
        setConfig(c && typeof c === 'object' && 'configured' in c ? c : { configured: false });
        setProblem(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const status = err instanceof ApiError ? err.status : 0;
        setProblem({
          kind: status === 401 ? 'auth' : 'unreachable',
          detail: err instanceof Error ? err.message : 'Request failed',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo, checkNonce]);

  // End the call if the page unmounts.
  useEffect(
    () => () => {
      void session.current?.stop();
      session.current = null;
    },
    [],
  );

  useEffect(() => {
    if (startedAt === null || status !== 'connected') return;
    const t = window.setInterval(() => setElapsed(Date.now() - startedAt), 500);
    return () => window.clearInterval(t);
  }, [startedAt, status]);

  // Keep the transcript scrolled to the newest line, and share it upward.
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' });
    // A fresh mount (e.g. Back from review) starts empty — that must not wipe
    // the transcript already in the draft.
    if (!lines.length) return;
    const text = lines
      .filter((l) => !l.live)
      .map((l) => `${l.role === 'caller' ? 'Caller' : 'Interviewer'}: ${l.text}`)
      .join('\n');
    onTranscriptRef.current(text);
  }, [lines]);

  useEffect(() => {
    session.current?.setHandsFree(handsFree);
  }, [handsFree]);

  useEffect(() => {
    if (autoIngest?.status !== 'countdown') return;
    const t = window.setInterval(() => setCountdownNow(Date.now()), 100);
    return () => window.clearInterval(t);
  }, [autoIngest?.status]);

  const start = async () => {
    if (!config?.configured) return;
    unlock();
    onSessionStart?.();
    setError('');
    setLines([]);
    setFiledCount(0);
    setMuted(false);
    const callbacks: LiveCallbacks = {
      onStatus: (st) => {
        setStatus(st);
        if (st === 'connected') setStartedAt(Date.now());
      },
      onSpeakingChange: setSpeaking,
      onLevels: (u, a) => {
        levels.current.user = u;
        levels.current.assistant = a;
      },
      onUserTranscript: (text) => setLines((prev) => [...prev, { id: ++seq.current, role: 'caller', text }]),
      onAssistantTranscript: (text, done) =>
        setLines((prev) => {
          const rest = prev.filter((l) => !(l.role === 'interviewer' && l.live));
          return [...rest, { id: ++seq.current, role: 'interviewer', text, live: !done }];
        }),
      onReport: (r) => {
        setFiledCount((n) => n + 1);
        onCaptureRef.current(r);
      },
      onError: (m) => setError(m),
    };
    const s: VoiceLine =
      config.provider === 'elevenlabs'
        ? new ElevenSession(callbacks, { voiceId: prefs.voiceId ?? undefined, handsFree })
        : new LiveSession(callbacks, { handsFree });
    session.current = s;
    await s.start();
  };

  const end = async () => {
    const s = session.current;
    session.current = null;
    await s?.stop();
    setSpeaking(false);
  };

  const toggleMute = () => {
    const next = !muted;
    session.current?.setMuted(next);
    setMuted(next);
  };

  // The interviewer speaks in the member's chosen dashboard voice, else the default one.
  const elevenVoiceId = prefs.voiceId ?? info.defaultVoiceId;
  const elevenVoice = elevenVoiceId ? info.voices.find((v) => v.id === elevenVoiceId)?.name : undefined;
  const connected = status === 'connected';
  const connecting = status === 'connecting';
  const ended = status === 'closed' || status === 'error';
  const orbMode: OrbMode = connecting ? 'connecting' : connected ? (muted ? 'muted' : speaking ? 'speaking' : 'listening') : ended ? 'ended' : 'idle';
  const hasDraft = Boolean(draft.category || draft.description);

  const retryCheck = () => {
    setProblem(null);
    setCheckNonce((n) => n + 1);
  };

  if (!isDemo && problem) {
    return (
      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="card flex flex-col items-center p-8 text-center">
          <BrandImage name="illoVoice" width={320} alt="" className="mb-2 h-44 w-44 object-contain" fallback={<VoiceOrb mode="idle" levels={levels} size={170} className="mb-4" />} />
          <h2 className="text-lg font-bold text-ink">Report by voice</h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
            {problem.kind === 'auth'
              ? 'Your sign-in has expired, so the voice line can’t start. Sign in again, then come back to this report.'
              : `Couldn’t reach the voice line (${problem.detail}). Check your connection and try again, or use the guided form.`}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {problem.kind === 'auth' ? (
              <ButtonLink to="/login" state={{ from: '/report' }} icon={<LogIn className="h-4 w-4" />}>
                Sign in again
              </ButtonLink>
            ) : (
              <Button icon={<RefreshCw className="h-4 w-4" />} onClick={retryCheck}>
                Try again
              </Button>
            )}
            <Button variant="secondary" icon={<Keyboard className="h-4 w-4" />} onClick={onUseForm}>
              Use the guided form
            </Button>
          </div>
        </div>
        <HowItWorks />
      </div>
    );
  }

  if (isDemo || (config && !config.configured)) {
    return (
      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="card flex flex-col items-center p-8 text-center">
          <BrandImage name="illoVoice" width={320} alt="" className="mb-2 h-44 w-44 object-contain" fallback={<VoiceOrb mode="idle" levels={levels} size={170} className="mb-4" />} />
          <h2 className="text-lg font-bold text-ink">Report by voice</h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
            {isDemo
              ? 'The two-way voice interview runs on the connected deployment: an automated interviewer greets you, asks the right follow-up questions, and fills in the report while you talk.'
              : 'Voice reporting isn’t set up on this deployment yet. Use the guided form instead — it works the same way.'}
          </p>
          <Button className="mt-6" icon={<Keyboard className="h-4 w-4" />} onClick={onUseForm}>
            Use the guided form
          </Button>
        </div>
        <HowItWorks />
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
      {/* Conversation */}
      <div className="card flex min-h-[420px] flex-col overflow-hidden sm:min-h-[560px]">
        <div className="relative flex flex-col items-center border-b border-line bg-brand-night px-4 pb-4 pt-5 text-center sm:px-6 sm:pb-6 sm:pt-8">
          <VoiceOrb mode={orbMode} levels={levels} size={wide ? 200 : 132} />
          <p className="mt-3 text-[15px] sm:mt-4 font-semibold text-white">
            {connecting
              ? 'Connecting to the interviewer…'
              : connected
                ? muted
                  ? 'You’re muted'
                  : speaking
                    ? 'Interviewer speaking — interrupt anytime'
                    : 'Listening — describe what you saw'
                : ended
                  ? 'Call ended'
                  : 'Ready when you are'}
          </p>
          <p className="mt-1 text-[12px] text-navy-200">
            {connected
              ? `${mmss(elapsed)}${config?.provider === 'elevenlabs' && elevenVoice ? ` · voice “${elevenVoice}”` : ''}`
              : config
                ? 'Speak naturally — like calling a dispatcher'
                : 'Checking the voice line…'}
          </p>

          <div className="mt-4 flex items-center gap-3 sm:mt-5">
            {connected || connecting ? (
              <>
                <button
                  type="button"
                  onClick={toggleMute}
                  disabled={!connected}
                  className={cn(
                    'flex h-12 w-12 items-center justify-center rounded-full border transition-colors',
                    muted ? 'border-amber-300 bg-amber-400 text-navy-900' : 'border-white/20 bg-white/10 text-white hover:bg-white/15',
                  )}
                  aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                >
                  {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void end()}
                  className="inline-flex h-12 items-center gap-2 rounded-full bg-red-600 px-6 text-sm font-bold text-white shadow-lg shadow-red-900/30 hover:bg-red-700"
                >
                  <PhoneOff className="h-5 w-5" /> End call
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void start()}
                disabled={!config?.configured}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-gold-400 px-7 text-[15px] font-bold text-navy-900 shadow-lg shadow-black/20 transition-transform hover:bg-gold-300 active:scale-[0.98] disabled:cursor-wait disabled:opacity-60"
              >
                <Mic className="h-5 w-5" /> {ended ? 'Start a new call' : 'Start voice interview'}
              </button>
            )}
          </div>
        </div>

        <div ref={scroller} className="scrollbar-thin min-h-[140px] flex-1 space-y-3 overflow-y-auto px-4 py-3 sm:min-h-[180px] sm:px-5 sm:py-4" aria-live="polite">
          {lines.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-6 text-center">
              <ShieldCheck className="mb-2 h-6 w-6 text-accent" />
              <p className="text-[13px] font-semibold text-ink">A two-way conversation, not a form</p>
              <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-muted">
                The interviewer asks what happened, where, and who was involved, then files the report. Your words are transcribed and attached to it.
              </p>
            </div>
          ) : (
            lines.map((l) => (
              <div key={l.id} className={cn('flex', l.role === 'caller' ? 'justify-end' : 'justify-start')}>
                <div
                  className={cn(
                    'max-w-[85%] rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed',
                    l.role === 'caller' ? 'rounded-br-md bg-primary text-primary-ink' : 'rounded-bl-md border border-line bg-surface-2 text-ink',
                    l.live && 'opacity-80',
                  )}
                >
                  {l.role === 'interviewer' && <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-accent-strong">Interviewer</span>}
                  {l.text}
                  {l.live && <span className="ml-1 inline-block h-3 w-1 animate-pulse bg-current align-middle" />}
                </div>
              </div>
            ))
          )}
        </div>

        {error && (
          <div className="border-t border-line p-3">
            <Banner tone="danger">{error}</Banner>
          </div>
        )}
      </div>

      {/* Draft */}
      <div className="space-y-4">
        {onHandsFreeChange && (
          <div className="card space-y-3 p-4">
            <Switch
              checked={handsFree}
              onChange={onHandsFreeChange}
              label={
                <span className="inline-flex items-center gap-1.5">
                  <Radio className="h-4 w-4 text-accent-strong" /> Hands-free patrol auto-send
                </span>
              }
              description="Auto-submits 5 seconds after capture with an audible chime so you don’t need to touch the screen."
            />
            <div className="flex items-center justify-between gap-2 border-t border-line pt-2.5 text-[12px]">
              <span className="flex min-w-0 items-center gap-1.5 text-muted">
                <Crosshair
                  className={cn(
                    'h-3.5 w-3.5 flex-shrink-0',
                    gpsStatus === 'ready'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : gpsStatus === 'outside'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-subtle',
                  )}
                />
                <span className="truncate">
                  {gpsStatus === 'ready'
                    ? `Patrol GPS pin: ${gpsPlace?.address ? shortAddress(gpsPlace.address) : 'Ready inside DMC'}`
                    : gpsStatus === 'locating'
                      ? 'Getting patrol GPS pin…'
                      : gpsStatus === 'outside'
                        ? 'GPS outside DMC district — name a downtown street'
                        : gpsStatus === 'denied'
                          ? 'GPS permission denied — name a downtown street'
                          : 'Patrol GPS unavailable — name a downtown street'}
                </span>
              </span>
              {onRefreshGps && gpsStatus !== 'locating' && (
                <button
                  type="button"
                  onClick={onRefreshGps}
                  className="inline-flex flex-shrink-0 items-center gap-1 font-semibold text-accent-strong hover:underline"
                >
                  <RefreshCw className="h-3 w-3" /> {gpsStatus === 'ready' ? 'Update' : 'Retry'}
                </button>
              )}
            </div>
          </div>
        )}

        {autoIngest?.status === 'countdown' && (() => {
          const remainingMs = Math.max(0, Math.min(autoIngest.totalMs, autoIngest.deadline - countdownNow));
          const secondsLeft = Math.max(1, Math.ceil(remainingMs / 1000));
          const pct = Math.max(0, Math.min(100, (remainingMs / autoIngest.totalMs) * 100));
          return (
            <div
              role="status"
              aria-live="polite"
              className="card overflow-hidden border-emerald-500/40 bg-emerald-50/70 p-4 dark:bg-emerald-950/30"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[14px] font-bold text-ink">
                    Auto-sending report in {secondsLeft}s…
                  </p>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {autoIngest.placeSource === 'gps-fallback'
                      ? 'Using patrol GPS pin inside DMC bounds.'
                      : 'Location pinned inside DMC bounds.'}{' '}
                    Tap Cancel to edit or add photos first.
                  </p>
                </div>
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-emerald-600 font-mono text-sm font-bold text-white tabular">
                  {secondsLeft}
                </span>
              </div>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-emerald-950/15 dark:bg-white/10">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-[width] duration-100 ease-linear dark:bg-emerald-400"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button size="lg" variant="secondary" icon={<X className="h-4 w-4" />} onClick={onCancelAutoIngest}>
                  Cancel
                </Button>
                <Button size="lg" variant="primary" icon={<Send className="h-4 w-4" />} onClick={onSendAutoIngestNow}>
                  Send now
                </Button>
              </div>
            </div>
          );
        })()}

        {autoIngest?.status === 'resolving' && (
          <p className="flex items-center gap-2 text-[13px] text-muted" role="status">
            <LoaderCircle className="h-4 w-4 animate-spin text-accent-strong" /> Pinning location inside DMC district…
          </p>
        )}

        {autoIngest?.status === 'submitting' && (
          <Banner tone="info" title="Submitting patrol report…" icon={<LoaderCircle className="h-4 w-4 animate-spin" />}>
            Saving your voice report to the Operations Center.
          </Banner>
        )}

        {autoIngest?.status === 'needs-location' && (
          <Banner tone="warning" title="Auto-send paused — location needed">
            {autoIngest.hint
              ? `Couldn’t match “${autoIngest.hint}” inside the DMC district and no in-bounds patrol GPS pin is available.`
              : 'A location pin inside the DMC district is required before sending.'}{' '}
            Tap Review &amp; submit to drop a pin.
          </Banner>
        )}

        {autoIngest?.status === 'cancelled' && (
          <p className="text-[13px] text-muted">Auto-send cancelled — review the draft below and submit when ready.</p>
        )}

        {autoIngest?.status === 'error' && (
          <Banner
            tone="danger"
            title="Auto-submit failed"
            action={
              onSendAutoIngestNow ? (
                <Button size="sm" variant="secondary" onClick={onSendAutoIngestNow}>
                  Retry
                </Button>
              ) : undefined
            }
          >
            {autoIngest.message}
          </Banner>
        )}

        <DraftPreview draft={draft} live={connected} />
        {filedCount > 0 && autoIngest?.status !== 'countdown' && autoIngest?.status !== 'submitting' && (
          <p className="flex items-center gap-1.5 text-[13px] text-accent-strong">
            <Sparkles className="h-4 w-4" /> The interviewer filed your report{filedCount > 1 ? ` (${filedCount} updates)` : ''} — review it, add photos and send.
          </p>
        )}
        <Button
          block
          size="lg"
          iconRight={<ArrowRight className="h-4 w-4" />}
          disabled={!hasDraft || autoIngest?.status === 'submitting'}
          onClick={() => {
            onCancelAutoIngest?.();
            void end().then(onReview);
          }}
        >
          Review &amp; submit
        </Button>
        <button type="button" onClick={onUseForm} className="w-full text-center text-[13px] font-medium text-muted hover:text-ink">
          Prefer typing? Switch to the guided form
        </button>
        {role === 'business' && !connected && <HowItWorks compact />}
      </div>
    </div>
  );
}

function HowItWorks({ compact }: { compact?: boolean }) {
  const steps = [
    ['Tap start and allow the microphone', 'The interviewer greets you first.'],
    ['Tell it what you saw', 'It asks short follow-up questions — interrupt any time.'],
    ['Review, add photos, send', 'The report goes straight to downtown officers.'],
  ];
  return (
    <div className={cn('card', compact ? 'p-4' : 'p-6')}>
      <p className="eyebrow mb-3">How it works</p>
      <ol className="space-y-3">
        {steps.map(([title, body], idx) => (
          <li key={title} className="flex gap-3">
            <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-bold text-accent-strong">{idx + 1}</span>
            <span>
              <span className="block text-[14px] font-semibold text-ink">{title}</span>
              <span className="block text-[13px] text-muted">{body}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
