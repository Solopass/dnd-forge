import { describe, expect, it } from 'vitest';
import { planActivityRoll, rollActivity } from '../activity-roll';
import type { ResolvedRider } from '../class-riders';
import { doubleDiceForCrit, evaluateDiceExpression, scaleDiceForUpcast, type Rng } from '../dice';
import { mergeAttackDamage, rollCardFromResult, type RollCard } from '../game-log';
import { resolveConditionRollMode } from '../conditions';
import { explainRollMode } from '../roll-reasons';
import { computeCharacterSheet } from '../rules-math';
import { SEED_CHARACTER } from '../../state/seed';
import type { ResolvedActivity } from '../../types/character';
import type { RollMode } from '../../types/core';

/** A repeatable rng: the same seed gives the same stream. */
function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sheet = computeCharacterSheet(SEED_CHARACTER);

const act = (extra: Partial<ResolvedActivity>): ResolvedActivity => ({
  id: 'a1',
  name: 'Longsword',
  type: 'attack',
  actionEconomy: 'action',
  parentItemId: 'p',
  parentItemName: 'Longsword',
  concentration: false,
  computedAttackBonus: null,
  computedSaveDc: null,
  computedDamage: null,
  ...extra,
});

// Note: this legacy copy has no flanking. The rule "any advantage + any disadvantage = normal" changed only the flanking
// branch of planActivityRoll (see roll-reasons.test.ts), so nothing in this file had to change for it.
interface LegacyOpts {
  mode: RollMode;
  conditions: string[];
  bless: boolean;
  critRule: 'standard' | 'crunchy';
  slotLevel: number;
  spentNote: string;
}

/** The pre-refactor inline logic of triggerActivity for a self-rolled attack and damage, kept as the reference. */
function legacy(activity: ResolvedActivity, o: LegacyOpts, rng: Rng): { text: string; card: RollCard } {
  const baseSpellLevel = activity.spellLevel ?? 0;
  const extraLevels = baseSpellLevel > 0 ? Math.max(0, o.slotLevel - baseSpellLevel) : 0;
  let pending: { text: string; card: RollCard } | null = null;
  let isCrit = false;
  let fumbled = false;
  if (activity.computedAttackBonus !== null) {
    const condRoll = resolveConditionRollMode(o.conditions, 'attack', undefined, o.mode);
    const sign = activity.computedAttackBonus >= 0 ? '+' : '';
    const blessTerm = o.bless ? '+1d4' : '';
    const atk = evaluateDiceExpression(`1d20${sign}${activity.computedAttackBonus}${blessTerm}`, condRoll.mode, sheet.critThreshold, rng);
    isCrit = atk.isCrit;
    // The one planned difference from the old code: a natural 1 rolls no damage.
    fumbled = atk.isFumble && !atk.isCrit;
    const tag = atk.isCrit ? ' [CRIT!]' : atk.isFumble ? ' [FUMBLE]' : '';
    const condTag = condRoll.reasons.length > 0 ? ` [${condRoll.reasons.join(', ')}]` : '';
    const blessTag = o.bless ? ' [+Bless 1d4]' : '';
    pending = {
      text: `${activity.name}${o.spentNote} Attack (${atk.mode}): ${atk.total}${tag}${condTag}${blessTag} [${atk.terms.map((t) => t.kept.join(',')).join('+')}]`,
      card: rollCardFromResult(`${activity.name} Attack`, atk, [...explainRollMode(condRoll.sources, condRoll.mode), ...(o.bless ? ['Bless +1d4'] : [])]),
    };
  }
  if (activity.computedDamage && !fumbled) {
    const upcast = scaleDiceForUpcast(activity.computedDamage, activity.upcastDicePerLevel, extraLevels);
    const expr = isCrit ? doubleDiceForCrit(upcast, o.critRule) : upcast;
    const dmg = evaluateDiceExpression(expr, 'normal', 20, rng);
    const critTag = isCrit ? ' [CRIT DICE DOUBLED]' : '';
    const upTag = extraLevels > 0 && activity.upcastDicePerLevel ? ` [UPCAST +${extraLevels}]` : '';
    const text = `${activity.name}${activity.computedAttackBonus === null ? o.spentNote : ''} Damage: ${dmg.total} ${activity.damageType ?? ''} (${expr})${upTag}${critTag}`;
    const part = { formula: expr, total: dmg.total, ...(activity.damageType ? { type: activity.damageType } : {}), ...(isCrit ? { crit: true } : {}) };
    if (pending) return { text: `${pending.text}\n${text}`, card: mergeAttackDamage(pending.card, part) };
    return { text, card: { label: `${activity.name} Damage`, mode: 'normal', total: dmg.total, expression: expr, damage: [part] } };
  }
  return pending!;
}

