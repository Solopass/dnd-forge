import type { CombatEncounterState } from '../types/combat';
import { isDefeated } from './combat-machine';
import type { CompendiumEntity } from '../types/compendium';
import type { Ruleset } from '../types/core';

export const CR_XP_TABLE: Record<string, number> = {
  '0': 10,
  '1/8': 25,
  '1/4': 50,
  '1/2': 100,
  '1': 200,
  '2': 450,
  '3': 700,
  '4': 1100,
  '5': 1800,
  '6': 2300,
  '7': 2900,
  '8': 3900,
  '9': 5000,
  '10': 5900,
  '11': 7200,
  '12': 8400,
  '13': 10000,
  '14': 11500,
  '15': 13000,
  '16': 15000,
  '17': 18000,
  '18': 20000,
  '19': 22000,
  '20': 25000,
  '21': 33000,
  '22': 41000,
  '23': 50000,
  '24': 62000,
  '25': 75000,
  '26': 90000,
  '27': 105000,
  '28': 120000,
  '29': 135000,
  '30': 155000,
};

export const PARTY_XP_THRESHOLDS: Record<number, readonly [number, number, number, number]> = {
  1: [25, 50, 75, 100],
  2: [50, 100, 150, 200],
  3: [75, 150, 225, 400],
  4: [125, 250, 375, 500],
  5: [250, 500, 750, 1100],
  6: [300, 600, 900, 1400],
  7: [350, 750, 1100, 1700],
  8: [450, 900, 1400, 2100],
  9: [550, 1100, 1600, 2400],
  10: [600, 1200, 1900, 2800],
  11: [800, 1600, 2400, 3600],
  12: [1000, 2000, 3000, 4500],
  13: [1100, 2200, 3400, 5100],
  14: [1250, 2500, 3800, 5700],
  15: [1400, 2800, 4300, 6400],
  16: [1600, 3200, 4800, 7200],
  17: [2000, 3900, 5900, 8800],
  18: [2100, 4200, 6300, 9500],
  19: [2400, 4900, 7300, 10900],
  20: [2800, 5700, 8500, 12700],
};

const DECIMAL_CR: Record<string, string> = { '0.125': '1/8', '0.25': '1/4', '0.5': '1/2' };

/** The SRD JSON stores fractional CRs as decimals ("0.25"); the XP table and UI use "1/4". */
export function normalizeCr(cr: string): string {
  const t = cr.trim();
  return DECIMAL_CR[t] ?? t;
}

export function crToXp(cr?: string): number {
  if (!cr) return 0;
  return CR_XP_TABLE[normalizeCr(cr)] ?? 0;
}

/** "All enemies are down: 150 XP (75 each for 2 characters)." on the change that takes the last monster out; null otherwise. */
export function fightWonLine(prev: CombatEncounterState, next: CombatEncounterState): string | null {
  if (!next.initiativeRolled || prev.id !== next.id) return null;
  const monsters = next.combatants.filter((c) => c.kind === 'monster');
  if (monsters.length === 0 || !monsters.every(isDefeated)) return null;
  if (!prev.combatants.some((c) => c.kind === 'monster' && !isDefeated(c) && next.combatants.some((n) => n.id === c.id))) return null;
  const xp = monsters.reduce((n, c) => n + crToXp(c.cr ?? c.monsterMeta?.cr), 0);
  const party = next.combatants.filter((c) => c.kind === 'pc').length;
  if (xp === 0) return 'All enemies are down.';
  return `All enemies are down: ${xp.toLocaleString('en-US')} XP${party > 1 ? ` (${Math.floor(xp / party).toLocaleString('en-US')} each for ${party} characters)` : ''}.`;
}

const ENCOUNTER_MULTIPLIERS = [0.5, 1, 1.5, 2, 2.5, 3, 4] as const;

export function getEncounterMultiplier(monsterCount: number, partySize = 4): number {
  if (monsterCount <= 0) return 1;
  let idx: number;
  if (monsterCount === 1) idx = 1;
  else if (monsterCount === 2) idx = 2;
  else if (monsterCount <= 6) idx = 3;
  else if (monsterCount <= 10) idx = 4;
  else if (monsterCount <= 14) idx = 5;
  else idx = 6;
  if (partySize < 3) idx = Math.min(ENCOUNTER_MULTIPLIERS.length - 1, idx + 1);
  else if (partySize >= 6) idx = Math.max(0, idx - 1);
  return ENCOUNTER_MULTIPLIERS[idx]!;
}

