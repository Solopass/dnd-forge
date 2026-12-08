import { describe, expect, it } from 'vitest';
import { computeCharacterSheet, createBlankCharacter } from '../rules-math';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';

/** Synthetic spells: a save spell, and one that adds the casting modifier. */
const spell = (id: string, classes: string[] | undefined): CompendiumEntity =>
  ({
    id,
    name: id,
    source: 'test',
    ruleset: '2014',
    category: 'spell',
    spellLevel: 1,
    entries: [],
    ...(classes ? { classes } : {}),
    activities: [
      { id: `${id}-save`, name: `${id} save`, type: 'save', actionEconomy: 'action', saveAbility: 'dex', saveDcFormula: '@spell_dc' },
      { id: `${id}-atk`, name: `${id} attack`, type: 'attack', actionEconomy: 'action', attackBonusFormula: '@spell_atk', damageFormula: '1d8 + @spell' },
    ],
  }) as CompendiumEntity;

function caster(classes: Array<[string, number]>, items: CompendiumEntity[]): RawCharacterState {
  const c = createBlankCharacter('pc-dc', 'DC Test');
  c.classes = classes.map(([className, level]) => ({ className, level, hitDie: 8, casterProgression: 'full' }));
  c.baseAbilities = { str: 10, dex: 10, con: 10, int: 10, wis: 16, cha: 14 };
  c.items = items;
  return c;
}

function numbers(raw: RawCharacterState, id: string) {
  const all = Object.values(computeCharacterSheet(raw).actionsByEconomy).flat();
  const save = all.find((a) => a.id === `${id}-save`)!;
  const atk = all.find((a) => a.id === `${id}-atk`)!;
  return { dc: save.computedSaveDc, attack: atk.computedAttackBonus, damage: atk.computedDamage };
}

describe('spell DC and attack per casting class', () => {
  // level 6: proficiency +3. WIS +3, INT +0, CHA +2.
  const items = [spell('cleric-spell', ['Cleric']), spell('wizard-spell', ['wizard']), spell('both-spell', ['Cleric', 'Wizard']), spell('bard-spell', ['Bard']), spell('no-list-spell', undefined)];

  it('a Cleric / Wizard uses WIS for cleric spells and INT for wizard spells', () => {
    const raw = caster([['Cleric', 3], ['Wizard', 3]], items);
    expect(numbers(raw, 'cleric-spell')).toMatchObject({ dc: 14, attack: 6 });
    expect(numbers(raw, 'cleric-spell').damage).toContain('3');
    expect(numbers(raw, 'wizard-spell')).toMatchObject({ dc: 11, attack: 3 });
  });

  it('a spell on both lists uses the better ability; one on neither list (or with no list) keeps the sheet\'s main ability', () => {
    const raw = caster([['Cleric', 3], ['Wizard', 3]], items);
    expect(numbers(raw, 'both-spell').dc).toBe(14);
    // the main ability of an INT + WIS caster is INT (the old priority), so these are unchanged
    expect(numbers(raw, 'bard-spell').dc).toBe(11);
    expect(numbers(raw, 'no-list-spell').dc).toBe(11);
  });

  it('a single-class caster is unchanged, whatever list the spell is on', () => {
    const raw = caster([['Cleric', 6]], items);
    for (const id of ['cleric-spell', 'wizard-spell', 'no-list-spell']) expect(numbers(raw, id).dc).toBe(14);
  });

  it('the sheet-wide DC override still wins', () => {
    const raw = caster([['Cleric', 3], ['Wizard', 3]], items);
    raw.overrides = { ...raw.overrides, spellSaveDc: 17 };
    expect(numbers(raw, 'cleric-spell').dc).toBe(17);
    expect(numbers(raw, 'wizard-spell').dc).toBe(17);
  });
});
