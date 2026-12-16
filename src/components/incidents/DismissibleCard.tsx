import { useRef, useState, type ReactNode } from 'react';
import { EyeOff, X } from 'lucide-react';
import { cn } from '../../lib/format';

interface DismissibleCardProps {
  children: ReactNode;
  /** Called once the card has been closed with its X or swiped away. */
  onDismiss: () => void;
  label: string;
}

/** Horizontal travel (px) before a touch counts as a swipe, not a tap or scroll. */
const SLOP = 10;
const OUT_MS = 180;

/**
 * Wraps a queue card with an X in its top-right corner and, on touch screens,
 * swipe-right-to-hide. The card underneath stays a plain button for opening it.
 */
export default function DismissibleCard({ children, onDismiss, label }: DismissibleCardProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; mode: 'pending' | 'swipe' | 'scroll' } | null>(null);
  const suppressClick = useRef(false);
  const [offset, setOffset] = useState(0);
  const [settling, setSettling] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [cardWidth, setCardWidth] = useState(320);

  const width = () => rootRef.current?.offsetWidth ?? 320;

  const dismiss = () => {
    if (leaving) return;
    setSettling(true);
    setLeaving(true);
    const w = width();
    setCardWidth(w);
    setOffset(w);
    window.setTimeout(onDismiss, OUT_MS);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' || leaving) return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: 'pending' };
    setSettling(false);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || d.mode === 'scroll') return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (d.mode === 'pending') {
      if (Math.abs(dy) > SLOP && Math.abs(dy) > Math.abs(dx)) {
        d.mode = 'scroll';
        return;
      }
      if (dx > SLOP && dx > Math.abs(dy)) {
        d.mode = 'swipe';
        setCardWidth(width());
        e.currentTarget.setPointerCapture(e.pointerId);
      } else {
        return;
      }
    }
    setOffset(Math.max(0, dx));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.mode !== 'swipe') return;
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 400);
    if (!cancelled && offset > Math.min(120, width() * 0.35)) {
      dismiss();
    } else {
      setSettling(true);
      setOffset(0);
    }
  };

  const progress = Math.min(1, offset / Math.max(1, cardWidth * 0.6));

  return (
    <div
      ref={rootRef}
      className={cn('relative', leaving && 'pointer-events-none')}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e, false)}
      onPointerCancel={(e) => endDrag(e, true)}
      onClickCapture={(e) => {
        if (suppressClick.current) {
          e.preventDefault();
          e.stopPropagation();
          suppressClick.current = false;
        }
      }}
      style={{ touchAction: 'pan-y' }}
    >
      {offset > 0 && (
        <div
          className="absolute inset-0 flex items-center gap-1.5 rounded-2xl bg-surface-2 pl-4 text-[13px] font-semibold text-muted"
          style={{ opacity: progress }}
          aria-hidden
        >
          <EyeOff className="h-4 w-4" />
          Hide
        </div>
      )}
      <div
        className={cn('relative', settling && 'transition-[transform,opacity] duration-200 ease-out')}
        style={{
          transform: offset ? `translateX(${offset}px)` : undefined,
          opacity: offset ? 1 - progress * 0.6 : undefined,
        }}
      >
        {children}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismiss();
          }}
          className="absolute right-2 top-2.5 flex h-6 w-6 items-center justify-center rounded-full text-subtle transition-colors hover:bg-surface-2 hover:text-ink focus-visible:bg-surface-2 focus-visible:text-ink"
          aria-label={`Hide "${label}" from my list`}
          title="Hide from my list"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
