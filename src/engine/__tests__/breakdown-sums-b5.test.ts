import { describe, expect, it } from 'vitest';
import { SEED_CHARACTER } from '../../state/seed';
import type { ClassLevel, RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import { computeFixedMaxHp } from '../classes';
import { computeCharacterSheet } from '../rules-math';

const cls = (className: string, level: number, hitDie: ClassLevel['hitDie'], casterProgression: ClassLevel['casterProgression'], extra: Partial<ClassLevel> = {}): ClassLevel => ({ className, level, hitDie, casterProgression, ...extra });

const sheetOf = (over: Partial<RawCharacterState> = {}): RawCharacterState => ({
  ...structuredClone(SEED_CHARACTER),
  classes: [cls('Fighter', 5, 10, 'none')],
  baseAbilities: { str: 14, dex: 12, con: 14, int: 10, wis: 12, cha: 8 },
  bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
  items: [],
  overrides: {},
  wildShapeForm: undefined,
  ...over,
});

const tough: CompendiumEntity = {
  id: 'feat-tough', name: 'Tough', category: 'feat', source: 'Test', ruleset: '2014', activities: [], entries: [], equipped: true,
  modifiers: [{ target: 'hp.perLevel', value: 2 }],
} as unknown as CompendiumEntity;

function check(raw: RawCharacterState) {
  const sheet = computeCharacterSheet(raw);
  const bd = sheet.breakdowns;
  expect(bd['hp.max']!.total).toBe(raw.hp.max);
  for (const [k, b] of Object.entries(bd)) expect(b!.parts.reduce((n, p) => n + p.applied, 0), k).toBe(b!.total);
  if (sheet.spellcasting.maxPrepared !== null) expect(bd['spells.prepared']!.total).toBe(sheet.spellcasting.maxPrepared);
  if (sheet.spellcasting.effectiveCasterLevel > 0) expect(bd['caster.level']!.total).toBe(sheet.spellcasting.effectiveCasterLevel);
  expect(bd['carry.capacity']!.total).toBe(sheet.carry.capacity);
  return sheet;
}

describe('breakdown sums: HP, slots, limits, carry', () => {
  it('fixed max HP: first-level die, average later levels, CON per level; no remainder part', () => {
    const classes = [cls('Fighter', 5, 10, 'none')];
    const hp = computeFixedMaxHp(classes, 14);
    const sheet = check(sheetOf({ classes, hp: { current: hp, max: hp, temp: 0 } }));
    expect(sheet.breakdowns['hp.max']!.parts.map((p) => p.label)).toEqual(['Fighter level 1', 'Fighter levels 2-5', 'CON modifier']);
    expect(sheet.breakdowns['hp.max']!.total).toBe(10 + 4 * 6 + 2 * 5);
  });

  it('Tough is +2 x level as its own line', () => {
    const classes = [cls('Fighter', 5, 10, 'none')];
    const hp = computeFixedMaxHp(classes, 14, [tough]);
    const sheet = check(sheetOf({ classes, items: [tough], hp: { current: hp, max: hp, temp: 0 } }));
    const line = sheet.breakdowns['hp.max']!.parts.find((p) => p.label === 'Tough')!;
    expect(line.value).toBe(10);
    expect(hp).toBe(computeFixedMaxHp(classes, 14) + 10);
  });

  it('a rolled or hand-edited maximum shows as its own remainder line', () => {
    const sheet = check(sheetOf({ hp: { current: 50, max: 50, temp: 0 } }));
    const last = sheet.breakdowns['hp.max']!.parts.at(-1)!;
    expect(last.label).toBe('Rolled or edited by hand');
    expect(last.value).toBe(50 - computeFixedMaxHp([cls('Fighter', 5, 10, 'none')], 14));
  });

  it('multiclass, Draconic Sorcerer and a very low CON still add up', () => {
    const classes = [cls('Sorcerer', 3, 6, 'full', { subclassName: 'Draconic Bloodline' }), cls('Wizard', 2, 6, 'full')];
    for (const con of [3, 10, 20]) {
      const raw = sheetOf({ classes, baseAbilities: { str: 8, dex: 12, con, int: 14, wis: 10, cha: 16 } });
      const hp = computeFixedMaxHp(classes, con);
      check({ ...raw, hp: { current: hp, max: hp, temp: 0 } });
    }
  });

  it('caster level: parts per class, Wizard 3 + Paladin 4 = 5 on 2014 (half rounded down)', () => {
    const sheet = check(sheetOf({ ruleset: '2014', classes: [cls('Wizard', 3, 6, 'full'), cls('Paladin', 4, 10, 'half')] }));
    expect(sheet.breakdowns['caster.level']!.parts.map((p) => p.value)).toEqual([3, 2]);
    expect(sheet.breakdowns['caster.level']!.total).toBe(5);
  });

  it('caster level matches for single half casters on both rulesets', () => {
    check(sheetOf({ ruleset: '2014', classes: [cls('Ranger', 1, 10, 'half')] }));
    check(sheetOf({ ruleset: '2024', classes: [cls('Ranger', 1, 10, 'half')] }));
    check(sheetOf({ ruleset: '2014', classes: [cls('Eldritch Knight', 7, 10, 'third')] }));
  });

  it('prepared limit: 2014 level + ability (half for paladin) and the 2024 table', () => {
    const w14 = check(sheetOf({ ruleset: '2014', classes: [cls('Wizard', 5, 6, 'full'), cls('Paladin', 4, 10, 'half')], baseAbilities: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 14 } }));
    expect(w14.breakdowns['spells.prepared']!.parts.map((p) => p.value)).toEqual([8, 4]);
    expect(w14.breakdowns['spells.prepared']!.parts[0]!.detail).toBe('level 5 + INT 3');
    const c24 = check(sheetOf({ ruleset: '2024', classes: [cls('Cleric', 5, 8, 'full')] }));
    expect(c24.breakdowns['spells.prepared']!.parts[0]).toMatchObject({ value: 9, detail: 'class table' });
  });

  it('carry capacity: STR x 15, with a size line when it is not Medium', () => {
    const m = check(sheetOf());
    expect(m.breakdowns['carry.capacity']!.parts.map((p) => p.label)).toEqual(['STR × 15']);
    const l = check(sheetOf({ details: { ...SEED_CHARACTER.details, size: 'Large' } }));
    expect(l.breakdowns['carry.capacity']!.total).toBe(14 * 15 * 2);
    expect(l.breakdowns['carry.capacity']!.parts[1]!.label).toBe('Size (Large) ×2');
  });
});

describe('pool maximum source', () => {
  it('automatic pools say where their maximum comes from', async () => {
    const { syncClassResourcePools } = await import('../classes');
    const { syncSpellSlotPools } = await import('../rules-math');
    const classes = [cls('Barbarian', 5, 12, 'none')];
    const pools = syncClassResourcePools(classes, [], undefined, [], '2014');
    expect(pools.find((p) => p.id === 'hit_dice')!.maxSource).toBe('One hit die per level (5)');
    expect(pools.find((p) => p.id === 'auto_class_rage')?.maxSource).toBe('Barbarian level 5');
    const slots = syncSpellSlotPools([cls('Wizard', 3, 6, 'full')], [], '2014');
    expect(slots[0]!.maxSource).toBe('Caster level 3 (slot table)');
  });
});
