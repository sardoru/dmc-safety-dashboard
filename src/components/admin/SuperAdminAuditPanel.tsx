import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Clock,
  Crown,
  Download,
  FileJson,
  Filter,
  History,
  MousePointerClick,
  Navigation,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNow } from '../../hooks/useNow';
import { apiFetch } from '../../lib/api';
import {
  loadDemoAuditRows,
  type ActivityCategory,
  type SuperAdminAuditResponse,
  type SuperAdminAuditRow,
  type SuperAdminUserRollup,
} from '../../lib/activityTracker';
import { cn, timeAgo } from '../../lib/format';
import { SUPER_ADMIN_EMAIL } from '../../lib/superAdmin';
import { supabase } from '../../lib/supabase';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Banner, EmptyState } from '../ui/Feedback';
import { Segmented } from '../ui/Form';
import { Avatar, LiveDot, Stat } from '../ui/Misc';
import ListSkeleton from './ListSkeleton';

type TimeWindow = '24' | '72' | '168' | '720' | 'all';
type CategoryFilter = 'all' | ActivityCategory;

const WINDOWS: { value: TimeWindow; label: string }[] = [
  { value: '24', label: '24h' },
  { value: '72', label: '72h' },
  { value: '168', label: '7d' },
  { value: '720', label: '30d' },
  { value: 'all', label: 'All' },
];

const CATEGORIES: { value: CategoryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'click', label: 'Clicks' },
  { value: 'navigation', label: 'Navigation' },
  { value: 'submission', label: 'Submissions' },
  { value: 'incident', label: 'Incidents' },
  { value: 'bolo', label: 'BOLOs' },
  { value: 'auth', label: 'Auth' },
  { value: 'legal', label: 'Legal' },
  { value: 'scanner', label: 'Scanner' },
  { value: 'profile', label: 'Profile' },
  { value: 'admin', label: 'Admin' },
];

const CATEGORY_STYLE: Record<ActivityCategory, string> = {
  click: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/25',
  navigation: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-500/15 dark:text-slate-300 dark:border-slate-500/25',
  submission: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/25',
  incident: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/25',
  bolo: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/25',
  auth: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/25',
  legal: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:border-violet-500/25',
  scanner: 'bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-500/10 dark:text-cyan-300 dark:border-cyan-500/25',
  profile: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/10 dark:text-teal-300 dark:border-teal-500/25',
  admin: 'bg-gold-50 text-gold-800 border-gold-200 dark:bg-gold-500/15 dark:text-gold-200 dark:border-gold-400/30',
  system: 'bg-surface-3 text-muted border-line',
};

