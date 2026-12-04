import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, LoaderCircle, QrCode, RefreshCw, Smartphone } from 'lucide-react';
import {
  applyQrPasskeySession,
  cancelQrPasskeyLogin,
  pollQrPasskeyLogin,
  startQrPasskeyLogin,
  type QrPasskeySession,
} from '../../lib/passkeys';
import { SITE_URL } from '../../lib/supabase';
import { Button } from '../ui/Button';
import { Banner } from '../ui/Feedback';
import { Dialog } from '../ui/Overlay';

type Phase = 'loading' | 'waiting' | 'signing-in' | 'expired' | 'error';

function formatRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

function formatCode(code: string): string {
  return code.length === 4 ? `${code.slice(0, 2)} ${code.slice(2)}` : code;
}

/**
 * Cross-device Passkey QR code dialog.
 * Works on any browser or wall display — even devices without WebAuthn.
 */
export default function PasskeyQrDialog({
  open,
  email,
  onClose,
  onSuccess,
}: {
  open: boolean;
  email?: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [qrSession, setQrSession] = useState<QrPasskeySession | null>(null);
  const [qrPng, setQrPng] = useState<string | null>(null);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const activeSessionRef = useRef<QrPasskeySession | null>(null);
  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
  }, [onSuccess]);

  const cancelCurrent = useCallback(() => {
    const cur = activeSessionRef.current;
    if (cur) {
      activeSessionRef.current = null;
      void cancelQrPasskeyLogin(cur.id, cur.pollSecret);
    }
  }, []);

  const handleClose = useCallback(() => {
    cancelCurrent();
    onClose();
  }, [cancelCurrent, onClose]);

  const regenerate = useCallback(() => {
    cancelCurrent();
    setAttempt((n) => n + 1);
  }, [cancelCurrent]);

  // Start a new QR session whenever the dialog opens or the user refreshes.
  useEffect(() => {
    if (!open) {
      cancelCurrent();
      setQrSession(null);
      setQrPng(null);
      setError('');
      setPhase('loading');
      return;
    }

    let cancelled = false;
    let pollTimer: number | undefined;
    let countdownTimer: number | undefined;
    let transientErrors = 0;

    setPhase('loading');
    setError('');
    setQrPng(null);
    setQrSession(null);

    (async () => {
      try {
        const started = await startQrPasskeyLogin(email);
        if (cancelled) {
          void cancelQrPasskeyLogin(started.id, started.pollSecret);
          return;
        }

        activeSessionRef.current = started;
        setQrSession(started);

        const targetUrl = /^https?:\/\//i.test(started.qrUrl)
          ? started.qrUrl
          : `${SITE_URL || window.location.origin}${started.qrPath}`;

        const QR = await import('qrcode');
        const png = await QR.toDataURL(targetUrl, {
          margin: 1,
          width: 640,
          color: { dark: '#0b1222', light: '#ffffff' },
        });
        if (cancelled) return;

        setQrPng(png);
        setPhase('waiting');

        const expiresAtMs = new Date(started.expiresAt).getTime();
        const updateClock = () => {
          const left = expiresAtMs - Date.now();
          setRemainingMs(Math.max(0, left));
          if (left <= 0 && !cancelled) {
            activeSessionRef.current = null;
            setPhase('expired');
            if (pollTimer) window.clearTimeout(pollTimer);
          }
        };
        updateClock();
        countdownTimer = window.setInterval(updateClock, 1000);

        const poll = async () => {
          if (cancelled) return;
          if (Date.now() >= expiresAtMs) {
            activeSessionRef.current = null;
            setPhase('expired');
            return;
          }
          try {
            const res = await pollQrPasskeyLogin(started.id, started.pollSecret);
            if (cancelled) return;
            transientErrors = 0;

            if (res.status === 'approved') {
              activeSessionRef.current = null;
              setPhase('signing-in');
              await applyQrPasskeySession(res.access_token, res.refresh_token);
              if (!cancelled) onSuccessRef.current();
              return;
            }
            if (res.status === 'expired') {
              activeSessionRef.current = null;
              setPhase('expired');
              return;
            }
          } catch (err) {
            if (cancelled) return;
            transientErrors += 1;
            if (transientErrors >= 5) {
              activeSessionRef.current = null;
              setError(err instanceof Error ? err.message : 'Lost connection while waiting for passkey approval.');
              setPhase('error');
              return;
            }
          }
          if (!cancelled) {
            pollTimer = window.setTimeout(() => void poll(), 2000);
          }
        };

        pollTimer = window.setTimeout(() => void poll(), 2000);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not start QR passkey sign-in.');
        setPhase('error');
      }
    })();

    return () => {
      cancelled = true;
      if (pollTimer) window.clearTimeout(pollTimer);
      if (countdownTimer) window.clearInterval(countdownTimer);
      cancelCurrent();
    };
  }, [open, email, attempt, cancelCurrent]);

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      size="sm"
      icon={<QrCode className="h-5 w-5" />}
      title="Sign in with passkey QR code"
      description="Scan with your phone’s camera and verify with Face ID, Touch ID, or your device passkey."
      footer={
        <>
          {(phase === 'waiting' || phase === 'expired' || phase === 'error') && (
            <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} onClick={regenerate}>
              New code
            </Button>
          )}
          <Button variant="ghost" onClick={handleClose} disabled={phase === 'signing-in'}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center text-center">
        {phase === 'loading' && (
          <div className="flex h-60 w-60 flex-col items-center justify-center gap-3 rounded-2xl border border-line bg-surface-2">
            <LoaderCircle className="h-7 w-7 animate-spin text-accent-strong" />
            <p className="text-[13px] text-muted">Creating QR code…</p>
          </div>
        )}

        {phase === 'waiting' && qrPng && qrSession && (
          <>
            <img
              src={qrPng}
              alt="QR code to sign in with a passkey on your phone"
              className="h-60 w-60 rounded-2xl border border-line bg-white p-2.5 shadow-sm"
            />
            <div className="mt-4 w-full rounded-xl border border-line bg-surface-2 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-subtle">
                Match this code on your phone
              </p>
              <p className="mt-1 font-mono text-2xl font-bold tracking-[0.2em] text-ink">
                {formatCode(qrSession.code)}
              </p>
            </div>
            <p className="mt-4 inline-flex items-center gap-2 text-[13px] text-muted">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
              Waiting for approval · expires in{' '}
              <span className="font-mono font-semibold text-ink">{formatRemaining(remainingMs)}</span>
            </p>
            <p className="mt-2 flex items-center justify-center gap-1.5 text-[12px] text-subtle">
              <Smartphone className="h-3.5 w-3.5 flex-shrink-0" />
              Point your phone’s camera at the code to sign in here.
            </p>
          </>
        )}

        {phase === 'signing-in' && (
          <div className="flex flex-col items-center py-8">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
              <CheckCircle2 className="h-7 w-7" />
            </span>
            <p className="mt-4 text-base font-semibold text-ink">Passkey verified</p>
            <p className="mt-1 flex items-center gap-2 text-sm text-muted">
              <LoaderCircle className="h-4 w-4 animate-spin" /> Signing you in…
            </p>
          </div>
        )}

        {phase === 'expired' && (
          <div className="w-full space-y-4 py-4">
            <Banner tone="warning" title="QR code expired">
              For security, sign-in QR codes expire after 5 minutes. Generate a fresh code to continue.
            </Banner>
            <Button block icon={<RefreshCw className="h-4 w-4" />} onClick={regenerate}>
              Generate new QR code
            </Button>
          </div>
        )}

        {phase === 'error' && (
          <div className="w-full space-y-4 py-4">
            <Banner tone="danger">{error || 'Could not start QR passkey sign-in.'}</Banner>
            <Button block icon={<RefreshCw className="h-4 w-4" />} onClick={regenerate}>
              Try again
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
