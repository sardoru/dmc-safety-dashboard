import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FileText,
  Lock,
  LogOut,
  PhoneCall,
  Scale,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_FRAMEWORK_PILLARS,
  LEGAL_SECTIONS,
  LEGAL_TERMS_VERSION,
  type LegalPillar,
} from '../../data/legal';
import Logo from '../brand/Logo';
import { ROLE_LABEL } from '../layout/nav';
import { Button } from '../ui/Button';
import { Banner } from '../ui/Feedback';
import { cn } from '../../lib/format';

const PILLAR_ICON: Record<LegalPillar['id'], typeof Scale> = {
  terms: FileText,
  privacy: Lock,
  disclaimer: TriangleAlert,
  indemnification: ShieldCheck,
};

/**
 * Mandatory first-sign-in (and version-update) acceptance gate.
 * Signed-in users must affirmatively accept the Terms of Use, Privacy Policy,
 * Emergency & Scanner Disclaimers, and Indemnification before accessing the dashboard.
 */
export default function LegalAcceptanceGate() {
  const { displayName, email, role, isDemo, acceptLegalTerms, signOut } = useAuth();
  const [ackEmergency, setAckEmergency] = useState(false);
  const [ackLegal, setAckLegal] = useState(false);
  const [showFullText, setShowFullText] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');

  const canAccept = ackEmergency && ackLegal && !submitting && !signingOut;

  const handleAccept = async () => {
    if (!canAccept) return;
    setError('');
    setSubmitting(true);
    try {
      await acceptLegalTerms();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not save your acceptance right now. Please try again.',
      );
      setSubmitting(false);
    }
  };

  const handleDecline = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      {/* Top header */}
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <Logo />
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-[13px] font-semibold text-ink">{displayName}</p>
              <p className="text-[11px] text-muted">
                {email ?? (role ? ROLE_LABEL[role] : 'Authorized member')}
                {isDemo ? ' · Demo' : ''}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              loading={signingOut}
              icon={<LogOut className="h-4 w-4" />}
              onClick={() => void handleDecline()}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-4 py-8 sm:px-6 sm:py-10">
        <div className="card overflow-hidden p-0">
          {/* Card hero strip */}
          <div className="bg-brand-night px-6 py-6 text-white sm:px-8">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-400/40 bg-gold-400/15 px-2.5 py-0.5 text-gold-200">
                <Scale className="h-3.5 w-3.5" aria-hidden />
                First-Sign-In Agreement Required
              </span>
              <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 font-mono text-navy-100">
                v{LEGAL_TERMS_VERSION} · Effective {LEGAL_EFFECTIVE_DATE}
              </span>
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-[26px]">
              Terms of Use, Privacy Policy &amp; Legal Protections
            </h1>
            <p className="mt-1.5 text-[14px] leading-relaxed text-navy-100">
              This invite-only platform is exclusively for authorized Downtown Memphis business operators,
              public-safety officers, and invited city or public agencies. Before entering the dashboard, please review
              and accept the binding terms below.
            </p>
          </div>

          <div className="space-y-6 p-6 sm:p-8">
            {/* High-visibility Emergency & Non-Affiliation Box */}
            <div
              role="alert"
              className="rounded-2xl border-2 border-red-500/35 bg-red-50 p-4 text-red-950 dark:border-red-500/35 dark:bg-red-950/35 dark:text-red-100"
            >
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
                  <ShieldAlert className="h-5 w-5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1 space-y-1.5 text-[13px] leading-relaxed">
                  <p className="font-bold uppercase tracking-wide text-red-800 dark:text-red-200">
                    Not for Emergency Use · Not Affiliated With Law Enforcement · Not Official Dispatch
                  </p>
                  <p>
                    This website is <strong>NOT affiliated with any law enforcement or public agency</strong> and is{' '}
                    <strong>NOT an official dispatch channel</strong>. In an emergency, always{' '}
                    <a href="tel:911" className="inline-flex items-center gap-1 font-bold underline">
                      <PhoneCall className="h-3.5 w-3.5" aria-hidden />
                      call 911
                    </a>
                    .
                  </p>
                  <p>
                    <strong>Scanner audio carries no guarantee of timeliness or completeness</strong> and must{' '}
                    <strong>not be relied on for personal safety or emergency response</strong>. Critical details may be
                    delayed or omitted from the broadcast — this platform is solely for the invited community to monitor
                    surrounding incident reports.
                  </p>
                </div>
              </div>
            </div>

            {/* 4-Pillar Platform Legal Framework */}
            <div>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[13px] font-bold uppercase tracking-[0.12em] text-subtle">
                  Platform Legal Framework Summary
                </h2>
                <Link
                  to="/legal"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent-strong hover:underline"
                >
                  Open full Legal Protections page
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {LEGAL_FRAMEWORK_PILLARS.map((pillar) => {
                  const Icon = PILLAR_ICON[pillar.id];
                  return (
                    <div key={pillar.id} className="rounded-2xl border border-line bg-surface-2 p-4">
                      <p className="flex items-center gap-2 text-[14px] font-bold text-ink">
                        <Icon className="h-4 w-4 flex-shrink-0 text-accent-strong" aria-hidden />
                        {pillar.title}
                      </p>
                      <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{pillar.summary}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Expandable inline full terms viewer */}
            <div className="rounded-2xl border border-line bg-surface-2">
              <button
                type="button"
                onClick={() => setShowFullText((v) => !v)}
                aria-expanded={showFullText}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[13px] font-semibold text-ink hover:bg-surface-3/60"
              >
                <span className="inline-flex items-center gap-2">
                  <FileText className="h-4 w-4 text-accent-strong" aria-hidden />
                  Read complete Terms of Use, Privacy Policy, Disclaimers &amp; Indemnification (Sections 01–12)
                </span>
                <ChevronDown
                  className={cn('h-4 w-4 flex-shrink-0 text-muted transition-transform', showFullText && 'rotate-180')}
                  aria-hidden
                />
              </button>

              {showFullText && (
                <div className="scrollbar-thin max-h-80 space-y-5 overflow-y-auto border-t border-line bg-surface px-5 py-4 text-[13px] leading-relaxed text-ink-2">
                  {LEGAL_SECTIONS.map((s) => (
                    <section key={s.id} className="space-y-1.5">
                      <h3 className="font-bold text-ink">
                        {s.number}. {s.title}
                      </h3>
                      {s.paragraphs.map((p, idx) => (
                        <p key={idx} className="text-muted">
                          {p}
                        </p>
                      ))}
                      {s.bullets && (
                        <ul className="space-y-1 pl-1 pt-1">
                          {s.bullets.map((b, idx) => (
                            <li key={idx} className="flex items-start gap-2 text-[12.5px] text-muted">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-accent-strong" aria-hidden />
                              <span>{b}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  ))}
                </div>
              )}
            </div>

            {/* Affirmative Acceptance Checkboxes */}
            <div className="space-y-3 rounded-2xl border border-line-strong bg-surface p-4 sm:p-5">
              <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-subtle">
                Required Acknowledgments
              </p>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl p-2 transition-colors hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={ackEmergency}
                  onChange={(e) => {
                    setAckEmergency(e.target.checked);
                    setError('');
                  }}
                  className="mt-0.5 h-4.5 w-4.5 flex-shrink-0 cursor-pointer rounded border-line-strong accent-[var(--primary)]"
                />
                <span className="text-[13px] leading-relaxed text-ink">
                  I acknowledge that this invite-only platform is{' '}
                  <strong>not affiliated with any law enforcement or government agency</strong>, is{' '}
                  <strong>not an official dispatch channel</strong>, and is <strong>not for emergency use</strong>. I
                  understand scanner audio and incident reports are unvetted, may be delayed or omitted, and must{' '}
                  <strong>never be relied upon for personal safety or emergency response</strong>.
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl p-2 transition-colors hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={ackLegal}
                  onChange={(e) => {
                    setAckLegal(e.target.checked);
                    setError('');
                  }}
                  className="mt-0.5 h-4.5 w-4.5 flex-shrink-0 cursor-pointer rounded border-line-strong accent-[var(--primary)]"
                />
                <span className="text-[13px] leading-relaxed text-ink">
                  I have reviewed and agree to the{' '}
                  <Link
                    to="/legal#terms"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-accent-strong underline underline-offset-2"
                  >
                    Terms of Use
                  </Link>{' '}
                  (personal, non-commercial monitoring only; no guarantee of uptime or accuracy),{' '}
                  <Link
                    to="/legal#privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-accent-strong underline underline-offset-2"
                  >
                    Privacy Policy
                  </Link>{' '}
                  (standard server logs only; live audio streams are not recorded or stored; listener IPs are not
                  tracked for identification),{' '}
                  <Link
                    to="/legal#indemnification"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-accent-strong underline underline-offset-2"
                  >
                    Indemnification &amp; Hold Harmless
                  </Link>
                  , and{' '}
                  <Link
                    to="/legal#liability"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-accent-strong underline underline-offset-2"
                  >
                    Limitation of Liability
                  </Link>
                  . I agree that my <strong>continual use of this platform</strong> constitutes ongoing agreement to all
                  rules, terms, conditions, and services.
                </span>
              </label>
            </div>

            {error && <Banner tone="danger">{error}</Banner>}

            {/* Actions */}
            <div className="flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
              <Button
                variant="secondary"
                size="md"
                loading={signingOut}
                disabled={submitting}
                icon={<LogOut className="h-4 w-4" />}
                onClick={() => void handleDecline()}
              >
                Decline &amp; sign out
              </Button>

              <Button
                variant="primary"
                size="lg"
                loading={submitting}
                disabled={!canAccept}
                icon={<ShieldCheck className="h-4 w-4" />}
                onClick={() => void handleAccept()}
              >
                {submitting ? 'Recording acceptance…' : 'I Accept & Enter Dashboard'}
              </Button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
