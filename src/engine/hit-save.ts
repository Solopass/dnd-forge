/**
 * The extra damage an attack's hit forces a save against ("DC 11 Constitution saving throw, taking 9 (2d8) poison
 * damage on a failed save, or half as much damage on a successful one"): cleaning and wording. Pure engine file.
 */
import type { HitSave } from '../types/compendium';
import type { AbilityKey } from '../types/core';
import { isKnownDamageType } from './content-vocabulary';
import { evaluateDiceExpression, type Rng } from './dice';

const ABILITIES: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
/** Dice and flat numbers only: nothing replaces `@` tokens when this damage is rolled. */
const PLAIN_DICE = /^(?:\d*d\d+|\d+)(?:[+-](?:\d*d\d+|\d+))*$/i;

/** The cleaned field, or why it cannot be used (the attack is kept without it). */
export function cleanHitSave(raw: unknown): { value: HitSave } | { error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: 'hitSave is not an object' };
  const r = raw as Record<string, unknown>;
  const ability = ABILITIES.find((a) => typeof r.ability === 'string' && r.ability.trim().toLowerCase().slice(0, 3) === a);
  if (!ability) return { error: 'hitSave needs an ability (str, dex, con, int, wis or cha)' };
  const dc = typeof r.dc === 'number' ? r.dc : typeof r.dc === 'string' && /^\s*\d+\s*$/.test(r.dc) ? Number(r.dc) : NaN;
  if (!Number.isInteger(dc) || dc < 1 || dc > 40) return { error: 'hitSave needs a dc from 1 to 40' };
  const damageFormula = typeof r.damageFormula === 'string' ? r.damageFormula.replace(/\s+/g, '') : '';
  if (damageFormula.length > 40 || !PLAIN_DICE.test(damageFormula)) return { error: 'hitSave damageFormula must be plain dice such as 2d8 or 3d6+2' };
  const damageType = typeof r.damageType === 'string' ? r.damageType.trim().toLowerCase() : '';
  if (!isKnownDamageType(damageType)) return { error: `hitSave damage type "${damageType.slice(0, 30)}" is not a known damage type` };
  if (r.onSuccess !== 'half' && r.onSuccess !== 'none') return { error: 'hitSave onSuccess must be "half" or "none"' };
  return { value: { ability, dc, damageFormula, damageType, onSuccess: r.onSuccess } };
}

/** "DC 11 CON save: 2d8 poison, half on a success", for stat blocks and cards. */
export function hitSaveText(save: HitSave): string {
  const success = save.onSuccess === 'half' ? 'half' : 'none';
  return `DC ${save.dc} ${save.ability.toUpperCase()} save: ${save.damageFormula} ${save.damageType}, ${success} on a success`;
}

/**
 * The line a roll without a target shows: the DC and the extra damage, rolled here and never part of the attack's total.
 * A critical hit does not double it.
 */
export function rollHitSaveLine(save: HitSave, rng: Rng = Math.random): string {
  const rolled = Math.max(0, evaluateDiceExpression(save.damageFormula, 'normal', 20, rng).total);
  const success = save.onSuccess === 'half' ? `${Math.floor(rolled / 2)} on a success` : 'none on a success';
  return `On a hit, ${save.ability.toUpperCase()} save DC ${save.dc}: ${rolled} ${save.damageType} (${save.damageFormula}) on a fail, ${success}`;
}
