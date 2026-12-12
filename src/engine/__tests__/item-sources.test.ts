import { beforeAll, describe, expect, it } from 'vitest';
import { SEED_CHARACTER } from '../../state/seed';
import { normalizeIncomingCharacter } from '../character-adapter';
import { buildCharacterFromPreset } from '../classes';
import { itemSourceText, itemSourcesPatch, sanitizeItemSources, withItemSources, withoutItemSources } from '../item-sources';
import { computeCharacterSheet } from '../rules-math';
import { refreshSheetItem } from '../sheet-refresh';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { loadCustomRepoEntities } from '../custom-content-loader';
import type { CompendiumEntity } from '../../types/compendium';

let pool: Awaited<ReturnType<typeof loadCustomRepoEntities>> = [];
beforeAll(async () => {
  pool = [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...(await loadCustomRepoEntities())];
});

const item = (over: Partial<CompendiumEntity>): CompendiumEntity => ({ id: 'x', name: 'X', source: 'T', ruleset: '2014', category: 'feature', entries: [], activities: [], ...over });

describe('itemSourceText', () => {
  it('reads grantedBy first, then the record, then pack provenance, else nothing', () => {
    const feat = item({ id: 'feat-1', name: 'Magic Initiate' });
    const spell = item({ id: 's', category: 'spell', grantedBy: 'feat-1' });
    expect(itemSourceText(spell, [feat, spell], undefined)).toBe('granted by Magic Initiate');
    expect(itemSourceText(item({ id: 'f' }), [], [{ itemId: 'f', kind: 'class', label: 'Fighter', level: 2 }])).toBe('from Fighter 2');
    expect(itemSourceText(item({ id: 'f' }), [], [{ itemId: 'f', kind: 'species', label: 'Dwarf' }])).toBe('from Dwarf');
    expect(itemSourceText(item({ id: 'p', packId: 'naruto' }), [], undefined)).toBe('from pack naruto');
    expect(itemSourceText(item({ id: 'plain' }), [], undefined)).toBeUndefined();
    // a granter that is not on the sheet any more: nothing guessed
    expect(itemSourceText(item({ id: 's2', grantedBy: 'gone' }), [], undefined)).toBeUndefined();
  });
});

describe('the record', () => {
  it('is cleaned: junk dropped, one per item, bad levels dropped', () => {
    expect(sanitizeItemSources('x')).toBeUndefined();
    const out = sanitizeItemSources([
      { itemId: 'a', kind: 'class', label: 'Fighter', level: 2 },
      { itemId: 'a', kind: 'class', label: 'Wizard' },
      { itemId: 'b', kind: 'bogus', label: 'X' },
      { itemId: 'c', kind: 'subclass', label: '  ' },
      { itemId: 'd', kind: 'species', label: 'Dwarf', level: 99 },
      null,
    ]);
    expect(out).toEqual([{ itemId: 'a', kind: 'class', label: 'Fighter', level: 2 }, { itemId: 'd', kind: 'species', label: 'Dwarf' }]);
  });
  it('keeps the first source per item and drops removed items', () => {
    const a = withItemSources(undefined, [{ itemId: 'a', kind: 'class', label: 'Fighter', level: 1 }]);
    const b = withItemSources(a, [{ itemId: 'a', kind: 'class', label: 'Wizard' }, { itemId: 'b', kind: 'subclass', label: 'Champion' }]);
    expect(b).toHaveLength(2);
    expect(b![0]!.label).toBe('Fighter');
    expect(withoutItemSources(b, new Set(['a']))).toEqual([{ itemId: 'b', kind: 'subclass', label: 'Champion' }]);
    expect(itemSourcesPatch(b, [], new Set())).toEqual({});
  });
  it('an old character without it loads unchanged and its rows say nothing', () => {
    const old = normalizeIncomingCharacter(JSON.parse(JSON.stringify(SEED_CHARACTER))).character!;
    expect('itemSources' in old).toBe(false);
    const sheet = computeCharacterSheet(old);
    const rows = Object.values(sheet.actionsByEconomy).flat();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.sourceNote === undefined)).toBe(true);
  });
  it('a hand-edited record is cleaned on import', () => {
    const c = normalizeIncomingCharacter({ ...JSON.parse(JSON.stringify(SEED_CHARACTER)), itemSources: [{ itemId: 'a', kind: 'nope', label: 'x' }, 7] }).character!;
    expect('itemSources' in c).toBe(false);
  });
});