const base: LegacyOpts = { mode: 'normal', conditions: [], bless: false, critRule: 'standard', slotLevel: 0, spentNote: '' };

function viaEngine(activity: ResolvedActivity, o: LegacyOpts, rng: Rng) {
  const plan = planActivityRoll(sheet, activity, {
    mode: o.mode, conditions: o.conditions, bless: o.bless, critRule: o.critRule,
    ...(o.slotLevel > 0 ? { slotLevel: o.slotLevel } : {}),
  });
  const r = rollActivity(plan, rng, { spentNote: o.spentNote });
  return { text: r.text, card: r.card };
}

describe('activity-roll matches the old inline logic for a fixed rng', () => {
  const attack = act({ computedAttackBonus: 5, computedDamage: '1d8+3', damageType: 'slashing' });

  it('attack + damage over many seeds (covers hits, crits and fumbles)', () => {
    let crits = 0;
    let fumbles = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const a = legacy(attack, base, seeded(seed));
      const b = viaEngine(attack, base, seeded(seed));
      expect(b).toEqual(a);
      if (a.card.crit) crits++;
      if (b.card.fumble) {
        fumbles++;
        // A natural 1 always misses: no damage is rolled or shown.
        expect(b.card.damage).toBeUndefined();
        expect(b.text).not.toContain('Damage');
      }
    }
    expect(crits).toBeGreaterThan(0);
    expect(fumbles).toBeGreaterThan(0);
  });

  it('crit doubles the damage dice (standard and crunchy)', () => {
    // find a seed that crits, then compare both rules
    for (const critRule of ['standard', 'crunchy'] as const) {
      let found = false;
      for (let seed = 1; seed <= 400 && !found; seed++) {
        const a = legacy(attack, { ...base, critRule }, seeded(seed));
        if (!a.card.crit) continue;
        found = true;
        const b = viaEngine(attack, { ...base, critRule }, seeded(seed));
        expect(b).toEqual(a);
        expect(a.card.damage?.[0]?.crit).toBe(true);
      }
      expect(found).toBe(true);
    }
  });

  it('advantage, bless and a condition note', () => {
    const o: LegacyOpts = { ...base, mode: 'advantage', bless: true, conditions: ['Poisoned'] };
    for (let seed = 1; seed <= 50; seed++) {
      expect(viaEngine(attack, o, seeded(seed))).toEqual(legacy(attack, o, seeded(seed)));
    }
  });

  it('a save spell rolls damage only, no attack card', () => {
    const fireball = act({ id: 'fb', name: 'Fireball', type: 'save', computedSaveDc: 14, saveAbility: 'dex', computedDamage: '8d6', damageType: 'fire', spellLevel: 3 });
    for (let seed = 1; seed <= 30; seed++) {
      const a = legacy(fireball, { ...base, slotLevel: 3, spentNote: ' (Level 3 slot)' }, seeded(seed));
      const b = viaEngine(fireball, { ...base, slotLevel: 3, spentNote: ' (Level 3 slot)' }, seeded(seed));
      expect(b).toEqual(a);
      expect(b.card.attack).toBeUndefined();
    }
    const plan = planActivityRoll(sheet, fireball);
    expect(plan.saveDc).toBe(14);
    expect(plan.saveAbility).toBe('dex');
  });

  it('upcasting adds dice per slot level', () => {
    const fireball = act({ id: 'fb', name: 'Fireball', type: 'save', computedSaveDc: 14, saveAbility: 'dex', computedDamage: '8d6', damageType: 'fire', spellLevel: 3, upcastDicePerLevel: '1d6' });
    for (let seed = 1; seed <= 30; seed++) {
      const o = { ...base, slotLevel: 5 };
      const b = viaEngine(fireball, o, seeded(seed));
      expect(b).toEqual(legacy(fireball, o, seeded(seed)));
      expect(b.card.damage?.[0]?.formula).toBe('10d6');
    }
  });

  it('a targeted attack leaves the attack and damage to the combat code', () => {
    const plan = planActivityRoll(sheet, attack, { targeted: true, bless: true });
    expect(plan.handledTargetAttack).toBe(true);
    expect(plan.damageParts).toEqual([]);
    expect(plan.targetDamageFormula).toBe('1d8+3');
    expect(plan.targetAttack?.extraAttackBonusExpr).toBe('+1d4');
    expect(() => rollActivity(plan)).toThrow();
  });

  it('rage and sneak attack add to the damage formula', () => {
    const plan = planActivityRoll(sheet, attack, {
      rage: true, sneakAttack: true, classes: [{ className: 'Rogue', level: 5 }, { className: 'Barbarian', level: 9 }],
    });
    expect(plan.damageParts[0]?.formula).toBe('1d8+3 + 3 + 3d6');
  });
});

