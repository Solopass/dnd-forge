import { describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import type { RawCharacterState, ResourcePool } from '../../types/character';
import type { AbilityKey, Ruleset } from '../../types/core';
import {
  CLASS_DEFINITIONS,
  subclassLevelFor,
  syncClassResourcePools,
  unarmoredDefenseItem,
} from '../classes';
import {
  EDITION_RULES,
  exhaustionD20Penalty,
  getEditionRule,
  normalizeEdition,
  type Edition,
} from '../edition-rules';
import { getTravelPace } from '../downtime-rules';
import { spellEffectOf } from '../spell-effects';
import { srdWeaponValues } from '../srd-weapon-table';
import { explainFixedMaxHp } from '../max-hp';
import {
  applyRestRecovery,
  computeCharacterSheet,
  computeProficiencyBonus,
  syncSpellSlotPools,
} from '../rules-math';

const TEST_LEVELS = [1, 3, 5, 20] as const;
const EDITIONS: readonly Edition[] = ['2014', '2024'];
const FIXED_ABILITIES: Record<AbilityKey, number> = {
  str: 14,
  dex: 14,
  con: 14,
  int: 14,
  wis: 14,
  cha: 14,
};

function expectedProf(level: number): number {
  if (level >= 17) return 6;
  if (level >= 13) return 5;
  if (level >= 9) return 4;
  if (level >= 5) return 3;
  return 2;
}

function expectedSubclassLevel(className: string, ruleset: Edition): number {
  if (ruleset === '2024') return 3;
  const k = className.toLowerCase();
  if (k === 'cleric' || k === 'sorcerer' || k === 'warlock') return 1;
  if (k === 'druid' || k === 'wizard') return 2;
  return 3;
}

const FULL_CASTER_SLOTS: Record<number, number[]> = {
  1: [2],
  3: [4, 2],
  5: [4, 3, 2],
  20: [4, 3, 3, 3, 3, 2, 2, 1, 1],
};

function expectedSlotMaxMap(
  className: string,
  casterProgression: 'none' | 'third' | 'half' | 'half_up' | 'full' | 'pact',
  level: number,
  ruleset: Edition
): Record<string, number> {
  const out: Record<string, number> = {};
  if (casterProgression === 'full') {
    const table = FULL_CASTER_SLOTS[level] ?? [];
    table.forEach((max, i) => {
      out[`spell_slot_${i + 1}`] = max;
    });
  } else if (casterProgression === 'half_up') {
    const eff = Math.ceil(level / 2);
    const table = eff === 1 ? [2] : eff === 2 ? [3] : eff === 3 ? [4, 2] : eff === 10 ? [4, 3, 3, 3, 2] : [];
    table.forEach((max, i) => {
      out[`spell_slot_${i + 1}`] = max;
    });
  } else if (casterProgression === 'half') {
    if (level === 1 && ruleset === '2014') return out;
    const eff = Math.ceil(level / 2);
    const table = eff === 1 ? [2] : eff === 2 ? [3] : eff === 3 ? [4, 2] : eff === 10 ? [4, 3, 3, 3, 2] : [];
    table.forEach((max, i) => {
      out[`spell_slot_${i + 1}`] = max;
    });
  } else if (casterProgression === 'pact') {
    const count = level >= 17 ? 4 : level >= 11 ? 3 : level >= 2 ? 2 : 1;
    out['pact_slot'] = count;
  } else if (className === 'Fighter' || className === 'Rogue' || className === 'Barbarian' || className === 'Monk') {
    return out;
  }
  return out;
}

function buildGoldenCharacter(className: string, ruleset: Edition, level: number): RawCharacterState {
  const def = CLASS_DEFINITIONS.find((c) => c.className === className)!;
  const maxHp = Math.max(1, explainFixedMaxHp([{ className: def.className, level, hitDie: def.hitDie, casterProgression: def.casterProgression }], FIXED_ABILITIES.con).reduce((n, p) => n + p.value, 0));
  const unarmored = unarmoredDefenseItem(def, ruleset);
  const items: CompendiumEntity[] = unarmored ? [unarmored] : [];

  const hitDicePool: ResourcePool = {
    id: 'hit_dice',
    name: 'Hit Dice',
    current: level,
    max: level,
    recovery: 'long_rest',
  };
  const classPools = syncClassResourcePools(
    [{ className: def.className, level, hitDie: def.hitDie, casterProgression: def.casterProgression }],
    [hitDicePool],
    FIXED_ABILITIES,
    [],
    ruleset
  );
  const resources = syncSpellSlotPools(
    [{ className: def.className, level, hitDie: def.hitDie, casterProgression: def.casterProgression }],
    classPools,
    ruleset
  );

  return {
    id: `golden-${className.toLowerCase()}-${ruleset}-${level}`,
    name: `Golden ${className} ${ruleset} L${level}`,
    ruleset,
    species: 'Human',
    background: 'Soldier',
    classes: [{ className: def.className, level, hitDie: def.hitDie, casterProgression: def.casterProgression }],
    baseAbilities: { ...FIXED_ABILITIES },
    bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
    saveProficiencies: [...def.saveProficiencies],
    skillProficiencies: {
      acrobatics: 0, animal_handling: 0, arcana: 0, athletics: 0, deception: 0,
      history: 0, insight: 0, intimidation: 0, investigation: 0, medicine: 0,
      nature: 0, perception: 0, performance: 0, persuasion: 0, religion: 0,
      sleight_of_hand: 0, stealth: 0, survival: 0,
    },
    hp: { current: maxHp, max: maxHp, temp: 0 },
    deathSaves: { successes: 0, failures: 0 },
    exhaustion: 0,
    inspiration: false,
    conditions: [],
    defenses: { resistances: [], immunities: [], vulnerabilities: [] },
    resources,
    items,
    overrides: {},
  };
}

describe('EDITION_RULES table', () => {
  it('defines both 2014 and 2024 values for every rule key', () => {
    for (const [key, pair] of Object.entries(EDITION_RULES)) {
      expect(pair, `${key} should have 2014`).toHaveProperty('2014');
      expect(pair, `${key} should have 2024`).toHaveProperty('2024');
    }
  });

  it('normalizes ruleset values and computes exhaustion penalty from the table', () => {
    expect(normalizeEdition('2024')).toBe('2024');
    expect(normalizeEdition('2014')).toBe('2014');
    expect(normalizeEdition('homebrew')).toBe('2014');
    expect(normalizeEdition(undefined)).toBe('2014');

    expect(getEditionRule('longRestHitDiceRecovery', '2014')).toBe('half');
    expect(getEditionRule('longRestHitDiceRecovery', '2024')).toBe('all');
    expect(getEditionRule('secondWindShortRestRecovery', '2014')).toBe('all');
    expect(getEditionRule('secondWindShortRestRecovery', '2024')).toBe('one');
    expect(exhaustionD20Penalty(3, '2014')).toBe(0);
    expect(exhaustionD20Penalty(3, '2024')).toBe(-6);
    expect(getEditionRule('asiIsFeat', '2014')).toBe(false);
    expect(getEditionRule('asiIsFeat', '2024')).toBe(true);
    expect(getEditionRule('asiIsFeat', 'homebrew')).toBe(false);
  });

  it('normalizes homebrew consistently across downtime, spells, and weapons', () => {
    expect(getTravelPace('slow', 'homebrew')).toEqual(getTravelPace('slow', '2014'));
    expect(
      spellEffectOf({ category: 'spell', name: 'Barkskin', ruleset: 'homebrew' })
    ).toEqual(spellEffectOf({ category: 'spell', name: 'Barkskin', ruleset: '2014' }));
    expect(srdWeaponValues('Trident', 'homebrew')).toEqual(srdWeaponValues('Trident', '2014'));
  });

  it('defaults weapon mastery from the character ruleset when houseRules is omitted', () => {
    const masterySword: CompendiumEntity = {
      id: 'wpn-longsword-mastery',
      name: 'Longsword',
      source: 'Test',
      ruleset: '2024' as Ruleset,
      category: 'weapon',
      equipped: true,
      weaponMastery: 'Sap',
      weapon: { kind: 'martial', ranged: false, properties: ['versatile'] },
      activities: [
        {
          id: 'atk',
          name: 'Longsword',
          type: 'attack',
          actionEconomy: 'action',
          attackAbility: 'str',
          attackBonusFormula: '@prof + @mod',
          damageFormula: '1d8 + @mod',
          damageType: 'slashing',
        },
      ],
      entries: [],
    };
    const f14 = computeCharacterSheet({ ...buildGoldenCharacter('Fighter', '2014', 1), items: [masterySword] });
    const f24 = computeCharacterSheet({ ...buildGoldenCharacter('Fighter', '2024', 1), items: [masterySword] });
    expect(f14.actionsByEconomy.action.find((a) => a.name === 'Longsword')?.weaponMastery).toBeUndefined();
    expect(f24.actionsByEconomy.action.find((a) => a.name === 'Longsword')?.weaponMastery).toBe('Sap');
  });
});

describe('Golden character matrix (all classes x 2014/2024 x levels 1, 3, 5, 20)', () => {
  for (const def of CLASS_DEFINITIONS) {
    for (const ruleset of EDITIONS) {
      for (const level of TEST_LEVELS) {
        it(`${def.className} (${ruleset}) level ${level}`, () => {
          const raw = buildGoldenCharacter(def.className, ruleset, level);
          const sheet = computeCharacterSheet(raw);

          // Proficiency bonus
          expect(computeProficiencyBonus(level)).toBe(expectedProf(level));
          expect(sheet.proficiencyBonus.final).toBe(expectedProf(level));

          // Max HP (fixed average with CON +2)
          const expectedHp =
            def.hitDie + 2 + (level - 1) * (Math.floor(def.hitDie / 2) + 1 + 2);
          expect(sheet.hp.max).toBe(expectedHp);

          // Unarmored AC
          const expectedAc = def.unarmoredDefense ? 14 : 12;
          expect(sheet.ac.final).toBe(expectedAc);

          // Subclass level
          expect(subclassLevelFor(def.className, ruleset)).toBe(
            expectedSubclassLevel(def.className, ruleset)
          );

          // Spell slots
          const expectedSlots = expectedSlotMaxMap(
            def.className,
            def.casterProgression,
            level,
            ruleset
          );
          const actualSlots = Object.fromEntries(
            raw.resources
              .filter((r) => r.isAutoSpellSlot)
              .map((r) => [r.id, r.max])
          );
          expect(actualSlots).toEqual(expectedSlots);

          // Spend everything, test Short Rest and Long Rest recovery
          const depleted: RawCharacterState = {
            ...raw,
            hp: { current: Math.max(1, raw.hp.max - 10), max: raw.hp.max, temp: 0 },
            resources: raw.resources.map((r) => ({ ...r, current: 0 })),
          };

          const afterShort = applyRestRecovery(depleted, 'short_rest');
          expect(afterShort.hp.current).toBe(depleted.hp.current);
          for (const pool of afterShort.resources) {
            if (pool.recovery === 'short_rest') {
              if (pool.id === 'auto_class_second_wind' && ruleset === '2024') {
                expect(pool.current).toBe(1);
              } else {
                expect(pool.current).toBe(pool.max);
              }
            } else {
              expect(pool.current).toBe(0);
            }
          }

          const afterLong = applyRestRecovery(depleted, 'long_rest');
          expect(afterLong.hp.current).toBe(depleted.hp.max);
          for (const pool of afterLong.resources) {
            if (pool.id === 'hit_dice' && ruleset === '2014') {
              expect(pool.current).toBe(Math.max(1, Math.floor(level / 2)));
            } else if (
              pool.recovery === 'short_rest' ||
              pool.recovery === 'long_rest' ||
              pool.recovery === 'dawn'
            ) {
              expect(pool.current).toBe(pool.max);
            }
          }
        });
      }
    }
  }
});

describe('Past edition-bug regressions', () => {
  it('2014 long rest restores HALF hit dice (min 1); 2024 restores ALL', () => {
    const base = buildGoldenCharacter('Fighter', '2014', 5);
    const spent2014: RawCharacterState = {
      ...base,
      resources: base.resources.map((r) => (r.id === 'hit_dice' ? { ...r, current: 0 } : r)),
    };
    const rest2014 = applyRestRecovery(spent2014, 'long_rest');
    expect(rest2014.resources.find((r) => r.id === 'hit_dice')?.current).toBe(2);

    const base2024 = buildGoldenCharacter('Fighter', '2024', 5);
    const spent2024: RawCharacterState = {
      ...base2024,
      resources: base2024.resources.map((r) => (r.id === 'hit_dice' ? { ...r, current: 0 } : r)),
    };
    const rest2024 = applyRestRecovery(spent2024, 'long_rest');
    expect(rest2024.resources.find((r) => r.id === 'hit_dice')?.current).toBe(5);
  });

  it('2024 Second Wind regains ONE use on a short rest; 2014 regains all', () => {
    const f24 = buildGoldenCharacter('Fighter', '2024', 5);
    const sw24 = f24.resources.find((r) => r.id === 'auto_class_second_wind')!;
    expect(sw24.max).toBe(3);

    const spent24: RawCharacterState = {
      ...f24,
      resources: f24.resources.map((r) =>
        r.id === 'auto_class_second_wind' ? { ...r, current: 0 } : r
      ),
    };
    const rested24 = applyRestRecovery(spent24, 'short_rest');
    expect(rested24.resources.find((r) => r.id === 'auto_class_second_wind')?.current).toBe(1);

    const f14 = buildGoldenCharacter('Fighter', '2014', 5);
    const spent14: RawCharacterState = {
      ...f14,
      resources: f14.resources.map((r) =>
        r.id === 'auto_class_second_wind' ? { ...r, current: 0 } : r
      ),
    };
    const rested14 = applyRestRecovery(spent14, 'short_rest');
    expect(rested14.resources.find((r) => r.id === 'auto_class_second_wind')?.current).toBe(1);
  });

  it('2024 Defense fighting style gives +1 AC in armor and +0 unarmored', () => {
    const defense: CompendiumEntity = {
      id: 'srd24-feat-defense',
      name: 'Defense',
      source: 'SRD 5.2',
      ruleset: '2024' as Ruleset,
      category: 'feat',
      equipped: true,
      modifiers: [{ target: 'ac.bonus', value: 1, condition: 'wearing_armor' }],
      activities: [],
      entries: ['While wearing armor, you gain a +1 bonus to AC.'],
    };
    const chainMail: CompendiumEntity = {
      id: 'srd24-arm-chain-mail',
      name: 'Chain Mail',
      source: 'SRD 5.2',
      ruleset: '2024' as Ruleset,
      category: 'armor',
      equipped: true,
      acFormula: { base: 16, dexCap: 0 },
      activities: [],
      entries: [],
    };
    const base = buildGoldenCharacter('Fighter', '2024', 1);
    const unarmored = computeCharacterSheet({ ...base, items: [defense] });
    const armored = computeCharacterSheet({ ...base, items: [defense, chainMail] });
    expect(unarmored.ac.final).toBe(12);
    expect(armored.ac.final).toBe(17);
  });

  it('2024 subclasses come at level 3 for every class (not 1 or 2)', () => {
    for (const def of CLASS_DEFINITIONS) {
      expect(subclassLevelFor(def.className, '2024')).toBe(3);
    }
    expect(subclassLevelFor('Cleric', '2014')).toBe(1);
    expect(subclassLevelFor('Sorcerer', '2014')).toBe(1);
    expect(subclassLevelFor('Warlock', '2014')).toBe(1);
    expect(subclassLevelFor('Druid', '2014')).toBe(2);
    expect(subclassLevelFor('Wizard', '2014')).toBe(2);
  });

  it('2024 magic weapons apply their +N bonus to attack and damage', () => {
    const plus2Sword: CompendiumEntity = {
      id: 'srd24-wpn-longsword-2',
      name: 'Longsword +2',
      source: 'SRD 5.2',
      ruleset: '2024' as Ruleset,
      category: 'weapon',
      equipped: true,
      magicBonus: 2,
      weapon: { kind: 'martial', ranged: false, properties: ['versatile'] },
      activities: [
        {
          id: 'atk',
          name: 'Longsword +2',
          type: 'attack',
          actionEconomy: 'action',
          attackAbility: 'str',
          attackBonusFormula: '@prof + @mod',
          damageFormula: '1d8 + @mod',
          damageType: 'slashing',
        },
      ],
      entries: [],
    };
    const base = buildGoldenCharacter('Fighter', '2024', 1);
    const sheet = computeCharacterSheet({ ...base, items: [plus2Sword] });
    const action = sheet.actionsByEconomy.action.find((a) => a.name.includes('Longsword'))!;
    // Level 1 Fighter: +2 prof + 2 STR + 2 magicBonus = +6 to hit, +4 damage
    expect(action.computedAttackBonus).toBe(6);
    expect(action.computedDamage).toContain('+ 4');
  });
});
