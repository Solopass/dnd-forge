import type { CompendiumEntity } from '../types/compendium';
import { ClassLevel } from '../types/character';
import { AbilityKey, Ruleset } from '../types/core';
import type { PartInput } from './stat-breakdown';
import { getEditionRule } from './edition-rules';

/**
 * How many spells a character may prepare, know and have as cantrips.
 *
 * Tables are the SRD 5.1 class tables (cantrips known, spells known) and the SRD 5.2 class tables
 * (cantrips, prepared spells). Index 0 is level 1. Multiclass characters get the sum over their
 * casting classes, which is a simplification (the real rule pools slots, not spells known).
 */
export interface SpellLimits {
  /** Prepared-spell limit, or null when no class of the sheet prepares spells. */
  maxPrepared: number | null;
  /** Spells-known limit (2014 bard, ranger, sorcerer, warlock), or null. */
  maxKnown: number | null;
  /** Cantrips-known limit, or null when no class of the sheet knows cantrips. */
  maxCantrips: number | null;
}

type Table = readonly number[];

/** Cantrips known: the same in SRD 5.1 and 5.2. */
const CANTRIPS: Record<string, Table> = {
  bard: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  cleric: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  druid: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  sorcerer: [4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
  warlock: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  wizard: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
};

/** SRD 5.1 "Spells Known" columns (bard, ranger, sorcerer, warlock). Ranger has none at level 1. */
const KNOWN_2014: Record<string, Table> = {
  bard: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22],
  ranger: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
  sorcerer: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15],
  warlock: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
};

/** SRD 5.2 "Prepared Spells" columns. */
const PREPARED_2024: Record<string, Table> = {
  bard: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22],
  cleric: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22],
  druid: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22],
  paladin: [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15],
  ranger: [2, 3, 4, 5, 6, 6, 7, 7, 9, 9, 10, 10, 11, 11, 12, 12, 14, 14, 15, 15],
  sorcerer: [2, 4, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 17, 18, 18, 19, 20, 21, 22],
  warlock: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
  wizard: [4, 5, 6, 7, 9, 10, 11, 12, 14, 15, 16, 16, 17, 18, 19, 21, 22, 23, 24, 25],
};

/** 2014 "prepare level + ability modifier" casters (paladin and artificer use half their level). */
const PREPARES_2014: Record<string, { ability: AbilityKey; half: boolean }> = {
  cleric: { ability: 'wis', half: false },
  druid: { ability: 'wis', half: false },
  wizard: { ability: 'int', half: false },
  paladin: { ability: 'cha', half: true },
  artificer: { ability: 'int', half: true },
};

const ARTIFICER_PREPARES = { ability: 'int' as AbilityKey, half: true };

function row(table: Table | undefined, level: number): number | null {
  if (!table) return null;
  const idx = Math.min(20, Math.max(1, Math.floor(level))) - 1;
  return table[idx] ?? null;
}

/** Where the prepared-spell limit comes from, one part per casting class (empty when no class prepares). */
export function explainPreparedLimit(
  classes: ClassLevel[],
  abilityMods: Record<AbilityKey, number>,
  ruleset: Ruleset
): PartInput[] {
  const usesTable = getEditionRule('usesTablePreparedCounts', ruleset);
  const parts: PartInput[] = [];
  for (const cls of classes) {
    const key = cls.className.trim().toLowerCase();
    const source = { kind: 'class' as const, name: cls.className };
    const rule = key === 'artificer' ? ARTIFICER_PREPARES : !usesTable ? PREPARES_2014[key] : undefined;
    const level = Number.isFinite(cls.level) ? cls.level : 0;
    if (rule) {
      const eff = rule.half ? Math.floor(level / 2) : level;
      const rawMod = abilityMods[rule.ability];
      const mod = Number.isFinite(rawMod) ? rawMod : 0;
      const value = Math.max(1, eff + mod);
      parts.push({ kind: 'add', label: `${cls.className} ${level}`, value, detail: `${rule.half ? 'half level' : 'level'} ${eff} + ${rule.ability.toUpperCase()} ${mod}${eff + mod < 1 ? ', at least 1' : ''}`, source });
    } else if (usesTable) {
      const n = row(PREPARED_2024[key], level);
      if (n !== null) parts.push({ kind: 'add', label: `${cls.className} ${level}`, value: n, detail: 'class table', source });
    }
  }
  return parts;
}

/** Whether a sheet spell counts toward the character's class prepared, known, and cantrip limits. */
export function countsTowardSpellLimits(
  item: Pick<CompendiumEntity, 'category' | 'alwaysPrepared' | 'excludeFromSpellLimits'>
): boolean {
  return item.category === 'spell' && !item.alwaysPrepared && !item.excludeFromSpellLimits;
}

export function computeSpellLimits(
  classes: ClassLevel[],
  abilityMods: Record<AbilityKey, number>,
  ruleset: Ruleset
): SpellLimits {
  const usesTable = getEditionRule('usesTablePreparedCounts', ruleset);
  const preparedParts = explainPreparedLimit(classes, abilityMods, ruleset);
  const prepared: number | null = preparedParts.length > 0 ? preparedParts.reduce((n, p) => n + p.value, 0) : null;
  let known: number | null = null;
  let cantrips: number | null = null;
  const add = (cur: number | null, n: number | null): number | null => (n === null ? cur : (cur ?? 0) + n);

  for (const cls of classes) {
    const key = cls.className.trim().toLowerCase();
    cantrips = add(cantrips, row(CANTRIPS[key], cls.level));

    // not in the SRD, the artificer keeps the 2014 rule in both rulesets: prepared comes from `explainPreparedLimit`
    if (key === 'artificer' || usesTable) continue;
    known = add(known, row(KNOWN_2014[key], cls.level));
  }
  return { maxPrepared: prepared, maxKnown: known, maxCantrips: cantrips };
}
