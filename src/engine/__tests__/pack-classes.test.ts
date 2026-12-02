import { describe, expect, it } from 'vitest';
import {
  buildCharacterFromPreset,
  buildClassIndex,
  classGrantIds,
  computeFixedMaxHp,
  getClassDefinition,
  getMergedSubclassPresets,
  listClassDefinitions,
  spellListClassSet,
  spellOnClassList,
  syncClassResourcePools,
} from '../classes';
import { choiceSlotsForLevel } from '../class-choices';
import { FREE5E_CLASS_DEFS } from '../free5e-classes';
import { parsePackManifest } from '../pack-manifest';
import { computeSpellLimits } from '../spell-limits';
import { syncSpellSlotPools } from '../rules-math';
import type { ClassLevel } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import type { InstalledPack, PackClassDef } from '../../types/pack';

const MANIFEST = {
  format: 'dnd-forge-pack@1',
  id: 'synth',
  name: 'Synthetic',
  version: '1.0.0',
  content: ['content/*.json'],
};

const TIDECALLER: PackClassDef = {
  name: 'Tidecaller',
  hitDie: 8,
  casterProgression: 'full',
  primaryAbility: 'wis',
  saveProficiencies: ['wis', 'cha'],
  skills: { choose: 2, from: ['nature', 'survival', 'insight'] },
  grantsByLevel: { 1: ['synth:tide-sense'], 3: ['synth:riptide'] },
  subclasses: [{ name: 'Deep Current', summary: 'Pressure and dark water.' }],
  resourcePools: [{ id: 'synth_surge', name: 'Surge', recovery: 'short_rest', minLevel: 2, maxByLevel: { 2: 1, 5: 2 } }],
};

function installed(classes: PackClassDef[], id = 'synth'): InstalledPack {
  return { id, name: id, version: '1.0.0', repo: 'x/y', ref: '', installedAt: '2026-01-01', classes };
}

