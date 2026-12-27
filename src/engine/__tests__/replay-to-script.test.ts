import { describe, expect, it } from 'vitest';
import { buildTimeline, type ReplayFrame } from '../replay';
import { parseCommandScript } from '../command-api';
import {
  extractDiceMacros,
  extractScriptFromReplay,
  findTurnBounds,
  formatCommandDsl,
} from '../replay-to-script';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';
import type { GameLogEvent } from '../game-log';

function makeUnit(overrides: Partial<CombatantNode> & { id: string; name: string }): CombatantNode {
  return {
    kind: 'pc',
    initiative: 10,
    hp: { current: 20, max: 20, temp: 0 },
    ac: 15,
    dexModifier: 2,
    conditions: [],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    x: 1,
    y: 1,
    ...overrides,
  };
}

function makeEncounter(round: number, activeTurnIndex: number, combatants: CombatantNode[]): CombatEncounterState {
  return {
    id: 'enc-1',
    name: 'Test Fight',
    round,
    activeTurnIndex,
    combatants,
    map: { cols: 10, rows: 10, gridFeet: 5, backgroundDataUrl: undefined, templates: [], fogCells: [], terrainCells: {}, doors: [], lights: [] },
  } as unknown as CombatEncounterState;
}

function makeKeyFrame(timestamp: number, enc: CombatEncounterState, seq: number): ReplayFrame {
  return { seq, sessionId: 's1', campaignId: 'c1', timestamp, kind: 'key', data: enc };
}

function makeEvent(overrides: Partial<GameLogEvent> & { timestamp: number; text: string }): GameLogEvent {
  return {
    campaignId: 'c1',
    kind: 'roll',
    senderId: 'pc-1',
    senderName: 'Aria',
    visibility: 'public',
    tone: 'roll',
    ...overrides,
  };
}

