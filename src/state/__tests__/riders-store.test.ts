// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase } from './storeHarness';
import type { ResolvedActivity } from '../../types/character';

useFreshDatabase();
afterEach(() => vi.restoreAllMocks());

const rapier: ResolvedActivity = {
  id: 'act-rapier',
  name: 'Test Rapier',
  type: 'attack',
  actionEconomy: 'action',
  parentItemId: 'item-test-rapier',
  parentItemName: 'Test Rapier',
  concentration: false,
  computedAttackBonus: 20,
  computedSaveDc: null,
  computedDamage: '1d8+3',
  damageType: 'piercing',
  weaponRanged: false,
  weaponProperties: ['finesse'],
};
const club: ResolvedActivity = { ...rapier, id: 'act-club', name: 'Test Club', weaponProperties: ['light'] };

const lastCard = (h: Awaited<ReturnType<typeof setupStore>>, label: string) =>
  [...h.result.current.consoleLines].reverse().find((l) => l.card?.label === label);

describe('rider toggles', () => {
  it('toggleRider keeps Bless, Rage and Sneak in activeBuffs and every other rider in activeRiders', async () => {
    const h = await setupStore();
    act(() => h.result.current.toggleRider('rage'));
    act(() => h.result.current.toggleRider('hex'));
    expect(h.result.current.activeBuffs.rage).toBe(true);
    expect(h.result.current.activeRiders).toEqual({ hex: true });
    act(() => h.result.current.toggleRider('hex'));
    expect(h.result.current.activeRiders).toEqual({ hex: false });
  });

  it('a rider that is on adds to the attack and shows on the card', async () => {
    const h = await setupStore();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    act(() => h.result.current.toggleRider('hex'));
    act(() => h.result.current.triggerActivity(rapier));
    const card = lastCard(h, 'Test Rapier Attack');
    expect(card?.text).toContain('[Hex +1d6 necrotic]');
    expect(card?.card?.damage?.[0]?.formula).toContain('1d6');
    expect(card?.card?.damage?.[0]?.type).toBe('piercing');
    expect(h.result.current.activeRiders.hex).toBe(true);
  });

  it('Sneak Attack switches itself off after an attack roll that used it, and is kept for one that did not', async () => {
    const h = await setupStore();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    act(() => h.result.current.toggleRider('sneak-attack'));
    act(() => h.result.current.triggerActivity(club));
    expect(h.result.current.activeBuffs.sneakAttack).toBe(true);
    expect(lastCard(h, 'Test Club Attack')?.text).not.toContain('Sneak');
    act(() => h.result.current.triggerActivity(rapier));
    expect(lastCard(h, 'Test Rapier Attack')?.text).toContain('Sneak +');
    expect(h.result.current.activeBuffs.sneakAttack).toBe(false);
  });
});

describe('spend riders', () => {
  it('spendRider rolls the rider dice for the slot level and divineSmite is the same thing', async () => {
    const h = await setupStore();
    act(() => h.result.current.spendRider('divine-smite', 1));
    expect(lastCard(h, 'Divine Smite')?.card?.damage?.[0]).toMatchObject({ formula: '2d8', type: 'radiant' });
    act(() => h.result.current.divineSmite(1));
    expect(h.result.current.consoleLines.filter((l) => l.card?.label === 'Divine Smite')).toHaveLength(2);
  });

  it('an unknown or non-spend rider id is refused with a warning', async () => {
    const h = await setupStore();
    act(() => h.result.current.spendRider('rage', 1));
    expect(h.result.current.consoleLines.some((l) => l.tone === 'warn' && l.text.includes('No such spend button'))).toBe(true);
  });

  it('rider toggles switch off when another character is opened', async () => {
    const h = await setupStore();
    act(() => h.result.current.toggleRider('rage'));
    act(() => h.result.current.toggleRider('hex'));
    await act(async () => {
      await h.result.current.createNewCharacter('Toggle Test Hero');
    });
    expect(h.result.current.activeBuffs.rage).toBe(false);
    expect(h.result.current.activeRiders).toEqual({});
  });
});
