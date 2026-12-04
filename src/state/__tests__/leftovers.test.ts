// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase } from './storeHarness';
import { db } from '../../storage/db';
import { darkvisionOf } from '../../engine/vtt-vision';

useFreshDatabase();
afterEach(() => vi.restoreAllMocks());

const cardLine = (h: Awaited<ReturnType<typeof setupStore>>, label: string) =>
  h.result.current.consoleLines.find((l) => l.card?.label === label);

describe('roll cards for lines that used to be plain text', () => {
  it('death save: card labelled "Death Save", kind roll even on a failure', async () => {
    const h = await setupStore();
    vi.spyOn(Math, 'random').mockReturnValue(0.2); // d20 = 5: failure
    act(() => h.result.current.rollDeathSave());
    const fail = cardLine(h, 'Death Save');
    expect(fail?.kind).toBe('roll');
    expect(fail?.tone).toBe('warn');
    expect(fail?.card?.d20?.kept).toEqual([5]);
    expect(fail?.card?.notes).toEqual(['Failure 1/3']);
    await vi.waitFor(async () => {
      const rows = await db.gameLog.where('campaignId').equals(h.result.current.campaign.id).toArray();
      expect(rows.some((r) => r.kind === 'roll' && r.card?.label === 'Death Save')).toBe(true);
    });
    vi.spyOn(Math, 'random').mockReturnValue(0.99); // natural 20
    act(() => h.result.current.rollDeathSave());
    expect(h.result.current.consoleLines.find((l) => l.card?.notes?.includes('Natural 20: regains 1 HP'))?.card?.label).toBe('Death Save');
  });

  it('hit die and bulk hit dice make cards', async () => {
    const h = await setupStore();
    act(() => h.result.current.adjustHp(-60));
    act(() => h.result.current.spendHitDie());
    const one = cardLine(h, 'Hit Die');
    expect(one?.kind).toBe('roll');
    expect(one?.card?.notes?.[0]).toMatch(/^healed \d+ HP$/);
    act(() => h.result.current.spendHitDiceBulk(2));
    const bulk = cardLine(h, 'Hit Dice');
    expect(bulk?.card?.expression).toMatch(/^2d\d+/);
    expect(bulk?.card?.notes?.[1]).toMatch(/^healed \d+ HP$/);
  });

  it('concentration save: card with DC and the outcome', async () => {
    const h = await setupStore();
    vi.spyOn(Math, 'random').mockReturnValue(0); // d20 = 1: fails DC 30
    act(() => h.result.current.rollConcentrationSave(30));
    const line = cardLine(h, 'Concentration Save');
    expect(line?.kind).toBe('roll');
    expect(line?.card?.notes).toEqual(['DC 30', 'Failed']);
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    act(() => h.result.current.rollConcentrationSave(5));
    expect(h.result.current.consoleLines.find((l) => l.card?.notes?.includes('Maintained'))?.card?.label).toBe('Concentration Save');
  });

  it('divine smite: a radiant damage card', async () => {
    const h = await setupStore();
    act(() => h.result.current.divineSmite(1));
    const line = cardLine(h, 'Divine Smite');
    expect(line?.kind).toBe('roll');
    expect(line?.card?.damage?.[0]).toMatchObject({ formula: '2d8', type: 'radiant' });
    expect(line?.card?.damage?.[0]?.total).toBe(line?.card?.total);
  });
});

describe('setCombatantDarkvision', () => {
  it('clamps, rounds to 5, and 0 removes the field', async () => {
    const h = await setupStore();
    act(() => h.result.current.addMonsterToEncounter('Cultist', 12, 9, 1));
    const id = () => h.result.current.encounter.combatants.find((c) => c.name === 'Cultist')!.id;
    const node = () => h.result.current.encounter.combatants.find((c) => c.name === 'Cultist')!;
    expect(darkvisionOf(node())).toBe(0);
    act(() => h.result.current.setCombatantDarkvision(id(), 62));
    expect(node().darkvisionFeet).toBe(60);
    expect(darkvisionOf(node())).toBe(60);
    act(() => h.result.current.setCombatantDarkvision(id(), 9999));
    expect(node().darkvisionFeet).toBe(300);
    act(() => h.result.current.setCombatantDarkvision(id(), 0));
    expect('darkvisionFeet' in node()).toBe(false);
  });
});

describe('whisper to a player', () => {
  it('is refused without a hosted table, for empty text and for an unknown seat', async () => {
    const h = await setupStore();
    let ok = true;
    act(() => {
      ok = h.result.current.sendWhisperToPlayer('pl-ann', 'psst');
    });
    expect(ok).toBe(false);
    act(() => h.result.current.hostLocalTable('WHISPER-TEST'));
    act(() => {
      ok = h.result.current.sendWhisperToPlayer('pl-ann', 'psst');
    });
    expect(ok).toBe(false);
    act(() => {
      ok = h.result.current.sendWhisperToPlayer('pl-ann', '   ');
    });
    expect(ok).toBe(false);
    expect(h.result.current.consoleLines.some((l) => l.kind === 'whisper')).toBe(false);
  });
});

describe('companion hit points follow the encounter copy', () => {
  it('writes the copy hp back to the sheet, and a sheet-side edit is not undone', async () => {
    const h = await setupStore();
    act(() => h.result.current.addCompanion({ kind: 'familiar', name: 'Pip', ac: 12, hp: 10 }));
    const comp = () => h.result.current.rawChar.companions![0]!;
    act(() => h.result.current.addCompanionToEncounter(comp().id));
    const copy = () => h.result.current.encounter.combatants.find((c) => c.id.startsWith(`${comp().id}-enc-`))!;
    expect(comp().node.hp.current).toBe(10);
    act(() => h.result.current.adjustCombatantHp(copy().id, -4));
    expect(copy().hp.current).toBe(6);
    expect(comp().node.hp.current).toBe(6);
    // the sheet changes by itself: the stale copy must not overwrite it
    act(() => h.result.current.adjustCompanionHp(comp().id, 2));
    expect(comp().node.hp.current).toBe(8);
    expect(copy().hp.current).toBe(6);
  });
});
