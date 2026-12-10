/**
 * Feat choices: what the player picks when taking a feat (ability points, skills, expertise, saves, tools) and
 * putting it back when the feat goes. Pure, and kept apart from `feats.ts` (which reads class data) so the
 * character importer and the print model can use it without pulling the class engine in.
 */
import type { FeatChoices, RawCharacterState } from '../types/character';
import type { FeatMeta } from '../types/compendium';
import type { AbilityKey, SkillKey } from '../types/core';
import { SKILL_KEYS } from './content-vocabulary';

const abilityModifier = (score: number): number => Math.floor((score - 10) / 2);


const ABILITIES: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const isAbility = (v: unknown): v is AbilityKey => typeof v === 'string' && (ABILITIES as readonly string[]).includes(v);
const isSkill = (v: unknown): v is SkillKey => typeof v === 'string' && (SKILL_KEYS as readonly string[]).includes(v);

/** What a feat asks the player to choose (`null` when it asks nothing). */
export type FeatChoiceSpec = Pick<NonNullable<FeatMeta['grants']>, 'skills' | 'expertise' | 'saves' | 'tools'> & {
  abilities?: NonNullable<FeatMeta['abilityIncrease']>;
};

export function featChoiceSpec(feat: FeatMeta | undefined): FeatChoiceSpec | null {
  if (!feat) return null;
  const spec: FeatChoiceSpec = {};
  if (feat.abilityIncrease) spec.abilities = feat.abilityIncrease;
  if (feat.grants?.skills) spec.skills = feat.grants.skills;
  if (feat.grants?.expertise) spec.expertise = feat.grants.expertise;
  if (feat.grants?.saves) spec.saves = feat.grants.saves;
  if (feat.grants?.tools) spec.tools = feat.grants.tools;
  return Object.keys(spec).length > 0 ? spec : null;
}

export type FeatChoiceKind = 'abilities' | 'skills' | 'expertise' | 'saves' | 'tools';

/** The kinds of choice the feat asks for that `choices` does not fully answer. */
export function featChoicesMissing(feat: FeatMeta | undefined, choices: FeatChoices | undefined): FeatChoiceKind[] {
  const spec = featChoiceSpec(feat);
  if (!spec) return [];
  const missing: FeatChoiceKind[] = [];
  if (spec.abilities && (choices?.abilities?.length ?? 0) < spec.abilities.points) missing.push('abilities');
  if (spec.skills && (choices?.skills?.length ?? 0) < spec.skills.choose) missing.push('skills');
  if (spec.expertise && (choices?.expertise?.length ?? 0) < spec.expertise.choose) missing.push('expertise');
  if (spec.saves && (choices?.saves?.length ?? 0) < spec.saves.choose) missing.push('saves');
  if (spec.tools && (choices?.tools?.length ?? 0) < spec.tools.choose) missing.push('tools');
  return missing;
}

type ChoiceSheet = Pick<RawCharacterState, 'baseAbilities' | 'bonusAbilities' | 'saveProficiencies' | 'skillProficiencies' | 'hp' | 'classes' | 'structuredProficiencies' | 'featChoices'>;

const scoreOf = (c: Pick<RawCharacterState, 'baseAbilities' | 'bonusAbilities'>, a: AbilityKey): number => c.baseAbilities[a] + c.bonusAbilities[a];
const totalLevelOf = (c: Pick<RawCharacterState, 'classes'>): number => c.classes.reduce((n, k) => n + k.level, 0);

/** Maximum HP a change of CON score gives at once (the modifier change on every level so far). */
export function retroactiveConHp(char: Pick<RawCharacterState, 'baseAbilities' | 'bonusAbilities' | 'classes'>, conDelta: number): number {
  if (conDelta === 0) return 0;
  const before = abilityModifier(scoreOf(char, 'con'));
  const after = abilityModifier(scoreOf(char, 'con') + conDelta);
  return (after - before) * totalLevelOf(char);
}

/**
 * Applies a player's choices for a feat to the sheet (it does not add the feat item itself): ability points
 * (capped by `abilityIncrease.cap`) go to `bonusAbilities`, with the retroactive HP of a CON change; skills,
 * expertise, saves and tools are written into the sheet. What really changed is recorded in `featChoices` under
 * `sheetId`, so `removeFeatChoices` reverses exactly that. Picks the feat does not allow are ignored.
 */
