/**
 * Pure attack / damage / save planning and rolling for one activity (no React, no DOM, no storage).
 * `useActivitiesActions.triggerActivity` and the table CLI both go through here.
 * Randomness comes only from the `rng` argument.
 */
import { rollHitSaveLine } from './hit-save';
import { resolveConditionRollMode } from './conditions';
import { causesOf, rollModeNotes, type ModeCauses } from './roll-reasons';
import { doubleDiceForCrit, evaluateDiceExpression, resolveRollMode, scaleDiceForUpcast, type DiceRollResult, type Rng } from './dice';
import {
  builtinResolvedById,
  riderApplies,
  isRangedWeaponActivity,
  type ResolvedRider,
} from './class-riders';
import { mergeAttackDamage, rollCardFromResult, type RollCard, type RollCardDamage } from './game-log';
import type { ResolvedActivity, ResolvedCharacterSheet } from '../types/character';
import type { AbilityKey, RollMode } from '../types/core';

export interface ActivityRollOpts {
  /** Base roll mode (the sheet's advantage / disadvantage switch). */
  mode?: RollMode;
  /** Slot level actually spent (after pact / fallback resolution). Default: the spell's own level. */
  slotLevel?: number;
  bless?: boolean;
  flanking?: boolean;
  flankingRule?: 'off' | 'advantage' | 'plus2';
  critRule?: 'standard' | 'crunchy';
  rage?: boolean;
  sneakAttack?: boolean;
  /**
   * Riders that are switched on (see `ridersFor`). `bless`, `rage` and `sneakAttack` stay as shorthands for the
   * built-in riders of the same name, so the table CLI and older callers keep working.
   */
  riders?: readonly ResolvedRider[];
  /** Class levels, for rider scales (rage and sneak attack numbers). */
  classes?: ReadonlyArray<{ className: string; level: number }>;
  /** Conditions to apply to the attack roll (default: the sheet's). */
  conditions?: string[];
  /** The activity will be resolved against targets by the combat code (target_attack / target_save). */
  targeted?: boolean;
}

export interface PlannedDamage {
  /** Formula before any crit doubling. */
  formula: string;
  kind: 'Damage' | 'Healing';
  type?: string;
  upcastTag: string;
  buffNotes: string[];
}

export interface ActivityRollPlan {
  activity: ResolvedActivity;
  baseSpellLevel: number;
  effectiveSlotLevel: number;
  extraLevels: number;
  /** The combat code rolls the attack / save against targets, so this plan does not roll them. */
  handledTargetAttack: boolean;
  handledTargetSave: boolean;
  /** Set when the activity has an attack bonus (rolled here unless handledTargetAttack). */
  attackExpr?: string;
  attackMode: RollMode;
  conditionReasons: string[];
  attackNotes: string[];
  /** What gave the attack its advantage / disadvantage (names only; the mode above is what is rolled). */
  attackModeCauses: ModeCauses;
  /** `bless` holds the tags of every attack-bonus rider (" [+Bless 1d4]"). */
  attackTags: { cond: string; flank: string; mastery: string; bless: string };
  critThreshold: number;
  critRule: 'standard' | 'crunchy';
  /** Arguments for `targetAttackCombatants`. */
  targetAttack?: { abilityMod: number; extraAttackBonusExpr: string; rollModeOverride: RollMode };
  /** Damage formula handed to the target code (upcast, rage and sneak applied). */
  targetDamageFormula?: string;
  saveDc?: number;
  saveAbility?: AbilityKey;
  damageParts: PlannedDamage[];
  healExpr?: string;
  isMeleeWeaponAttack: boolean;
  /** Ids of the riders that added something to this attack. */
  usedRiderIds: string[];
  /** The used riders that are once per turn: the caller switches them off after the attack roll. */
  usedOncePerTurnIds: string[];
}

export interface ActivityRollResult {
  /** The card to log: attack and damage merged, or whichever exists. */
  card: RollCard;
  text: string;
  crit: boolean;
  tone: 'roll' | 'crit';
  attack?: { text: string; tone: 'roll' | 'crit'; card: RollCard; roll: DiceRollResult };
  damage?: { text: string; total: number; part: RollCardDamage; kind: 'Damage' | 'Healing'; roll: DiceRollResult };
}

