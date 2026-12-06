import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiFetch } from '../../lib/api';
import { SUPER_ADMIN_EMAIL } from '../../lib/superAdmin';
import { supabase } from '../../lib/supabase';

export interface SuperAdminNotification {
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

export interface SuperAdminNotificationsState {
  enabled: boolean;
  items: SuperAdminNotification[];
  unreadCount: number;
  busy: boolean;
  refresh: () => void;
  markOneRead: (n: SuperAdminNotification) => void;
  markAllRead: () => void;
}

let channelSeq = 0;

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

/**
 * Single-instance owner notification controller mounted once in AppShell so desktop
 * and mobile top bars share one fetch loop, one unique Supabase Realtime channel,
 * and one toast notification per new signup.
 */
export function useSuperAdminNotifications(): SuperAdminNotificationsState {
  const { isSuperAdmin, isDemo, signedIn } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();

  const enabled = isSuperAdmin && signedIn;
  const [items, setItems] = useState<SuperAdminNotification[]>(() => (isDemo ? demoNotifications() : []));
  const [busy, setBusy] = useState(false);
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
          label:
            n.kind === 'legal.accepted'
              ? 'View legal record'
              : n.kind === 'waitlist.request'
                ? 'Review request'
                : 'Open audit log',
          onClick: () => navigate(targetRouteFor(n)),
        },
      });
    },
    [push, navigate],
  );

  const load = useCallback(
    async (silent = false) => {
      if (!enabled || isDemo) return;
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
    [enabled, isDemo, announce],
  );

  // Initial fetch + 30s background sync
  useEffect(() => {
    if (!enabled || isDemo) return;
    void load(false);
    const t = window.setInterval(() => void load(true), 30_000);
    return () => window.clearInterval(t);
  }, [enabled, isDemo, load]);

  // Unique Realtime channel per effect mount to prevent supabase-js channel reuse collisions
  useEffect(() => {
    if (!enabled || isDemo) return;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      const topic = `super-admin-notifications-${++channelSeq}`;
      channel = supabase
        .channel(topic)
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
            void load(true);
          },
        )
        .subscribe();
    } catch (err) {
      console.warn('[super-admin-notifications] realtime subscribe skipped:', err);
    }

    return () => {
      if (channel) {
        void supabase.removeChannel(channel);
      }
    };
  }, [enabled, isDemo, announce, load]);

  const markOneRead = useCallback(
    (n: SuperAdminNotification) => {
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read_at: x.read_at ?? nowIso } : x)));
      if (!isDemo && !n.read_at) {
        void apiFetch('/api/admin/notifications', { method: 'POST', json: { action: 'markRead', id: n.id } }).catch(
          () => {},
        );
      }
      navigate(targetRouteFor(n));
    },
    [isDemo, navigate],
  );

  const markAllRead = useCallback(() => {
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((x) => ({ ...x, read_at: x.read_at ?? nowIso })));
    if (!isDemo) {
      void apiFetch('/api/admin/notifications', { method: 'POST', json: { action: 'markAllRead' } }).catch(() => {});
    }
  }, [isDemo]);

  const unreadCount = items.filter((n) => !n.read_at).length;

  return {
    enabled,
    items,
    unreadCount,
    busy,
    refresh: () => void load(false),
    markOneRead,
    markAllRead,
  };
}
