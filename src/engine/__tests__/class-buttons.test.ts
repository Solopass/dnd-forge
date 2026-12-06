import { describe, expect, it } from 'vitest';
import { classButtonsFor } from '../class-buttons';
import { createBlankCharacter } from '../rules-math';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';

function char(classes: Array<[string, number]>, itemNames: string[] = []): RawCharacterState {
  const c = createBlankCharacter('pc-1', 'Test');
  c.classes = classes.map(([className, level]) => ({ className, level, hitDie: 8, casterProgression: 'none' }));
  c.items = itemNames.map((name, i) => ({ id: `it-${i}`, name, source: 'test', ruleset: '2014', category: 'feature', activities: [], entries: [] }) as CompendiumEntity);
  return c;
}

describe('classButtonsFor', () => {
  it('a plain fighter gets none of the class buttons', () => {
    expect(classButtonsFor(char([['Fighter', 5]], ['Second Wind', 'Longsword']))).toEqual({
      riders: [], bless: false, rage: false, sneakDice: null, smite: false, wildShape: false,
    });
  });

  it('class buttons follow the class', () => {
    expect(classButtonsFor(char([['Druid', 2]])).wildShape).toBe(true);
    expect(classButtonsFor(char([['Barbarian', 1]])).rage).toBe(true);
    expect(classButtonsFor(char([['Paladin', 2]])).smite).toBe(true);
    expect(classButtonsFor(char([['Rogue', 5]])).sneakDice).toBe(3);
  });

  it('a multiclass rogue rolls dice for the rogue level, not the total level', () => {
    expect(classButtonsFor(char([['Fighter', 6], ['Rogue', 3]])).sneakDice).toBe(2);
  });

  it('Bless shows for a caster with the spell, or when someone blessed this character', () => {
    expect(classButtonsFor(char([['Cleric', 1]], ['Bless'])).bless).toBe(true);
    expect(classButtonsFor(char([['Paladin', 2]], ['Bless'])).bless).toBe(true);
    const fighter = char([['Fighter', 3]]);
    expect(classButtonsFor(fighter).bless).toBe(false);
    const effect = { id: 'e1', name: 'Bless', sourceCombatantId: 'cleric', targetCombatantId: 'pc-1', isConcentration: true, expiration: 'concentration' } as never;
    expect(classButtonsFor(fighter, { activeEffects: [effect] }).bless).toBe(true);
    expect(classButtonsFor(fighter, { blessActive: true }).bless).toBe(true);
  });

  it('names must match a feature, not just contain the word', () => {
    expect(classButtonsFor(char([['Fighter', 1]], ['Courage Potion', 'Storage Chest'])).rage).toBe(false);
    expect(classButtonsFor(char([['Fighter', 1]], ['Rage (2/day)'])).rage).toBe(true);
  });

  it('Wild Shape also shows for shape-changing spells', () => {
    expect(classButtonsFor(char([['Wizard', 7]], ['Polymorph'])).wildShape).toBe(true);
    expect(classButtonsFor(char([['Wizard', 7]], ['Fireball'])).wildShape).toBe(false);
  });

  it('exposes the riders: Rage shows its scaled value, Sneak its dice, Smite is a spend rider', () => {
    const b = classButtonsFor(char([['Barbarian', 9], ['Rogue', 1], ['Paladin', 2]]));
    expect(b.riders.map((r) => [r.id, r.mode, r.valueText])).toEqual([
      ['rage', 'toggle', '+3'],
      ['sneak-attack', 'toggle', '+1d6'],
      ['divine-smite', 'spend', ''],
    ]);
    expect(b.smite).toBe(true);
  });

  it('a toggle that is on stays visible, and a 2024 Divine Smite spell does not make a smite button', () => {
    expect(classButtonsFor(char([['Fighter', 3]]), { activeRiderIds: ['hex'] }).riders.map((r) => r.id)).toEqual(['hex']);
    expect(classButtonsFor(char([['Fighter', 3]], ["Paladin's Smite"])).smite).toBe(false);
  });
});
