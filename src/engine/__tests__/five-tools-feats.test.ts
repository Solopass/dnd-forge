import { describe, expect, it } from 'vitest';
import { adapt5eToolsPayload } from '../five-tools-adapter';

const feat = (rec: Record<string, unknown>) => adapt5eToolsPayload({ feat: [{ name: 'Test Feat', source: 'PHB', entries: ['Text.'], ...rec }] }).entities[0]!;

describe('5e.tools feats keep their rules', () => {
  it('maps prerequisite, repeatable, ability choice and skills, and is not marked unequipped', () => {
    const e = feat({
      prerequisite: [{ level: 4 }, { ability: [{ str: 13 }, { dex: 13 }] }, { proficiency: [{ armor: 'medium' }] }],
      repeatable: true,
      ability: [{ choose: { from: ['str', 'dex'], amount: 1 } }],
      skillProficiencies: [{ any: 2 }],
      category: 'G',
    });
    expect(e.equipped).toBeUndefined();
    expect(e.feat).toMatchObject({
      type: 'general',
      repeatable: true,
      prerequisite: { level: 4, abilities: { anyOf: [{ ability: 'str', min: 13 }, { ability: 'dex', min: 13 }] }, proficiency: 'medium_armor' },
      abilityIncrease: { points: 1, from: ['str', 'dex'] },
      grants: { skills: { choose: 2 } },
    });
  });
  it('maps a fixed ability point, a saving throw choice and an origin feat', () => {
    const e = feat({ ability: [{ wis: 1 }], savingThrowProficiencies: [{ choose: { from: ['int', 'wis'] } }], category: 'O' });
    expect(e.feat).toMatchObject({ type: 'origin', abilityIncrease: { points: 1, from: ['wis'] }, grants: { saves: { choose: 1, from: ['int', 'wis'] } } });
  });
  it('other entities stay unequipped', () => {
    const r = adapt5eToolsPayload({ item: [{ name: 'Test Rope', source: 'PHB', entries: ['x'] }] });
    expect(r.entities[0]!.equipped).toBe(false);
  });
});
