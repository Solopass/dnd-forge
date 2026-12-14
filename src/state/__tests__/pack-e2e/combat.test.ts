// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase, type StoreHook } from '../storeHarness';
import { crToXp } from '../../../engine/encounter-math';
import { packEntityId } from '../fixtures/everything-pack';
import { createStormcaller, installEverythingPack, sheetActivity } from './helpers';

// The everything pack in a fight: pack monsters in the encounter and on the map, pack spells against them.
useFreshDatabase();
afterEach(() => vi.unstubAllGlobals());

const SPELLS = ['thunder-lash', 'static-field'].map(packEntityId);
const combatant = (h: StoreHook, id: string) => h.result.current.encounter.combatants.find((c) => c.id === id)!;
const slot = (h: StoreHook, level: number) => h.result.current.rawChar.resources.find((r) => r.id === `spell_slot_${level}`)!.current;
/** A Math.random value that makes a d20 show `face`. */
const d20 = (face: number) => (face - 1 + 0.5) / 20;

function spawn(h: StoreHook, name: string, at: { x: number; y: number }): string {
  let ids: string[] = [];
  act(() => {
    ids = h.result.current.spawnMonsterFromCompendium(name, 1, at);
  });
  expect(ids).toHaveLength(1);
  return ids[0]!;
}

describe('everything pack: monsters and spells in an encounter', () => {
  it('pack monsters spawn with their stat block, sit on the map and can be moved', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    const wisp = spawn(h, 'Gale Wisp', { x: 4, y: 5 });
    const hound = spawn(h, 'Storm Hound', { x: 8, y: 5 });

    expect(combatant(h, wisp)).toMatchObject({ name: 'Gale Wisp', kind: 'monster', ac: 13, hp: { current: 22, max: 22 }, cr: '1', size: 'small', dexModifier: 3, x: 4, y: 5 });
    expect(combatant(h, wisp).monsterMeta).toMatchObject({ saves: 'Dex +5, Wis +2', resistances: ['lightning'] });
    expect(combatant(h, wisp).actions?.map((a) => a.name)).toEqual(['Shock', 'Burst']);
    expect(combatant(h, hound)).toMatchObject({ name: 'Storm Hound', kind: 'monster', ac: 14, hp: { current: 37, max: 37 }, cr: '2', size: 'large', dexModifier: 2 });
    expect(combatant(h, hound).actions?.find((a) => a.name === 'Bite')).toMatchObject({ type: 'attack', damageFormula: '2d6+3', damageType: 'piercing' });
    expect(combatant(h, wisp).actions?.[0]?.hitSave).toEqual({ ability: 'con', dc: 12, damageFormula: '2d6', damageType: 'poison', onSuccess: 'half' });
    expect(crToXp(combatant(h, wisp).cr)).toBe(200);
    expect(crToXp(combatant(h, hound).cr)).toBe(450);

    act(() => h.result.current.moveCombatants([{ id: wisp, x: 6, y: 7 }, { id: hound, x: 10, y: 2 }]));
    expect(combatant(h, wisp)).toMatchObject({ x: 6, y: 7 });
    expect(combatant(h, hound)).toMatchObject({ x: 10, y: 2 });
  });

  it('an attack spell hits, spends its slot and deals its dice; a higher slot adds the upcast dice', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, SPELLS);
    const hound = spawn(h, 'Storm Hound', { x: 8, y: 5 });

    // d20 shows 11: 11 + 5 hits AC 14. Every d8 shows 5.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    act(() => h.result.current.triggerActivity(sheetActivity(h, 'Thunder Lash'), undefined, false, [hound]));
    expect(slot(h, 1)).toBe(3);
    expect(combatant(h, hound).hp.current).toBe(37 - 15);
    const card = h.result.current.consoleLines.find((l) => l.card && l.text.includes('Thunder Lash'))!;
    // a targeted card names the target in the damage row
    expect(card.card).toMatchObject({ attack: { total: 16, hit: true }, damage: [{ formula: 'Storm Hound', total: 15, type: 'thunder' }] });

    act(() => h.result.current.triggerActivity(sheetActivity(h, 'Thunder Lash'), 2, false, [hound]));
    expect(slot(h, 1)).toBe(3);
    expect(slot(h, 2)).toBe(1);
    expect(combatant(h, hound).hp.current).toBe(37 - 15 - 20);
  });

  it('a save spell uses the monster\'s own save bonus and halves the damage on a save', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, SPELLS);
    const wisp = spawn(h, 'Gale Wisp', { x: 4, y: 5 });
    const hound = spawn(h, 'Storm Hound', { x: 8, y: 5 });
    const dc = sheetActivity(h, 'Static Field').computedSaveDc!;
    expect(dc).toBe(13);

    // d20 shows 9. The wisp saves with its listed Dex +5 (14); with only its Dexterity modifier (+3) it would fail.
    // The hound has no listed saves: 9 + 2 fails.
    vi.spyOn(Math, 'random').mockReturnValue(d20(9));
    act(() => h.result.current.triggerActivity(sheetActivity(h, 'Static Field'), undefined, false, [wisp, hound]));
    expect(slot(h, 2)).toBe(1);
    const dealt = { wisp: 22 - combatant(h, wisp).hp.current, hound: 37 - combatant(h, hound).hp.current };
    // 3d6 with every die showing 3 = 9. Hound: failed, 9. Wisp: saved (half, 4) and resists lightning (half again, 2).
    expect(dealt).toEqual({ wisp: 2, hound: 9 });
  });

  it('a pack monster attacks the character: the hit lands and makes a roll card', async () => {
    const h = await setupStore();
    await installEverythingPack(h);
    await createStormcaller(h, []);
    const hound = spawn(h, 'Storm Hound', { x: 8, y: 5 });
    const pc = h.result.current.encounter.combatants.find((c) => c.kind === 'pc')!;
    const bite = combatant(h, hound).actions!.find((a) => a.name === 'Bite')!;
    const before = pc.hp.current;

    vi.spyOn(Math, 'random').mockReturnValue(d20(20));
    act(() => h.result.current.targetAttackCombatants('Storm Hound', [pc.id], bite, 5));
    expect(combatant(h, pc.id).hp.current).toBeLessThan(before);
    const card = h.result.current.consoleLines.find((l) => l.card && l.text.includes('Bite'))!;
    expect(card.card?.damage?.[0]?.type).toBe('piercing');
  });
});
