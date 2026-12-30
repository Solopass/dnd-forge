// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  clampMenuPosition,
  shouldPreserveNativeContextMenu,
} from '../ContextMenu';
import {
  ContextMenuProvider,
  handleContextMenuKey,
  useContextMenu,
  useRegisterContextMenuFallback,
} from '../ContextMenuProvider';
import { SettingsModal } from '../SettingsModal';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function TestHarness({
  onAction = vi.fn(),
  onPill = vi.fn(),
}: {
  onAction?: (name: string) => void;
  onPill?: (key: string) => void;
}) {
  const menu = useContextMenu();
  const buildItems = () => [
    { key: 'g-1', group: 'Actions' },
    { key: 'first', label: 'First action', onSelect: () => onAction('first') },
    { key: 'disabled', label: 'Disabled action', disabled: true, onSelect: () => onAction('disabled') },
    {
      key: 'pills',
      label: 'Conditions',
      pills: [
        { key: 'prone', label: 'Prone', active: true, onSelect: () => onPill('prone') },
        { key: 'blinded', label: 'Blinded', onSelect: () => onPill('blinded') },
      ],
    },
    { key: 'last', label: 'Last action', shortcut: 'Del', danger: true, onSelect: () => onAction('last') },
  ];

  return (
    <div>
      <button
        type="button"
        data-testid="trigger"
        onContextMenu={(e) => menu.openFromEvent(e, 'Row menu', buildItems())}
        onKeyDown={(e) => handleContextMenuKey(e, menu, 'Row menu', buildItems)}
      >
        Target row
      </button>
      <div
        data-testid="input-wrapper"
        onContextMenu={(e) => menu.openFromEvent(e, 'Wrapper menu', buildItems())}
      >
        <input data-testid="text-input" type="text" defaultValue="hello" />
      </div>
      <div data-testid="outside">Outside</div>
    </div>
  );
}

describe('clampMenuPosition', () => {
  it('keeps coordinates that already fit in the viewport', () => {
    expect(clampMenuPosition(100, 120, 220, 180, 1024, 768)).toEqual({ left: 100, top: 120 });
  });

  it('clamps near the right and bottom edges with an 8px margin', () => {
    expect(clampMenuPosition(980, 720, 220, 180, 1024, 768)).toEqual({ left: 796, top: 580 });
  });

  it('never returns negative coordinates on tiny viewports', () => {
    expect(clampMenuPosition(-20, -10, 300, 300, 240, 200)).toEqual({ left: 8, top: 8 });
  });
});

describe('shouldPreserveNativeContextMenu', () => {
  it('preserves native menu when shift is held', () => {
    const btn = document.createElement('button');
    expect(shouldPreserveNativeContextMenu(btn, true)).toBe(true);
    expect(shouldPreserveNativeContextMenu(btn, false)).toBe(false);
  });

  it('preserves native menu inside inputs, textareas, and contenteditable', () => {
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    expect(shouldPreserveNativeContextMenu(input, false)).toBe(true);
    expect(shouldPreserveNativeContextMenu(textarea, false)).toBe(true);
    expect(shouldPreserveNativeContextMenu(editable, false)).toBe(true);
  });
});

