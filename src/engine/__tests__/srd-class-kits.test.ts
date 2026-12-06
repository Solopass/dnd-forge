import { beforeAll, describe, expect, it } from 'vitest';
import { CompendiumEntity } from '../../types/compendium';
import { Ruleset } from '../../types/core';
import { buildCharacterFromPreset, planSrdClassFeatures, previewStartingKit } from '../classes';
import { loadCustomRepoEntities } from '../custom-content-loader';
import { SRD_CLASS_FEATURES, srdClassFeatureIds } from '../srd-class-features';
import { SRD_BACKGROUND_KITS, SRD_CLASS_KITS } from '../srd-starting-kits';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';

let pool: CompendiumEntity[] = [];
let ids = new Set<string>();

beforeAll(async () => {
  pool = await loadCustomRepoEntities();
  ids = new Set([...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...pool].map((e) => e.id));
});

function make(className: string, level: number, ruleset: Ruleset, backgroundName = 'Outlander', speciesName = 'Half-Orc') {
  return buildCharacterFromPreset({ id: 'c1', name: 'T', className, level, speciesName, backgroundName, ruleset }, pool);
}
const count = (char: ReturnType<typeof make>, name: string) =>
  char.items.filter((i) => i.name.toLowerCase() === name.toLowerCase()).length;
const has = (char: ReturnType<typeof make>, name: string) => count(char, name) > 0;
const qty = (char: ReturnType<typeof make>, name: string) =>
  char.items.find((i) => i.name.toLowerCase() === name.toLowerCase())?.quantity ?? 1;

