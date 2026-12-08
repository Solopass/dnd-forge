import { describe, expect, it } from 'vitest';
import { isProficientWithWeapon, weaponBaseName } from '../weapon-proficiency';
import { computeCharacterSheet, createBlankCharacter } from '../rules-math';
import { planActivityRoll } from '../activity-roll';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity, WeaponData } from '../../types/compendium';
import type { Ruleset } from '../../types/core';

const sheet = (classes: string[], ruleset: Ruleset = '2014', note = ''): RawCharacterState => {
  const c = createBlankCharacter('pc-w', 'Weapon Test');
  c.ruleset = ruleset;
  c.classes = classes.map((className) => ({ className, level: 1, hitDie: 8, casterProgression: 'none' }));
  c.notes = { bio: '', campaign: '', proficiencies: note };
  c.baseAbilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  return c;
};
const w = (kind: 'simple' | 'martial', properties: WeaponData['properties'] = [], ranged = false): WeaponData => ({ kind, ranged, properties });
const prof = (c: RawCharacterState, name: string, weapon?: WeaponData) => isProficientWithWeapon(c, { name, ...(weapon ? { weapon } : {}) });

describe('isProficientWithWeapon', () => {
  it('names are compared without the magic bonus and brackets', () => {
    expect(weaponBaseName('Longsword +1')).toBe('longsword');
    expect(weaponBaseName('+2 Light Crossbow (silvered)')).toBe('light crossbow');
  });
  it('simple and martial lists', () => {
    expect(prof(sheet(['Fighter']), 'Greatsword', w('martial'))).toBe(true);
    expect(prof(sheet(['Cleric']), 'Mace', w('simple'))).toBe(true);
    expect(prof(sheet(['Cleric']), 'Greatsword', w('martial'))).toBe(false);
  });
  it('weapons named on a class list, also as magic versions; other weapons not', () => {
    const wizard = sheet(['Wizard']);
    expect(prof(wizard, 'Dagger', w('simple'))).toBe(true);
    expect(prof(wizard, 'Light Crossbow +1', w('simple', [], true))).toBe(true);
    expect(prof(wizard, 'Mace', w('simple'))).toBe(false);
    expect(prof(wizard, 'Hand Crossbow', w('martial', ['light'], true))).toBe(false);
    expect(prof(sheet(['Rogue']), 'Rapier', w('martial', ['finesse']))).toBe(true);
    expect(prof(sheet(['Rogue']), 'Longbow', w('martial', [], true))).toBe(false);
  });
  it('2024 Rogue and Monk: martial weapons by property', () => {
    expect(prof(sheet(['Rogue'], '2024'), 'Rapier', w('martial', ['finesse']))).toBe(true);
    expect(prof(sheet(['Rogue'], '2024'), 'Longsword', w('martial', ['versatile']))).toBe(false);
    expect(prof(sheet(['Monk'], '2024'), 'Scimitar', w('martial', ['finesse', 'light']))).toBe(true);
    expect(prof(sheet(['Monk'], '2024'), 'Rapier', w('martial', ['finesse']))).toBe(false);
  });
  it('multiclass: either class is enough; the Proficiencies note adds more', () => {
    expect(prof(sheet(['Wizard', 'Fighter']), 'Greatsword', w('martial'))).toBe(true);
    expect(prof(sheet(['Wizard'], '2014', 'Elf training: longswords, shortbows'), 'Longsword', w('martial'))).toBe(true);
    expect(prof(sheet(['Wizard'], '2014', 'Martial weapons (Weapon Master)'), 'Glaive', w('martial'))).toBe(true);
  });
  it('never takes the bonus away without data: no weapon data, an unknown class, a homebrew ruleset, unarmed strikes', () => {
    expect(prof(sheet(['Wizard']), 'Odd Blade')).toBe(true);
    expect(prof(sheet(['Wizard', 'Stormcaller']), 'Greatsword', w('martial'))).toBe(true);
    expect(prof(sheet(['Wizard'], 'homebrew'), 'Greatsword', w('martial'))).toBe(true);
    expect(prof(sheet(['Wizard']), 'Unarmed Strike', w('simple'))).toBe(true);
  });
});

describe('on the sheet', () => {
  const sword = {
    id: 'test-greatsword', name: 'Greatsword', source: 'test', ruleset: '2014', category: 'weapon', entries: [], equipped: true,
    weapon: w('martial', ['heavy', 'two-handed']),
    activities: [{ id: 'gs-atk', name: 'Greatsword', type: 'attack', actionEconomy: 'action', attackAbility: 'str', attackBonusFormula: '@mod + @prof', damageFormula: '2d6 + @mod', damageType: 'slashing' }],
  } as unknown as CompendiumEntity;
  const attack = (c: RawCharacterState) => {
    c.items = [sword];
    const s = computeCharacterSheet(c);
    return { s, a: Object.values(s.actionsByEconomy).flat().find((x) => x.id === 'gs-atk')! };
  };

  it('a Wizard attacks with a greatsword without the proficiency bonus, and the card says so; a Fighter is unchanged', () => {
    const wiz = attack(sheet(['Wizard']));
    expect(wiz.a.computedAttackBonus).toBe(0);
    expect(wiz.a.notProficient).toBe(true);
    expect(wiz.a.computedDamage).toBe('2d6 + 0');
    expect(planActivityRoll(wiz.s, wiz.a, {}).attackNotes).toContain('Not proficient');
    const ftr = attack(sheet(['Fighter']));
    expect(ftr.a.computedAttackBonus).toBe(2);
    expect(ftr.a.notProficient).toBeUndefined();
  });
});