describe('written at creation', () => {
  it('a Fighter 3 Dwarf: class features carry the level they came at, traits the species', () => {
    const c = buildCharacterFromPreset({ id: 'c1', name: 'T', className: 'Fighter', level: 3, speciesName: 'Dwarf', ruleset: '2014', backgroundName: 'Soldier' }, pool);
    const src = c.itemSources ?? [];
    expect(src.length).toBeGreaterThan(0);
    const action = src.find((s) => c.items.find((i) => i.id === s.itemId)?.name === 'Action Surge');
    expect(action).toMatchObject({ kind: 'class', label: 'Fighter', level: 2 });
    const trait = src.find((s) => s.kind === 'species');
    expect(trait).toMatchObject({ label: 'Dwarf' });
    expect(src.every((s) => c.items.some((i) => i.id === s.itemId))).toBe(true);
    // and the Use row says so
    const rows = Object.values(computeCharacterSheet(c).actionsByEconomy).flat();
    expect(rows.find((r) => r.parentItemName === 'Action Surge')?.sourceNote).toBe('from Fighter 2');
  });
});

describe('refresh from the compendium', () => {
  it('keeps grantedBy so the row still names the feat', () => {
    const copy = item({ id: 'srd14-spl-fire-bolt', category: 'spell', grantedBy: 'feat-1', name: 'Old name' });
    const source = item({ id: 'srd14-spl-fire-bolt', category: 'spell', name: 'Fire Bolt' });
    expect(refreshSheetItem(copy, source)).toMatchObject({ name: 'Fire Bolt', grantedBy: 'feat-1' });
  });
});

describe('refresh of a feat-granted spell', () => {
  const granted = item({ id: 'spl', name: 'Magic Missile', category: 'spell', spellLevel: 1, grantedBy: 'feat-1', castingAbility: 'cha', alwaysPrepared: true, freeCast: { poolId: 'free-1' }, prepared: true });
  it('keeps castingAbility, freeCast and alwaysPrepared and does not list them as differences', async () => {
    const { refreshSheetItem, computeSheetUpdates } = await import('../sheet-refresh');
    const entry = item({ id: 'spl', name: 'Magic Missile', category: 'spell', spellLevel: 1 });
    expect(computeSheetUpdates([granted], [entry])).toEqual([]);
    const renamed = { ...entry, name: 'Magic Missile (rev)' };
    expect(computeSheetUpdates([granted], [renamed])[0]?.changes.map((c) => c.path)).toEqual(['name']);
    expect(refreshSheetItem(granted, renamed)).toMatchObject({ name: 'Magic Missile (rev)', grantedBy: 'feat-1', castingAbility: 'cha', alwaysPrepared: true, freeCast: { poolId: 'free-1' } });
  });
  it('a normal spell whose entry really has such a field still updates', async () => {
    const { refreshSheetItem, computeSheetUpdates } = await import('../sheet-refresh');
    const copy = item({ id: 'n', name: 'N', category: 'spell', alwaysPrepared: false });
    const entry = item({ id: 'n', name: 'N', category: 'spell', alwaysPrepared: true, castingAbility: 'int' });
    expect(computeSheetUpdates([copy], [entry])[0]?.changes.map((c) => c.path).sort()).toEqual(['alwaysPrepared', 'castingAbility']);
    expect(refreshSheetItem(copy, entry)).toMatchObject({ alwaysPrepared: true, castingAbility: 'int' });
  });
});