describe('SRD class feature table and kits point at real entries', () => {
  it('every feature id exists in the matching built-in JSON', () => {
    const missing: string[] = [];
    for (const cls of Object.keys(SRD_CLASS_FEATURES)) {
      for (const ruleset of ['2014', '2024'] as const) {
        for (const id of srdClassFeatureIds(cls, ruleset, 1, 20)) {
          if (!ids.has(id)) missing.push(id);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('every kit item exists', () => {
    const missing: string[] = [];
    for (const row of Object.values(SRD_CLASS_KITS)) {
      for (const kit of Object.values(row)) for (const k of kit.equipment) if (!ids.has(k.id)) missing.push(k.id);
    }
    for (const row of Object.values(SRD_BACKGROUND_KITS)) {
      for (const kit of Object.values(row)) for (const k of kit?.equipment ?? []) if (!ids.has(k.id)) missing.push(k.id);
    }
    expect(missing).toEqual([]);
  });

  it('covers the 12 SRD classes in both rulesets and every level 1 has at least one feature', () => {
    expect(Object.keys(SRD_CLASS_FEATURES).sort()).toEqual(
      ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard']
    );
    for (const cls of Object.keys(SRD_CLASS_FEATURES)) {
      for (const ruleset of ['2014', '2024'] as const) {
        expect(srdClassFeatureIds(cls, ruleset, 1, 1).length).toBeGreaterThan(0);
        expect(SRD_CLASS_KITS[cls]?.[ruleset]).toBeDefined();
      }
    }
  });

  it('each id maps to a feature whose class block it was taken from (names spot check)', () => {
    const byId = new Map(pool.map((e) => [e.id, e.name]));
    expect(byId.get('srd14-ftr-action-surge-1-use')).toMatch(/Action Surge/);
    expect(byId.get('srd24-ftr-arcane-recovery')).toBe('Arcane Recovery');
    expect(byId.get('srd14-ftr-extra-attack-2')).toMatch(/Extra Attack/);
    expect(byId.get('srd14-ftr-extra-attack-4')).toMatch(/Extra Attack/);
  });
});

describe('level 1 and up characters', () => {
  for (const ruleset of ['2014', '2024'] as const) {
    it(`${ruleset} level-1 Fighter has Fighting Style and Second Wind, no Action Surge`, () => {
      const f = make('Fighter', 1, ruleset);
      expect(has(f, 'Fighting Style')).toBe(true);
      expect(count(f, 'Second Wind')).toBe(1);
      expect(f.items.some((i) => /action surge/i.test(i.name))).toBe(false);
    });

    it(`${ruleset} level-2 Fighter has Action Surge once`, () => {
      const f = make('Fighter', 2, ruleset);
      expect(f.items.filter((i) => /action surge/i.test(i.name))).toHaveLength(1);
    });

    it(`${ruleset} level-5 Fighter has Extra Attack once, from the Fighter block`, () => {
      const f = make('Fighter', 5, ruleset);
      const extra = f.items.filter((i) => /extra attack/i.test(i.name));
      expect(extra).toHaveLength(1);
      expect(extra[0]!.id).toBe(ruleset === '2014' ? 'srd14-ftr-extra-attack-2' : 'srd24-ftr-extra-attack-2');
    });

    it(`${ruleset} level-11 Fighter still has one Extra Attack row (the newest)`, () => {
      const f = make('Fighter', 11, ruleset);
      expect(f.items.filter((i) => /extra attack/i.test(i.name))).toHaveLength(1);
    });

    it(`${ruleset} level-1 Wizard has Spellcasting and Arcane Recovery`, () => {
      const w = make('Wizard', 1, ruleset);
      expect(w.items.some((i) => /^spellcasting/i.test(i.name))).toBe(true);
      expect(has(w, 'Arcane Recovery')).toBe(true);
    });

    it(`${ruleset} Barbarian has Rage and Unarmored Defense once`, () => {
      const b = make('Barbarian', 1, ruleset);
      expect(count(b, 'Rage')).toBe(1);
      expect(b.items.filter((i) => /^unarmored defense/i.test(i.name))).toHaveLength(1);
    });

    it(`${ruleset} Monk gets one Unarmored Defense and Rogue one Sneak Attack`, () => {
      expect(make('Monk', 1, ruleset).items.filter((i) => /^unarmored defense/i.test(i.name))).toHaveLength(1);
      expect(make('Rogue', 3, ruleset).items.filter((i) => /^sneak attack/i.test(i.name))).toHaveLength(1);
    });

    it(`${ruleset} proficiencies are filled for every SRD class`, () => {
      for (const cls of Object.keys(SRD_CLASS_FEATURES)) {
        const c = make(cls, 1, ruleset);
        const p = c.structuredProficiencies!;
        expect(p.weapons.length).toBeGreaterThan(0);
        if (!['Monk', 'Sorcerer', 'Wizard'].includes(cls)) expect(p.armor.length).toBeGreaterThan(0);
      }
    });
  }

  it('level-1 2014 Barbarian: Handaxe x2, Javelin x4, Explorer\'s Pack, proficiencies', () => {
    const b = make('Barbarian', 1, '2014');
    expect(qty(b, 'Handaxe')).toBe(2);
    expect(qty(b, 'Javelin')).toBe(4);
    expect(has(b, "Explorer's Pack")).toBe(true);
    expect(b.structuredProficiencies?.armor).toContain('Shields');
    expect(b.structuredProficiencies?.weapons).toContain('Martial weapons');
  });

  it('level-1 2024 Barbarian has Rage once, Unarmored Defense once, Weapon Mastery, Handaxes, Explorer\'s Pack, gold', () => {
    const b = make('Barbarian', 1, '2024');
    expect(count(b, 'Rage')).toBe(1);
    expect(b.items.filter((i) => /^unarmored defense/i.test(i.name))).toHaveLength(1);
    expect(has(b, 'Weapon Mastery')).toBe(true);
    expect(qty(b, 'Handaxe')).toBe(4);
    expect(has(b, "Explorer's Pack")).toBe(true);
    expect(b.currency?.gp).toBe(15);
  });

  it('adds background equipment and gold for an SRD background', () => {
    const f = make('Fighter', 1, '2024', 'Soldier');
    expect(has(f, 'Healer\'s Kit')).toBe(true);
    expect(f.currency?.gp).toBe(4 + 14);
    const none = make('Fighter', 1, '2024', 'Outlander');
    expect(none.currency?.gp).toBe(4);
  });

  it('equips one armor and one shield at most', () => {
    for (const cls of Object.keys(SRD_CLASS_FEATURES)) {
      for (const ruleset of ['2014', '2024'] as const) {
        const c = make(cls, 1, ruleset);
        expect(c.items.filter((i) => i.category === 'armor' && i.equipped).length).toBeLessThanOrEqual(1);
        expect(c.items.filter((i) => i.category === 'shield' && i.equipped).length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('every kit item lands on the sheet', () => {
    for (const cls of Object.keys(SRD_CLASS_KITS)) {
      for (const ruleset of ['2014', '2024'] as const) {
        const c = make(cls, 1, ruleset);
        for (const k of SRD_CLASS_KITS[cls]![ruleset].equipment) {
          expect(c.items.some((i) => i.id === k.id), `${cls} ${ruleset} ${k.id}`).toBe(true);
        }
      }
    }
  });

  it('does not add class features for Artificer or unknown classes', () => {
    const c = make('Artificer', 3, '2014');
    expect(c.items.some((i) => i.id.startsWith('srd14-ftr-'))).toBe(false);
    expect(c.currency?.gp ?? 0).toBe(0);
  });
});

describe('planSrdClassFeatures (level-up)', () => {
  const poolMap = () => new Map(pool.map((e) => [e.id, e]));

  it('a growing feature replaces its earlier row of the same class', () => {
    const l8 = make('Barbarian', 8, '2014');
    const plan = planSrdClassFeatures('Barbarian', '2014', 9, 9, l8.items, poolMap());
    expect(plan.add.map((e) => e.id)).toEqual(['srd14-ftr-brutal-critical-1-die']);
    const l13 = make('Barbarian', 12, '2014');
    const next = planSrdClassFeatures('Barbarian', '2014', 13, 13, l13.items, poolMap());
    expect(next.add.map((e) => e.id)).toEqual(['srd14-ftr-brutal-critical-2-dice']);
    expect(next.removeIds).toEqual(['srd14-ftr-brutal-critical-1-die']);
  });

  it('does not duplicate a feature the sheet already has', () => {
    const f = make('Fighter', 5, '2024');
    const plan = planSrdClassFeatures('Fighter', '2024', 5, 5, f.items, poolMap());
    expect(plan.add).toEqual([]);
  });

  it('mystic arcanum rows stack', () => {
    const w = make('Warlock', 13, '2014');
    expect(w.items.filter((i) => /^mystic arcanum/i.test(i.name))).toHaveLength(2);
  });
});

describe('previewStartingKit', () => {
  it('lists features, gear, gold and proficiencies for the dialog', () => {
    const p = previewStartingKit({ className: 'Fighter', level: 1, ruleset: '2024', backgroundName: 'Soldier' }, pool);
    expect(p.features).toEqual(expect.arrayContaining(['Fighting Style', 'Second Wind']));
    expect(p.features).not.toContain('Action Surge');
    expect(p.equipment.find((e) => e.name === 'Javelin')?.quantity).toBe(8);
    expect(p.gold).toBe(18);
    expect(p.armor).toContain('Heavy armor');
  });

  it('matches what the built character gets', () => {
    const p = previewStartingKit({ className: 'Barbarian', level: 3, ruleset: '2014', backgroundName: 'Acolyte' }, pool);
    const c = make('Barbarian', 3, '2014', 'Acolyte');
    for (const name of p.features) expect(has(c, name), name).toBe(true);
    for (const e of p.equipment) expect(qty(c, e.name)).toBe(e.quantity);
  });

  it('is empty for a class with no SRD kit', () => {
    const p = previewStartingKit({ className: 'Artificer', level: 1, ruleset: '2014', backgroundName: 'Sage' }, pool);
    expect(p.equipment).toEqual([]);
    expect(p.features).toEqual([]);
  });
});

describe('2024 kits use the SRD 5.2 weapons and armor', () => {
  it('every 2024 weapon, armor and shield is an srd24-gear entry that can attack or give AC', () => {
    const byId = new Map(pool.map((e) => [e.id, e]));
    let weapons = 0;
    let armor = 0;
    for (const [cls, row] of Object.entries(SRD_CLASS_KITS)) {
      for (const k of row['2024'].equipment) {
        expect(k.id, `${cls}: ${k.id}`).not.toMatch(/^(srd-wpn-|srd-arm-|srd14-wpn-)/);
        const e = byId.get(k.id);
        if (e?.category === 'weapon') {
          weapons++;
          expect(e.activities[0]?.type, k.id).toBe('attack');
          expect(e.weaponMastery, k.id).toBeDefined();
        }
        if (e?.category === 'armor') {
          armor++;
          expect(e.acFormula, k.id).toBeDefined();
        }
        if (e?.category === 'shield') expect(e.acFlatBonus, k.id).toBe(2);
      }
    }
    expect(weapons).toBeGreaterThan(15);
    expect(armor).toBeGreaterThan(3);
  });

  it('a new 2024 Fighter carries a Greatsword with its Graze mastery and Chain Mail with its AC rule', () => {
    const f = make('Fighter', 1, '2024');
    const sword = f.items.find((i) => i.name === 'Greatsword');
    expect(sword?.weaponMastery).toBe('Graze');
    expect(f.items.find((i) => i.name === 'Chain Mail')?.acFormula).toEqual({ base: 16, dexCap: 0 });
  });
});
