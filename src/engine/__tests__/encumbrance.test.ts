import { describe, expect, it } from 'vitest';
import { computeCarryLoad, sizeCapacityMultiplier } from '../encumbrance';
import { computeCharacterSheet, createBlankCharacter } from '../rules-math';
import { RULESET_2014_DEFAULTS, RULESET_2024_DEFAULTS, RULE_DEFINITIONS } from '../ruleset-config';
import { CompendiumEntity } from '../../types/compendium';

const gear = (id: string, weight: number, extra: Partial<CompendiumEntity> = {}): CompendiumEntity => ({
  id, name: id, source: 'x', ruleset: '2014', category: 'gear', weight, activities: [], entries: [], ...extra,
});

describe('computeCarryLoad', () => {
  it('weighs items by quantity, counts coins at 50 per pound, and skips bag of holding contents', () => {
    const items = [
      gear('rope', 10),
      gear('rations', 2, { quantity: 5 }),
      gear('gold bar', 100, { container: 'Bag of Holding' }),
      gear('weightless', 0),
    ];
    const load = computeCarryLoad(items, { cp: 0, sp: 0, ep: 0, gp: 100, pp: 0 }, 10, 'Medium', 'standard');
    expect(load.itemsWeight).toBe(20);
    expect(load.coinsWeight).toBe(2);
    expect(load.storedWeight).toBe(100);
    expect(load.total).toBe(22);
    expect(load.capacity).toBe(150);
    expect(load.level).toBe('light');
  });

  it('off tracks nothing; standard flags only over 15 x STR', () => {
    const heavy = [gear('anvil', 160)];
    expect(computeCarryLoad(heavy, undefined, 10, 'Medium', 'off').level).toBe('none');
    const std = computeCarryLoad(heavy, undefined, 10, 'Medium', 'standard');
    expect(std.level).toBe('over');
    expect(std.speedPenalty).toBe(0);
  });

  it('variant thresholds are 5x, 10x and 15x STR', () => {
    const at = (lb: number) => computeCarryLoad([gear('x', lb)], undefined, 10, 'Medium', 'variant');
    expect(at(50).level).toBe('light');
    expect([at(51).level, at(51).speedPenalty, at(51).disadvantage]).toEqual(['encumbered', 10, false]);
    expect([at(101).level, at(101).speedPenalty, at(101).disadvantage]).toEqual(['heavy', 20, true]);
    expect(at(151).level).toBe('over');
  });

  it('size scales capacity', () => {
    expect(sizeCapacityMultiplier('Tiny')).toBe(0.5);
    expect(sizeCapacityMultiplier('Large')).toBe(2);
    expect(sizeCapacityMultiplier(undefined)).toBe(1);
    expect(computeCarryLoad([], undefined, 10, 'Large', 'standard').capacity).toBe(300);
  });
});

describe('encumbrance house rule in the resolver', () => {
  it('is off in both presets and listed as a rule', () => {
    expect(RULESET_2014_DEFAULTS.encumbrance).toBe('off');
    expect(RULESET_2024_DEFAULTS.encumbrance).toBe('off');
    expect(RULE_DEFINITIONS.some((r) => r.key === 'encumbrance')).toBe(true);
  });

  it('variant rule lowers speed and warns; off leaves the sheet unchanged', () => {
    const pc = createBlankCharacter('c', 'Mule');
    pc.baseAbilities.str = 10;
    pc.items = [gear('anvil', 120)];
    const off = computeCharacterSheet(pc, RULESET_2024_DEFAULTS);
    expect(off.speed.final).toBe(30);
    expect(off.carry.level).toBe('none');
    const variant = computeCharacterSheet(pc, { ...RULESET_2024_DEFAULTS, encumbrance: 'variant' });
    expect(variant.carry.level).toBe('heavy');
    expect(variant.speed.final).toBe(10);
    expect(variant.conditionWarnings.some((w) => w.startsWith('Heavily encumbered'))).toBe(true);
  });
});
