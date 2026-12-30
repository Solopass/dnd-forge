// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClassicPassivesTicker } from '../app/ClassicPassivesTicker';
import { ContextMenuProvider } from '../ContextMenuProvider';
import { defaultColumnLayout } from '../../engine/column-layout';
import type { AppSectionProps } from '../app/types';

afterEach(cleanup);

function makeProps(adjustResourcePool = vi.fn()) {
  const cfg = {
    ...defaultColumnLayout('classic'),
    passivesBar: 'ticker' as const,
    tickerFeeds: ['resources', 'spellSlots'] as const,
  };
  const store = {
    resolvedSheet: {
      passivePerception: 12,
      passiveInvestigation: 11,
      passiveInsight: 10,
      ac: { final: 15 },
      initiative: { final: 2 },
      speed: { final: 30 },
      proficiencyBonus: { final: 2 },
      exhaustion: 0,
      ruleset: '2014',
      totalLevel: 3,
      attunementCount: 0,
      senses: { darkvision: 0, blindsight: 0, tremorsense: 0, truesight: 0 },
      breakdowns: {},
      skills: {},
      resources: [
        { id: 'ki_points', name: 'Ki', current: 2, max: 3, recovery: 'short_rest' },
        { id: 'spell_slot_1', name: '1st Level Spell Slots', current: 0, max: 2, recovery: 'long_rest' },
      ],
    },
    rawChar: {
      id: 'pc-1',
      conditions: [],
      exhaustion: 0,
      items: [],
      currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      xp: 0,
    },
    encounter: { initiativeRolled: false, round: 1, activeTurnIndex: 0, combatants: [], activeEffects: [] },
    consoleLines: [],
    adjustResourcePool,
  } as unknown as AppSectionProps['store'];

  const ui = {
    columns: {
      config: cfg,
      canCustomize: false,
      start: vi.fn(),
      updateSaved: vi.fn(),
    },
  } as unknown as AppSectionProps['ui'];

  return { store, ui, adjustResourcePool };
}

describe('ClassicPassivesTicker actionable resource & spell slot chips', () => {
  it('spends 1 on left-click, restores 1 on right-click, and advertises restore when at 0', () => {
    const { store, ui, adjustResourcePool } = makeProps();
    render(
      <ContextMenuProvider>
        <ClassicPassivesTicker store={store} ui={ui} variant="ticker" />
      </ContextMenuProvider>
    );

    const kiBtn = screen.getByRole('button', { name: 'Spend 1 Ki (2 of 3 remaining)' });
    fireEvent.click(kiBtn);
    expect(adjustResourcePool).toHaveBeenLastCalledWith('ki_points', -1);

    fireEvent.contextMenu(kiBtn);
    expect(adjustResourcePool).toHaveBeenLastCalledWith('ki_points', 1);

    const slotBtn = screen.getByRole('button', { name: 'Restore 1 1st Level slot (0 of 2 remaining)' });
    fireEvent.click(slotBtn);
    expect(adjustResourcePool).toHaveBeenLastCalledWith('spell_slot_1', 1);
  });

  it('opens Ticker settings menu when clicking the gear button on the right of the ticker', () => {
    const { store, ui } = makeProps();
    render(
      <ContextMenuProvider>
        <ClassicPassivesTicker store={store} ui={ui} variant="ticker" />
      </ContextMenuProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ticker settings' }));
    expect(screen.getByRole('menu', { name: 'Ticker settings' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Bar' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Ticker' })).toBeTruthy();
  });
});
