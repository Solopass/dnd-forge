import type { CombatEncounterState } from '../types/combat';

export type TurnReminderKind =
  | 'concentration'
  | 'repeat_save'
  | 'turn_damage'
  | 'readied_action'
  | 'stance_reset';

export interface TurnReminder {
  id: string;
  kind: TurnReminderKind;
  label: string;
  detail?: string;
}

/**
 * Collects actionable start-of-turn or end-of-turn reminders for a combatant
 * from active effects, concentration links, readied actions, and expiring stances.
 */
export function collectTurnReminders(
  encounter: Pick<CombatEncounterState, 'combatants' | 'activeEffects'>,
  combatantId: string | undefined,
  timing: 'start' | 'end' = 'start'
): TurnReminder[] {
  if (!combatantId) return [];
  const combatant = encounter.combatants.find((c) => c.id === combatantId);
  if (!combatant) return [];

  const reminders: TurnReminder[] = [];
  const seenConc = new Set<string>();

  for (const eff of encounter.activeEffects ?? []) {
    if (eff.isConcentration && eff.sourceCombatantId === combatantId && timing === 'start') {
      const key = eff.name.toLowerCase();
      if (!seenConc.has(key)) {
        seenConc.add(key);
        reminders.push({
          id: `conc-${eff.id}`,
          kind: 'concentration',
          label: `Concentrating: ${eff.name}`,
          detail: eff.roundsRemaining !== undefined ? `${eff.roundsRemaining} rd left` : undefined,
        });
      }
    }

    if (eff.targetCombatantId !== combatantId) continue;

    if (eff.repeatSave && eff.repeatSave.when === timing && !(eff.repeatSave.skipFirst && timing === 'end')) {
      reminders.push({
        id: `rs-${eff.id}`,
        kind: 'repeat_save',
        label: `${timing === 'start' ? 'Start' : 'End'}-of-turn save: ${eff.name}`,
        detail: `DC ${eff.repeatSave.dc} ${eff.repeatSave.ability.toUpperCase()}`,
      });
    }

    if (eff.turnDamage && eff.turnDamage.when === timing) {
      reminders.push({
        id: `td-${eff.id}`,
        kind: 'turn_damage',
        label: `${timing === 'start' ? 'Start' : 'End'}-of-turn damage: ${eff.name}`,
        detail: [eff.turnDamage.dice, eff.turnDamage.type].filter(Boolean).join(' '),
      });
    }
  }

  if (timing === 'start') {
    if (combatant.readiedAction) {
      reminders.push({
        id: `ready-${combatant.id}`,
        kind: 'readied_action',
        label: 'Readied action expiring',
        detail: combatant.readiedAction.description,
      });
    }
    const resetting: string[] = [];
    if (combatant.dodging) resetting.push('Dodge');
    if (combatant.disengaged) resetting.push('Disengage');
    if (resetting.length > 0) {
      reminders.push({
        id: `stance-${combatant.id}`,
        kind: 'stance_reset',
        label: `Stance ends: ${resetting.join(', ')}`,
      });
    }
  }

  return reminders;
}

/** One-line toast/log summary for turn reminders, or empty string if none. */
export function formatTurnRemindersSummary(combatantName: string, reminders: TurnReminder[]): string {
  if (reminders.length === 0) return '';
  const parts = reminders.map((r) => (r.detail ? `${r.label} (${r.detail})` : r.label));
  return `${combatantName} reminders: ${parts.join(' • ')}`;
}
