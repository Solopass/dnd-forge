// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LevelUpModal } from '../LevelUpModal';
import { installDialogPolyfill } from './dialogPolyfill';

installDialogPolyfill();
import { SEED_CHARACTER } from '../../state/seed';
import type { CompendiumEntity } from '../../types/compendium';
import type { RawCharacterState } from '../../types/character';
import type { InstalledPack } from '../../types/pack';

function spell(id: string, name: string, classes?: string[], level = 1): CompendiumEntity {
  return { id, name, source: 'Free5e (Solopass/free5e)', ruleset: '2014', category: 'spell', spellLevel: level, classes, activities: [], entries: [name] };
}

const POOL: CompendiumEntity[] = [
  spell('f5e-bless', 'Bless Test', ['vanguard']),
  spell('f5e-thorn', 'Thorn Test', ['wodewose']),
  spell('f5e-fireball', 'Fireball Test', ['wizard']),
];

function character(cls: RawCharacterState['classes']): RawCharacterState {
  return { ...SEED_CHARACTER, classes: cls };
}

describe('LevelUpModal Free5e and pack classes', () => {
  afterEach(cleanup);

  it('offers Vanguard and Wodewose in the class list', () => {
    render(<LevelUpModal isOpen character={character([{ className: 'Fighter', level: 3, hitDie: 10, casterProgression: 'none' }])} onClose={() => {}} onApplyLevelUp={() => {}} />);
    const options = screen.getAllByRole('option').map((o) => o.textContent ?? '');
    expect(options.some((t) => t.startsWith('Vanguard'))).toBe(true);
    expect(options.some((t) => t.startsWith('Wodewose'))).toBe(true);
  });

  it('levels a new Vanguard with d10 and offers only Vanguard-tagged spells', () => {
    const onApply = vi.fn();
    render(<LevelUpModal isOpen character={character([{ className: 'Vanguard', level: 2, hitDie: 10, casterProgression: 'half' }])} compendiumEntities={POOL} onClose={() => {}} onApplyLevelUp={onApply} />);
    expect(screen.getByText(/Bless Test/)).toBeTruthy();
    expect(screen.queryByText(/Thorn Test/)).toBeNull();
    expect(screen.queryByText(/Fireball Test/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Apply Vanguard Level 3/ }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ className: 'Vanguard', hitDie: 10, casterProgression: 'half' }));
  });

  it('multiclassing into Vanguard from another class uses the Vanguard hit die', () => {
    const onApply = vi.fn();
    render(<LevelUpModal isOpen character={character([{ className: 'Wizard', level: 1, hitDie: 6, casterProgression: 'full' }])} onClose={() => {}} onApplyLevelUp={onApply} />);
    fireEvent.change(screen.getByRole('combobox', { name: /class to advance/i }), { target: { value: 'Vanguard' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Vanguard Level 1/ }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ className: 'Vanguard', hitDie: 10 }));
  });

  it('lists a class from an installed pack', () => {
    const pack: InstalledPack = { id: 'p', name: 'p', version: '1', repo: 'a/b', ref: '', installedAt: '2026-01-01', classes: [{ name: 'Tidecaller', hitDie: 8 }] };
    render(<LevelUpModal isOpen character={character([{ className: 'Fighter', level: 1, hitDie: 10, casterProgression: 'none' }])} installedPacks={[pack]} onClose={() => {}} onApplyLevelUp={() => {}} />);
    expect(screen.getAllByRole('option').some((o) => (o.textContent ?? '').startsWith('Tidecaller'))).toBe(true);
  });

  it('says so, instead of turning into Artificer, when the sheet class is unknown', () => {
    const onApply = vi.fn();
    render(<LevelUpModal isOpen character={character([{ className: 'Tidecaller', level: 2, hitDie: 8, casterProgression: 'full' }])} onClose={() => {}} onApplyLevelUp={onApply} />);
    expect(screen.getByRole('alert').textContent).toMatch(/Unknown class: Tidecaller/);
    const apply = screen.getByRole('button', { name: /Apply Tidecaller/ }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.click(apply);
    expect(onApply).not.toHaveBeenCalled();
  });
});
