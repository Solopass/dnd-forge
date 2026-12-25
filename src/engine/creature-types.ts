/**
 * Creature types: what a creature is, and whom a spell or attack works on ("one humanoid", "other than an elf or
 * undead"). An unknown type is never held against the caster: the DM decides. Pure.
 */
import type { Activity, Affects } from '../types/compendium';
import type { CombatantNode } from '../types/combat';

export const CREATURE_TYPES = ['aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead'] as const;
/** The types, and the one people some rules leave out by name. */
const KINDS = [...CREATURE_TYPES, 'elf'];
const KIND = `(?:${KINDS.join('|')}|monstrositie|elve)s?`;
const LIST = `(?:an? |the )?${KIND}(?:(?:, | or |, or | and )(?:an? )?${KIND})*\\b`;

const kindsIn = (text: string): string[] => KINDS.filter((k) => new RegExp(`\\b(?:${k}s?${k === 'elf' ? '|elves' : ''}${k === 'monstrosity' ? '|monstrosities' : ''})\\b`, 'i').test(text));

const NOT = [`other than ${LIST}`, `(?:isn't|aren't|is not) ${LIST}`, `non-${KIND}\\b`, `no effect (?:on|against) ${LIST}`, `no effect if the target is ${LIST}`, `${LIST} automatically succeed`].map((p) => new RegExp(`\\b${p}`, 'gi'));
const ONLY = new RegExp(`(?<!if you )\\b(?:one|each|(?:choose|targets?|charm|beguile) (?:one|an?)) ${KIND}(?:(?: or | and )${KIND})?\\b`, 'gi');

/** Reads whom a save (or the save that follows a hit) works on. */
export function affectsFromText(text: string, kind: 'save' | 'attack'): Affects | null {
  const clean = text.replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
  const not = new Set(NOT.flatMap((re) => [...clean.matchAll(re)].flatMap((m) => kindsIn(m[0]))));
  if (/\bdon't sleep, such as elves\b[^.]*\bautomatically succeed/i.test(clean)) not.add('elf');
  const only = kind === 'save' ? new Set([...clean.matchAll(ONLY)].flatMap((m) => kindsIn(m[0]))) : new Set<string>();
  const immunity = /\bimmunity to the exhaustion condition automatically succeed/i.test(clean) ? ['exhaustion'] : [];
  if (not.size + only.size + immunity.length === 0) return null;
  return { ...(only.size > 0 ? { only: [...only] } : {}), ...(not.size > 0 ? { not: [...not] } : {}), ...(immunity.length > 0 ? { notIfImmune: immunity } : {}) };
}

/** Data from a file or another player: known words only, `null` when nothing is left. */
export function cleanAffects(raw: unknown): Affects | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const words = (v: unknown, known: readonly string[]) => (Array.isArray(v) ? known.filter((k) => v.some((x) => typeof x === 'string' && x.trim().toLowerCase() === k)) : []);
  const only = words(r.only, KINDS);
  const not = words(r.not, KINDS);
  const notIfImmune = words(r.notIfImmune, ['exhaustion', 'charmed', 'frightened', 'poisoned']);
  const disadvantage = words(r.disadvantage, KINDS);
  const advantage = words(r.advantage, KINDS);
  if (only.length + not.length + notIfImmune.length + disadvantage.length + advantage.length === 0) return null;
  return {
    ...(only.length > 0 ? { only } : {}),
    ...(not.length > 0 ? { not } : {}),
    ...(notIfImmune.length > 0 ? { notIfImmune } : {}),
    ...(disadvantage.length > 0 ? { disadvantage } : {}),
    ...(advantage.length > 0 ? { advantage } : {}),
  };
}

/** Whom an activity works on: its own data first, else its text. A weapon on a sheet is not read. */
export function affectsOf(activity: Activity): Affects | null {
  if (activity.affects) return activity.affects;
  if (activity.type !== 'save' && activity.type !== 'attack') return null;
  if ('parentItemId' in activity && activity.parentItemId) return null;
  return activity.description ? affectsFromText(activity.description, activity.type) : null;
}

/** "Medium humanoid (any race), neutral": the type in a stat block's first line. */
export function creatureTypeFromText(text: string | undefined): string | undefined {
  const m = new RegExp(`\\b(?:tiny|small|medium|large|huge|gargantuan) (?:or (?:tiny|small|medium|large|huge|gargantuan) )?((?:swarm of \\w+ )?(?:${CREATURE_TYPES.join('|')})s?(?: \\([^)]{1,40}\\))?)`, 'i').exec(text ?? '');
  return m?.[1]?.toLowerCase();
}

/** What a token is; `undefined` when nobody said. A character is a humanoid, and an elf when the species says so. */
export function creatureKindsOf(node: CombatantNode, species?: string): string[] | undefined {
  if (node.kind === 'pc') return /(?<!half[- ])\b(?:elf|drow)\b/i.test(species ?? '') ? ['humanoid', 'elf'] : ['humanoid'];
  const kinds = kindsIn(node.monsterMeta?.creatureType ?? creatureTypeFromText(node.notes) ?? '');
  return kinds.length > 0 ? kinds : undefined;
}

/** Why a target is left alone ("undead", "not a humanoid"), or `null` when it can be affected. */
export function unaffectedReason(affects: Affects | null, node: CombatantNode, species?: string): string | null {
  if (!affects) return null;
  const immune = affects.notIfImmune?.find((c) => node.monsterMeta?.conditionImmunities?.some((x) => x.toLowerCase() === c));
  if (immune) return `immune to ${immune}`;
  const kinds = creatureKindsOf(node, species);
  if (!kinds) return null;
  const barred = affects.not?.find((k) => kinds.includes(k));
  if (barred) return barred;
  if (affects.only && !affects.only.some((k) => kinds.includes(k))) return `not ${/^[aeiou]/.test(affects.only[0]!) ? 'an' : 'a'} ${affects.only.join(' or ')}`;
  return null;
}

/** Save mode adjustment by creature type (e.g. Shatter vs Construct, Sunbeam vs Undead/Ooze). */
export function saveModeFromAffects(
  affects: Affects | null,
  node: CombatantNode,
  species?: string
): { adv: string[]; dis: string[] } {
  if (!affects || (!affects.advantage?.length && !affects.disadvantage?.length)) return { adv: [], dis: [] };
  const kinds = creatureKindsOf(node, species);
  if (!kinds) return { adv: [], dis: [] };
  const adv = (affects.advantage ?? []).filter((k) => kinds.includes(k)).map((k) => `${k} (advantage)`);
  const dis = (affects.disadvantage ?? []).filter((k) => kinds.includes(k)).map((k) => `${k} (disadvantage)`);
  return { adv, dis };
}
