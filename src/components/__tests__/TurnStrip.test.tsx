// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TurnStrip } from '../TurnStrip';
import type { TurnStripModel } from '../../engine/turn-strip';

afterEach(cleanup);

const base: TurnStripModel = {
  mode: 'mine',
  activeId: 'pc1',
  activeName: 'Brenna',
  round: 2,
  turnKey: '2:0:pc1',
  upNext: false,
  economy: { action: true, bonusAction: false, reaction: false },
  speedFeet: 30,
  dashed: false,
  endTurn: 'turn_done',
  playerEndedTurn: false,
};

describe('TurnStrip', () => {
  it('draws nothing without a model', () => {
    const { container } = render(<TurnStrip model={null} onEndMyTurn={() => {}} onNextTurn={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('on your turn: pips, speed, and End turn tells the DM once, then waits', () => {
    const onEnd = vi.fn();
    const onNext = vi.fn();
    const { rerender } = render(<TurnStrip model={base} onEndMyTurn={onEnd} onNextTurn={onNext} />);
    expect(screen.getByRole('status').textContent).toContain('Your turn');
    expect(screen.getByLabelText('Action used')).toBeTruthy();
    expect(screen.getByLabelText('Bonus available')).toBeTruthy();
    expect(screen.getByText('Speed 30 ft')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'End turn' }));
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onNext).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'End turn' })).toBeNull();
    expect(screen.getByText('Turn ended, waiting for the DM')).toBeTruthy();
    // the next time it is this player's turn the button is back
    rerender(<TurnStrip model={{ ...base, round: 3, turnKey: '3:0:pc1' }} onEndMyTurn={onEnd} onNextTurn={onNext} />);
    expect(screen.getByRole('button', { name: 'End turn' })).toBeTruthy();
  });

  it('with no table, End turn advances the turn', () => {
    const onEnd = vi.fn();
    const onNext = vi.fn();
    render(<TurnStrip model={{ ...base, endTurn: 'next_turn', dashed: true, speedFeet: 60 }} onEndMyTurn={onEnd} onNextTurn={onNext} />);
    expect(screen.getByText('Speed 60 ft (Dashed)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'End turn' }));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('on someone else\'s turn: a quiet line, "You\'re next", no button', () => {
    render(
      <TurnStrip
        model={{ ...base, mode: 'other', activeName: 'Goblin', economy: null, speedFeet: null, endTurn: null, upNext: true }}
        onEndMyTurn={() => {}}
        onNextTurn={() => {}}
      />
    );
    expect(screen.getByRole('status').textContent).toContain("Goblin's turn");
    expect(screen.getByText("You're next")).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('for the DM: Next Turn, and the note that the player ended their turn', () => {
    const onNext = vi.fn();
    render(
      <TurnStrip model={{ ...base, mode: 'dm', endTurn: 'next_turn', playerEndedTurn: true }} onEndMyTurn={() => {}} onNextTurn={onNext} />
    );
    expect(screen.getByText('Brenna ended their turn')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next Turn' }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});
