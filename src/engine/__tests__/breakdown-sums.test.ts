import { describe, expect, it } from 'vitest';
import { SEED_CHARACTER } from '../../state/seed';
import type { AbilityBonusSource, RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import type { AbilityKey } from '../../types/core';
import { computeCharacterSheet } from '../rules-math';
import { breakdownText } from '../stat-breakdown';

const ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

const item = (over: Partial<CompendiumEntity> & { name: string; category: CompendiumEntity['category'] }): CompendiumEntity => ({
  id: `t-${over.name}`,
  source: 'Test',
  ruleset: '2014',
  activities: [],
  entries: [],
  equipped: true,
  ...over,
});

const sheetOf = (over: Partial<RawCharacterState> = {}): RawCharacterState => ({
  ...structuredClone(SEED_CHARACTER),
  classes: [{ className: 'Fighter', level: 5, hitDie: 10, casterProgression: 'none' }],
  baseAbilities: { str: 12, dex: 16, con: 14, int: 10, wis: 10, cha: 8 },
  bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
  items: [],
  overrides: {},
  wildShapeForm: undefined,
  abilityBonusSources: undefined,
  ...over,
});

/** Every breakdown the sheet reports adds up to the number it explains. */
function expectSums(raw: RawCharacterState) {
  const sheet = computeCharacterSheet(raw);
  for (const [key, b] of Object.entries(sheet.breakdowns)) {
    expect(b, key).toBeDefined();
    expect(b!.parts.reduce((n, p) => n + p.applied, 0), key).toBe(b!.total);
  }
  for (const a of ABILITIES) expect(sheet.breakdowns[`ability.${a}`]!.total, a).toBe(sheet.abilities[a].score.final);
  expect(sheet.breakdowns.ac!.total).toBe(sheet.ac.final);
  return sheet;
}

const chain = item({ name: 'Chain Mail', category: 'armor', acFormula: { base: 16, dexCap: 0 } });
const shield = item({ name: 'Shield', category: 'shield', acFlatBonus: 2 });
const belt = item({ name: 'Belt of Hill Giant Strength', category: 'gear', modifiers: [{ target: 'ability.str.min', value: 21 }] });
const gauntlets = item({ name: 'Gauntlets of Ogre Power', category: 'gear', modifiers: [{ target: 'ability.str.min', value: 19 }] });
const spellItem = (name: string, over: Partial<CompendiumEntity> = {}) => item({ name, category: 'spell', spellLevel: 1, effectActive: true, ...over });

describe('breakdown sums', () => {
  it('a blank character: base scores and unarmored AC', () => {
    const sheet = expectSums(sheetOf());
    expect(sheet.breakdowns['ability.dex']!.parts.map((p) => p.label)).toEqual(['Base score']);
    expect(breakdownText(sheet.breakdowns.ac!)).toBe('Unarmored 10, DEX +3 = 13');
  });

  it('Belt of Giant Strength + Gauntlets: the belt sets 21, the gauntlets are listed but ignored', () => {
    const sheet = expectSums(sheetOf({ items: [belt, gauntlets] }));
    const parts = sheet.breakdowns['ability.str']!.parts;
    expect(sheet.abilities.str.score.final).toBe(21);
    expect(parts.find((p) => p.label === belt.name)).toMatchObject({ kind: 'set', value: 21, applied: 9 });
    expect(parts.find((p) => p.label === gauntlets.name)).toMatchObject({ applied: 0 });
    expect(parts.find((p) => p.label === gauntlets.name)!.ignored).toBeTruthy();
    // the old modifier ids still exist
    expect(sheet.abilities.str.score.modifiers).toEqual([{ id: 'set-str', source: belt.name, value: 9 }]);
  });

  it('a setter below the score does nothing', () => {
    const sheet = expectSums(sheetOf({ baseAbilities: { str: 20, dex: 16, con: 14, int: 10, wis: 10, cha: 8 }, items: [gauntlets] }));
    expect(sheet.abilities.str.score.final).toBe(20);
    expect(sheet.abilities.str.score.modifiers).toEqual([]);
  });

  it('Barkskin floors AC and Mage Armor + Shield + Shield of Faith add up', () => {
    const bark = expectSums(sheetOf({ items: [spellItem('Barkskin', { modifiers: [{ target: 'ac.min', value: 17 }] })] }));
    expect(bark.ac.final).toBe(17);
    expect(bark.ac.modifiers).toEqual([{ id: 'ac-floor', source: 'Barkskin: AC at least 17', value: 4 }]);
    expect(bark.breakdowns.ac!.parts.find((p) => p.kind === 'min')).toMatchObject({ value: 17, applied: 4 });

    const stack = expectSums(
      sheetOf({
        items: [
          spellItem('Mage Armor', { acFormula: { base: 13, dexCap: null, requiresUnarmored: true } }),
          shield,
          spellItem('Shield of Faith', { modifiers: [{ target: 'ac.bonus', value: 2 }] }),
        ],
      })
    );
    expect(stack.ac.final).toBe(13 + 3 + 2 + 2);
    expect(breakdownText(stack.breakdowns.ac!)).toBe('Mage Armor 13, DEX +3, Shield +2, Shield of Faith +2 = 20');
  });

  it('armor names the cap and a magic bonus is its own part', () => {
    const half = item({ name: 'Breastplate', category: 'armor', magicBonus: 1, acFormula: { base: 14, dexCap: 2 } });
    const sheet = expectSums(sheetOf({ items: [half] }));
    const parts = sheet.breakdowns.ac!.parts;
    expect(parts[0]).toMatchObject({ label: '+1 Breastplate', value: 14, source: { kind: 'item', itemId: half.id } });
    expect(parts[1]).toMatchObject({ label: 'DEX', value: 2 });
    expect(parts[1]!.detail).toContain('max +2');
    expect(parts[2]).toMatchObject({ kind: 'add', value: 1, detail: 'magic bonus' });
    expect(sheet.ac.final).toBe(17);
  });

  it('Wild Shape replaces AC with the beast', () => {
    const raw = sheetOf({ items: [chain], wildShapeForm: { name: 'Brown Bear', ac: 11, speed: 40, attacks: [] } as unknown as RawCharacterState['wildShapeForm'] });
    const sheet = expectSums(raw);
    expect(sheet.ac.final).toBe(11);
    expect(sheet.breakdowns.ac!.parts.map((p) => p.label)).toEqual(['Wild Shape: Brown Bear']);
  });

  it('overrides replace the total and the parts still sum', () => {
    const sheet = expectSums(sheetOf({ items: [chain], overrides: { ac: 30, abilities: { str: 8 } } }));
    expect(sheet.ac.final).toBe(30);
    expect(sheet.abilities.str.score.final).toBe(8);
    expect(sheet.ac.override).toBe(30);
    expect(sheet.breakdowns.ac!.parts.at(-1)).toMatchObject({ kind: 'override', value: 30 });
  });

  it('a ledger names each source and the rest is "Other bonus (not recorded)"', () => {
    const ledger: AbilityBonusSource[] = [
      { id: 'species:con', ability: 'con', value: 2, kind: 'species', label: 'Hill Dwarf' },
      { id: 'asi-L4:con', ability: 'con', value: 1, kind: 'asi', label: 'Ability Score Improvement', level: 4 },
    ];
    const full = expectSums(sheetOf({ bonusAbilities: { str: 0, dex: 0, con: 3, int: 0, wis: 0, cha: 0 }, abilityBonusSources: ledger }));
    expect(full.breakdowns['ability.con']!.parts.map((p) => p.label)).toEqual(['Base score', 'Hill Dwarf', 'Ability Score Improvement']);
    expect(full.abilities.con.score.modifiers).toEqual([{ id: 'asi-con', source: 'Species / ASI / Feats', value: 3 }]);

    // ledger shorter than the bonus (an old sheet or a hand edit): the remainder is shown
    const short = expectSums(sheetOf({ bonusAbilities: { str: 0, dex: 0, con: 5, int: 0, wis: 0, cha: 0 }, abilityBonusSources: ledger }));
    expect(short.breakdowns['ability.con']!.parts.at(-1)).toMatchObject({ label: 'Other bonus (not recorded)', value: 2 });
    const none = expectSums(sheetOf({ bonusAbilities: { str: 2, dex: 0, con: 0, int: 0, wis: 0, cha: 0 } }));
    expect(none.breakdowns['ability.str']!.parts.map((p) => p.label)).toEqual(['Base score', 'Other bonus (not recorded)']);

    // ledger longer than the bonus (the bonus was lowered by hand): a negative remainder keeps it honest
    const long = expectSums(sheetOf({ bonusAbilities: { str: 0, dex: 0, con: 1, int: 0, wis: 0, cha: 0 }, abilityBonusSources: ledger }));
    expect(long.breakdowns['ability.con']!.parts.at(-1)).toMatchObject({ label: 'Other bonus (not recorded)', value: -2 });
    expect(long.abilities.con.score.final).toBe(15);
  });

  it('a ledger entry for another ability does not leak', () => {
    const sheet = expectSums(
      sheetOf({
        bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 1 },
        abilityBonusSources: [{ id: 'f:cha', ability: 'cha', value: 1, kind: 'feat', label: 'Grappler', itemId: 'g1' }],
      })
    );
    expect(sheet.breakdowns['ability.cha']!.parts[1]).toMatchObject({ label: 'Grappler', source: { kind: 'feat', itemId: 'g1' } });
    expect(sheet.breakdowns['ability.str']!.parts).toHaveLength(1);
  });
});
