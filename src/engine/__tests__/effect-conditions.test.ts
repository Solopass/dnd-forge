import { describe, expect, it } from 'vitest';
import type { ActiveEffect, CombatEncounterState, CombatantNode } from '../../types/combat';
import {
  afterRepeatSave,
  damageEndedLines,
  inflictConditions,
  isImmuneTo,
  isIncapacitating,
  mergePlayerConditions,
  repeatSavesOf,
  replaceConcentration,
  settleEffectConditions,
  turnDamagesOf,
} from '../effect-conditions';

function makeNode(overrides: Partial<CombatantNode> & { id: string; name: string }): CombatantNode {
  return {
    kind: 'monster',
    initiative: 10,
    dexModifier: 0,
    hp: { current: 20, max: 20, temp: 0 },
    ac: 12,
    conditions: [],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    ...overrides,
  };
}

function makeEnc(combatants: CombatantNode[], activeEffects: ActiveEffect[] = [], activeTurnIndex = 0): CombatEncounterState {
  return {
    id: 'enc-1',
    name: 'Test Encounter',
    round: 1,
    activeTurnIndex,
    combatants,
    activeEffects,
    log: [],
  };
}

describe('effect-conditions', () => {
  describe('isIncapacitating', () => {
    it('recognizes all incapacitating conditions case-insensitively', () => {
      for (const c of ['Incapacitated', 'paralyzed', 'PETRIFIED', 'Stunned', 'unconscious']) {
        expect(isIncapacitating(c)).toBe(true);
      }
      expect(isIncapacitating('Prone')).toBe(false);
      expect(isIncapacitating('Poisoned')).toBe(false);
    });
  });

  describe('isImmuneTo', () => {
    it('checks both conditionImmunities and immunities case-insensitively', () => {
      const target = makeNode({
        id: 'm1',
        name: 'Golem',
        monsterMeta: {
          ac: 15,
          hp: 40,
          dexModifier: 0,
          conditionImmunities: ['Charmed', '  Poisoned '],
          immunities: ['Frightened'],
        },
      });
      expect(isImmuneTo(target, 'charmed')).toBe(true);
      expect(isImmuneTo(target, 'poisoned')).toBe(true);
      expect(isImmuneTo(target, 'frightened')).toBe(true);
      expect(isImmuneTo(target, 'stunned')).toBe(false);
    });
  });

  describe('inflictConditions and settleEffectConditions', () => {
    it('applies conditions, handles immunity, and skips creatures that are too large', () => {
      const caster = makeNode({ id: 'c1', name: 'Wizard', kind: 'pc' });
      const goblin = makeNode({ id: 'm1', name: 'Goblin', size: 'small' });
      const giant = makeNode({ id: 'm2', name: 'Giant', size: 'huge' });
      const construct = makeNode({
        id: 'm3',
        name: 'Armor',
        size: 'medium',
        monsterMeta: { ac: 18, hp: 33, dexModifier: 0, conditionImmunities: ['Frightened'] },
      });
      const enc = makeEnc([caster, goblin, giant, construct]);
      const { state, lines } = inflictConditions(enc, {
        sourceId: 'c1',
        name: 'Cause Fear',
        inflicts: { conditions: ['Frightened'], maxSize: 'large', concentration: true, repeat: 'end' },
        save: { ability: 'wis', dc: 14 },
        isSpell: true,
        targetIds: ['m1', 'm2', 'm3'],
      });
      expect(state.combatants.find((c) => c.id === 'm1')?.conditions).toContain('Frightened');
      expect(state.combatants.find((c) => c.id === 'm2')?.conditions).toEqual([]);
      expect(state.combatants.find((c) => c.id === 'm3')?.conditions).toEqual([]);
      expect(lines).toHaveLength(3);
      expect(lines[1]?.text).toContain('too large');
      expect(lines[2]?.text).toContain('immune');
    });

    it('adds Prone directly to the token without creating a condition effect', () => {
      const caster = makeNode({ id: 'c1', name: 'Fighter', kind: 'pc' });
      const wolf = makeNode({ id: 'm1', name: 'Wolf' });
      const enc = makeEnc([caster, wolf]);
      const { state } = inflictConditions(enc, {
        sourceId: 'c1',
        name: 'Trip Attack',
        inflicts: { conditions: ['Prone'] },
        targetIds: ['m1'],
      });
      expect(state.combatants.find((c) => c.id === 'm1')?.conditions).toEqual(['Prone']);
      expect(state.activeEffects).toHaveLength(0);
    });

    it('removes linked effects when primary condition is removed by hand', () => {
      const caster = makeNode({ id: 'c1', name: 'Caster', kind: 'pc' });
      const target = makeNode({ id: 'm1', name: 'Ogre', conditions: ['Poisoned', 'Unconscious'] });
      const primary: ActiveEffect = {
        id: 'e1',
        name: 'Drow Poison',
        sourceCombatantId: 'c1',
        targetCombatantId: 'm1',
        isConcentration: false,
        expiration: 'indefinite',
        conditions: ['Poisoned'],
      };
      const linked: ActiveEffect = {
        id: 'e1-5',
        name: 'Drow Poison',
        sourceCombatantId: 'c1',
        targetCombatantId: 'm1',
        isConcentration: false,
        expiration: 'indefinite',
        conditions: ['Unconscious'],
        linkedTo: 'e1',
      };
      const prev = makeEnc([caster, target], [primary, linked]);
      const next = makeEnc(
        [caster, { ...target, conditions: ['Unconscious'] }],
        [primary, linked]
      );
      const settled = settleEffectConditions(prev, next);
      expect(settled.activeEffects).toEqual([]);
      expect(settled.combatants.find((c) => c.id === 'm1')?.conditions).toEqual([]);
    });

    it('ends endsOnDamage effects when target takes damage and reports log lines', () => {
      const caster = makeNode({ id: 'c1', name: 'Mage', kind: 'pc' });
      const target = makeNode({ id: 'm1', name: 'Bandit', conditions: ['Unconscious'], hp: { current: 10, max: 10, temp: 0 } });
      const sleep: ActiveEffect = {
        id: 'e1',
        name: 'Sleep',
        sourceCombatantId: 'c1',
        targetCombatantId: 'm1',
        isConcentration: false,
        expiration: 'rounds_remaining',
        roundsRemaining: 10,
        conditions: ['Unconscious'],
        endsOnDamage: true,
      };
      const prev = makeEnc([caster, target], [sleep]);
      const damaged = makeEnc(
        [caster, { ...target, hp: { current: 7, max: 10, temp: 0 } }],
        [sleep]
      );
      const settled = settleEffectConditions(prev, damaged);
      expect(settled.activeEffects).toEqual([]);
      expect(settled.combatants.find((c) => c.id === 'm1')?.conditions).toEqual([]);
      expect(damageEndedLines(prev, settled)).toEqual([
        'Bandit takes damage and wakes up (no longer Unconscious from Sleep).',
      ]);
    });

    it('returns the same state reference when encounter id changes or nothing has conditions', () => {
      const a = makeEnc([makeNode({ id: 'c1', name: 'A' })]);
      const b = { ...a, id: 'enc-2' };
      expect(settleEffectConditions(a, b)).toBe(b);
      expect(settleEffectConditions(a, a)).toBe(a);
    });
  });

  describe('replaceConcentration', () => {
    it('drops old concentration effects but keeps justCast ones without the flag', () => {
      const caster = makeNode({ id: 'c1', name: 'Cleric', kind: 'pc' });
      const target = makeNode({ id: 'm1', name: 'Orc' });
      const oldEff: ActiveEffect = {
        id: 'old',
        name: 'Bless',
        sourceCombatantId: 'c1',
        targetCombatantId: 'm1',
        isConcentration: true,
        expiration: 'concentration',
      };
      const freshEff: ActiveEffect = {
        id: 'fresh',
        name: 'Hold Person',
        sourceCombatantId: 'c1',
        targetCombatantId: 'm1',
        isConcentration: true,
        expiration: 'concentration',
        justCast: true,
      };
      const enc = makeEnc([caster, target], [oldEff, freshEff]);
      const result = replaceConcentration(enc, 'c1', 'New spell');
      expect(result.activeEffects).toHaveLength(1);
      expect(result.activeEffects[0]?.id).toBe('fresh');
      expect(result.activeEffects[0]?.justCast).toBeUndefined();
    });
  });

  describe('mergePlayerConditions', () => {
    it('replaces completely when known is undefined', () => {
      expect(mergePlayerConditions(['Prone'], ['Poisoned'], undefined)).toEqual(['Poisoned']);
    });

    it('keeps DM additions and applies player additions and removals relative to known', () => {
      expect(mergePlayerConditions(['Prone', 'Frightened'], ['Poisoned'], ['Prone'])).toEqual([
        'Frightened',
        'Poisoned',
      ]);
    });
  });

  describe('afterRepeatSave, repeatSavesOf, and turnDamagesOf', () => {
    it('ends non-tally effect on a passed save and keeps it on failure', () => {
      const target = makeNode({ id: 'm1', name: 'Orc' });
      const eff: ActiveEffect = {
        id: 'e1',
        name: 'Hold Person',
        sourceCombatantId: 'c1',
        targetCombatantId: 'm1',
        isConcentration: true,
        expiration: 'concentration',
        conditions: ['Paralyzed'],
        repeatSave: { ability: 'wis', dc: 14, when: 'end', spell: true },
      };
      const enc = makeEnc([target], [eff]);
      expect(afterRepeatSave(enc, eff, true)).toBeNull();
      expect(afterRepeatSave(enc, eff, false)).toBe(eff);
    });

    it('tracks tally saves and transitions via `then` on reaching failed threshold', () => {
      const target = makeNode({ id: 'm1', name: 'Orc' });
      const eff: ActiveEffect = {
        id: 'e1',
        name: 'Flesh to Stone',
        sourceCombatantId: 'c1',
        targetCombatantId: 'm1',
        isConcentration: true,
        expiration: 'concentration',
        conditions: ['Restrained'],
        repeatSave: { ability: 'con', dc: 15, when: 'end', spell: true, tally: { of: 3, passed: 0, failed: 2 } },
        then: { conditions: ['Petrified'], permanentOnExpire: true },
      };
      const enc = makeEnc([target], [eff]);
      const transitioned = afterRepeatSave(enc, eff, false);
      expect(transitioned?.id).toBe('e1-2');
      expect(transitioned?.conditions).toEqual(['Petrified']);
      expect(transitioned?.permanentOnExpire).toBe(true);
      expect(transitioned?.repeatSave).toBeUndefined();

      const passedOne: ActiveEffect = {
        ...eff,
        repeatSave: { ability: 'con', dc: 15, when: 'end', spell: true, tally: { of: 3, passed: 2, failed: 0 } },
      };
      expect(afterRepeatSave(enc, passedOne, true)).toBeNull();
    });

    it('filters repeat saves and turn damages by combatant and timing', () => {
      const effRepeat: ActiveEffect = {
        id: 'e1',
        name: 'Hold',
        sourceCombatantId: 'c1',
        targetCombatantId: 'm1',
        isConcentration: true,
        expiration: 'concentration',
        conditions: ['Paralyzed'],
        repeatSave: { ability: 'wis', dc: 13, when: 'end' },
      };
      const effDmg: ActiveEffect = {
        id: 'e2',
        name: 'Alchemist Fire',
        sourceCombatantId: 'c1',
        targetCombatantId: 'm1',
        isConcentration: false,
        expiration: 'indefinite',
        turnDamage: { dice: '1d4', type: 'fire', when: 'start' },
      };
      const enc = makeEnc([makeNode({ id: 'm1', name: 'Orc' })], [effRepeat, effDmg]);
      expect(repeatSavesOf(enc, 'm1', 'end')).toEqual([effRepeat]);
      expect(repeatSavesOf(enc, 'm1', 'start')).toEqual([]);
      expect(turnDamagesOf(enc, 'm1', 'start')).toEqual([effDmg]);
      expect(turnDamagesOf(enc, 'm1', 'end')).toEqual([]);
    });
  });
});