export function applyFeat<T extends ChoiceSheet>(char: T, feat: FeatMeta | undefined, sheetId: string, choices: FeatChoices): { char: T; lines: string[] } {
  const spec = featChoiceSpec(feat);
  if (!spec) return { char, lines: [] };
  const next: T = {
    ...char,
    bonusAbilities: { ...char.bonusAbilities },
    saveProficiencies: [...char.saveProficiencies],
    skillProficiencies: { ...char.skillProficiencies },
    hp: { ...char.hp },
  };
  const picks: FeatChoices = {};
  const applied: NonNullable<FeatChoices['applied']> = {};
  const lines: string[] = [];

  if (spec.abilities) {
    const spent: Partial<Record<AbilityKey, number>> = {};
    const kept: AbilityKey[] = [];
    for (const a of choices.abilities ?? []) {
      if (!isAbility(a) || !spec.abilities.from.includes(a) || kept.length >= spec.abilities.points) continue;
      if ((spent[a] ?? 0) >= spec.abilities.maxPerAbility) continue;
      spent[a] = (spent[a] ?? 0) + 1;
      kept.push(a);
    }
    picks.abilities = kept;
    const gained: Partial<Record<AbilityKey, number>> = {};
    for (const a of kept) {
      const room = Math.max(0, spec.abilities.cap - scoreOf(next, a));
      if (room < 1) continue;
      next.bonusAbilities[a] += 1;
      gained[a] = (gained[a] ?? 0) + 1;
    }
    if (Object.keys(gained).length > 0) {
      applied.abilities = gained;
      lines.push(Object.entries(gained).map(([a, n]) => `+${n} ${a.toUpperCase()}`).join(', '));
      const conGain = gained.con ?? 0;
      if (conGain) {
        const hp = retroactiveConHp({ baseAbilities: char.baseAbilities, bonusAbilities: char.bonusAbilities, classes: char.classes }, conGain);
        if (hp !== 0) {
          const max = Math.max(1, next.hp.max + hp);
          next.hp = { ...next.hp, max, current: Math.min(max, Math.max(0, next.hp.current + (max - char.hp.max))) };
          applied.hp = max - char.hp.max;
          lines.push(`max HP ${applied.hp > 0 ? '+' : ''}${applied.hp}`);
        }
      }
    }
  }

  if (spec.skills) {
    const from = spec.skills.from;
    const kept = [...new Set((choices.skills ?? []).filter((k) => isSkill(k) && (!from || from.includes(k))))].slice(0, spec.skills.choose);
    picks.skills = kept;
    const newly = kept.filter((k) => (next.skillProficiencies[k] ?? 0) === 0);
    for (const k of newly) next.skillProficiencies[k] = 1;
    if (newly.length > 0) {
      applied.skills = newly;
      lines.push(`skills: ${newly.join(', ')}`);
    }
  }
  if (spec.expertise) {
    const kept = [...new Set((choices.expertise ?? []).filter(isSkill))].slice(0, spec.expertise.choose);
    picks.expertise = kept;
    const newly = kept.filter((k) => next.skillProficiencies[k] === 1);
    for (const k of newly) next.skillProficiencies[k] = 2;
    if (newly.length > 0) {
      applied.expertise = newly;
      lines.push(`expertise: ${newly.join(', ')}`);
    }
  }
  if (spec.saves) {
    const from = spec.saves.from;
    const kept = [...new Set((choices.saves ?? []).filter((a) => isAbility(a) && (!from || from.includes(a))))].slice(0, spec.saves.choose);
    picks.saves = kept;
    const newly = kept.filter((a) => !next.saveProficiencies.includes(a));
    next.saveProficiencies.push(...newly);
    if (newly.length > 0) {
      applied.saves = newly;
      lines.push(`saves: ${newly.map((a) => a.toUpperCase()).join(', ')}`);
    }
  }
  if (spec.tools) {
    const kept = [...new Set((choices.tools ?? []).map((t) => String(t).trim().slice(0, 60)).filter(Boolean))].slice(0, spec.tools.choose);
    picks.tools = kept;
    const have = (char.structuredProficiencies?.tools ?? []).map((t) => t.toLowerCase());
    const newly = kept.filter((t) => !have.includes(t.toLowerCase()));
    if (newly.length > 0) {
      next.structuredProficiencies = {
        armor: char.structuredProficiencies?.armor ?? [],
        weapons: char.structuredProficiencies?.weapons ?? [],
        languages: char.structuredProficiencies?.languages ?? [],
        tools: [...(char.structuredProficiencies?.tools ?? []), ...newly],
      };
      applied.tools = newly;
      lines.push(`tools: ${newly.join(', ')}`);
    }
  }

  next.featChoices = { ...(char.featChoices ?? {}), [sheetId]: { ...picks, applied } };
  return { char: next, lines };
}