describe('rider-like buffs (frozen numbers before the riders refactor)', () => {
  const sword = act({ computedAttackBonus: 5, computedDamage: '1d8+3', damageType: 'slashing' });
  const bow = act({ id: 'sb', name: 'Shortbow', computedAttackBonus: 5, computedDamage: '1d6+3', damageType: 'piercing' });
  const flaggedRanged = act({ id: 'jv', name: 'Javelin', computedAttackBonus: 5, computedDamage: '1d6+3', damageType: 'piercing', weaponRanged: true });
  const classes = [{ className: 'Rogue', level: 5 }, { className: 'Barbarian', level: 9 }];

  it('rage adds to a melee weapon attack by barbarian level, not to a ranged one', () => {
    const lvl = (n: number) => [{ className: 'Barbarian', level: n }];
    expect(planActivityRoll(sheet, sword, { rage: true, classes: lvl(1) }).damageParts[0]?.formula).toBe('1d8+3 + 2');
    expect(planActivityRoll(sheet, sword, { rage: true, classes: lvl(9) }).damageParts[0]?.formula).toBe('1d8+3 + 3');
    expect(planActivityRoll(sheet, sword, { rage: true, classes: lvl(16) }).damageParts[0]?.formula).toBe('1d8+3 + 4');
    expect(planActivityRoll(sheet, sword, { rage: true, classes: lvl(9) }).damageParts[0]?.buffNotes).toEqual(['Rage +3']);
    expect(planActivityRoll(sheet, bow, { rage: true, classes: lvl(9) }).damageParts[0]?.formula).toBe('1d6+3');
    expect(planActivityRoll(sheet, flaggedRanged, { rage: true, classes: lvl(9) }).damageParts[0]?.formula).toBe('1d6+3');
  });

  it('sneak attack (self-roll) adds dice and a card note', () => {
    const plan = planActivityRoll(sheet, sword, { sneakAttack: true, classes: [{ className: 'Rogue', level: 5 }] });
    expect(plan.damageParts[0]?.formula).toBe('1d8+3 + 3d6');
    expect(plan.damageParts[0]?.buffNotes).toEqual(['Sneak +3d6']);
  });

  it('sneak attack without rogue levels uses the total level', () => {
    const plan = planActivityRoll(sheet, sword, { sneakAttack: true });
    expect(plan.damageParts[0]?.formula).toBe(`1d8+3 + ${Math.max(1, Math.ceil(sheet.totalLevel / 2))}d6`);
  });

  it('rage and sneak (targeted) go into the target damage formula', () => {
    const plan = planActivityRoll(sheet, sword, { targeted: true, rage: true, sneakAttack: true, classes });
    expect(plan.targetDamageFormula).toBe('1d8+3 + 3 + 3d6');
    expect(planActivityRoll(sheet, bow, { targeted: true, rage: true, classes }).targetDamageFormula).toBe('1d6+3');
  });

  it('bless on the targeted path goes into the extra attack bonus, with the note and tag', () => {
    const plan = planActivityRoll(sheet, sword, { targeted: true, bless: true });
    expect(plan.targetAttack?.extraAttackBonusExpr).toBe('+1d4');
    expect(plan.attackNotes).toContain('Bless +1d4');
    expect(plan.attackTags.bless).toBe(' [+Bless 1d4]');
    expect(plan.attackExpr).toBe('1d20+5+1d4');
  });
});

