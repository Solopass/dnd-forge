// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Activity } from '../../types/compendium';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

function masteryAttack(name: string): Activity {
  return {
    id: `act-${name.toLowerCase().replace(/\s+/g, '-')}`,
    name,
    type: 'attack',
    actionEconomy: 'action',
    attackBonusFormula: '+20',
    damageFormula: '1',
    damageType: 'bludgeoning',
  };
}

describe('one-click Weapon Mastery apply prompt', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-pushes on Push hit without queueing a duplicate mastery prompt', async () => {
    const h = await setupStore();
    await act(async () => h.result.current.resetEncounter());
    for (const c of h.result.current.encounter.combatants) {
      await act(async () => h.result.current.removeCombatant(c.id));
    }

    const attackerId = h.result.current.rawChar.id;
    let targetId = '';
    await act(async () => h.result.current.addPartyToEncounter([attackerId]));
    await act(async () => {
      targetId = h.result.current.addMonsterToEncounter('Goblin', 10, 30);
    });
    await act(async () => h.result.current.moveCombatantToken(attackerId, 5, 5));
    await act(async () => h.result.current.moveCombatantToken(targetId, 6, 5));

    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    await act(async () => {
      h.result.current.targetAttackCombatants(
        h.result.current.rawChar.name,
        [targetId],
        masteryAttack('Heavy Club'),
        20,
        'Push',
        3
      );
    });

    expect(h.result.current.pendingMasteryPrompt).toBeNull();
    const moved = h.result.current.encounter.combatants.find((c) => c.id === targetId)!;
    expect(moved.x).toBe(8);
    expect(moved.y).toBe(5);
  });

  it('queues Topple with saveDc without auto-rolling and applies Prone on failed CON save', async () => {
    const h = await setupStore();
    await act(async () => h.result.current.resetEncounter());
    for (const c of h.result.current.encounter.combatants) {
      await act(async () => h.result.current.removeCombatant(c.id));
    }

    const attackerId = h.result.current.rawChar.id;
    let targetId = '';
    await act(async () => h.result.current.addPartyToEncounter([attackerId]));
    await act(async () => {
      targetId = h.result.current.addMonsterToEncounter('Orc', 10, 30);
    });
    await act(async () => h.result.current.moveCombatantToken(attackerId, 5, 5));
    await act(async () => h.result.current.moveCombatantToken(targetId, 6, 5));

    // 0.9 guarantees a hit (not a nat 1 auto-miss); Topple must NOT auto-apply Prone before the prompt is resolved.
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    await act(async () => {
      h.result.current.targetAttackCombatants(
        h.result.current.rawChar.name,
        [targetId],
        masteryAttack('Maul'),
        20,
        'Topple',
        4
      );
    });

    const beforeApply = h.result.current.encounter.combatants.find((c) => c.id === targetId)!;
    expect(beforeApply.conditions).not.toContain('Prone');
    expect(beforeApply.conditions).not.toContain('prone');

    const expectedDc = 8 + 4 + h.result.current.resolvedSheet.proficiencyBonus.final;
    expect(h.result.current.pendingMasteryPrompt?.mastery).toBe('Topple');
    expect(h.result.current.pendingMasteryPrompt?.saveDc).toBe(expectedDc);
    expect(h.result.current.pendingMasteryPrompt?.prompt).toContain(`CON save DC ${expectedDc} or Prone`);

    vi.spyOn(Math, 'random').mockReturnValue(0.01);
    await act(async () => h.result.current.applyPendingMastery());
    expect(h.result.current.pendingMasteryPrompt).toBeNull();
    const proneTarget = h.result.current.encounter.combatants.find((c) => c.id === targetId)!;
    expect(proneTarget.conditions).toContain('Prone');
    expect(proneTarget.conditions).not.toContain('prone');
  });

  it('queues multiple Topple prompts in FIFO order and clears stale prompts on turn advance', async () => {
    const h = await setupStore();
    await act(async () => h.result.current.resetEncounter());
    for (const c of h.result.current.encounter.combatants) {
      await act(async () => h.result.current.removeCombatant(c.id));
    }

    const attackerId = h.result.current.rawChar.id;
    let t1 = '';
    let t2 = '';
    await act(async () => h.result.current.addPartyToEncounter([attackerId]));
    await act(async () => {
      t1 = h.result.current.addMonsterToEncounter('Goblin A', 10, 30);
      t2 = h.result.current.addMonsterToEncounter('Goblin B', 10, 30);
    });
    await act(async () => h.result.current.moveCombatantToken(attackerId, 5, 5));
    await act(async () => h.result.current.moveCombatantToken(t1, 6, 5));
    await act(async () => h.result.current.moveCombatantToken(t2, 5, 6));

    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    await act(async () => {
      h.result.current.targetAttackCombatants(
        h.result.current.rawChar.name,
        [t1, t2],
        masteryAttack('Maul'),
        20,
        'Topple',
        4
      );
    });

    expect(h.result.current.pendingMasteryPrompt?.targetId).toBe(t1);
    await act(async () => h.result.current.dismissMasteryPrompt());
    expect(h.result.current.pendingMasteryPrompt?.targetId).toBe(t2);

    await act(async () => h.result.current.stepCombatTurn());
    expect(h.result.current.pendingMasteryPrompt).toBeNull();
  });

  it('dismisses Topple prompt without applying Prone', async () => {
    const h = await setupStore();
    await act(async () => h.result.current.resetEncounter());
    for (const c of h.result.current.encounter.combatants) {
      await act(async () => h.result.current.removeCombatant(c.id));
    }

    const attackerId = h.result.current.rawChar.id;
    let targetId = '';
    await act(async () => h.result.current.addPartyToEncounter([attackerId]));
    await act(async () => {
      targetId = h.result.current.addMonsterToEncounter('Bandit', 10, 40);
    });
    await act(async () => h.result.current.moveCombatantToken(attackerId, 5, 5));
    await act(async () => h.result.current.moveCombatantToken(targetId, 6, 5));

    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    await act(async () => {
      h.result.current.targetAttackCombatants(
        h.result.current.rawChar.name,
        [targetId],
        masteryAttack('Quarterstaff'),
        20,
        'Topple',
        3
      );
    });
    expect(h.result.current.pendingMasteryPrompt?.mastery).toBe('Topple');
    await act(async () => h.result.current.dismissMasteryPrompt());
    expect(h.result.current.pendingMasteryPrompt).toBeNull();
    const target = h.result.current.encounter.combatants.find((c) => c.id === targetId)!;
    expect(target.conditions).not.toContain('Prone');
    expect(target.conditions).not.toContain('prone');
  });
});
