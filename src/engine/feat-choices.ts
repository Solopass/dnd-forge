/**
 * Feat choices: what the player picks when taking a feat (ability points, skills, expertise, saves, tools) and
 * putting it back when the feat goes. Pure, and kept apart from `feats.ts` (which reads class data) so the
 * character importer and the print model can use it without pulling the class engine in.
 */
import type { FeatChoices, RawCharacterState, ResourcePool } from '../types/character';
import type { CompendiumEntity, FeatMeta } from '../types/compendium';
import type { AbilityKey, SkillKey } from '../types/core';
import { SKILL_KEYS } from './content-vocabulary';
import { ledgerEntries, withLedger, withoutFeatLedger } from './ability-ledger';
import { proficiencyEntries, withProficiencyLedger, withoutFeatProficiencies, type ProficiencyGrant } from './proficiency-ledger';

const abilityModifier = (score: number): number => Math.floor((score - 10) / 2);


const ABILITIES: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const isAbility = (v: unknown): v is AbilityKey => typeof v === 'string' && (ABILITIES as readonly string[]).includes(v);
const isSkill = (v: unknown): v is SkillKey => typeof v === 'string' && (SKILL_KEYS as readonly string[]).includes(v);

/** What a feat asks the player to choose (`null` when it asks nothing). */
export type FeatChoiceSpec = Pick<NonNullable<FeatMeta['grants']>, 'skills' | 'expertise' | 'saves' | 'tools' | 'spells'> & {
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
  if (feat.grants?.spells) spec.spells = feat.grants.spells;
  return Object.keys(spec).length > 0 ? spec : null;
}

export type FeatChoiceKind = 'abilities' | 'skills' | 'expertise' | 'saves' | 'tools' | 'spells';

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
  if (spec.spells) {
    const s = spec.spells;
    if (!choices?.spellList || !choices.spellAbility || (choices.cantrips?.length ?? 0) < s.cantrips || (choices.spells?.length ?? 0) < s.level1) missing.push('spells');
  }
  return missing;
}

type ChoiceSheet = Pick<RawCharacterState, 'baseAbilities' | 'bonusAbilities' | 'saveProficiencies' | 'skillProficiencies' | 'hp' | 'classes' | 'structuredProficiencies' | 'featChoices' | 'items' | 'resources' | 'abilityBonusSources' | 'proficiencySources'>;

/** What `applyFeat` needs to hand out spells: finding a spell by id, and whether it is on a class list. */
export interface FeatSpellContext {
  spellById: (id: string) => CompendiumEntity | undefined;
  onList: (spell: CompendiumEntity, list: string) => boolean;
}

/** Sheet id of a granted spell: stable per feat copy, so removing the feat finds it. */
export const grantedSpellId = (spellId: string, featSheetId: string): string => `${spellId}~${featSheetId}`;

