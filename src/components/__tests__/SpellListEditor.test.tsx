// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SpellListEditor, type SpellListApi } from '../SpellListEditor';
import type { CompendiumEntity } from '../../types/compendium';

afterEach(cleanup);

const spell = (name: string, level: number, classes: string[] = []): CompendiumEntity => ({
  id: `s-${name}`,
  name,
  category: 'spell',
  source: 'Test',
  ruleset: '2014',
  spellLevel: level,
  classes,
  entries: ['x'],
  activities: [],
});

describe('SpellListEditor', () => {
  it('ticks spells, saves them for the class and exports', async () => {
    const api: SpellListApi = {
      spells: [spell('Alpha Bolt', 1), spell('Beta Ward', 2, ['artificer'])],
      lists: { artificer: ['Alpha Bolt'] },
      save: vi.fn(async () => ({ ok: true as const })),
      download: vi.fn(),
    };
    render(<SpellListEditor api={api} />);
    expect((screen.getByLabelText(/Alpha Bolt/) as HTMLInputElement).checked).toBe(true);
    const beta = screen.getByLabelText(/Beta Ward/) as HTMLInputElement;
    expect(beta.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Alpha Bolt/));
    fireEvent.click(screen.getByRole('button', { name: /Save artificer/ }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('artificer', []));
    fireEvent.click(screen.getByRole('button', { name: /Export to pack.json/ }));
    expect(api.download).toHaveBeenCalledWith('spell-lists.json', expect.stringContaining('"spellLists"'));
  });
});

describe('SpellListEditor duplicates', () => {
  it('shows one row per spell name, counts rows, and saves every spelling', async () => {
    const copy = (id: string, source: string, name = 'Acid Splash') => ({ ...spell(name, 0), id, source });
    const api: SpellListApi = {
      spells: [copy('a', 'SRD 5.1'), copy('b', 'SRD 5.2'), copy('c', 'Free5e', 'Acid  Splash'), spell('Zap', 1)],
      lists: {},
      save: vi.fn(async () => ({ ok: true as const })),
      download: vi.fn(),
    };
    render(<SpellListEditor api={api} />);
    expect(screen.getAllByLabelText(/Acid/)).toHaveLength(1);
    expect(screen.getByText(/showing 2 of 2 spells/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Acid/));
    fireEvent.click(screen.getByRole('button', { name: /Save artificer/ }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('artificer', ['Acid Splash', 'Acid  Splash']));
  });
});
