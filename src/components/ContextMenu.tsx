import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { handleRovingKeys } from '../lib/roving-keys';

export interface ContextMenuActionItem {
  key: string;
  label: ReactNode;
  onSelect: () => void;
  title?: string;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  icon?: ReactNode;
  group?: undefined;
  pills?: undefined;
}

export interface ContextMenuGroupItem {
  key: string;
  group: string;
}

export interface ContextMenuPillOption {
  key: string;
  label: string;
  title?: string;
  active?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ContextMenuPillsItem {
  key: string;
  label?: string;
  pills: ContextMenuPillOption[];
  /** Close the menu after clicking a pill (default false so users can toggle multiple conditions). */
  closeOnSelect?: boolean;
  group?: undefined;
}

export type ContextMenuItem =
  | ContextMenuActionItem
  | ContextMenuGroupItem
  | ContextMenuPillsItem;

export interface ContextMenuState {
  x: number;
  y: number;
  label: string;
  items: ContextMenuItem[];
  returnFocusTo?: HTMLElement | null;
}

const VIEWPORT_MARGIN = 8;

/** Best-effort clipboard write for context-menu Copy actions. */
export function copyToClipboard(text: string): void {
  try {
    void navigator.clipboard?.writeText(text);
  } catch {
    // clipboard can be unavailable in restricted contexts
  }
}

/** Returns true when the browser's native context menu should be kept (Shift+Right-Click or text inputs). */
export function shouldPreserveNativeContextMenu(
  target: EventTarget | null,
  shiftKey: boolean
): boolean {
  if (shiftKey) return true;
  if (!(target instanceof Element)) return false;
  return target.closest('input, textarea, [contenteditable="true"], [contenteditable=""]') !== null;
}

/** Clamp menu coordinates so the menu stays inside the viewport. */
export function clampMenuPosition(
  x: number,
  y: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number
): { left: number; top: number } {
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - menuWidth - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, viewportHeight - menuHeight - VIEWPORT_MARGIN);
  const left = Math.max(VIEWPORT_MARGIN, Math.min(x, maxLeft));
  const top = Math.max(VIEWPORT_MARGIN, Math.min(y, maxTop));
  return { left, top };
}

interface ContextMenuProps {
  menu: ContextMenuState;
  onClose: (restoreFocus: boolean) => void;
}

/**
 * Top-layer floating context menu rendered outside any CSS `zoom` container so coordinates and text size
 * stay exact. Reuses `handleRovingKeys` for ArrowUp/ArrowDown/Home/End navigation.
 */
export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const { left, top } = clampMenuPosition(
      menu.x,
      menu.y,
      rect.width,
      rect.height,
      window.innerWidth,
      window.innerHeight
    );
    el.style.setProperty('--menu-x', `${left}px`);
    el.style.setProperty('--menu-y', `${top}px`);
  }, [menu.x, menu.y, menu.items]);

  useEffect(() => {
    const first = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])');
    first?.focus();
  }, [menu]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    };
    const onResize = () => onClose(false);
    const onScroll = (e: Event) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      onClose(false);
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  const content = (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label={menu.label}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => handleRovingKeys(e, '[role="menuitem"]', { vertical: true })}
    >
      {menu.items.map((item) => {
        if (item.group !== undefined) {
          return (
            <div key={item.key} role="separator" className="context-menu-group" aria-label={item.group}>
              {item.group}
            </div>
          );
        }
        if (item.pills !== undefined) {
          return (
            <div key={item.key} className="context-menu-pills-row">
              {item.label && <div className="context-menu-pills-label">{item.label}</div>}
              <div className="context-menu-pills">
                {item.pills.map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    role="menuitem"
                    aria-pressed={pill.active}
                    className={`pill pill-sm ${pill.active ? 'active' : ''}`}
                    title={pill.title}
                    disabled={pill.disabled}
                    onClick={() => {
                      pill.onSelect();
                      if (item.closeOnSelect) onClose(true);
                    }}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>
          );
        }
        return (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            className={`context-menu-item${item.danger ? ' context-menu-item--danger' : ''}`}
            title={item.title}
            disabled={item.disabled}
            onClick={() => {
              onClose(true);
              item.onSelect();
            }}
          >
            {item.icon && <span className="context-menu-icon" aria-hidden="true">{item.icon}</span>}
            <span className="context-menu-label">{item.label}</span>
            {item.shortcut && <span className="context-menu-shortcut">{item.shortcut}</span>}
          </button>
        );
      })}
    </div>
  );

  return createPortal(content, document.body);
}
