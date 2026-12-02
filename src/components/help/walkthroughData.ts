import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  ChartColumn,
  ClipboardList,
  Eye,
  MapPinned,
  Mic,
  RadioTower,
  ScanEye,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Store,
} from 'lucide-react';
import type { Role } from '../../types';

export type WalkthroughAudience = 'business' | 'officer';

export interface WalkthroughStep {
  id: string;
  eyebrow: string;
  title: string;
  summary: string;
  bullets: string[];
  tip?: string;
  icon: LucideIcon;
  tone?: 'default' | 'danger' | 'accent';
  action?: { label: string; to: string };
}

export function audienceForRole(role: Role | null): WalkthroughAudience {
  return role === 'officer' || role === 'admin' ? 'officer' : 'business';
}

export const BUSINESS_STEPS: WalkthroughStep[] = [
  {
    id: 'biz-welcome',
    eyebrow: 'Welcome · Business Member',
    title: 'Your direct line to Downtown Public Safety',
    summary:
      'Use the Core Downtown Memphis Safety Dashboard to report suspicious activity, follow active incidents around your storefront, and coordinate in real time with Downtown public-safety officers.',
    bullets: [
      'Covers the Downtown Memphis Commission (DMC) district: Mississippi River to Danny Thomas Blvd, E.H. Crump Blvd to A.W. Willis Ave.',
      'This dashboard is not 911 — if anyone is in immediate danger, armed, or injured, call 911 first.',
      'You can reopen this guide anytime from the Help button at the top of the screen.',
    ],
    icon: ShieldAlert,
    tone: 'danger',
  },
  {
    id: 'biz-report',
    eyebrow: 'Step 2 · Filing a report',
    title: 'Three fast ways to report what you see',
    summary:
      'Tap Report an incident in the menu to choose the fastest reporting mode for the moment.',
    bullets: [
      'Voice interview — talk naturally to the safety line and it asks follow-up questions and drafts the report for you.',
      'Guided form — type or dictate notes and use "Organize with AI" to structure suspect, vehicle, and location details.',
      'Quick alert — drop a fast pin with category and priority when seconds matter.',
    ],
    tip: 'Add photos, clothing descriptions, direction of travel, and "Happening now" / weapon flags so officers can act fast.',
    icon: Mic,
    tone: 'accent',
    action: { label: 'Open Report Center', to: '/report' },
  },
  {
    id: 'biz-home',
    eyebrow: 'Step 3 · Home & Live Map',
    title: 'Track your reports and nearby alerts',
    summary:
      'Your Home screen pairs a district map centered on your storefront with two tabs: your own open reports and nearby community alerts within half a mile.',
    bullets: [
      'Watch live status updates as officers move your report from New → Acknowledged → Responding → Resolved.',
      'See nearby community alerts and auto-logged Memphis PD scanner dispatches inside the DMC boundary.',
      'Listen to the actual police scanner dispatch audio clip directly inside scanner-logged incident details.',
    ],
    icon: MapPinned,
    action: { label: 'View Home & Map', to: '/home' },
  },
  {
    id: 'biz-followups',
    eyebrow: 'Step 4 · Chronological updates',
    title: 'Add follow-up suspect details as they happen',
    summary:
      'If you spot the same suspicious individual again or notice new clothing, vehicle, or direction details, add them straight onto the existing incident instead of starting from scratch.',
    bullets: [
      'Open any open report or nearby community alert and tap "Add follow-up or suspect details".',
      'Record updated clothing, hair/hat, build, vehicle plate, or cross street.',
      'Every update is appended in strict chronological order (oldest → newest) so officers see how the situation unfolds.',
    ],
    icon: Eye,
  },
  {
    id: 'biz-bolo',
    eyebrow: 'Step 5 · Lookout Board',
    title: 'Stay alert with active BOLOs',
    summary:
      'The Lookout board lists active Be-On-The-Lookout notices issued by Downtown public-safety officers for persons or vehicles of interest.',
    bullets: [
      'Review photos, physical descriptions, and last-seen locations around downtown.',
      'Never approach a BOLO subject — log a sighting right from the lookout card or call 911 if there is danger.',
    ],
    icon: ScanEye,
    action: { label: 'Open Lookout Board', to: '/bolo' },
  },
  {
    id: 'biz-settings',
    eyebrow: 'Step 6 · Quick setup',
    title: 'Pin your storefront and set spoken alerts',
    summary:
      'Finish two quick settings so nearby alerts and one-tap reporting work automatically for your location.',
    bullets: [
      'Save your business name and downtown address in Settings so your storefront pins on the map.',
      'Turn on spoken alerts and pick your preferred voice and minimum alert priority.',
      'Add a Passkey (Face ID / Touch ID) for instant sign-in without waiting for email links.',
    ],
    icon: Store,
    action: { label: 'Open Settings', to: '/account' },
  },
];

