// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ToolsPopover } from '../ToolsPopover';

function mount() {
  return render(
    <ToolsPopover label="Map tools">
      <select aria-label="Template">
        <option value="">None</option>
        <option value="a">A</option>
      </select>
      <button type="button">Fog All</button>
      <button type="button">Vision</button>
    </ToolsPopover>
  );
}

describe('ToolsPopover (Map tools menu)', () => {
  afterEach(cleanup);

  it('is closed until the button is pressed and reports aria-expanded', () => {
    mount();
    const button = screen.getByRole('button', { name: /Map tools/ });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Fog All' })).toBeNull();
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Fog All' })).toBeTruthy();
  });

  it('ArrowDown on the button opens it on the first control; arrows then move between controls', () => {
    mount();
    const button = screen.getByRole('button', { name: /Map tools/ });
    button.focus();
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Template' }));
    const fog = screen.getByRole('button', { name: 'Fog All' });
    fog.focus();
    fireEvent.keyDown(fog, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Vision' }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Template' }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'End' });
    // a select keeps its own arrow and End keys: focus stays on it
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Template' }));
  });

  it('ArrowUp on the button opens it on the last control', () => {
    mount();
    const button = screen.getByRole('button', { name: /Map tools/ });
    button.focus();
    fireEvent.keyDown(button, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Vision' }));
  });

  it('Escape closes it, returns focus to the button and is not seen by an outer handler', () => {
    mount();
    const button = screen.getByRole('button', { name: /Map tools/ });
    fireEvent.click(button);
    screen.getByRole('button', { name: 'Fog All' }).focus();
    const outer: boolean[] = [];
    const onKey = (e: KeyboardEvent) => outer.push(e.defaultPrevented);
    document.addEventListener('keydown', onKey);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
    document.removeEventListener('keydown', onKey);
    expect(screen.queryByRole('button', { name: 'Fog All' })).toBeNull();
    expect(document.activeElement).toBe(button);
    // the popover's own listener ran first and marked the event handled, so a dialog around it stays open
    expect(outer).toEqual([true]);
  });

  it('a press outside closes it', () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: /Map tools/ }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('button', { name: 'Fog All' })).toBeNull();
  });

  it('flips left-aligned when right-aligned would clip off the left edge of the viewport', () => {
    mount();
    const button = screen.getByRole('button', { name: /Map tools/ });
    const origRect = HTMLElement.prototype.getBoundingClientRect;
    const origWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 });
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this === button) {
        return { left: 20, right: 120, top: 40, bottom: 72, width: 100, height: 32, x: 20, y: 40, toJSON: () => {} };
      }
      if (this.classList.contains('tools-popover__panel')) {
        return { left: -220, right: 120, top: 76, bottom: 276, width: 340, height: 200, x: -220, y: 76, toJSON: () => {} };
      }
      return origRect.call(this);
    };

    try {
      fireEvent.click(button);
      const panel = screen.getByRole('group', { name: 'Map tools' });
      expect(panel.style.left).toBe('0px');
      expect(panel.style.right).toBe('auto');
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origRect;
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origWidth });
    }
  });
});
