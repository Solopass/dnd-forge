import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { handleRovingKeys } from '../lib/roving-keys';

const FOCUSABLE = 'button:not([disabled]), select:not([disabled]), input:not([disabled])';
const VIEWPORT_PAD = 8;

/**
 * A button that opens a small panel of controls (buttons, selects) under it: the "Map tools" menu of the
 * battlemap. ArrowDown / ArrowUp on the button open it on the first / last control; arrows, Home and End move
 * between the panel's controls (a select or input keeps its own arrow keys). Escape closes it and returns
 * focus to the button; so do a press outside and Tab leaving the panel.
 */
export function ToolsPopover({
  label,
  active = false,
  children,
}: {
  label: ReactNode;
  /** Draw the button as active (a tool from the panel is in use). */
  active?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [focusOnOpen, setFocusOnOpen] = useState<'first' | 'last' | null>(null);
  const panelId = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const alignPanel = () => {
      const btn = buttonRef.current;
      const panel = panelRef.current;
      if (!btn || !panel) return;
      const vw = window.innerWidth;
      const btnRect = btn.getBoundingClientRect();
      const panelWidth = panel.getBoundingClientRect().width || Math.min(340, vw * 0.86);

      // Prefer right-aligned (panel grows left), but flip/clamp when it would clip off-screen.
      if (btnRect.right - panelWidth >= VIEWPORT_PAD) {
        panel.style.left = 'auto';
        panel.style.right = '0px';
      } else if (btnRect.left + panelWidth <= vw - VIEWPORT_PAD) {
        panel.style.left = '0px';
        panel.style.right = 'auto';
      } else {
        const clampedLeft = Math.max(VIEWPORT_PAD, Math.min(vw - panelWidth - VIEWPORT_PAD, btnRect.left));
        panel.style.left = `${clampedLeft - btnRect.left}px`;
        panel.style.right = 'auto';
      }
    };
    alignPanel();
    window.addEventListener('resize', alignPanel);
    return () => window.removeEventListener('resize', alignPanel);
  }, [open]);

  useEffect(() => {
    if (!open || !focusOnOpen) return;
    const items = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
    (focusOnOpen === 'first' ? items?.[0] : items?.[items.length - 1])?.focus();
    setFocusOnOpen(null);
  }, [open, focusOnOpen]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: Event) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // a dialog around this popover must not also see the Escape
      e.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div
      className="tools-popover"
      ref={rootRef}
      onBlur={(e) => {
        const next = e.relatedTarget;
        if (open && next instanceof Node && !e.currentTarget.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`btn ${active || open ? 'btn-primary' : ''}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setFocusOnOpen(e.key === 'ArrowDown' ? 'first' : 'last');
            setOpen(true);
          }
        }}
      >
        {label} ▾
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label="Map tools"
          className="tools-popover__panel"
          onKeyDown={(e) => {
            if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
            handleRovingKeys(e, FOCUSABLE, { vertical: true });
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