function findActivity(sheet: ResolvedCharacterSheet, activityId: string): ResolvedActivity | undefined {
  for (const list of Object.values(sheet.actionsByEconomy)) {
    const hit = list.find((a) => a.id === activityId);
    if (hit) return hit;
  }
  return undefined;
}

export function planActivityRoll(
  sheet: ResolvedCharacterSheet,
  activityOrId: ResolvedActivity | string,
  opts: ActivityRollOpts = {}
): ActivityRollPlan {
  const activity = typeof activityOrId === 'string' ? findActivity(sheet, activityOrId) : activityOrId;
  if (!activity) throw new Error(`Unknown activity: ${String(activityOrId)}`);
  const baseMode = opts.mode ?? 'normal';
  const flankingRule = opts.flankingRule ?? 'off';
  const critRule = opts.critRule ?? 'standard';
  const targeted = opts.targeted === true;

  const baseSlotMatch = activity.resourceCost?.poolId.match(/^spell_slot_(\d+)$/);
  const parsedPoolLevel = baseSlotMatch?.[1] ? Number.parseInt(baseSlotMatch[1], 10) : 0;
  const baseSpellLevel = activity.spellLevel ?? parsedPoolLevel;
  const effectiveSlotLevel =
    opts.slotLevel ?? (baseSpellLevel > 0 ? baseSpellLevel : activity.resourceCost?.amount ?? 4);
  const extraLevels = baseSpellLevel > 0 ? Math.max(0, effectiveSlotLevel - baseSpellLevel) : 0;

  const classes = opts.classes ?? [];
  const isMeleeWeaponAttack =
    activity.type === 'attack' && !activity.spellMeta && !isRangedWeaponActivity(activity);

  // Active riders: the shorthands first (Bless, Rage, Sneak: the order the card text always had), then the rest.
  const activeRiders: ResolvedRider[] = [];
  const addRider = (r: ResolvedRider | undefined) => {
    if (r && r.mode === 'toggle' && !activeRiders.some((x) => x.id === r.id)) activeRiders.push(r);
  };
  if (opts.bless) addRider(builtinResolvedById('bless', classes, sheet.totalLevel));
  if (opts.rage) addRider(builtinResolvedById('rage', classes, sheet.totalLevel));
  if (opts.sneakAttack) addRider(builtinResolvedById('sneak-attack', classes, sheet.totalLevel));
  for (const r of opts.riders ?? []) addRider(r);
  const attackRiders = activeRiders.filter((r) => r.attackBonus && riderApplies(r, activity));
  const damageRiders = activeRiders.filter((r) => r.damageBonus && activity.type === 'attack' && riderApplies(r, activity));
  const used = new Set<string>();

  const hasAttack = activity.computedAttackBonus !== null;
  const handledTargetAttack = targeted && hasAttack;
  const handledTargetSave = targeted && activity.computedSaveDc !== null && Boolean(activity.saveAbility);

  // Attack roll mode (flanking, conditions).
  const condRoll = resolveConditionRollMode(opts.conditions ?? sheet.rollConditions, 'attack', undefined, baseMode);
  const flankAdv = opts.flanking === true && flankingRule === 'advantage';
  const flankBonus = opts.flanking === true && flankingRule === 'plus2' ? '+2' : '';
  // flanking is one more advantage: any advantage plus any disadvantage is a normal roll
  const attackMode: RollMode = flankAdv
    ? resolveRollMode(
        condRoll.sources.filter((x) => x.kind === 'advantage').length + 1,
        condRoll.sources.filter((x) => x.kind === 'disadvantage').length
      )
    : condRoll.mode;
  const attackModeCauses = causesOf([
    ...condRoll.sources,
    ...(flankAdv ? [{ kind: 'advantage' as const, cause: 'Flanking' }] : []),
  ]);
  const hasAttackRoll = activity.computedAttackBonus !== null;
  const attackBonusRiders = hasAttackRoll ? attackRiders : [];
  for (const r of attackBonusRiders) used.add(r.id);
  const blessTerm = attackBonusRiders.map((r) => `+${r.attackBonus}`).join('');

  const plan: ActivityRollPlan = {
    activity,
    baseSpellLevel,
    effectiveSlotLevel,
    extraLevels,
    handledTargetAttack,
    handledTargetSave,
    attackMode,
    conditionReasons: condRoll.reasons,
    attackModeCauses,
    attackNotes: [
      ...rollModeNotes(attackModeCauses, attackMode),
      ...attackBonusRiders.map((r) => `${r.label} +${r.attackBonus}`),
      ...(opts.flanking && flankingRule !== 'off'
        ? flankingRule === 'advantage' ? [] : ['Flanking +2']
        : []),
      ...(activity.weaponMastery ? [`Mastery: ${activity.weaponMastery}`] : []),
      ...(activity.notProficient ? ['Not proficient'] : []),
    ],
    attackTags: {
      cond: condRoll.reasons.length > 0 ? ` [${condRoll.reasons.join(', ')}]` : '',
      flank:
        opts.flanking && flankingRule !== 'off'
          ? flankingRule === 'advantage'
            ? ' [Flanking ADV]'
            : ' [Flanking +2]'
          : '',
      mastery: activity.weaponMastery ? ` [Mastery: ${activity.weaponMastery}]` : '',
      bless: attackBonusRiders.map((r) => ` [+${r.label} ${r.attackBonus}]`).join(''),
    },
    critThreshold: sheet.critThreshold,
    critRule,
    damageParts: [],
    isMeleeWeaponAttack,
    usedRiderIds: [],
    usedOncePerTurnIds: [],
  };

  if (activity.computedAttackBonus !== null) {
    const bonus = activity.computedAttackBonus;
    const sign = bonus >= 0 ? '+' : '';
    plan.attackExpr = `1d20${sign}${bonus}${blessTerm}${flankBonus}`;
  }

  // Target path: the combat code rolls the attack and the damage per target.
  const rawBaseDamage = activity.computedDamage ?? activity.damageFormula;
  let targetDamage = rawBaseDamage
    ? scaleDiceForUpcast(rawBaseDamage, activity.upcastDicePerLevel, extraLevels, activity.upcastStep)
    : undefined;
  if (targeted && hasAttack && activity.type === 'attack' && targetDamage) {
    for (const r of damageRiders) {
      targetDamage = `${targetDamage} + ${r.damageBonus}`;
      used.add(r.id);
    }
  }
  if (targetDamage !== undefined) plan.targetDamageFormula = targetDamage;
  if (handledTargetAttack && activity.computedAttackBonus !== null) {
    const abilityMod = activity.attackAbility
      ? sheet.abilities[activity.attackAbility].modifier
      : Math.max(0, activity.computedAttackBonus - sheet.proficiencyBonus.final);
    plan.targetAttack = { abilityMod, extraAttackBonusExpr: `${blessTerm}${flankBonus}`, rollModeOverride: attackMode };
  }
  if (activity.computedSaveDc !== null) {
    plan.saveDc = activity.computedSaveDc;
    if (activity.saveAbility) plan.saveAbility = activity.saveAbility;
  }

  // Self-rolled damage / healing.
  if (!handledTargetAttack && !handledTargetSave && activity.computedDamage) {
    let formula = scaleDiceForUpcast(activity.computedDamage, activity.upcastDicePerLevel, extraLevels, activity.upcastStep);
    const buffNotes: string[] = [];
    for (const r of damageRiders) {
      formula = `${formula} + ${r.damageBonus}`;
      buffNotes.push(`${r.label} +${r.damageBonus}${r.damageType ? ` ${r.damageType}` : ''}`);
      used.add(r.id);
    }
    plan.damageParts.push({
      formula,
      kind: activity.type === 'heal' ? 'Healing' : 'Damage',
      ...(activity.damageType ? { type: activity.damageType } : {}),
      upcastTag:
        Math.floor(extraLevels / (Number.isFinite(activity.upcastStep) && (activity.upcastStep ?? 1) >= 1 ? Math.floor(activity.upcastStep!) : 1)) > 0 &&
        activity.upcastDicePerLevel
          ? ` [UPCAST +${extraLevels}]`
          : '',
      buffNotes,
    });
    if (activity.type === 'heal') plan.healExpr = formula;
  }
  plan.usedRiderIds = [...used];
  plan.usedOncePerTurnIds = activeRiders.filter((r) => used.has(r.id) && r.oncePerTurn).map((r) => r.id);
  return plan;
}

