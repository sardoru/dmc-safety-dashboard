import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { flushActivities, setActivityActor, trackActivity } from '../lib/activityTracker';

const INTERACTIVE_SELECTOR =
  'button, a[href], [role="button"], [role="tab"], [role="menuitem"], summary, input[type="checkbox"], input[type="radio"], [data-track], [data-tour]';

const ROUTE_TITLES: Record<string, string> = {
  '/home': 'Business Home',
  '/ops': 'Operations Center',
  '/report': 'Report Center',
  '/bolo': 'Lookout Board (BOLOs)',
  '/insights': 'Insights & Analytics',
  '/admin': 'Administration Portal',
  '/audit': 'Super Admin Audit Log',
  '/account': 'Account Settings',
  '/legal': 'Legal Protections & Terms',
  '/live': 'Live Public Map',
  '/login': 'Sign In',
  '/join': 'Join Network',
  '/welcome': 'Landing Page',
};

function readableLabel(el: HTMLElement): string {
  const explicit =
    el.getAttribute('data-track-label') ||
    el.getAttribute('aria-label') ||
    el.getAttribute('title');
  if (explicit && explicit.trim()) return explicit.trim().slice(0, 100);

  if (el instanceof HTMLInputElement) {
    const id = el.id;
    if (id) {
      const lbl = document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(id)}"]`);
      if (lbl?.innerText?.trim()) return lbl.innerText.trim().slice(0, 100);
    }
    const parentLabel = el.closest('label');
    if (parentLabel?.innerText?.trim()) return parentLabel.innerText.trim().slice(0, 100);
    return el.name || el.type;
  }

  const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  if (text) return text.slice(0, 100);

  if (el instanceof HTMLAnchorElement && el.getAttribute('href')) {
    return el.getAttribute('href')!.slice(0, 100);
  }
  return el.getAttribute('data-tour') || el.id || el.tagName.toLowerCase();
}

/**
 * Global activity bridge mounted inside AuthProvider + BrowserRouter.
 * Automatically records every authenticated user's page navigations, interactive
 * clicks, and form submissions to the Owner Super Admin Audit Log without ever
 * capturing password values or secret tokens.
 */
export default function ActivityTrackerBridge() {
  const { signedIn, userId, email, role, displayName, isDemo } = useAuth();
  const location = useLocation();
  const lastTrackedRoute = useRef<string>('');

  // Keep the tracker bound to the current signed-in actor and record session start once.
  useEffect(() => {
    if (signedIn && userId) {
      setActivityActor({ userId, email, role, displayName, isDemo });
      try {
        const signinKey = `dt-audit-signin-${userId}`;
        if (!sessionStorage.getItem(signinKey)) {
          sessionStorage.setItem(signinKey, String(Date.now()));
          trackActivity({
            category: 'auth',
            eventType: 'auth.session_started',
            actionLabel: `Signed in as ${email ?? displayName} (${role ?? 'member'})`,
            targetType: 'auth',
            targetId: userId,
            targetLabel: email ?? displayName,
            meta: { role, isDemo },
          });
        }
      } catch {
        /* private mode */
      }
    } else {
      void flushActivities(false);
      setActivityActor(null);
      lastTrackedRoute.current = '';
    }
  }, [signedIn, userId, email, role, displayName, isDemo]);

  // 1. Page navigations
  useEffect(() => {
    if (!signedIn || !userId) return;
    const fullPath = `${location.pathname}${location.search}`;
    if (lastTrackedRoute.current === fullPath) return;
    lastTrackedRoute.current = fullPath;

    const routeName = ROUTE_TITLES[location.pathname] ?? location.pathname;
    trackActivity({
      category: 'navigation',
      eventType: 'page.view',
      actionLabel: `Viewed ${routeName} (${location.pathname})`,
      path: fullPath,
      targetType: 'route',
      targetId: location.pathname,
      targetLabel: routeName,
      meta: location.search ? { query: location.search.slice(0, 120) } : {},
    });
  }, [signedIn, userId, location.pathname, location.search]);

  // 2. Global interactive clicks, form submissions, and tab-close flushes
  useEffect(() => {
    if (!signedIn || !userId) return;

    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const el = target.closest<HTMLElement>(INTERACTIVE_SELECTOR);
      if (!el) return;
      if (el.hasAttribute('data-no-track')) return;
      if (el instanceof HTMLButtonElement && el.disabled) return;

      const label = readableLabel(el);
      const tag = el.tagName.toLowerCase();
      const href = el instanceof HTMLAnchorElement ? el.getAttribute('href') : null;
      const tourId = el.getAttribute('data-tour');
      const roleAttr = el.getAttribute('role');
      const targetType =
        tag === 'a'
          ? 'link'
          : el instanceof HTMLInputElement
            ? el.type
            : roleAttr || tag;

      const meta: Record<string, unknown> = { tag };
      if (href) meta.href = href.slice(0, 160);
      if (tourId) meta.tourId = tourId;
      if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
        meta.checked = el.checked;
      }

      trackActivity({
        category: 'click',
        eventType: 'ui.click',
        actionLabel: `Clicked "${label}"`,
        targetType,
        targetId: (href || tourId || el.id || label).slice(0, 120),
        targetLabel: label,
        meta,
      });
    };

    const onSubmit = (event: SubmitEvent) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const submitter = event.submitter instanceof HTMLElement ? event.submitter : null;
      const submitterLabel = submitter ? readableLabel(submitter) : null;
      const formLabel =
        form.getAttribute('aria-label') ||
        form.getAttribute('name') ||
        form.id ||
        submitterLabel ||
        'Form';

      // Collect ONLY field names (never values) to prevent leaking passwords/secrets.
      const fieldNames = Array.from(form.elements)
        .map((el) => {
          if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) {
            return null;
          }
          if (el instanceof HTMLInputElement && el.type === 'password') return 'password(redacted)';
          return el.name || el.id || null;
        })
        .filter((v): v is string => Boolean(v))
        .slice(0, 12);

      trackActivity({
        category: 'submission',
        eventType: 'form.submit',
        actionLabel: `Submitted "${formLabel}"`,
        targetType: 'form',
        targetId: (form.id || form.getAttribute('name') || formLabel).slice(0, 120),
        targetLabel: formLabel,
        meta: {
          submitButton: submitterLabel ?? undefined,
          fields: fieldNames,
        },
      });
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushActivities(true);
      }
    };

    const onPageHide = () => {
      void flushActivities(true);
    };

    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [signedIn, userId]);

  return null;
}
