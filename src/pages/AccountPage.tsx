import { Link, useSearchParams } from 'react-router-dom';
import { BadgeCheck, Crown, KeyRound, LifeBuoy, Scale, ShieldCheck, Ticket, UserPlus } from 'lucide-react';
import { LEGAL_EFFECTIVE_DATE, LEGAL_TERMS_VERSION } from '../data/legal';
import EmergencyContacts from '../components/EmergencyContacts';
import PasskeyManager from '../components/PasskeyManager';
import PasswordCard from '../components/account/PasswordCard';
import ProfileCard from '../components/account/ProfileCard';
import SessionCard from '../components/account/SessionCard';
import StorefrontCard from '../components/account/StorefrontCard';
import VoiceAlertsCard from '../components/account/VoiceAlertsCard';
import PageHeader, { PageContainer } from '../components/layout/PageHeader';
import { Card, CardHeader } from '../components/ui/Card';
import { buttonClasses } from '../components/ui/styles';
import { useAuth } from '../context/AuthContext';

export default function AccountPage() {
  const { role, isDemo, email, isSuperAdmin, termsAccepted, termsAcceptedAt, termsVersion } = useAuth();
  const business = role === 'business';
  const admin = role === 'admin';
  const acceptedLabel = (() => {
    if (!termsAcceptedAt) return null;
    const d = new Date(termsAcceptedAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  })();
  // ?passkey=setup — arrived from an administrator's setup link.
  // ?password=setup — arrived from a password setup / reset email link.
  const [params, setParams] = useSearchParams();
  const setup = !isDemo && params.get('passkey') === 'setup';
  const passwordSetup = !isDemo && params.get('password') === 'setup';
  const endSetup = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('passkey');
        return next;
      },
      { replace: true },
    );
  const endPasswordSetup = () =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('password');
        return next;
      },
      { replace: true },
    );

  const passkeys = (
    <Card>
      <CardHeader
        icon={<KeyRound className="h-[18px] w-[18px]" />}
        title="Passkeys"
        subtitle={isDemo ? undefined : 'Skip the email link on devices you trust.'}
      />
      {isDemo ? (
        <p className="text-[13px] leading-relaxed text-muted">
          Passkeys let you sign in with Face ID, Touch ID or your device PIN instead of waiting for an email link.
          They’re available on the live dashboard.
        </p>
      ) : (
        <PasskeyManager setup={setup} account={email} onSetupDone={endSetup} />
      )}
    </Card>
  );

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Settings"
        title="Your account"
        description={
          business
            ? 'Your profile, storefront, spoken alerts and how you sign in.'
            : 'Your profile, spoken alerts and how you sign in.'
        }
      />

      {setup && <div className="mb-5 max-w-xl">{passkeys}</div>}
      {passwordSetup && (
        <div className="mb-5 max-w-xl">
          <PasswordCard setup onSetupDone={endPasswordSetup} />
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-5">
          {/* Phones: administrators reach this page from the avatar and look for invites here, so it links
              straight to them. (On a desktop the sidebar has Administration.) */}
          {admin && (
            <Card className="lg:hidden">
              <CardHeader
                icon={<ShieldCheck className="h-[18px] w-[18px]" />}
                title="Administration"
                subtitle="Invite people, hand out access codes and manage the team."
              />
              <div className="grid grid-cols-2 gap-2">
                <Link to="/admin#invite" className={buttonClasses({ variant: 'primary', size: 'md', block: true })}>
                  <UserPlus className="h-4 w-4" /> Invite someone
                </Link>
                <Link to="/admin?tab=access" className={buttonClasses({ variant: 'secondary', size: 'md', block: true })}>
                  <Ticket className="h-4 w-4" /> Access codes
                </Link>
              </div>
              {isSuperAdmin && (
                <Link
                  to="/audit"
                  className={buttonClasses({ variant: 'secondary', size: 'md', block: true, className: 'mt-2' })}
                >
                  <Crown className="h-4 w-4 text-accent-strong" /> Owner Super Admin Audit Log
                </Link>
              )}
            </Card>
          )}
          <ProfileCard />
          {business && <StorefrontCard />}
          <VoiceAlertsCard />
        </div>

        <div className="min-w-0 space-y-5">
          {!setup && passkeys}
          {!passwordSetup && <PasswordCard />}

          <Card>
            <CardHeader
              icon={<LifeBuoy className="h-[18px] w-[18px]" />}
              title="Emergency contacts"
              subtitle="This dashboard is not 911. If anyone is in danger, call first."
            />
            <EmergencyContacts />
          </Card>

          <Card>
            <CardHeader
              icon={<Scale className="h-[18px] w-[18px]" />}
              title="Legal protections &amp; agreement"
              subtitle="Invite-only Terms of Use, Privacy Policy, Disclaimer, and Indemnification."
            />
            {termsAccepted && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-200">
                <BadgeCheck className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                <span>
                  Accepted version <span className="font-mono font-semibold">{termsVersion ?? LEGAL_TERMS_VERSION}</span>
                  {acceptedLabel ? ` on ${acceptedLabel}` : ` (effective ${LEGAL_EFFECTIVE_DATE})`}.
                </span>
              </div>
            )}
            <p className="text-[12.5px] leading-relaxed text-muted">
              Not affiliated with any law enforcement or government agency and not an official dispatch channel. Scanner
              audio is unvetted and must not be relied on for emergency response or personal safety. Continual use
              constitutes ongoing agreement to all rules and terms.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link to="/legal" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                Full Legal Protections
              </Link>
              <Link to="/legal#terms" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
                Terms of Use
              </Link>
              <Link to="/legal#privacy" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
                Privacy Policy
              </Link>
              <Link to="/legal#indemnification" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
                Indemnification
              </Link>
            </div>
          </Card>

          <SessionCard />
        </div>
      </div>
    </PageContainer>
  );
}
