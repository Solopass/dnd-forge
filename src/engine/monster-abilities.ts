import type { AbilityKey } from '../types/core';
import type { CompendiumEntity, MonsterStatMeta } from '../types/compendium';

/**
 * A creature's six ability scores and its saving throws. Pure.
 * `monsterMeta.abilities` holds the scores, `monsterMeta.saves` lists only the saves the creature is proficient in
 * ("Dex +6, Con +13"), the way a stat block prints them; every other save is the plain ability modifier.
 */

export type AbilityScores = Partial<Record<AbilityKey, number>>;

const KEYS: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const FULL: Record<AbilityKey, string> = { str: 'strength', dex: 'dexterity', con: 'constitution', int: 'intelligence', wis: 'wisdom', cha: 'charisma' };

const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));
const modOf = (score: number) => Math.floor((score - 10) / 2);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Scores from outside data: `{ str: 10 }` or `{ strength: 10 }`, whole numbers 1-30 only; undefined when none are usable. */
export function cleanAbilityScores(raw: unknown): AbilityScores | undefined {
  if (!isObj(raw)) return undefined;
  const out: AbilityScores = {};
  for (const k of KEYS) {
    const v = raw[k] ?? raw[FULL[k]];
    const n = typeof v === 'string' && /^\s*\d{1,2}\s*$/.test(v) ? Number(v) : v;
    if (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 30) out[k] = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Scores from a stat block line: "STR 15 (+2) DEX 14 (+2) ..." or the bare row "15 (+2) 14 (+2) 11 (+0) ..." (also as a table row). */
export function abilityScoresFromText(lines: readonly string[]): AbilityScores | undefined {
  for (const line of lines) {
    const found = [...line.matchAll(/(\d{1,2})\s*\(\s*([+\-−–]?\d{1,2})\s*\)/g)];
    if (found.length !== 6) continue;
    // nothing but scores, modifiers, ability names and table bars: a sentence with six brackets is not a stat row
    const rest = line.replace(/(\d{1,2})\s*\(\s*([+\-−–]?\d{1,2})\s*\)/g, '').replace(/\b(STR|DEX|CON|INT|WIS|CHA)\b/gi, '').replace(/[\s|*,:]/g, '');
    const scores = found.map((m) => Number(m[1]));
    const mods = found.map((m) => Number(m[2]!.replace(/[−–]/g, '-')));
    if (rest !== '' || scores.some((s, i) => modOf(s) !== mods[i])) continue;
    return cleanAbilityScores(Object.fromEntries(KEYS.map((k, i) => [k, scores[i]])));
  }
  return undefined;
}

/**
 * Monsters saved before the scores had their own field (homebrew, pasted stat blocks) still carry them as a line of text:
 * reads it, so their saves count too. Returns the same list when nothing changes.
 */
export function withScoresFromText(entities: CompendiumEntity[]): CompendiumEntity[] {
  let changed = false;
  const next = entities.map((e) => {
    if (e.category !== 'monster' || !e.monsterMeta || e.monsterMeta.abilities) return e;
    const abilities = abilityScoresFromText(e.entries ?? []);
    if (!abilities) return e;
    changed = true;
    return { ...e, monsterMeta: { ...e.monsterMeta, abilities } };
  });
  return changed ? next : entities;
}

/** The proficient saves of a creature in another tool's JSON, as stat block text: 5e.tools `save`, the SRD API's `proficiencies`, Open5e's `dexterity_save`. */
export function savesFromRaw(raw: Record<string, unknown>): string | undefined {
  const found: Partial<Record<AbilityKey, number>> = {};
  const add = (k: AbilityKey | undefined, v: unknown) => {
    const n = typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v) ? Number(v) : v;
    if (k && typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= 40) found[k] = n;
  };
  if (isObj(raw.save)) for (const k of KEYS) add(k, raw.save[k]);
  for (const k of KEYS) add(k, raw[`${FULL[k]}_save`]);
  for (const p of Array.isArray(raw.proficiencies) ? raw.proficiencies : []) {
    if (!isObj(p) || !isObj(p.proficiency)) continue;
    const key = /^saving-throw-(\w+)$/.exec(String(p.proficiency.index ?? ''))?.[1];
    add(KEYS.find((k) => k === key), p.value);
  }
  return savesText(found) || undefined;
}

/** "Dex +6, Con +13", in the usual order. */
export function savesText(saves: Partial<Record<AbilityKey, number>>): string {
  return KEYS.filter((k) => saves[k] !== undefined)
    .map((k) => `${k.charAt(0).toUpperCase()}${k.slice(1)} ${signed(saves[k]!)}`)
    .join(', ');
}

/** A creature's bonus on one save: the stat block's own number, else the ability modifier, else 0 (DEX: the token's Dexterity modifier). */
export function monsterSaveBonus(meta: Pick<MonsterStatMeta, 'abilities' | 'saves'> | undefined, ability: AbilityKey, dexModifier = 0): number {
  const listed = meta?.saves?.replace(/[−–]/g, '-').match(new RegExp(`\\b(?:${ability}|${FULL[ability]})\\.?\\s*([+-]?\\d+)`, 'i'))?.[1];
  if (listed !== undefined) {
    const n = Number(listed);
    if (Number.isFinite(n)) return n;
  }
  const score = meta?.abilities?.[ability];
  if (typeof score === 'number' && Number.isFinite(score)) return modOf(score);
  return ability === 'dex' && Number.isFinite(dexModifier) ? dexModifier : 0;
}

/** One row per ability for a stat block: score, modifier and save. Empty when the scores are unknown. */
export function abilityRows(meta: MonsterStatMeta | undefined): Array<{ key: AbilityKey; score: number; mod: string; save: string }> {
  return KEYS.flatMap((key) => {
    const score = meta?.abilities?.[key];
    return score === undefined ? [] : [{ key, score, mod: signed(modOf(score)), save: signed(monsterSaveBonus(meta, key, meta?.dexModifier)) }];
  });
}
