// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BreakdownList, BreakdownTrigger } from '../sheet/StatBreakdown';
import type { StatBreakdown } from '../../types/breakdown';

const b: StatBreakdown = {
  label: 'STR',
  total: 21,
  note: 'Modifier +5',
  parts: [
    { kind: 'base', label: 'Base score', value: 12, applied: 12 },
    { kind: 'set', label: 'Belt of Hill Giant Strength', value: 21, applied: 9 },
    { kind: 'set', label: 'Gauntlets of Ogre Power', value: 19, applied: 0, ignored: 'A better one applies' },
  ],
};

describe('BreakdownList', () => {
  afterEach(cleanup);
  it('shows every part, greys out the ignored one and ends with the total', () => {
    render(<BreakdownList breakdown={b} />);
    expect(screen.getByText('sets 21')).toBeTruthy();
    const ignored = screen.getByText('Gauntlets of Ogre Power').closest('li')!;
    expect(ignored.className).toContain('bd-row--ignored');
    expect(screen.getByText('Total').parentElement!.textContent).toContain('21');
    expect(screen.getByText('Modifier +5')).toBeTruthy();
  });
});

describe('BreakdownTrigger', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const mount = () => render(<BreakdownTrigger breakdown={b} className="bd-pin">17</BreakdownTrigger>);

  it('hover shows a tooltip after a short delay and leaving hides it', () => {
    mount();
    const btn = screen.getByRole('button', { name: '17' });
    fireEvent.pointerEnter(btn);
    expect(screen.queryByRole('tooltip')).toBeNull();
    act(() => void vi.advanceTimersByTime(350));
    const tip = screen.getByRole('tooltip');
    expect(btn.getAttribute('aria-describedby')).toBe(tip.id);
    fireEvent.pointerLeave(btn.parentElement!);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('keyboard focus shows the tooltip and blur hides it', () => {
    mount();
    const btn = screen.getByRole('button', { name: '17' });
    act(() => btn.focus());
    expect(screen.getByRole('tooltip')).toBeTruthy();
    act(() => btn.blur());
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('a click pins it as a dialog; Esc closes it, keeps the dialog around it open and returns focus', () => {
    const outer = vi.fn();
    document.addEventListener('keydown', (e) => { if (!e.defaultPrevented && e.key === 'Escape') outer(); });
    mount();
    const btn = screen.getByRole('button', { name: '17' });
    fireEvent.click(btn);
    expect(screen.getByRole('dialog', { name: /STR/ })).toBeTruthy();
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void document.dispatchEvent(esc));
    expect(esc.defaultPrevented).toBe(true);
    expect(outer).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(btn);
  });

  it('Esc closes a hover card without taking focus from where you are typing', () => {
    render(<div><BreakdownTrigger breakdown={b}>17</BreakdownTrigger><input aria-label="typing" /></div>);
    const box = screen.getByRole('textbox', { name: 'typing' });
    act(() => box.focus());
    fireEvent.pointerEnter(screen.getByRole('button', { name: '17' }));
    act(() => void vi.advanceTimersByTime(350));
    expect(screen.getByRole('tooltip')).toBeTruthy();
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(document.activeElement).toBe(box);
  });

  it('a press outside closes a pinned card', () => {
    render(<div><BreakdownTrigger breakdown={b}>17</BreakdownTrigger><button type="button">elsewhere</button></div>);
    fireEvent.click(screen.getByRole('button', { name: '17' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opening a second card closes the first', () => {
    render(<div><BreakdownTrigger breakdown={b}>one</BreakdownTrigger><BreakdownTrigger breakdown={{ ...b, label: 'DEX' }}>two</BreakdownTrigger></div>);
    fireEvent.click(screen.getByRole('button', { name: 'one' }));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'two' }));
    fireEvent.click(screen.getByRole('button', { name: 'two' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog').getAttribute('aria-label')).toContain('DEX');
  });

  it('a rolling number keeps its click: a tap rolls and does not pin', () => {
    const roll = vi.fn();
    render(
      <BreakdownTrigger breakdown={b} pin={false}>
        <button type="button" onClick={roll}>+5</button>
      </BreakdownTrigger>
    );
    fireEvent.click(screen.getByRole('button', { name: '+5' }));
    expect(roll).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('several breakdowns share one card (a multiclass caster\'s DC per ability)', () => {
    render(<BreakdownTrigger inline as="span" breakdown={[{ ...b, label: 'Spell save DC (INT)' }, { ...b, label: 'Spell save DC (WIS)' }]}>13 WIS · 10 INT</BreakdownTrigger>);
    fireEvent.click(screen.getByText('13 WIS · 10 INT'));
    const card = screen.getByRole('dialog');
    expect(card.textContent).toContain('Spell save DC (INT)');
    expect(card.textContent).toContain('Spell save DC (WIS)');
    expect(card.parentElement!.className).toContain('bd-anchor--inline');
  });

  it('with no breakdown it renders the child and nothing else', () => {
    render(<BreakdownTrigger breakdown={undefined}>17</BreakdownTrigger>);
    fireEvent.click(screen.getByRole('button', { name: '17' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
