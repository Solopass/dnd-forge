// @vitest-environment jsdom
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { handleRovingKeys } from '../roving-keys';

function makeEvent(container: HTMLElement, key: string) {
  const preventDefault = vi.fn();
  const event = {
    key,
    currentTarget: container,
    preventDefault,
  } as unknown as ReactKeyboardEvent<HTMLElement>;
  return { event, preventDefault };
}

describe('handleRovingKeys', () => {
  function setupTabs() {
    document.body.innerHTML = `
      <div role="tablist">
        <button id="t1" role="tab">One</button>
        <button id="t2" role="tab" disabled>Disabled</button>
        <button id="t3" role="tab">Three</button>
      </div>
    `;
    const container = document.querySelector('[role="tablist"]') as HTMLElement;
    const t1 = document.getElementById('t1') as HTMLButtonElement;
    const t3 = document.getElementById('t3') as HTMLButtonElement;
    t1.click = vi.fn();
    t3.click = vi.fn();
    return { container, t1, t3 };
  }

  it('moves horizontally, skips disabled items, wraps, and activates when requested', () => {
    const { container, t1, t3 } = setupTabs();
    t1.focus();

    const right = makeEvent(container, 'ArrowRight');
    handleRovingKeys(right.event, '[role="tab"]', { activate: true });
    expect(right.preventDefault).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(t3);
    expect(t3.click).toHaveBeenCalledTimes(1);

    const wrap = makeEvent(container, 'ArrowRight');
    handleRovingKeys(wrap.event, '[role="tab"]', { activate: false });
    expect(document.activeElement).toBe(t1);
    expect(t1.click).not.toHaveBeenCalled();

    const end = makeEvent(container, 'End');
    handleRovingKeys(end.event, '[role="tab"]');
    expect(document.activeElement).toBe(t3);

    const home = makeEvent(container, 'Home');
    handleRovingKeys(home.event, '[role="tab"]');
    expect(document.activeElement).toBe(t1);
  });

  it('supports vertical arrow navigation and ignores unrelated keys', () => {
    const { container, t1, t3 } = setupTabs();
    t1.focus();

    const other = makeEvent(container, 'Enter');
    handleRovingKeys(other.event, '[role="tab"]', { vertical: true });
    expect(other.preventDefault).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(t1);

    const up = makeEvent(container, 'ArrowUp');
    handleRovingKeys(up.event, '[role="tab"]', { vertical: true });
    expect(up.preventDefault).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(t3);

    const down = makeEvent(container, 'ArrowDown');
    handleRovingKeys(down.event, '[role="tab"]', { vertical: true });
    expect(document.activeElement).toBe(t1);
  });
});
