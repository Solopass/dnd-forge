// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { EncounterBuilderModal } from '../EncounterBuilderModal';
import { installDialogPolyfill } from './dialogPolyfill';
import type { CompendiumEntity } from '../../types/compendium';

installDialogPolyfill();

function mob(id: string, name: string, cr: string): CompendiumEntity {
  return {
    id,
    name,
    source: 'Homebrew',
    ruleset: 'homebrew',
    category: 'monster',
    monsterMeta: { ac: 12, hp: 10, dexModifier: 0, cr, size: 'medium' },
    activities: [],
    entries: [],
  } as CompendiumEntity;
}

describe('Encounter Builder staging (audit D4)', () => {
  afterEach(cleanup);

  it('staging twice on the same row stages the same monster twice and keeps the table where it is', () => {
    render(
      <EncounterBuilderModal
        isOpen
        onClose={() => {}}
        partyLevels={[3, 3]}
        compendiumMonsters={[mob('m-a', 'Alpha Beast', '1/4'), mob('m-b', 'Beta Beast', '0.5')]}
        onSpawnMonsters={() => {}}
        onCreateCustomMonster={() => {}}
      />
    );
    const table = screen.getByRole('table');
    const rowsBefore = within(table).getAllByRole('row').map((r) => r.textContent);
    const row = within(table).getByText('Alpha Beast').closest('tr')!;
    const firstStage = within(row).getByRole('button', { name: '+ Stage' });
    fireEvent.click(firstStage);
    // the row and its button are the same elements, still in the same place
    expect(within(table).getByText('Alpha Beast').closest('tr')).toBe(row);
    expect(within(row).getByRole('button', { name: '+ Stage' })).toBe(firstStage);
    fireEvent.click(firstStage);
    const chip = screen.getByTitle('Click to remove one');
    expect(chip.textContent).toContain('2× Alpha Beast');
    expect(within(table).getAllByRole('row').map((r) => r.textContent)).toEqual(rowsBefore);
    // the staged list comes after the table in the page, not before it
    expect(table.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('defaults party picker to PCs in the encounter and displays 2024 Low/Moderate/High XP budgets', () => {
    render(
      <EncounterBuilderModal
        isOpen
        onClose={() => {}}
        partyLevels={[5, 5, 5]}
        partyRoster={[
          { id: 'pc-1', name: 'Aria', level: 5, inEncounter: true },
          { id: 'pc-2', name: 'Bram', level: 5, inEncounter: true },
          { id: 'pc-3', name: 'Bench Alt', level: 20, inEncounter: false },
        ]}
        activeCharacterId="pc-1"
        ruleset="2024"
        compendiumMonsters={[mob('m-a', 'Alpha Beast', '1/4')]}
        onSpawnMonsters={() => {}}
        onCreateCustomMonster={() => {}}
      />
    );
    expect(screen.getByRole('button', { name: 'Aria (Lv 5)' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Bram (Lv 5)' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Bench Alt (Lv 20)' }).getAttribute('aria-pressed')).toBe('false');
    // Two level-5 PCs under 2024 DMG budgets: Low 1000, Moderate 1500, High 2200
    expect(screen.getByText('Low 1000')).toBeTruthy();
    expect(screen.getByText('Moderate 1500')).toBeTruthy();
    expect(screen.getByText('High 2200')).toBeTruthy();

    // Toggling Bench Alt (Lv 20: Low 6400) updates the budget immediately
    fireEvent.click(screen.getByRole('button', { name: 'Bench Alt (Lv 20)' }));
    expect(screen.getByText('Low 7400')).toBeTruthy();
  });
});
