import { describe, expect, it } from 'vitest';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { perLevelHpBonus, perLevelHpOf, withPerLevelHpChange } from '../hp-bonus';
import { sanitizeEntity } from '../import-normalize';
import { computeCharacterSheet } from '../rules-math';
import { SEED_CHARACTER } from '../../state/seed';

const all = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities);
const tough = all.find((e) => e.id === 'srd-feat-tough')!;
const alert = all.find((e) => e.id === 'srd-feat-alert');

describe('hp.perLevel', () => {
  it('Tough carries the data and has no Use button', () => {
    expect(perLevelHpOf(tough)).toBe(2);
    expect(tough.activities).toEqual([]);
  });
  it('an old sheet copy without modifiers still counts as Tough', () => {
    expect(perLevelHpOf({ id: 'srd-feat-tough', category: 'feat' })).toBe(2);
  });
  it('adding and removing moves max and current HP by level x value', () => {
    const base = { ...SEED_CHARACTER, items: [], classes: [{ ...SEED_CHARACTER.classes[0]!, level: 5 }], hp: { current: 20, max: 30, temp: 0 } };
    const added = withPerLevelHpChange(base, [tough]);
    expect(added.hp).toMatchObject({ max: 40, current: 30 });
    const removed = withPerLevelHpChange(added, []);
    expect(removed.hp).toMatchObject({ max: 30, current: 20 });
    expect(perLevelHpBonus([tough])).toBe(2);
  });
});

describe('modifier formula', () => {
  it('is kept for allowed targets and dropped for bad ones', () => {
    const mk = (m: unknown) => sanitizeEntity({ id: 'x', name: 'X', category: 'feat', modifiers: [m] } as never, 'test' as never);
    const ok = mk({ target: 'initiative', formula: '@prof' });
    expect(JSON.stringify(ok)).toContain('"formula":"@prof"');
    const kept = (r: unknown) => JSON.stringify((r as { entity?: { modifiers?: unknown } }).entity?.modifiers ?? null);
    expect(kept(mk({ target: 'hp.perLevel', formula: '@prof' }))).not.toContain('formula');
    expect(kept(mk({ target: 'initiative', formula: '1d6' }))).not.toContain('formula');
  });
  it('2024 Alert adds the proficiency bonus to initiative', () => {
    expect(alert).toBeDefined();
    const a24 = all.find((e) => e.id === 'srd24-feat-alert') ?? alert!;
    const without = computeCharacterSheet({ ...SEED_CHARACTER, items: [] } as never);
    const withIt = computeCharacterSheet({ ...SEED_CHARACTER, items: [{ ...a24, modifiers: [{ target: 'initiative', value: 0, formula: '@prof' }] }] } as never);
    expect(withIt.initiative.final - without.initiative.final).toBe(without.proficiencyBonus.final);
  });
});