/** Rolls the parts of a plan that are not left to the combat code: the attack, then the damage (doubled on a crit). */
export function rollActivity(
  plan: ActivityRollPlan,
  rng: Rng = Math.random,
  extra: { spentNote?: string } = {}
): ActivityRollResult {
  const { activity } = plan;
  const spentNote = extra.spentNote ?? '';
  let attack: ActivityRollResult['attack'];
  let attackIsCrit = false;
  // A natural 1 always misses, so no damage is rolled for it.
  let attackFumbled = false;

  if (!plan.handledTargetAttack && plan.attackExpr !== undefined) {
    const atk = evaluateDiceExpression(plan.attackExpr, plan.attackMode, plan.critThreshold, rng);
    attackIsCrit = atk.isCrit;
    attackFumbled = atk.isFumble && !atk.isCrit;
    const tag = atk.isCrit
      ? plan.critThreshold < 20
        ? ` [CRIT ${plan.critThreshold}-20!]`
        : ' [CRIT!]'
      : atk.isFumble
        ? ' [FUMBLE]'
        : '';
    const t = plan.attackTags;
    attack = {
      text: `${activity.name}${spentNote} Attack (${atk.mode}): ${atk.total}${tag}${t.cond}${t.flank}${t.bless}${t.mastery} [${atk.terms.map((x) => x.kept.join(',')).join('+')}]`,
      tone: atk.isCrit ? 'crit' : 'roll',
      card: rollCardFromResult(`${activity.name} Attack`, atk, plan.attackNotes),
      roll: atk,
    };
  }

  let damage: ActivityRollResult['damage'];
  const dp = plan.damageParts[0];
  if (dp && !attackFumbled) {
    const dmgExpr = attackIsCrit ? doubleDiceForCrit(dp.formula, plan.critRule) : dp.formula;
    const dmg = evaluateDiceExpression(dmgExpr, 'normal', 20, rng);
    const critTag = attackIsCrit ? ' [CRIT DICE DOUBLED]' : '';
    const buffTag = dp.buffNotes.length > 0 ? ` [${dp.buffNotes.join(', ')}]` : '';
    const note = activity.computedAttackBonus === null ? spentNote : '';
    const part: RollCardDamage = {
      formula: dmgExpr,
      total: dmg.total,
      ...(dp.type ? { type: dp.type } : {}),
      ...(attackIsCrit ? { crit: true } : {}),
    };
    damage = {
      text: `${activity.name}${note} ${dp.kind}: ${dmg.total} ${dp.type ?? ''} (${dmgExpr})${dp.upcastTag}${buffTag}${critTag}`,
      total: dmg.total,
      part,
      kind: dp.kind,
      roll: dmg,
    };
  }

  const tone: 'roll' | 'crit' = attackIsCrit ? 'crit' : 'roll';
  // a hit's forced save, rolled with no target (a Wild Shape bite): a note beside the damage, never added to it
  const saveLine = activity.hitSave && !plan.handledTargetAttack && !attackFumbled ? rollHitSaveLine(activity.hitSave, rng) : '';
  const withSave = (card: RollCard): RollCard => (saveLine ? { ...card, notes: [...(card.notes ?? []), saveLine] } : card);
  const saveText = saveLine ? `\n${saveLine}` : '';
  if (attack && damage) {
    return {
      card: withSave(mergeAttackDamage(attack.card, damage.part)),
      text: `${attack.text}\n${damage.text}${saveText}`,
      crit: attackIsCrit,
      tone,
      attack,
      damage,
    };
  }
  if (damage) {
    return {
      card: withSave({
        label: `${activity.name} ${damage.kind}`,
        mode: 'normal',
        total: damage.total,
        expression: damage.part.formula,
        damage: [damage.part],
      }),
      text: `${damage.text}${saveText}`,
      crit: attackIsCrit,
      tone,
      damage,
    };
  }
  if (attack) {
    return { card: withSave(attack.card), text: `${attack.text}${saveText}`, crit: attackIsCrit, tone: attack.tone, attack };
  }
  throw new Error(`Nothing to roll for ${activity.name}`);
}
