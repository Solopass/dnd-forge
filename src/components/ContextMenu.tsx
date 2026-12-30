import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
  /** Minimum number of pills that must remain active in this row when toggling in place. */
  minActive?: number;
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
    const res = navigator.clipboard?.writeText(text);
    if (res && typeof res.catch === 'function') {
      res.catch(() => {});
    }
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
  const [pillOverrides, setPillOverrides] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setPillOverrides({});
  }, [menu]);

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
          const isPillActive = (pill: ContextMenuPillOption) => {
            if (pill.active === undefined) return undefined;
            const id = `${item.key}:${pill.key}`;
            return id in pillOverrides ? pillOverrides[id] : pill.active;
          };
          return (
            <div key={item.key} className="context-menu-pills-row">
              {item.label && <div className="context-menu-pills-label">{item.label}</div>}
              <div className="context-menu-pills">
                {item.pills.map((pill) => {
                  const active = isPillActive(pill);
                  return (
                    <button
                      key={pill.key}
                      type="button"
                      role="menuitem"
                      aria-pressed={active}
                      className={`pill pill-sm ${active ? 'active' : ''}`}
                      title={pill.title}
                      disabled={pill.disabled}
                      onClick={() => {
                        pill.onSelect();
                        if (item.closeOnSelect) {
                          onClose(true);
                          return;
                        }
                        if (active !== undefined) {
                          const id = `${item.key}:${pill.key}`;
                          setPillOverrides((prev) => {
                            const cur = id in prev ? prev[id]! : pill.active!;
                            if (cur && item.minActive !== undefined) {
                              const activeCount = item.pills.filter((p) => {
                                const pid = `${item.key}:${p.key}`;
                                return pid in prev ? prev[pid] : Boolean(p.active);
                              }).length;
                              if (activeCount <= item.minActive) return prev;
                            }
                            return { ...prev, [id]: !cur };
                          });
                        }
                      }}
                    >
                      {pill.label}
                    </button>
                  );
                })}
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

  const portalTarget =
    (menu.returnFocusTo?.closest('dialog[open]') as HTMLElement | null) ?? document.body;
  return createPortal(content, portalTarget);
}