describe('ContextMenuProvider', () => {
  it('opens on right-click, focuses first enabled item, and runs selected action', () => {
    const onAction = vi.fn();
    render(
      <ContextMenuProvider>
        <TestHarness onAction={onAction} />
      </ContextMenuProvider>
    );

    const trigger = screen.getByTestId('trigger');
    const ev = fireEvent.contextMenu(trigger, { clientX: 50, clientY: 60 });
    expect(ev).toBe(false); // preventDefault was called

    const menuEl = screen.getByRole('menu', { name: 'Row menu' });
    expect(menuEl).toBeTruthy();
    expect(document.activeElement?.textContent).toContain('First action');

    fireEvent.click(screen.getByRole('menuitem', { name: /Last action/ }));
    expect(onAction).toHaveBeenCalledWith('last');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('preserves native menu on Shift+Right-Click and inside text inputs', () => {
    render(
      <ContextMenuProvider>
        <TestHarness />
      </ContextMenuProvider>
    );

    const trigger = screen.getByTestId('trigger');
    expect(fireEvent.contextMenu(trigger, { shiftKey: true })).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();

    const input = screen.getByTestId('text-input');
    expect(fireEvent.contextMenu(input)).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('supports arrow/Home/End navigation, skips disabled items, and closes on Escape with focus return', async () => {
    render(
      <ContextMenuProvider>
        <TestHarness />
      </ContextMenuProvider>
    );

    const trigger = screen.getByTestId('trigger');
    trigger.focus();
    fireEvent.contextMenu(trigger, { clientX: 40, clientY: 40 });

    const menuEl = screen.getByRole('menu');
    expect(document.activeElement?.textContent).toContain('First action');

    fireEvent.keyDown(menuEl, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toContain('Prone'); // skipped disabled item

    fireEvent.keyDown(menuEl, { key: 'End' });
    expect(document.activeElement?.textContent).toContain('Last action');

    fireEvent.keyDown(menuEl, { key: 'Home' });
    expect(document.activeElement?.textContent).toContain('First action');

    fireEvent.keyDown(menuEl, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    await Promise.resolve();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on outside pointerdown, leaves pill rows open by default, and toggles pill active state in place', () => {
    const onPill = vi.fn();
    render(
      <ContextMenuProvider>
        <TestHarness onPill={onPill} />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(screen.getByTestId('trigger'), { clientX: 20, clientY: 20 });
    const proneBtn = screen.getByRole('menuitem', { name: 'Prone' });
    expect(proneBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(proneBtn);
    expect(onPill).toHaveBeenCalledWith('prone');
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(proneBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.pointerDown(screen.getByTestId('outside'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens on Shift+F10 and ContextMenu keyboard events', () => {
    render(
      <ContextMenuProvider>
        <TestHarness />
      </ContextMenuProvider>
    );

    const trigger = screen.getByTestId('trigger');
    fireEvent.keyDown(trigger, { key: 'F10', shiftKey: true });
    expect(screen.getByRole('menu', { name: 'Row menu' })).toBeTruthy();

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.keyDown(trigger, { key: 'ContextMenu' });
    expect(screen.getByRole('menu', { name: 'Row menu' })).toBeTruthy();
  });

  it('prepends a Copy selection item when text is selected', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'Goblin Archer',
    } as unknown as Selection);

    render(
      <ContextMenuProvider>
        <TestHarness />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(screen.getByTestId('trigger'), { clientX: 10, clientY: 10 });
    const copyItem = screen.getByRole('menuitem', { name: /Copy selection/ });
    fireEvent.click(copyItem);
    expect(writeText).toHaveBeenCalledWith('Goblin Archer');
  });

  it('opens on touch long-press after 500ms and cancels on pointer move or pointer up', () => {
    const dispatchPointer = (target: Element, type: string, clientX = 0, clientY = 0, pointerId = 1) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
      Object.defineProperty(event, 'pointerType', { value: 'touch' });
      Object.defineProperty(event, 'pointerId', { value: pointerId });
      target.dispatchEvent(event);
    };

    vi.useFakeTimers();
    try {
      render(
        <ContextMenuProvider>
          <TestHarness />
        </ContextMenuProvider>
      );

      const trigger = screen.getByTestId('trigger');

      // Moving past 8px cancels long-press.
      dispatchPointer(trigger, 'pointerdown', 20, 20, 1);
      dispatchPointer(trigger, 'pointermove', 40, 20, 1);
      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.queryByRole('menu')).toBeNull();

      // Releasing before 500ms cancels long-press.
      dispatchPointer(trigger, 'pointerdown', 20, 20, 1);
      act(() => {
        vi.advanceTimersByTime(300);
      });
      dispatchPointer(trigger, 'pointerup', 20, 20, 1);
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.queryByRole('menu')).toBeNull();

      // Holding touch for 500ms dispatches contextmenu and opens the menu; a second finger does not cancel it.
      dispatchPointer(trigger, 'pointerdown', 30, 40, 1);
      dispatchPointer(trigger, 'pointerdown', 90, 40, 2);
      dispatchPointer(trigger, 'pointermove', 130, 40, 2);
      dispatchPointer(trigger, 'pointerup', 130, 40, 2);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(screen.getByRole('menu', { name: 'Row menu' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('portals into the enclosing open dialog so menus stay above modal top layer', () => {
    render(
      <ContextMenuProvider>
        <dialog open data-testid="host-dialog">
          <TestHarness />
        </dialog>
      </ContextMenuProvider>
    );

    const dialog = screen.getByTestId('host-dialog');
    fireEvent.contextMenu(screen.getByTestId('trigger'), {
      clientX: 40,
      clientY: 40,
    });

    const menu = screen.getByRole('menu', { name: 'Row menu' });
    expect(dialog.contains(menu)).toBe(true);
  });

  it('suppresses native browser menu globally and opens registered fallback menu on unhandled areas', () => {
    const onRestore = vi.fn();
    function FallbackHarness() {
      useRegisterContextMenuFallback('Passives bar settings', () => [
        { key: 'ticker-on', label: 'Ticker', onSelect: onRestore },
      ]);
      return (
        <div>
          <div data-testid="empty-area">Empty background</div>
          <input data-testid="text-box" aria-label="Text input" />
        </div>
      );
    }

    render(
      <ContextMenuProvider>
        <FallbackHarness />
      </ContextMenuProvider>
    );

    const emptyEl = screen.getByTestId('empty-area');
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 });
    act(() => {
      emptyEl.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true);
    expect(screen.getByRole('menu', { name: 'Passives bar settings' })).toBeTruthy();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Ticker' }));
    expect(onRestore).toHaveBeenCalledTimes(1);

    // Shift+Right-Click and text inputs still preserve native menu.
    const shiftEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, shiftKey: true });
    act(() => {
      emptyEl.dispatchEvent(shiftEv);
    });
    expect(shiftEv.defaultPrevented).toBe(false);

    const inputEv = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => {
      screen.getByTestId('text-box').dispatchEvent(inputEv);
    });
    expect(inputEv.defaultPrevented).toBe(false);
  });
});

describe('SettingsModal initialSection', () => {
  it('highlights and scrolls to the requested section card when opened', async () => {
    const prevMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as unknown as typeof window.matchMedia;
    if (typeof HTMLDialogElement !== 'undefined') {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.setAttribute('open', '');
      };
      HTMLDialogElement.prototype.close = function close() {
        this.removeAttribute('open');
      };
    }
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    try {
      render(
        <SettingsModal
          isOpen
          initialSection="sound"
          onClose={() => {}}
          onExportBackup={async () => {}}
          onExportActiveCharacter={() => {}}
          onOpenPrint={() => {}}
        />
      );

      const card = document.querySelector('[data-settings-section="sound"]');
      expect(card).toBeTruthy();
      expect(card?.classList.contains('settings-section-highlight')).toBe(true);
      expect(scrollIntoView).toHaveBeenCalled();
    } finally {
      window.matchMedia = prevMatchMedia;
      rafSpy.mockRestore();
    }
  });
});
