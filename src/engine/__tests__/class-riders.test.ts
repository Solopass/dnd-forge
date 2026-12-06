import { describe, expect, it } from 'vitest';
import {
  BUILTIN_RIDERS,
  builtinRiderFor,
  resolveRider,
  resolveRiderFormula,
  riderApplies,
  ridersFor,
  scaleValue,
  spendDice,
  isUsableRider,
} from '../class-riders';
import { createBlankCharacter } from '../rules-math';
import { RIDER_MAX_DICE } from '../content-vocabulary';
import { sanitizeEntity } from '../import-normalize';
import type { RawCharacterState, ResolvedActivity } from '../../types/character';
import type { CompendiumEntity, RiderDef } from '../../types/compendium';

function char(classes: Array<[string, number]>, items: Array<Partial<CompendiumEntity> & { name: string }> = []): RawCharacterState {
  const c = createBlankCharacter('pc-1', 'Test');
  c.classes = classes.map(([className, level]) => ({ className, level, hitDie: 8, casterProgression: 'none' }));
  c.items = items.map((it, i) => ({ id: `it-${i}`, source: 'test', ruleset: '2014', category: 'feature', activities: [], entries: [], ...it }) as CompendiumEntity);
  return c;
}

const act = (extra: Partial<ResolvedActivity> = {}): ResolvedActivity => ({
  id: 'a1', name: 'Longsword', type: 'attack', actionEconomy: 'action', parentItemId: 'p', parentItemName: 'Longsword',
  concentration: false, computedAttackBonus: 5, computedSaveDc: null, computedDamage: '1d8+3', ...extra,
});

const rule = (id: string) => BUILTIN_RIDERS.find((r) => r.rider.id === id)!.rider;

describe('scale and formulas', () => {
  it('Rage is +2 / +3 / +4 at Barbarian level 1 / 9 / 16', () => {
    const lvl = (n: number) => scaleValue(rule('rage'), [{ className: 'Barbarian', level: n }]);
    expect([lvl(1), lvl(8), lvl(9), lvl(15), lvl(16), lvl(20)]).toEqual(['2', '2', '3', '3', '4', '4']);
    expect(scaleValue(rule('rage'), [])).toBe('2');
  });
  it('Sneak Attack is ceil(rogue level / 2) d6, and uses the total level for a non-rogue', () => {
    const lvl = (n: number) => scaleValue(rule('sneak-attack'), [{ className: 'Rogue', level: n }]);
    for (let n = 1; n <= 20; n++) expect(lvl(n)).toBe(`${Math.ceil(n / 2)}d6`);
    expect(scaleValue(rule('sneak-attack'), [{ className: 'Fighter', level: 7 }], 7)).toBe('4d6');
    expect(scaleValue(rule('sneak-attack'), [{ className: 'Fighter', level: 6 }, { className: 'Rogue', level: 3 }], 9)).toBe('2d6');
  });
  it('class levels are summed over entries of the same class', () => {
    expect(scaleValue(rule('rage'), [{ className: 'barbarian', level: 5 }, { className: 'Barbarian', level: 4 }])).toBe('3');
  });
  it('@scale is replaced in a formula', () => {
    expect(resolveRiderFormula(rule('rage'), '@scale+1', [{ className: 'Barbarian', level: 9 }])).toBe('3+1');
    expect(resolveRider(rule('rage'), [{ className: 'Barbarian', level: 9 }], 'Rage').valueText).toBe('+3');
    expect(resolveRider(rule('bless'), [], 'Bless').valueText).toBe('+1d4');
    expect(resolveRider(rule('sneak-attack'), [{ className: 'Rogue', level: 5 }], 'Sneak Attack').valueText).toBe('+3d6');
  });
  it('Divine Smite dice: 2d8 at 1st, +1d8 per level, at most 5d8', () => {
    const spend = rule('divine-smite').spend!;
    expect([1, 2, 3, 4, 5, 6].map((l) => spendDice(spend, l))).toEqual(['2d8', '3d8', '4d8', '5d8', '5d8', '5d8']);
  });
});

describe('which attacks a rider applies to', () => {
  const sword = act();
  const shortbow = act({ name: 'Shortbow' });
  const spell = act({ name: 'Fire Bolt', spellMeta: {} });
  const rapier = act({ name: 'Rapier', weaponRanged: false, weaponProperties: ['finesse'] });
  const club = act({ name: 'Club', weaponRanged: false, weaponProperties: ['light'] });
  const sling = act({ name: 'Sling', weaponRanged: true, weaponProperties: ['ammunition'] });
  const save = act({ type: 'save', computedAttackBonus: null });
  const on = (t: RiderDef['appliesTo'][number], a: ResolvedActivity) => riderApplies({ appliesTo: [t] }, a);

  it('melee, ranged and any weapon attack', () => {
    expect(on('melee_weapon_attack', sword)).toBe(true);
    expect(on('melee_weapon_attack', shortbow)).toBe(false);
    expect(on('ranged_weapon_attack', shortbow)).toBe(true);
    expect(on('weapon_attack', spell)).toBe(false);
    expect(on('spell_attack', spell)).toBe(true);
    expect(on('any_attack', spell)).toBe(true);
    expect(on('any_attack', save)).toBe(false);
  });
  it('finesse or ranged: a rapier and a bow yes, a club no, a weapon with no data yes', () => {
    expect(on('finesse_or_ranged_weapon_attack', rapier)).toBe(true);
    expect(on('finesse_or_ranged_weapon_attack', sling)).toBe(true);
    expect(on('finesse_or_ranged_weapon_attack', club)).toBe(false);
    expect(on('finesse_or_ranged_weapon_attack', sword)).toBe(true);
    expect(on('finesse_or_ranged_weapon_attack', spell)).toBe(false);
  });
});

