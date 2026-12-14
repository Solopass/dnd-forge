// A target's own conditions on the saves other people force on it.
import { describe, expect, it } from 'vitest';
import { resolveTargetAttack, resolveTargetSaves, targetSaveState } from '../target-combat';
import type { Activity } from '../../types/compendium';
import type { CombatantNode } from '../../types/combat';
import type { RollMode } from '../../types/core';

function node(conditions: string[] = []): CombatantNode {
  return {
    id: 'm', name: 'Target', kind: 'monster', initiative: 0, ac: 10, hp: { current: 100, max: 100, temp: 0 }, conditions, dexModifier: 2,
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
  };
}
const BLAST: Activity = { id: 'f', name: 'Blast', type: 'save', actionEconomy: 'action', saveAbility: 'dex', saveDcFormula: '10', damageFormula: '20', damageType: 'fire' };

/** Every d20 shows 15 (so a DC 10 save passes unless a condition says otherwise); flat damage. */
function roller(seen: [string, RollMode][] = []) {
  return (expr: string, mode: RollMode) => {
    seen.push([expr, mode]);
    const flat = /^\d+$/.test(expr) ? Number(expr) : 15;
    return { total: flat, isCrit: false, isFumble: false };
  };
}

describe('saves forced on a target', () => {
  it('rolls a DEX save with disadvantage while restrained, and says why', () => {
    const seen: [string, RollMode][] = [];
    const [o] = resolveTargetSaves(BLAST, [node(['Restrained'])], undefined, roller(seen));
    expect(seen.find(([e]) => e.startsWith('1d20'))![1]).toBe('disadvantage');
    expect(o!.saveMode).toBe('disadvantage');
    expect(o!.saveNotes).toEqual(['Disadvantage: Restrained']);
  });

  it.each(['Paralyzed', 'Petrified', 'Stunned', 'Unconscious'])('fails a STR or DEX save automatically when %s, with no d20', (condition) => {
    for (const saveAbility of ['str', 'dex'] as const) {
      const seen: [string, RollMode][] = [];
      const [o] = resolveTargetSaves({ ...BLAST, saveAbility }, [node([condition])], undefined, roller(seen));
      expect(o).toMatchObject({ passed: false, autoFail: true, appliedDamage: 20, saveNotes: [`Automatic failure: ${condition}`] });
      expect(seen.some(([e]) => e.startsWith('1d20'))).toBe(false);
    }
  });

  it('leaves other saves and a save with no ability alone', () => {
    expect(targetSaveState(['Paralyzed'], 'con')).toEqual({ mode: 'normal', autoFail: false, notes: [] });
    expect(targetSaveState(['Paralyzed'], undefined)).toEqual({ mode: 'normal', autoFail: false, notes: [] });
    const [o] = resolveTargetSaves(BLAST, [node()], undefined, roller());
    expect(o).toMatchObject({ passed: true, appliedDamage: 10 });
    expect(o!.saveNotes).toBeUndefined();
  });

  it('applies the same rules to the save a hit forces, from the conditions it is given', () => {
    const bite: Activity = {
      id: 'b', name: 'Bite', type: 'attack', actionEconomy: 'action', attackBonusFormula: '+9', damageFormula: '5', damageType: 'piercing',
      hitSave: { ability: 'dex', dc: 10, damageFormula: '12', damageType: 'poison', onSuccess: 'none' },
    };
    const hit = (conditions?: string[]) =>
      resolveTargetAttack(bite, node(), 'normal', undefined, roller(), undefined, 3, 'standard', '', 20, undefined, undefined, conditions);
    expect(hit().hitSave).toMatchObject({ passed: true, appliedDamage: 0 });
    // a sheet condition the token does not carry
    expect(hit(['Stunned']).hitSave).toMatchObject({ passed: false, autoFail: true, appliedDamage: 12, notes: ['Automatic failure: Stunned'] });
    expect(hit(['Stunned']).appliedDamage).toBe(17);
  });
});
