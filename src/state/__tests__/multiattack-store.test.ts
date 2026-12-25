// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase, logTexts, type StoreHook } from './storeHarness';
import type { Activity } from '../../types/compendium';
import type { ResolvedActivity } from '../../types/character';

useFreshDatabase();

const d20 = (n: number) => vi.spyOn(Math, 'random').mockReturnValue((n - 0.5) / 20);
const node = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;

const CLAW: Activity = {
  id: 'claw',
  name: 'Claw',
  type: 'attack',
  actionEconomy: 'action',
  attackBonusFormula: '+100',
  damageFormula: '5',
  damageType: 'slashing',
};

const BREATH: Activity = {
  id: 'breath',
  name: 'Fire Breath (Recharge 5-6)',
  type: 'attack',
  actionEconomy: 'action',
  attackBonusFormula: '+100',
  damageFormula: '20',
  damageType: 'fire',
};

const BLESS = {
  id: 'b',
  name: 'Bless',
  type: 'utility',
  actionEconomy: 'action',
  computedAttackBonus: null,
  computedSaveDc: null,
  concentration: true,
  parentItemId: 'none',
  parentItemName: 'Bless',
} as ResolvedActivity;

async function setupFight(targetHp: number) {
  const h = await setupStore();
  await act(async () => h.result.current.createNewCharacter('Hero'));
  await act(async () =>
    h.result.current.persistCharacter((c) => ({ ...c, hp: { current: targetHp, max: targetHp, temp: 0 } }))
  );
  const heroId = h.result.current.rawChar.id;
  await act(async () => h.result.current.resetEncounter());
  for (const c of h.result.current.encounter.combatants) {
    await act(async () => h.result.current.removeCombatant(c.id));
  }
  await act(async () => h.result.current.addPartyToEncounter([heroId]));
  let beastId = '';
  await act(async () => {
    beastId = h.result.current.addMonsterToEncounter(
      'Beast',
      10,
      50,
      0,
      [CLAW, BREATH],
      '3',
      { ac: 12, hp: 50, dexModifier: 0 },
      '',
      undefined,
      { x: 2, y: 2 }
    );
  });
  await act(async () => h.result.current.moveCombatantToken(heroId, 1, 2));
  return { h, heroId, beastId };
}

describe('triggerMultiattack', () => {
  it('accumulates damage across consecutive hits (3 hits for 5 takes 15) and restores all on one Undo', async () => {
    const { h, heroId } = await setupFight(30);
    d20(12);
    await act(async () =>
      h.result.current.triggerMultiattack('Beast', [heroId], [{ actionName: 'Claw', count: 3 }], [CLAW, BREATH])
    );
    expect(node(h, heroId).hp.current).toBe(15);

    await act(async () => h.result.current.undo());
    expect(node(h, heroId).hp.current).toBe(30);
  });

  it('stops when the target drops halfway and reports remaining attacks', async () => {
    const { h, heroId } = await setupFight(8);
    d20(12);
    await act(async () =>
      h.result.current.triggerMultiattack('Beast', [heroId], [{ actionName: 'Claw', count: 3 }], [CLAW, BREATH])
    );
    expect(node(h, heroId).hp.current).toBe(0);
    expect(logTexts(h).some((t) => t.includes('target dropped — stopped with 1 attack(s) remaining'))).toBe(true);
  });

  it('never executes recharge actions automatically', async () => {
    const { h, heroId } = await setupFight(30);
    d20(12);
    await act(async () =>
      h.result.current.triggerMultiattack(
        'Beast',
        [heroId],
        [
          { actionName: 'Fire Breath (Recharge 5-6)', count: 1 },
          { actionName: 'Claw', count: 1 },
        ],
        [CLAW, BREATH]
      )
    );
    expect(node(h, heroId).hp.current).toBe(25);
  });

  it('checks concentration on each hit while the target is alive and concentrating', async () => {
    const { h, heroId } = await setupFight(30);
    await act(async () => h.result.current.triggerActivity(BLESS));
    d20(12);
    await act(async () =>
      h.result.current.triggerMultiattack('Beast', [heroId], [{ actionName: 'Claw', count: 3 }], [CLAW, BREATH])
    );
    const checks = logTexts(h).filter((t) => t.includes('Concentration Check required: DC 10'));
    expect(checks.length).toBe(3);
  });
});
