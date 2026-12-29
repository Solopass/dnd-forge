// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ContextMenuProvider } from '../ContextMenuProvider';
import { GameLogCard } from '../GameLogCard';
import { RecButton } from '../app/RecButton';
import { MacroBar } from '../MacroBar';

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