describe('riders in a roll plan', () => {
  const sword = act({ computedAttackBonus: 5, computedDamage: '1d8+3', damageType: 'slashing' });
  const club = act({ id: 'cl', name: 'Club', computedAttackBonus: 5, computedDamage: '1d4+3', damageType: 'bludgeoning', weaponRanged: false, weaponProperties: ['light'] });
  const rapier = act({ id: 'rp', name: 'Rapier', computedAttackBonus: 5, computedDamage: '1d8+3', damageType: 'piercing', weaponRanged: false, weaponProperties: ['finesse'] });
  const fireBolt = act({ id: 'fb', name: 'Fire Bolt', computedAttackBonus: 5, computedDamage: '1d10', damageType: 'fire', spellMeta: {} });
  const fireball = act({ id: 'fball', name: 'Fireball', type: 'save', computedAttackBonus: null, computedSaveDc: 14, saveAbility: 'dex', computedDamage: '8d6', damageType: 'fire' });
  const rider = (extra: Partial<ResolvedRider>): ResolvedRider => ({ id: 'x', label: 'X', mode: 'toggle', appliesTo: ['any_attack'], valueText: '', sourceName: 'X', ...extra });

  it('Sneak Attack skips a non-finesse melee weapon (the one intended change) but not a rapier or a bow', () => {
    const classes = [{ className: 'Rogue', level: 5 }];
    expect(planActivityRoll(sheet, club, { sneakAttack: true, classes }).damageParts[0]?.formula).toBe('1d4+3');
    expect(planActivityRoll(sheet, rapier, { sneakAttack: true, classes }).damageParts[0]?.formula).toBe('1d8+3 + 3d6');
    expect(planActivityRoll(sheet, { ...rapier, name: 'Shortbow', weaponRanged: true, weaponProperties: ['ammunition'] }, { sneakAttack: true, classes }).damageParts[0]?.formula).toBe('1d8+3 + 3d6');
    expect(planActivityRoll(sheet, club, { sneakAttack: true, classes }).usedOncePerTurnIds).toEqual([]);
    expect(planActivityRoll(sheet, rapier, { sneakAttack: true, classes }).usedOncePerTurnIds).toEqual(['sneak-attack']);
  });

  it('a generic damage rider adds to attacks only, with its damage type as a card note', () => {
    const hex = rider({ id: 'hex', label: 'Hex', damageBonus: '1d6', damageType: 'necrotic' });
    const p = planActivityRoll(sheet, sword, { riders: [hex] });
    expect(p.damageParts[0]).toMatchObject({ formula: '1d8+3 + 1d6', type: 'slashing', buffNotes: ['Hex +1d6 necrotic'] });
    expect(planActivityRoll(sheet, fireball, { riders: [hex] }).damageParts[0]?.formula).toBe('8d6');
    expect(planActivityRoll(sheet, fireBolt, { riders: [hex] }).damageParts[0]?.formula).toBe('1d10 + 1d6');
    expect(planActivityRoll(sheet, sword, { targeted: true, riders: [hex] }).targetDamageFormula).toBe('1d8+3 + 1d6');
  });

  it('a rider limited to melee weapon attacks skips spells and bows', () => {
    const storm = rider({ id: 'storm', label: 'Storm', appliesTo: ['melee_weapon_attack'], damageBonus: '1d6' });
    expect(planActivityRoll(sheet, sword, { riders: [storm] }).damageParts[0]?.formula).toBe('1d8+3 + 1d6');
    expect(planActivityRoll(sheet, fireBolt, { riders: [storm] }).damageParts[0]?.formula).toBe('1d10');
    expect(planActivityRoll(sheet, act({ name: 'Shortbow', computedAttackBonus: 5, computedDamage: '1d6' }), { riders: [storm] }).damageParts[0]?.formula).toBe('1d6');
  });

  it('an attack-bonus rider adds to the roll with a note and a tag, and nothing to a save spell', () => {
    const bless = rider({ id: 'bless', label: 'Bless', attackBonus: '1d4' });
    const p = planActivityRoll(sheet, sword, { riders: [bless] });
    expect(p.attackExpr).toBe('1d20+5+1d4');
    expect(p.attackNotes).toContain('Bless +1d4');
    expect(p.attackTags.bless).toBe(' [+Bless 1d4]');
    expect(p.usedRiderIds).toEqual(['bless']);
    expect(planActivityRoll(sheet, fireball, { riders: [bless] }).usedRiderIds).toEqual([]);
  });

  it('a spend rider is not a toggle: the plan ignores it', () => {
    const smite = rider({ id: 'divine-smite', mode: 'spend', appliesTo: [], damageBonus: '2d8' });
    expect(planActivityRoll(sheet, sword, { riders: [smite] }).damageParts[0]?.formula).toBe('1d8+3');
  });
});
