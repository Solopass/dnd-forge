import { beforeAll, describe, expect, it } from 'vitest';
import { buildCharacterFromPreset } from '../classes';
import { computeCharacterSheet } from '../rules-math';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { loadCustomRepoEntities } from '../custom-content-loader';

let pool: Awaited<ReturnType<typeof loadCustomRepoEntities>> = [];
beforeAll(async () => {
  pool = [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...(await loadCustomRepoEntities())];
});
const base = { id: 'c1', name: 'T', className: 'Fighter', level: 1, speciesName: 'Human' };

describe('feats and background points at creation', () => {
  it('a 2024 Sage spends background points, gets no species points, and Magic Initiate spells', () => {
    const c = buildCharacterFromPreset(
      {
        ...base,
        ruleset: '2024',
        backgroundName: 'Sage',
        backgroundAbilities: { int: 2, wis: 1, str: 1 },
        feats: [{ entityId: 'srd24-feat-magic-initiate', choices: { spellList: 'wizard', spellAbility: 'int', cantrips: ['srd24-spl-light', 'srd24-spl-fire-bolt'], spells: ['srd24-spl-sleep'] } }],
      },
      pool
    );
    // str is not one of the Sage's abilities: ignored; the species adds nothing
    expect(c.bonusAbilities).toMatchObject({ str: 0, dex: 0, con: 0, int: 2, wis: 1, cha: 0 });
    const granted = c.items.filter((i) => i.grantedBy);
    expect(granted.map((g) => g.name).sort()).toEqual(['Fire Bolt', 'Light', 'Sleep']);
    expect(c.resources.some((r) => r.id.startsWith('feat-') && r.max === 1)).toBe(true);
    expect(c.featChoices && Object.keys(c.featChoices)).toHaveLength(1);
  });

  it('a 2024 Criminal with Alert has initiative + proficiency bonus', () => {
    const none = buildCharacterFromPreset({ ...base, ruleset: '2024', backgroundName: 'Criminal' }, pool);
    const alert = buildCharacterFromPreset({ ...base, ruleset: '2024', backgroundName: 'Criminal', feats: [{ entityId: 'srd24-feat-alert', choices: {} }] }, pool);
    expect(computeCharacterSheet(alert).initiative.final - computeCharacterSheet(none).initiative.final).toBe(2);
  });

  it('score increases stop at 20 and a level-8 2014 sheet keeps its species points', () => {
    const c = buildCharacterFromPreset({ ...base, ruleset: '2014', level: 8, backgroundName: 'Soldier', speciesName: 'Dwarf', baseAbilities: { str: 19, dex: 10, con: 12, int: 10, wis: 10, cha: 10 }, scoreIncreases: { str: 2, dex: 1 } }, pool);
    expect(c.bonusAbilities.con).toBe(2);
    // the Dwarf's +2 STR already puts STR over 20: nothing more is added
    expect(c.bonusAbilities.str).toBe(2);
    expect(c.bonusAbilities.dex).toBe(1);
  });

  it('Tough at creation adds 2 hit points per level', () => {
    const a = buildCharacterFromPreset({ ...base, ruleset: '2024', level: 3, backgroundName: 'Soldier' }, pool);
    const b = buildCharacterFromPreset({ ...base, ruleset: '2024', level: 3, backgroundName: 'Soldier', feats: [{ entityId: 'srd-feat-tough', choices: {} }] }, pool);
    expect(b.hp.max - a.hp.max).toBe(6);
  });
});
