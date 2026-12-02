import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/format';

interface SlideRailProps {
  side: 'left' | 'right';
  open: boolean;
  panelWidth: number;
  label: string;
  /** Optional count badge shown when the panel is collapsed. */
  badge?: number;
  /** Live pixel width while dragging, or `null` when released. */
  onDragWidth: (width: number | null) => void;
  /** Commit the panel's open/collapsed state. */
  onToggle: (nextOpen: boolean) => void;
}

const CLICK_SLOP_PX = 5;
const SNAP_DISTANCE_PX = 52;

/**
 * Interactive vertical divider rail between the Operations Center map and a
 * side column. Supports both:
 *   • Drag / slide horizontally (mouse or touch) to hide or reveal the column
 *   • Click / tap (or Enter / Space) to smoothly collapse or expand
 */
export default function SlideRail({
  side,
  open,
  panelWidth,
  label,
  badge,
  onDragWidth,
  onToggle,
}: SlideRailProps) {
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startWidth: number;
    lastWidth: number;
    moved: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const computeWidth = (dx: number, startWidth: number) => {
    const raw = side === 'left' ? startWidth + dx : startWidth - dx;
    return Math.max(0, Math.min(panelWidth, raw));
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const startWidth = open ? panelWidth : 0;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startWidth,
      lastWidth: startWidth,
      moved: false,
    };
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) < CLICK_SLOP_PX) return;
    drag.moved = true;
    const nextWidth = computeWidth(dx, drag.startWidth);
    drag.lastWidth = nextWidth;
    onDragWidth(nextWidth);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
    onDragWidth(null);

    if (cancelled) return;
    if (!drag.moved) {
      onToggle(!open);
      return;
    }

    const delta = drag.lastWidth - drag.startWidth;
    if (open) {
      const shouldCollapse = delta <= -SNAP_DISTANCE_PX || drag.lastWidth < panelWidth * 0.72;
      onToggle(!shouldCollapse);
    } else {
      const shouldExpand = delta >= SNAP_DISTANCE_PX || drag.lastWidth > panelWidth * 0.28;
      onToggle(shouldExpand);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onToggle(!open);
    }
  };

  // Show the direction the panel will move when clicked/dragged.
  const pointsLeft = (side === 'left' && open) || (side === 'right' && !open);
  const Chevron = pointsLeft ? ChevronLeft : ChevronRight;
  const actionTitle = open
    ? `Hide ${label} (click or slide ${side})`
    : `Show ${label} (click or slide ${side === 'left' ? 'right' : 'left'})`;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={open}
      aria-label={actionTitle}
      title={actionTitle}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
      onKeyDown={onKeyDown}
      className={cn(
        'group relative z-20 flex w-4 flex-shrink-0 cursor-col-resize select-none touch-none flex-col items-center justify-center bg-surface/85 transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
        side === 'left' ? 'border-r border-line' : 'border-l border-line',
        dragging && 'bg-accent-soft/50',
      )}
    >
      {!open && badge !== undefined && badge > 0 && (
        <span
          className="mb-2 flex min-w-[14px] items-center justify-center rounded-full bg-accent px-0.5 py-0.5 text-[9px] font-bold leading-none text-navy-950 tabular"
          aria-hidden
        >
          {badge > 99 ? '99' : badge}
        </span>
      )}
      <span
        className={cn(
          'flex h-14 w-3 items-center justify-center rounded-full border border-line bg-surface-2 text-muted shadow-sm transition-all group-hover:border-accent group-hover:bg-accent-soft group-hover:text-accent-strong',
          dragging && 'border-accent bg-accent text-navy-950',
        )}
        aria-hidden
      >
        <Chevron className="h-3.5 w-3.5" strokeWidth={2.4} />
      </span>
    </div>
  );
}
