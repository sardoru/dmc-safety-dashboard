import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileText,
  Printer,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  LEGAL_EFFECTIVE_DATE,
  LEGAL_FRAMEWORK_PILLARS,
  LEGAL_SECTIONS,
  LEGAL_TERMS_VERSION,
  PLATFORM_NAME,
  type LegalSection,
} from '../../data/legal';
import { useNow } from '../../hooks/useNow';
import { apiFetch } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import type { Role } from '../../types';
import RoleChip from '../account/RoleChip';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Banner, EmptyState } from '../ui/Feedback';
import { Segmented } from '../ui/Form';
import { Avatar, Stat } from '../ui/Misc';
import { Dialog } from '../ui/Overlay';
import ListSkeleton from './ListSkeleton';

interface AcceptanceRecord {
  id: string;
  user_id: string;
  email: string | null;
  display_name: string;
  user_role: string | null;
  terms_version: string;
  accepted_at: string;
  acknowledgments: string[];
  agreement_sha256: string | null;
  user_agent: string | null;
}

interface ArchivedVersion {
  version: string;
  effective_date: string;
  title: string;
  content_sha256: string;
  agreement_json: {
    version?: string;
    effectiveDate?: string;
    platform?: string;
    sections?: LegalSection[];
  };
  created_at: string;
}

interface PendingMember {
  id: string;
  email: string | null;
  display_name: string;
  role: string | null;
  last_terms_version: string | null;
  created_at: string | null;
}

interface LegalAgreementsResponse {
  acceptances: AcceptanceRecord[];
  versions: ArchivedVersion[];
  pendingMembers: PendingMember[];
  summary: {
    totalMembers: number;
    acceptedCurrent: number;
    pendingCount: number;
    totalRecords: number;
    currentVersion: string;
  };
  migrationPending?: boolean;
}

type ViewTab = 'signed' | 'pending' | 'versions';

const ACK_LABELS: Record<string, string> = {
  emergency_non_affiliation_scanner:
    'Acknowledged invite-only non-affiliation with law enforcement/government, not an official dispatch channel, not for emergency use (call 911), and scanner audio carries no guarantee of timeliness or completeness.',
  terms_privacy_indemnification_continual_use:
    'Agreed to Terms of Service (personal, non-commercial monitoring; no uptime/accuracy guarantee), Privacy Policy (standard server logs; no audio stream recording; no listener IP identification tracking), Indemnification & Hold Harmless, Limitation of Liability, and continual-use ongoing agreement.',
};

function demoLegalResponse(): LegalAgreementsResponse {
  const now = Date.now();
  const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const acceptances: AcceptanceRecord[] = [
    {
      id: 'demo-legal-1',
      user_id: 'demo-user-business',
      email: 'dana@riverbluff.example',
      display_name: 'Dana Whitfield',
      user_role: 'business',
      terms_version: LEGAL_TERMS_VERSION,
      accepted_at: ago(2),
      acknowledgments: ['emergency_non_affiliation_scanner', 'terms_privacy_indemnification_continual_use'],
      agreement_sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)',
    },
    {
      id: 'demo-legal-2',
      user_id: 'demo-user-officer',
      email: 't.hayes@downtownsafety.example',
      display_name: 'Officer T. Hayes',
      user_role: 'officer',
      terms_version: LEGAL_TERMS_VERSION,
      accepted_at: ago(6),
      acknowledgments: ['emergency_non_affiliation_scanner', 'terms_privacy_indemnification_continual_use'],
      agreement_sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    },
  ];
  return {
    acceptances,
    versions: [
      {
        version: LEGAL_TERMS_VERSION,
        effective_date: LEGAL_EFFECTIVE_DATE,
        title: `${PLATFORM_NAME} — Legal Protections, Terms of Service & Privacy Policy`,
        content_sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        agreement_json: {
          version: LEGAL_TERMS_VERSION,
          effectiveDate: LEGAL_EFFECTIVE_DATE,
          platform: PLATFORM_NAME,
          sections: LEGAL_SECTIONS,
        },
        created_at: ago(24),
      },
    ],
    pendingMembers: [
      {
        id: 'demo-pending-1',
        email: 'orders@frontstreetdeli.example',
        display_name: 'Hannah Brooks',
        role: 'business',
        last_terms_version: null,
        created_at: ago(12),
      },
    ],
    summary: {
      totalMembers: 3,
      acceptedCurrent: 2,
      pendingCount: 1,
      totalRecords: 2,
      currentVersion: LEGAL_TERMS_VERSION,
    },
  };
}

