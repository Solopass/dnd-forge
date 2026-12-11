import {
  cloneElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { BreakdownPart, StatBreakdown } from '../../types/breakdown';
import { breakdownText } from '../../engine/stat-breakdown';

const HOVER_DELAY_MS = 300;

const signed = (n: number): string => `${n < 0 ? '-' : '+'}${Math.abs(n)}`;

function partValue(p: BreakdownPart, index = 0): string {
  if (p.display) return p.display;
  if (p.kind === 'set') return `sets ${p.value}`;
  if (p.kind === 'min') return `at least ${p.value}`;
  if (p.kind === 'override') return String(p.value);
  return p.kind === 'base' && index === 0 ? String(p.value) : signed(p.value);
}

/** The rows of a breakdown: label, value, source; ignored rows greyed out; the total at the bottom. */
export function BreakdownList({ breakdown }: { breakdown: StatBreakdown }) {
  const unit = breakdown.unit ? ` ${breakdown.unit}` : '';
  const computedBeforeOverride = breakdown.parts.some((p) => p.kind === 'override');
  return (
    <div className="bd-list">
      <div className="bd-title">{breakdown.label}</div>
      <ul className="bd-rows">
        {breakdown.parts.map((p, i) => (
          <li key={i} className={`bd-row${p.ignored ? ' bd-row--ignored' : ''}${p.kind === 'override' ? ' bd-row--override' : ''}`}>
            <span className="bd-label">
              {p.label}
              {p.detail ? <span className="bd-detail"> ({p.detail})</span> : null}
              {p.source && p.source.name !== p.label ? <span className="bd-source"> {p.source.name}</span> : null}
              {p.ignored ? <span className="bd-ignored"> {p.ignored}</span> : null}
            </span>
            <span className="bd-value tabular">{partValue(p, i)}</span>
          </li>
        ))}
      </ul>
      <div className="bd-total">
        <span>Total{computedBeforeOverride ? ' (overridden)' : ''}</span>
        <span className="tabular">{breakdown.total}{unit}</span>
      </div>
      {breakdown.note ? <div className="bd-note">{breakdown.note}</div> : null}
    </div>
  );
}

const focusVisible = (el: Element): boolean => {
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
};

export interface BreakdownTriggerProps {
  /** One breakdown, or several shown in one card (a multiclass caster's DC per ability). */
  breakdown: StatBreakdown | StatBreakdown[] | undefined;
  /** `true` (default): the trigger is its own button and a click or tap pins the card. `false`: `children` is
   * one element that keeps its own click (a roll button); hover and keyboard focus still show the card. */
  pin?: boolean;
  as?: 'button' | 'span' | 'div';
  className?: string;
  ariaLabel?: string;
  role?: string;
  /** Sits in running text (a span) instead of filling its grid cell. */
  inline?: boolean;
  children: ReactNode;
}

/**
 * Hover (mouse, after a short delay) or keyboard focus shows where a number comes from; a click or tap pins the
 * card open; Esc or a press outside closes it. Shared by all three layouts.
 */
export function BreakdownTrigger({ breakdown: given, pin = true, as = 'button', className, ariaLabel, role, inline = false, children }: BreakdownTriggerProps) {
  const list = Array.isArray(given) ? given : given ? [given] : [];
  const breakdown = list[0];
  const id = useId();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [flip, setFlip] = useState('');
  const open = Boolean(breakdown) && (hover || focus || pinned);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clearTimer, []);

  // keep the card inside the window: one measurement when it opens
  useLayoutEffect(() => {
    if (!open || !cardRef.current) return;
    const r = cardRef.current.getBoundingClientRect();
    const cls = [r.bottom > window.innerHeight ? 'bd-card--up' : '', r.right > window.innerWidth ? 'bd-card--end' : ''].filter(Boolean).join(' ');
    setFlip(cls);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // a dialog around the card must not also see this Escape
      e.preventDefault();
      // a pinned card gives focus back; a hover card must not take it from where you are typing. Focus moves before the
      // resets: after a key press it counts as keyboard focus, which would open the card again
      if (pinned) anchorRef.current?.querySelector<HTMLElement>('[data-bd-trigger]')?.focus({ preventScroll: true });
      setHover(false);
      setFocus(false);
      setPinned(false);
    };
    const onDown = (e: PointerEvent) => {
      if (anchorRef.current && !anchorRef.current.contains(e.target as Node)) {
        setPinned(false);
        setHover(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open, pinned]);

  if (!breakdown) {
    if (!pin) return <>{children}</>;
    const Plain = as;
    return <Plain className={className} {...(as === 'button' ? { type: 'button' as const } : {})}>{children}</Plain>;
  }

  const cardId = `bd-${id}`;
  const cardProps = {
    id: cardId,
    ref: cardRef,
    className: `bd-card ${flip}`.trim(),
    role: pinned ? 'dialog' : 'tooltip',
    // a press inside the card must not move focus away (that would close it)
    onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
    ...(pinned ? { 'aria-label': `Where ${breakdown.label} comes from` } : {}),
  };
  const common = {
    'data-bd-trigger': '',
    'aria-describedby': open ? cardId : undefined,
    'aria-label': ariaLabel,
    'aria-haspopup': pinned ? ('dialog' as const) : undefined,
  };

  let trigger: ReactNode;
  if (pin) {
    const Tag = as;
    trigger = (
      <Tag
        className={className}
        role={role}
        {...(as === 'button' ? { type: 'button' as const } : { tabIndex: 0 })}
        {...common}
        aria-label={ariaLabel ?? (as === 'button' ? undefined : breakdownText(breakdown))}
        onClick={() => {
          clearTimer();
          setPinned((v) => !v);
        }}
      >
        {children}
      </Tag>
    );
  } else {
    trigger = cloneElement(children as ReactElement<Record<string, unknown>>, {
      'data-bd-trigger': '',
      'aria-describedby': open ? cardId : undefined,
    });
  }

  return (
    <span
      ref={anchorRef}
      className={`bd-anchor${inline ? ' bd-anchor--inline' : ''}`}
      onPointerEnter={(e) => {
        if (e.pointerType === 'touch') return;
        clearTimer();
        timer.current = setTimeout(() => setHover(true), HOVER_DELAY_MS);
      }}
      onPointerLeave={() => {
        clearTimer();
        setHover(false);
      }}
      onFocus={(e) => {
        if (focusVisible(e.target as Element)) setFocus(true);
      }}
      onBlur={(e) => {
        if (!anchorRef.current?.contains(e.relatedTarget as Node | null)) {
          setFocus(false);
          setPinned(false);
        }
      }}
    >
      {trigger}
      {open ? (
        <div {...cardProps}>
          {list.map((b, i) => (
            <BreakdownList key={i} breakdown={b} />
          ))}
        </div>
      ) : null}
    </span>
  );
}
