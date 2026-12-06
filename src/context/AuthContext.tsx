import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase, supabaseConfigured, SITE_URL } from '../lib/supabase';
import { DEMO_PERSONAS } from '../data/demo';
import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_FRAMEWORK_PILLARS,
  LEGAL_SECTIONS,
  LEGAL_TERMS_VERSION,
  PLATFORM_NAME,
} from '../data/legal';
import { flushActivities, trackActivity } from '../lib/activityTracker';
import { apiFetch } from '../lib/api';
import { clearSignedPhotoUrls } from '../lib/media';
import { isSuperAdminEmail } from '../lib/superAdmin';
import type { Profile, Role } from '../types';

interface AuthContextType {
  /** Real Supabase credentials are configured (vs. demo mode). */
  configured: boolean;
  isDemo: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  role: Role | null;
  /** Signed in (connected) or a demo role picked (demo). */
  signedIn: boolean;
  /** Stable id for the acting user (Supabase uid or a demo persona id). */
  userId: string | null;
  displayName: string;
  email: string | null;
  isOfficer: boolean;
  isAdmin: boolean;
  /** True ONLY for the owner Super Admin account (sardoru@gmail.com with admin role; or demo admin). */
  isSuperAdmin: boolean;
  /** True when the signed-in account has accepted the current LEGAL_TERMS_VERSION. */
  termsAccepted: boolean;
  termsAcceptedAt: string | null;
  termsVersion: string | null;
  acceptLegalTerms: () => Promise<void>;
  sendMagicLink: (email: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  /** Demo mode only: act as a business / officer / admin (null = signed out). */
  setDemoRole: (role: Role | null) => void;
}

const AuthContext = createContext<AuthContextType | null>(null);
const DEMO_ROLE_KEY = 'dt-demo-role';
const DEMO_LEGAL_PREFIX = 'dt-legal-accepted-';

interface LocalAcceptance {
  version: string;
  acceptedAt: string;
}

function readDemoAcceptance(uid: string | null): LocalAcceptance | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`${DEMO_LEGAL_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalAcceptance>;
    if (typeof parsed.version === 'string' && typeof parsed.acceptedAt === 'string') {
      return { version: parsed.version, acceptedAt: parsed.acceptedAt };
    }
  } catch {
    /* ignore storage errors */
  }
  return null;
}

function writeDemoAcceptance(uid: string, record: LocalAcceptance): void {
  try {
    localStorage.setItem(`${DEMO_LEGAL_PREFIX}${uid}`, JSON.stringify(record));
  } catch {
    /* private mode */
  }
}

function isMissingLegalColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /terms_version|terms_accepted_at/i.test(error.message ?? '')
  );
}

/** Resolves null when the row doesn't exist; throws when the read fails. */
async function fetchProfile(userId: string): Promise<Profile | null> {
  // The handle_new_user trigger creates the profile row; retry briefly in case
  // of a first-login race.
  let selectCols = 'id, email, role, display_name, terms_version, terms_accepted_at';
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await supabase
      .from('profiles')
      .select(selectCols)
      .eq('id', userId)
      .maybeSingle();
    if (data) return data as unknown as Profile;
    // Graceful fallback if deployed before migration 0011_legal_acceptance.sql runs.
    if (isMissingLegalColumnError(error) && selectCols.includes('terms_version')) {
      selectCols = 'id, email, role, display_name';
      continue;
    }
    if (error && error.code !== 'PGRST116') throw error;
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

function sameProfile(a: Profile | null, b: Profile | null): boolean {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.id === b.id &&
      a.email === b.email &&
      a.role === b.role &&
      a.display_name === b.display_name &&
      (a.terms_version ?? null) === (b.terms_version ?? null) &&
      (a.terms_accepted_at ?? null) === (b.terms_accepted_at ?? null))
  );
}

function readDemoRole(): Role | null {
  try {
    const v = localStorage.getItem(DEMO_ROLE_KEY);
    return v === 'business' || v === 'officer' || v === 'admin' ? v : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  // Kept separate from `session` so it only changes when the account does:
  // auth-js re-emits SIGNED_IN with a fresh session object every time the tab
  // becomes visible, and everything keyed on `user` would reload.
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoadedFor, setProfileLoadedFor] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(supabaseConfigured);
  const [demoRole, setDemoRoleState] = useState<Role | null>(() => (supabaseConfigured ? null : readDemoRole()));
  const [localAcceptances, setLocalAcceptances] = useState<Record<string, LocalAcceptance>>({});
  const mounted = useRef(true);

  const applySession = useCallback((s: Session | null) => {
    setSession(s);
    const next = s?.user ?? null;
    setUser((prev) => {
      if (
        prev &&
        next &&
        prev.id === next.id &&
        prev.email === next.email &&
        prev.user_metadata?.terms_version === next.user_metadata?.terms_version &&
        prev.user_metadata?.terms_accepted_at === next.user_metadata?.terms_accepted_at
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const loadProfile = useCallback(async (s: Session | null) => {
    const uid = s?.user?.id;
    if (!uid) {
      setProfile(null);
      setProfileLoadedFor(null);
      return;
    }
    try {
      const p = await fetchProfile(uid);
      if (mounted.current) {
        setProfile((prev) => (sameProfile(prev, p) ? prev : p));
        setProfileLoadedFor(uid);
      }
    } catch (err) {
      // A failed refresh (e.g. Wi-Fi still waking up) keeps the profile we
      // already have for this account instead of dropping the user's role.
      console.warn('[auth] profile refresh failed', err);
      if (mounted.current) {
        setProfile((prev) => (prev?.id === uid ? prev : null));
        setProfileLoadedFor(uid);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (!supabaseConfigured) return;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted.current) return;
      applySession(data.session);
      await loadProfile(data.session);
      if (mounted.current) setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT') {
        clearSignedPhotoUrls();
        setLocalAcceptances({});
      }
      applySession(s);
      void loadProfile(s);
    });

    return () => {
      mounted.current = false;
      sub.subscription.unsubscribe();
    };
  }, [applySession, loadProfile]);

  const sendMagicLink = useCallback(async (email: string) => {
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: `${SITE_URL}/auth/callback`, shouldCreateUser: true },
    });
    if (error) throw error;
  }, []);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) throw error;
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${SITE_URL}/auth/callback?password=setup`,
    });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    trackActivity({
      category: 'auth',
      eventType: 'auth.password_updated',
      actionLabel: 'Updated account password',
      targetType: 'auth',
      targetLabel: 'Password',
    });
  }, []);

  const setDemoRole = useCallback((role: Role | null) => {
    setDemoRoleState(role);
    try {
      if (role) localStorage.setItem(DEMO_ROLE_KEY, role);
      else localStorage.removeItem(DEMO_ROLE_KEY);
    } catch {
      /* private mode */
    }
  }, []);

  const signOut = useCallback(async () => {
    trackActivity({
      category: 'auth',
      eventType: 'auth.signout',
      actionLabel: 'Signed out of dashboard',
      targetType: 'auth',
      targetLabel: 'Sign out',
    });
    await flushActivities(true);
    if (!supabaseConfigured) {
      setDemoRole(null);
      return;
    }
    await supabase.auth.signOut();
    setProfile(null);
    setProfileLoadedFor(null);
    setLocalAcceptances({});
  }, [setDemoRole]);

  const refreshProfile = useCallback(async () => {
    await loadProfile(session);
  }, [loadProfile, session]);

  const isDemo = !supabaseConfigured;
  const role: Role | null = isDemo ? demoRole : (profile?.role ?? null);
  const persona = isDemo && demoRole ? DEMO_PERSONAS[demoRole] : null;
  const userId = persona?.id ?? user?.id ?? null;
  const email = persona?.email ?? user?.email ?? null;
  const displayName =
    persona?.name ?? (profile?.display_name || (email ? email.split('@')[0] : '') || 'Account');

  const acceptLegalTerms = useCallback(async () => {
    const acceptedAt = new Date().toISOString();
    if (isDemo) {
      if (!userId) return;
      const record: LocalAcceptance = { version: LEGAL_TERMS_VERSION, acceptedAt };
      writeDemoAcceptance(userId, record);
      setLocalAcceptances((prev) => ({ ...prev, [userId]: record }));
      trackActivity({
        category: 'legal',
        eventType: 'legal.accepted',
        actionLabel: `Accepted Legal Terms & Privacy Policy (v${LEGAL_TERMS_VERSION})`,
        targetType: 'legal',
        targetId: LEGAL_TERMS_VERSION,
        targetLabel: `Legal Terms v${LEGAL_TERMS_VERSION}`,
        meta: { version: LEGAL_TERMS_VERSION },
      });
      return;
    }
    if (!user) throw new Error('You must be signed in to accept the terms.');

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : '';
    let persisted = false;
    let finalAcceptedAt = acceptedAt;
    let lastError: unknown = null;

    // 1. Primary durable store: /api/legal/accept (archives full agreement version
    //    snapshot + SHA-256 + signer record + notifies Super Admin via dashboard & email).
    try {
      const apiRes = await apiFetch<{ terms_accepted_at?: string }>('/api/legal/accept', {
        method: 'POST',
        json: {
          version: LEGAL_TERMS_VERSION,
          effectiveDate: LEGAL_EFFECTIVE_DATE,
          title: `${PLATFORM_NAME} — Legal Protections, Terms of Service & Privacy Policy`,
          acknowledgments: [
            'emergency_non_affiliation_scanner',
            'terms_privacy_indemnification_continual_use',
          ],
          agreementSnapshot: {
            version: LEGAL_TERMS_VERSION,
            effectiveDate: LEGAL_EFFECTIVE_DATE,
            platform: PLATFORM_NAME,
            pillars: LEGAL_FRAMEWORK_PILLARS,
            sections: LEGAL_SECTIONS,
          },
        },
      });
      persisted = true;
      if (apiRes?.terms_accepted_at) finalAcceptedAt = apiRes.terms_accepted_at;
    } catch (apiErr) {
      lastError = apiErr;
      // Fallback for plain `vite dev` (no /api server): call the DB RPC directly.
      const { data: rpcData, error: rpcError } = await supabase.rpc('accept_legal_terms', {
        p_version: LEGAL_TERMS_VERSION,
        p_user_agent: ua,
      });
      if (!rpcError) {
        persisted = true;
        if (rpcData && typeof rpcData === 'object' && 'terms_accepted_at' in rpcData) {
          const ts = (rpcData as { terms_accepted_at?: unknown }).terms_accepted_at;
          if (typeof ts === 'string' && ts) finalAcceptedAt = ts;
        }
      } else {
        lastError = rpcError;
        console.warn('[auth] accept_legal_terms rpc failed, falling back to user metadata', rpcError);
      }
    }

    // 2. Secondary durable store: Supabase Auth user metadata (also keeps acceptance working
    //    seamlessly if the frontend ships before migration 0011 is applied).
    const { data: updatedUser, error: metaError } = await supabase.auth.updateUser({
      data: {
        terms_version: LEGAL_TERMS_VERSION,
        terms_accepted_at: finalAcceptedAt,
      },
    });
    if (!metaError) {
      persisted = true;
      if (updatedUser.user) setUser(updatedUser.user);
    } else if (!persisted) {
      lastError = metaError;
    }

    if (!persisted) {
      throw lastError instanceof Error
        ? lastError
        : new Error('Could not record your acceptance. Please check your connection and try again.');
    }

    setLocalAcceptances((prev) => ({
      ...prev,
      [user.id]: { version: LEGAL_TERMS_VERSION, acceptedAt: finalAcceptedAt },
    }));
    setProfile((prev) =>
      prev && prev.id === user.id
        ? { ...prev, terms_version: LEGAL_TERMS_VERSION, terms_accepted_at: finalAcceptedAt }
        : prev,
    );
    trackActivity({
      category: 'legal',
      eventType: 'legal.accepted',
      actionLabel: `Accepted Legal Terms & Privacy Policy (v${LEGAL_TERMS_VERSION})`,
      targetType: 'legal',
      targetId: LEGAL_TERMS_VERSION,
      targetLabel: `Legal Terms v${LEGAL_TERMS_VERSION}`,
      meta: { version: LEGAL_TERMS_VERSION },
    });
  }, [isDemo, user, userId]);

  const demoSaved = isDemo ? (userId ? localAcceptances[userId] ?? readDemoAcceptance(userId) : null) : null;
  const metaVersion = typeof user?.user_metadata?.terms_version === 'string' ? user.user_metadata.terms_version : null;
  const metaAcceptedAt =
    typeof user?.user_metadata?.terms_accepted_at === 'string' ? user.user_metadata.terms_accepted_at : null;
  const localConnected = !isDemo && user ? localAcceptances[user.id] : null;

  const termsVersion = isDemo
    ? (demoSaved?.version ?? null)
    : (localConnected?.version ?? profile?.terms_version ?? metaVersion ?? null);
  const termsAcceptedAt = isDemo
    ? (demoSaved?.acceptedAt ?? null)
    : (localConnected?.acceptedAt ?? profile?.terms_accepted_at ?? metaAcceptedAt ?? null);
  const termsAccepted = termsVersion === LEGAL_TERMS_VERSION;

  // Hold the loading gate briefly right after a fresh sign-in until the user's
  // profile row has loaded (unless metadata already proves current acceptance).
  const authLoading =
    !isDemo && (loading || (Boolean(session && user) && profileLoadedFor !== user!.id && !termsAccepted));

  return (
    <AuthContext.Provider
      value={{
        configured: supabaseConfigured,
        isDemo,
        loading: authLoading,
        session,
        user,
        profile,
        role,
        signedIn: isDemo ? Boolean(demoRole) : Boolean(session),
        userId,
        displayName,
        email,
        isOfficer: role === 'officer' || role === 'admin',
        isAdmin: role === 'admin',
        isSuperAdmin: isDemo ? role === 'admin' : role === 'admin' && isSuperAdminEmail(email),
        termsAccepted,
        termsAcceptedAt,
        termsVersion,
        acceptLegalTerms,
        sendMagicLink,
        signInWithPassword,
        sendPasswordReset,
        updatePassword,
        signOut,
        refreshProfile,
        setDemoRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
