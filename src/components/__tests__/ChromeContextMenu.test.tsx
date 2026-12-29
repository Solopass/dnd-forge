// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { ContextMenuProvider } from '../ContextMenuProvider';
import { GameLogCard } from '../GameLogCard';
import { RecButton } from '../app/RecButton';
import { MacroBar } from '../MacroBar';
import { ClassicPassivesTicker, CompactPassivesChips } from '../app/ClassicPassivesTicker';
import { defaultColumnLayout, getTickerFeeds } from '../../engine/column-layout';
import { computeCharacterSheet } from '../../engine/rules-math';
import { SEED_CHARACTER } from '../../state/seed';
import type { ColumnLayoutConfig } from '../../types/column-layout';
import type { AppSectionProps } from '../app/types';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('GameLogCard, RecButton, and MacroBar context menus', () => {
  it('copies summary and re-rolls from GameLogCard right-click menu', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const onReroll = vi.fn();

    render(
      <ContextMenuProvider>
        <GameLogCard
          card={{
            label: 'Longsword',
            mode: 'normal',
            total: 18,
            expression: '1d20+5',
            d20: { kept: [13], dropped: [] },
            notes: ['Versatile'],
          }}
          time="11:25"
          onReroll={onReroll}
        />
      </ContextMenuProvider>
    );

    const card = document.querySelector('.game-log-card')!;
    fireEvent.contextMenu(card, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy roll summary' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Longsword: 18'));

    fireEvent.contextMenu(card, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Re-roll (1d20+5)' }));
    expect(onReroll).toHaveBeenCalledWith('Longsword', '1d20+5');
  });

  it('offers start/replay and end/replay actions on RecButton right-click', () => {
    const onStart = vi.fn();
    const onEnd = vi.fn();
    const onOpenReplay = vi.fn();

    const { rerender } = render(
      <ContextMenuProvider>
        <RecButton session={null} onStart={onStart} onEnd={onEnd} onOpenReplay={onOpenReplay} />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Start session' }), { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open Session Replay…' }));
    expect(onOpenReplay).toHaveBeenCalledTimes(1);

    rerender(
      <ContextMenuProvider>
        <RecButton
          session={{ id: 's-1', campaignId: 'c-1', number: 1, title: 'Session 1', startedAt: Date.now() - 5000 }}
          onStart={onStart}
          onEnd={onEnd}
          onOpenReplay={onOpenReplay}
        />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(document.querySelector('.rec-group')!, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'End session' }));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('rolls and deletes a macro from MacroBar right-click menu', () => {
    const onRoll = vi.fn();
    const onRemove = vi.fn();

    render(
      <ContextMenuProvider>
        <MacroBar
          macros={[{ id: 'm-1', label: 'Sneak Attack', expr: '3d6' }]}
          onRoll={onRoll}
          onAdd={() => ({ ok: true })}
          onRemove={onRemove}
        />
      </ContextMenuProvider>
    );

    const chip = document.querySelector('.macro-bar__chip')!;
    fireEvent.contextMenu(chip, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Roll (3d6)' }));
    expect(onRoll).toHaveBeenCalledWith('Sneak Attack', '3d6');

    fireEvent.contextMenu(chip, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete macro' }));
    expect(onRemove).toHaveBeenCalledWith('m-1');
  });
});

function makeStoreStub(): AppSectionProps['store'] {
  return {
    rawChar: SEED_CHARACTER,
    resolvedSheet: computeCharacterSheet(SEED_CHARACTER),
    encounter: { initiativeRolled: false, round: 1, activeTurnIndex: 0, combatants: [], activeEffects: [] },
    consoleLines: [],
    rollCheck: vi.fn(),
  } as unknown as AppSectionProps['store'];
}

function TickerTestHarness({
  mode,
  initialConfig = defaultColumnLayout('classic'),
  onStartCustomize = vi.fn(),
  onOpenSettings = vi.fn(),
}: {
  mode: 'ticker' | 'bar' | 'compact';
  initialConfig?: ColumnLayoutConfig;
  onStartCustomize?: () => void;
  onOpenSettings?: (section?: string) => void;
}) {
  const [config, setConfig] = useState<ColumnLayoutConfig>(initialConfig);
  const store = makeStoreStub();
  const ui = {
    columns: {
      kind: 'classic' as const,
      config,
      canCustomize: true,
      start: onStartCustomize,
      updateSaved: (fn: (c: ColumnLayoutConfig) => ColumnLayoutConfig) => setConfig((prev) => fn(prev)),
    },
    openSettings: onOpenSettings,
  } as unknown as AppSectionProps['ui'];

  return (
    <ContextMenuProvider>
      {mode === 'compact' ? (
        <CompactPassivesChips store={store} ui={ui} />
      ) : (
        <ClassicPassivesTicker store={store} ui={ui} variant={mode} />
      )}
      <output data-testid="ticker-state">{`${config.passivesBar}|${config.tickerSpeed}|${getTickerFeeds(config).join(',')}`}</output>
    </ContextMenuProvider>
  );
}

