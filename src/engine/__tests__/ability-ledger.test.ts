import { beforeAll, describe, expect, it } from 'vitest';
import { SEED_CHARACTER } from '../../state/seed';
import type { RawCharacterState } from '../../types/character';
import { sanitizeAbilityBonusSources, withoutFeatLedger } from '../ability-ledger';
import { normalizeIncomingCharacter } from '../character-adapter';
import { buildCharacterFromPreset } from '../classes';
import { applyFeat, removeFeatChoices } from '../feat-choices';
import { computeCharacterSheet } from '../rules-math';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { loadCustomRepoEntities } from '../custom-content-loader';
import { SRD_FEAT_DATA } from '../srd-feat-data';

let pool: Awaited<ReturnType<typeof loadCustomRepoEntities>> = [];
beforeAll(async () => {
  pool = [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...(await loadCustomRepoEntities())];
});
const base = { id: 'c1', name: 'T', className: 'Fighter', level: 1, speciesName: 'Human' };

describe('the ledger written at creation', () => {
  it('2014: the species bonuses, and the ledger adds up to bonusAbilities', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2014', backgroundName: 'Soldier', speciesName: 'Dwarf' }, pool);
    expect(c.abilityBonusSources!.every((e) => e.kind === 'species' && e.label === 'Dwarf')).toBe(true);
    expect(c.abilityBonusSources).toContainEqual(expect.objectContaining({ ability: 'con', value: 2 }));
    for (const a of ['str', 'con'] as const) expect(c.abilityBonusSources!.filter((e) => e.ability === a).reduce((n, e) => n + e.value, 0)).toBe(c.bonusAbilities[a]);
    const total = (a: 'con') => c.abilityBonusSources!.filter((e) => e.ability === a).reduce((n, e) => n + e.value, 0);
    expect(total('con')).toBe(c.bonusAbilities.con);
    const parts = computeCharacterSheet(c).breakdowns['ability.con']!.parts.map((p) => p.label);
    expect(parts).toEqual(['Base score', 'Dwarf']);
  });

  it('2024: background points are `background` entries, no species entries; score picks are `asi`', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2024', backgroundName: 'Sage', backgroundAbilities: { int: 2, wis: 1 }, scoreIncreases: { dex: 1 } }, pool);
    const src = c.abilityBonusSources!;
    expect(src.filter((e) => e.kind === 'species')).toEqual([]);
    expect(src.filter((e) => e.kind === 'background').map((e) => [e.ability, e.value, e.label])).toEqual([['int', 2, 'Sage'], ['wis', 1, 'Sage']]);
    expect(src.filter((e) => e.kind === 'asi')).toEqual([expect.objectContaining({ ability: 'dex', value: 1 })]);
    const sheet = computeCharacterSheet(c);
    expect(sheet.breakdowns['ability.int']!.parts.map((p) => p.label)).toEqual(['Base score', 'Sage']);
    expect(sheet.breakdowns['ability.dex']!.parts.map((p) => p.label)).toEqual(['Base score', 'Ability Score Improvement']);
  });

  it('a 2024 background +2/+1 and a half-feat both show on the score', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2024', backgroundName: 'Sage', backgroundAbilities: { int: 2, wis: 1 } }, pool);
    const grappler = SRD_FEAT_DATA['srd24-feat-grappler']!;
    const withFeat = applyFeat({ ...c, items: [...c.items, { id: 'g1', name: 'Grappler', source: 'x', ruleset: '2024', category: 'feat', activities: [], entries: [] }] }, grappler, 'g1', { abilities: ['dex'] }).char;
    const sheet = computeCharacterSheet(withFeat);
    expect(sheet.breakdowns['ability.dex']!.parts.map((p) => p.label)).toEqual(['Base score', 'Grappler']);
    expect(sheet.breakdowns['ability.int']!.parts.map((p) => p.label)).toEqual(['Base score', 'Sage']);
    expect(sheet.breakdowns['ability.int']!.parts.every((p) => p.label !== 'Other bonus (not recorded)')).toBe(true);
  });
});

