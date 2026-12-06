import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCircle2,
  FileText,
  Lock,
  Moon,
  PhoneCall,
  Printer,
  RadioTower,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sun,
  TriangleAlert,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_FRAMEWORK_PILLARS,
  LEGAL_SECTIONS,
  LEGAL_TERMS_VERSION,
  SHORT_NOTICES,
  type LegalPillar,
} from '../data/legal';
import Logo, { LogoMark } from '../components/brand/Logo';
import { homePathFor } from '../components/layout/nav';
import { Button, ButtonLink } from '../components/ui/Button';
import { cn } from '../lib/format';

const PILLAR_ICON: Record<LegalPillar['id'], typeof Scale> = {
  terms: FileText,
  privacy: Lock,
  disclaimer: TriangleAlert,
  indemnification: ShieldCheck,
};

function formatAcceptedDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function LegalPage() {
  const { signedIn, role, termsAccepted, termsAcceptedAt } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();

  useEffect(() => {
    const hash = location.hash.replace(/^#/, '');
    if (!hash) {
      window.scrollTo({ top: 0 });
      return;
    }
    const target = document.getElementById(hash);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash]);

  const acceptedDateLabel = formatAcceptedDate(termsAcceptedAt);
  const backTarget = signedIn && role ? homePathFor(role) : '/';

  return (
    <div className="min-h-dvh bg-bg text-ink">
      {/* Top navigation bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-lg print:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to={backTarget} aria-label="Home" className="flex min-w-0 items-center gap-2.5">
            <span className="sm:hidden">
              <LogoMark />
            </span>
            <span className="truncate text-[15px] font-bold tracking-tight text-ink sm:hidden">Downtown Safety</span>
            <span className="hidden sm:block">
              <Logo />
            </span>
          </Link>

          <div className="flex flex-shrink-0 items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              icon={<Printer className="h-4 w-4" />}
              onClick={() => window.print()}
              className="hidden sm:inline-flex"
            >
              Print / PDF
            </Button>
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-muted hover:bg-surface-2 hover:text-ink"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <ButtonLink to={backTarget} variant="secondary" size="sm" icon={<ArrowLeft className="h-4 w-4" />}>
              {signedIn ? 'Dashboard' : 'Home'}
            </ButtonLink>
          </div>
        </div>
      </header>

      {/* Hero header */}
      <section className="relative overflow-hidden border-b border-line bg-brand-night text-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-400/35 bg-gold-400/15 px-3 py-1 text-gold-200">
              <Scale className="h-3.5 w-3.5" aria-hidden />
              Platform Legal Framework
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-navy-100">
              <Lock className="h-3.5 w-3.5" aria-hidden />
              Invite-Only &amp; Password-Gated
            </span>
            <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1 font-mono text-[11px] text-navy-100">
              Version {LEGAL_TERMS_VERSION} · Effective {LEGAL_EFFECTIVE_DATE}
            </span>
          </div>

          <h1 className="mt-5 max-w-3xl text-balance text-3xl font-bold tracking-tight sm:text-4xl lg:text-[2.6rem]">
            Legal Protections, Terms of Use, Privacy Policy &amp; Disclaimers
          </h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-navy-100">
            Binding rules, liability protections, privacy standards, and emergency disclaimers governing access to the
            Core Downtown Memphis Safety Dashboard (901 Safety) by invited Downtown Memphis business operators,
            public-safety officers, and authorized city or public agencies.
          </p>

          {signedIn && termsAccepted && (
            <div className="mt-5 inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2 text-[13px] font-medium text-emerald-200">
              <BadgeCheck className="h-4 w-4 flex-shrink-0 text-emerald-300" aria-hidden />
              <span>
                You accepted Version {LEGAL_TERMS_VERSION}
                {acceptedDateLabel ? ` on ${acceptedDateLabel}` : ''}. Continual use reaffirms your agreement.
              </span>
            </div>
          )}
        </div>
      </section>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        {/* Critical Emergency & Non-Affiliation Notice */}
        <div
          role="alert"
          className="rounded-2xl border-2 border-red-500/40 bg-red-50 p-5 text-red-950 dark:border-red-500/40 dark:bg-red-950/35 dark:text-red-100"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
              <ShieldAlert className="h-6 w-6" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-base font-bold uppercase tracking-wide text-red-800 dark:text-red-200">
                Critical Notice: Not for Emergency Use · No Law Enforcement Affiliation
              </h2>
              <p className="text-[14px] leading-relaxed">
                <strong>This platform is NOT 911 and is NOT an official dispatch channel.</strong> It is NOT affiliated
                with, endorsed by, or operated by any law enforcement agency, police department, sheriff’s office, fire
                department, or government agency.
              </p>
              <p className="text-[14px] leading-relaxed">
                <strong>Scanner audio carries no guarantee of timeliness or completeness</strong> and must{' '}
                <strong>never be relied upon for personal safety or emergency response</strong>. Critical details may be
                delayed, incomplete, or omitted entirely from the broadcast. This feed is intended solely for the
                invited community to monitor surrounding incident reports.
              </p>
            </div>
            <a
              href="tel:911"
              className="inline-flex h-11 flex-shrink-0 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-bold text-white transition-colors hover:bg-red-700 print:hidden"
            >
              <PhoneCall className="h-4 w-4" aria-hidden />
              Emergency? Call 911
            </a>
          </div>
        </div>

        {/* Platform Legal Framework — 4 Pillars */}
        <section aria-labelledby="framework-heading" className="mt-8">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <p className="eyebrow">At a Glance</p>
              <h2 id="framework-heading" className="mt-1 text-xl font-bold tracking-tight text-ink sm:text-2xl">
                Platform Legal Framework
              </h2>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {LEGAL_FRAMEWORK_PILLARS.map((pillar) => {
              const Icon = PILLAR_ICON[pillar.id];
              return (
                <a
                  key={pillar.id}
                  href={pillar.href}
                  className="card group flex flex-col p-5 transition-all hover:-translate-y-0.5 hover:border-accent hover:shadow-pop"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <h3 className="mt-3.5 text-[15px] font-bold text-ink group-hover:text-accent-strong">
                    {pillar.title}
                  </h3>
                  <p className="mt-1.5 flex-1 text-[13px] leading-relaxed text-muted">{pillar.summary}</p>
                  <span className="mt-3 text-[12px] font-semibold text-accent-strong">Read full section →</span>
                </a>
              );
            })}
          </div>
        </section>

        {/* Mobile Quick-Jump Pills */}
        <nav aria-label="Legal sections" className="mt-8 flex gap-2 overflow-x-auto pb-2 lg:hidden print:hidden">
          {LEGAL_SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className="flex-shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] font-semibold text-muted hover:border-accent hover:text-ink"
            >
              {s.number}. {s.shortTitle}
            </a>
          ))}
        </nav>

        {/* Main 2-column body: sticky TOC + full legal sections */}
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="sticky top-20 hidden space-y-4 lg:block print:hidden">
            <div className="card p-4">
              <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-subtle">Table of Contents</p>
              <ol className="space-y-1">
                {LEGAL_SECTIONS.map((s) => (
                  <li key={s.id}>
                    <a
                      href={`#${s.id}`}
                      className="flex items-baseline gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-ink"
                    >
                      <span className="font-mono text-[11px] text-subtle">{s.number}</span>
                      <span className="truncate">{s.shortTitle}</span>
                    </a>
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-4 text-[12px] leading-relaxed text-muted">
              <p className="flex items-center gap-1.5 font-semibold text-ink">
                <RadioTower className="h-4 w-4 text-accent-strong" aria-hidden />
                Scanner Feed Reminder
              </p>
              <p className="mt-1.5">{SHORT_NOTICES.scannerDisclaimer}</p>
            </div>
          </aside>

          <div className="min-w-0 space-y-6">
            {LEGAL_SECTIONS.map((section) => {
              const isCritical = section.id === 'disclaimer' || section.id === 'non-affiliation';
              return (
                <article
                  key={section.id}
                  id={section.id}
                  className="card scroll-mt-24 p-6 sm:p-7"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-surface-2 font-mono text-[12px] font-bold text-accent-strong">
                      {section.number}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-lg font-bold leading-snug text-ink sm:text-xl">{section.title}</h2>
                    </div>
                  </div>

                  {section.callout && (
                    <div
                      className={cn(
                        'mt-4 rounded-xl border px-4 py-3 text-[13px] font-semibold leading-relaxed',
                        isCritical
                          ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-500/35 dark:bg-red-500/10 dark:text-red-200'
                          : 'border-accent/35 bg-accent-soft/70 text-ink dark:border-gold-400/30 dark:bg-gold-400/10 dark:text-gold-100',
                      )}
                    >
                      {section.callout}
                    </div>
                  )}

                  <div className="mt-4 space-y-3 text-[14px] leading-relaxed text-ink-2">
                    {section.paragraphs.map((p, idx) => (
                      <p key={idx}>{p}</p>
                    ))}
                  </div>

                  {section.bullets && section.bullets.length > 0 && (
                    <ul className="mt-4 space-y-2.5 border-t border-line pt-4">
                      {section.bullets.map((b, idx) => (
                        <li key={idx} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-muted">
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 flex-shrink-0 text-accent-strong"
                            aria-hidden
                          />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}

            {/* Continual-use closing box */}
            <div className="rounded-2xl border border-line-strong bg-surface p-6 text-center">
              <p className="text-[14px] font-semibold text-ink">{SHORT_NOTICES.continualUse}</p>
              <p className="mt-1.5 text-[13px] text-muted">
                Core Downtown Memphis Safety Dashboard (901 Safety) · Version {LEGAL_TERMS_VERSION} · Effective{' '}
                {LEGAL_EFFECTIVE_DATE}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3 print:hidden">
                <ButtonLink to={backTarget} variant="primary" size="md">
                  {signedIn ? 'Return to dashboard' : 'Back to home'}
                </ButtonLink>
                {!signedIn && (
                  <ButtonLink to="/login" variant="secondary" size="md">
                    Authorized sign in
                  </ButtonLink>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
