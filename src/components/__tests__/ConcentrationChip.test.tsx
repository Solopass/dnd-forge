// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ConcentrationChip } from '../ConcentrationChip';

afterEach(cleanup);

describe('ConcentrationChip', () => {
  it('draws nothing when not concentrating', () => {
    const { container } = render(<ConcentrationChip concentration={null} onDrop={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('names the spell and drops it', () => {
    const onDrop = vi.fn();
    render(<ConcentrationChip concentration={{ spellName: 'Bless', targetNames: ['Pip'] }} onDrop={onDrop} />);
    const chip = screen.getByRole('status');
    expect(chip.textContent).toContain('Concentrating:');
    expect(chip.textContent).toContain('Bless');
    expect(chip.getAttribute('title')).toBe('Concentrating on Bless on Pip');
    fireEvent.click(screen.getByRole('button', { name: 'Drop concentration on Bless' }));
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it('a hand-set condition shows without a drop button', () => {
    render(<ConcentrationChip concentration={{ spellName: null, targetNames: [] }} onDrop={() => {}} />);
    expect(screen.getByRole('status').textContent).toContain('a spell');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
