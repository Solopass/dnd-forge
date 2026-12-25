import type { AbilityKey } from '../types/core';

/** Phrases in conditions/active effect names that prevent regaining hit points. */
const HEALING_BLOCK_RE = /\b(mummy rot|chill touch|can['’]t regain hit points|no healing)\b/i;

/**
 * Returns true when a creature has an active condition or timed effect that prevents regaining hit points
 * (such as Mummy Rot or Chill Touch).
 */
export function isHealingBlocked(conditions: readonly string[], effectNames: readonly string[] = []): boolean {
  return [...conditions, ...effectNames].some((label) => HEALING_BLOCK_RE.test(label));
}

export interface LongRestDiseaseClause {
  /** Save DC and ability rolled on a Long Rest (e.g. Otyugh DC 15 CON). */
  save?: { ability: AbilityKey; dc: number };
  /** Dice formula for max HP reduction on a failed save or every 24h (e.g. "3d6", "1d10"). */
  maxHpDrainDice: string;
  /** True when the reduction happens automatically every 24 hours with no save (e.g. Mummy Rot). */
  automaticEvery24h?: boolean;
  /** True when Long Rest does not clear existing max HP reduction while this curse/disease persists. */
  blocksMaxHpRecovery?: boolean;
}

const ABILITY_MAP: Record<string, AbilityKey> = {
  strength: 'str',
  dexterity: 'dex',
  constitution: 'con',
  intelligence: 'int',
  wisdom: 'wis',
  charisma: 'cha',
};

const MUMMY_ROT_RE =
  /hit point maximum decreases by \d+\s*\((\d*d\d+(?:\s*[+\-]\s*\d+)?)\)\s*(?:for every 24 hours|every 24 hours)/i;

const LONG_REST_SAVE_DRAIN_RE =
  /(strength|dexterity|constitution|intelligence|wisdom|charisma) saving throw:\s*DC\s*(\d+)\.\s*Failure:\s*The target['’]s hit point maximum decreases by \d+\s*\((\d*d\d+(?:\s*[+\-]\s*\d+)?)\)/i;

const LONG_REST_2014_RE =
  /repeat the saving throw[\s\S]*DC\s*(\d+)\s*(strength|dexterity|constitution|intelligence|wisdom|charisma)[\s\S]*hit point maximum (?:is reduced|decreases) by \d+\s*\((\d*d\d+(?:\s*[+\-]\s*\d+)?)\)/i;

/**
 * Parses non-combat ongoing curse or disease rules (e.g. Mummy Rot, 2014/2024 Otyugh/Death Dog)
 * from a monster action description. Returns null when no ongoing drain clause is present.
 */
export function parseOngoingDrainClause(description?: string): LongRestDiseaseClause | null {
  if (!description || !/hit point maximum/i.test(description)) return null;
  const blocksMaxHpRecovery = /doesn['’]t return to normal|gains no benefit from finishing a long rest|can['’]t regain hit points/i.test(description);

  const mummy = MUMMY_ROT_RE.exec(description);
  if (mummy && mummy[1]) {
    return {
      maxHpDrainDice: mummy[1].replace(/\s+/g, ''),
      automaticEvery24h: true,
      blocksMaxHpRecovery: true,
    };
  }

  const lr24 = LONG_REST_SAVE_DRAIN_RE.exec(description);
  if (lr24 && lr24[1] && lr24[2] && lr24[3]) {
    const ability = ABILITY_MAP[lr24[1].toLowerCase()];
    const dc = Number(lr24[2]);
    if (ability && Number.isFinite(dc)) {
      return {
        save: { ability, dc },
        maxHpDrainDice: lr24[3].replace(/\s+/g, ''),
        ...(blocksMaxHpRecovery ? { blocksMaxHpRecovery: true } : {}),
      };
    }
  }

  const lr14 = LONG_REST_2014_RE.exec(description);
  if (lr14 && lr14[1] && lr14[2] && lr14[3]) {
    const dc = Number(lr14[1]);
    const ability = ABILITY_MAP[lr14[2].toLowerCase()];
    if (ability && Number.isFinite(dc)) {
      return {
        save: { ability, dc },
        maxHpDrainDice: lr14[3].replace(/\s+/g, ''),
        ...(blocksMaxHpRecovery ? { blocksMaxHpRecovery: true } : {}),
      };
    }
  }

  return null;
}