export type DifficultyRating = 'Trivial' | 'Easy' | 'Medium' | 'Hard' | 'Deadly';

export interface EncounterDifficultyResult {
  rawXp: number;
  adjustedXp: number;
  rating: DifficultyRating;
  thresholds: { easy: number; medium: number; hard: number; deadly: number };
}

export function evaluateEncounterDifficulty(
  pcLevels: number[],
  monsterCrs: string[]
): EncounterDifficultyResult {
  const effectiveLevels = pcLevels.length > 0 ? pcLevels : [1];
  const thresholds = { easy: 0, medium: 0, hard: 0, deadly: 0 };

  for (const rawLvl of effectiveLevels) {
    const lvl = Math.max(1, Math.min(20, Math.round(rawLvl)));
    const row = PARTY_XP_THRESHOLDS[lvl] ?? [25, 50, 75, 100];
    thresholds.easy += row[0];
    thresholds.medium += row[1];
    thresholds.hard += row[2];
    thresholds.deadly += row[3];
  }

  const rawXp = monsterCrs.reduce((sum, cr) => sum + crToXp(cr), 0);
  const multiplier = getEncounterMultiplier(monsterCrs.length, effectiveLevels.length);
  const adjustedXp = Math.round(rawXp * multiplier);

  let rating: DifficultyRating = 'Trivial';
  if (adjustedXp >= thresholds.deadly) rating = 'Deadly';
  else if (adjustedXp >= thresholds.hard) rating = 'Hard';
  else if (adjustedXp >= thresholds.medium) rating = 'Medium';
  else if (adjustedXp >= thresholds.easy) rating = 'Easy';

  return { rawXp, adjustedXp, rating, thresholds };
}

/** 2024 DMG Encounter XP Budget per character (no monster-count multiplier). */
export const PARTY_XP_BUDGETS_2024: Record<number, readonly [number, number, number]> = {
  1: [50, 75, 100],
  2: [100, 150, 200],
  3: [150, 225, 400],
  4: [250, 375, 500],
  5: [500, 750, 1100],
  6: [600, 1000, 1400],
  7: [750, 1300, 1700],
  8: [1000, 1700, 2100],
  9: [1300, 2000, 2600],
  10: [1600, 2300, 3100],
  11: [1900, 2900, 4100],
  12: [2200, 3700, 4700],
  13: [2600, 4200, 5400],
  14: [2900, 4900, 6200],
  15: [3300, 5400, 7800],
  16: [3800, 6100, 9800],
  17: [4500, 7200, 11700],
  18: [5000, 8700, 14200],
  19: [5500, 10700, 17200],
  20: [6400, 13200, 22000],
};

export type DifficultyRating2024 = 'Trivial' | 'Low' | 'Moderate' | 'High';

export interface EncounterDifficulty2024Result {
  rawXp: number;
  rating: DifficultyRating2024;
  budgets: { low: number; moderate: number; high: number };
}

export function evaluateEncounterDifficulty2024(
  pcLevels: number[],
  monsterCrs: string[]
): EncounterDifficulty2024Result {
  const effectiveLevels = pcLevels.length > 0 ? pcLevels : [1];
  const budgets = { low: 0, moderate: 0, high: 0 };

  for (const rawLvl of effectiveLevels) {
    const lvl = Math.max(1, Math.min(20, Math.round(rawLvl)));
    const row = PARTY_XP_BUDGETS_2024[lvl] ?? [50, 75, 100];
    budgets.low += row[0];
    budgets.moderate += row[1];
    budgets.high += row[2];
  }

  const rawXp = monsterCrs.reduce((sum, cr) => sum + crToXp(cr), 0);

  let rating: DifficultyRating2024 = 'Trivial';
  if (rawXp >= budgets.high) rating = 'High';
  else if (rawXp >= budgets.moderate) rating = 'Moderate';
  else if (rawXp >= budgets.low) rating = 'Low';

  return { rawXp, rating, budgets };
}

