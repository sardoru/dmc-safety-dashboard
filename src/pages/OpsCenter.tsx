import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, ChevronDown, FlaskConical, Funnel, Gauge, Inbox, List, Map as MapIcon, Activity, Search, X } from 'lucide-react';
import { useIncidents } from '../context/IncidentContext';
import { useBolos } from '../context/BoloContext';
import { useVoice } from '../context/VoiceContext';
import { useAuth } from '../context/AuthContext';
import { useRadio } from '../context/RadioContext';
import { useNow } from '../hooks/useNow';
import { useIsDesktop, useMediaQuery } from '../hooks/useMediaQuery';
import { useBusinesses } from '../hooks/useBusinesses';
import type { CategoryKey, Incident, Priority } from '../types';
import { extractAccuracyFlag } from '../lib/accuracyFlag';
import { CATEGORIES, PRIORITIES, PRIORITY_LIST, isOpen } from '../lib/taxonomy';
import { cn, durationShort, median, shortAddress, timeAgo } from '../lib/format';
import { useScannerStatus } from '../components/admin/useScannerStatus';
import IncidentMap, { type MapFocus } from '../components/map/IncidentMap';
import IncidentCard from '../components/incidents/IncidentCard';
import DismissibleCard from '../components/incidents/DismissibleCard';
import { useHiddenReports } from '../hooks/useHiddenReports';
import { useToast } from '../context/ToastContext';
import IncidentDetail from '../components/incidents/IncidentDetail';
import ActivityFeed from '../components/incidents/ActivityFeed';
import SlideRail from '../components/ops/SlideRail';
import BriefingPlayer from '../components/voice/BriefingPlayer';
import PoliceScanner from '../components/PoliceScanner';
import { Button, ButtonLink } from '../components/ui/Button';
import { Chip, Segmented, Select } from '../components/ui/Form';
import { Banner, EmptyState, Skeleton } from '../components/ui/Feedback';
import { Sheet } from '../components/ui/Overlay';
import ErrorBoundary from '../components/ErrorBoundary';

type View = 'open' | 'all' | 'mine' | 'closed';

const OPS_PANELS_STORAGE_KEY = 'dt-ops-panels-v1';
const RIGHT_PANEL_WIDTH = 340;

function readInitialPanelState(): { left: boolean; right: boolean } {
  const defaultRight = typeof window !== 'undefined' ? window.innerWidth >= 1536 : false;
  try {
    const raw = localStorage.getItem(OPS_PANELS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { left?: unknown; right?: unknown };
      return {
        left: typeof parsed.left === 'boolean' ? parsed.left : true,
        right: typeof parsed.right === 'boolean' ? parsed.right : defaultRight,
      };
    }
  } catch {
    /* ignore storage errors */
  }
  return { left: true, right: defaultRight };
}

function savePanelState(left: boolean, right: boolean): void {
  try {
    localStorage.setItem(OPS_PANELS_STORAGE_KEY, JSON.stringify({ left, right }));
  } catch {
    /* ignore storage errors */
  }
}

