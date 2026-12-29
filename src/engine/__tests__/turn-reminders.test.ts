import { describe, expect, it } from 'vitest';
import { collectTurnReminders, formatTurnRemindersSummary } from '../turn-reminders';
import type { CombatEncounterState } from '../../types/combat';

const baseEncounter = {
  combatants: [
    {
      id: 'pc-1',
      name: 'Lyra',
      kind: 'pc' as const,
      initiative: 18,
      dexModifier: 3,
      ac: 15,
      hp: { current: 24, max: 24, temp: 0 },
      conditions: [],
      dodging: true,
      readiedAction: { trigger: 'enemy enters', description: 'Fire Bolt' },
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    },
    {
      id: 'mob-1',
      name: 'Goblin',
      kind: 'monster' as const,
      initiative: 12,
      dexModifier: 2,
      ac: 15,
      hp: { current: 7, max: 7, temp: 0 },
      conditions: ['restrained'],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    },
  ],
  activeEffects: [
    {
      id: 'eff-conc',
      name: 'Web',
      sourceCombatantId: 'pc-1',
      targetCombatantId: 'mob-1',
      isConcentration: true,
      expiration: 'concentration' as const,
      roundsRemaining: 8,
      repeatSave: { ability: 'str' as const, dc: 14, when: 'start' as const, spell: true },
    },
    {
      id: 'eff-skip',
      name: 'Hold Person',
      sourceCombatantId: 'pc-1',
      targetCombatantId: 'mob-1',
      isConcentration: false,
      expiration: 'end_of_target_turn' as const,
      repeatSave: { ability: 'wis' as const, dc: 14, when: 'end' as const, skipFirst: true },
    },
    {
      id: 'eff-dmg',
      name: 'Spirit Guardians',
      sourceCombatantId: 'pc-1',
      targetCombatantId: 'mob-1',
      isConcentration: false,
      expiration: 'concentration' as const,
      turnDamage: { dice: '3d8', type: 'radiant', when: 'start' as const },
    },
  ],
} satisfies Pick<CombatEncounterState, 'combatants' | 'activeEffects'>;

describe('turn-reminders', () => {
  it('collects concentration, readied action, and stance resets at start of caster turn', () => {
    const reminders = collectTurnReminders(baseEncounter, 'pc-1', 'start');
    expect(reminders.map((r) => r.kind)).toEqual(['concentration', 'readied_action', 'stance_reset']);
    expect(reminders[0]?.label).toContain('Web');
    expect(reminders[0]?.detail).toBe('8 rd left');
    expect(reminders[2]?.label).toContain('Dodge');
  });

  it('collects repeat saves and turn damage at target start of turn and skips first end save', () => {
    const startReminders = collectTurnReminders(baseEncounter, 'mob-1', 'start');
    expect(startReminders.map((r) => r.kind)).toEqual(['repeat_save', 'turn_damage']);
    expect(startReminders[0]?.detail).toBe('DC 14 STR');
    expect(startReminders[1]?.detail).toBe('3d8 radiant');

    const endReminders = collectTurnReminders(baseEncounter, 'mob-1', 'end');
    expect(endReminders).toEqual([]);
  });

  it('formats a readable one-line summary and returns empty when there are no reminders', () => {
    const reminders = collectTurnReminders(baseEncounter, 'mob-1', 'start');
    const summary = formatTurnRemindersSummary('Goblin', reminders);
    expect(summary).toContain('Goblin reminders:');
    expect(summary).toContain('Web (DC 14 STR)');
    expect(summary).toContain('Spirit Guardians (3d8 radiant)');
    expect(formatTurnRemindersSummary('Goblin', [])).toBe('');
  });
});