describe('ridersFor', () => {
  it('a plain fighter has none', () => {
    expect(ridersFor(char([['Fighter', 5]], [{ name: 'Second Wind' }, { name: 'Longsword', category: 'weapon' }]))).toEqual([]);
  });
  it('class levels give Rage, Sneak and Smite without an entry; toggles come before spend riders', () => {
    const ids = ridersFor(char([['Barbarian', 1], ['Rogue', 1], ['Paladin', 1]])).map((r) => r.id);
    expect(ids).toEqual(['rage', 'sneak-attack', 'divine-smite']);
  });
  it('an entry with its own rider wins over the built-in one by name, and the id de-duplicates', () => {
    const own: RiderDef = { id: 'rage', label: 'Fury', mode: 'toggle', appliesTo: ['melee_weapon_attack'], damageBonus: '5' };
    const list = ridersFor(char([['Barbarian', 3]], [{ name: 'Rage', rider: own }]));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ label: 'Fury', valueText: '+5', sourceName: 'Rage' });
  });
  it('old copies without a rider are found by name, with the ruleset respected for Divine Smite', () => {
    expect(ridersFor(char([['Fighter', 2]], [{ name: 'Bless', category: 'spell' }, { name: "Hunter's Mark", category: 'spell' }, { name: 'Hex', category: 'spell' }])).map((r) => r.id)).toEqual(['bless', 'hunters-mark', 'hex']);
    expect(ridersFor(char([['Fighter', 2]], [{ name: 'Divine Smite', ruleset: '2024', category: 'spell' }]))).toEqual([]);
    expect(ridersFor(char([['Fighter', 2]], [{ name: 'Divine Smite', ruleset: '2014' }])).map((r) => r.id)).toEqual(['divine-smite']);
  });
  it('a pack rider on a feat gives a toggle', () => {
    const storm: RiderDef = { id: 'p:storm', label: 'Storm Fury', mode: 'toggle', appliesTo: ['melee_weapon_attack'], damageBonus: '1d6', damageType: 'lightning' };
    const list = ridersFor(char([['Fighter', 2]], [{ name: 'Storm Fury', category: 'feat', rider: storm }]));
    expect(list.map((r) => [r.id, r.valueText])).toEqual([['p:storm', '+1d6']]);
  });
  it('Bless shows for a toggle that is on or a Bless effect', () => {
    expect(ridersFor(char([['Fighter', 1]]), { activeIds: ['bless'] }).map((r) => r.id)).toEqual(['bless']);
  });
});

describe('built-in table', () => {
  it('Hunter\'s Mark differs by ruleset, Divine Smite has no 2024 rider', () => {
    expect(builtinRiderFor("Hunter's Mark", '2014')?.appliesTo).toEqual(['weapon_attack']);
    expect(builtinRiderFor("Hunter's Mark", '2024')?.damageType).toBe('force');
    expect(builtinRiderFor('Divine Smite', '2024')).toBeUndefined();
    expect(builtinRiderFor('Divine Smite', '2014')?.mode).toBe('spend');
    expect(builtinRiderFor("Paladin's Smite", '2024')).toBeUndefined();
  });
});

describe('review fixes: bad data never breaks the sheet', () => {
  it('a malformed rider on a sheet copy is ignored (the name fallback still works), with no throw', () => {
    const junk = { id: 'rage', label: 'Rage', mode: 'toggle', appliesTo: 'all', damageBonus: '1d6' } as unknown as RiderDef;
    const evil = { id: 'x', label: 'X', mode: 'toggle', appliesTo: ['any_attack'], damageBonus: '9999d6' } as RiderDef;
    expect(isUsableRider(junk)).toBe(false);
    expect(isUsableRider(evil)).toBe(false);
    expect(isUsableRider(null)).toBe(false);
    const list = ridersFor(char([['Fighter', 9]], [{ name: 'Rage', rider: junk }, { name: 'Evil', rider: evil }]));
    expect(list.map((r) => r.id)).toEqual(['rage']);
  });
  it('a 2024 Paladin gets no 2014 Divine Smite button from class levels', () => {
    const c = char([['Paladin', 5]]);
    c.ruleset = '2024';
    expect(ridersFor(c).map((r) => r.id)).not.toContain('divine-smite');
    expect(ridersFor(char([['Paladin', 5]])).map((r) => r.id)).toContain('divine-smite');
  });
  it('spendDice is capped at the dice limit', () => {
    const big: RiderDef = { id: 'b', label: 'B', mode: 'spend', appliesTo: [], spend: { poolPattern: 'spell_slot', baseDice: '90d8', perLevelAbove1: '90d8', damageType: 'radiant' } };
    expect(spendDice(big.spend!, 9)).toBe(`${RIDER_MAX_DICE}d8`);
  });
  it('import cleaning drops huge dice and spend dice of different sizes', () => {
    const huge = sanitizeEntity({ id: 'h', name: 'Huge', category: 'feature', ruleset: '2014', entries: ['x'], rider: { label: 'Huge', mode: 'toggle', appliesTo: ['any_attack'], damageBonus: '101d6' } });
    expect(huge.ok && huge.entity.rider).toBeFalsy();
    const mixed = sanitizeEntity({ id: 'm', name: 'Mixed', category: 'feature', ruleset: '2014', entries: ['x'], rider: { label: 'Mixed', mode: 'spend', spend: { poolPattern: 'spell_slot', baseDice: '2d8', perLevelAbove1: '1d6', damageType: 'radiant' } } });
    expect(mixed.ok && mixed.entity.rider).toBeFalsy();
    expect(mixed.ok && mixed.notes.join(' ')).toContain('same die');
  });
});
