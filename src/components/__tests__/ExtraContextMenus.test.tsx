// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { copyToClipboard } from '../ContextMenu';
import { ContextMenuProvider, useContextMenu } from '../ContextMenuProvider';
import { TableToolsPanel } from '../TableToolsPanel';
import { ConditionsBlock } from '../sheet/ConditionsBlock';
import { CompanionsPanel } from '../CompanionsPanel';
import { useColumnLayout } from '../app/useColumnLayout';
import { getTickerFeeds, setTickerSpeed, toggleTickerFeed } from '../../engine/column-layout';
import { computeCharacterSheet } from '../../engine/rules-math';
import { SEED_CHARACTER } from '../../state/seed';
import type { Companion } from '../../types/character';
import type { DeckEntry } from '../../engine/table-tools';

const ORIGINAL_CLIPBOARD = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  if (ORIGINAL_CLIPBOARD) {
    Object.defineProperty(navigator, 'clipboard', ORIGINAL_CLIPBOARD);
  } else {
    delete (navigator as { clipboard?: unknown }).clipboard;
  }
  vi.restoreAllMocks();
});

function MinActiveHarness({ onToggle }: { onToggle: (k: string) => void }) {
  const menu = useContextMenu();
  return (
    <button
      type="button"
      data-testid="min-active-trigger"
      onContextMenu={(e) =>
        menu.openFromEvent(e, 'Feed menu', [
          {
            key: 'feeds',
            label: 'Feeds',
            minActive: 1,
            pills: [
              { key: 'a', label: 'Alpha', active: true, onSelect: () => onToggle('a') },
              { key: 'b', label: 'Beta', active: false, onSelect: () => onToggle('b') },
            ],
          },
        ])
      }
    >
      Trigger
    </button>
  );
}

describe('copyToClipboard', () => {
  it('swallows synchronous throws and rejected clipboard promises', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(() => {
          throw new Error('blocked');
        }),
      },
    });
    expect(() => copyToClipboard('sync-throw')).not.toThrow();

    const rejected = vi.fn().mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: rejected },
    });
    expect(() => copyToClipboard('async-reject')).not.toThrow();
    await Promise.resolve();
    expect(rejected).toHaveBeenCalledWith('async-reject');
  });
});

