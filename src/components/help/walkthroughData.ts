import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Bell,
  ChartColumn,
  CircleHelp,
  ClipboardList,
  Eye,
  MapPinned,
  Mic,
  Phone,
  RadioTower,
  ScanEye,
  Settings,
  ShieldAlert,
  Store,
  Volume2,
} from 'lucide-react';
import type { Role } from '../../types';

export type WalkthroughAudience = 'business' | 'officer';
export type PopoverPlacement = 'auto' | 'top' | 'bottom' | 'left' | 'right';

export interface WalkthroughStep {
  id: string;
  eyebrow: string;
  title: string;
  summary: string;
  tip?: string;
  /** Shown only when the target section is hidden at the current viewport width. */
  hiddenHint?: string;
  /** Route where the target element lives; navigating here ensures the highlight is on screen. */
  route?: string;
  /** Ordered `data-tour` IDs to highlight; the first currently visible element wins. */
  targets: string[];
  placement?: PopoverPlacement;
  icon: LucideIcon;
  tone?: 'default' | 'danger' | 'accent';
}

export function audienceForRole(role: Role | null): WalkthroughAudience {
  return role === 'officer' || role === 'admin' ? 'officer' : 'business';
}

export const BUSINESS_STEPS: WalkthroughStep[] = [
  {
    id: 'biz-quick-report',
    eyebrow: 'Report an incident',
    title: 'Three fast ways to report',
    summary:
      'Start a report right from here: Talk for a hands-free voice interview, Form for detailed notes, or Quick alert when seconds count.',
    tip: 'You can also tap "Report an incident" in the menu from any screen.',
    route: '/home',
    targets: ['biz-quick-report', 'nav-report'],
    placement: 'bottom',
    icon: Mic,
    tone: 'accent',
  },
  {
    id: 'biz-reports',
    eyebrow: 'Reports & chronological updates',
    title: 'Track reports & add suspect details',
    summary:
      'Switch between My reports and Nearby alerts within half a mile. Open any incident to play attached police scanner audio clips or add chronological follow-up suspect details as new info comes in.',
    route: '/home',
    targets: ['biz-reports'],
    placement: 'right',
    icon: Eye,
  },
  {
    id: 'biz-map',
    eyebrow: 'Live block map',
    title: 'Watch activity around your storefront',
    summary:
      'Centered on your business inside the Downtown Memphis Commission boundary, showing nearby community alerts, your open reports, and active lookouts.',
    route: '/home',
    targets: ['biz-map'],
    placement: 'left',
    icon: MapPinned,
  },
  {
    id: 'biz-alerts',
    eyebrow: 'Spoken alerts',
    title: 'Hands-free voice alerts at the counter',
    summary:
      'Toggle Spoken alerts on to hear nearby alerts and officer updates read aloud automatically. Customize the voice and priority threshold in Settings.',
    route: '/home',
    targets: ['biz-alerts'],
    placement: 'left',
    icon: Volume2,
  },
  {
    id: 'biz-bolos',
    eyebrow: 'Lookout board',
    title: 'Active Be-On-The-Lookout notices',
    summary:
      'Review active BOLOs issued by Downtown public-safety officers. Never approach a subject — log a sighting straight from the Lookout board.',
    route: '/home',
    targets: ['biz-bolos', 'nav-bolo'],
    placement: 'left',
    icon: ScanEye,
  },
  {
    id: 'biz-settings',
    eyebrow: 'Storefront & sign-in',
    title: 'Pin your storefront & add Passkeys',
    summary:
      'Open Settings to save your business name and downtown address for one-tap reporting, pick your alert voice, and add Face ID / Touch ID Passkeys.',
    targets: ['nav-settings'],
    placement: 'right',
    icon: Store,
  },
  {
    id: 'biz-911',
    eyebrow: 'Emergency reminder',
    title: 'Always call 911 for emergencies',
    summary:
      'This dashboard connects you with Downtown public safety — it is not 911. If anyone is in immediate danger, armed, or injured, call 911 first.',
    targets: ['nav-911'],
    placement: 'right',
    icon: ShieldAlert,
    tone: 'danger',
  },
  {
    id: 'biz-help',
    eyebrow: 'Anytime reference',
    title: 'Bring back this walkthrough anytime',
    summary:
      'Click Help at the top of the screen whenever you or a teammate want to walk through the dashboard again.',
    targets: ['top-help'],
    placement: 'bottom',
    icon: CircleHelp,
    tone: 'accent',
  },
];

