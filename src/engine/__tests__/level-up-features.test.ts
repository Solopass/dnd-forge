import { beforeAll, describe, expect, it } from 'vitest';
import type { CompendiumEntity } from '../../types/compendium';
import { loadCustomRepoEntities } from '../custom-content-loader';
import { classFeaturesFor, dominantClassOf } from '../level-up-features';

let all: CompendiumEntity[] = [];
beforeAll(async () => {
  all = (await loadCustomRepoEntities()).filter((e) => e.category === 'feature');
});
const base = { subclass: '', ownedIds: new Set<string>(), showAll: false, limit: 500 };

describe('level-up feature list', () => {
  it('a 2014 Cleric is offered only 2014 Cleric features', () => {
    const out = classFeaturesFor(all, { ...base, selectedClass: 'Cleric', ruleset: '2014' });
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((e) => e.ruleset === '2014' || e.ruleset === 'homebrew')).toBe(true);
    expect(out.map((e) => e.name)).not.toContain('Spellcasting: Paladin');
    expect(out.map((e) => e.name)).toContain('Spellcasting: Cleric');
    for (const e of out) expect(dominantClassOf(e)).toBe('cleric');
  });

  it('a 2024 Cleric does not get the Paladin Fighting Style or Bard Magical Secrets', () => {
    const out = classFeaturesFor(all, { ...base, selectedClass: 'Cleric', ruleset: '2024' });
    const names = out.map((e) => e.name);
    expect(out.every((e) => e.ruleset === '2024' || e.ruleset === 'homebrew')).toBe(true);
    expect(names).not.toContain('Fighting Style');
    expect(names).not.toContain('Magical Secrets');
    expect(names).toContain('Channel Divinity');
  });

  it('a 2024 Paladin does get Fighting Style', () => {
    const out = classFeaturesFor(all, { ...base, selectedClass: 'Paladin', ruleset: '2024' });
    expect(out.map((e) => e.name)).toContain('Fighting Style');
  });

  it('the switch shows other classes and rulesets again', () => {
    const strict = classFeaturesFor(all, { ...base, selectedClass: 'Cleric', ruleset: '2014' });
    const wide = classFeaturesFor(all, { ...base, selectedClass: 'Cleric', ruleset: '2014', showAll: true });
    expect(wide.length).toBeGreaterThan(strict.length);
    expect(wide.some((e) => e.ruleset === '2024')).toBe(true);
  });
});
