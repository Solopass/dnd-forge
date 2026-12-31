import { RollMode } from '../types/core';

export interface DieTermResult {
  expression: string;
  kept: number[];
  dropped: number[];
  subtotal: number;
}

export interface DiceRollResult {
  expression: string;
  mode: RollMode;
  terms: DieTermResult[];
  flatModifier: number;
  total: number;
  isCrit: boolean;
  isFumble: boolean;
}

const DICE_TERM_REGEX = /([+-]?\s*\d*)d(\d+)(?:k([hl])(\d+))?|([+-]?\s*\d+)/gi;

/** Source of randomness in [0, 1); the default is Math.random. Tests and the table CLI pass their own. */
export type Rng = () => number;

function rollDie(sides: number, rng: Rng): number {
  return Math.floor(rng() * sides) + 1;
}

export function resolveRollMode(advantageSources: number, disadvantageSources: number): RollMode {
  if (advantageSources > 0 && disadvantageSources > 0) return 'normal';
  if (advantageSources > 0) return 'advantage';
  if (disadvantageSources > 0) return 'disadvantage';
  return 'normal';
}

export function doubleDiceForCrit(
  expression: string,
  critRule: 'standard' | 'crunchy' = 'standard'
): string {
  return expression.replace(/(\d*)d(\d+)/gi, (_match, countStr: string, sidesStr: string) => {
    const count = countStr === '' ? 1 : Number.parseInt(countStr, 10);
    const sides = Number.parseInt(sidesStr, 10);
    if (critRule === 'crunchy') {
      return `${count}d${sides}+${count * sides}`;
    }
    return `${count * 2}d${sides}`;
  });
}

export function scaleDiceForUpcast(
  baseFormula: string,
  perLevelDice: string | undefined,
  extraLevels: number,
  step = 1
): string {
  const safeStep = Number.isFinite(step) && step >= 1 ? Math.floor(step) : 1;
  const tiers = Math.floor(extraLevels / safeStep);
  if (!perLevelDice || tiers <= 0) return baseFormula;

  const extraDiceBySides = new Map<number, number>();
  let extraFlat = 0;

  const cleanedExtra = perLevelDice.replace(/\s+/g, '');
  DICE_TERM_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DICE_TERM_REGEX.exec(cleanedExtra)) !== null) {
    if (match[0] === '') break;
    const countRaw = match[1];
    const sidesRaw = match[2];
    const flatRaw = match[5];
    if (sidesRaw !== undefined) {
      const sign = countRaw?.startsWith('-') ? -1 : 1;
      const absCount = countRaw?.replace(/^[+-]/, '') ?? '';
      const count = absCount === '' ? 1 : Number.parseInt(absCount, 10);
      const sides = Number.parseInt(sidesRaw, 10);
      extraDiceBySides.set(sides, (extraDiceBySides.get(sides) ?? 0) + sign * count * tiers);
    } else if (flatRaw !== undefined) {
      extraFlat += Number.parseInt(flatRaw, 10) * tiers;
    }
  }

  let updated = baseFormula.replace(/(\d*)d(\d+)/gi, (full, countStr: string, sidesStr: string) => {
    const sides = Number.parseInt(sidesStr, 10);
    const bonus = extraDiceBySides.get(sides);
    if (!bonus) return full;
    extraDiceBySides.delete(sides);
    const baseCount = countStr === '' ? 1 : Number.parseInt(countStr, 10);
    return `${Math.max(1, baseCount + bonus)}d${sides}`;
  });

  for (const [sides, count] of extraDiceBySides.entries()) {
    if (count > 0) {
      updated += ` + ${count}d${sides}`;
    }
  }

  if (extraFlat !== 0) {
    if (/([+-])\s*(\d+)\s*$/.test(updated)) {
      updated = updated.replace(/([+-])\s*(\d+)\s*$/, (_m, signChar: string, numStr: string) => {
        const baseFlat = (signChar === '-' ? -1 : 1) * Number.parseInt(numStr, 10);
        const totalFlat = baseFlat + extraFlat;
        if (totalFlat === 0) return '';
        return totalFlat > 0 ? `+ ${totalFlat}` : `- ${Math.abs(totalFlat)}`;
      });
    } else {
      updated += extraFlat > 0 ? ` + ${extraFlat}` : ` - ${Math.abs(extraFlat)}`;
    }
  }

  return updated.trim();
}

/**
 * True when the whole text is dice math the roller reads: "1d20+5", "4d6kh3 - 1", "10". Anything left over
 * ("banana", "2d6+", "d", an empty box) means the input is refused instead of rolled as 0.
 */
const DICE_SYNTAX_REGEX =
  /^[+-]?(?:\d*d\d+(?:k[hl]\d+)?|\d+)(?:[+-](?:\d*d\d+(?:k[hl]\d+)?|\d+))*$/i;