// ------------------------------------------------------------------ encounter generator

/** Small seeded random number generator (mulberry32): the same seed always gives the same sequence. */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type GeneratorDifficulty = 'easy' | 'medium' | 'hard' | 'deadly';
export type EncounterTemplate = 'single' | 'boss' | 'mixed' | 'horde';

export interface GenerateEncounterInput {
  partyLevels: number[];
  difficulty: GeneratorDifficulty;
  monsterPool: readonly CompendiumEntity[];
  /** Keywords (comma or space separated): a monster must mention at least one in its name, type line, traits or text. */
  theme?: string;
  maxMonsters: number;
  seed: number;
  /** Only monsters of this ruleset; omit for all. */
  ruleset?: Ruleset;
}

export interface EncounterGroup {
  entity: CompendiumEntity;
  count: number;
}

export type GenerateEncounterResult =
  | {
      ok: true;
      template: EncounterTemplate;
      /** One entry per monster type, with how many. */
      groups: EncounterGroup[];
      /** The monsters expanded (one array element per creature). */
      monsters: CompendiumEntity[];
      evaluation: EncounterDifficultyResult;
      /** Adjusted XP range the result had to land in. */
      band: { min: number; max: number };
    }
  | { ok: false; reason: string };

const RATING_OF: Record<GeneratorDifficulty, DifficultyRating> = { easy: 'Easy', medium: 'Medium', hard: 'Hard', deadly: 'Deadly' };

function monsterText(e: CompendiumEntity): string {
  return [e.name, ...e.entries, ...(e.monsterMeta?.traits ?? [])].join(' ').toLowerCase();
}

/** The adjusted-XP range that rates as `difficulty` for this party. Deadly has no top in the rules; it is capped so "deadly" does not mean "any dragon". */
export function difficultyBand(partyLevels: number[], difficulty: GeneratorDifficulty): { min: number; max: number } {
  const t = evaluateEncounterDifficulty(partyLevels, []).thresholds;
  if (difficulty === 'easy') return { min: t.easy, max: t.medium - 1 };
  if (difficulty === 'medium') return { min: t.medium, max: t.hard - 1 };
  if (difficulty === 'hard') return { min: t.hard, max: t.deadly - 1 };
  return { min: t.deadly, max: Math.round(t.deadly * 1.5) };
}

/**
 * Picks monsters from the pool so the encounter's adjusted XP lands in the band for `difficulty`
 * (checked with `evaluateEncounterDifficulty`). Deterministic for a given seed and pool; no Math.random.
 */
