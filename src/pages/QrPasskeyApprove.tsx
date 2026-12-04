import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CircleCheck, KeyRound, LoaderCircle, MonitorSmartphone, TriangleAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  approveQrPasskeyLogin,
  inspectQrPasskeyLogin,
  passkeysSupported,
} from '../lib/passkeys';
import { LogoMark } from '../components/brand/Logo';
import { Button, ButtonLink } from '../components/ui/Button';
import { Banner } from '../components/ui/Feedback';

type Phase = 'loading' | 'ready' | 'approving' | 'approved' | 'invalid';

function parseSessionParam(raw: string | null): { id: string; token: string } | null {
  if (!raw) return null;
  const dot = raw.indexOf('.');
  if (dot <= 0 || dot === raw.length - 1) return null;
  const id = raw.slice(0, dot).trim();
  const token = raw.slice(dot + 1).trim();
  return id && token ? { id, token } : null;
}

function formatCode(code: string): string {
  return code.length === 4 ? `${code.slice(0, 2)} ${code.slice(2)}` : code;
}

/**
 * Phone-side landing page for Passkey QR code sign-in (/auth/qr?s=<id>.<token>).
 * Verifies the user's passkey via WebAuthn on this device and signs in the waiting screen.
 */
export default function QrPasskeyApprove() {
  const [params] = useSearchParams();
  const { signedIn } = useAuth();
  const parsed = parseSessionParam(params.get('s'));
  const sessionId = parsed?.id ?? null;
  const sessionToken = parsed?.token ?? null;

  const [phase, setPhase] = useState<Phase>(parsed ? 'loading' : 'invalid');
  const [code, setCode] = useState('');
  const [error, setError] = useState(
    parsed ? '' : 'This QR sign-in link is incomplete. Scan a fresh QR code from the sign-in screen.',
  );

  useEffect(() => {
    if (!sessionId || !sessionToken) return;
    let cancelled = false;
    inspectQrPasskeyLogin(sessionId, sessionToken)
      .then((info) => {
        if (cancelled) return;
        setCode(info.code);
        setError('');
        setPhase('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : 'This QR code has expired or was already used. Generate a new code on the other screen.',
        );
        setPhase('invalid');
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, sessionToken]);

  const handleApprove = async () => {
    if (!sessionId || !sessionToken) return;
    setError('');
    setPhase('approving');
    try {
      await approveQrPasskeyLogin(sessionId, sessionToken);
      setPhase('approved');
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Passkey verification was cancelled or failed.';
      setError(msg);
      setPhase('ready');
    }
  };

  const supported = passkeysSupported();

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
      <div className="card w-full max-w-md p-7 text-center">
        <LogoMark className="mx-auto mb-5 h-12 w-12" />

        {phase === 'loading' && (
          <div className="py-6">
            <LoaderCircle className="mx-auto h-7 w-7 animate-spin text-accent-strong" />
            <p className="mt-3 text-sm text-muted">Checking QR sign-in request…</p>
          </div>
        )}

        {phase === 'invalid' && (
          <>
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-400/10 dark:text-amber-300">
              <TriangleAlert className="h-6 w-6" />
            </span>
            <h1 className="text-xl font-bold text-ink">QR code unavailable</h1>
            <p className="mt-2 text-sm text-muted">{error}</p>
            <ButtonLink to="/login" block className="mt-6">
              Go to sign in
            </ButtonLink>
          </>
        )}

        {(phase === 'ready' || phase === 'approving') && (
          <>
            <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
              <MonitorSmartphone className="h-6 w-6" />
            </span>
            <h1 className="text-xl font-bold tracking-tight text-ink">Sign in on another screen</h1>
            <p className="mt-2 text-sm text-muted">
              Confirm the code below matches the screen in front of you, then verify with your passkey.
            </p>

            <div className="mt-5 rounded-2xl border border-line bg-surface-2 px-4 py-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-subtle">
                Verification code
              </p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-[0.22em] text-ink">
                {formatCode(code)}
              </p>
            </div>

            {!supported ? (
              <div className="mt-5 text-left">
                <Banner tone="warning" title="Browser doesn’t support passkeys">
                  Open this QR link in Safari or Chrome on a device where your passkey is saved.
                </Banner>
              </div>
            ) : (
              <>
                {error && (
                  <div className="mt-4 text-left">
                    <Banner tone="danger">{error}</Banner>
                  </div>
                )}
                <Button
                  block
                  size="lg"
                  className="mt-5"
                  loading={phase === 'approving'}
                  icon={<KeyRound className="h-4 w-4" />}
                  onClick={() => void handleApprove()}
                >
                  {phase === 'approving' ? 'Verifying passkey…' : 'Approve with passkey'}
                </Button>
              </>
            )}

            <p className="mt-5 text-[12px] text-subtle">
              Don’t recognize this request? Just close this page — nothing will be signed in.
            </p>

            <p className="mt-3 text-[12px] text-muted">
              {signedIn ? (
                <>
                  No passkey on this phone yet?{' '}
                  <Link to="/account?passkey=setup" className="font-semibold text-accent-strong hover:underline">
                    Add a passkey first
                  </Link>
                  .
                </>
              ) : (
                <>
                  Need to set up a passkey first?{' '}
                  <Link to="/login" className="font-semibold text-accent-strong hover:underline">
                    Sign in on this phone
                  </Link>
                  .
                </>
              )}
            </p>
          </>
        )}

        {phase === 'approved' && (
          <>
            <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
              <CircleCheck className="h-7 w-7" />
            </span>
            <h1 className="text-xl font-bold tracking-tight text-ink">Signed in on the other screen</h1>
            <p className="mt-2 text-sm text-muted">
              Your passkey was verified. The dashboard is opening on your other screen now — you can close this page.
            </p>
            <ButtonLink to="/" variant="secondary" block className="mt-6">
              Open dashboard on this device
            </ButtonLink>
          </>
        )}
      </div>
    </div>
  );
}