describe('parsePackManifest classes', () => {
  it('reads a valid class and keeps its fields', () => {
    const r = parsePackManifest({ ...MANIFEST, classes: [TIDECALLER] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.manifest.classes).toEqual([TIDECALLER]);
  });

  it('reports each problem with the class name, and drops nothing silently', () => {
    const r = parsePackManifest({
      ...MANIFEST,
      classes: [
        { name: 'A', hitDie: 7 },
        { name: 'B', hitDie: 8, casterProgression: 'quarter' },
        { name: 'C', hitDie: 8, saveProficiencies: ['luck'] },
        { name: 'D', hitDie: 8, skills: { choose: 2, from: ['sailing'] } },
        { name: 'E', hitDie: 8, grantsByLevel: { '25': ['x'] } },
        { name: 'E', hitDie: 8 },
        { hitDie: 8 },
      ],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const text = r.errors.join('\n');
      expect(text).toContain('"A"');
      expect(text).toContain('casterProgression');
      expect(text).toContain('saveProficiencies');
      expect(text).toContain('skills');
      expect(text).toContain('grantsByLevel.25');
      expect(text).toContain('requires "name"');
    }
  });

  it('rejects classes that are not an array', () => {
    const r = parsePackManifest({ ...MANIFEST, classes: { name: 'X' } });
    expect(r.ok).toBe(false);
  });
});

describe('class index', () => {
  it('has the built-in classes, the Free5e Vanguard and Wodewose, and pack classes', () => {
    const base = buildClassIndex([]);
    expect(getClassDefinition('Fighter', base)?.hitDie).toBe(10);
    expect(getClassDefinition('vanguard', base)?.hitDie).toBe(10);
    expect(getClassDefinition('Wodewose', base)?.casterProgression).toBe('full');
    expect(getClassDefinition('Tidecaller', base)).toBeUndefined();
    const withPack = buildClassIndex([installed([TIDECALLER])]);
    expect(getClassDefinition('tidecaller', withPack)?.hitDie).toBe(8);
    expect(listClassDefinitions(withPack).map((c) => c.className)).toContain('Tidecaller');
  });

  it('never lets a pack replace a built-in class, but a pack class beats the Free5e one', () => {
    const idx = buildClassIndex([installed([{ name: 'Fighter', hitDie: 6 }, { name: 'Vanguard', hitDie: 12 }])]);
    expect(getClassDefinition('Fighter', idx)?.hitDie).toBe(10);
    expect(getClassDefinition('Vanguard', idx)?.hitDie).toBe(12);
  });

  it('gives an unknown class no definition (no silent Artificer)', () => {
    expect(getClassDefinition('Nonexistent', buildClassIndex([]))).toBeUndefined();
  });

  it('merges the pack class subclass names into the subclass list', () => {
    const subs = getMergedSubclassPresets('Tidecaller', [installed([TIDECALLER])]);
    expect(subs.map((s) => s.name)).toEqual(['Deep Current']);
  });

  it('listing the Free5e definitions matches the data file', () => {
    expect(FREE5E_CLASS_DEFS.map((c) => c.name)).toEqual(['Vanguard', 'Wodewose']);
  });
});

describe('a pack class levels 1 to 5', () => {
  const packs = [installed([TIDECALLER])];
  const idx = buildClassIndex(packs);
  const def = getClassDefinition('Tidecaller', idx)!;

  it('gets the right HP (d8, CON +2) and spell slots at every level', () => {
    const expectedHp = [10, 17, 24, 31, 38];
    const expectedSlots: number[][] = [[2], [3], [4, 2], [4, 3], [4, 3, 2]];
    for (let level = 1; level <= 5; level++) {
      const classes: ClassLevel[] = [{ className: def.className, level, hitDie: def.hitDie, casterProgression: def.casterProgression }];
      expect(computeFixedMaxHp(classes, 14)).toBe(expectedHp[level - 1]);
      const slots = syncSpellSlotPools(classes, []).map((p) => p.max);
      expect(slots).toEqual(expectedSlots[level - 1]);
    }
  });

  it('syncs class resource pools from the pack rule', () => {
    const at = (level: number) =>
      syncClassResourcePools([{ className: 'Tidecaller', level, hitDie: 8, casterProgression: 'full' }], [], undefined, packs)
        .filter((p) => p.id === 'synth_surge')
        .map((p) => p.max);
    expect(at(1)).toEqual([]);
    expect(at(2)).toEqual([1]);
    expect(at(5)).toEqual([2]);
  });

  it('builds a new character with the class data and its grants', () => {
    const grant = (id: string): CompendiumEntity => ({ id, name: id, source: 'Synth', ruleset: '2014', category: 'feature', activities: [], entries: [] });
    const pool = [grant('synth:tide-sense'), grant('synth:riptide')];
    const base = { id: 'c1', name: 'T', className: 'Tidecaller', speciesName: 'Human', backgroundName: 'Outlander', ruleset: '2014' as const };
    const l1 = buildCharacterFromPreset({ ...base, level: 1 }, pool, packs);
    expect(l1.classes[0]).toMatchObject({ className: 'Tidecaller', hitDie: 8, casterProgression: 'full' });
    expect(l1.saveProficiencies).toEqual(['wis', 'cha']);
    const synthIds = (c: typeof l1) => c.items.map((i) => i.id).filter((id) => id.startsWith('synth:')).sort();
    expect(synthIds(l1)).toEqual(['synth:tide-sense']);
    const l3 = buildCharacterFromPreset({ ...base, level: 3 }, pool, packs);
    expect(synthIds(l3)).toEqual(['synth:riptide', 'synth:tide-sense']);
  });

  it('lists the grants of one level', () => {
    expect(classGrantIds(def, 3, 3)).toEqual(['synth:riptide']);
    expect(classGrantIds(def, 1, 5).sort()).toEqual(['synth:riptide', 'synth:tide-sense']);
    expect(classGrantIds(undefined, 1, 5)).toEqual([]);
  });
});

describe('classes without built-in tables fall back cleanly', () => {
  const mods = { str: 0, dex: 0, con: 0, int: 0, wis: 2, cha: 0 };
  it('spell limits are null for a pack class', () => {
    const limits = computeSpellLimits([{ className: 'Tidecaller', level: 5, hitDie: 8, casterProgression: 'full' }], mods, '2014');
    expect(limits).toEqual({ maxPrepared: null, maxKnown: null, maxCantrips: null });
  });
  it('has no class choices to make', () => {
    expect(choiceSlotsForLevel('Tidecaller', 3, '2014')).toEqual([]);
  });
});

describe('Free5e class spell lists', () => {
  const idx = buildClassIndex([]);
  it('names Vanguard and Wodewose so tagged spells are offered without "all classes"', () => {
    const set = spellListClassSet(['Vanguard', 'Oath of Devotion'], idx);
    expect([...set]).toEqual(['vanguard']);
    expect(spellOnClassList({ id: 'a', name: 'Bless', classes: ['vanguard'] }, set)).toBe(true);
    expect(spellOnClassList({ id: 'b', name: 'Fireball', classes: ['wizard'] }, set)).toBe(false);
    expect(spellOnClassList({ id: 'c', name: 'Untagged' }, set)).toBe(false);
  });
  it('leaves built-in classes to the SRD matcher', () => {
    expect([...spellListClassSet(['Fighter', 'Eldritch Knight'], idx)]).toEqual(['wizard']);
  });
});
