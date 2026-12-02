import { describe, expect, it } from 'vitest';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';
import { healthBandOf, redactEncounterForPlayers } from '../live-redact';
import { parseLiveTableMessage } from '../live-protocol';

const econ = { action: false, bonus_action: false, reaction: false, free: false, special: false };

function node(over: Partial<CombatantNode> & { id: string; name: string }): CombatantNode {
  return { kind: 'monster', initiative: 10, dexModifier: 0, ac: 15, hp: { current: 30, max: 40, temp: 0 }, conditions: [], turnEconomyUsed: econ, ...over };
}

function encounter(): CombatEncounterState {
  return {
    id: 'e1',
    name: 'Ambush',
    round: 2,
    activeTurnIndex: 2,
    combatants: [
      node({ id: 'pc1', name: 'Ann', kind: 'pc', ac: 18, hp: { current: 20, max: 30, temp: 3 } }),
      node({ id: 'm-hidden', name: 'Lurker', hidden: true, notes: 'secret plan' }),
      node({
        id: 'm1',
        name: 'Goblin Boss',
        ac: 17,
        hp: { current: 9, max: 40, temp: 0 },
        notes: 'flees at 5 hp',
        monsterMeta: { ac: 17, hp: 40 } as never,
        actions: [{ id: 'a', name: 'Slash', type: 'attack' } as never],
        legendaryActions: { current: 1, max: 3 },
        rechargeStates: [{ name: 'Breath', minRoll: 5, available: true }],
      }),
    ],
    activeEffects: [
      { id: 'f1', name: 'Bless', sourceCombatantId: 'pc1', targetCombatantId: 'pc1', isConcentration: true, expiration: 'manual' as never },
      { id: 'f2', name: 'Curse', sourceCombatantId: 'm-hidden', targetCombatantId: 'pc1', isConcentration: false, expiration: 'manual' as never },
    ],
    log: [
      { id: 'l1', round: 1, timestamp: 1, message: 'Ann hits Goblin Boss', severity: 'info' },
      { id: 'l2', round: 1, timestamp: 2, message: 'Lurker stabs Ann', severity: 'info' },
    ],
  };
}

describe('healthBandOf', () => {
  it('maps hp ratio to a band', () => {
    expect(healthBandOf(0, 10)).toBe('down');
    expect(healthBandOf(-3, 10)).toBe('down');
    expect(healthBandOf(2, 10)).toBe('critical');
    expect(healthBandOf(5, 10)).toBe('bloodied');
    expect(healthBandOf(7, 10)).toBe('hurt');
    expect(healthBandOf(10, 10)).toBe('healthy');
  });
});

describe('redactEncounterForPlayers', () => {
  it('removes hidden combatants, their effects and log lines', () => {
    const out = redactEncounterForPlayers(encounter());
    expect(out.combatants.map((c) => c.id)).toEqual(['pc1', 'm1']);
    expect(out.activeEffects.map((e) => e.id)).toEqual(['f1']);
    expect(out.log.map((l) => l.id)).toEqual(['l1']);
    expect(JSON.stringify(out)).not.toContain('Lurker');
    expect(JSON.stringify(out)).not.toContain('m-hidden');
  });

  it('strips monster numbers and statblock, keeps the PC whole', () => {
    const out = redactEncounterForPlayers(encounter());
    const pc = out.combatants[0]!;
    expect(pc.hp).toEqual({ current: 20, max: 30, temp: 3 });
    expect(pc.ac).toBe(18);
    const boss = out.combatants[1]! as unknown as Record<string, unknown>;
    for (const key of ['hp', 'ac', 'monsterMeta', 'actions', 'notes', 'legendaryActions', 'rechargeStates']) {
      expect(boss).not.toHaveProperty(key);
    }
    expect(boss['healthBand']).toBe('critical');
    expect(boss['name']).toBe('Goblin Boss');
  });

  it('remaps the active turn, and gives -1 while a hidden combatant acts', () => {
    const enc = encounter();
    expect(redactEncounterForPlayers(enc).activeTurnIndex).toBe(1); // m1: index 2 -> 1
    expect(redactEncounterForPlayers({ ...enc, activeTurnIndex: 1 }).activeTurnIndex).toBe(-1);
    expect(redactEncounterForPlayers({ ...enc, activeTurnIndex: 0 }).activeTurnIndex).toBe(0);
  });

  it('does not change the DM copy', () => {
    const enc = encounter();
    const before = JSON.stringify(enc);
    redactEncounterForPlayers(enc);
    expect(JSON.stringify(enc)).toBe(before);
  });

  it('survives the receive side: band becomes stand-in numbers, no real ones', () => {
    const out = redactEncounterForPlayers(encounter());
    const parsed = parseLiveTableMessage({ type: 'encounter_state', senderId: 'h', senderName: 'DM', encounter: JSON.parse(JSON.stringify(out)) });
    expect(parsed?.type).toBe('encounter_state');
    if (parsed?.type !== 'encounter_state') return;
    const boss = parsed.encounter.combatants[1]!;
    expect(boss.healthBand).toBe('critical');
    expect(boss.hp.current).not.toBe(9);
    expect(boss.hp.max).toBe(100);
    expect(parsed.encounter.combatants[0]!.hp.current).toBe(20);
  });

  it('drops an unknown healthBand on receive', () => {
    const out = JSON.parse(JSON.stringify(redactEncounterForPlayers(encounter())));
    out.combatants[1].healthBand = 'nearly-dead-lol';
    out.combatants[1].hp = { current: 5, max: 6, temp: 0 };
    const parsed = parseLiveTableMessage({ type: 'encounter_state', senderId: 'h', senderName: 'DM', encounter: out });
    expect(parsed?.type === 'encounter_state' && parsed.encounter.combatants[1]!.healthBand).toBeFalsy();
  });

  it('sends map lights and ambient light, but nothing of a hidden token light', () => {
    const enc = encounter();
    enc.combatants = enc.combatants.map((c) =>
      c.id === 'm-hidden' ? { ...c, lightBrightFeet: 41, lightDimFeet: 43, darkvisionFeet: 97 } : c
    );
    enc.map = {
      cols: 20,
      rows: 12,
      gridFeet: 5,
      templates: [],
      ambientLight: 'dark',
      lights: [{ id: 'brazier', x: 3, y: 3, brightFeet: 20, dimFeet: 20 }],
    };
    const out = redactEncounterForPlayers(enc);
    expect(out.map?.ambientLight).toBe('dark');
    expect(out.map?.lights).toEqual([{ id: 'brazier', x: 3, y: 3, brightFeet: 20, dimFeet: 20 }]);
    const text = JSON.stringify(out);
    for (const secret of ['41', '43', '97']) expect(text).not.toContain(`"${secret}"`);
    expect(text).not.toContain('lightBrightFeet":41');
    expect(text).not.toContain('darkvisionFeet":97');
  });
});
