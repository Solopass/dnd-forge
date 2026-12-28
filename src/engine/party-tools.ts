export interface CoinPouch {
  cp: number;
  sp: number;
  ep: number;
  gp: number;
  pp: number;
}

export interface CurrencySplit {
  perMember: CoinPouch;
  remainderCp: number;
  totalCp: number;
}

const COIN_TO_CP: Record<keyof CoinPouch, number> = {
  pp: 1000,
  gp: 100,
  ep: 50,
  sp: 10,
  cp: 1,
};

const safeInt = (v: number | undefined, min = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.floor(v)) : min;

/** Splits a coin pouch evenly across `partySize` members, keeping exact copper remainders. */
export function splitCurrency(pouch: Partial<CoinPouch>, partySize: number): CurrencySplit {
  const count = safeInt(partySize, 1);
  const totalCp =
    safeInt(pouch.pp) * COIN_TO_CP.pp +
    safeInt(pouch.gp) * COIN_TO_CP.gp +
    safeInt(pouch.ep) * COIN_TO_CP.ep +
    safeInt(pouch.sp) * COIN_TO_CP.sp +
    safeInt(pouch.cp) * COIN_TO_CP.cp;

  const shareCp = Math.floor(totalCp / count);
  const remainderCp = totalCp - shareCp * count;

  let rem = shareCp;
  const pp = Math.floor(rem / COIN_TO_CP.pp);
  rem %= COIN_TO_CP.pp;
  const gp = Math.floor(rem / COIN_TO_CP.gp);
  rem %= COIN_TO_CP.gp;
  const sp = Math.floor(rem / COIN_TO_CP.sp);
  const cp = rem % COIN_TO_CP.sp;

  return {
    perMember: { cp, sp, ep: 0, gp, pp },
    remainderCp,
    totalCp,
  };
}

/** Divides encounter XP evenly across `partySize` members (floored to whole XP). */
export function dividePartyXp(totalXp: number, partySize: number): { perMemberXp: number; remainderXp: number } {
  const xp = safeInt(totalXp, 0);
  const count = safeInt(partySize, 1);
  const perMemberXp = Math.floor(xp / count);
  return { perMemberXp, remainderXp: xp - perMemberXp * count };
}

export interface LinkedEffect {
  id: string;
  label: string;
  sourceSpell?: string;
}

/** Returns linked effects whose `sourceSpell` (or label) matches the dropped concentration spell. */
export function findConcentrationCleanupEffects<T extends LinkedEffect>(
  droppedSpellName: string,
  activeEffects: readonly T[]
): T[] {
  const target = droppedSpellName.trim().toLowerCase();
  if (!target) return [];
  return activeEffects.filter((eff) => {
    const src = (eff.sourceSpell ?? '').trim().toLowerCase();
    const lbl = eff.label.trim().toLowerCase();
    return src === target || (src === '' && lbl === target);
  });
}
