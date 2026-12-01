// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EncounterBuilderModal } from '../EncounterBuilderModal';
import { installDialogPolyfill } from './dialogPolyfill';

installDialogPolyfill();

function renderBuilder(partyLevels: number[]) {
  render(
    <EncounterBuilderModal isOpen onClose={() => {}} partyLevels={partyLevels} onSpawnMonsters={() => {}} onCreateCustomMonster={() => {}} />
  );
}

describe('Encounter generator row', () => {
  afterEach(cleanup);

  it('Generate stages a monster group that rates as the chosen difficulty, and Reroll changes it', () => {
    renderBuilder([5, 5, 5, 5]);
    fireEvent.change(screen.getByLabelText('Generator difficulty'), { target: { value: 'hard' } });
    expect(screen.queryByRole('button', { name: 'Reroll' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    const note = screen.getByRole('status');
    expect(note.textContent).toMatch(/^Hard: /);
    const staged = screen.getAllByTitle('Click to remove one').map((c) => c.textContent);
    expect(staged.length).toBeGreaterThan(0);
    // the staged badge in the toolbar uses the same rating
    expect(screen.getByText(/adj XP/).closest('.badge')?.textContent).toContain('(Hard)');

    const seen = new Set<string>([note.textContent ?? '']);
    for (let i = 0; i < 6; i++) {
      fireEvent.click(screen.getByRole('button', { name: 'Reroll' }));
      seen.add(screen.getByRole('status').textContent ?? '');
      expect(screen.getByRole('status').textContent).toMatch(/^Hard: /);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it('shows the reason when nothing matches the filter, and keeps what was staged', () => {
    renderBuilder([5, 5, 5, 5]);
    fireEvent.change(screen.getByLabelText('Generator filter'), { target: { value: 'zzzxqv' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect(screen.getByRole('status').textContent).toContain('zzzxqv');
    expect(screen.queryAllByTitle('Click to remove one')).toHaveLength(0);
  });
});
