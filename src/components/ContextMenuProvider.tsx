import {
  createContext,
  useCallback,
  useContext,
  useMemo,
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

export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);

  const close = useCallback((restoreFocus = false) => {
    setMenu((prev) => {
      if (restoreFocus && prev?.returnFocusTo && prev.returnFocusTo.isConnected) {
        const target = prev.returnFocusTo;
        queueMicrotask(() => target.focus());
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
      {children}
      {menu && <ContextMenu menu={menu} onClose={close} />}
    </ContextMenuContext.Provider>
  );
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
