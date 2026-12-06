import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoaderCircle, Play, RadioTower, RefreshCw, Square, Volume2, VolumeX } from 'lucide-react';
import { trackActivity } from '../lib/activityTracker';
import { cn } from '../lib/format';

const FEED_ID = (import.meta.env.VITE_BROADCASTIFY_FEED_ID as string) || '215';
// Streams inline through our authenticated Railway scanner relay (VITE_BROADCASTIFY_STREAM_URL)
// so Broadcastify Premium audio plays directly inside the page with Play, Stop, Mute, and Volume
// controls — no external popup window needed.
const STREAM_URL =
  ((import.meta.env.VITE_BROADCASTIFY_STREAM_URL as string | undefined) || '').trim() ||
  `https://broadcastify.cdnstream1.com/${FEED_ID}`;

/**
 * Embedded inline Memphis PD / Shelby County Sheriff live police scanner player.
 * Plays directly within the dashboard with Play, Stop, Mute, and Volume controls.
 */
export default function PoliceScanner({ variant = 'card', className }: { variant?: 'card' | 'bar'; className?: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [muted, setMuted] = useState(false);

  const stop = () => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      // Detach and reload so stopping releases the live HTTP stream and resuming starts at live edge.
      el.removeAttribute('src');
      el.load();
    }
    if (playing) {
      trackActivity({
        category: 'scanner',
        eventType: 'scanner.stop',
        actionLabel: `Stopped live Memphis PD scanner (#${FEED_ID})`,
        targetType: 'scanner',
        targetId: FEED_ID,
        targetLabel: `Memphis PD scanner #${FEED_ID}`,
      });
    }
    setPlaying(false);
    setLoading(false);
  };

  const play = async () => {
    const el = audioRef.current;
    if (!el) return;
    setFailed(false);
    setLoading(true);
    try {
      // Cache-busting query ensures browsers reconnect fresh to the live edge instead of stale buffer.
      const sep = STREAM_URL.includes('?') ? '&' : '?';
      el.src = `${STREAM_URL}${sep}t=${Date.now()}`;
      el.volume = muted ? 0 : volume;
      await el.play();
      setPlaying(true);
      trackActivity({
        category: 'scanner',
        eventType: 'scanner.play',
        actionLabel: `Started live Memphis PD scanner (#${FEED_ID})`,
        targetType: 'scanner',
        targetId: FEED_ID,
        targetLabel: `Memphis PD scanner #${FEED_ID}`,
      });
    } catch {
      setFailed(true);
      setPlaying(false);
    } finally {
      setLoading(false);
    }
  };

  const toggle = () => {
    if (playing || loading) stop();
    else void play();
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (audioRef.current) audioRef.current.volume = next ? 0 : volume;
  };

  return (
    <div className={cn(variant === 'card' ? 'card p-3.5' : '', className)}>
      <div className="flex items-center gap-3">
        <span className="relative flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-navy-600 text-gold-300">
          <RadioTower className="h-5 w-5" />
          {playing && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full border-2 border-surface bg-red-500" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-ink">
            <span className="truncate">Memphis PD scanner</span>
            <span className="flex-shrink-0 font-mono text-[11px] font-normal text-subtle">#{FEED_ID}</span>
          </p>
          <p className="truncate text-[12px] text-muted">
            {loading
              ? 'Connecting to live audio…'
              : playing
                ? 'Live · MPD & Shelby County Sheriff'
                : failed
                  ? 'Stream temporarily unavailable — tap retry'
                  : 'MPD & Shelby County Sheriff · inline live audio'}
          </p>
        </div>
        <button
          type="button"
          onClick={toggle}
          className={cn(
            'inline-flex h-10 flex-shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold transition-colors',
            playing
              ? 'bg-red-600 text-white hover:bg-red-700'
              : 'bg-primary text-primary-ink hover:bg-primary-hover',
          )}
          aria-label={playing ? 'Stop scanner' : failed ? 'Retry scanner' : 'Play scanner'}
        >
          {loading ? (
            <LoaderCircle className="h-4 w-4 animate-spin" />
          ) : playing ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Stop</span>
            </>
          ) : failed ? (
            <>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current" />
              <span>Listen</span>
            </>
          )}
        </button>
      </div>

      <div className="mt-2.5 flex items-center gap-2 pl-[52px]">
        <button
          type="button"
          onClick={toggleMute}
          className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-surface-3 hover:text-ink"
          aria-label={muted ? 'Unmute scanner' : 'Mute scanner'}
        >
          {muted || volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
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
          className="h-1 flex-1 cursor-pointer accent-[var(--accent)]"
          aria-label="Scanner volume"
        />
        <span className="w-8 text-right font-mono text-[11px] text-subtle tabular">
          {Math.round((muted ? 0 : volume) * 100)}%
        </span>
      </div>

      <p className="mt-2.5 border-t border-line/70 pt-2 text-[11px] leading-snug text-subtle">
        Unofficial, unvetted scanner audio — transmissions may be delayed or omitted. Not for emergency use or personal
        safety (call 911). Personal, non-commercial monitoring only.{' '}
        <Link to="/legal#disclaimer" className="font-semibold text-muted underline underline-offset-2 hover:text-ink">
          Legal &amp; Disclaimer
        </Link>
      </p>

      <audio
        ref={audioRef}
        preload="none"
        crossOrigin="anonymous"
        onError={() => {
          if (audioRef.current?.getAttribute('src')) {
            setFailed(true);
            setPlaying(false);
            setLoading(false);
          }
        }}
        onPause={() => setPlaying(false)}
        onPlaying={() => {
          setPlaying(true);
          setLoading(false);
          setFailed(false);
        }}
      />
    </div>
  );
}
