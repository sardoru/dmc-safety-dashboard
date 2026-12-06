import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Crown, Hand, MailCheck, RefreshCw, Scale, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useNow } from '../../hooks/useNow';
import { apiFetch } from '../../lib/api';
import { cn, timeAgo } from '../../lib/format';
import { SUPER_ADMIN_EMAIL } from '../../lib/superAdmin';
import { supabase } from '../../lib/supabase';

interface SuperAdminNotification {
  id: string;
  kind: 'user.signup' | 'waitlist.request' | 'legal.accepted';
  subject_user_id: string | null;
  subject_email: string | null;
  subject_name: string | null;
  subject_role: string | null;
  title: string;
  body: string;
  meta: Record<string, unknown>;
  email_sent_at: string | null;
  read_at: string | null;
  created_at: string;
}

interface NotificationsResponse {
  notifications: SuperAdminNotification[];
  unreadCount: number;
  migrationPending?: boolean;
}

function demoNotifications(): SuperAdminNotification[] {
  const now = Date.now();
  return [
    {
      id: 'demo-notif-1',
      kind: 'user.signup',
      subject_user_id: 'demo-user-business',
      subject_email: 'dana@riverbluff.example',
      subject_name: 'Dana Whitfield',
      subject_role: 'business',
      title: 'New user signed up: dana@riverbluff.example',
      body: 'Dana Whitfield joined as business via access code K7QM-2XRT.',
      meta: { joined_via: 'code', code: 'K7QM-2XRT' },
      email_sent_at: new Date(now - 25 * 60_000).toISOString(),
      read_at: null,
      created_at: new Date(now - 25 * 60_000).toISOString(),
    },
    {
      id: 'demo-notif-2',
      kind: 'legal.accepted',
      subject_user_id: 'demo-user-business',
      subject_email: 'dana@riverbluff.example',
      subject_name: 'Dana Whitfield',
      subject_role: 'business',
      title: 'Terms accepted: Dana Whitfield',
      body: 'Dana Whitfield accepted Legal Terms & Privacy Policy v2026-12-05 as business.',
      meta: { version: '2026-12-05' },
      email_sent_at: new Date(now - 23 * 60_000).toISOString(),
      read_at: null,
      created_at: new Date(now - 23 * 60_000).toISOString(),
    },
  ];
}

function targetRouteFor(n: SuperAdminNotification): string {
  if (n.kind === 'legal.accepted') return '/admin?tab=legal';
  if (n.kind === 'waitlist.request') return '/admin?tab=access';
  return '/audit';
}

function iconForKind(kind: SuperAdminNotification['kind']) {
  if (kind === 'legal.accepted') return Scale;
  if (kind === 'waitlist.request') return Hand;
  return UserPlus;
}

/**
 * Owner-only live dashboard notification bell + Supabase Realtime toast alerts
 * for `sardoru@gmail.com` whenever any new user signs up, requests access, or
 * signs the Legal Agreement.
 */