function buildDemoResponse(
  allRows: SuperAdminAuditRow[],
  opts: { user: string; category: CategoryFilter; sessionId: string; search: string; hours: TimeWindow },
): SuperAdminAuditResponse {
  const now = Date.now();
  const windowRows =
    opts.hours === 'all'
      ? allRows
      : allRows.filter((r) => Date.parse(r.created_at) >= now - Number(opts.hours) * 3_600_000);

  const dayCutoff = now - 86_400_000;
  let clicks = 0;
  let submissions = 0;
  let navigations = 0;
  let authEvents = 0;
  let adminEvents = 0;
  let last24h = 0;
  const byUser = new Map<string, SuperAdminUserRollup>();

  for (const r of windowRows) {
    if (r.category === 'click') clicks++;
    else if (r.category === 'submission' || r.category === 'incident' || r.category === 'bolo') submissions++;
    else if (r.category === 'navigation') navigations++;
    else if (r.category === 'auth' || r.category === 'legal') authEvents++;
    else if (r.category === 'admin') adminEvents++;
    if (Date.parse(r.created_at) >= dayCutoff) last24h++;

    const key = r.user_id || (r.user_email ?? '').toLowerCase() || r.user_name || 'system';
    const existing = byUser.get(key);
    if (!existing) {
      byUser.set(key, {
        key,
        userId: r.user_id,
        email: r.user_email,
        name: r.user_name || r.user_email || 'System',
        role: r.user_role,
        totalEvents: 1,
        clicks: r.category === 'click' ? 1 : 0,
        submissions: r.category === 'submission' || r.category === 'incident' || r.category === 'bolo' ? 1 : 0,
        navigations: r.category === 'navigation' ? 1 : 0,
        lastSeenAt: r.created_at,
      });
    } else {
      existing.totalEvents++;
      if (r.category === 'click') existing.clicks++;
      if (r.category === 'submission' || r.category === 'incident' || r.category === 'bolo') existing.submissions++;
      if (r.category === 'navigation') existing.navigations++;
      if (r.created_at > existing.lastSeenAt) existing.lastSeenAt = r.created_at;
    }
  }

  const needle = opts.search.trim().toLowerCase();
  const filtered = windowRows.filter((r) => {
    if (opts.user) {
      const target = opts.user.toLowerCase();
      if (r.user_id !== opts.user && (r.user_email ?? '').toLowerCase() !== target && (r.user_name ?? '').toLowerCase() !== target) {
        return false;
      }
    }
    if (opts.category !== 'all' && r.category !== opts.category) return false;
    if (opts.sessionId && r.session_id !== opts.sessionId) return false;
    if (needle) {
      const hay = [
        r.user_email,
        r.user_name,
        r.user_role,
        r.category,
        r.event_type,
        r.action_label,
        r.path,
        r.target_label,
        r.target_id,
        r.session_id,
        JSON.stringify(r.meta ?? {}),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const users = Array.from(byUser.values()).sort((a, b) => (b.lastSeenAt > a.lastSeenAt ? 1 : -1));
  return {
    entries: filtered,
    total: filtered.length,
    summary: {
      totalEvents: windowRows.length,
      uniqueUsers: users.length,
      clicks,
      submissions,
      navigations,
      authEvents,
      adminEvents,
      last24h,
    },
    users,
    migrationPending: false,
  };
}

function downloadBlob(content: string, mime: string, filename: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export default function SuperAdminAuditPanel() {
  const { isDemo, isSuperAdmin } = useAuth();
  const now = useNow();

  const [hours, setHours] = useState<TimeWindow>('168');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [selectedUser, setSelectedUser] = useState<string>('');
  const [selectedSession, setSelectedSession] = useState<string>('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(100);
  const [livePoll, setLivePoll] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [data, setData] = useState<SuperAdminAuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Debounce free-text search slightly for responsive filtering.
  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchInput.trim()), 200);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const buildQueryString = useCallback(
    (overrides?: { format?: 'csv' | 'json'; limit?: number }) => {
      const params = new URLSearchParams();
      params.set('hours', hours);
      if (category !== 'all') params.set('category', category);
      if (selectedUser) params.set('user', selectedUser);
      if (selectedSession) params.set('sessionId', selectedSession);
      if (search) params.set('search', search);
      params.set('limit', String(overrides?.limit ?? limit));
      if (overrides?.format) params.set('format', overrides.format);
      return params.toString();
    },
    [hours, category, selectedUser, selectedSession, search, limit],
  );

  const load = useCallback(
    async (silent = false) => {
      if (!isSuperAdmin) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        if (isDemo) {
          const demoRows = loadDemoAuditRows();
          setData(buildDemoResponse(demoRows, { user: selectedUser, category, sessionId: selectedSession, search, hours }));
        } else {
          const res = await apiFetch<SuperAdminAuditResponse>(`/api/admin/audit-log?${buildQueryString()}`);
          setData(res);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load the Super Admin audit log.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isSuperAdmin, isDemo, selectedUser, category, selectedSession, search, hours, buildQueryString],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    if (!livePoll || !isSuperAdmin) return;
    const t = window.setInterval(() => void load(true), 10_000);
    return () => window.clearInterval(t);
  }, [livePoll, isSuperAdmin, load]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const dateStamp = new Date().toISOString().slice(0, 10);
      if (isDemo) {
        const rows = data?.entries ?? [];
        const header = ['timestamp', 'user_name', 'user_email', 'user_role', 'category', 'event_type', 'action_label', 'path', 'target_type', 'target_id', 'target_label', 'session_id', 'meta'];
        const csv = [
          header.join(','),
          ...rows.map((r) =>
            [r.created_at, r.user_name, r.user_email, r.user_role, r.category, r.event_type, r.action_label, r.path, r.target_type, r.target_id, r.target_label, r.session_id, JSON.stringify(r.meta ?? {})]
              .map(csvCell)
              .join(','),
          ),
        ].join('\r\n');
        downloadBlob(csv, 'text/csv;charset=utf-8', `dmc-super-admin-audit-${dateStamp}.csv`);
        return;
      }

      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      const res = await fetch(`/api/admin/audit-log?${buildQueryString({ format: 'csv', limit: 500 })}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const text = await res.text();
      downloadBlob(text, 'text/csv;charset=utf-8', `dmc-super-admin-audit-${dateStamp}.csv`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export CSV.');
    } finally {
      setExporting(false);
    }
  };

  const exportJson = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadBlob(
      JSON.stringify(data?.entries ?? [], null, 2),
      'application/json;charset=utf-8',
      `dmc-super-admin-audit-${dateStamp}.json`,
    );
  };

  const activeFilters = Boolean(selectedUser || selectedSession || category !== 'all' || search);
  const clearFilters = () => {
    setSelectedUser('');
    setSelectedSession('');
    setCategory('all');
    setSearchInput('');
    setSearch('');
  };

  const selectedUserObj = useMemo(
    () =>
      data?.users.find(
        (u) =>
          (u.userId && u.userId === selectedUser) ||
          (u.email && u.email.toLowerCase() === selectedUser.toLowerCase()) ||
          u.name.toLowerCase() === selectedUser.toLowerCase(),
      ) ?? null,
    [data?.users, selectedUser],
  );

  if (!isSuperAdmin) {
    return (
      <Banner tone="danger" title="Owner Super Admin access required">
        This audit log is restricted exclusively to the platform owner account ({SUPER_ADMIN_EMAIL}).
      </Banner>
    );
  }

  const summary = data?.summary;
  const entries = data?.entries ?? [];
  const users = data?.users ?? [];

  return (
    <div className="space-y-5">
      {/* Owner Exclusive Security Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold-400/40 bg-brand-night px-5 py-4 text-white">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-gold-400/20 text-gold-300">
            <Crown className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-bold tracking-tight">Super Admin Owner Audit Log</h2>
              <span className="rounded-full border border-gold-400/40 bg-gold-400/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-gold-200">
                {SUPER_ADMIN_EMAIL} ONLY
              </span>
            </div>
            <p className="mt-0.5 text-[12.5px] text-navy-100">
              Immutable, append-only record of every user’s clicks, page views, form submissions, incident reports, BOLOs,
              scanner playback, legal acceptances, and administrative actions. Invisible to all other accounts.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLivePoll((v) => !v)}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[12px] font-semibold transition-colors',
              livePoll
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                : 'border-white/20 bg-white/5 text-navy-100 hover:bg-white/10',
            )}
          >
            {livePoll ? <LiveDot /> : <Clock className="h-3.5 w-3.5" aria-hidden />}
            {livePoll ? 'Live · 10s' : 'Paused'}
          </button>
          <Button
            variant="secondary"
            size="sm"
            loading={refreshing}
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void load(true)}
          >
            Refresh
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={exporting}
            icon={<Download className="h-3.5 w-3.5" />}
            onClick={() => void exportCsv()}
          >
            CSV
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<FileJson className="h-3.5 w-3.5" />}
            onClick={exportJson}
          >
            JSON
          </Button>
        </div>
      </div>

      {data?.migrationPending && (
        <Banner tone="warning" title="Run migration 0012_super_admin_audit_log.sql to enable full click & submission capture">
          Currently showing legacy administrative audit entries. Apply{' '}
          <code className="font-mono text-[12px]">supabase/migrations/0012_super_admin_audit_log.sql</code> in Supabase to
          activate full per-user click, navigation, and database-trigger tracking.
        </Banner>
      )}

      {error && (
        <Banner tone="danger" title="Audit log error">
          {error}
        </Banner>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat
          label="Total Events"
          icon={<Activity className="h-3.5 w-3.5" />}
          value={loading ? '—' : (summary?.totalEvents ?? 0)}
          hint={summary ? `${summary.last24h} in last 24h` : undefined}
        />
        <Stat
          label="Active Users"
          icon={<Users className="h-3.5 w-3.5" />}
          value={loading ? '—' : (summary?.uniqueUsers ?? 0)}
          hint="Distinct accounts"
        />
        <Stat
          label="UI Clicks"
          icon={<MousePointerClick className="h-3.5 w-3.5" />}
          value={loading ? '—' : (summary?.clicks ?? 0)}
          hint="Interactive clicks"
        />
        <Stat
          label="Submissions"
          icon={<Send className="h-3.5 w-3.5" />}
          value={loading ? '—' : (summary?.submissions ?? 0)}
          tone={(summary?.submissions ?? 0) > 0 ? 'accent' : 'default'}
          hint="Forms, reports, BOLOs"
        />
        <Stat
          label="Navigations"
          icon={<Navigation className="h-3.5 w-3.5" />}
          value={loading ? '—' : (summary?.navigations ?? 0)}
          hint="Page views"
        />
        <Stat
          label="Auth & Admin"
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          value={loading ? '—' : (summary?.authEvents ?? 0) + (summary?.adminEvents ?? 0)}
          hint={summary ? `${summary.authEvents} auth · ${summary.adminEvents} admin` : undefined}
        />
      </div>

      {/* Main layout: Per-User Roster + Full Filterable Event Stream */}
      <div className="grid items-start gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
        {/* Per-User Activity Roster */}
        <Card padded={false} className="overflow-hidden">
          <div className="border-b border-line p-4">
            <CardHeader
              icon={<UserCheck className="h-[18px] w-[18px]" />}
              title="Users & Activity"
              subtitle="Click any user to inspect all their actions"
              flush
            />
          </div>
          <div className="max-h-[460px] overflow-y-auto divide-y divide-line">
            <button
              type="button"
              onClick={() => setSelectedUser('')}
              className={cn(
                'flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-[13px] transition-colors hover:bg-surface-2',
                !selectedUser && 'bg-accent-soft font-semibold text-ink',
              )}
            >
              <span className="flex items-center gap-2">
                <Users className="h-4 w-4 text-accent-strong" aria-hidden />
                All users
              </span>
              <span className="rounded-full bg-surface-3 px-2 py-0.5 font-mono text-[11px] font-semibold text-muted tabular">
                {summary?.totalEvents ?? 0}
              </span>
            </button>

            {loading ? (
              <div className="p-3">
                <ListSkeleton rows={4} />
              </div>
            ) : users.length === 0 ? (
              <p className="px-4 py-6 text-center text-[12.5px] text-muted">No user activity in this time window.</p>
            ) : (
              users.map((u) => {
                const value = u.userId || u.email || u.name;
                const active = selectedUser === value;
                return (
                  <button
                    key={u.key}
                    type="button"
                    onClick={() => setSelectedUser(active ? '' : value)}
                    className={cn(
                      'flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-surface-2',
                      active && 'bg-accent-soft hover:bg-accent-soft',
                    )}
                  >
                    <Avatar name={u.name} size="sm" className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[13px] font-semibold text-ink">{u.name}</p>
                        <span className="flex-shrink-0 font-mono text-[11px] font-semibold text-accent-strong tabular">
                          {u.totalEvents}
                        </span>
                      </div>
                      {u.email && <p className="truncate text-[11.5px] text-muted">{u.email}</p>}
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-subtle">
                        {u.role && <span className="uppercase font-semibold">{u.role}</span>}
                        <span>· {u.clicks} clicks</span>
                        <span>· {u.submissions} subs</span>
                        <span>· {timeAgo(Date.parse(u.lastSeenAt), now)}</span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Event Stream Card */}
        <Card padded={false} className="overflow-hidden">
          {/* Controls Header */}
          <div className="space-y-3 border-b border-line p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search user email, click label, path, event type, session…"
                  className="input h-10 pl-9 pr-8 text-[13px]"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setSearch('');
                    }}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-subtle hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <Segmented<TimeWindow> size="sm" label="Time window" value={hours} onChange={setHours} options={WINDOWS} />
            </div>

            {/* Category filter chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-subtle">
                <Filter className="h-3 w-3" aria-hidden />
                Type:
              </span>
              {CATEGORIES.map((c) => {
                const active = category === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setCategory(c.value)}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                      active
                        ? 'border-primary bg-primary text-primary-ink'
                        : 'border-line bg-surface-2 text-muted hover:border-line-strong hover:text-ink',
                    )}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>

            {/* Active Filter Pills */}
            {activeFilters && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[12px]">
                {selectedUser && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 font-semibold text-ink">
                    User: {selectedUserObj?.email ?? selectedUserObj?.name ?? selectedUser}
                    <button type="button" onClick={() => setSelectedUser('')} aria-label="Remove user filter">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
                {selectedSession && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                    Session: {selectedSession}
                    <button type="button" onClick={() => setSelectedSession('')} aria-label="Remove session filter">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-[12px] font-semibold text-accent-strong hover:underline"
                >
                  Clear all filters
                </button>
                <span className="ml-auto text-[12px] text-subtle tabular">
                  Showing {entries.length} of {data?.total ?? 0} matching events
                </span>
              </div>
            )}
          </div>

          {/* Audit Rows */}
          {loading ? (
            <div className="p-5">
              <ListSkeleton rows={6} />
            </div>
          ) : entries.length === 0 ? (
            <EmptyState
              compact
              icon={<History className="h-6 w-6" />}
              title="No matching activity"
              body={
                activeFilters
                  ? 'Try clearing a filter or expanding the time window.'
                  : 'User clicks, page views, submissions, and admin actions will appear here in real time.'
              }
              action={
                activeFilters ? (
                  <Button variant="secondary" size="sm" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <ol className="divide-y divide-line">
                {entries.map((row) => {
                  const open = expandedId === row.id;
                  const ts = Date.parse(row.created_at);
                  const catClass = CATEGORY_STYLE[row.category] ?? CATEGORY_STYLE.system;
                  return (
                    <li key={row.id} className={cn(open && 'bg-surface-2/70')}>
                      <button
                        type="button"
                        onClick={() => setExpandedId(open ? null : row.id)}
                        aria-expanded={open}
                        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2 sm:px-5"
                      >
                        <span className="mt-1 text-subtle">
                          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </span>
                        <Avatar name={row.user_name || row.user_email || 'System'} size="sm" className="mt-0.5 hidden sm:flex" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={cn('inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide', catClass)}>
                              {row.category}
                            </span>
                            <span className="text-[13px] font-semibold text-ink">
                              {row.user_name || row.user_email || 'System'}
                            </span>
                            {row.user_email && (
                              <span className="truncate text-[12px] text-muted">({row.user_email})</span>
                            )}
                            {row.user_role && (
                              <span className="rounded bg-surface-3 px-1.5 py-0.5 text-[10px] font-bold uppercase text-subtle">
                                {row.user_role}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[13px] leading-snug text-ink-2">{row.action_label}</p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-subtle">
                            <span className="font-mono">{row.event_type}</span>
                            {row.path && <span className="font-mono text-muted">{row.path}</span>}
                            {row.session_id && (
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Radio className="h-2.5 w-2.5" aria-hidden />
                                {row.session_id}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex-shrink-0 text-right">
                          <p className="text-[12px] font-medium text-muted tabular">
                            {Number.isFinite(ts) ? timeAgo(ts, now) : ''}
                          </p>
                          <p className="mt-0.5 font-mono text-[10.5px] text-subtle tabular">
                            {Number.isFinite(ts)
                              ? new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })
                              : ''}
                          </p>
                        </div>
                      </button>

                      {open && (
                        <div className="border-t border-line/70 bg-surface-2/80 px-5 py-4 pl-11 text-[12px]">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <div>
                              <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Exact Timestamp</p>
                              <p className="mt-0.5 font-mono text-ink">{new Date(row.created_at).toLocaleString()}</p>
                            </div>
                            <div>
                              <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Event Type</p>
                              <p className="mt-0.5 font-mono text-ink">{row.event_type}</p>
                            </div>
                            <div>
                              <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Session ID</p>
                              <p className="mt-0.5 font-mono text-ink">{row.session_id ?? '—'}</p>
                            </div>
                            <div>
                              <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Target</p>
                              <p className="mt-0.5 text-ink wrap-anywhere">
                                {[row.target_type, row.target_label || row.target_id].filter(Boolean).join(' · ') || '—'}
                              </p>
                            </div>
                            <div className="sm:col-span-2">
                              <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Device / User Agent</p>
                              <p className="mt-0.5 truncate text-muted" title={row.user_agent ?? undefined}>
                                {row.user_agent ?? '—'}
                              </p>
                            </div>
                          </div>

                          {row.meta && Object.keys(row.meta).length > 0 && (
                            <div className="mt-3">
                              <p className="mb-1 text-[10.5px] font-bold uppercase tracking-wider text-subtle">Metadata Payload</p>
                              <pre className="scrollbar-thin overflow-x-auto rounded-xl border border-line bg-surface p-3 font-mono text-[11.5px] leading-relaxed text-ink-2">
                                {JSON.stringify(row.meta, null, 2)}
                              </pre>
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap gap-2">
                            {(row.user_id || row.user_email) && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setSelectedUser(row.user_id || row.user_email || '')}
                              >
                                Filter by this user
                              </Button>
                            )}
                            {row.session_id && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setSelectedSession(row.session_id!)}
                              >
                                Trace this session
                              </Button>
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>

              {(data?.total ?? 0) > entries.length && (
                <div className="border-t border-line p-4 text-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setLimit((prev) => Math.min(500, prev + 100))}
                  >
                    Load more ({entries.length} of {data?.total})
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