export const OFFICER_STEPS: WalkthroughStep[] = [
  {
    id: 'off-kpis',
    eyebrow: 'District pulse',
    title: 'Live Operations Center metrics',
    summary:
      'Track new reports awaiting pickup, open P1–P2 urgent calls, median time to acknowledge, 24-hour volume, and active BOLOs at a glance.',
    route: '/ops',
    targets: ['ops-kpis'],
    placement: 'bottom',
    icon: Activity,
    tone: 'accent',
  },
  {
    id: 'off-queue',
    eyebrow: 'Incident queue',
    title: 'Triage, scanner clips & follow-ups',
    summary:
      'Filter by Open, Mine, priority, or category. Click any report to acknowledge/respond, play captured police scanner audio snippets, or append chronological suspect details.',
    route: '/ops',
    targets: ['ops-queue', 'ops-mobile-tabs'],
    placement: 'right',
    icon: ClipboardList,
  },
  {
    id: 'off-map',
    eyebrow: 'Interactive DMC map',
    title: 'Live pins, heatmap & district layers',
    summary:
      'Select pins directly on the map and toggle layers for the DMC core boundary, incident heatmap, BOLO last-seen pins, member businesses, and 7-day MPD open data.',
    route: '/ops',
    targets: ['ops-map', 'ops-mobile-tabs'],
    placement: 'left',
    icon: MapPinned,
  },
  {
    id: 'off-scanner',
    eyebrow: 'Live Memphis PD scanner',
    title: 'Inline scanner & automatic DMC logging',
    summary:
      'Control play, stop, mute, and volume right inside the dashboard. Our 24/7 scanner listener auto-logs in-district DMC dispatches with audio clips and merges radio follow-ups chronologically.',
    hiddenHint:
      'Visible in the right-hand Activity rail on wide screens (≥ 1536px) and under the Activity tab on mobile/tablet.',
    route: '/ops',
    targets: ['ops-scanner', 'ops-mobile-tabs'],
    placement: 'left',
    icon: RadioTower,
  },
  {
    id: 'off-voice-tools',
    eyebrow: 'Hands-free audio',
    title: 'Spoken alerts & AI Shift Briefing',
    summary:
      'Enable Voice alerts to hear urgent incoming reports read aloud on patrol, and play an AI Shift Briefing anytime for a quick summary of recent district activity.',
    route: '/ops',
    targets: ['ops-voice-tools'],
    placement: 'bottom',
    icon: Bell,
  },
  {
    id: 'off-report',
    eyebrow: 'Patrol reporting',
    title: 'Hands-free patrol voice reports',
    summary:
      'Log incidents observed on patrol with Voice interview, guided Form, or Quick alert — and choose whether to share with businesses or keep Officers only.',
    targets: ['nav-report'],
    placement: 'right',
    icon: Mic,
  },
  {
    id: 'off-bolo',
    eyebrow: 'Lookout board',
    title: 'Issue & manage active BOLOs',
    summary:
      'Create and update active Be-On-The-Lookout notices with descriptions, photos, and sightings shared with officers and downtown businesses.',
    targets: ['nav-bolo'],
    placement: 'right',
    icon: ScanEye,
  },
  {
    id: 'off-insights',
    eyebrow: 'Trends & analytics',
    title: 'District Insights & reporting channels',
    summary:
      'Review hot spots, peak hours, response times, and the breakdown across business reports, officer patrol logs, and auto-logged police scanner dispatches.',
    targets: ['nav-insights'],
    placement: 'right',
    icon: ChartColumn,
  },
  {
    id: 'off-help',
    eyebrow: 'Anytime reference',
    title: 'Bring back this walkthrough anytime',
    summary:
      'Click Help at the top of the screen whenever you want to replay this guided tour. Remember: always call 911 for life-safety emergencies.',
    targets: ['top-help'],
    placement: 'bottom',
    icon: Phone,
    tone: 'accent',
  },
];

export function stepsForRole(role: Role | null): WalkthroughStep[] {
  const audience = audienceForRole(role);
  if (audience === 'business') return BUSINESS_STEPS;
  if (role === 'admin') {
    return OFFICER_STEPS.map((s) =>
      s.id === 'off-insights'
        ? {
            ...s,
            eyebrow: 'Admin & Insights',
            title: 'Administration, TV wall & scanner health',
            summary:
              'Manage member invites, access codes, UniFi TV wall links, and live police scanner health in Administration — and review district trends in Insights.',
            targets: ['nav-admin', 'nav-insights'],
            icon: Settings,
          }
        : s,
    );
  }
  return OFFICER_STEPS;
}

const STORAGE_PREFIX = 'dt-walkthrough-seen-v1';

export function walkthroughStorageKey(userId: string | null, role: Role | null): string {
  return `${STORAGE_PREFIX}:${userId || 'demo'}:${audienceForRole(role)}`;
}

export function hasSeenWalkthrough(userId: string | null, role: Role | null): boolean {
  try {
    return localStorage.getItem(walkthroughStorageKey(userId, role)) === '1';
  } catch {
    return false;
  }
}

export function markWalkthroughSeen(userId: string | null, role: Role | null): void {
  try {
    localStorage.setItem(walkthroughStorageKey(userId, role), '1');
  } catch {
    /* ignore storage quota/privacy mode */
  }
}