function downloadFile(content: string, mime: string, filename: string): void {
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

function asRole(r: string | null): Role | null {
  return r === 'business' || r === 'officer' || r === 'admin' ? r : null;
}

/**
 * Administrative Portal → Legal Agreements tab:
 * Stores, displays, searches, inspects, prints, and exports every member's
 * signed Terms of Service / Privacy Policy / Disclaimer acceptance alongside
 * the archived verbatim legal agreement versions.
 */
export default function LegalAgreementsPanel() {
  const { isDemo } = useAuth();
  const now = useNow();

  const [view, setView] = useState<ViewTab>('signed');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<LegalAgreementsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inspectRecord, setInspectRecord] = useState<AcceptanceRecord | null>(null);
  const [inspectVersion, setInspectVersion] = useState<ArchivedVersion | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchInput.trim()), 200);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        if (isDemo) {
          const demo = demoLegalResponse();
          if (search) {
            const q = search.toLowerCase();
            demo.acceptances = demo.acceptances.filter((a) =>
              [a.display_name, a.email, a.user_role, a.terms_version].filter(Boolean).join(' ').toLowerCase().includes(q),
            );
            demo.pendingMembers = demo.pendingMembers.filter((m) =>
              [m.display_name, m.email, m.role].filter(Boolean).join(' ').toLowerCase().includes(q),
            );
          }
          setData(demo);
        } else {
          const qs = search ? `?search=${encodeURIComponent(search)}` : '';
          const res = await apiFetch<LegalAgreementsResponse>(`/api/admin/legal-agreements${qs}`);
          setData(res);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load signed legal agreements.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isDemo, search],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const versionsByKey = useMemo(() => {
    const map = new Map<string, ArchivedVersion>();
    for (const v of data?.versions ?? []) map.set(v.version, v);
    return map;
  }, [data?.versions]);

  // Always include the active canonical version in the Versions tab even before the first new acceptance.
  const displayVersions = useMemo<ArchivedVersion[]>(() => {
    const list = [...(data?.versions ?? [])];
    if (!list.some((v) => v.version === LEGAL_TERMS_VERSION)) {
      list.unshift({
        version: LEGAL_TERMS_VERSION,
        effective_date: LEGAL_EFFECTIVE_DATE,
        title: `${PLATFORM_NAME} — Legal Protections, Terms of Service & Privacy Policy`,
        content_sha256: 'canonical-active',
        agreement_json: {
          version: LEGAL_TERMS_VERSION,
          effectiveDate: LEGAL_EFFECTIVE_DATE,
          platform: PLATFORM_NAME,
          sections: LEGAL_SECTIONS,
        },
        created_at: new Date().toISOString(),
      });
    }
    return list;
  }, [data?.versions]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const dateStamp = new Date().toISOString().slice(0, 10);
      if (isDemo) {
        const rows = data?.acceptances ?? [];
        const lines = [
          'accepted_at,display_name,email,role,terms_version,agreement_sha256,record_id',
          ...rows.map((r) =>
            [r.accepted_at, r.display_name, r.email ?? '', r.user_role ?? '', r.terms_version, r.agreement_sha256 ?? '', r.id]
              .map((v) => `"${String(v).replace(/"/g, '""')}"`)
              .join(','),
          ),
        ];
        downloadFile(lines.join('\r\n'), 'text/csv;charset=utf-8', `dmc-legal-agreements-${dateStamp}.csv`);
        return;
      }
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      const qs = new URLSearchParams({ format: 'csv' });
      if (search) qs.set('search', search);
      const res = await fetch(`/api/admin/legal-agreements?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const csv = await res.text();
      downloadFile(csv, 'text/csv;charset=utf-8', `dmc-legal-agreements-${dateStamp}.csv`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export CSV.');
    } finally {
      setExporting(false);
    }
  };

  const summary = data?.summary;
  const acceptances = data?.acceptances ?? [];
  const pending = data?.pendingMembers ?? [];

  const inspectedSections: LegalSection[] = useMemo(() => {
    if (inspectVersion?.agreement_json?.sections?.length) return inspectVersion.agreement_json.sections;
    if (inspectRecord) {
      const archived = versionsByKey.get(inspectRecord.terms_version);
      if (archived?.agreement_json?.sections?.length) return archived.agreement_json.sections;
    }
    return LEGAL_SECTIONS;
  }, [inspectRecord, inspectVersion, versionsByKey]);

  return (
    <div className="space-y-5">
      {data?.migrationPending && (
        <Banner tone="warning" title="Run migration 0013_super_admin_notifications_and_legal_store.sql for full agreement snapshots">
          Signed acceptance timestamps are active, and applying migration{' '}
          <code className="font-mono text-[12px]">0013_super_admin_notifications_and_legal_store.sql</code> adds archived
          verbatim Terms of Service snapshots, SHA-256 verification checksums, and Super Admin signup alerts.
        </Banner>
      )}

      {error && (
        <Banner tone="danger" title="Could not load legal agreements">
          {error}
        </Banner>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Accepted Current"
          icon={<BadgeCheck className="h-3.5 w-3.5" />}
          value={loading ? '—' : `${summary?.acceptedCurrent ?? 0} / ${summary?.totalMembers ?? 0}`}
          hint={`Version ${summary?.currentVersion ?? LEGAL_TERMS_VERSION}`}
        />
        <Stat
          label="Pending Acceptance"
          icon={<Clock className="h-3.5 w-3.5" />}
          value={loading ? '—' : (summary?.pendingCount ?? 0)}
          tone={!loading && (summary?.pendingCount ?? 0) > 0 ? 'accent' : 'default'}
          hint="Gated on next sign-in"
        />
        <Stat
          label="Signed Records"
          icon={<FileCheck2 className="h-3.5 w-3.5" />}
          value={loading ? '—' : (summary?.totalRecords ?? 0)}
          hint="Immutable ledger entries"
        />
        <Stat
          label="Archived Versions"
          icon={<Scale className="h-3.5 w-3.5" />}
          value={loading ? '—' : displayVersions.length}
          hint={`Effective ${LEGAL_EFFECTIVE_DATE}`}
        />
      </div>

      {/* Main Card */}
      <Card padded={false} className="overflow-hidden">
        <div className="space-y-4 border-b border-line p-5 sm:p-6">
          <CardHeader
            icon={<Scale className="h-[18px] w-[18px]" />}
            title="Stored Legal Agreements & Terms of Service Ledger"
            subtitle="Permanent record of every user's acceptance of the Terms of Service, Privacy Policy, Emergency Disclaimers, and Indemnification."
            action={
              <div className="flex items-center gap-2">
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
                  Export CSV
                </Button>
              </div>
            }
            flush
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented<ViewTab>
              size="sm"
              label="Legal agreement view"
              value={view}
              onChange={setView}
              options={[
                { value: 'signed', label: 'Signed Agreements', count: acceptances.length },
                { value: 'pending', label: 'Pending Acceptance', count: pending.length },
                { value: 'versions', label: 'Terms Versions', count: displayVersions.length },
              ]}
            />

            {view !== 'versions' && (
              <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search member name, email, role…"
                  className="input h-9 pl-9 pr-8 text-[13px]"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setSearch('');
                    }}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-subtle hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* View 1: Signed Agreements */}
        {view === 'signed' &&
          (loading ? (
            <div className="p-5">
              <ListSkeleton rows={5} />
            </div>
          ) : acceptances.length === 0 ? (
            <EmptyState
              compact
              icon={<FileCheck2 className="h-6 w-6" />}
              title="No signed legal agreements yet"
              body="As members sign in and accept the Terms of Service and Privacy Policy, their signed acceptance records appear here."
            />
          ) : (
            <ol className="divide-y divide-line">
              {acceptances.map((rec) => {
                const ts = Date.parse(rec.accepted_at);
                const role = asRole(rec.user_role);
                const isCurrent = rec.terms_version === LEGAL_TERMS_VERSION;
                return (
                  <li
                    key={rec.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-surface-2 sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <Avatar name={rec.display_name} size="sm" className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-ink">{rec.display_name}</p>
                          {role && <RoleChip role={role} />}
                          <span
                            className={
                              isCurrent
                                ? 'inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                                : 'inline-flex items-center gap-1 rounded-full bg-surface-3 px-2 py-0.5 font-mono text-[11px] font-semibold text-muted'
                            }
                          >
                            <BadgeCheck className="h-3 w-3" aria-hidden />v{rec.terms_version}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[12.5px] text-muted">
                          {rec.email ?? 'No email on file'}
                          {rec.agreement_sha256 && (
                            <span className="ml-2 font-mono text-[11px] text-subtle">
                              · SHA-256 {rec.agreement_sha256.slice(0, 12)}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-subtle">
                          Accepted {Number.isFinite(ts) ? new Date(ts).toLocaleString() : rec.accepted_at}
                          {Number.isFinite(ts) ? ` (${timeAgo(ts, now)})` : ''}
                        </p>
                      </div>
                    </div>

                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<FileText className="h-3.5 w-3.5" />}
                      onClick={() => setInspectRecord(rec)}
                    >
                      View signed agreement
                    </Button>
                  </li>
                );
              })}
            </ol>
          ))}

        {/* View 2: Pending Acceptance */}
        {view === 'pending' &&
          (loading ? (
            <div className="p-5">
              <ListSkeleton rows={4} />
            </div>
          ) : pending.length === 0 ? (
            <EmptyState
              compact
              icon={<ShieldCheck className="h-6 w-6" />}
              title="All members have accepted the current Terms"
              body={`Every registered account has accepted Legal Terms v${LEGAL_TERMS_VERSION}.`}
            />
          ) : (
            <ol className="divide-y divide-line">
              {pending.map((m) => {
                const role = asRole(m.role);
                return (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={m.display_name} size="sm" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-ink">{m.display_name}</p>
                          {role && <RoleChip role={role} />}
                        </div>
                        <p className="truncate text-[12.5px] text-muted">{m.email ?? 'No email on file'}</p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/60 bg-amber-50 px-2.5 py-1 text-[11.5px] font-semibold text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300">
                      <Clock className="h-3.5 w-3.5" aria-hidden />
                      {m.last_terms_version ? `Prior v${m.last_terms_version} · Re-accept required` : 'Awaiting first sign-in'}
                    </span>
                  </li>
                );
              })}
            </ol>
          ))}

        {/* View 3: Archived Terms Versions */}
        {view === 'versions' && (
          <ol className="divide-y divide-line">
            {displayVersions.map((v) => {
              const signerCount = acceptances.filter((a) => a.terms_version === v.version).length;
              const isCurrent = v.version === LEGAL_TERMS_VERSION;
              return (
                <li
                  key={v.version}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-ink">Version {v.version}</span>
                      {isCurrent && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                          Active
                        </span>
                      )}
                      <span className="text-[12px] text-muted">Effective {v.effective_date}</span>
                    </div>
                    <p className="mt-1 text-[13px] font-medium text-ink-2">{v.title}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[11.5px] text-subtle">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3" aria-hidden />
                        {signerCount} signed {signerCount === 1 ? 'record' : 'records'}
                      </span>
                      <span className="font-mono">SHA-256: {v.content_sha256.slice(0, 20)}</span>
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<FileText className="h-3.5 w-3.5" />}
                    onClick={() => setInspectVersion(v)}
                  >
                    Read archived text
                  </Button>
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      {/* Signed Agreement Certificate & Verbatim Text Dialog */}
      <Dialog
        open={Boolean(inspectRecord || inspectVersion)}
        onClose={() => {
          setInspectRecord(null);
          setInspectVersion(null);
        }}
        size="xl"
        icon={<Scale className="h-5 w-5" />}
        title={
          inspectRecord
            ? `Signed Legal Agreement · ${inspectRecord.display_name}`
            : `Archived Terms of Service · v${inspectVersion?.version ?? LEGAL_TERMS_VERSION}`
        }
        description={
          inspectRecord
            ? `Immutable acceptance record #${inspectRecord.id.slice(0, 8)} · Terms v${inspectRecord.terms_version}`
            : `Effective ${inspectVersion?.effective_date ?? LEGAL_EFFECTIVE_DATE}`
        }
        footer={
          <>
            <Button variant="secondary" size="sm" icon={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
              Print / Save PDF
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setInspectRecord(null);
                setInspectVersion(null);
              }}
            >
              Close
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          {inspectRecord && (
            <>
              <div className="grid gap-3 rounded-2xl border border-line bg-surface-2 p-4 text-[12.5px] sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Signer</p>
                  <p className="mt-0.5 font-semibold text-ink">{inspectRecord.display_name}</p>
                  <p className="text-muted">{inspectRecord.email ?? '—'}</p>
                </div>
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Role &amp; Version</p>
                  <p className="mt-0.5 font-semibold uppercase text-ink">
                    {inspectRecord.user_role ?? 'member'} · v{inspectRecord.terms_version}
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Accepted At</p>
                  <p className="mt-0.5 font-mono text-ink">
                    {new Date(inspectRecord.accepted_at).toLocaleString()}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Agreement SHA-256 Checksum</p>
                  <p className="mt-0.5 break-all font-mono text-[11.5px] text-muted">
                    {inspectRecord.agreement_sha256 ?? 'Recorded via v' + inspectRecord.terms_version}
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-subtle">Device / User Agent</p>
                  <p className="mt-0.5 truncate text-muted" title={inspectRecord.user_agent ?? undefined}>
                    {inspectRecord.user_agent ?? '—'}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                <p className="mb-2 text-[11.5px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  Affirmative Checkboxes Confirmed by Signer
                </p>
                <ul className="space-y-2 text-[12.5px] leading-relaxed text-emerald-950 dark:text-emerald-100">
                  {(inspectRecord.acknowledgments.length > 0
                    ? inspectRecord.acknowledgments
                    : ['emergency_non_affiliation_scanner', 'terms_privacy_indemnification_continual_use']
                  ).map((ack) => (
                    <li key={ack} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                      <span>{ACK_LABELS[ack] ?? ack}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}

          {/* Platform Legal Framework Pillars */}
          <div className="grid gap-2.5 sm:grid-cols-2">
            {LEGAL_FRAMEWORK_PILLARS.map((p) => (
              <div key={p.id} className="rounded-xl border border-line bg-surface-2 p-3 text-[12px]">
                <p className="font-bold text-ink">{p.title}</p>
                <p className="mt-1 leading-relaxed text-muted">{p.summary}</p>
              </div>
            ))}
          </div>

          {/* Verbatim Agreement Sections */}
          <div className="space-y-4 rounded-2xl border border-line bg-surface p-4 text-[13px] leading-relaxed">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-subtle">
              Full Verbatim Legal Agreement Text (Sections 01–{String(inspectedSections.length).padStart(2, '0')})
            </p>
            {inspectedSections.map((s) => (
              <section key={s.id} className="space-y-1.5 border-t border-line pt-3 first:border-t-0 first:pt-0">
                <h3 className="font-bold text-ink">
                  {s.number}. {s.title}
                </h3>
                {s.paragraphs.map((p, idx) => (
                  <p key={idx} className="text-muted">
                    {p}
                  </p>
                ))}
                {s.bullets && (
                  <ul className="space-y-1 pl-1 pt-1">
                    {s.bullets.map((b, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-[12.5px] text-muted">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-accent-strong" aria-hidden />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </div>
      </Dialog>
    </div>
  );
}