describe('feat ledger entries', () => {
  const sheet = (): RawCharacterState => ({
    ...structuredClone(SEED_CHARACTER),
    classes: [{ className: 'Fighter', level: 6, hitDie: 10, casterProgression: 'none' }],
    baseAbilities: { str: 14, dex: 12, con: 13, int: 10, wis: 10, cha: 8 },
    bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
    abilityBonusSources: undefined,
    featChoices: undefined,
    items: [{ id: 'g1', name: 'Grappler', source: 'x', ruleset: '2024', category: 'feat', activities: [], entries: [] }],
  });
  const grappler = SRD_FEAT_DATA['srd24-feat-grappler']!;

  it('applyFeat writes one entry for the points it really gave; removal drops it', () => {
    const { char } = applyFeat(sheet(), grappler, 'g1', { abilities: ['dex'] });
    expect(char.abilityBonusSources).toEqual([expect.objectContaining({ kind: 'feat', ability: 'dex', value: 1, label: 'Grappler', itemId: 'g1' })]);
    const back = removeFeatChoices(char, 'g1').char;
    expect(back.bonusAbilities.dex).toBe(0);
    expect(back.abilityBonusSources).toBeUndefined();
  });

  it('a pick the cap refused writes nothing; removal keeps other sources', () => {
    const capped = { ...sheet(), baseAbilities: { ...sheet().baseAbilities, dex: 20 } };
    expect(applyFeat(capped, grappler, 'g1', { abilities: ['dex'] }).char.abilityBonusSources).toBeUndefined();
    const other = { ...sheet(), bonusAbilities: { ...sheet().bonusAbilities, con: 2 }, abilityBonusSources: [{ id: 'species:con', ability: 'con' as const, value: 2, kind: 'species' as const, label: 'Dwarf' }] };
    const { char } = applyFeat(other, grappler, 'g1', { abilities: ['dex'] });
    expect(char.abilityBonusSources).toHaveLength(2);
    expect(removeFeatChoices(char, 'g1').char.abilityBonusSources).toEqual(other.abilityBonusSources);
    expect(withoutFeatLedger(undefined, 'g1')).toBeUndefined();
  });
});

describe('sanitizeAbilityBonusSources', () => {
  it('drops bad entries, caps the list and keeps good ones', () => {
    const good = { id: 'a', ability: 'str', value: 2, kind: 'species', label: 'Human', level: 4 };
    const out = sanitizeAbilityBonusSources([
      good,
      { ...good, ability: 'luck' },
      { ...good, kind: 'magic' },
      { ...good, value: 0 },
      { ...good, value: 1.5 },
      { ...good, value: 999 },
      { ...good, label: '   ' },
      null,
      'x',
    ]);
    expect(out).toEqual([{ id: 'a', ability: 'str', value: 2, kind: 'species', label: 'Human', level: 4 }]);
    expect(sanitizeAbilityBonusSources('nope')).toBeUndefined();
    expect(sanitizeAbilityBonusSources([])).toBeUndefined();
    const many = sanitizeAbilityBonusSources(Array.from({ length: 200 }, (_, i) => ({ ...good, id: `i${i}` })));
    expect(many).toHaveLength(60);
    expect(sanitizeAbilityBonusSources([{ ...good, label: 'x'.repeat(500) }])![0]!.label).toHaveLength(80);
  });
});

describe('the adapter cleans the ledger on import', () => {
  it('keeps good entries and drops the rest; none left removes the field', () => {
    const raw = { ...structuredClone(SEED_CHARACTER), abilityBonusSources: [{ id: 'a', ability: 'int', value: 2, kind: 'species', label: 'Elf' }, { ability: 'x', value: 1, kind: 'asi', label: 'bad' }] };
    const r = normalizeIncomingCharacter(raw as unknown as Record<string, unknown>);
    expect(r.character?.abilityBonusSources).toEqual([{ id: 'a', ability: 'int', value: 2, kind: 'species', label: 'Elf' }]);
    const junk = normalizeIncomingCharacter({ ...raw, abilityBonusSources: 'nope' } as unknown as Record<string, unknown>);
    expect(junk.character && 'abilityBonusSources' in junk.character).toBe(false);
  });
});
