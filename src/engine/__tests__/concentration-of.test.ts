import { describe, expect, it } from 'vitest';
import { concentrationOf } from '../combat-machine';
import type { ActiveEffect, CombatEncounterState, CombatantNode } from '../../types/combat';

const node = (id: string, name: string): CombatantNode => ({
  id,
  name,
  kind: 'pc',
  initiative: 10,
  dexModifier: 0,
  ac: 12,
  hp: { current: 10, max: 10, temp: 0 },
  conditions: [],
  turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
});

const eff = (id: string, name: string, source: string, target: string, isConcentration = true): ActiveEffect => ({
  id,
  name,
  sourceCombatantId: source,
  targetCombatantId: target,
  isConcentration,
  expiration: isConcentration ? 'concentration' : 'indefinite',
});

const enc = (activeEffects: ActiveEffect[]): CombatEncounterState => ({
  id: 'e',
  name: 'Fight',
  round: 1,
  activeTurnIndex: 0,
  combatants: [node('pc1', 'Brenna'), node('pc2', 'Pip'), node('pc3', 'Odo')],
  activeEffects,
  log: [],
});

describe('concentrationOf', () => {
  it('is null when the combatant holds nothing', () => {
    expect(concentrationOf(enc([]), 'pc1')).toBeNull();
    expect(concentrationOf(enc([eff('a', 'Bless', 'pc2', 'pc1')]), 'pc1')).toBeNull();
    expect(concentrationOf(enc([eff('a', 'Longstrider', 'pc1', 'pc1', false)]), 'pc1')).toBeNull();
  });

  it('names the spell once and lists who it is on, leaving the caster out', () => {
    const c = concentrationOf(enc([eff('a', 'Bless', 'pc1', 'pc1'), eff('b', 'Bless', 'pc1', 'pc2'), eff('c', 'Bless', 'pc1', 'pc3')]), 'pc1');
    expect(c).toEqual({ spellName: 'Bless', targetNames: ['Pip', 'Odo'] });
  });

  it('falls back to the hand-set condition, with no spell name', () => {
    expect(concentrationOf(enc([]), 'pc1', ['Concentrating'])).toEqual({ spellName: null, targetNames: [] });
    expect(concentrationOf(enc([]), 'pc1', ['Prone'])).toBeNull();
  });
});