describe('replay-to-script', () => {
  it('extracts portable DSL that round-trips through parseCommandScript and rewrites actor to self', () => {
    const aria0 = makeUnit({ id: 'pc-1', name: 'Aria', x: 1, y: 1, hp: { current: 20, max: 20, temp: 0 } });
    const horse0 = makeUnit({ id: 'mount-1', name: 'Warhorse', kind: 'pc', x: 2, y: 1 });
    const goblin0 = makeUnit({ id: 'gob-1', name: 'Goblin', kind: 'monster', x: 5, y: 5, hp: { current: 7, max: 7, temp: 0 } });

    const aria1 = { ...aria0, x: 2, y: 1 };
    const aria2 = { ...aria0, x: 4, y: 2, elevationFeet: 10, mountedOnId: 'mount-1', mountControl: 'controlled' as const, holdingBreath: true, dodging: true, conditions: ['Blessed'] };
    const gob1 = { ...goblin0, hp: { current: 3, max: 7, temp: 0 } };

    const timeline = buildTimeline(
      [
        makeKeyFrame(1000, makeEncounter(1, 0, [aria0, horse0, goblin0]), 1),
        makeKeyFrame(1500, makeEncounter(1, 0, [aria1, horse0, goblin0]), 2),
        makeKeyFrame(2000, makeEncounter(1, 0, [aria2, horse0, gob1]), 3),
        makeKeyFrame(4000, makeEncounter(1, 1, [aria2, horse0, gob1]), 4),
      ],
      [
        makeEvent({
          timestamp: 2500,
          text: 'Sneak Attack: 12',
          card: { label: 'Sneak Attack', mode: 'normal', total: 12, expression: '3d6' },
        }),
        makeEvent({
          timestamp: 2600,
          kind: 'chat',
          text: 'Hold the line!',
          tone: 'info',
        }),
      ]
    );

    const res = extractScriptFromReplay(timeline, {
      actorRef: 'pc-1',
      collapseMoves: true,
      includeRolls: true,
      includeLogs: true,
      includeWaits: true,
    });

    expect(res.truncated).toBe(false);
    expect(res.commands.some((c) => c.type === 'move_token' && c.tokenId === 'self' && c.x === 4 && c.y === 2)).toBe(true);
    expect(res.commands.some((c) => c.type === 'set_elevation' && c.tokenId === 'self' && c.feet === 10)).toBe(true);
    expect(res.commands.some((c) => c.type === 'mount' && c.riderId === 'self' && c.mountId === 'mount-1')).toBe(true);
    expect(res.commands.some((c) => c.type === 'set_mount_control' && c.riderId === 'self' && c.control === 'controlled')).toBe(true);
    expect(res.commands.some((c) => c.type === 'hold_breath' && c.tokenId === 'self')).toBe(true);
    expect(res.commands.some((c) => c.type === 'dodge' && c.tokenId === 'self')).toBe(true);
    expect(res.commands.some((c) => c.type === 'toggle_condition' && c.tokenId === 'self' && c.condition === 'Blessed')).toBe(true);
    expect(res.commands.some((c) => c.type === 'adjust_hp' && c.tokenId === 'gob-1' && c.delta === -4)).toBe(true);
    expect(res.commands.some((c) => c.type === 'roll' && c.expr === '3d6' && c.label === 'Sneak Attack')).toBe(true);
    expect(res.commands.some((c) => c.type === 'log' && c.message.includes('Hold the line!'))).toBe(true);
    expect(res.commands.some((c) => c.type === 'wait')).toBe(true);
    expect(res.commands.some((c) => c.type === 'end_turn')).toBe(true);

    // Every generated line must parse cleanly back through parseCommandScript
    const reparsed = parseCommandScript(res.dsl);
    expect(reparsed.ok).toBe(true);
  });

  it('redacts hidden combatants, DM-only logs, and other HP deltas in playerView', () => {
    const aria0 = makeUnit({ id: 'pc-1', name: 'Aria', hp: { current: 20, max: 20, temp: 0 } });
    const spy0 = makeUnit({ id: 'gob-h', name: 'Night Spy', kind: 'monster', hidden: true, hp: { current: 10, max: 10, temp: 0 } });
    const gob0 = makeUnit({ id: 'gob-1', name: 'Goblin', kind: 'monster', hp: { current: 7, max: 7, temp: 0 } });

    const timeline = buildTimeline(
      [
        makeKeyFrame(1000, makeEncounter(1, 0, [aria0, spy0, gob0]), 1),
        makeKeyFrame(2000, makeEncounter(1, 0, [
          { ...aria0, hp: { current: 17, max: 20, temp: 0 } },
          { ...spy0, x: 4, y: 4 },
          { ...gob0, hp: { current: 2, max: 7, temp: 0 } },
        ]), 2),
      ],
      [
        makeEvent({ timestamp: 1500, senderName: 'DM', visibility: 'dm_hidden', text: 'Secret trap DC 18', kind: 'system' }),
        makeEvent({ timestamp: 1600, senderName: 'Night Spy', text: 'Night Spy moves', kind: 'system' }),
      ]
    );

    const res = extractScriptFromReplay(timeline, { actorRef: 'pc-1', playerView: true, includeLogs: true });
    expect(res.skippedHidden).toBeGreaterThan(0);
    expect(res.dsl).not.toContain('gob-h');
    expect(res.dsl).not.toContain('Secret trap');
    expect(res.dsl).not.toContain('Night Spy');
    expect(res.dsl).not.toContain('hp gob-1');
    expect(res.dsl).toContain('hp self -3');
  });

  it('caps commands at maxSteps and reports truncated', () => {
    const aria = makeUnit({ id: 'pc-1', name: 'Aria' });
    const frames: ReplayFrame[] = [];
    for (let i = 0; i < 60; i++) {
      frames.push(makeKeyFrame(1000 + i * 100, makeEncounter(1, 0, [{ ...aria, x: i % 10, y: Math.floor(i / 10) }]), i + 1));
    }
    const timeline = buildTimeline(frames, []);
    const res = extractScriptFromReplay(timeline, { actorRef: 'pc-1', collapseMoves: false, maxSteps: 10 });
    expect(res.truncated).toBe(true);
    expect(res.commands).toHaveLength(10);
    expect(res.totalCommands).toBeGreaterThan(10);
  });

  it('computes turn bounds around scrubber timestamp and deduplicates dice macros', () => {
    const a = makeUnit({ id: 'pc-1', name: 'Aria' });
    const b = makeUnit({ id: 'pc-2', name: 'Bram' });
    const timeline = buildTimeline(
      [
        makeKeyFrame(1000, makeEncounter(1, 0, [a, b]), 1),
        makeKeyFrame(2000, makeEncounter(1, 0, [{ ...a, x: 2 }, b]), 2),
        makeKeyFrame(5000, makeEncounter(1, 1, [a, b]), 3),
      ],
      []
    );
    expect(findTurnBounds(timeline, 1500)).toEqual({ from: 1000, to: 4999 });
    expect(findTurnBounds(timeline, 5500)).toEqual({ from: 5000, to: 5000 });

    const macros = extractDiceMacros([
      makeEvent({ timestamp: 1, text: 'r1', card: { label: 'Sneak Attack', mode: 'normal', total: 10, expression: '3d6' } }),
      makeEvent({ timestamp: 2, text: 'r2', card: { label: 'Sneak Attack', mode: 'normal', total: 12, expression: '3D6' } }),
      makeEvent({ timestamp: 3, text: 'r3', card: { label: 'Bad', mode: 'normal', total: 5, expression: 'not-dice' } }),
    ]);
    expect(macros).toEqual([{ label: 'Sneak Attack', expr: '3d6' }]);
    expect(formatCommandDsl({ type: 'toggle_condition', tokenId: 'self', condition: 'Frightened' })).toBe('condition self "Frightened"');
  });

  it('still collapses consecutive move_token steps when includeWaits is true', () => {
    const aria = makeUnit({ id: 'pc-1', name: 'Aria', x: 0, y: 0 });
    const timeline = buildTimeline(
      [
        makeKeyFrame(1000, makeEncounter(1, 0, [aria]), 1),
        makeKeyFrame(1500, makeEncounter(1, 0, [{ ...aria, x: 2, y: 0 }]), 2),
        makeKeyFrame(2500, makeEncounter(1, 0, [{ ...aria, x: 4, y: 1 }]), 3),
      ],
      []
    );
    const res = extractScriptFromReplay(timeline, { actorRef: 'pc-1', collapseMoves: true, includeWaits: true });
    expect(res.commands).toEqual([{ type: 'move_token', tokenId: 'self', x: 4, y: 1 }]);
  });
});
