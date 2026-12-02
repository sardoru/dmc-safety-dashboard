import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import type { Role } from '../../types';
import { cn } from '../../lib/format';
import { Button } from '../ui/Button';
import { audienceForRole, stepsForRole, type PopoverPlacement } from './walkthroughData';

interface WalkthroughGuideProps {
  open: boolean;
  role: Role | null;
  onClose: () => void;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
  /** Which target `data-tour` ID matched, for debugging/accessibility. */
  targetId: string;
}

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
  side: 'top' | 'bottom' | 'left' | 'right' | 'center';
  arrowOffset?: number;
}

const SPOTLIGHT_PAD = 8;
const VIEWPORT_MARGIN = 12;
const POPOVER_GAP = 14;
const POPOVER_MAX_W = 356;

function findVisibleTarget(targetIds: string[]): { el: HTMLElement; id: string } | null {
  for (const id of targetIds) {
    const nodes = document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(id)}"]`);
    for (const el of nodes) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return { el, id };
      }
    }
  }
  return null;
}

function measureSpotlight(el: HTMLElement, id: string): SpotlightRect | null {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const left = Math.max(4, r.left - SPOTLIGHT_PAD);
  const top = Math.max(4, r.top - SPOTLIGHT_PAD);
  const right = Math.min(vw - 4, r.right + SPOTLIGHT_PAD);
  const bottom = Math.min(vh - 4, r.bottom + SPOTLIGHT_PAD);
  if (right - left <= 4 || bottom - top <= 4) return null;
  return {
    top,
    left,
    width: right - left,
    height: bottom - top,
    targetId: id,
  };
}

function computePopoverCoords(
  rect: SpotlightRect | null,
  preferred: PopoverPlacement | undefined,
  cardH: number,
  vw: number,
  vh: number,
): PopoverCoords {
  const width = Math.min(POPOVER_MAX_W, vw - VIEWPORT_MARGIN * 2);
  const clampX = (x: number) => Math.max(VIEWPORT_MARGIN, Math.min(vw - width - VIEWPORT_MARGIN, x));
  const clampY = (y: number) => Math.max(VIEWPORT_MARGIN, Math.min(vh - cardH - VIEWPORT_MARGIN, y));

  if (!rect) {
    return {
      top: clampY((vh - cardH) / 2),
      left: clampX((vw - width) / 2),
      width,
      side: 'center',
    };
  }

  const spaceRight = vw - (rect.left + rect.width) - VIEWPORT_MARGIN - POPOVER_GAP;
  const spaceLeft = rect.left - VIEWPORT_MARGIN - POPOVER_GAP;
  const spaceBottom = vh - (rect.top + rect.height) - VIEWPORT_MARGIN - POPOVER_GAP;
  const spaceTop = rect.top - VIEWPORT_MARGIN - POPOVER_GAP;

  const fits: Record<'top' | 'bottom' | 'left' | 'right', boolean> = {
    right: spaceRight >= width,
    left: spaceLeft >= width,
    bottom: spaceBottom >= cardH,
    top: spaceTop >= cardH,
  };

  const defaultOrder: Array<'top' | 'bottom' | 'left' | 'right'> = ['bottom', 'right', 'left', 'top'];
  const order: Array<'top' | 'bottom' | 'left' | 'right'> =
    preferred && preferred !== 'auto'
      ? [preferred, ...defaultOrder.filter((s) => s !== preferred)]
      : defaultOrder;

  const chosen = order.find((s) => fits[s]);
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;

  if (chosen === 'right') {
    const left = rect.left + rect.width + POPOVER_GAP;
    const top = clampY(centerY - cardH / 2);
    return {
      top,
      left,
      width,
      side: 'right',
      arrowOffset: Math.max(22, Math.min(cardH - 22, centerY - top)),
    };
  }

  if (chosen === 'left') {
    const left = rect.left - width - POPOVER_GAP;
    const top = clampY(centerY - cardH / 2);
    return {
      top,
      left,
      width,
      side: 'left',
      arrowOffset: Math.max(22, Math.min(cardH - 22, centerY - top)),
    };
  }

  if (chosen === 'bottom') {
    const left = clampX(centerX - width / 2);
    const top = rect.top + rect.height + POPOVER_GAP;
    return {
      top,
      left,
      width,
      side: 'bottom',
      arrowOffset: Math.max(24, Math.min(width - 24, centerX - left)),
    };
  }

  if (chosen === 'top') {
    const left = clampX(centerX - width / 2);
    const top = rect.top - cardH - POPOVER_GAP;
    return {
      top,
      left,
      width,
      side: 'top',
      arrowOffset: Math.max(24, Math.min(width - 24, centerX - left)),
    };
  }

  // Fallback when the highlighted section occupies most of the viewport (e.g. mobile map/queue):
  // dock the callout cleanly near the bottom (or top if the target sits near the bottom edge).
  const targetInBottomHalf = centerY > vh * 0.58 && rect.height < vh * 0.5;
  return {
    top: targetInBottomHalf ? VIEWPORT_MARGIN : clampY(vh - cardH - VIEWPORT_MARGIN),
    left: clampX((vw - width) / 2),
    width,
    side: 'center',
  };
}