describe('ContextMenu minActive guard', () => {
  it('blocks unchecking the last active pill but allows toggling once 2+ are active', () => {
    const onToggle = vi.fn();
    render(
      <ContextMenuProvider>
        <MinActiveHarness onToggle={onToggle} />
      </ContextMenuProvider>
    );

    fireEvent.contextMenu(screen.getByTestId('min-active-trigger'), { clientX: 20, clientY: 20 });
    const alpha = screen.getByRole('menuitem', { name: 'Alpha' });
    const beta = screen.getByRole('menuitem', { name: 'Beta' });

    // Alpha is the sole active pill -> stays pressed.
    fireEvent.click(alpha);
    expect(alpha.getAttribute('aria-pressed')).toBe('true');

    // Enable Beta -> now both active -> Alpha can turn off.
    fireEvent.click(beta);
    expect(beta.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(alpha);
    expect(alpha.getAttribute('aria-pressed')).toBe('false');
    expect(beta.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('useColumnLayout updateSaved', () => {
  it('preserves consecutive updates called in the same tick', () => {
    const { result } = renderHook(() =>
      useColumnLayout({ kind: 'classic', active: true, appendLog: vi.fn() })
    );

    const before = getTickerFeeds(result.current.saved.classic);
    expect(before.includes('currency')).toBe(false);

    act(() => {
      result.current.updateSaved((c) => toggleTickerFeed(c, 'currency'));
      result.current.updateSaved((c) => setTickerSpeed(c, 'fast'));
    });

    expect(getTickerFeeds(result.current.saved.classic)).toContain('currency');
    expect(result.current.saved.classic.tickerSpeed).toBe('fast');
  });
});

describe('TableToolsPanel deck context menu', () => {
  it('opens deck actions even when no roll table is selected', () => {
    const onDraw = vi.fn();
    const onShuffle = vi.fn();
    const onReshuffle = vi.fn();
    const deckEntry: DeckEntry = {
      key: 'deck-1',
      source: 'homebrew',
      editable: true,
      deck: {
        id: 'd1',
        name: 'Deck of Cards',
        cards: [
          { id: 'c1', name: 'Ace of Spades' },
          { id: 'c2', name: 'Two of Clubs' },
        ],
      },
    };

    render(
      <ContextMenuProvider>
        <TableToolsPanel
          rollTables={[]}
          decks={[deckEntry]}
          deckStates={{ 'deck-1': { draw: ['c1', 'c2'], discard: [] } }}
          isHost
          canChooseVisibility
          dmRollsHidden={false}
          players={[]}
          onRollTable={vi.fn()}
          onSaveTable={async () => ({ ok: true })}
          onDeleteTable={async () => ({ ok: true })}
          onDraw={onDraw}
          onShuffle={onShuffle}
          onReshuffleDiscards={onReshuffle}
          onDeal={vi.fn()}
          onSaveDeck={async () => ({ ok: true })}
          onDeleteDeck={async () => ({ ok: true })}
        />
      </ContextMenuProvider>
    );

    const section = screen.getByRole('region', { name: 'Roll tables' });
    fireEvent.contextMenu(section, { clientX: 20, clientY: 20 });
    expect(screen.queryByRole('menuitem', { name: 'Roll table' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Draw card' }));
    expect(onDraw).toHaveBeenCalledWith('deck-1', undefined);

    fireEvent.contextMenu(section, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Shuffle deck' }));
    expect(onShuffle).toHaveBeenCalledWith('deck-1');

    fireEvent.contextMenu(section, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reshuffle discards' }));
    expect(onReshuffle).toHaveBeenCalledWith('deck-1');
  });
});

describe('ConditionsBlock and CompanionsPanel context menus', () => {
  it('toggles condition pills live and clears all active conditions', () => {
    const onToggleCondition = vi.fn();
    const sheet = computeCharacterSheet({
      ...SEED_CHARACTER,
      conditions: ['prone', 'poisoned'],
    });

    render(
      <ContextMenuProvider>
        <ConditionsBlock
          sheet={sheet}
          onToggleCondition={onToggleCondition}
          onToggleDefense={vi.fn()}
          onEnterWildShape={vi.fn()}
          onRevertWildShape={vi.fn()}
        />
      </ContextMenuProvider>
    );

    const block = document.querySelector('.vitals-cond-block')!;
    fireEvent.contextMenu(block, { clientX: 20, clientY: 20 });

    const prone = screen.getByRole('menuitem', { name: 'Prone' });
    const blinded = screen.getByRole('menuitem', { name: 'Blinded' });
    expect(prone.getAttribute('aria-pressed')).toBe('true');
    expect(blinded.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(blinded);
    expect(blinded.getAttribute('aria-pressed')).toBe('true');
    expect(onToggleCondition).toHaveBeenCalledWith('blinded');

    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear all (2)' }));
    expect(onToggleCondition).toHaveBeenCalledWith('prone');
    expect(onToggleCondition).toHaveBeenCalledWith('poisoned');
  });

  it('adjusts HP, copies name, and removes a companion from right-click menu', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const onAdjustHp = vi.fn();
    const onRemove = vi.fn();
    const companion: Companion = {
      id: 'comp-1',
      kind: 'familiar',
      node: {
        id: 'node-1',
        name: 'Archimedes',
        kind: 'npc',
        hp: { current: 1, max: 1, temp: 0 },
        ac: 11,
        initiative: 0,
        dexModifier: 1,
        conditions: [],
        turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
      },
    };

    render(
      <ContextMenuProvider>
        <CompanionsPanel
          companions={[companion]}
          monsters={[]}
          inEncounterIds={new Set()}
          onAdd={vi.fn()}
          onRemove={onRemove}
          onAdjustHp={onAdjustHp}
          onAddToEncounter={vi.fn()}
          onTriggerActivity={vi.fn()}
        />
      </ContextMenuProvider>
    );

    const card = screen.getByTestId('companion-comp-1');
    fireEvent.contextMenu(card, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy name' }));
    expect(writeText).toHaveBeenCalledWith('Archimedes');

    fireEvent.contextMenu(card, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: '-1' }));
    expect(onAdjustHp).toHaveBeenCalledWith('comp-1', -1);

    fireEvent.contextMenu(card, { clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('menuitem', { name: /Remove companion/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
    expect(onRemove).toHaveBeenCalledWith('comp-1');
  });
});