describe('Ticker and passives strip context menus', () => {
  it('toggles multiple feeds live, guards the last active feed, and updates speed/pause/style', () => {
    const onStartCustomize = vi.fn();
    const onOpenSettings = vi.fn();
    render(
      <TickerTestHarness
        mode="ticker"
        initialConfig={{
          ...defaultColumnLayout('classic'),
          tickerFeeds: ['passives'],
          tickerSpeed: 'normal',
          passivesBar: 'ticker',
        }}
        onStartCustomize={onStartCustomize}
        onOpenSettings={onOpenSettings}
      />
    );

    const ticker = screen.getByRole('region', { name: 'Character ticker' });
    fireEvent.contextMenu(ticker, { clientX: 20, clientY: 20 });
    expect(screen.getByRole('menu', { name: 'Ticker settings' })).toBeTruthy();

    // Clicking the sole active feed must keep it active (minActive: 1).
    const passivesPill = screen.getByRole('menuitem', { name: 'Passives' });
    expect(passivesPill.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(passivesPill);
    expect(passivesPill.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('ticker-state').textContent).toBe('ticker|normal|passives');

    // Toggle two new feeds in the same open menu without losing the first.
    const goldPill = screen.getByRole('menuitem', { name: 'Gold' });
    const hpPill = screen.getByRole('menuitem', { name: 'HP' });
    fireEvent.click(goldPill);
    fireEvent.click(hpPill);
    expect(goldPill.getAttribute('aria-pressed')).toBe('true');
    expect(hpPill.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('ticker-state').textContent).toBe('ticker|normal|passives,currency,hp');

    // Speed closes on select and persists.
    fireEvent.click(screen.getByRole('menuitem', { name: 'Fast' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByTestId('ticker-state').textContent).toBe('ticker|fast|passives,currency,hp');

    // Pause/resume and More links.
    fireEvent.contextMenu(ticker, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pause ticker' }));
    expect(ticker.classList.contains('beyond-ticker--paused')).toBe(true);

    fireEvent.contextMenu(ticker, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Customize layout…' }));
    expect(onStartCustomize).toHaveBeenCalledTimes(1);

    fireEvent.contextMenu(ticker, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Interface layout settings…' }));
    expect(onOpenSettings).toHaveBeenCalledWith('layout');
  });

  it('hides ticker-only controls on the static bar variant', () => {
    render(
      <TickerTestHarness
        mode="bar"
        initialConfig={{ ...defaultColumnLayout('classic'), passivesBar: 'bar' }}
      />
    );

    const bar = screen.getByRole('region', { name: 'Passives and proficient skills' });
    fireEvent.contextMenu(bar, { clientX: 20, clientY: 20 });
    expect(screen.getByRole('menu', { name: 'Passives bar settings' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Pause ticker' })).toBeNull();
    expect(screen.queryByText('Show in ticker')).toBeNull();
    expect(screen.queryByText('Scroll speed')).toBeNull();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Ticker' }));
    expect(screen.getByTestId('ticker-state').textContent?.startsWith('ticker|')).toBe(true);
  });

  it('opens Passives strip settings on right-click and Shift+F10 for CompactPassivesChips', () => {
    render(
      <TickerTestHarness
        mode="compact"
        initialConfig={{ ...defaultColumnLayout('classic'), passivesBar: 'compact' }}
      />
    );

    const compact = document.querySelector('.beyond-compact-passives')!;
    fireEvent.keyDown(compact, { key: 'F10', shiftKey: true });
    expect(screen.getByRole('menu', { name: 'Passives strip settings' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    fireEvent.contextMenu(compact, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bar' }));
    expect(screen.getByTestId('ticker-state').textContent?.startsWith('bar|')).toBe(true);
  });
});
