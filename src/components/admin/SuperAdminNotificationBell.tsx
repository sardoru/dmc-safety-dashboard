import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Crown, Hand, MailCheck, RefreshCw, Scale, UserPlus } from 'lucide-react';
import { useNow } from '../../hooks/useNow';
import { cn, timeAgo } from '../../lib/format';
import { SUPER_ADMIN_EMAIL } from '../../lib/superAdmin';
import type { SuperAdminNotification, SuperAdminNotificationsState } from './useSuperAdminNotifications';

function iconForKind(kind: SuperAdminNotification['kind']) {
  if (kind === 'legal.accepted') return Scale;
  if (kind === 'waitlist.request') return Hand;
  return UserPlus;
}

/**
 * Owner-only notification bell dropdown rendered in the top bar for `sardoru@gmail.com`.
 */
export default function SuperAdminNotificationBell({
  state,
  compact,
}: {
  state: SuperAdminNotificationsState;
  compact?: boolean;
}) {
  const now = useNow();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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

  if (!state.enabled) return null;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) state.refresh();
        }}
        aria-expanded={open}
        aria-label={`Super Admin notifications${state.unreadCount > 0 ? ` (${state.unreadCount} unread)` : ''}`}
        className={cn(
          'relative inline-flex items-center justify-center rounded-xl border border-line bg-surface-2 text-ink transition-colors hover:border-accent hover:bg-accent-soft/50 hover:text-accent-strong',
          compact ? 'h-9 w-9' : 'h-8 gap-1.5 px-2.5 text-[12px] font-semibold',
        )}
      >
        <Bell className="h-3.5 w-3.5 text-accent-strong" aria-hidden />
        {!compact && <span>Alerts</span>}
        {state.unreadCount > 0 && (
          <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 py-0.5 text-[10px] font-bold leading-none text-white tabular">
            {state.unreadCount > 99 ? '99+' : state.unreadCount}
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
              {state.unreadCount > 0 && (
                <button
                  type="button"
                  onClick={state.markAllRead}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-accent-strong hover:bg-surface-3"
                  title="Mark all as read"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden />
                  Read all
                </button>
              )}
              <button
                type="button"
                onClick={state.refresh}
                aria-label="Refresh notifications"
                className="rounded-lg p-1.5 text-muted hover:bg-surface-3 hover:text-ink"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', state.busy && 'animate-spin')} aria-hidden />
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-line">
            {state.items.length === 0 ? (
              <p className="px-4 py-8 text-center text-[12.5px] text-muted">
                No new user signups or legal alerts yet. You’ll be notified here and by email at {SUPER_ADMIN_EMAIL}.
              </p>
            ) : (
              state.items.map((n) => {
                const Icon = iconForKind(n.kind);
                const unread = !n.read_at;
                const ts = Date.parse(n.created_at);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      state.markOneRead(n);
                    }}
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