/** Puts back what `applyFeat` changed for the feat's sheet id and forgets the choices. A feat with no record changes nothing. */
export function removeFeatChoices<T extends ChoiceSheet>(char: T, sheetId: string): { char: T; lines: string[] } {
  const record = char.featChoices?.[sheetId];
  if (!record) return { char, lines: [] };
  const applied = record.applied ?? {};
  const next: T = {
    ...char,
    bonusAbilities: { ...char.bonusAbilities },
    saveProficiencies: [...char.saveProficiencies],
    skillProficiencies: { ...char.skillProficiencies },
    hp: { ...char.hp },
  };
  const lines: string[] = [];
  for (const [a, n] of Object.entries(applied.abilities ?? {}) as Array<[AbilityKey, number]>) next.bonusAbilities[a] -= n;
  if (applied.abilities) lines.push(Object.entries(applied.abilities).map(([a, n]) => `-${n} ${a.toUpperCase()}`).join(', '));
  if (applied.hp) {
    const max = Math.max(1, next.hp.max - applied.hp);
    next.hp = { ...next.hp, max, current: Math.min(max, Math.max(0, next.hp.current + (max - char.hp.max))) };
    lines.push(`max HP ${-applied.hp > 0 ? '+' : ''}${-applied.hp}`);
  }
  for (const k of applied.skills ?? []) if (next.skillProficiencies[k] === 1) next.skillProficiencies[k] = 0;
  for (const k of applied.expertise ?? []) if (next.skillProficiencies[k] === 2) next.skillProficiencies[k] = 1;
  if (applied.saves?.length) next.saveProficiencies = next.saveProficiencies.filter((a) => !applied.saves!.includes(a));
  if (applied.tools?.length && char.structuredProficiencies) {
    next.structuredProficiencies = { ...char.structuredProficiencies, tools: char.structuredProficiencies.tools.filter((t) => !applied.tools!.some((x) => x.toLowerCase() === t.toLowerCase())) };
  }
  const { [sheetId]: _gone, ...rest } = char.featChoices ?? {};
  if (Object.keys(rest).length > 0) next.featChoices = rest;
  else delete next.featChoices;
  return { char: next, lines };
}

/** Short text for the sheet and print: "Grappler (+1 STR)". Empty when the feat has no recorded choice. */
export function featChoiceSummary(record: FeatChoices | undefined): string {
  if (!record) return '';
  const bits: string[] = [];
  const abilities = record.abilities ?? [];
  if (abilities.length > 0) {
    const tally: Partial<Record<AbilityKey, number>> = {};
    for (const a of abilities) tally[a] = (tally[a] ?? 0) + 1;
    bits.push(Object.entries(tally).map(([a, n]) => `+${n} ${a.toUpperCase()}`).join(', '));
  }
  if (record.skills?.length) bits.push(record.skills.map((k) => k.replace(/_/g, ' ')).join(', '));
  if (record.expertise?.length) bits.push(`expertise: ${record.expertise.map((k) => k.replace(/_/g, ' ')).join(', ')}`);
  if (record.saves?.length) bits.push(`${record.saves.map((a) => a.toUpperCase()).join(', ')} saves`);
  if (record.tools?.length) bits.push(record.tools.join(', '));
  return bits.join('; ');
}

/** Cleans `featChoices` read from a file or a received sheet: right shape only, sheet item ids as keys. */
export function sanitizeFeatChoices(raw: unknown): Record<string, FeatChoices> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, FeatChoices> = {};
  const abilityList = (v: unknown): AbilityKey[] => (Array.isArray(v) ? v.filter(isAbility).slice(0, 12) : []);
  const skillList = (v: unknown): SkillKey[] => (Array.isArray(v) ? v.filter(isSkill).slice(0, 20) : []);
  const abilityRecord = (v: unknown): Partial<Record<AbilityKey, number>> => {
    const r: Partial<Record<AbilityKey, number>> = {};
    if (v && typeof v === 'object') for (const [k, n] of Object.entries(v)) if (isAbility(k) && typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= 12) r[k] = n;
    return r;
  };
  const toolList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string').map((t) => t.slice(0, 60)).slice(0, 20) : []);
  for (const [id, rec] of Object.entries(raw as Record<string, unknown>).slice(0, 200)) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
    const r = rec as Record<string, unknown>;
    const a = (r.applied && typeof r.applied === 'object' ? r.applied : {}) as Record<string, unknown>;
    const applied: NonNullable<FeatChoices['applied']> = {};
    const aa = abilityRecord(a.abilities);
    if (Object.keys(aa).length > 0) applied.abilities = aa;
    if (skillList(a.skills).length) applied.skills = skillList(a.skills);
    if (skillList(a.expertise).length) applied.expertise = skillList(a.expertise);
    if (abilityList(a.saves).length) applied.saves = abilityList(a.saves);
    if (toolList(a.tools).length) applied.tools = toolList(a.tools);
    if (typeof a.hp === 'number' && Number.isInteger(a.hp) && Math.abs(a.hp) <= 1000) applied.hp = a.hp;
    const clean: FeatChoices = {};
    if (abilityList(r.abilities).length) clean.abilities = abilityList(r.abilities);
    if (skillList(r.skills).length) clean.skills = skillList(r.skills);
    if (skillList(r.expertise).length) clean.expertise = skillList(r.expertise);
    if (abilityList(r.saves).length) clean.saves = abilityList(r.saves);
    if (toolList(r.tools).length) clean.tools = toolList(r.tools);
    clean.applied = applied;
    out[id.slice(0, 120)] = clean;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
