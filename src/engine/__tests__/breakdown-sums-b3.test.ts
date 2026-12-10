import { describe, expect, it } from 'vitest';
import { SEED_CHARACTER } from '../../state/seed';
import type { RawCharacterState } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import { computeCharacterSheet } from '../rules-math';
import { loadCustomRepoEntities } from '../custom-content-loader';

const flat = (text: string): number => {
  const rest = text.replace(/\d*d\d+/gi, '').replace(/\s+/g, '').replace(/^\+/, '');
  return (rest.match(/[+-]?\d+/g) ?? []).reduce((n, t) => n + Number.parseInt(t, 10), 0);
};

function allActivities(raw: RawCharacterState) {
  const sheet = computeCharacterSheet(raw);
  return Object.values(sheet.actionsByEconomy).flat();
}

describe('breakdown sums: action rows', () => {
  it('every activity of the demo character: attack, save DC and flat damage add up', () => {
    const acts = allActivities(structuredClone(SEED_CHARACTER));
    expect(acts.length).toBeGreaterThan(0);
    for (const a of acts) {
      const b = a.breakdowns;
      if (a.computedAttackBonus !== null) expect(b?.attack?.total, a.name).toBe(a.computedAttackBonus);
      if (a.computedSaveDc !== null) expect(b?.saveDc?.total, a.name).toBe(a.computedSaveDc);
      if (a.computedDamage && b?.damage) expect(b.damage.total, a.name).toBe(flat(a.computedDamage));
      for (const x of [b?.attack, b?.saveDc, b?.damage]) if (x) expect(x.parts.reduce((n, p) => n + p.applied, 0)).toBe(x.total);
    }
  });

  const weapon = (name: string, over: Partial<CompendiumEntity> = {}): CompendiumEntity => ({
    id: `t-${name}`, name, category: 'weapon', source: 'Test', ruleset: '2014', entries: [], equipped: true,
    weapon: { kind: 'martial', ranged: false, properties: [] }, magicBonus: 0,
    activities: [{ id: 'a', name: 'Attack', type: 'attack', actionEconomy: 'action', attackAbility: 'str', attackBonusFormula: '@mod + @prof', damageFormula: '1d8 + @mod', damageType: 'slashing' }],
    ...over,
  } as CompendiumEntity);

  it('a +1 longsword lists the magic bonus in attack and damage', () => {
    const raw = { ...structuredClone(SEED_CHARACTER), items: [weapon('Longsword', { magicBonus: 1 })] };
    const a = allActivities(raw).find((x) => x.parentItemId === 't-Longsword')!;
    expect(a.breakdowns!.attack!.parts.map((p) => p.label)).toEqual(['STR', 'Proficiency bonus', 'Magic bonus']);
    expect(a.breakdowns!.damage!.parts.map((p) => p.label)).toEqual(['Dice', 'STR', 'Magic bonus']);
    expect(a.breakdowns!.damage!.parts[0]!.display).toBe('1d8');
    expect(a.breakdowns!.attack!.total).toBe(a.computedAttackBonus);
  });

  it('a weapon the character is not proficient with shows the proficiency greyed out', () => {
    const raw = { ...structuredClone(SEED_CHARACTER), classes: [{ className: 'Wizard', level: 3, hitDie: 6 as const, casterProgression: 'full' as const }], items: [weapon('Greatsword', { weapon: { kind: 'martial', ranged: false, properties: ['heavy', 'two-handed'] } })] };
    const a = allActivities(raw).find((x) => x.parentItemId === 't-Greatsword')!;
    const prof = a.breakdowns!.attack!.parts.find((p) => p.label === 'Proficiency bonus')!;
    expect(prof.ignored).toBeTruthy();
    expect(a.breakdowns!.attack!.total).toBe(a.computedAttackBonus);
  });

  it('exhaustion on 2024 is a line in attack and save DC', () => {
    const raw = { ...structuredClone(SEED_CHARACTER), ruleset: '2024' as const, exhaustion: 2, items: [weapon('Longsword')] };
    const a = allActivities(raw).find((x) => x.parentItemId === 't-Longsword')!;
    expect(a.breakdowns!.attack!.parts.at(-1)).toMatchObject({ value: -4 });
    expect(a.breakdowns!.attack!.total).toBe(a.computedAttackBonus);
  });

  it('every built-in spell and weapon activity on a multiclass caster sums', async () => {
    const all = await loadCustomRepoEntities();
    const picks = all.filter((e) => e.category === 'spell' || e.category === 'weapon').slice(0, 150);
    const raw = {
      ...structuredClone(SEED_CHARACTER),
      classes: [
        { className: 'Wizard', level: 3, hitDie: 6 as const, casterProgression: 'full' as const },
        { className: 'Cleric', level: 2, hitDie: 8 as const, casterProgression: 'full' as const },
      ],
      items: picks.map((e) => ({ ...e, equipped: true, prepared: true })),
    };
    const acts = allActivities(raw);
    expect(acts.length).toBeGreaterThan(20);
    for (const a of acts) {
      const b = a.breakdowns;
      if (a.computedAttackBonus !== null) expect(b?.attack?.total, a.parentItemName).toBe(a.computedAttackBonus);
      if (a.computedSaveDc !== null) expect(b?.saveDc?.total, a.parentItemName).toBe(a.computedSaveDc);
      if (a.computedDamage && b?.damage) expect(b.damage.total, a.parentItemName).toBe(flat(a.computedDamage));
    }
  });
});
