import type { CombatEncounterState } from '../../types/combat';
import type { RollMode } from '../../types/core';
import type { RollCard } from '../../engine/game-log';
import type { TargetAttackOutcome } from '../../engine/target-combat';

/** One card for a targeted attack: the d20 total against the target's AC, and the damage when it hit. */
export function targetAttackCard(
  attackerName: string,
  o: TargetAttackOutcome,
  activityName: string,
  damageType?: string,
  mode: RollMode = 'normal',
  reasons: string[] = []
): RollCard {
  const notes = o.defenseNote ? [...reasons, o.defenseNote] : [...reasons];
  const save = o.hitSave;
  if (save) {
    const ability = save.ability.toUpperCase();
    notes.push(...(save.notes ?? []));
    notes.push(`${ability} save ${save.autoFail ? '' : `${save.roll} `}vs DC ${save.dc}: ${save.passed ? 'passed' : 'failed'}, ${save.appliedDamage} ${save.damageType}`);
    if (save.defenseNote) notes.push(save.defenseNote);
  }
  const weaponDamage = o.appliedDamage - (save?.appliedDamage ?? 0);
  const damage = [
    ...(weaponDamage > 0 ? [{ formula: o.targetName, total: weaponDamage, ...(damageType ? { type: damageType } : {}), ...(o.isCrit ? { crit: true } : {}) }] : []),
    ...(save && save.appliedDamage > 0 ? [{ formula: `${o.targetName} (${save.ability.toUpperCase()} save)`, total: save.appliedDamage, type: save.damageType }] : []),
  ];
  return {
    label: `${attackerName}: ${activityName}`,
    mode,
    ...(notes.length > 0 ? { notes } : {}),
    total: o.attackTotal,
    ...(o.isCrit ? { crit: true } : {}),
    ...(o.isFumble ? { fumble: true } : {}),
    attack: { total: o.attackTotal, hit: o.hit },
    ...(o.hit && damage.length > 0 ? { damage } : {}),
  };
}

export function preserveActiveTurnIndex(
  prevCombatants: CombatEncounterState['combatants'],
  prevIndex: number,
  nextCombatants: CombatEncounterState['combatants']
): number {
  if (nextCombatants.length === 0) return 0;
  const activeId = prevCombatants[prevIndex]?.id;
  if (activeId) {
    const idx = nextCombatants.findIndex((c) => c.id === activeId);
    if (idx >= 0) return idx;
  }
  const removedBefore = prevCombatants
    .slice(0, prevIndex)
    .filter((c) => !nextCombatants.some((n) => n.id === c.id)).length;
  return Math.max(0, Math.min(nextCombatants.length - 1, prevIndex - removedBefore));
}
