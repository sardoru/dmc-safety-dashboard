import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  CircleCheck,
  CirclePlay,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  QrCode,
  Send,
  ShieldCheck,
  Ticket,
  UserCog,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAppSettings } from '../hooks/useAppSettings';
import { loginWithPasskey, passkeysSupported } from '../lib/passkeys';
import PasskeyQrDialog from '../components/auth/PasskeyQrDialog';
import Logo from '../components/brand/Logo';
import BrandImage from '../components/brand/BrandImage';
import { Button } from '../components/ui/Button';
import { Banner } from '../components/ui/Feedback';
import { homePathFor } from '../components/layout/nav';
import type { Role } from '../types';
import { JOIN_FILM_DURATION } from '../film/filmMeta';
import { formatTime } from '../film/time';

export default function LoginPage() {
  const { session, sendMagicLink, signInWithPassword, sendPasswordReset, isDemo, setDemoRole, role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sending' | 'signing-in' | 'resetting' | 'sent' | 'reset-sent'>('idle');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [error, setError] = useState('');
  const [showQrHint, setShowQrHint] = useState(false);
  // Invite-only: the sign-up gate turned a new address away.
  const [gated, setGated] = useState(false);
  const { settings } = useAppSettings();
  const inviteOnly = settings.signupMode === 'invite';
  const localPasskeysSupported = passkeysSupported();

  useEffect(() => {
    if (session) navigate(from || (role ? homePathFor(role) : '/'), { replace: true });
  }, [session, from, role, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setError('');
    setShowQrHint(false);
    setGated(false);

    if (password) {
      setStatus('signing-in');
      try {
        await signInWithPassword(email, password);
        navigate(from || '/', { replace: true });
      } catch (err) {
        setStatus('idle');
        const message = err instanceof Error ? err.message : '';
        if (/invalid login credentials/i.test(message)) {
          setError(
            'Incorrect email or password. If you usually sign in with an email link or passkey, click “Set / reset password” above to create one.',
          );
        } else {
          setError(message || 'Could not sign in with that password. Try again.');
        }
      }
      return;
    }

    setStatus('sending');
    try {
      await sendMagicLink(email);
      setStatus('sent');
    } catch (err) {
      setStatus('idle');
      const message = err instanceof Error ? err.message : '';
      if (/access code|invitation/i.test(message)) setGated(true);
      else setError(message || 'Could not send the link. Try again.');
    }
  };

  const handleMagicLinkClick = async () => {
    if (!email.trim()) return;
    setError('');
    setShowQrHint(false);
    setGated(false);
    setStatus('sending');
    try {
      await sendMagicLink(email);
      setStatus('sent');
    } catch (err) {
      setStatus('idle');
      const message = err instanceof Error ? err.message : '';
      if (/access code|invitation/i.test(message)) setGated(true);
      else setError(message || 'Could not send the link. Try again.');
    }
  };

  const handlePasswordReset = async () => {
    if (!email.trim()) {
      setError('Enter your work email first, then click “Set / reset password”.');
      return;
    }
    setError('');
    setShowQrHint(false);
    setGated(false);
    setStatus('resetting');
    try {
      await sendPasswordReset(email);
      setStatus('reset-sent');
    } catch (err) {
      setStatus('idle');
      const message = err instanceof Error ? err.message : '';
      setError(message || 'Could not send the password setup link. Try again.');
    }
  };

  const handlePasskey = async () => {
    setError('');
    setShowQrHint(false);
    if (!localPasskeysSupported) {
      setQrOpen(true);
      return;
    }
    setPasskeyBusy(true);
    try {
      await loginWithPasskey(email.trim() ? email : undefined);
      navigate(from || '/', { replace: true });
    } catch (err) {
      setShowQrHint(true);
      setError(err instanceof Error && err.message ? `Passkey sign-in failed: ${err.message}` : 'Passkey sign-in was cancelled or failed.');
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleQrSuccess = () => {
    setQrOpen(false);
    navigate(from || '/', { replace: true });
  };

  const enterDemo = (r: Role) => {
    setDemoRole(r);
    navigate(from || homePathFor(r), { replace: true });
  };

  return (
    <div className="grid min-h-dvh bg-bg lg:grid-cols-[1fr_1.05fr]">
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link to="/" aria-label="Home">
            <Logo />
          </Link>
          <Link to="/" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink">
            <ArrowLeft className="h-4 w-4" /> Home
          </Link>
        </div>

        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-6">
          {isDemo ? (
            <>
              <h1 className="text-3xl font-bold tracking-tight text-ink">Explore the demo</h1>
              <p className="mt-2 text-[15px] text-muted">
                This deployment isn’t connected to a database, so sign-in is simulated. Choose who you want to be — the data is sample data.
              </p>
              <div className="mt-8 space-y-3">
                {(
                  [
                    ['business', 'Business owner', 'Report incidents and follow them', Building2],
                    ['officer', 'Public-safety officer', 'Monitor and respond in the Operations Center', ShieldCheck],
                    ['admin', 'Administrator', 'Manage the team and system', UserCog],
                  ] as const
                ).map(([r, title, body, Icon]) => (
                  <button key={r} onClick={() => enterDemo(r)} className="card flex w-full items-center gap-4 p-4 text-left transition-all hover:border-line-strong hover:shadow-pop">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span>
                      <span className="block font-semibold text-ink">{title}</span>
                      <span className="block text-[13px] text-muted">{body}</span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : status === 'sent' || status === 'reset-sent' ? (
            <div className="text-center">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
                <CircleCheck className="h-8 w-8" />
              </span>
              <h1 className="mt-5 text-2xl font-bold tracking-tight text-ink">Check your inbox</h1>
              {status === 'reset-sent' ? (
                <>
                  <p className="mt-2 text-[15px] text-muted">
                    If <span className="font-semibold text-ink">{email}</span> has an account, we sent a password setup link.
                  </p>
                  <p className="mt-4 text-[13px] text-subtle">
                    Open the email on your phone or laptop to set your password, then come back here and sign in.
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-2 text-[15px] text-muted">
                    We sent a secure sign-in link to <span className="font-semibold text-ink">{email}</span>. It works once and expires in an hour.
                  </p>
                  <p className="mt-4 text-[13px] text-subtle">Open the email on this device and tap “Sign in”. You can close this tab.</p>
                </>
              )}
              <button onClick={() => setStatus('idle')} className="mt-6 text-sm font-semibold text-accent-strong hover:underline">
                Back to sign in
              </button>
            </div>
          ) : (
            <>
              <h1 className="text-3xl font-bold tracking-tight text-ink">Sign in</h1>
              <p className="mt-2 text-[15px] text-muted">
                Invite-only access for authorized Downtown Memphis business operators, public-safety officers, and
                invited city or public agencies. Sign in with a password, email link, or passkey.
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-3">
                <div>
                  <label htmlFor="email" className="label">
                    Work email
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
                    <input
                      id="email"
                      type="email"
                      autoComplete="email webauthn"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setError('');
                        setGated(false);
                      }}
                      placeholder="you@business.com"
                      className="input h-12 pl-10 text-[15px]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label htmlFor="password" className="label !mb-0">
                      Password <span className="font-normal text-subtle">(optional for email link)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => void handlePasswordReset()}
                      disabled={status !== 'idle'}
                      className="text-[12px] font-semibold text-accent-strong hover:underline disabled:opacity-50"
                    >
                      {status === 'resetting' ? 'Sending…' : 'Set / reset password'}
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError('');
                      }}
                      placeholder="Enter password or leave blank for email link"
                      className="input h-12 pl-10 pr-11 text-[15px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-subtle hover:bg-surface-3 hover:text-ink"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <Banner tone="danger">
                    {error}
                    {showQrHint && (
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setShowQrHint(false);
                          setQrOpen(true);
                        }}
                        className="mt-1.5 block font-semibold underline underline-offset-2"
                      >
                        Scan a QR code with your phone instead
                      </button>
                    )}
                  </Banner>
                )}
                {gated && (
                  <Banner tone="warning" title="Membership is by invitation">
                    There’s no account for {email.trim()} yet. Join with an access code, or ask to join and an administrator
                    will review it.
                    <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-semibold">
                      <Link to="/join" state={{ email: email.trim() }} className="underline underline-offset-2">
                        Join with a code
                      </Link>
                      <Link to="/join" state={{ email: email.trim(), ask: true }} className="underline underline-offset-2">
                        Ask to join
                      </Link>
                    </span>
                  </Banner>
                )}

                {password ? (
                  <div className="space-y-2 pt-0.5">
                    <Button
                      type="submit"
                      block
                      size="lg"
                      loading={status === 'signing-in'}
                      disabled={!email.trim() || status === 'sending' || status === 'resetting'}
                      icon={<LogIn className="h-4 w-4" />}
                    >
                      {status === 'signing-in' ? 'Signing in…' : 'Sign in with password'}
                    </Button>
                    <button
                      type="button"
                      onClick={() => void handleMagicLinkClick()}
                      disabled={!email.trim() || status !== 'idle'}
                      className="block w-full py-1 text-center text-[13px] font-semibold text-muted hover:text-ink disabled:opacity-50"
                    >
                      Or email me a sign-in link instead
                    </button>
                  </div>
                ) : (
                  <Button
                    type="submit"
                    block
                    size="lg"
                    loading={status === 'sending'}
                    disabled={!email.trim() || status === 'resetting'}
                    icon={<Send className="h-4 w-4" />}
                  >
                    {status === 'sending' ? 'Sending link…' : 'Email me a sign-in link'}
                  </Button>
                )}
              </form>

              <div className="my-4 flex items-center gap-3 text-[12px] text-subtle">
                <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
              </div>

              {localPasskeysSupported ? (
                <div className="space-y-2.5">
                  <Button
                    variant="secondary"
                    block
                    size="lg"
                    loading={passkeyBusy}
                    icon={<KeyRound className="h-4 w-4 text-accent-strong" />}
                    onClick={() => void handlePasskey()}
                  >
                    Sign in with passkeys
                  </Button>
                  <Button
                    variant="outline"
                    block
                    size="md"
                    disabled={passkeyBusy}
                    icon={<QrCode className="h-4 w-4 text-accent-strong" />}
                    onClick={() => {
                      setError('');
                      setShowQrHint(false);
                      setQrOpen(true);
                    }}
                  >
                    Sign in with passkey QR code
                  </Button>
                </div>
              ) : (
                <div>
                  <Button
                    variant="secondary"
                    block
                    size="lg"
                    icon={<QrCode className="h-4 w-4 text-accent-strong" />}
                    onClick={() => {
                      setError('');
                      setQrOpen(true);
                    }}
                  >
                    Sign in with passkeys
                  </Button>
                  <p className="mt-2 text-center text-[12px] text-subtle">
                    Scan a QR code with your phone’s camera to verify with your passkey.
                  </p>
                </div>
              )}

              <PasskeyQrDialog
                open={qrOpen}
                email={email.trim() || undefined}
                onClose={() => setQrOpen(false)}
                onSuccess={handleQrSuccess}
              />

              <div className="mt-8 space-y-3 border-t border-line pt-6 text-[13px] text-muted">
                <p className="flex gap-2.5">
                  <Ticket className="mt-0.5 h-4 w-4 flex-shrink-0 text-accent-strong" />
                  <span>
                    Have an access code?{' '}
                    <Link to="/join" className="font-semibold text-accent-strong hover:underline">
                      Join with your code
                    </Link>
                    .
                  </span>
                </p>
                <p className="flex gap-2.5">
                  <Building2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-accent-strong" />
                  {inviteOnly ? (
                    <span>
                      New business? Membership is by invitation —{' '}
                      <Link to="/join" state={{ ask: true }} className="font-semibold text-accent-strong hover:underline">
                        ask to join
                      </Link>
                      .
                    </span>
                  ) : (
                    'New business? Entering your email creates your account — set up your storefront right after.'
                  )}
                </p>
                <p className="flex gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0 text-accent-strong" />
                  Public-safety officers: use the email your administrator invited.
                </p>
                {JOIN_FILM_DURATION > 0 && (
                  <p className="flex gap-2.5">
                    <CirclePlay className="mt-0.5 h-4 w-4 flex-shrink-0 text-accent-strong" />
                    {/* A plain link: the film is its own page (how-to-join.html), not a route of this app. */}
                    <a href="/how-to-join" className="font-semibold text-accent-strong hover:underline">
                      New here? Watch how to join · {formatTime(JOIN_FILM_DURATION)}
                    </a>
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <div className="space-y-1.5 text-center text-[11.5px] leading-relaxed text-subtle">
          <p>
            <span className="font-semibold text-red-600 dark:text-red-400">Emergency? Call 911.</span> Not affiliated
            with any law enforcement or government agency and not an official dispatch channel.
          </p>
          <p>
            Password-gated, invite-only platform. Continual use means agreeing to our{' '}
            <Link to="/legal#terms" className="font-semibold text-muted underline underline-offset-2 hover:text-ink">
              Terms of Use
            </Link>
            ,{' '}
            <Link to="/legal#privacy" className="font-semibold text-muted underline underline-offset-2 hover:text-ink">
              Privacy Policy
            </Link>
            ,{' '}
            <Link to="/legal#disclaimer" className="font-semibold text-muted underline underline-offset-2 hover:text-ink">
              Disclaimer
            </Link>
            , and{' '}
            <Link to="/legal#indemnification" className="font-semibold text-muted underline underline-offset-2 hover:text-ink">
              Indemnification
            </Link>
            .
          </p>
        </div>
      </div>

      {/* Visual */}
      <div className="relative hidden overflow-hidden bg-brand-night lg:block">
        <BrandImage name="mainStreet" width={1080} priority alt="" sizes="50vw" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950/90 via-navy-950/30 to-navy-950/10" />
        <div className="absolute inset-x-0 bottom-0 p-12 text-white">
          <p className="max-w-md text-3xl font-bold leading-tight tracking-tight">See it. Say it. Downtown officers see it instantly.</p>
          <p className="mt-3 text-sm text-navy-100">Core Downtown Memphis Safety Dashboard · Memphis, TN</p>
          <div className="mt-8 flex gap-6 text-[13px] text-navy-100">
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> Live operations map
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-gold-400" /> Voice reporting
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
