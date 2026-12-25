import { describe, expect, it } from 'vitest';
import type { Activity, CompendiumEntity } from '../../types/compendium';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';
import { resolveTargetSaves } from '../target-combat';
import { advanceToNextTurn } from '../combat-machine';
import { fixTurnDamage } from '../srd-data-fix';
import monsters14 from '../../custom-content/monsters/srd-2014-monsters.json';
import monsters24 from '../../custom-content/monsters/srd-2024-monsters.json';

function makeNode(id: string, name: string, creatureType: string, traits: string[] = []): CombatantNode {
  return {
    id,
    name,
    kind: 'monster',
    initiative: 10,
    dexModifier: 0,
    ac: 12,
    hp: { current: 30, max: 30, temp: 0 },
    conditions: [],
    monsterMeta: { ac: 12, hp: 30, dexModifier: 0, creatureType, traits },
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
  };
}

describe('Phase 4: creature-type save modes', () => {
  it('gives constructs disadvantage on Shatter and cancels with Magic Resistance', () => {
    const shatter: Activity = {
      id: 'sh',
      name: 'Shatter',
      type: 'save',
      actionEconomy: 'action',
      saveAbility: 'con',
      saveDcFormula: '14',
      damageFormula: '6',
      damageType: 'thunder',
      spellLevel: 2,
      affects: { disadvantage: ['construct'] },
    };
    const seenModes: Record<string, string> = {};
    const roller = (_expr: string, mode: string) => {
      if (mode !== 'normal' || !('__skip' in seenModes)) return { total: 10 };
      return { total: 10 };
    };
    const golem = makeNode('g', 'Golem', 'construct');
    const bandit = makeNode('b', 'Bandit', 'humanoid');
    const magicGolem = makeNode('mg', 'Magic Golem', 'construct', ['Magic Resistance: advantage on saves against spells.']);

    const outcomes = resolveTargetSaves(shatter, [golem, bandit, magicGolem], 14, roller);
    expect(outcomes[0]!.saveMode).toBe('disadvantage');
    expect(outcomes[0]!.saveNotes).toContain('construct (disadvantage)');
    expect(outcomes[1]!.saveMode).toBeUndefined();
    // Advantage (Magic Resistance) + Disadvantage (construct) cancel to normal
    expect(outcomes[2]!.saveMode).toBeUndefined();
    expect(outcomes[2]!.saveNotes).toContain('Advantage: Magic Resistance');
    expect(outcomes[2]!.saveNotes).toContain('construct (disadvantage)');
  });
});

describe('Phase 4: Flesh to Stone permanent on expire', () => {
  it('converts a permanentOnExpire effect to indefinite non-concentration when timer hits 0', () => {
    const caster = makeNode('c', 'Wizard', 'humanoid');
    caster.initiative = 20;
    const target = makeNode('t', 'Ogre', 'giant');
    target.initiative = 10;
    target.conditions = ['Petrified'];

    const state: CombatEncounterState = {
      id: 'enc-1',
      name: 'Test',
      round: 10,
      activeTurnIndex: 1,
      initiativeRolled: true,
      combatants: [caster, target],
      activeEffects: [
        {
          id: 'fts-1',
          name: 'Flesh to Stone',
          sourceCombatantId: 'c',
          targetCombatantId: 't',
          isConcentration: true,
          expiration: 'concentration',
          roundsRemaining: 1,
          conditions: ['Petrified'],
          permanentOnExpire: true,
        },
      ],
      log: [],
    };

    const next = advanceToNextTurn(state);
    expect(next.activeEffects).toHaveLength(1);
    const eff = next.activeEffects[0]!;
    expect(eff.isConcentration).toBe(false);
    expect(eff.expiration).toBe('indefinite');
    expect(eff.roundsRemaining).toBeUndefined();
    expect(eff.permanentOnExpire).toBeUndefined();
    expect(next.log.some((l) => l.message.includes('is now permanent'))).toBe(true);
  });
});

describe('SRD repeating turn damage wiring', () => {
  it('attaches turnDamage to the built-in SRD monsters and is idempotent', () => {
    const m14 = monsters14 as unknown as CompendiumEntity[];
    const m24 = monsters24 as unknown as CompendiumEntity[];
    const fe = m14.find((m) => m.id === 'srd14-mob-fire-elemental')!;
    const touch = fe.activities.find((a) => a.name === 'Touch')!;
    expect(touch.inflicts?.turnDamage).toEqual({ dice: '1d10', type: 'fire', when: 'start' });

    const we = m24.find((m) => m.id === 'srd24-mob-water-elemental')!;
    const whelm = we.activities.find((a) => a.name === 'Whelm')!;
    expect(whelm.inflicts?.turnDamage).toEqual({ dice: '2d8', type: 'bludgeoning', when: 'start' });

    expect(fixTurnDamage(m14).report.changed).toEqual({});
    expect(fixTurnDamage(m24).report.changed).toEqual({});
  });
});
