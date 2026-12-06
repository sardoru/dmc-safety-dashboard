import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoaderCircle, Pause, Play, RadioTower, Square, Volume2, VolumeX } from 'lucide-react';
import type { Incident } from '../../types';
import { apiFetch } from '../../lib/api';
import { clockTime, cn } from '../../lib/format';
import { isScannerReport } from '../../lib/incidentRows';

interface ScannerAudioClip {
  id: string;
  url: string;
  createdAt: string;
  channel: string;
  durationSeconds?: number;
  transcript?: string;
}

function fmtSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function ClipPlayer({ clip, index, total }: { clip: ScannerAudioClip; index: number; total: number }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(clip.durationSeconds ?? 0);
  const [volume, setVolume] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [failed, setFailed] = useState(false);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      return;
    }
    setFailed(false);
    el.volume = muted ? 0 : volume;
    try {
      await el.play();
    } catch {
      setFailed(true);
    }
  };

  const stop = () => {
    const el = audioRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    setCurrent(0);
    setPlaying(false);
  };

  const seek = (next: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = next;
    setCurrent(next);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (audioRef.current) audioRef.current.volume = next ? 0 : volume;
  };

  const pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

  return (
    <div className="rounded-xl border border-line bg-surface-2 p-3">
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-ink">
          <RadioTower className="h-3.5 w-3.5 flex-shrink-0 text-accent-strong" aria-hidden />
          <span className="truncate">
            {total > 1 ? `Dispatch clip ${index + 1}` : 'Scanner dispatch audio'} · {clip.channel}
          </span>
        </span>
        <span className="flex-shrink-0 font-mono text-[11px] text-subtle tabular">
          {clockTime(new Date(clip.createdAt).getTime())}
        </span>
      </div>

      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void togglePlay()}
          className={cn(
            'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg transition-colors',
            playing ? 'bg-accent text-primary-ink hover:opacity-90' : 'bg-primary text-primary-ink hover:bg-primary-hover',
          )}
          aria-label={playing ? 'Pause dispatch clip' : 'Play dispatch clip'}
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={stop}
          disabled={!playing && current === 0}
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-muted transition-colors hover:text-ink disabled:opacity-40"
          aria-label="Stop dispatch clip"
        >
          <Square className="h-3.5 w-3.5" />
        </button>

        <div className="min-w-0 flex-1">
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(current, duration || 1)}
            onChange={(e) => seek(parseFloat(e.target.value))}
            aria-label="Seek scanner clip"
            className="h-1.5 w-full cursor-pointer accent-[var(--accent)]"
            style={{ backgroundSize: `${pct}% 100%` }}
          />
          <div className="mt-0.5 flex justify-between font-mono text-[11px] text-subtle tabular">
            <span>{fmtSec(current)}</span>
            <span>{duration > 0 ? fmtSec(duration) : '--:--'}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleMute}
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-3 hover:text-ink"
          aria-label={muted ? 'Unmute clip' : 'Mute clip'}
        >
          {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>

        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : volume}
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            setVolume(v);
            setMuted(v === 0);
            if (audioRef.current) audioRef.current.volume = v;
          }}
          aria-label="Clip volume"
          className="hidden h-1 w-16 cursor-pointer accent-[var(--accent)] sm:block"
        />
      </div>

      {failed && <p className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-400">Audio clip could not be played.</p>}

      <audio
        ref={audioRef}
        src={clip.url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
            setDuration(e.currentTarget.duration);
          }
        }}
        onError={() => {
          setPlaying(false);
          setFailed(true);
        }}
      />
    </div>
  );
}

/**
 * Fetches and renders inline audio players for the exact police scanner radio
 * dispatch clip(s) attached to a scanner-logged incident report.
 */
export default function ScannerAudioClips({ incident, isDemo }: { incident: Incident; isDemo: boolean }) {
  const relevant = !isDemo && isScannerReport(incident);
  const [state, setState] = useState<{ reportId: string; clips: ScannerAudioClip[] }>({
    reportId: '',
    clips: [],
  });

  useEffect(() => {
    if (!relevant) return;
    let cancelled = false;
    apiFetch<{ clips?: ScannerAudioClip[] }>(`/api/scanner/audio?reportId=${encodeURIComponent(incident.id)}`)
      .then((res) => {
        if (!cancelled) setState({ reportId: incident.id, clips: res.clips ?? [] });
      })
      .catch(() => {
        if (!cancelled) setState({ reportId: incident.id, clips: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [incident.id, relevant]);

  if (!relevant) return null;
  const loading = state.reportId !== incident.id;
  const clips = loading ? [] : state.clips;

  if (loading) {
    return (
      <section className="border-t border-line px-5 py-4 sm:px-6">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-subtle">Police scanner audio</h3>
        </div>
        <div className="flex items-center gap-2 text-[12px] text-subtle">
          <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> Loading scanner dispatch audio…
        </div>
      </section>
    );
  }

  if (!clips.length) return null;

  return (
    <section className="border-t border-line px-5 py-4 sm:px-6">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-subtle">
          Police scanner audio{clips.length > 1 ? ` · ${clips.length}` : ''}
        </h3>
      </div>
      <div className="space-y-2">
        {clips.map((clip, idx) => (
          <ClipPlayer key={clip.id} clip={clip} index={idx} total={clips.length} />
        ))}
      </div>
      <p className="mt-2.5 text-[11px] leading-snug text-subtle">
        Unofficial, unvetted scanner audio for situational awareness only — not an official dispatch channel and not for
        emergency use or personal safety.{' '}
        <Link to="/legal#disclaimer" className="font-semibold text-muted underline underline-offset-2 hover:text-ink">
          Disclaimer &amp; Terms
        </Link>
      </p>
    </section>
  );
}
