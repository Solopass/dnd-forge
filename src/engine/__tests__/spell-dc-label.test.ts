import { describe, expect, it } from 'vitest';
import { computeCharacterSheet, createBlankCharacter } from '../rules-math';
import { spellDcLabel } from '../spell-dc-label';

function sheetFor(classes: Array<[string, number]>) {
  const c = createBlankCharacter('pc-dc-label', 'DC Label');
  c.classes = classes.map(([className, level]) => ({ className, level, hitDie: 8, casterProgression: 'full' }));
  c.baseAbilities = { str: 10, dex: 10, con: 10, int: 10, wis: 16, cha: 14 };
  return computeCharacterSheet(c);
}

describe('header spell DC per casting class', () => {
  it('a Cleric / Wizard lists both DCs with their abilities', () => {
    const sc = sheetFor([['Cleric', 3], ['Wizard', 3]]).spellcasting;
    expect(sc.dcByAbility.map((r) => [r.ability, r.dc])).toEqual([['wis', 14], ['int', 11]]);
    expect(spellDcLabel(sc).text).toBe('14 WIS · 11 INT');
  });

  it('a single-class caster, or two classes on one ability, shows one number', () => {
    const one = sheetFor([['Cleric', 6]]).spellcasting;
    expect(one.dcByAbility).toEqual([]);
    expect(spellDcLabel(one).text).toBe(String(one.saveDc.final));
    expect(sheetFor([['Cleric', 3], ['Druid', 3]]).spellcasting.dcByAbility).toEqual([]);
  });
});
