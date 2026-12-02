import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Compass } from 'lucide-react';
import type { Role } from '../../types';
import { cn } from '../../lib/format';
import { Dialog } from '../ui/Overlay';
import { Button } from '../ui/Button';
import { audienceForRole, stepsForRole } from './walkthroughData';

interface WalkthroughGuideProps {
  open: boolean;
  role: Role | null;
  onClose: () => void;
}

/**
 * Interactive, role-tailored walkthrough modal that pops up on first login
 * for business members and public-safety officers, and can be dismissed
 * anytime (backdrop, Esc, X, or Skip) or reopened via the top Help button.
 */
export default function WalkthroughGuide({ open, role, onClose }: WalkthroughGuideProps) {
  const navigate = useNavigate();
  const steps = stepsForRole(role);
  const audience = audienceForRole(role);
  const [index, setIndex] = useState(0);

  const safeIndex = Math.min(index, steps.length - 1);
  const step = steps[safeIndex];
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === steps.length - 1;
  const Icon = step.icon;

  // Support left/right arrow keys while the guide is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' && safeIndex < steps.length - 1) {
        setIndex((i) => Math.min(steps.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft' && safeIndex > 0) {
        setIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, safeIndex, steps.length]);

  const handleClose = () => {
    setIndex(0);
    onClose();
  };

  const handleJump = (to: string) => {
    setIndex(0);
    onClose();
    navigate(to);
  };

  const roleLabel =
    role === 'admin'
      ? 'Officer & Admin Walkthrough'
      : audience === 'officer'
        ? 'Public Safety Officer Walkthrough'
        : 'Business Member Walkthrough';

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      size="lg"
      icon={<Compass className="h-5 w-5" />}
      title={roleLabel}
      description={`Step ${safeIndex + 1} of ${steps.length} · Click outside or press Esc anytime to dismiss`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="text-[13px] font-medium text-muted hover:text-ink hover:underline"
          >
            Skip for now
          </button>
          <div className="flex items-center gap-2">
            {!isFirst && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<ArrowLeft className="h-4 w-4" />}
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
              >
                Back
              </Button>
            )}
            {isLast ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                icon={<Check className="h-4 w-4" />}
                onClick={handleClose}
              >
                Got it, start using dashboard
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                iconRight={<ArrowRight className="h-4 w-4" />}
                onClick={() => setIndex((i) => Math.min(steps.length - 1, i + 1))}
              >
                Next
              </Button>
            )}
          </div>
        </div>
      }
    >
      {/* Step progress bar & clickable step pills */}
      <div className="mb-5 flex items-center gap-1.5" role="tablist" aria-label="Walkthrough steps">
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
                'h-2 flex-1 rounded-full transition-all',
                active ? 'bg-accent' : done ? 'bg-accent/45 hover:bg-accent/70' : 'bg-surface-3 hover:bg-line-strong',
              )}
            />
          );
        })}
      </div>

      {/* Active step card */}
      <div className="space-y-4">
        <div className="flex items-start gap-3.5">
          <span
            className={cn(
              'mt-0.5 flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl',
              step.tone === 'danger'
                ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-400'
                : step.tone === 'accent'
                  ? 'bg-accent-soft text-accent-strong'
                  : 'bg-navy-50 text-navy-700 dark:bg-navy-500/20 dark:text-gold-300',
            )}
          >
            <Icon className="h-6 w-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent-strong">{step.eyebrow}</p>
            <h3 className="mt-0.5 text-xl font-bold tracking-tight text-ink">{step.title}</h3>
            <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{step.summary}</p>
          </div>
        </div>

        <ul className="space-y-2.5 rounded-2xl border border-line bg-surface-2 p-4">
          {step.bullets.map((b) => (
            <li key={b} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-ink-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-accent-strong" aria-hidden />
              <span>{b}</span>
            </li>
          ))}
        </ul>

        {step.tip && (
          <p className="rounded-xl border border-accent/25 bg-accent-soft/50 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink-2">
            <strong className="font-semibold text-ink">Tip:</strong> {step.tip}
          </p>
        )}

        {step.action && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => handleJump(step.action!.to)}
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent-strong hover:underline"
            >
              {step.action.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
