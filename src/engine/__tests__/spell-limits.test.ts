import { describe, expect, it } from 'vitest';
import { computeSpellLimits } from '../spell-limits';
import { computeCharacterSheet, createBlankCharacter } from '../rules-math';
import { isEntityActive } from '../rules-math-helpers';
import { buildSheetModel, pickSpellsForCards } from '../print-model';
import { ClassLevel } from '../../types/character';

const mods = { str: 0, dex: 0, con: 0, int: 3, wis: 2, cha: 4 };
const cls = (className: string, level: number, casterProgression: ClassLevel['casterProgression'] = 'full'): ClassLevel => ({
  className, level, hitDie: 8, casterProgression,
});

describe('computeSpellLimits', () => {
  it('2014 prepared casters: level + modifier, paladin half level', () => {
    expect(computeSpellLimits([cls('Wizard', 5)], mods, '2014').maxPrepared).toBe(8);
    expect(computeSpellLimits([cls('Cleric', 3)], mods, '2014').maxPrepared).toBe(5);
    expect(computeSpellLimits([cls('Paladin', 5, 'half')], mods, '2014').maxPrepared).toBe(2 + 4);
    expect(computeSpellLimits([cls('Fighter', 5, 'none')], mods, '2014').maxPrepared).toBeNull();
  });

  it('2014 known casters get spells known and cantrips, not a prepared limit', () => {
    const sorc = computeSpellLimits([cls('Sorcerer', 5)], mods, '2014');
    expect(sorc).toEqual({ maxPrepared: null, maxKnown: 6, maxCantrips: 5 });
    expect(computeSpellLimits([cls('Bard', 1)], mods, '2014')).toEqual({ maxPrepared: null, maxKnown: 4, maxCantrips: 2 });
    expect(computeSpellLimits([cls('Warlock', 10, 'pact')], mods, '2014').maxKnown).toBe(10);
    const ranger = computeSpellLimits([cls('Ranger', 5, 'half')], mods, '2014');
    expect(ranger.maxKnown).toBe(4);
    expect(ranger.maxCantrips).toBeNull();
  });

  it('2024 uses the prepared tables for every caster and no known limit', () => {
    const w = computeSpellLimits([cls('Wizard', 5)], mods, '2024');
    expect(w).toEqual({ maxPrepared: 9, maxKnown: null, maxCantrips: 4 });
    expect(computeSpellLimits([cls('Sorcerer', 1)], mods, '2024').maxPrepared).toBe(2);
    expect(computeSpellLimits([cls('Paladin', 5, 'half')], mods, '2024').maxPrepared).toBe(6);
    expect(computeSpellLimits([cls('Warlock', 20, 'pact')], mods, '2024').maxPrepared).toBe(15);
  });

  it('table spot checks at level 20', () => {
    expect(computeSpellLimits([cls('Bard', 20)], mods, '2014').maxKnown).toBe(22);
    expect(computeSpellLimits([cls('Wizard', 20)], mods, '2024').maxPrepared).toBe(25);
    expect(computeSpellLimits([cls('Sorcerer', 20)], mods, '2014').maxCantrips).toBe(6);
  });

  it('sums over a multiclass', () => {
    expect(computeSpellLimits([cls('Wizard', 3), cls('Cleric', 2)], mods, '2014').maxPrepared).toBe(3 + 3 + 2 + 2);
  });
});

describe('spell limits on the resolved sheet', () => {
  it('counts cantrips and known spells and exposes the limits', () => {
    const pc = createBlankCharacter('c1', 'Sorc');
    pc.ruleset = '2014';
    pc.classes = [cls('Sorcerer', 1)];
    const spell = (id: string, lvl: number) => ({
      id, name: id, source: 'SRD', ruleset: '2014' as const, category: 'spell' as const, spellLevel: lvl, activities: [], entries: [],
    });
    pc.items = [spell('a', 0), spell('b', 0), spell('c', 1), spell('d', 1), spell('e', 1)];
    const sc = computeCharacterSheet(pc).spellcasting;
    expect([sc.cantripCount, sc.maxCantrips, sc.knownCount, sc.maxKnown]).toEqual([2, 4, 3, 2]);
    expect(sc.maxPrepared).toBeNull();
  });

  it('excludes gear-granted spells (excludeFromSpellLimits) from prepared, known, and cantrip counts', () => {
    const pc = createBlankCharacter('c2', 'Wiz');
    pc.ruleset = '2014';
    pc.classes = [cls('Wizard', 3)];
    pc.items = [
      { id: 'c1', name: 'Fire Bolt', source: 'SRD', ruleset: '2014', category: 'spell', spellLevel: 0, activities: [], entries: [] },
      { id: 'c2', name: 'Light', source: 'Wand', ruleset: '2014', category: 'spell', spellLevel: 0, excludeFromSpellLimits: true, activities: [], entries: [] },
      { id: 's1', name: 'Shield', source: 'SRD', ruleset: '2014', category: 'spell', spellLevel: 1, prepared: true, activities: [], entries: [] },
      { id: 's2', name: 'Misty Step', source: 'Staff of Steps', ruleset: '2014', category: 'spell', spellLevel: 2, prepared: true, excludeFromSpellLimits: true, activities: [], entries: [] },
      { id: 's3', name: 'Magic Missile', source: 'Subclass', ruleset: '2014', category: 'spell', spellLevel: 1, alwaysPrepared: true, activities: [], entries: [] },
    ];
    const sc = computeCharacterSheet(pc).spellcasting;
    expect(sc.cantripCount).toBe(1);
    expect(sc.knownCount).toBe(1);
    expect(sc.preparedCount).toBe(1);
  });

  it('treats gear-exempt spells as active and printed even when prepared is false', () => {
    const pc = createBlankCharacter('c3', 'Wiz');
    pc.ruleset = '2014';
    pc.classes = [cls('Wizard', 3)];
    const gearSpell = {
      id: 'g1',
      name: 'Wand Shield',
      source: 'Wand',
      ruleset: '2014' as const,
      category: 'spell' as const,
      spellLevel: 1,
      prepared: false,
      excludeFromSpellLimits: true,
      activities: [],
      entries: [],
    };
    pc.items = [gearSpell];
    expect(isEntityActive(gearSpell)).toBe(true);
    expect(pickSpellsForCards(pc, false).map((s) => s.id)).toEqual(['g1']);
    const model = buildSheetModel(pc, computeCharacterSheet(pc), { includeUnprepared: false });
    expect(model.spellcasting?.levels[0]?.spells.map((s) => s.name)).toEqual(['Wand Shield']);
  });
});