function matches(i: Incident, q: string): boolean {
  if (!q) return true;
  const hay = `${i.ref} ${i.title} ${i.description} ${i.address} ${i.reporterName} ${i.categoryLabel}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((t) => hay.includes(t));
}

function Kpi({ label, value, hint, tone, pulse }: { label: string; value: React.ReactNode; hint?: string; tone?: 'danger' | 'warning' | 'accent'; pulse?: boolean }) {
  return (
    <div className="min-w-[112px] flex-shrink-0 rounded-2xl border border-line bg-surface px-3.5 py-2.5">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">
        {label}
        {pulse && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500" />}
      </p>
      <p
        className={cn(
          'mt-0.5 text-xl font-bold leading-tight tabular',
          tone === 'danger' ? 'text-red-600 dark:text-red-400' : tone === 'warning' ? 'text-amber-600 dark:text-amber-400' : tone === 'accent' ? 'text-accent-strong' : 'text-ink',
        )}
      >
        {value}
      </p>
      {hint && <p className="truncate text-[11px] text-subtle">{hint}</p>}
    </div>
  );
}

export default function OpsCenter() {
  const now = useNow();
  const desktop = useIsDesktop();
  const isXl = useMediaQuery('(min-width: 1280px)');
  const { incidents, updates, loading, caps, simulateIncoming } = useIncidents();
  const { activeBolos } = useBolos();
  const { prefs, setPrefs, unlock, audioReady, voiceLabel } = useVoice();
  const { userId, role, isDemo } = useAuth();
  const { entries: scanner } = useRadio();
  const scannerWorker = useScannerStatus(!isDemo, 120_000);
  const businesses = useBusinesses();
  const toast = useToast();
  // Reports this member closed out of their own queue (left list only).
  const { hidden, hide, unhide } = useHiddenReports(userId);

  const [view, setView] = useState<View>('open');
  const [priorities, setPriorities] = useState<Priority[]>([]);
  const [category, setCategory] = useState<CategoryKey | 'all'>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [mobileTab, setMobileTab] = useState<'queue' | 'map' | 'activity'>('queue');
  const [showFilters, setShowFilters] = useState(false);
  // Phone layout: search/filters and the stats sheet stay folded away until asked for.
  const [mobileSearch, setMobileSearch] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);

  const [initialPanels] = useState(readInitialPanelState);
  const [leftOpen, setLeftOpen] = useState(initialPanels.left);
  const [rightOpen, setRightOpen] = useState(initialPanels.right);
  const [leftDragWidth, setLeftDragWidth] = useState<number | null>(null);
  const [rightDragWidth, setRightDragWidth] = useState<number | null>(null);

  const leftTargetWidth = isXl ? 380 : 360;
  const leftWidth = leftDragWidth ?? (leftOpen ? leftTargetWidth : 0);
  const rightWidth = rightDragWidth ?? (rightOpen ? RIGHT_PANEL_WIDTH : 0);

  const toggleLeftPanel = useCallback(
    (next: boolean) => {
      setLeftOpen(next);
      savePanelState(next, rightOpen);
    },
    [rightOpen],
  );

  const toggleRightPanel = useCallback(
    (next: boolean) => {
      setRightOpen(next);
      savePanelState(leftOpen, next);
    },
    [leftOpen],
  );

  const selected = selectedId ? incidents.find((i) => i.id === selectedId) ?? null : null;

  // ── KPIs ────────────────────────────────────────────────────────────────
  const kpi = useMemo(() => {
    const day = incidents.filter((i) => now - i.createdAt <= 86_400_000);
    const open = incidents.filter((i) => isOpen(i.status));
    const ackTimes = day.filter((i) => i.acknowledgedAt).map((i) => i.acknowledgedAt! - i.createdAt);
    return {
      newCount: incidents.filter((i) => i.status === 'active').length,
      open: open.length,
      urgent: open.filter((i) => i.priority <= 2).length,
      day: day.length,
      ack: median(ackTimes),
    };
  }, [incidents, now]);

  // ── Queue ───────────────────────────────────────────────────────────────
  // The queue leaves out reports this member hid; the map, KPIs and Live
  // activity still use every report.
  const queueIncidents = useMemo(() => incidents.filter((i) => !(i.id in hidden)), [incidents, hidden]);

  const counts = useMemo(
    () => ({
      open: queueIncidents.filter((i) => isOpen(i.status)).length,
      all: queueIncidents.length,
      mine: queueIncidents.filter((i) => i.assignedTo && i.assignedTo === userId && isOpen(i.status)).length,
      closed: queueIncidents.filter((i) => !isOpen(i.status)).length,
    }),
    [queueIncidents, userId],
  );

  const inView = useCallback(
    (i: Incident) => {
      if (view === 'open' && !isOpen(i.status)) return false;
      if (view === 'closed' && isOpen(i.status)) return false;
      if (view === 'mine' && !(i.assignedTo === userId && isOpen(i.status))) return false;
      return true;
    },
    [view, userId],
  );

  // Hidden reports that would otherwise show in this tab, so they can be brought back.
  const hiddenHere = useMemo(() => incidents.filter((i) => i.id in hidden && inView(i)).map((i) => i.id), [incidents, hidden, inView]);

  const hideReport = useCallback(
    (id: string) => {
      hide(id);
      toast.push({ title: 'Hidden from your list', action: { label: 'Undo', onClick: () => unhide(id) }, duration: 4000 });
    },
    [hide, unhide, toast],
  );

  const queue = useMemo(() => {
    const list = queueIncidents.filter((i) => {
      if (!inView(i)) return false;
      if (priorities.length && !priorities.includes(i.priority)) return false;
      if (category !== 'all' && i.category !== category) return false;
      return matches(i, query.trim());
    });
    if (view === 'open' || view === 'mine') {
      const rank = (i: Incident) => (i.status === 'active' ? 0 : i.status === 'responding' ? 1 : 2);
      const flagged = (i: Incident) => (extractAccuracyFlag(i.locationNote) ? 1 : 0);
      return list.sort((a, b) => flagged(a) - flagged(b) || a.priority - b.priority || rank(a) - rank(b) || b.createdAt - a.createdAt);
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }, [queueIncidents, inView, view, priorities, category, query]);

  const select = useCallback(
    (id: string) => {
      setSelectedId(id);
      const inc = incidents.find((i) => i.id === id);
      if (inc) setFocus({ lat: inc.lat, lng: inc.lng, zoom: 17, key: `${id}-${Date.now()}` });
    },
    [incidents],
  );

  // Esc closes the detail panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && desktop) setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [desktop]);

  const toggleAlerts = () => {
    unlock();
    setPrefs({ alerts: !prefs.alerts });
    if (!prefs.alerts && 'Notification' in window && Notification.permission === 'default') {
      void Notification.requestPermission();
    }
  };

  const filtersActive = priorities.length > 0 || category !== 'all';
  const searching = query.trim().length > 0 || filtersActive;
  const clearSearch = () => {
    setQuery('');
    setPriorities([]);
    setCategory('all');
  };

  // Phones: any tap on the page unlocks audio for spoken alerts, so there's no banner to click.
  const primeAudio = () => {
    if (prefs.alerts && !audioReady) unlock();
  };

  // ── Pieces ──────────────────────────────────────────────────────────────
  const queuePanel = (
    <div className="flex h-full min-h-0 flex-col">
      {(desktop || mobileSearch) && (
      <div className={cn('flex-shrink-0 space-y-2.5 border-b border-line', desktop ? 'p-3' : 'px-3 py-2')}>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
            <input
              autoFocus={!desktop}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search reports, places, refs…"
              className="input h-9 py-0 pl-9 pr-8 text-[13px]"
              aria-label="Search reports"
            />
            {query && (
              <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-subtle hover:text-ink" aria-label="Clear search">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            className={cn(
              'relative flex h-9 w-9 items-center justify-center rounded-xl border transition-colors',
              showFilters || filtersActive ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line text-muted hover:text-ink',
            )}
            aria-label="Filters"
            aria-expanded={showFilters}
          >
            <Funnel className="h-4 w-4" />
            {filtersActive && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-accent" />}
          </button>
        </div>
        {desktop && (
          <Segmented<View>
            size="sm"
            label="Queue view"
            className="w-full [&>button]:flex-1"
            value={view}
            onChange={setView}
            options={[
              { value: 'open', label: 'Open', count: counts.open },
              { value: 'mine', label: 'Mine', count: counts.mine },
              { value: 'all', label: 'All' },
              { value: 'closed', label: 'Closed' },
            ]}
          />
        )}
        {showFilters && (
          <div className="animate-slide-up space-y-2 pt-1">
            <div className="flex flex-wrap gap-1.5">
              {PRIORITY_LIST.map((p) => (
                <Chip
                  key={p}
                  active={priorities.includes(p)}
                  onClick={() => setPriorities((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))}
                  title={PRIORITIES[p].description}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: PRIORITIES[p].hex }} />
                  {PRIORITIES[p].short} {PRIORITIES[p].label}
                </Chip>
              ))}
            </div>
            <Select value={category} onChange={(e) => setCategory(e.target.value as CategoryKey | 'all')} className="h-9 py-0 text-[13px]" aria-label="Category">
              <option value="all">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </Select>
            {filtersActive && (
              <button
                onClick={() => {
                  setPriorities([]);
                  setCategory('all');
                }}
                className="text-[12px] font-semibold text-muted hover:text-ink"
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>
      )}
      <div className={cn('scrollbar-thin min-h-0 flex-1 space-y-2 overflow-y-auto', desktop ? 'p-3' : 'px-2.5 py-2')}>
        {!desktop && !mobileSearch && searching && (
          <div className="flex items-center gap-2 rounded-xl bg-accent-soft/60 px-3 py-1.5 text-[12px] text-ink-2">
            <Funnel className="h-3.5 w-3.5 flex-shrink-0 text-accent-strong" aria-hidden />
            <button type="button" onClick={() => setMobileSearch(true)} className="min-w-0 flex-1 truncate text-left">
              Filtered{query.trim() ? ` · “${query.trim()}”` : ''} · {queue.length} shown
            </button>
            <button type="button" onClick={clearSearch} className="flex-shrink-0 font-semibold text-muted hover:text-ink">
              Clear
            </button>
          </div>
        )}
        {loading ? (
          Array.from({ length: 5 }).map((_, k) => <Skeleton key={k} className="h-28 rounded-2xl" />)
        ) : queue.length === 0 && hiddenHere.length > 0 && !query && !filtersActive ? (
          <EmptyState
            compact
            illustration="illoAllClear"
            icon={<Inbox className="h-6 w-6" />}
            title="All caught up"
            body="You've hidden every report in this list."
          />
        ) : queue.length === 0 ? (
          <EmptyState
            compact
            illustration={view === 'open' ? 'illoAllClear' : undefined}
            icon={<Inbox className="h-6 w-6" />}
            title={view === 'open' && !query && !filtersActive ? 'All clear downtown' : 'Nothing matches'}
            body={view === 'open' && !query && !filtersActive ? 'No open reports right now. New reports appear here instantly.' : 'Try a different search or filter.'}
          />
        ) : (
          queue.map((i) => (
            <DismissibleCard key={i.id} label={i.title} onDismiss={() => hideReport(i.id)}>
              <IncidentCard incident={i} now={now} selected={i.id === selectedId} onClick={() => select(i.id)} closable />
            </DismissibleCard>
          ))
        )}
        {!loading && hiddenHere.length > 0 && (
          <p className="pt-1 text-center text-[12px] text-subtle">
            {hiddenHere.length} hidden from your list ·{' '}
            <button type="button" onClick={() => unhide(hiddenHere)} className="font-semibold text-muted hover:text-ink hover:underline">
              Show them
            </button>
          </p>
        )}
      </div>
    </div>
  );

  const map = (
    <ErrorBoundary label="ops-map">
      <IncidentMap
        incidents={view === 'closed' ? incidents.filter((i) => !isOpen(i.status)) : incidents.filter((i) => isOpen(i.status) || now - i.createdAt < 86_400_000)}
        selectedId={selectedId}
        onSelect={select}
        businesses={businesses}
        bolos={activeBolos}
        focus={focus}
        mpd
      />
    </ErrorBoundary>
  );

  const activity = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex-shrink-0 border-b border-line p-3" data-tour="ops-scanner">
        <PoliceScanner />
      </div>
      <div className="flex flex-shrink-0 items-center justify-between px-4 pb-1 pt-3">
        <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-subtle">Live activity</h2>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        <ActivityFeed incidents={incidents} updates={updates} scanner={scanner} now={now} onSelect={select} />
      </div>
    </div>
  );

  const scannerIssue = Boolean(
    !isDemo && scannerWorker.data?.worker && (scannerWorker.data.health === 'error' || scannerWorker.data.health === 'offline'),
  );
  const migrationIssue = !isDemo && caps.checked && !caps.v2;
  const notices = (
    <>
        {!isDemo &&
          scannerWorker.data?.worker &&
          (scannerWorker.data.health === 'error' || scannerWorker.data.health === 'offline') && (
            <Banner
              tone="danger"
              className={desktop ? 'mt-3' : undefined}
              title={
                scannerWorker.data.billingIssue
                  ? 'Police scanner auto-logger paused — OpenAI credits exhausted'
                  : scannerWorker.data.health === 'offline'
                    ? 'Police scanner auto-logger is offline'
                    : 'Police scanner auto-logger error'
              }
              action={
                role === 'admin' ? (
                  <ButtonLink to="/admin?tab=system" size="xs" variant="secondary">
                    System status
                  </ButtonLink>
                ) : undefined
              }
            >
              {scannerWorker.data.issue || 'Automated scanner reports are paused.'}{' '}
              {scannerWorker.data.worker.last_transcript_at && (
                <span>
                  Last transcript: {timeAgo(new Date(scannerWorker.data.worker.last_transcript_at).getTime(), now)}.{' '}
                </span>
              )}
              Manual reports and live scanner audio continue to work.
            </Banner>
          )}
        {!isDemo && caps.checked && !caps.v2 && (
          <Banner tone="warning" className={desktop ? 'mt-3' : undefined} title="Database migration 0002 not applied">
            Priorities, structured descriptions, the timeline and the Lookout board are limited until an admin runs{' '}
            <code className="font-mono text-[12px]">supabase/migrations/0002_incidents_bolos.sql</code>.
          </Banner>
        )}
    </>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Command bar (desktop; phones get the one-row toolbar below) */}
      {desktop && (
      <div className="flex-shrink-0 border-b border-line bg-surface/70 px-3 py-3 backdrop-blur sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow hidden sm:block">Public Safety · Live</p>
            <h1 className="truncate text-lg font-bold tracking-tight text-ink sm:text-2xl">Operations Center</h1>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2" data-tour="ops-voice-tools">
            {simulateIncoming && (
              <Button
                size="sm"
                variant="ghost"
                icon={<FlaskConical className="h-4 w-4" />}
                onClick={() => {
                  unlock();
                  simulateIncoming();
                }}
                title="Simulate an incoming report (demo)"
                aria-label="Simulate report"
              >
                <span className="hidden md:inline">Simulate report</span>
              </Button>
            )}
            <Button
              size="sm"
              variant={prefs.alerts ? 'secondary' : 'ghost'}
              icon={prefs.alerts ? <Bell className="h-4 w-4 text-accent-strong" /> : <BellOff className="h-4 w-4" />}
              onClick={toggleAlerts}
              title={prefs.alerts ? `Spoken alerts on · ${voiceLabel}` : 'Spoken alerts off'}
              aria-label={prefs.alerts ? 'Voice alerts on' : 'Voice alerts off'}
            >
              <span className="hidden md:inline">Voice alerts {prefs.alerts ? 'on' : 'off'}</span>
            </Button>
            <BriefingPlayer compact />
          </div>
        </div>
        <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1" data-tour="ops-kpis">
          <Kpi label="New" value={kpi.newCount} tone={kpi.newCount ? 'danger' : undefined} pulse={kpi.newCount > 0} hint="awaiting pickup" />
          <Kpi label="Open" value={kpi.open} hint="new · ack · responding" />
          <Kpi label="P1–P2 open" value={kpi.urgent} tone={kpi.urgent ? 'warning' : undefined} hint="high priority" />
          <Kpi label="Time to ack" value={durationShort(kpi.ack)} hint="median, last 24h" tone="accent" />
          <Kpi label="Reports 24h" value={kpi.day} hint={`${businesses.length} member businesses`} />
          <Kpi label="Lookouts" value={activeBolos.length} hint="active BOLOs" />
        </div>
        {prefs.alerts && !audioReady && (
          <div className="mt-3 flex items-center gap-3 rounded-2xl border border-navy-200 bg-navy-50 px-3.5 py-2.5 text-navy-700 dark:border-navy-500/30 dark:bg-navy-500/10 dark:text-navy-100">
            <Bell className="h-4 w-4 flex-shrink-0" aria-hidden />
            <p className="min-w-0 flex-1 text-[13px] leading-snug">
              <span className="font-semibold">One click to hear spoken alerts.</span>
              <span className="hidden sm:inline"> Browsers need one click before a tab can speak. Voice: {voiceLabel}.</span>
            </p>
            <Button size="xs" onClick={unlock}>
              Enable audio
            </Button>
          </div>
        )}
        {notices}
      </div>
      )}

      {desktop ? (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside
            style={{ width: leftWidth }}
            aria-hidden={leftWidth === 0}
            className={cn(
              'min-h-0 flex-shrink-0 overflow-hidden bg-surface',
              leftDragWidth === null && 'transition-[width] duration-250 ease-out',
            )}
            data-tour="ops-queue"
          >
            <div
              style={{ width: leftTargetWidth }}
              className={cn('h-full', !leftOpen && leftDragWidth === null && 'invisible')}
            >
              {queuePanel}
            </div>
          </aside>
          <SlideRail
            side="left"
            open={leftOpen}
            panelWidth={leftTargetWidth}
            label="incident queue"
            badge={counts.open}
            onDragWidth={setLeftDragWidth}
            onToggle={toggleLeftPanel}
          />
          <section className="relative min-w-0 flex-1" data-tour="ops-map">
            {map}
            {selected && (
              <div className="absolute inset-y-3 right-3 z-[600] flex w-[440px] max-w-[calc(100%-1.5rem)] animate-slide-in-right flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-pop">
                <IncidentDetail key={selected.id} incident={selected} mode="officer" now={now} onClose={() => setSelectedId(null)} />
              </div>
            )}
          </section>
          <SlideRail
            side="right"
            open={rightOpen}
            panelWidth={RIGHT_PANEL_WIDTH}
            label="scanner and live activity"
            onDragWidth={setRightDragWidth}
            onToggle={toggleRightPanel}
          />
          <aside
            style={{ width: rightWidth }}
            aria-hidden={rightWidth === 0}
            className={cn(
              'min-h-0 flex-shrink-0 overflow-hidden bg-surface',
              rightDragWidth === null && 'transition-[width] duration-250 ease-out',
            )}
          >
            <div
              style={{ width: RIGHT_PANEL_WIDTH }}
              className={cn('h-full', !rightOpen && rightDragWidth === null && 'invisible')}
            >
              {activity}
            </div>
          </aside>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col" onClickCapture={primeAudio}>
          {/* One-row toolbar: view · list filter · search · summary */}
          <div className="flex flex-shrink-0 items-center gap-1.5 border-b border-line bg-surface px-2.5 py-1.5" data-tour="ops-mobile-tabs">
            <h1 className="sr-only">Operations Center</h1>
            <Segmented
              size="sm"
              label="Ops view"
              className="flex-shrink-0"
              value={mobileTab}
              onChange={(t) => {
                setMobileTab(t);
                if (t !== 'queue') setMobileSearch(false);
              }}
              options={(
                [
                  { value: 'queue', label: 'Queue', icon: <List className="h-4 w-4" /> },
                  { value: 'map', label: 'Map', icon: <MapIcon className="h-4 w-4" /> },
                  { value: 'activity', label: 'Activity', icon: <Activity className="h-4 w-4" /> },
                ] as const
              ).map((o) => ({
                value: o.value,
                icon: o.icon,
                // Only the open tab spells out its name, to keep the row to one line.
                label: mobileTab === o.value ? <span className="max-[374px]:sr-only">{o.label}</span> : <span className="sr-only">{o.label}</span>,
              }))}
            />
            {mobileTab === 'activity' ? (
              <div className="min-w-0 flex-1" />
            ) : (
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">Which reports</span>
                <select
                  value={view}
                  onChange={(e) => setView(e.target.value as View)}
                  className="h-8 w-full appearance-none truncate rounded-xl border border-line bg-surface-2 pl-2.5 pr-7 text-[12.5px] font-semibold text-ink outline-none focus-visible:border-accent"
                >
                  <option value="open">Open · {counts.open}</option>
                  <option value="mine">Mine · {counts.mine}</option>
                  <option value="all">All · {counts.all}</option>
                  <option value="closed">Closed · {counts.closed}</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" aria-hidden />
              </label>
            )}
            {mobileTab === 'queue' && (
              <button
                type="button"
                onClick={() => setMobileSearch((o) => !o)}
                className={cn(
                  'relative flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border transition-colors',
                  mobileSearch || searching ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line text-muted hover:text-ink',
                )}
                aria-label={mobileSearch ? 'Hide search and filters' : 'Search and filter'}
                aria-expanded={mobileSearch}
                title="Search and filter"
              >
                <Search className="h-4 w-4" />
                {searching && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-accent" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setStatsOpen(true)}
              className="relative flex h-8 flex-shrink-0 items-center gap-1 rounded-xl border border-line px-2 text-muted transition-colors hover:text-ink"
              aria-label={`Summary, spoken alerts and shift briefing · ${kpi.urgent} high-priority open`}
              title="Summary, alerts and briefing"
              data-tour="ops-voice-tools"
            >
              <Gauge className="h-4 w-4" />
              {kpi.urgent > 0 && <span className="text-[12px] font-bold tabular text-amber-600 dark:text-amber-400">{kpi.urgent}</span>}
            </button>
          </div>
          {(scannerIssue || migrationIssue) && <div className="flex-shrink-0 space-y-2 border-b border-line bg-surface px-3 py-2">{notices}</div>}
          <div className="min-h-0 flex-1 bg-surface">
            {mobileTab === 'queue' && <div className="h-full" data-tour="ops-queue">{queuePanel}</div>}
            {mobileTab === 'map' && <div className="h-full" data-tour="ops-map">{map}</div>}
            {mobileTab === 'activity' && activity}
          </div>
          <Sheet open={statsOpen} onClose={() => setStatsOpen(false)} label="Operations summary">
            <div className="scrollbar-thin space-y-4 overflow-y-auto px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3">
              <div>
                <p className="eyebrow">Public Safety · Live</p>
                <h2 className="text-lg font-bold tracking-tight text-ink">Operations Center</h2>
              </div>
              <div className="grid grid-cols-2 gap-2" data-tour="ops-kpis">
                <Kpi label="New" value={kpi.newCount} tone={kpi.newCount ? 'danger' : undefined} pulse={kpi.newCount > 0} hint="awaiting pickup" />
                <Kpi label="Open" value={kpi.open} hint="new · ack · responding" />
                <Kpi label="P1–P2 open" value={kpi.urgent} tone={kpi.urgent ? 'warning' : undefined} hint="high priority" />
                <Kpi label="Time to ack" value={durationShort(kpi.ack)} hint="median, last 24h" tone="accent" />
                <Kpi label="Reports 24h" value={kpi.day} hint={`${businesses.length} member businesses`} />
                <Kpi label="Lookouts" value={activeBolos.length} hint="active BOLOs" />
              </div>
              <div className="flex items-center gap-3 rounded-2xl border border-line px-3.5 py-2.5">
                {prefs.alerts ? <Bell className="h-4 w-4 flex-shrink-0 text-accent-strong" aria-hidden /> : <BellOff className="h-4 w-4 flex-shrink-0 text-muted" aria-hidden />}
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-ink">Spoken alerts {prefs.alerts ? 'on' : 'off'}</p>
                  <p className="truncate text-[12px] text-subtle">{prefs.alerts && !audioReady ? 'Tap Enable audio so this phone can speak' : `Voice: ${voiceLabel}`}</p>
                </div>
                {prefs.alerts && !audioReady ? (
                  <Button size="xs" onClick={unlock}>
                    Enable audio
                  </Button>
                ) : (
                  <Button size="xs" variant="secondary" onClick={toggleAlerts}>
                    Turn {prefs.alerts ? 'off' : 'on'}
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <BriefingPlayer />
                {simulateIncoming && (
                  <Button
                    variant="ghost"
                    icon={<FlaskConical className="h-4 w-4" />}
                    onClick={() => {
                      unlock();
                      simulateIncoming();
                      setStatsOpen(false);
                    }}
                  >
                    Simulate report
                  </Button>
                )}
              </div>
            </div>
          </Sheet>
          <Sheet open={Boolean(selected)} onClose={() => setSelectedId(null)} label={selected ? `Report ${selected.ref}` : 'Report'}>
            {selected && <IncidentDetail key={selected.id} incident={selected} mode="officer" now={now} onClose={() => setSelectedId(null)} />}
          </Sheet>
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {queue.length} reports in view{selected ? `, ${selected.title} selected at ${shortAddress(selected.address)}` : ''}
      </span>
    </div>
  );
}