function sameSpotlight(a: SpotlightRect | null, b: SpotlightRect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.targetId === b.targetId &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

/**
 * Interactive on-screen spotlight walkthrough for business members and
 * public-safety officers. Dims the rest of the screen, illuminates the
 * active UI element with a smoothly gliding highlight frame, and floats
 * a compact callout right next to it. Dismisses on backdrop click, Esc,
 * X, or Skip, and can be reopened anytime via the top Help button.
 */
export default function WalkthroughGuide({ open, role, onClose }: WalkthroughGuideProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const steps = useMemo(() => stepsForRole(role), [role]);
  const audience = audienceForRole(role);
  const [index, setIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [cardH, setCardH] = useState(250);

  const safeIndex = Math.min(index, steps.length - 1);
  const step = steps[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === steps.length - 1;
  const Icon = step.icon;

  const handleClose = useCallback(() => {
    setIndex(0);
    setSpotlight(null);
    onClose();
  }, [onClose]);

  const goNext = useCallback(() => {
    setIndex((i) => Math.min(steps.length - 1, i + 1));
  }, [steps.length]);

  const goPrev = useCallback(() => {
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  // Keyboard navigation: Esc to close, arrows to step.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      } else if (e.key === 'ArrowRight') {
        if (safeIndex < steps.length - 1) goNext();
      } else if (e.key === 'ArrowLeft') {
        if (safeIndex > 0) goPrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, safeIndex, steps.length, handleClose, goNext, goPrev]);

  // Navigate to the step's home route if the user opened Help from another page.
  useEffect(() => {
    if (!open || !step.route) return;
    if (location.pathname !== step.route) {
      navigate(step.route);
    }
  }, [open, step.route, location.pathname, navigate]);

  // Measure the callout card height whenever the active step changes.
  useEffect(() => {
    if (!open) return;
    const el = cardRef.current;
    if (!el) return;
    const update = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setCardH(h);
    };
    const raf = requestAnimationFrame(update);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [open, step.id]);

  // Locate, scroll into view, and continuously track the highlighted element.
  useEffect(() => {
    if (!open) return;
    let scrolledOnce = false;
    let activeEl: HTMLElement | null = null;
    let ro: ResizeObserver | null = null;
    let rafId = 0;

    const sync = (allowScroll: boolean) => {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      setViewport((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
      const found = findVisibleTarget(step.targets);
      if (!found) {
        setSpotlight((prev) => (prev === null ? prev : null));
        return;
      }

      if (allowScroll && !scrolledOnce) {
        scrolledOnce = true;
        const r = found.el.getBoundingClientRect();
        const vh = window.innerHeight;
        const needsScroll = r.top < 64 || r.bottom > vh - 24;
        if (needsScroll) {
          found.el.scrollIntoView({
            behavior: 'smooth',
            block: r.height > vh * 0.68 ? 'start' : 'center',
            inline: 'nearest',
          });
        }
      }

      if (activeEl !== found.el) {
        ro?.disconnect();
        activeEl = found.el;
        ro = new ResizeObserver(() => {
          const next = measureSpotlight(found.el, found.id);
          setSpotlight((prev) => (sameSpotlight(prev, next) ? prev : next));
        });
        ro.observe(found.el);
      }

      const next = measureSpotlight(found.el, found.id);
      setSpotlight((prev) => (sameSpotlight(prev, next) ? prev : next));
    };

    const scheduleSync = (allowScroll = false) => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => sync(allowScroll));
    };

    scheduleSync(true);

    // Retry briefly while lazy routes / maps finish mounting or smooth scroll settles.
    let ticks = 0;
    const interval = window.setInterval(() => {
      ticks += 1;
      sync(!scrolledOnce);
      if (ticks >= 12) window.clearInterval(interval);
    }, 150);

    const onScrollOrResize = () => scheduleSync(false);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearInterval(interval);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      ro?.disconnect();
    };
  }, [open, step.id, step.targets, location.pathname]);

  if (!open) return null;

  const coords = computePopoverCoords(spotlight, step.placement, cardH, viewport.w, viewport.h);
  const roleLabel =
    role === 'admin'
      ? 'Officer & Admin Tour'
      : audience === 'officer'
        ? 'Officer Tour'
        : 'Business Member Tour';

  const caretClass =
    'pointer-events-none absolute h-3 w-3 rotate-45 border-line bg-surface';

  return createPortal(
    <div
      className="fixed inset-0 z-[1600] overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={`${roleLabel}: ${step.title}`}
    >
      {/* Click-off backdrop */}
      <div
        className={cn(
          'absolute inset-0 transition-colors duration-200',
          spotlight ? 'bg-transparent' : 'bg-navy-950/70 backdrop-blur-[2px]',
        )}
        onClick={handleClose}
        aria-hidden
      />

      {/* Illuminated spotlight cutout + glowing accent ring */}
      {spotlight && (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-2xl"
          style={{
            top: spotlight.top,
            left: spotlight.left,
            width: spotlight.width,
            height: spotlight.height,
            boxShadow:
              '0 0 0 9999px rgba(8, 15, 30, 0.68), 0 0 0 2.5px #d4b566, 0 0 32px rgba(212, 181, 102, 0.38)',
            transition:
              'top 280ms cubic-bezier(0.22, 1, 0.36, 1), left 280ms cubic-bezier(0.22, 1, 0.36, 1), width 280ms cubic-bezier(0.22, 1, 0.36, 1), height 280ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      )}

      {/* Floating callout card anchored next to the highlighted area */}
      <div
        ref={cardRef}
        onClick={(e) => e.stopPropagation()}
        className="absolute rounded-2xl border border-line bg-surface p-4 shadow-pop sm:p-5"
        style={{
          top: coords.top,
          left: coords.left,
          width: coords.width,
          transition:
            'top 280ms cubic-bezier(0.22, 1, 0.36, 1), left 280ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Directional pointer caret */}
        {coords.side === 'bottom' && coords.arrowOffset !== undefined && (
          <span
            aria-hidden
            className={cn(caretClass, '-top-[7px] border-l border-t')}
            style={{ left: coords.arrowOffset - 6 }}
          />
        )}
        {coords.side === 'top' && coords.arrowOffset !== undefined && (
          <span
            aria-hidden
            className={cn(caretClass, '-bottom-[7px] border-b border-r')}
            style={{ left: coords.arrowOffset - 6 }}
          />
        )}
        {coords.side === 'right' && coords.arrowOffset !== undefined && (
          <span
            aria-hidden
            className={cn(caretClass, '-left-[7px] border-b border-l')}
            style={{ top: coords.arrowOffset - 6 }}
          />
        )}
        {coords.side === 'left' && coords.arrowOffset !== undefined && (
          <span
            aria-hidden
            className={cn(caretClass, '-right-[7px] border-r border-t')}
            style={{ top: coords.arrowOffset - 6 }}
          />
        )}

        {/* Header: role badge + step count + close button */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-strong">
              {safeIndex + 1} / {steps.length}
            </span>
            <span className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
              {step.eyebrow}
            </span>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            aria-label="Close walkthrough"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex items-start gap-3">
          <span
            className={cn(
              'mt-0.5 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl',
              step.tone === 'danger'
                ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400'
                : step.tone === 'accent'
                  ? 'bg-accent-soft text-accent-strong'
                  : 'bg-navy-50 text-navy-700 dark:bg-navy-500/20 dark:text-gold-300',
            )}
          >
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[16px] font-bold leading-snug tracking-tight text-ink">{step.title}</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{step.summary}</p>
          </div>
        </div>

        {step.tip && (
          <p className="mt-3 rounded-xl border border-accent/25 bg-accent-soft/45 px-3 py-2 text-[12px] leading-relaxed text-ink-2">
            <strong className="font-semibold text-ink">Tip:</strong> {step.tip}
          </p>
        )}

        {!spotlight && step.hiddenHint && (
          <p className="mt-3 rounded-xl border border-line bg-surface-2 px-3 py-2 text-[12px] leading-relaxed text-muted">
            {step.hiddenHint}
          </p>
        )}

        {/* Clickable progress bar */}
        <div className="mt-4 flex items-center gap-1" role="tablist" aria-label="Walkthrough steps">
          {steps.map((s, i) => {
            const active = i === safeIndex;
            const done = i < safeIndex;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Step ${i + 1}: ${s.title}`}
                onClick={() => setIndex(i)}
                className={cn(
                  'h-1.5 flex-1 rounded-full transition-all',
                  active ? 'bg-accent' : done ? 'bg-accent/45 hover:bg-accent/70' : 'bg-surface-3 hover:bg-line-strong',
                )}
              />
            );
          })}
        </div>

        {/* Footer controls */}
        <div className="mt-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="text-[12.5px] font-medium text-muted hover:text-ink hover:underline"
          >
            Skip
          </button>
          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<ArrowLeft className="h-3.5 w-3.5" />}
                onClick={goPrev}
              >
                Back
              </Button>
            )}
            {isLast ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                icon={<Check className="h-3.5 w-3.5" />}
                onClick={handleClose}
              >
                Done
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                iconRight={<ArrowRight className="h-3.5 w-3.5" />}
                onClick={goNext}
              >
                Next
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
