// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PackGapsPanel } from '../PackGapsPanel';
import type { ContentFixApi } from '../ContentFixesReview';
import type { CompendiumEntity } from '../../types/compendium';

afterEach(cleanup);

const gear = (name: string, packId = 'p1'): CompendiumEntity => ({
  id: `${packId}:${name}`,
  name,
  source: 'T',
  ruleset: '2014',
  category: 'gear',
  entries: ['A thing.'],
  activities: [],
  packId,
  imageUrl: 'x.png',
});

const apiFor = (entities: CompendiumEntity[]): ContentFixApi => ({
  role: 'dm',
  fixes: [],
  entities,
  getEffective: (id: string) => entities.find((e) => e.id === id),
  propose: vi.fn(async () => ({ ok: true as const })),
  review: vi.fn(),
  remove: vi.fn(),
  patchAgainstOriginal: vi.fn(),
  exportFile: vi.fn(),
  importText: vi.fn(),
} as unknown as ContentFixApi);

describe('PackGapsPanel', () => {
  it('counts gaps and proposes a weight fix for ticked entries only', async () => {
    const api = apiFor([gear('Rope'), gear('Lamp'), { ...gear('Heavy'), weight: 4 }]);
    const packs = [{ id: 'p1', name: 'Pack One', version: '1', repo: 'a/b', ref: '', installedAt: '' }];
    render(<PackGapsPanel fixApi={api} packs={packs} onReportFix={() => {}} />);
    expect(screen.getByRole('button', { name: /No weight \(2\)/ })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Rope'));
    fireEvent.change(screen.getByLabelText('Weight (lb)'), { target: { value: '2.5' } });
    fireEvent.click(screen.getByRole('button', { name: /Propose weight for ticked/ }));
    await waitFor(() => expect(api.propose).toHaveBeenCalledTimes(1));
    expect(api.propose).toHaveBeenCalledWith('p1:Rope', expect.objectContaining({ weight: 2.5 }), expect.stringContaining('2.5'));
    expect(screen.getByText('No safe mechanical repairs detected.')).toBeTruthy();
  });

  it('previews and proposes safe mechanical autofixes', async () => {
    const messyMonster: CompendiumEntity = {
      id: 'p1:Goblin',
      name: 'Goblin',
      source: 'T',
      ruleset: '2014',
      category: 'monster',
      entries: ['{@b Sneaky} fighter.'],
      monsterMeta: { cr: '0.25', ac: 15, hp: 7, dexModifier: 2 },
      activities: [
        {
          id: 'scimitar',
          name: 'Scimitar',
          type: 'attack',
          damageFormula: '1D6 + 2',
        } as unknown as CompendiumEntity['activities'][number],
      ],
      packId: 'p1',
      imageUrl: 'g.png',
    };
    const api = apiFor([messyMonster, gear('Clean Rope')]);
    const packs = [{ id: 'p1', name: 'Pack One', version: '1', repo: 'a/b', ref: '', installedAt: '' }];
    render(<PackGapsPanel fixApi={api} packs={packs} onReportFix={() => {}} />);

    expect(screen.getByText('CR format: 1')).toBeTruthy();
    expect(screen.getByText('Dice format: 1')).toBeTruthy();
    expect(screen.getByText('Markup tags: 1')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Propose autofixes \(1\)/ }));
    await waitFor(() => expect(api.propose).toHaveBeenCalledTimes(1));
    expect(api.propose).toHaveBeenCalledWith(
      'p1:Goblin',
      expect.objectContaining({
        entries: ['Sneaky fighter.'],
        monsterMeta: expect.objectContaining({ cr: '1/4' }),
        activities: [expect.objectContaining({ damageFormula: '1d6+2' })],
      }),
      expect.stringContaining('Safe mechanical autofix'),
    );
  });
});
