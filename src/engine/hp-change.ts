import type { RawCharacterState, WildShapeForm } from '../types/character';
import type { AbilityKey } from '../types/core';

/**
 * Damage and healing on a character, the one rule for every path (the open sheet, a saved one, a targeted hit):
 * temporary hit points first, and in Wild Shape the beast's hit points first, with what is left over going to the
 * character's own when the form drops.
 */
export interface HpSheet {
  hp: RawCharacterState['hp'];
  wildShapeForm?: WildShapeForm | null;
  deathSaves: RawCharacterState['deathSaves'];
}

export interface ShapeOutcome {
  kind: 'damage' | 'heal';
  beastName: string;
  amount: number;
  nextBeastHp: number;
  beastMaxHp: number;
  reverted: boolean;
  /** Damage that went through to the character. */
  leftover: number;
}

export interface HpChange {
  /** The three fields after the change: spread them over the character. */
  sheet: HpSheet;
  shape?: ShapeOutcome;
}

const NO_DEATH_SAVES = { successes: 0, failures: 0 };

/**
 * Death save failures a hit gives: one at 0 hit points (two from a critical hit), and all three when the damage left
 * over at 0 is at least the hit point maximum.
 */
export function deathFailuresFrom(hp: HpSheet['hp'], damage: number, crit = false): number {
  const through = damage - hp.temp;
  const max = effectiveMaxHp(hp);
  if (through <= 0 || max <= 0) return 0;
  if (through - hp.current >= max) return 3;
  return hp.current > 0 ? 0 : crit ? 2 : 1;
}

/** Damage also ends being stable: the count starts again. */
export function addDeathFailures(saves: HpSheet['deathSaves'], count: number): HpSheet['deathSaves'] {
  if (count <= 0 || saves.failures >= 3) return saves;
  const from = saves.successes >= 3 ? NO_DEATH_SAVES : saves;
  return { successes: from.successes, failures: Math.min(3, from.failures + count) };
}

/** The log line for it. */
export function deathFailureLine(name: string, count: number, total?: number): string {
  if (count >= 3 || (total ?? 0) >= 3) return `${name} is dead (${count >= 3 ? 'massive damage' : 'third failed death save'}).`;
  return `${name} was hit at 0 HP: ${count} failed death save${count === 1 ? '' : 's'}${total === undefined ? '' : ` (${total}/3)`}.`;
}

function damageOwn(hp: HpSheet['hp'], damage: number): HpSheet['hp'] {
  const safeDamage = Number.isFinite(damage) ? Math.max(0, damage) : 0;
  const safeTemp = Number.isFinite(hp.temp) ? Math.max(0, hp.temp) : 0;
  const safeCurrent = Number.isFinite(hp.current) ? Math.max(0, hp.current) : 0;
  const absorbed = Math.min(safeTemp, safeDamage);
  return { ...hp, temp: safeTemp - absorbed, current: Math.max(0, safeCurrent - (safeDamage - absorbed)) };
}

/** Effective maximum HP after subtracting any active `maxPenalty` (floored at 0). */
export function effectiveMaxHp(hp: HpSheet['hp']): number {
  return Math.max(0, hp.max - (hp.maxPenalty ?? 0));
}

export interface MaxHpDrainRule {
  /** If set, the target rolls this saving throw on a hit; reduction applies only on a failure. */
  save?: { ability: AbilityKey; dc: number };
  /** When set, only damage of this type (or an approximation if mixed) reduces max HP. */
  damageType?: string;
  /** True when the effect explicitly cannot reduce max HP below 1 (e.g. Harm). */
  floorAtOne?: boolean;
}

const SAVE_OR_REDUCE_RE =
  /succeed on a DC (\d+) (strength|dexterity|constitution|intelligence|wisdom|charisma) saving throw or (?:its|have its) hit point maximum (?:is reduced|reduced|decreases)(?: for [\w ]+?)? by an amount equal to the (?:(\w+) )?damage (?:(?:it )?took|taken)/i;

const DIRECT_REDUCE_RE =
  /hit point maximum (?:is reduced|reduced|decreases)(?: for [\w ]+?)? by an amount equal to the (?:(\w+) )?damage (?:(?:it )?took|taken)/i;

const ABILITY_TO_KEY: Record<string, AbilityKey> = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha',
};

/**
 * Reads a "hit point maximum is reduced / decreases by an amount equal to the damage taken"
 * clause from a monster action or spell description (2014 & 2024 SRD wording).
 * Returns null for delayed/curse reductions (e.g. mummy rot every 24 hours).
 */
export function parseMaxHpReduction(description?: string): MaxHpDrainRule | null {
  if (!description || !/hit point maximum/i.test(description)) return null;
  const floorAtOne = /can(?:'|’)t reduce (?:a |the )?target(?:'|’)s hit point(?: maximum|s) below 1/i.test(description);
  const saveMatch = SAVE_OR_REDUCE_RE.exec(description);
  if (saveMatch) {
    const dc = Number(saveMatch[1]);
    const ability = ABILITY_TO_KEY[(saveMatch[2] ?? '').toLowerCase()];
    const rawType = saveMatch[3]?.toLowerCase();
    if (!Number.isFinite(dc) || !ability) return null;
    return {
      save: { ability, dc },
      ...(rawType && rawType !== 'damage' ? { damageType: rawType } : {}),
      ...(floorAtOne ? { floorAtOne: true } : {}),
    };
  }
  const directMatch = DIRECT_REDUCE_RE.exec(description);
  if (directMatch) {
    const rawType = directMatch[1]?.toLowerCase();
    return {
      ...(rawType && rawType !== 'damage' ? { damageType: rawType } : {}),
      ...(floorAtOne ? { floorAtOne: true } : {}),
    };
  }
  return null;
}

