// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LevelUpModal } from '../LevelUpModal';
import { installDialogPolyfill } from './dialogPolyfill';
import { SEED_CHARACTER } from '../../state/seed';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import features2014 from '../../custom-content/features/srd-2014-features.json';
import feats2014 from '../../custom-content/features/srd-2014-feats.json';
import feats2024 from '../../custom-content/features/srd-2024-feats.json';

// what the store loads at start: the SRD JSON (class features and feats)
const COMPENDIUM = [...features2014, ...feats2014, ...feats2024] as unknown as CompendiumEntity[];

installDialogPolyfill();

const weakFighter = (level: number, ruleset: '2014' | '2024' = '2014'): RawCharacterState => ({
  ...SEED_CHARACTER,
  ruleset,
  items: [],
  classes: [{ className: 'Fighter', level, hitDie: 10, casterProgression: 'none' }],
  baseAbilities: { str: 8, dex: 8, con: 12, int: 10, wis: 10, cha: 10 },
  bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
});

const open = (character: RawCharacterState, onApply: (i: unknown) => void = () => {}) => {
  render(<LevelUpModal isOpen character={character} compendiumEntities={COMPENDIUM} onClose={() => {}} onApplyLevelUp={onApply} />);
};
const takeFeat = () => fireEvent.click(screen.getByRole('button', { name: 'Take Feat' }));
const featSelect = () => screen.getByRole('option', { name: 'Select feat...' }).closest('select') as HTMLSelectElement;
const featOptionNames = () => Array.from(featSelect().options).map((o) => o.textContent ?? '');

describe('LevelUpModal feats', () => {
  afterEach(cleanup);

  it('Fighter 3 -> 4 lists feats only: no class or subclass features', () => {
    open(weakFighter(3));
    takeFeat();
    const names = featOptionNames();
    expect(names.length).toBeGreaterThan(5);
    for (const banned of ['Rage', 'Sneak Attack', 'Second Wind', 'Metamagic', 'Invocation', 'Divine Smite', 'Improved Critical', 'Fighting Style', 'Ability Score Improvement']) {
      expect(names.some((n) => n.startsWith(banned)), banned).toBe(false);
    }
    expect(names.some((n) => n.startsWith('Tough'))).toBe(true);
  });

  it('an unmet feat is disabled with its reason, and Show all makes it selectable', () => {
    const onApply = vi.fn();
    open(weakFighter(3), onApply);
    takeFeat();
    const grappler = () => Array.from(featSelect().options).find((o) => (o.textContent ?? '').startsWith('Grappler'))!;
    expect(grappler().disabled).toBe(true);
    expect(grappler().textContent).toContain('Needs STR 13');
    fireEvent.click(screen.getByRole('checkbox', { name: /prerequisite is not met/i }));
    expect(grappler().disabled).toBe(false);
    fireEvent.change(featSelect(), { target: { value: grappler().value } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Fighter Level 4/ }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ bonusEntityIds: ['srd14-feat-grappler'] }));
  });

  it('a feat that meets its prerequisite needs no override', () => {
    const c = weakFighter(3);
    c.baseAbilities = { ...c.baseAbilities, str: 14 };
    open(c);
    takeFeat();
    const grappler = Array.from(featSelect().options).find((o) => (o.textContent ?? '').startsWith('Grappler'))!;
    expect(grappler.disabled).toBe(false);
    expect(grappler.textContent).not.toContain('Needs');
  });

  it('Fighter gets its feat slot at 6 and 14 but not at 5', () => {
    open(weakFighter(4));
    expect(screen.queryByText('ABILITY SCORE IMPROVEMENT OR FEAT')).toBeNull();
    cleanup();
    open(weakFighter(5));
    expect(screen.getByText('ABILITY SCORE IMPROVEMENT OR FEAT')).toBeTruthy();
    takeFeat();
    expect(featOptionNames().length).toBeGreaterThan(3);
  });

  it('a 2024 character going 18 -> 19 sees Epic Boons first', () => {
    const c = weakFighter(18, '2024');
    c.classes = [{ className: 'Wizard', level: 18, hitDie: 6, casterProgression: 'full' }];
    open(c);
    takeFeat();
    expect(screen.getByText(/EPIC BOON OR FEAT/)).toBeTruthy();
    const names = featOptionNames().slice(1); // drop "Select feat..."
    expect(names.slice(0, 7).every((n) => n.startsWith('Boon of'))).toBe(true);
    expect(names.slice(0, 7).every((n) => !n.includes('Needs'))).toBe(true);
  });

  it('a 2024 feat with ability points shows its picks and sends them as featPick; +2 on a 2024 sheet is the Ability Score Improvement feat', () => {
    const onApply = vi.fn();
    const c = weakFighter(3, '2024');
    c.baseAbilities = { ...c.baseAbilities, str: 14 };
    open(c, onApply);
    takeFeat();
    const grappler = Array.from(featSelect().options).find((o) => (o.textContent ?? '').startsWith('Grappler') && (o.textContent ?? '').includes('2024'))!;
    fireEvent.change(featSelect(), { target: { value: grappler.value } });
    // the section asks for one STR or DEX point; applying with it empty needs a second click
    fireEvent.change(screen.getByLabelText('Ability point 1'), { target: { value: 'dex' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Fighter Level 4/ }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      bonusEntityIds: ['srd24-feat-grappler'],
      featPick: { entityId: 'srd24-feat-grappler', choices: { abilities: ['dex'] } },
    }));

    cleanup();
    onApply.mockClear();
    open(c, onApply);
    fireEvent.click(screen.getByRole('button', { name: '+2 Ability' }));
    fireEvent.change(screen.getByLabelText(/INCREASE \+2/), { target: { value: 'str' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Fighter Level 4/ }));
    const plan = onApply.mock.calls[0]![0] as { abilityIncreases: Record<string, number>; featPick?: { entityId: string; choices: { abilities: string[] } }; bonusEntityIds: string[] };
    expect(plan.featPick?.entityId).toBe('srd24-feat-ability-score-improvement');
    expect(plan.featPick?.choices.abilities).toHaveLength(2);
    expect(plan.bonusEntityIds).toContain('srd24-feat-ability-score-improvement');
    expect(plan.abilityIncreases).toEqual({});
  });

  it('2014 +2 stays a plain score change', () => {
    const onApply = vi.fn();
    open(weakFighter(3), onApply);
    fireEvent.click(screen.getByRole('button', { name: '+2 Ability' }));
    fireEvent.change(screen.getByLabelText(/INCREASE \+2/), { target: { value: 'str' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Fighter Level 4/ }));
    const plan = onApply.mock.calls[0]![0] as { abilityIncreases: Record<string, number>; featPick?: unknown };
    expect(plan.featPick).toBeUndefined();
    expect(Object.values(plan.abilityIncreases).reduce((a, b) => a + b, 0)).toBe(2);
  });
});