export default function SuperAdminNotificationBell({ compact }: { compact?: boolean }) {
  const { isSuperAdmin, isDemo, signedIn } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const now = useNow();

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SuperAdminNotification[]>(() => (isDemo ? demoNotifications() : []));
  const [busy, setBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const seenIds = useRef<Set<string>>(new Set());
  const initialLoaded = useRef(false);

  const announce = useCallback(
    (n: SuperAdminNotification) => {
      push({
        title: n.title,
        body: n.email_sent_at ? `${n.body} · Emailed ${SUPER_ADMIN_EMAIL}` : n.body,
        tone: n.kind === 'user.signup' ? 'success' : 'info',
        duration: 8500,
        action: {
          label: n.kind === 'legal.accepted' ? 'View legal record' : n.kind === 'waitlist.request' ? 'Review request' : 'Open audit log',
          onClick: () => navigate(targetRouteFor(n)),
        },
      });
    },
    [push, navigate],
  );

  const load = useCallback(
    async (silent = false) => {
      if (!isSuperAdmin || !signedIn) return;
      if (isDemo) return;
      if (!silent) setBusy(true);
      try {
        const res = await apiFetch<NotificationsResponse>('/api/admin/notifications');
        const incoming = res.notifications ?? [];

        if (!initialLoaded.current) {
          for (const n of incoming) seenIds.current.add(n.id);
          initialLoaded.current = true;
        } else {
          for (const n of incoming) {
            if (!seenIds.current.has(n.id)) {
              seenIds.current.add(n.id);
              if (!n.read_at) announce(n);
            }
          }
        }
        setItems(incoming);
      } catch {
        /* non-fatal */
      } finally {
        if (!silent) setBusy(false);
      }
    },
    [isSuperAdmin, signedIn, isDemo, announce],
  );

  // Initial fetch + 30s background sync
  useEffect(() => {
    if (!isSuperAdmin || !signedIn || isDemo) return;
    void load(false);
    const t = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(t);
  }, [isSuperAdmin, signedIn, isDemo, load]);

  // Live Supabase Realtime listener for instant in-dashboard signup alerts
  useEffect(() => {
    if (!isSuperAdmin || !signedIn || isDemo) return;
    const channel = supabase
      .channel('super-admin-notifications')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'super_admin_notifications' },
        (payload) => {
          const row = payload.new as SuperAdminNotification | undefined;
          if (!row?.id) return;
          if (!seenIds.current.has(row.id)) {
            seenIds.current.add(row.id);
            announce(row);
          }
          setItems((prev) => [row, ...prev.filter((x) => x.id !== row.id)].slice(0, 50));
          // Trigger server flush so any DB-trigger signup also gets emailed immediately.
          void load(true);
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isSuperAdmin, signedIn, isDemo, announce, load]);

  // Close popover on outside click or Esc
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!isSuperAdmin || !signedIn) return null;

  const unreadCount = items.filter((n) => !n.read_at).length;

  const markOneRead = async (n: SuperAdminNotification) => {
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read_at: x.read_at ?? nowIso } : x)));
    setOpen(false);
    if (!isDemo && !n.read_at) {
      void apiFetch('/api/admin/notifications', { method: 'POST', json: { action: 'markRead', id: n.id } }).catch(() => {});
    }
    navigate(targetRouteFor(n));
  };

  const markAllRead = async () => {
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((x) => ({ ...x, read_at: x.read_at ?? nowIso })));
    if (!isDemo) {
      void apiFetch('/api/admin/notifications', { method: 'POST', json: { action: 'markAllRead' } }).catch(() => {});
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void load(true);
        }}
        aria-expanded={open}
        aria-label={`Super Admin notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        className={cn(
          'relative inline-flex items-center justify-center rounded-xl border border-line bg-surface-2 text-ink transition-colors hover:border-accent hover:bg-accent-soft/50 hover:text-accent-strong',
          compact ? 'h-9 w-9' : 'h-8 gap-1.5 px-2.5 text-[12px] font-semibold',
        )}
      >
        <Bell className="h-3.5 w-3.5 text-accent-strong" aria-hidden />
        {!compact && <span>Alerts</span>}
        {unreadCount > 0 && (
          <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 py-0.5 text-[10px] font-bold leading-none text-white tabular">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Super Admin signup notifications"
          className="absolute right-0 top-full z-50 mt-2 w-[340px] max-w-[92vw] overflow-hidden rounded-2xl border border-line bg-surface shadow-pop"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2 px-4 py-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[13px] font-bold text-ink">
                <Crown className="h-3.5 w-3.5 text-accent-strong" aria-hidden />
                Owner Alerts
              </p>
              <p className="truncate text-[11px] text-muted">New signups &amp; legal agreements · {SUPER_ADMIN_EMAIL}</p>
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-accent-strong hover:bg-surface-3"
                  title="Mark all as read"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden />
                  Read all
                </button>
              )}
              <button
                type="button"
                onClick={() => void load(false)}
                aria-label="Refresh notifications"
                className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-ink"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} aria-hidden />
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-line">
            {items.length === 0 ? (
              <p className="px-4 py-8 text-center text-[12.5px] text-muted">
                No new user signups or legal alerts yet. You’ll be notified here and by email at {SUPER_ADMIN_EMAIL}.
              </p>
            ) : (
              items.map((n) => {
                const Icon = iconForKind(n.kind);
                const unread = !n.read_at;
                const ts = Date.parse(n.created_at);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => void markOneRead(n)}
                    className={cn(
                      'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2',
                      unread && 'bg-accent-soft/45',
                    )}
                  >
                    <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[12.5px] font-semibold leading-snug text-ink">{n.title}</p>
                        {unread && <span className="mt-1 h-2 w-2 flex-shrink-0 rounded-full bg-rose-500" />}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-muted">{n.body}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-subtle">
                        <span>{Number.isFinite(ts) ? timeAgo(ts, now) : ''}</span>
                        {n.email_sent_at && (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <MailCheck className="h-3 w-3" aria-hidden />
                            Emailed
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