export function generateEncounter(input: GenerateEncounterInput): GenerateEncounterResult {
  const maxMonsters = Math.max(1, Math.min(30, Math.floor(input.maxMonsters)));
  const band = difficultyBand(input.partyLevels, input.difficulty);
  const rng = createSeededRng(input.seed);

  const keywords = (input.theme ?? '').toLowerCase().split(/[\s,;]+/).filter((k) => k.length >= 2);
  const seenNames = new Set<string>();
  const eligible = input.monsterPool
    .filter((m) => m.category === 'monster' && m.monsterMeta?.cr !== undefined)
    .filter((m) => (input.ruleset ? m.ruleset === input.ruleset : true))
    .filter((m) => {
      if (keywords.length === 0) return true;
      const text = monsterText(m);
      return keywords.some((k) => text.includes(k));
    })
    // a stable order, so the pool's own order never changes the result
    .sort((a, b) => crToXp(a.monsterMeta!.cr) - crToXp(b.monsterMeta!.cr) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .filter((m) => {
      const key = m.name.trim().toLowerCase();
      if (seenNames.has(key)) return false;
      seenNames.add(key);
      return true;
    });
  if (eligible.length === 0) {
    const why = keywords.length > 0 ? ` matching "${(input.theme ?? '').trim()}"` : '';
    return { ok: false, reason: `No monsters${why}${input.ruleset ? ` in ruleset ${input.ruleset}` : ''} to choose from.` };
  }

  const xpOf = (m: CompendiumEntity) => crToXp(m.monsterMeta!.cr);
  const candidates = eligible.filter((m) => xpOf(m) > 0 && xpOf(m) <= band.max);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;

  const evaluate = (groups: EncounterGroup[]) =>
    evaluateEncounterDifficulty(input.partyLevels, groups.flatMap((g) => Array.from({ length: g.count }, () => g.entity.monsterMeta!.cr!)));
  const inBand = (groups: EncounterGroup[]) => {
    const ev = evaluate(groups);
    return ev.rating === RATING_OF[input.difficulty] && ev.adjustedXp >= band.min && ev.adjustedXp <= band.max ? ev : null;
  };
  const finish = (template: EncounterTemplate, groups: EncounterGroup[], ev: EncounterDifficultyResult): GenerateEncounterResult => ({
    ok: true,
    template: groups.length === 1 && groups[0]!.count === 1 ? 'single' : template,
    groups,
    monsters: groups.flatMap((g) => Array.from({ length: g.count }, () => g.entity)),
    evaluation: ev,
    band,
  });
  const add = (groups: EncounterGroup[], m: CompendiumEntity) => {
    const g = groups.find((x) => x.entity.id === m.id);
    if (g) g.count += 1;
    else groups.push({ entity: m, count: 1 });
  };
  const total = (groups: EncounterGroup[]) => groups.reduce((s, g) => s + g.count, 0);

  if (candidates.length === 0) {
    return { ok: false, reason: `Every matching monster is too strong for a ${input.difficulty} fight with this party (it needs at most ${band.max} adjusted XP).` };
  }

  // Random attempts: grow an encounter one creature at a time until it lands in the band.
  for (let attempt = 0; attempt < 400; attempt++) {
    const roll = rng();
    const template: EncounterTemplate = roll < 0.4 ? 'boss' : roll < 0.75 ? 'mixed' : 'horde';
    const groups: EncounterGroup[] = [];
    let pool: CompendiumEntity[] = candidates;
    let boss: CompendiumEntity | undefined;
    if (template === 'boss') {
      const bosses = candidates.filter((m) => xpOf(m) >= band.min * 0.3);
      if (bosses.length === 0) continue;
      boss = pick(bosses);
      add(groups, boss);
      const bossXp = xpOf(boss);
      pool = candidates.filter((m) => xpOf(m) * 2 <= bossXp);
      if (pool.length === 0) pool = [boss];
    } else if (template === 'mixed') {
      const types = new Set<CompendiumEntity>();
      const kinds = 2 + Math.floor(rng() * 2);
      for (let i = 0; i < kinds * 3 && types.size < kinds; i++) types.add(pick(candidates));
      pool = [...types];
    } else {
      pool = [pick(candidates)];
    }
    let found: EncounterDifficultyResult | null = inBand(groups);
    while (!found && total(groups) < maxMonsters) {
      const reuse = groups.length > 0 && rng() < 0.7;
      const next = reuse ? pick(groups.map((g) => g.entity).filter((e) => e !== boss).concat(pool)) : pick(pool);
      add(groups, next);
      if (evaluate(groups).adjustedXp > band.max) break;
      found = inBand(groups);
    }
    if (found) return finish(template, groups, found);
  }

  // Fallback: look at every single-type group and every boss + minions pair, then choose one with the seed.
  const valid: Array<{ template: EncounterTemplate; groups: EncounterGroup[]; ev: EncounterDifficultyResult }> = [];
  for (const a of candidates) {
    for (let n = 1; n <= maxMonsters; n++) {
      const groups = [{ entity: a, count: n }];
      const ev = inBand(groups);
      if (ev) valid.push({ template: 'horde', groups, ev });
    }
    for (const b of candidates) {
      if (b.id === a.id || xpOf(b) >= xpOf(a)) continue;
      for (let n = 1; n < maxMonsters; n++) {
        const groups = [{ entity: a, count: 1 }, { entity: b, count: n }];
        const ev = inBand(groups);
        if (ev) valid.push({ template: 'boss', groups, ev });
      }
    }
  }
  if (valid.length > 0) {
    const chosen = pick(valid);
    return finish(chosen.template, chosen.groups, chosen.ev);
  }
  return {
    ok: false,
    reason: `These monsters cannot make a ${input.difficulty} encounter (${band.min} to ${band.max} adjusted XP) with at most ${maxMonsters} creatures. Try a wider filter or more monsters.`,
  };
}
