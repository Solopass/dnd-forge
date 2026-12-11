import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';
import { widthRange } from '../../engine/column-layout';
import type { ColumnLayoutConfig, ColumnSide } from '../../types/column-layout';

/** Minimum width the centre column keeps while a side column is dragged. */
const CENTER_MIN = 360;
const OTHER_COLUMN_MIN = 260;
const KEY_STEP = 16;
const KEY_STEP_BIG = 64;

/** Column widths for the grid as CSS variables (the stylesheet falls back to its own widths when a variable is not set). A computed width, so inline. */
export function columnVars(cfg: ColumnLayoutConfig, flat: boolean): CSSProperties | undefined {
  if (flat || (cfg.leftWidth === null && cfg.rightWidth === null)) return undefined;
  const vars: Record<string, string> = {};
  if (cfg.leftWidth !== null) vars['--col-left'] = `${cfg.leftWidth}px`;
  if (cfg.rightWidth !== null) vars['--col-right'] = `${cfg.rightWidth}px`;
  return vars as CSSProperties;
}

/** The right-hand column: sheet blocks the player moved over (above) and the combat / inspector panel (when it is on). */
export function RightColumn({ blocksNode, combatNode }: { blocksNode: ReactNode; combatNode: ReactNode }) {
  if (!blocksNode) return <>{combatNode}</>;
  return (
    <div className="right-column">
      <div className="right-column__blocks">{blocksNode}</div>
      {combatNode}
    </div>
  );
}

interface EdgeProps {
  side: ColumnSide;
  /** The grid that holds both columns (the edge is positioned inside it). */
  containerRef: RefObject<HTMLElement | null>;
  /** Finds the column whose width this edge changes. */
  findTarget: () => HTMLElement | null;
  /** Width the grid keeps for the other columns besides the centre minimum. Default: one side column. */
  reserve?: number;
  onResize: (px: number) => void;
  onReset: () => void;
}

/** A draggable column edge shown while customizing. Pointer drag or Left / Right arrows (Shift = bigger steps), Home / End for the limits, Delete or double-click for the default width. */
export function ColumnEdge({ side, containerRef, findTarget, onResize, onReset, reserve = OTHER_COLUMN_MIN }: EdgeProps) {
  const [box, setBox] = useState<{ x: number; width: number; room: number } | null>(null);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const range = widthRange(side);

  const measure = useCallback(() => {
    const c = containerRef.current?.getBoundingClientRect();
    const t = findTarget()?.getBoundingClientRect();
    if (!c || !t) return;
    const width = Math.round(t.width);
    const x = Math.round(side === 'left' ? t.right - c.left : t.left - c.left);
    // what the column may grow to: the grid minus the centre's minimum and the other column(s)
    const room = Math.round(c.width - CENTER_MIN - reserve);
    setBox((b) => (b && b.x === x && b.width === width && b.room === room ? b : { x, width, room }));
  }, [containerRef, findTarget, side, reserve]);

  useLayoutEffect(() => {
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (ro) {
      if (containerRef.current) ro.observe(containerRef.current);
      const target = findTarget();
      if (target) ro.observe(target);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, containerRef, findTarget]);

  // the page may have changed the column since the last measure (a resize that no observer reported)
  useLayoutEffect(measure);

  if (!box) return null;
  const max = Math.max(range.min, Math.min(range.max, box.room));
  const apply = (px: number) => onResize(Math.min(max, Math.max(range.min, Math.round(px))));

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, startWidth: box.width };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    apply(side === 'left' ? d.startWidth + dx : d.startWidth - dx);
  };
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? KEY_STEP_BIG : KEY_STEP;
    // the edge moves right with ArrowRight: that widens the left column and narrows the right one
    const grow = side === 'left' ? 1 : -1;
    if (e.key === 'ArrowRight') apply(box.width + grow * step);
    else if (e.key === 'ArrowLeft') apply(box.width - grow * step);
    else if (e.key === 'Home') apply(range.min);
    else if (e.key === 'End') apply(max);
    else if (e.key === 'Delete' || e.key === 'Backspace') onReset();
    else return;
    e.preventDefault();
  };

  return (
    <div
      className={`column-edge column-edge--${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize the ${side} column`}
      aria-valuenow={box.width}
      aria-valuemin={range.min}
      aria-valuemax={max}
      aria-valuetext={`${box.width} pixels wide`}
      tabIndex={0}
      title="Drag, or use the arrow keys. Double-click for the default width."
      style={{ left: box.x - 4 }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}

/** A stable finder for an edge's column: the first child of the grid that matches `selector`. */
export function useEdgeTarget(containerRef: RefObject<HTMLElement | null>, selector: string) {
  return useCallback(() => containerRef.current?.querySelector<HTMLElement>(`:scope > ${selector}`) ?? null, [containerRef, selector]);
}
