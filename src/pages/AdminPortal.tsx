import { useEffect, useMemo, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Activity, Building2, Crown, History, Hourglass, Scale, Server, Ticket, TriangleAlert, Users } from 'lucide-react';
import AccessPanel from '../components/admin/AccessPanel';
import ActivityPanel from '../components/admin/ActivityPanel';
import BusinessDirectory from '../components/admin/BusinessDirectory';
import LegalAgreementsPanel from '../components/admin/LegalAgreementsPanel';
import SuperAdminAuditPanel from '../components/admin/SuperAdminAuditPanel';
import SystemPanel from '../components/admin/SystemPanel';
import TeamPanel from '../components/admin/TeamPanel';
import { countIssues, systemHealth } from '../components/admin/systemHealth';
import { useLiveSessionStatus } from '../components/admin/useLiveSessionStatus';
import { useScannerStatus } from '../components/admin/useScannerStatus';
import { useTeam } from '../components/admin/useTeam';
import PageHeader, { PageContainer } from '../components/layout/PageHeader';
import { ButtonLink } from '../components/ui/Button';
import { Segmented } from '../components/ui/Form';
import { Stat } from '../components/ui/Misc';
import { useAuth } from '../context/AuthContext';
import { useIncidents } from '../context/IncidentContext';
import { RADIO_BRIDGE_ENABLED, useRadio } from '../context/RadioContext';
import { useVoice } from '../context/VoiceContext';
import { useBusinesses } from '../hooks/useBusinesses';
import { useNow } from '../hooks/useNow';
import { plural } from '../lib/format';
import { isOpen } from '../lib/taxonomy';

type Tab = 'team' | 'access' | 'businesses' | 'legal' | 'activity' | 'super-audit' | 'system';

const TAB_LABEL: Record<Tab, string> = {
  team: 'Team',
  access: 'Access',
  businesses: 'Businesses',
  legal: 'Legal Agreements',
  activity: 'Activity',
  'super-audit': 'Owner Audit',
  system: 'System',
};

function parseTab(value: string | null, isSuperAdmin: boolean): Tab {
  if (value === 'super-audit' && isSuperAdmin) return 'super-audit';
  return value === 'access' || value === 'businesses' || value === 'legal' || value === 'activity' || value === 'system'
    ? value
    : 'team';
}

const DAY_MS = 86_400_000;