/**
 * Picks the exact amount that reduces max HP: when a rule specifies a type (e.g. Vampire Bite `necrotic`,
 * Clay Golem `acid`) and mixed `damageParts` are available, only that type's applied damage drains max HP.
 */
export function drainAmountForRule(
  rule: MaxHpDrainRule,
  appliedDamage: number,
  damageParts?: ReadonlyArray<{ amount: number; type: string }>
): number {
  if (appliedDamage <= 0) return 0;
  if (!rule.damageType || !damageParts || damageParts.length === 0) return appliedDamage;
  const want = rule.damageType.toLowerCase();
  const matching = damageParts
    .filter((p) => p.type.toLowerCase() === want)
    .reduce((sum, p) => sum + Math.max(0, p.amount), 0);
  return matching;
}

/**
 * Reduces a creature's hit point maximum (e.g. Wight/Wraith/Vampire Life Drain).
 * Clamps `current` down to the new effective max, and reports `died: true` if max reaches 0.
 */
export function applyMaxHpReduction(
  hp: HpSheet['hp'],
  amount: number,
  opts?: { floorAtOne?: boolean }
): { hp: HpSheet['hp']; effectiveMax: number; reducedBy: number; died: boolean } {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  const safeMax = Number.isFinite(hp.max) ? Math.max(0, hp.max) : 0;
  const maxAllowedPenalty = opts?.floorAtOne ? Math.max(0, safeMax - 1) : safeMax;
  const rawPrevPenalty = Number.isFinite(hp.maxPenalty) ? Math.max(0, hp.maxPenalty ?? 0) : 0;
  const prevPenalty = Math.min(maxAllowedPenalty, rawPrevPenalty);
  const nextPenalty = Math.max(prevPenalty, Math.min(maxAllowedPenalty, prevPenalty + safe));
  const reducedBy = nextPenalty - prevPenalty;
  const effectiveMax = Math.max(0, safeMax - nextPenalty);
  const nextHp: HpSheet['hp'] = {
    ...hp,
    current: Math.min(hp.current, effectiveMax),
    ...(nextPenalty > 0 ? { maxPenalty: nextPenalty } : {}),
  };
  return { hp: nextHp, effectiveMax, reducedBy, died: effectiveMax <= 0 };
}

export function applyHpDelta(sheet: HpSheet, delta: number, crit = false): HpChange {
  const beast = sheet.wildShapeForm;
  if (!Number.isFinite(delta)) {
    return { sheet: { hp: sheet.hp, wildShapeForm: beast, deathSaves: sheet.deathSaves } };
  }
  if (!beast) {
    const cap = effectiveMaxHp(sheet.hp);
    const hp = delta < 0 ? damageOwn(sheet.hp, -delta) : { ...sheet.hp, current: Math.min(cap, sheet.hp.current + delta) };
    return { sheet: { hp, wildShapeForm: sheet.wildShapeForm, deathSaves: hp.current > 0 ? { ...NO_DEATH_SAVES } : addDeathFailures(sheet.deathSaves, delta < 0 ? deathFailuresFrom(sheet.hp, -delta, crit) : 0) } };
  }

  const shape = { beastName: beast.name, amount: Math.abs(delta), beastMaxHp: beast.hp.max };
  if (delta >= 0) {
    const nextBeastHp = Math.min(beast.hp.max, beast.hp.current + delta);
    return {
      sheet: { hp: sheet.hp, wildShapeForm: { ...beast, hp: { ...beast.hp, current: nextBeastHp } }, deathSaves: sheet.deathSaves },
      shape: { ...shape, kind: 'heal', nextBeastHp, reverted: false, leftover: 0 },
    };
  }

  const absorbed = Math.min(beast.hp.current, -delta);
  const leftover = -delta - absorbed;
  const nextBeastHp = beast.hp.current - absorbed;
  const reverted = nextBeastHp <= 0;
  const hp = reverted && leftover > 0 ? damageOwn(sheet.hp, leftover) : sheet.hp;
  return {
    sheet: {
      hp,
      wildShapeForm: reverted ? null : { ...beast, hp: { ...beast.hp, current: nextBeastHp } },
      deathSaves: reverted && hp.current > 0 ? { ...NO_DEATH_SAVES } : addDeathFailures(sheet.deathSaves, reverted ? deathFailuresFrom(sheet.hp, leftover, crit) : 0),
    },
    shape: { ...shape, kind: 'damage', nextBeastHp, reverted, leftover },
  };
}

/** The log line for what happened to the beast form. */
export function shapeLine(s: ShapeOutcome, name?: string): string {
  const who = name ? `${name}: ` : '';
  if (s.kind === 'heal') return `${who}Wild Shape (${s.beastName}) healed +${s.amount} (${s.nextBeastHp}/${s.beastMaxHp} HP).`;
  if (s.reverted) return `${who}${s.beastName} dropped to 0 HP — reverted!${s.leftover > 0 ? ` Carry-over damage: ${s.leftover}.` : ''}`;
  return `${who}Wild Shape (${s.beastName}) took ${s.amount} damage (${s.nextBeastHp}/${s.beastMaxHp} HP).`;
}

/** At 0 HP, neither stable nor dead. */
export const needsDeathSave = (saves: { successes: number; failures: number }): boolean => saves.successes < 3 && saves.failures < 3;
