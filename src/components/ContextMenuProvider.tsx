import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import {
  ContextMenu,
  copyToClipboard,
  shouldPreserveNativeContextMenu,
  type ContextMenuItem,
  type ContextMenuState,
} from './ContextMenu';

export interface ContextMenuApi {
  isOpen: boolean;
  /** Open the context menu from a mouse right-click event (respects Shift+Right-Click and text inputs). */
  openFromEvent: (
    e: ReactMouseEvent<Element>,
    label: string,
    items: ContextMenuItem[]
  ) => void;
  /** Open the context menu anchored to an element (for Shift+F10 / ContextMenu key). */
  openAtElement: (
    el: Element,
    label: string,
    items: ContextMenuItem[]
  ) => void;
  /** Open directly at viewport coordinates. */
  openAt: (state: ContextMenuState) => void;
  close: (restoreFocus?: boolean) => void;
}

const NOOP_API: ContextMenuApi = {
  isOpen: false,
  openFromEvent: () => {},
  openAtElement: () => {},
  openAt: () => {},
  close: () => {},
};

const ContextMenuContext = createContext<ContextMenuApi>(NOOP_API);

interface FallbackMenuEntry {
  label: string;
  getItems: () => ContextMenuItem[];
}

type FallbackSetter = (
  entry:
    | FallbackMenuEntry
    | null
    | ((prev: FallbackMenuEntry | null) => FallbackMenuEntry | null)
) => void;

const ContextMenuFallbackContext = createContext<FallbackSetter | null>(null);

function withSelectionCopy(items: ContextMenuItem[]): ContextMenuItem[] {
  const selected = typeof window !== 'undefined' ? window.getSelection()?.toString().trim() ?? '' : '';
  if (!selected) return items;
  return [
    {
      key: '__copy-selection',
      label: 'Copy selection',
      shortcut: 'Ctrl+C',
      onSelect: () => copyToClipboard(selected),
    },
    ...items,
  ];
}

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_SLOP_PX = 8;

export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const fallbackRef = useRef<FallbackMenuEntry | null>(null);
  const setFallback = useCallback<FallbackSetter>((next) => {
    fallbackRef.current = typeof next === 'function' ? next(fallbackRef.current) : next;
  }, []);

  useEffect(() => {
    const onGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      if (shouldPreserveNativeContextMenu(e.target, e.shiftKey)) return;
      e.preventDefault();
      const fallback = fallbackRef.current;
      const baseItems = fallback ? fallback.getItems() : [];
      const items = withSelectionCopy(baseItems);
      if (items.length === 0) return;
      const label = fallback?.label ?? 'Quick actions';
      const returnFocusTo =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setMenu({
        x: e.clientX,
        y: e.clientY,
        label,
        items,
        returnFocusTo,
      });
    };
    document.addEventListener('contextmenu', onGlobalContextMenu);
    return () => document.removeEventListener('contextmenu', onGlobalContextMenu);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let activePointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let startTarget: Element | null = null;

    const clear = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      activePointerId = null;
      startTarget = null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      if (shouldPreserveNativeContextMenu(e.target, e.shiftKey)) return;
      if (!(e.target instanceof Element)) return;
      if (activePointerId !== null) return;
      clear();
      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startTarget = e.target;
      timer = setTimeout(() => {
        const target = startTarget;
        clear();
        if (!target || !target.isConnected) return;
        target.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: startX,
            clientY: startY,
          })
        );
      }, LONG_PRESS_MS);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (timer === null || e.pointerId !== activePointerId) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > LONG_PRESS_MOVE_SLOP_PX) {
        clear();
      }
    };

    const onPointerEnd = (e: PointerEvent) => {
      if (timer === null || e.pointerId !== activePointerId) return;
      clear();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerup', onPointerEnd, true);
    document.addEventListener('pointercancel', onPointerEnd, true);
    window.addEventListener('scroll', clear, true);
    return () => {
      clear();
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointerup', onPointerEnd, true);
      document.removeEventListener('pointercancel', onPointerEnd, true);
      window.removeEventListener('scroll', clear, true);
    };
  }, []);

  const close = useCallback((restoreFocus = false) => {
    setMenu((prev) => {
      if (restoreFocus && prev?.returnFocusTo && prev.returnFocusTo.isConnected) {
        const target = prev.returnFocusTo;
        queueMicrotask(() => {
          const active = document.activeElement;
          if (!active || active === document.body || active === document.documentElement) {
            target.focus();
          }
        });
      }
      return null;
    });
  }, []);

  const openAt = useCallback((state: ContextMenuState) => {
    if (state.items.length === 0) return;
    setMenu(state);
  }, []);

  const openFromEvent = useCallback(
    (e: ReactMouseEvent<Element>, label: string, items: ContextMenuItem[]) => {
      if (shouldPreserveNativeContextMenu(e.target, e.shiftKey)) return;
      if (items.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      const returnFocusTo =
        e.currentTarget instanceof HTMLElement
          ? e.currentTarget
          : document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
      setMenu({
        x: e.clientX,
        y: e.clientY,
        label,
        items: withSelectionCopy(items),
        returnFocusTo,
      });
    },
    []
  );

  const openAtElement = useCallback(
    (el: Element, label: string, items: ContextMenuItem[]) => {
      if (items.length === 0) return;
      const rect = el.getBoundingClientRect();
      setMenu({
        x: rect.left + Math.min(24, rect.width / 2),
        y: rect.bottom,
        label,
        items: withSelectionCopy(items),
        returnFocusTo: el instanceof HTMLElement ? el : null,
      });
    },
    []
  );

  const api = useMemo<ContextMenuApi>(
    () => ({
      isOpen: menu !== null,
      openFromEvent,
      openAtElement,
      openAt,
      close,
    }),
    [menu, openFromEvent, openAtElement, openAt, close]
  );

  return (
    <ContextMenuContext.Provider value={api}>
      <ContextMenuFallbackContext.Provider value={setFallback}>
        {children}
      </ContextMenuFallbackContext.Provider>
      {menu && <ContextMenu menu={menu} onClose={close} />}
    </ContextMenuContext.Provider>
  );
}

/** Register a global fallback menu used when right-clicking unhandled areas of the app. */
export function useRegisterContextMenuFallback(
  label: string,
  getItems: () => ContextMenuItem[],
  enabled = true
): void {
  const setFallback = useContext(ContextMenuFallbackContext);
  const getItemsRef = useRef(getItems);
  getItemsRef.current = getItems;
  useEffect(() => {
    if (!setFallback || !enabled) return;
    const entry: FallbackMenuEntry = { label, getItems: () => getItemsRef.current() };
    setFallback(entry);
    return () => setFallback((prev) => (prev === entry ? null : prev));
  }, [setFallback, label, enabled]);
}

export function useContextMenu(): ContextMenuApi {
  return useContext(ContextMenuContext);
}

/** Keyboard handler helper for opening a context menu via the ContextMenu key or Shift+F10. */
export function handleContextMenuKey(
  e: ReactKeyboardEvent<Element>,
  menu: ContextMenuApi,
  label: string,
  getItems: () => ContextMenuItem[]
): void {
  const isContextKey = e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10');
  if (!isContextKey) return;
  const items = getItems();
  if (items.length === 0) return;
  e.preventDefault();
  e.stopPropagation();
  menu.openAtElement(e.currentTarget, label, items);
}