function hasValidKeepCounts(cleaned: string): boolean {
  return [...cleaned.matchAll(/k[hl](\d+)/gi)].every((m) => Number(m[1]) >= 1);
}

export function isRollableExpression(rawExpression: string): boolean {
  const cleaned = rawExpression.replace(/\s+/g, '');
  if (!cleaned || cleaned.length > 120) return false;
  if (!DICE_SYNTAX_REGEX.test(cleaned)) return false;
  // no d0, no kh0/kl0, and no absurd dice counts or sizes
  const diceValid = [...cleaned.matchAll(/(\d*)d(\d+)/gi)].every(
    (m) => Number(m[2]) >= 1 && Number(m[2]) <= 1000 && Number(m[1] || 1) >= 1 && Number(m[1] || 1) <= 200
  );
  if (!diceValid) return false;
  return hasValidKeepCounts(cleaned);
}

export function evaluateDiceExpression(
  rawExpression: string,
  mode: RollMode = 'normal',
  critThreshold = 20,
  rng: Rng = Math.random
): DiceRollResult {
  const cleaned = rawExpression.replace(/\s+/g, '');
  if (!cleaned || !DICE_SYNTAX_REGEX.test(cleaned) || !hasValidKeepCounts(cleaned)) {
    return {
      expression: rawExpression,
      mode,
      terms: [],
      flatModifier: 0,
      total: 0,
      isCrit: false,
      isFumble: false,
    };
  }
  const terms: DieTermResult[] = [];
  let flatModifier = 0;
  let isCrit = false;
  let isFumble = false;

  DICE_TERM_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = DICE_TERM_REGEX.exec(cleaned)) !== null) {
    if (match[0] === '') break;

    const diceCountRaw = match[1];
    const sidesRaw = match[2];
    const keepType = match[3]?.toLowerCase() as 'h' | 'l' | undefined;
    const keepCountRaw = match[4];
    const flatRaw = match[5];

    if (sidesRaw !== undefined) {
      const sign = diceCountRaw?.startsWith('-') ? -1 : 1;
      const absCountStr = diceCountRaw?.replace(/^[+-]/, '') ?? '';
      const rawCount = absCountStr === '' ? 1 : Number.parseInt(absCountStr, 10);
      const rawSides = Number.parseInt(sidesRaw, 10);
      if (!Number.isFinite(rawCount) || !Number.isFinite(rawSides) || rawCount < 1 || rawSides < 1) {
        continue;
      }
      const count = Math.min(rawCount, 200);
      const sides = Math.min(rawSides, 1000);

      if (count === 1 && sides === 20 && !keepType && mode !== 'normal') {
        const r1 = rollDie(20, rng);
        const r2 = rollDie(20, rng);
        const keptVal = mode === 'advantage' ? Math.max(r1, r2) : Math.min(r1, r2);
        const droppedVal = mode === 'advantage' ? Math.min(r1, r2) : Math.max(r1, r2);
        if (keptVal >= critThreshold) isCrit = true;
        if (keptVal === 1) isFumble = true;
        terms.push({
          expression: `1d20(${mode})`,
          kept: [keptVal],
          dropped: [droppedVal],
          subtotal: sign * keptVal,
        });
        continue;
      }

      const rolls: number[] = [];
      for (let i = 0; i < count; i++) {
        rolls.push(rollDie(sides, rng));
      }

      let kept = [...rolls];
      let dropped: number[] = [];

      if (keepType && keepCountRaw) {
        const keepCount = Math.min(rolls.length, Number.parseInt(keepCountRaw, 10));
        const indexed = rolls.map((val, idx) => ({ val, idx }));
        indexed.sort((a, b) => (keepType === 'h' ? b.val - a.val : a.val - b.val));
        const keptSet = new Set(indexed.slice(0, keepCount).map((entry) => entry.idx));
        kept = rolls.filter((_, idx) => keptSet.has(idx));
        dropped = rolls.filter((_, idx) => !keptSet.has(idx));
      }

      if (count === 1 && sides === 20 && (kept[0] ?? 0) >= critThreshold) isCrit = true;
      if (count === 1 && sides === 20 && kept[0] === 1) isFumble = true;

      const subtotal = sign * kept.reduce((acc, n) => acc + n, 0);
      terms.push({
        expression: match[0],
        kept,
        dropped,
        subtotal,
      });
    } else if (flatRaw !== undefined) {
      flatModifier += Number.parseInt(flatRaw, 10);
    }
  }

  const diceSum = terms.reduce((acc, term) => acc + term.subtotal, 0);

  return {
    expression: rawExpression,
    mode,
    terms,
    flatModifier,
    total: diceSum + flatModifier,
    isCrit,
    isFumble,
  };
}
