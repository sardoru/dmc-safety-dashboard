import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChevronRight, CirclePlay, Keyboard, Mic, Store, Zap } from 'lucide-react';
import type { Incident } from '../types';
import { REPORT_FILM_DURATION } from '../film/filmMeta';
import { formatTime } from '../film/time';
import { useAuth } from '../context/AuthContext';
import { useIncidents } from '../context/IncidentContext';
import { useProfile } from '../context/ProfileContext';
import { useToast } from '../context/ToastContext';
import { useMediaQuery } from '../hooks/useMediaQuery';
import type { CapturedReport } from '../lib/live';
import { currentPosition, isWithinDmcBounds, reverseGeocode, type Place } from '../lib/geo';
import { speech } from '../lib/speech';
import { categoryMeta } from '../lib/taxonomy';
import { cn, shortAddress } from '../lib/format';
import PageHeader, { PageContainer } from '../components/layout/PageHeader';
import BrandImage from '../components/brand/BrandImage';
import { Banner } from '../components/ui/Feedback';
import { ButtonLink } from '../components/ui/Button';
import EmergencyCallout from '../components/report/EmergencyCallout';
import VoiceInterview from '../components/report/VoiceInterview';
import ReportForm from '../components/report/ReportForm';
import ReviewSubmit from '../components/report/ReviewSubmit';
import QuickAlert from '../components/report/QuickAlert';
import ReportConfirmation from '../components/report/ReportConfirmation';
import {
  AUTO_INGEST_DELAY_MS,
  canAutoIngestDraft,
  draftToInput,
  emptyDraft,
  mergeCapture,
  resolveCapturePlace,
  type AutoIngestState,
  type GpsStatus,
  type ReportDraft,
} from '../components/report/draft';
import type { BrandImageName } from '../lib/brand';

type Mode = 'voice' | 'form' | 'quick';
type Step = 'choose' | Mode | 'review' | 'done';

const DRAFT_KEY = 'dt-report-draft-v1';
const HANDS_FREE_KEY = 'dt-hands-free-ingest';

function loadHandsFree(): boolean {
  try {
    const raw = localStorage.getItem(HANDS_FREE_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
  } catch {
    /* ignore */
  }
  return true;
}

function loadDraft(): ReportDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return { ...emptyDraft(), ...(JSON.parse(raw) as Partial<ReportDraft>), photos: [] };
  } catch {
    return null;
  }
}

const METHODS: {
  mode: Mode;
  title: string;
  body: string;
  cta: string;
  icon: typeof Mic;
  image: BrandImageName;
  badge?: string;
}[] = [
  {
    mode: 'voice',
    title: 'Report by voice',
    body: 'A two-way automated voice interview. It asks the right questions and fills in the report while you talk — hands-free.',
    cta: 'Start talking',
    icon: Mic,
    image: 'illoVoice',
    badge: 'Fastest',
  },
  {
    mode: 'form',
    title: 'Guided form',
    body: 'Five short steps — what, where, when, who, details. Can read each question aloud, and you can dictate instead of typing.',
    cta: 'Fill it in',
    icon: Keyboard,
    image: 'illoReport',
  },
  {
    mode: 'quick',
    title: 'Quick alert',
    body: 'One tap for something happening right now at your door. Officers and nearby businesses are alerted immediately.',
    cta: 'Send an alert',
    icon: Zap,
    image: 'illoCommunity',
  },
];