export default function AdminPortal() {
  const { isDemo, userId, email, isSuperAdmin } = useAuth();
  const { incidents, caps } = useIncidents();
  const { info } = useVoice();
  const { wsStatus, isLive } = useRadio();
  const businesses = useBusinesses();
  const team = useTeam();
  const live = useLiveSessionStatus(!isDemo);
  const scanner = useScannerStatus(!isDemo);
  const now = useNow();

  const [params, setParams] = useSearchParams();
  const tab = parseTab(params.get('tab'), isSuperAdmin);
  const setTab = (next: Tab) => setParams(next === 'team' ? {} : { tab: next }, { replace: true });

  // /admin#invite ("Invite someone" on the Settings page, phones): the Team tab is the default; bring its
  // invite form into view.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash !== '#invite') return;
    const frame = requestAnimationFrame(() => document.getElementById('invite')?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [hash]);

  const lastDay = useMemo(() => {
    const recent = incidents.filter((i) => i.createdAt >= now - DAY_MS);
    return { total: recent.length, open: recent.filter((i) => isOpen(i.status)).length };
  }, [incidents, now]);

  const health = systemHealth({
    isDemo,
    caps,
    live,
    tts: info,
    radio: { enabled: RADIO_BRIDGE_ENABLED, wsStatus, isLive },
    scannerWorker: scanner,
  });
  const issues = countIssues(health);
  const admins = team.members.filter((m) => m.role === 'admin').length;

  const tabOptions: { value: Tab; label: ReactNode; icon?: ReactNode; count?: number }[] = [
    {
      value: 'team',
      label: TAB_LABEL.team,
      icon: <Users className="hidden h-3.5 w-3.5 sm:block" aria-hidden />,
      count: team.loading ? undefined : team.members.length,
    },
    {
      value: 'access',
      label: TAB_LABEL.access,
      icon: <Ticket className="hidden h-3.5 w-3.5 sm:block" aria-hidden />,
    },
    {
      value: 'businesses',
      label: TAB_LABEL.businesses,
      icon: <Building2 className="hidden h-3.5 w-3.5 sm:block" aria-hidden />,
      count: businesses.length,
    },
    {
      value: 'legal',
      label: TAB_LABEL.legal,
      icon: <Scale className="hidden h-3.5 w-3.5 sm:block" aria-hidden />,
    },
    {
      value: 'activity',
      label: TAB_LABEL.activity,
      icon: <History className="hidden h-3.5 w-3.5 sm:block" aria-hidden />,
    },
    ...(isSuperAdmin
      ? [
          {
            value: 'super-audit' as const,
            label: TAB_LABEL['super-audit'],
            icon: <Crown className="hidden h-3.5 w-3.5 text-accent-strong sm:block" aria-hidden />,
          },
        ]
      : []),
    {
      value: 'system',
      label: (
        <>
          {TAB_LABEL.system}
          {issues > 0 && <span className="sr-only">, {plural(issues, 'integration')} need attention</span>}
        </>
      ),
      icon:
        issues > 0 ? (
          <TriangleAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
        ) : (
          <Server className="hidden h-3.5 w-3.5 sm:block" aria-hidden />
        ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Administration"
        title="Team, access & system"
        description="Invite businesses, officers and administrators, hand out access codes, approve requests to join, review member businesses and check every integration."
        actions={
          <ButtonLink to="/legal" variant="secondary" size="sm" icon={<Scale className="h-4 w-4 text-accent-strong" />}>
            Legal, Terms &amp; Privacy
          </ButtonLink>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Officers"
          icon={<Users className="h-3.5 w-3.5" />}
          value={team.loading ? '—' : team.members.length}
          hint={team.loading ? 'Loading…' : admins > 0 ? `Includes ${plural(admins, 'admin')}` : 'No administrators'}
        />
        <Stat
          label="Businesses"
          icon={<Building2 className="h-3.5 w-3.5" />}
          value={businesses.length}
          hint="Registered storefronts"
        />
        <Stat
          label="Pending invites"
          icon={<Hourglass className="h-3.5 w-3.5" />}
          value={team.loading ? '—' : team.invites.length}
          tone={!team.loading && team.invites.length > 0 ? 'accent' : 'default'}
          hint={team.invites.length > 0 ? 'Awaiting first sign-in' : 'None outstanding'}
        />
        <Stat
          label="Reports · 24h"
          icon={<Activity className="h-3.5 w-3.5" />}
          value={lastDay.total}
          hint={
            lastDay.total === 0 ? 'None in the last day' : lastDay.open > 0 ? `${lastDay.open} still open` : 'All closed'
          }
        />
      </div>

      <div className="no-scrollbar -mx-1 mb-5 overflow-x-auto px-1">
        {/* Phones: compact and without counts, so all five sections fit. */}
        <div className="sm:hidden">
          <Segmented<Tab>
            size="sm"
            value={tab}
            onChange={setTab}
            label="Administration sections"
            options={tabOptions.map((o) => ({ ...o, count: undefined }))}
          />
        </div>
        <div className="hidden sm:block">
          <Segmented<Tab> value={tab} onChange={setTab} label="Administration sections" options={tabOptions} />
        </div>
      </div>

      <div role="tabpanel" aria-label={TAB_LABEL[tab]}>
        {tab === 'team' && <TeamPanel team={team} isDemo={isDemo} currentUserId={userId} currentEmail={email} />}
        {tab === 'access' && <AccessPanel />}
        {tab === 'businesses' && <BusinessDirectory businesses={businesses} />}
        {tab === 'legal' && <LegalAgreementsPanel />}
        {tab === 'activity' && <ActivityPanel />}
        {tab === 'super-audit' && isSuperAdmin && <SuperAdminAuditPanel />}
        {tab === 'system' && <SystemPanel health={health} live={live} scanner={scanner} />}
      </div>
    </PageContainer>
  );
}
