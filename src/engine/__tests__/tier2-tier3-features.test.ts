import { describe, expect, it } from 'vitest';
import { summarizeEncounter, type SummaryLogEntry } from '../encounter-summary';
import { normalizeRelayUrl, sanitizeRoomCode } from '../signaling-relay';
import type { CombatEncounterState } from '../../types/combat';

describe('Tier 2 & Tier 3 helpers', () => {
  it('summarizes encounter rounds, damage, crits, and downed combatants', () => {
    const encounter: CombatEncounterState = {
      id: 'enc-1',
      name: 'Goblin Ambush',
      round: 3,
      activeTurnIndex: 0,
      combatants: [
        {
          id: 'pc-1',
          name: 'Seraphina',
          kind: 'pc',
          initiative: 18,
          dexModifier: 2,
          ac: 16,
          hp: { current: 24, max: 30, temp: 0 },
          conditions: [],
          turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
        },
        {
          id: 'mob-1',
          name: 'Goblin Boss',
          kind: 'monster',
          initiative: 14,
          dexModifier: 2,
          ac: 17,
          hp: { current: 0, max: 21, temp: 0 },
          conditions: ['Unconscious'],
          turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
        },
        {
          id: 'mob-2',
          name: 'Goblin Archer',
          kind: 'monster',
          initiative: 11,
          dexModifier: 2,
          ac: 15,
          hp: { current: 7, max: 7, temp: 0 },
          conditions: [],
          turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
        },
      ],
      activeEffects: [],
      log: [],
    };
    const logs: SummaryLogEntry[] = [
      { timestamp: '2026-01-01T00:00:01Z', message: 'Seraphina Critical Hit! Dealt 18 slashing damage.' },
      { timestamp: '2026-01-01T00:00:02Z', message: 'Goblin Boss took 6 dmg from Spirit Guardians.' },
    ];

    const summary = summarizeEncounter(encounter, logs);
    expect(summary.rounds).toBe(3);
    expect(summary.totalDamageDealt).toBe(24);
    expect(summary.critCount).toBe(1);
    expect(summary.survivingAllies).toBe(1);
    expect(summary.survivingEnemies).toBe(1);
    expect(summary.downedNames).toEqual(['Goblin Boss']);
    expect(summary.summaryText).toContain('Goblin Ambush — 3 rounds');
    expect(summary.summaryText).toContain('24 total dmg');
  });

  it('counts monster-owned summons as surviving enemies in encounter summary', () => {
    const encounter: CombatEncounterState = {
      id: 'enc-2',
      name: 'Necromancer Lair',
      round: 2,
      activeTurnIndex: 0,
      combatants: [
        {
          id: 'pc-1',
          name: 'Valen',
          kind: 'pc',
          initiative: 15,
          dexModifier: 1,
          ac: 15,
          hp: { current: 20, max: 20, temp: 0 },
          conditions: [],
          turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
        },
        {
          id: 'mob-1',
          name: 'Necromancer',
          kind: 'monster',
          initiative: 12,
          dexModifier: 1,
          ac: 13,
          hp: { current: 18, max: 30, temp: 0 },
          conditions: [],
          turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
        },
        {
          id: 'sum-1',
          name: 'Skeleton Minion',
          kind: 'summon',
          ownerId: 'mob-1',
          initiative: 12,
          dexModifier: 2,
          ac: 13,
          hp: { current: 13, max: 13, temp: 0 },
          conditions: [],
          turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
        },
      ],
      activeEffects: [],
      log: [],
    };
    const summary = summarizeEncounter(encounter, []);
    expect(summary.survivingAllies).toBe(1);
    expect(summary.survivingEnemies).toBe(2);
  });

  it('normalizes signaling relay URLs and sanitizes room codes', () => {
    expect(normalizeRelayUrl('http://localhost:8787/api///')).toBe('http://localhost:8787/api');
    expect(normalizeRelayUrl('ftp://localhost:21')).toBeNull();
    expect(normalizeRelayUrl('not a url')).toBeNull();
    expect(sanitizeRoomCode(' side-a7k2!@# ')).toBe('SIDE-A7K2');
  });
});
