// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RiderSpendButtons, RiderToggleButtons } from '../RiderButtons';
import { classButtonsFor } from '../../engine/class-buttons';
import { createBlankCharacter } from '../../engine/rules-math';

afterEach(cleanup);

function barbPaladin() {
  const c = createBlankCharacter('pc-1', 'Test');
  c.classes = [
    { className: 'Barbarian', level: 9, hitDie: 12, casterProgression: 'none' },
    { className: 'Paladin', level: 5, hitDie: 10, casterProgression: 'half' },
  ];
  return c;
}

describe('RiderToggleButtons', () => {
  it('shows the scaled value, marks a toggle that is on and reports the id', () => {
    const onToggle = vi.fn();
    const { riders } = classButtonsFor(barbPaladin());
    render(<RiderToggleButtons riders={riders} activeBuffs={{ rage: true }} activeRiders={{}} onToggle={onToggle} />);
    const rage = screen.getByRole('button', { name: 'Rage +3' });
    expect(rage.className).toContain('active');
    fireEvent.click(rage);
    expect(onToggle).toHaveBeenCalledWith('rage');
    expect(screen.queryByRole('button', { name: /Smite/ })).toBeNull();
  });
});

describe('RiderSpendButtons', () => {
  it('offers only slot levels that are left, shows the dice and spends the chosen level', () => {
    const onSpend = vi.fn();
    const { riders } = classButtonsFor(barbPaladin());
    render(<RiderSpendButtons riders={riders} slotsLeft={(l) => (l === 2 || l === 3 ? 1 : 0)} onSpend={onSpend} selectClassName="forge-input" />);
    expect(screen.getByRole('button', { name: 'Smite L2 (3d8)' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Divine Smite slot level'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Smite L3 (4d8)' }));
    expect(onSpend).toHaveBeenCalledWith('divine-smite', 3);
  });

  it('shows nothing when no slot is left', () => {
    const { riders } = classButtonsFor(barbPaladin());
    const { container } = render(<RiderSpendButtons riders={riders} slotsLeft={() => 0} onSpend={() => undefined} selectClassName="forge-input" />);
    expect(container.textContent).toBe('');
  });
});