export default function ReportCenter() {
  const [params, setParams] = useSearchParams();
  const { role, displayName } = useAuth();
  const { createIncident } = useIncidents();
  const { profile } = useProfile();
  const { push: pushToast } = useToast();
  const officer = role === 'officer' || role === 'admin';
  const wide = useMediaQuery('(min-width: 640px)');
  const initialMode = params.get('mode');
  const [step, setStep] = useState<Step>(() =>
    initialMode === 'voice' || initialMode === 'form' || initialMode === 'quick' ? initialMode : 'choose',
  );
  const [draft, setDraftState] = useState<ReportDraft>(() => loadDraft() ?? emptyDraft());
  const [filed, setFiled] = useState<Incident | null>(null);
  const [autoSubmitted, setAutoSubmitted] = useState(false);

  // Patrol hands-free auto-ingestion & DMC-bounded GPS fallback pin.
  const [handsFreePref, setHandsFreePref] = useState<boolean>(loadHandsFree);
  const handsFree = officer && handsFreePref;
  const [gpsPlace, setGpsPlace] = useState<Place | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>('idle');
  const [autoIngest, setAutoIngest] = useState<AutoIngestState>({ status: 'idle' });

  const mountedRef = useRef(true);
  const draftRef = useRef(draft);
  const gpsPlaceRef = useRef<Place | null>(null);
  const gpsSeqRef = useRef(0);
  const captureSeqRef = useRef(0);
  const autoSubmittingRef = useRef(false);
  const officerRef = useRef(officer);
  const handsFreeRef = useRef(handsFree);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  useEffect(() => {
    officerRef.current = officer;
    handsFreeRef.current = handsFree;
  }, [officer, handsFree]);

  const setDraft = useCallback((fn: (d: ReportDraft) => ReportDraft) => {
    setDraftState((prev) => {
      const next = fn(prev);
      draftRef.current = next;
      return next;
    });
  }, []);

  const fetchPatrolGps = useCallback((markLocating: boolean) => {
    const seq = ++gpsSeqRef.current;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      if (markLocating) setGpsStatus('unavailable');
      return;
    }
    if (markLocating) setGpsStatus('locating');
    void currentPosition(10_000)
      .then((pos) => {
        if (!mountedRef.current || seq !== gpsSeqRef.current) return;
        if (!isWithinDmcBounds(pos.lat, pos.lng)) {
          gpsPlaceRef.current = null;
          setGpsPlace(null);
          setGpsStatus('outside');
          return;
        }
        gpsPlaceRef.current = pos;
        setGpsPlace(pos);
        setGpsStatus('ready');
        void reverseGeocode(pos.lat, pos.lng).then((address) => {
          if (!mountedRef.current || seq !== gpsSeqRef.current || !address) return;
          const enriched: Place = { ...pos, address };
          gpsPlaceRef.current = enriched;
          setGpsPlace(enriched);
          setDraft((d) =>
            d.place && !d.place.address && d.place.lat === pos.lat && d.place.lng === pos.lng
              ? { ...d, place: enriched }
              : d,
          );
        });
      })
      .catch((err: unknown) => {
        if (!mountedRef.current || seq !== gpsSeqRef.current) return;
        gpsPlaceRef.current = null;
        setGpsPlace(null);
        const msg = err instanceof Error ? err.message : '';
        setGpsStatus(/denied/i.test(msg) ? 'denied' : 'unavailable');
      });
  }, [setDraft]);

  // Obtain patrol GPS fallback pin on mount for officers so hands-free voice
  // reports have a valid DMC-bounded pin ready immediately.
  useEffect(() => {
    if (!officer) return;
    fetchPatrolGps(false);
  }, [officer, fetchPatrolGps]);

  const refreshGps = useCallback(() => {
    if (!officer) return;
    fetchPatrolGps(true);
  }, [officer, fetchPatrolGps]);

  const setHandsFree = useCallback((enabled: boolean) => {
    setHandsFreePref(enabled);
    try {
      localStorage.setItem(HANDS_FREE_KEY, enabled ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (!enabled) {
      setAutoIngest((prev) =>
        prev.status === 'countdown' || prev.status === 'resolving' ? { status: 'cancelled' } : prev,
      );
    }
  }, []);

  // Keep an in-progress draft across reloads (photos excluded).
  useEffect(() => {
    try {
      if (step === 'done' || step === 'choose') sessionStorage.removeItem(DRAFT_KEY);
      else {
        const { photos: _photos, ...rest } = draft;
        void _photos;
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(rest));
      }
    } catch {
      /* ignore */
    }
  }, [draft, step]);

  const go = useCallback(
    (next: Step) => {
      if (next !== 'voice') {
        captureSeqRef.current += 1;
        setAutoIngest({ status: 'idle' });
      }
      setStep(next);
      if (next === 'voice' || next === 'form' || next === 'quick') {
        setDraft((d) => ({
          ...d,
          method: next === 'voice' ? 'voice' : next === 'quick' ? 'quick' : d.method === 'voice' ? 'voice' : 'form',
        }));
        setParams({ mode: next }, { replace: true });
      } else if (next === 'choose') {
        setParams({}, { replace: true });
      }
      document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [setDraft, setParams],
  );

  const onSubmitted = useCallback(
    (inc: Incident, wasAutoSubmitted = false) => {
      setFiled(inc);
      setAutoSubmitted(wasAutoSubmitted);
      const fresh = emptyDraft();
      draftRef.current = fresh;
      setDraftState(fresh);
      go('done');
    },
    [go],
  );

  const submitAutoIngest = useCallback(async () => {
    if (autoSubmittingRef.current) return;
    const current = draftRef.current;
    if (!canAutoIngestDraft(current)) {
      setAutoIngest({ status: 'needs-location', hint: current.locationHint || undefined });
      return;
    }
    autoSubmittingRef.current = true;
    setAutoIngest({ status: 'submitting' });
    try {
      const incident = await createIncident(
        draftToInput(current, {
          source: officer ? 'officer' : 'business',
          reporterName: officer ? displayName : (profile?.businessName ?? displayName),
          businessId: officer ? undefined : profile?.id,
          contactPhone: officer ? undefined : profile?.phone,
        }),
      );
      if (!mountedRef.current) return;
      speech.chime('success');
      pushToast({
        tone: 'success',
        title: 'Report auto-submitted',
        body: `${incident.ref} · ${categoryMeta(incident.category).label} near ${shortAddress(incident.address) || 'pinned location'}`,
      });
      setAutoIngest({ status: 'idle' });
      onSubmitted(incident, true);
    } catch (err) {
      if (!mountedRef.current) return;
      speech.chime('high');
      setAutoIngest({
        status: 'error',
        message: err instanceof Error ? err.message : 'Could not auto-submit the report. Try again or review it manually.',
      });
    } finally {
      autoSubmittingRef.current = false;
    }
  }, [createIncident, displayName, officer, onSubmitted, profile, pushToast]);

  // Execute hands-free auto-submit when the 5-second countdown completes.
  useEffect(() => {
    if (step !== 'voice' || autoIngest.status !== 'countdown') return;
    const remaining = Math.max(0, autoIngest.deadline - Date.now());
    const t = window.setTimeout(() => {
      void submitAutoIngest();
    }, remaining);
    return () => window.clearTimeout(t);
  }, [step, autoIngest, submitAutoIngest]);

  const cancelAutoIngest = useCallback(() => {
    captureSeqRef.current += 1;
    setAutoIngest({ status: 'cancelled' });
  }, []);

  const onSessionStart = useCallback(() => {
    setAutoIngest({ status: 'idle' });
    if (officerRef.current && !gpsPlaceRef.current) {
      fetchPatrolGps(true);
    }
  }, [fetchPatrolGps]);

  const onCapture = useCallback(
    (c: CapturedReport) => {
      const seq = ++captureSeqRef.current;
      const merged = mergeCapture({ ...draftRef.current, method: 'voice' }, c, profile);
      draftRef.current = merged;
      setDraftState(merged);
      if (handsFreeRef.current) {
        setAutoIngest({ status: 'resolving' });
      }
      void resolveCapturePlace(merged, officerRef.current ? gpsPlaceRef.current : null).then((resolved) => {
        if (!mountedRef.current || seq !== captureSeqRef.current) return;
        let candidate = draftRef.current;
        if (resolved.place) {
          candidate = { ...draftRef.current, place: resolved.place };
          draftRef.current = candidate;
          setDraftState(candidate);
        }
        if (!handsFreeRef.current) return;
        if (canAutoIngestDraft(candidate) && resolved.source !== 'none') {
          speech.chime('normal');
          setAutoIngest({
            status: 'countdown',
            deadline: Date.now() + AUTO_INGEST_DELAY_MS,
            totalMs: AUTO_INGEST_DELAY_MS,
            placeSource: resolved.source,
          });
        } else {
          setAutoIngest({ status: 'needs-location', hint: candidate.locationHint || undefined });
        }
      });
    },
    [profile],
  );

  const onTranscript = useCallback(
    (text: string) => setDraft((d) => (d.transcript === text ? d : { ...d, transcript: text })),
    [setDraft],
  );

  const startOver = () => {
    const fresh = emptyDraft();
    draftRef.current = fresh;
    setDraftState(fresh);
    setFiled(null);
    setAutoSubmitted(false);
    setAutoIngest({ status: 'idle' });
    go('choose');
  };

  const needsStorefront = role === 'business' && !profile;
  const title =
    step === 'voice'
      ? 'Voice interview'
      : step === 'form'
        ? 'Guided report'
        : step === 'quick'
          ? 'Quick alert'
          : step === 'review'
            ? 'Review & send'
            : step === 'done'
              ? 'Thank you'
              : 'Report an incident';

  return (
    <PageContainer>
      {step !== 'done' && (
        <PageHeader
          eyebrow={step === 'choose' ? 'Downtown safety network' : 'New report'}
          title={title}
          description={
            // Phones skip the intro line; the note under the options says where reports go.
            step === 'choose' && wide
              ? 'Suspicious person, a crime, something that doesn’t feel right — it goes straight to the Downtown public-safety officers watching the dashboard.'
              : undefined
          }
          actions={
            step !== 'choose' ? (
              <button
                type="button"
                onClick={() => go(step === 'review' ? (draft.method === 'voice' ? 'voice' : 'form') : 'choose')}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink"
              >
                <ArrowLeft className="h-4 w-4" /> {step === 'review' ? 'Back' : 'Change method'}
              </button>
            ) : REPORT_FILM_DURATION > 0 ? (
              // A plain link: the film is its own page (how-to-report.html), not a route of this app.
              <a href="/how-to-report" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
                <CirclePlay className="h-4 w-4" /> How to report · {formatTime(REPORT_FILM_DURATION)}
              </a>
            ) : undefined
          }
        />
      )}

      {step === 'choose' && (
        <div className="space-y-4 sm:space-y-6">
          <EmergencyCallout />
          {needsStorefront && (
            <Banner
              tone="info"
              title="Set up your storefront for faster reports"
              icon={<Store className="h-4.5 w-4.5" />}
              action={
                <ButtonLink to="/account" size="sm" variant="secondary">
                  Set up
                </ButtonLink>
              }
            >
              With your business location saved, reports can be pinned to your door in one tap.
            </Banner>
          )}
          <div className="grid gap-2.5 md:grid-cols-3 md:gap-4">
            {METHODS.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.mode}
                  type="button"
                  onClick={() => go(m.mode)}
                  className={cn(
                    'group card relative flex items-center overflow-hidden p-0 text-left transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-pop md:flex-col md:items-stretch',
                    m.mode === 'voice' && 'ring-1 ring-[var(--accent)]',
                  )}
                >
                  {/* Phones: a compact row with a small icon instead of the illustration. */}
                  <span
                    className={cn(
                      'ml-3.5 flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl md:hidden',
                      m.mode === 'voice' ? 'bg-gold-400 text-navy-900' : 'bg-accent-soft text-accent-strong',
                    )}
                    aria-hidden
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className={cn('relative hidden h-40 items-center justify-center overflow-hidden md:flex', m.mode === 'voice' ? 'bg-brand-night' : 'bg-surface-2')}>
                    <BrandImage
                      name={m.image}
                      width={240}
                      alt=""
                      className="h-36 w-36 object-contain transition-transform duration-500 group-hover:scale-105"
                      fallback={
                        <span className={cn('flex h-16 w-16 items-center justify-center rounded-2xl', m.mode === 'voice' ? 'bg-gold-400 text-navy-900' : 'bg-accent-soft text-accent-strong')}>
                          <Icon className="h-8 w-8" />
                        </span>
                      }
                    />
                    {m.badge && (
                      <span className="absolute left-3 top-3 rounded-full bg-gold-400 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-navy-900">{m.badge}</span>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col px-3.5 py-3 md:p-5">
                    <p className="flex items-center gap-2 text-[15px] font-bold text-ink md:text-[16px]">
                      <Icon className="hidden h-4.5 w-4.5 text-accent-strong md:block" /> {m.title}
                      {m.badge && (
                        <span className="rounded-full bg-gold-400 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-navy-900 md:hidden">{m.badge}</span>
                      )}
                    </p>
                    <p className="mt-0.5 line-clamp-2 flex-1 text-[12.5px] leading-snug text-muted md:mt-1.5 md:line-clamp-none md:text-[13px] md:leading-relaxed">{m.body}</p>
                    <span className="mt-4 hidden items-center gap-1.5 text-sm font-semibold text-ink md:inline-flex">
                      {m.cta} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                  <ChevronRight className="mr-3 h-5 w-5 flex-shrink-0 text-subtle md:hidden" aria-hidden />
                </button>
              );
            })}
          </div>
          <p className="text-center text-[12px] text-subtle">
            Reports are seen by Downtown public-safety officers{role === 'business' ? ' and, unless you opt out, summarized for nearby member businesses' : ''}. Describe behavior and clothing — never someone’s race alone.
          </p>
        </div>
      )}

      {step === 'voice' && (
        <VoiceInterview
          draft={draft}
          onCapture={onCapture}
          onTranscript={onTranscript}
          onSessionStart={onSessionStart}
          onReview={() => go('review')}
          onUseForm={() => go('form')}
          handsFree={handsFree}
          onHandsFreeChange={officer ? setHandsFree : undefined}
          gpsStatus={gpsStatus}
          gpsPlace={gpsPlace}
          onRefreshGps={officer ? refreshGps : undefined}
          autoIngest={autoIngest}
          onCancelAutoIngest={cancelAutoIngest}
          onSendAutoIngestNow={() => void submitAutoIngest()}
        />
      )}

      {step === 'form' && <ReportForm draft={draft} setDraft={setDraft} profile={profile} onReview={() => go('review')} />}

      {step === 'quick' && <QuickAlert profile={profile} onSubmitted={onSubmitted} />}

      {step === 'review' && (
        <ReviewSubmit
          draft={draft}
          setDraft={setDraft}
          profile={profile}
          onBack={() => go(draft.method === 'voice' ? 'voice' : 'form')}
          onSubmitted={onSubmitted}
        />
      )}

      {step === 'done' && filed && <ReportConfirmation incident={filed} autoSubmitted={autoSubmitted} onAnother={startOver} />}
    </PageContainer>
  );
}