export const OFFICER_STEPS: WalkthroughStep[] = [
  {
    id: 'off-ops',
    eyebrow: 'Welcome · Public Safety Operations',
    title: 'Command the district from Operations Center',
    summary:
      'Operations Center combines a live prioritized queue (P1–P4), interactive DMC district map, and real-time activity feed in one view.',
    bullets: [
      'Filter the queue by Open, Mine, All, Closed, priority level, or incident category.',
      'Toggle map layers for the DMC core boundary, incident density heatmap, BOLO last-seen pins, member businesses, and 7-day MPD open data.',
      'Reopen this walkthrough anytime from the Help button at the top bar.',
    ],
    icon: ShieldCheck,
    tone: 'accent',
    action: { label: 'Open Operations Center', to: '/ops' },
  },
  {
    id: 'off-scanner',
    eyebrow: 'Step 2 · Live Police Scanner',
    title: 'Inline MPD scanner & automatic DMC logging',
    summary:
      'Listen to the Memphis PD & Shelby County scanner inline (Play, Stop, Mute, and Volume right in the activity pane — no popups needed).',
    bullets: [
      'A 24/7 scanner worker listens continuously, parses dispatches, and verifies coordinates strictly inside the DMC polygon.',
      'In-district calls are pinned to the map automatically with a "Police scanner" badge and their captured dispatch audio snippet.',
      'Subsequent radio updates for the same call or responding unit merge chronologically into the incident instead of creating duplicate pins.',
    ],
    icon: RadioTower,
  },
  {
    id: 'off-triage',
    eyebrow: 'Step 3 · Triage & Chronological Follow-Ups',
    title: 'Work incidents from dispatch to resolution',
    summary:
      'Click any card in the queue or pin on the map to open the full incident detail panel and coordinate response.',
    bullets: [
      'Move status through Acknowledge → Responding → Resolved (with outcome), assign yourself, and adjust priority.',
      'Review photos, full voice/scanner transcripts, and play attached Police scanner audio clips.',
      'Use "Add follow-up or suspect details" to append suspect appearance, vehicle, or movement updates chronologically (toggle Internal only for officer-only notes).',
    ],
    icon: ClipboardList,
  },
  {
    id: 'off-patrol',
    eyebrow: 'Step 4 · Patrol Reporting',
    title: 'File hands-free patrol reports on the move',
    summary:
      'Log suspicious persons, vehicles, or incidents you observe on patrol directly from Report an incident.',
    bullets: [
      'Voice interview supports hands-free patrol mode — speak what you see and it geocodes inside DMC bounds and submits automatically.',
      'Choose whether a report is shared with the business community or kept Officers only.',
    ],
    icon: Mic,
    action: { label: 'Open Report Center', to: '/report' },
  },
  {
    id: 'off-briefing-bolo',
    eyebrow: 'Step 5 · Spoken Alerts, Briefings & BOLOs',
    title: 'Stay hands-free with briefings and Lookouts',
    summary:
      'Let the dashboard speak urgent incoming reports aloud and summarize recent shift activity.',
    bullets: [
      'Toggle spoken alerts in the Operations Center bar and play an AI-generated Shift Briefing anytime.',
      'Promote any report to an active Lookout (BOLO) with one click so both officers and member businesses watch for repeat sightings.',
    ],
    icon: Bell,
    action: { label: 'Open Lookout Board', to: '/bolo' },
  },
  {
    id: 'off-insights',
    eyebrow: 'Step 6 · Insights & Preferences',
    title: 'Review district trends and tune your setup',
    summary:
      'Track downtown hot spots, response times, and reporting channels (businesses, officers, and auto-logged police scanner) in Insights.',
    bullets: [
      'Switch between 24h, 7-day, and 30-day windows to spot repeat locations and peak hours.',
      'Customize your alert voice, alert threshold, and Passkeys in Settings (admins also manage invitations, access codes, TV wall links, and scanner health in Administration).',
    ],
    icon: ChartColumn,
    action: { label: 'View Insights', to: '/insights' },
  },
];

export function stepsForRole(role: Role | null): WalkthroughStep[] {
  const audience = audienceForRole(role);
  if (audience === 'business') return BUSINESS_STEPS;
  if (role === 'admin') {
    return OFFICER_STEPS.map((s) =>
      s.id === 'off-insights'
        ? { ...s, icon: Settings, action: { label: 'Open Administration', to: '/admin' } }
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
