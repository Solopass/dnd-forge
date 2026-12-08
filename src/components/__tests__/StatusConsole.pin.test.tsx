// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StatusConsole } from '../SummonCombatDrawer';
import type { ConsoleLine } from '../../state/useSheetStore';
import type { RollCard } from '../../engine/game-log';

afterEach(cleanup);

const card = (label: string, total: number): RollCard => ({ label, total, mode: 'normal' }) as RollCard;
const roll = (id: string, label: string, total: number, extra: Partial<ConsoleLine> = {}): ConsoleLine => ({
  id,
  timestamp: '10:00:00',
  text: `${label}: ${total}`,
  tone: 'roll',
  kind: 'roll',
  card: card(label, total),
  ...extra,
});
const system = (id: string, text: string): ConsoleLine => ({ id, timestamp: '10:00:01', text, tone: 'info', kind: 'system' });

function mount(lines: ConsoleLine[], filter: 'all' | 'chat' | 'system' = 'all') {
  const props = {
    consoleSize: 'normal' as const,
    onCycleConsoleSize: () => {},
    onClearLog: () => {},
    onRollExpression: () => {},
    role: 'idle' as const,
    onFilterChange: () => {},
    onSendChat: () => true,
    onSendWhisper: () => true,
    dmRollsHidden: false,
    onToggleDmRolls: () => {},
    canLoadOlder: false,
    onLoadOlder: async () => {},
  };
  const view = render(<StatusConsole {...props} lines={lines} filter={filter} />);
  return { view, rerender: (next: ConsoleLine[]) => view.rerender(<StatusConsole {...props} lines={next} filter={filter} />) };
}

const pin = () => screen.queryByRole('group', { name: 'Last roll' });

describe('status console: pinned last roll', () => {
  it('shows nothing until there is a roll', () => {
    mount([system('s1', 'Loaded.')]);
    expect(pin()).toBeNull();
  });

  it('pins your newest roll, skipping newer system lines and rolls from other players', () => {
    mount([
      system('s2', 'Toggled condition.'),
      roll('r3', 'Goblin Bite', 9, { remote: true, senderName: 'DM' }),
      roll('r2', 'Longsword', 17),
      roll('r1', 'Perception', 12),
    ]);
    const p = pin()!;
    expect(within(p).getByText('Longsword')).toBeTruthy();
    expect(within(p).getByText('17')).toBeTruthy();
    expect(within(p).queryByText('Goblin Bite')).toBeNull();
  });

  it('stays when the log is filtered to system lines', () => {
    mount([system('s2', 'Toggled condition.'), roll('r1', 'Perception', 12)], 'system');
    expect(within(pin()!).getByText('Perception')).toBeTruthy();
  });

  it('can be hidden, and comes back with the next roll', () => {
    const lines = [roll('r1', 'Perception', 12)];
    const { rerender } = mount(lines);
    fireEvent.click(screen.getByRole('button', { name: 'Hide last roll' }));
    expect(pin()).toBeNull();
    rerender([system('s2', 'Toggled condition.'), ...lines]);
    expect(pin()).toBeNull();
    rerender([roll('r2', 'Stealth', 20), ...lines]);
    expect(within(pin()!).getByText('Stealth')).toBeTruthy();
  });
});
