/** What a seat does once a decision is made: the messages a browser player would send for a move, an attack, a roll. Shared by the AI brain and manual mode. */
import { evaluateDiceExpression } from '../../../src/engine/dice';
import { planActivityRoll, rollActivity } from '../../../src/engine/activity-roll';
import { rollCardFromResult, rollCardText } from '../../../src/engine/game-log';
import type { SkillKey } from '../../../src/types/core';
import { activityForTarget, type CheckedDecision, type TurnView } from './ai-prompt';
import type { TableSeat } from './seat';

const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
type Ability = (typeof ABILITIES)[number];
const FULL_NAMES: Record<string, Ability> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };

const sleep = (ms: number) => (ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve());

/** Sends the move, then the action, then the spoken line. */
export async function executeDecision(seat: TableSeat, view: TurnView, d: CheckedDecision): Promise<void> {
  if (d.move) {
    seat.moveToken(d.move.x, d.move.y);
    await sleep(seat.stepDelayMs);
  }
  const a = d.action;
  const name = view.character.name;
  if (a.type === 'activity' && a.activityId && view.activities.some((x) => x.id === a.activityId)) {
    runActivity(seat, view, a.activityId, a.targetId);
    if (d.say) seat.chat(d.say);
    return;
  }
  const label: Record<string, string> = { dash: 'Dash', dodge: 'Dodge', disengage: 'Disengage', help: 'Help' };
  seat.chat(a.type === 'none' ? `*${name} waits.*` : `*${name} takes the ${label[a.type] ?? a.type} action.*`);
  if (d.say) seat.chat(d.say);
}

/** An attack or save goes to the DM as `target_attack` / `target_save` (the DM's table resolves it); anything else is rolled here and sent as a roll card. */
export function runActivity(seat: TableSeat, view: TurnView, activityId: string, targetId: string | undefined): void {
  const activity = view.activities.find((x) => x.id === activityId);
  if (!activity) return;
  const targeted = targetId !== undefined && (activity.type === 'attack' || activity.type === 'save');
  const plan = planActivityRoll(view.sheet, activity, { targeted, classes: view.character.classes, conditions: view.sheet.conditions });
  if (plan.handledTargetAttack && plan.targetAttack && targetId && activity.computedAttackBonus !== null) {
    seat.targetAttack({
      targetIds: [targetId],
      activity: activityForTarget(activity, plan.targetDamageFormula),
      customBonus: activity.computedAttackBonus,
      ...(activity.weaponMastery ? { weaponMastery: activity.weaponMastery } : {}),
      attackerAbilityMod: plan.targetAttack.abilityMod,
      rollModeOverride: plan.targetAttack.rollModeOverride,
      extraAttackBonusExpr: plan.targetAttack.extraAttackBonusExpr,
    });
  } else if (plan.handledTargetSave && targetId && activity.computedSaveDc !== null) {
    seat.targetSave({ targetIds: [targetId], activity: activityForTarget(activity, plan.targetDamageFormula), explicitDc: activity.computedSaveDc });
  } else {
    const rolled = rollActivity(plan, seat.rng);
    seat.roll(rolled.text, rolled.tone, rolled.card);
    if (activity.type === 'heal' && rolled.damage && rolled.damage.total > 0) {
      seat.targetHeal([targetId ?? view.me.id], rolled.damage.total, activity.name);
    }
  }
  // spend the slot or charge so the next turn does not offer what is used up
  const cost = activity.resourceCost;
  if (cost) {
    const ch = seat.state.character;
    seat.state.character = { ...ch, resources: ch.resources.map((r) => (r.id === cost.poolId ? { ...r, current: Math.max(0, r.current - cost.amount) } : r)) };
  }
}

/** The modifier for a skill, ability check or saving throw; null when the name is not a skill or ability. */
export function checkModifier(seat: TableSeat, kind: 'check' | 'save', what: string): number | null {
  const sheet = seat.state.sheet();
  const key = what.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const ability: Ability | undefined = (ABILITIES as readonly string[]).includes(key) ? (key as Ability) : FULL_NAMES[key];
  if (kind === 'save') return ability ? sheet.abilities[ability].save.final : null;
  const skill = (sheet.skills as Record<string, { final: number } | undefined>)[key as SkillKey];
  if (skill) return skill.final;
  return ability ? sheet.abilities[ability].modifier : null;
}

/** Rolls a d20 check or save and sends the card. Returns the total, or null for an unknown skill. */
export function rollCheck(seat: TableSeat, kind: 'check' | 'save', what: string, label: string): number | null {
  const mod = checkModifier(seat, kind, what);
  if (mod === null) return null;
  const sheet = seat.state.sheet();
  const result = evaluateDiceExpression(`1d20${mod >= 0 ? '+' : ''}${mod}`, 'normal', sheet.critThreshold, seat.rng);
  const card = rollCardFromResult(label, result);
  seat.roll(rollCardText(card), result.isCrit ? 'crit' : 'roll', card);
  return result.total;
}
