import { handleRovingKeys } from '../../lib/roving-keys';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export type MoreMenuItem =
  | {
      key: string;
      label: ReactNode;
      title?: string;
      onSelect: () => void;
      group?: undefined;
    }
  /** A group heading: drawn as a separator with the group name; arrow keys skip it. */
  | { key: string; group: string };

/**
 * Small menu for the header: a button with aria-expanded and a list of menu items. ArrowDown / ArrowUp on
 * the button open it on the first / last item; arrows, Home and End move inside it.
 * Closes on Escape (focus returns to the button), a pointer press outside, focus moving to an
 * element outside the menu (Tab out), and after choosing an item.
 */
export function MoreMenu({ items }: { items: MoreMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  // which item gets focus when the menu opens from the keyboard
  const [focusOnOpen, setFocusOnOpen] = useState<'first' | 'last' | null>(null);

  useEffect(() => {
    if (!open || !focusOnOpen) return;
    const items = listRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
    (focusOnOpen === 'first' ? items?.[0] : items?.[items.length - 1])?.focus();
    setFocusOnOpen(null);
  }, [open, focusOnOpen]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: Event) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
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
      className="topbar-more"
      ref={rootRef}
      onBlur={(e) => {
        // relatedTarget is null when focus just leaves the window or a browser doesn't focus
        // clicked buttons (Safari); only close when focus clearly moved to something outside.
        const next = e.relatedTarget;
        if (open && next instanceof Node && !e.currentTarget.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`btn ${open ? 'btn-primary' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setFocusOnOpen(e.key === 'ArrowDown' ? 'first' : 'last');
            setOpen(true);
          }
        }}
      >
        More ▾
      </button>
      {open && (
        <ul
          className="topbar-menu"
          id={listId}
          ref={listRef}
          role="menu"
          aria-label="More"
          onKeyDown={(e) => handleRovingKeys(e, '[role="menuitem"]', { vertical: true })}
        >
          {items.map((item) =>
            item.group !== undefined ? (
              <li key={item.key} role="separator" className="topbar-menu-group" aria-label={item.group}>
                {item.group}
              </li>
            ) : (
            <li key={item.key} role="none">
              <button
                type="button"
                role="menuitem"
                className="topbar-menu-item"
                title={item.title}
                onClick={() => {
                  setOpen(false);
                  // this item is about to disappear: park focus on the More button, so a dialog opened from here
                  // hands focus back to it when it closes
                  buttonRef.current?.focus();
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            </li>
            )
          )}
        </ul>
      )}
    </div>
  );
}
