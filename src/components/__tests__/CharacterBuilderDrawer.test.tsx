// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { CharacterBuilderDrawer } from '../CharacterBuilderDrawer';
import { installDialogPolyfill } from './dialogPolyfill';
import type { RawCharacterState } from '../../types/character';

installDialogPolyfill();
afterEach(cleanup);

function makeChar(overrides: Partial<RawCharacterState> = {}): RawCharacterState {
  return {
    id: 'pc-1',
    name: 'Test Hero',
    species: 'Human',
    ruleset: '2014',
    classes: [{ className: 'Fighter', level: 1, hitDie: 10, casterProgression: 'none' }],
    baseAbilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
    bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
    saveProficiencies: ['str', 'con'],
    skillProficiencies: {},
    hp: { current: 12, max: 12, temp: 0 },
    resources: [],
    items: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    notes: '',
    ...overrides,
  } as RawCharacterState;
}

function Harness({ initial, onLog }: { initial: RawCharacterState; onLog: ReturnType<typeof vi.fn> }) {
  const [char, setChar] = useState(initial);
  return (
    <CharacterBuilderDrawer
      isOpen={true}
      character={char}
      canDelete={false}
      onClose={vi.fn()}
      onUpdateCharacter={(updater) => setChar((prev) => updater(prev))}
      onApplySubclassGrants={vi.fn(() => 0)}
      onOpenLevelUp={vi.fn()}
      onDuplicateCharacter={vi.fn(async () => undefined)}
      onDeleteCharacter={vi.fn(async () => undefined)}
      onLog={onLog}
    />
  );
}

describe('CharacterBuilderDrawer', () => {
  it('disables -1 on a level-1 single-class character and does not log', () => {
    const onLog = vi.fn();
    render(<Harness initial={makeChar()} onLog={onLog} />);
    const minus = screen.getByRole('button', { name: '-1' }) as HTMLButtonElement;
    expect(minus.disabled).toBe(true);
    fireEvent.click(minus);
    expect(onLog).not.toHaveBeenCalled();
  });

  it('levels up a class, multiclasses, and enables removing a class when >1 total level', () => {
    const onLog = vi.fn();
    render(<Harness initial={makeChar()} onLog={onLog} />);

    fireEvent.click(screen.getByRole('button', { name: '+1 Level' }));
    expect(onLog).toHaveBeenCalledWith('Adjusted Fighter level by +1.');
    const minusAfter = screen.getByRole('button', { name: '-1' }) as HTMLButtonElement;
    expect(minusAfter.disabled).toBe(false);

    fireEvent.change(screen.getByLabelText('Select class to add'), { target: { value: 'Wizard' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add / Level Class' }));
    expect(onLog).toHaveBeenCalledWith('Added Wizard level.');
    expect(screen.getAllByRole('button', { name: '-1' })).toHaveLength(2);
  });

  it('cycles skill proficiency ranks None -> Half -> Prof -> Expertise -> None', () => {
    const onLog = vi.fn();
    render(<Harness initial={makeChar()} onLog={onLog} />);
    const btn = screen.getByRole('button', { name: /athletics/i });
    expect(btn.textContent).toContain('○');
    fireEvent.click(btn);
    expect(btn.textContent).toContain('◐');
    fireEvent.click(btn);
    expect(btn.textContent).toContain('●');
    fireEvent.click(btn);
    expect(btn.textContent).toContain('★★');
    fireEvent.click(btn);
    expect(btn.textContent).toContain('○');
  });
});