/** The class lists the sheet's other copies of this feat already took (a repeatable Magic Initiate needs a different list). */
export function takenSpellLists(char: Pick<RawCharacterState, 'items' | 'featChoices'>, featName: string, exceptSheetId?: string): string[] {
  const out: string[] = [];
  for (const item of char.items) {
    if (item.category !== 'feat' || item.name !== featName || item.id === exceptSheetId) continue;
    const list = char.featChoices?.[item.id]?.spellList;
    if (list) out.push(list);
  }
  return out;
}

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
export function applyFeat<T extends ChoiceSheet>(char: T, feat: FeatMeta | undefined, sheetId: string, choices: FeatChoices, ctx?: FeatSpellContext): { char: T; lines: string[] } {
  const spec = featChoiceSpec(feat);
  if (!spec) return { char, lines: [] };
  const next: T = {
    ...char,
    bonusAbilities: { ...char.bonusAbilities },
    saveProficiencies: [...char.saveProficiencies],
    skillProficiencies: { ...char.skillProficiencies },
    hp: { ...char.hp },
    items: [...char.items],
    resources: [...char.resources],
  };
  const picks: FeatChoices = {};
  const applied: NonNullable<FeatChoices['applied']> = {};
  const lines: string[] = [];
  const featGave: ProficiencyGrant[] = [];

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
      next.abilityBonusSources = withLedger(char.abilityBonusSources, ledgerEntries('feat', char.items.find((i) => i.id === sheetId)?.name ?? sheetId, gained, { itemId: sheetId, idPrefix: `feat:${sheetId}` }));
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
      featGave.push(...newly.map((k) => ({ type: 'skill' as const, target: k })));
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
      featGave.push(...newly.map((k) => ({ type: 'skill' as const, target: k, grants: 'expertise' as const })));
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
      featGave.push(...newly.map((a) => ({ type: 'save' as const, target: a })));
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
      featGave.push(...newly.map((t) => ({ type: 'tool' as const, target: t })));
      applied.tools = newly;
      lines.push(`tools: ${newly.join(', ')}`);
    }
  }

  if (spec.spells) {
    const s = spec.spells;
    const list = typeof choices.spellList === 'string' && s.lists.includes(choices.spellList.toLowerCase()) ? choices.spellList.toLowerCase() : undefined;
    const ability = choices.spellAbility && s.abilityFrom.includes(choices.spellAbility) ? choices.spellAbility : undefined;
    if (list) picks.spellList = list;
    if (ability) picks.spellAbility = ability;
    const pick = (ids: string[] | undefined, level: number, limit: number): CompendiumEntity[] => {
      if (!list || !ctx) return [];
      const seen = new Set<string>();
      const out: CompendiumEntity[] = [];
      for (const id of ids ?? []) {
        const sp = ctx.spellById(id);
        if (!sp || sp.category !== 'spell' || (sp.spellLevel ?? 0) !== level || !ctx.onList(sp, list) || seen.has(sp.id) || out.length >= limit) continue;
        seen.add(sp.id);
        out.push(sp);
      }
      return out;
    };
    const cantrips = pick(choices.cantrips, 0, s.cantrips);
    const level1 = pick(choices.spells, 1, s.level1);
    picks.cantrips = cantrips.map((c) => c.id);
    picks.spells = level1.map((c) => c.id);
    if (ability && (cantrips.length > 0 || level1.length > 0)) {
      const have = new Set(next.items.map((i) => i.id));
      const itemIds: string[] = [];
      const poolIds: string[] = [];
      for (const sp of [...cantrips, ...level1]) {
        const id = grantedSpellId(sp.id, sheetId);
        if (have.has(id)) continue;
        const { alsoIn: _a, fixedBy: _f, ...plain } = sp;
        const clone: CompendiumEntity = { ...structuredClone(plain), id, grantedBy: sheetId, castingAbility: ability, alwaysPrepared: true, prepared: true, equipped: true };
        if (s.freeCast && (sp.spellLevel ?? 0) === 1) {
          const poolId = `feat-${sheetId}-free-${sp.id}`;
          const pool: ResourcePool = { id: poolId, name: `Free cast: ${sp.name}`, current: 1, max: 1, recovery: 'long_rest' };
          next.resources.push(pool);
          poolIds.push(poolId);
          clone.freeCast = { poolId };
        }
        next.items.unshift(clone);
        itemIds.push(id);
      }
      if (itemIds.length > 0) {
        applied.grantedItemIds = itemIds;
        if (poolIds.length > 0) applied.poolIds = poolIds;
        lines.push(`spells: ${[...cantrips, ...level1].map((x) => x.name).join(', ')} (${ability.toUpperCase()})`);
      }
    }
  }

  if (featGave.length > 0) {
    const featName = char.items.find((i) => i.id === sheetId)?.name ?? sheetId;
    next.proficiencySources = withProficiencyLedger(char.proficiencySources, proficiencyEntries('feat', featName, featGave, { itemId: sheetId, idPrefix: `feat:${sheetId}` }));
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
    items: [...char.items],
    resources: [...char.resources],
  };
  const lines: string[] = [];
  for (const [a, n] of Object.entries(applied.abilities ?? {}) as Array<[AbilityKey, number]>) next.bonusAbilities[a] -= n;
  if (next.abilityBonusSources) {
    const left = withoutFeatLedger(next.abilityBonusSources, sheetId);
    if (left) next.abilityBonusSources = left;
    else delete next.abilityBonusSources;
  }
  if (next.proficiencySources) {
    const left = withoutFeatProficiencies(next.proficiencySources, sheetId);
    if (left) next.proficiencySources = left;
    else delete next.proficiencySources;
  }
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
  if (applied.grantedItemIds?.length || applied.poolIds?.length) {
    const gone = new Set(applied.grantedItemIds ?? []);
    const poolGone = new Set(applied.poolIds ?? []);
    next.items = char.items.filter((i) => !gone.has(i.id));
    next.resources = char.resources.filter((r) => !poolGone.has(r.id));
    lines.push('granted spells removed');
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
  if (record.spellList) bits.push(`${record.spellList}${record.spellAbility ? ` list, ${record.spellAbility.toUpperCase()}` : ' list'}`);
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
    if (typeof r.spellList === 'string' && /^[a-z][a-z' -]{0,30}$/i.test(r.spellList)) clean.spellList = r.spellList.toLowerCase();
    if (isAbility(r.spellAbility)) clean.spellAbility = r.spellAbility;
    const idList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 160)).slice(0, 12) : []);
    if (idList(r.cantrips).length) clean.cantrips = idList(r.cantrips);
    if (idList(r.spells).length) clean.spells = idList(r.spells);
    if (idList(a.grantedItemIds).length) applied.grantedItemIds = idList(a.grantedItemIds);
    if (idList(a.poolIds).length) applied.poolIds = idList(a.poolIds);
    clean.applied = applied;
    out[id.slice(0, 120)] = clean;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** How many feats on the sheet still ask for a choice (the "N to choose" badge on the Features tab). */
export function countFeatsToChoose(
  items: readonly Pick<CompendiumEntity, 'id' | 'category' | 'feat'>[],
  featChoices: RawCharacterState['featChoices'],
): number {
  return items.filter((it) => it.category === 'feat' && featChoicesMissing(it.feat, featChoices?.[it.id]).length > 0).length;
}
