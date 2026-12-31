import type { RawCharacterState, ResourcePool } from '../types/character';
import type { CompendiumEntity } from '../types/compendium';
import type { AbilityKey, RecoveryTrigger, Ruleset, SkillKey } from '../types/core';
import { sanitizeMacros } from './character-macros';
import { sanitizeAbilityBonusSources } from './ability-ledger';
import { sanitizeProficiencySources } from './proficiency-ledger';
import { sanitizeItemSources } from './item-sources';
import { applyFeat, sanitizeFeatChoices, type FeatSpellContext } from './feat-choices';
import { sanitizeCompanions } from './companions';
import { computeProficiencyBonus } from './rules-math-helpers';

const ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const SKILLS: SkillKey[] = [
  'acrobatics', 'animal_handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation',
  'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion',
  'sleight_of_hand', 'stealth', 'survival',
];

/** Optional class lookup (pass `getClassDefinition`); kept as a parameter so this file never imports classes.ts (import cycle through srd-packs). */
export type ClassLookup = (className: string) => {
  hitDie: 6 | 8 | 10 | 12;
  casterProgression: RawCharacterState['classes'][number]['casterProgression'];
  spellcastingAbility?: AbilityKey;
} | undefined;

export interface IncomingCharacterResult {
  character: RawCharacterState | null;
  /** Why it was rejected (empty when accepted). */
  problems: string[];
  /** Things that were dropped or guessed while accepting it. */
  warnings: string[];
  /** True when the file itself said 2014, 2024 or homebrew; false = the ruleset was filled in from `fallbackRuleset`. */
  rulesetNamed?: boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function abilityMap(v: unknown): Record<AbilityKey, number> | null {
  if (!isObj(v)) return null;
  if (!ABILITIES.every((a) => isNum(v[a]))) return null;
  return Object.fromEntries(ABILITIES.map((a) => [a, v[a] as number])) as Record<AbilityKey, number>;
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function toRecovery(v: unknown): RecoveryTrigger {
  const s = String(v ?? '').toLowerCase();
  if (s.startsWith('short')) return 'short_rest';
  if (s === 'dawn') return 'dawn';
  if (s === 'manual') return 'manual';
  return 'long_rest';
}

function parseHitDie(v: unknown): 6 | 8 | 10 | 12 | null {
  const n = typeof v === 'number' ? v : Number.parseInt(String(v ?? '').replace(/^d/i, ''), 10);
  return n === 6 || n === 8 || n === 10 || n === 12 ? n : null;
}

/**
 * Accepts a character in either shape and returns a complete RawCharacterState:
 *  - the app's own export (baseAbilities, classes[].className ...): missing optional parts are filled in;
 *  - the simple AI/handbook shape (abilities, classes[].name + hitDie "d8", equipment/features/spells id lists,
 *    resourcePools, savingThrows, skills[]): converted, with the id lists resolved through `resolve`.
 * Characters that cannot be made safe to open are rejected with a reason instead of crashing the sheet later.
 */
export function normalizeIncomingCharacter(
  raw: Obj,
  resolve: (id: string) => CompendiumEntity | undefined = () => undefined,
  getClassDefinition: ClassLookup = () => undefined,
  /** Ids that are missing on purpose (they belong to a required pack that is not installed): skipped without a warning of their own. */
  isQuietlyMissing: (id: string) => boolean = () => false,
  /** Used when the file names no (or an unknown) ruleset: the import asks the player and passes the answer. */
  fallbackRuleset: Ruleset = '2014'
): IncomingCharacterResult {
  const problems: string[] = [];
  const warnings: string[] = [];
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name) problems.push('missing name');
  if (!Array.isArray(raw.classes) || raw.classes.length === 0) problems.push('missing classes');

  const native = raw.baseAbilities !== undefined;
  const base = abilityMap(native ? raw.baseAbilities : raw.abilities);
  if (!base) problems.push(native ? 'baseAbilities needs str, dex, con, int, wis and cha numbers' : 'missing abilities (str, dex, con, int, wis, cha)');

  const classes: RawCharacterState['classes'] = [];
  if (Array.isArray(raw.classes)) {
    raw.classes.forEach((c, i) => {
      if (!isObj(c)) {
        problems.push(`class ${i + 1} is not an object`);
        return;
      }
      const className = String(c.className ?? c.name ?? '').trim();
      const level = Number(c.level);
      if (!className) problems.push(`class ${i + 1} has no name`);
      if (!Number.isInteger(level) || level < 1 || level > 20) problems.push(`class ${className || i + 1} needs a level from 1 to 20`);
      const def = className ? getClassDefinition(className) : undefined;
      const hitDie = parseHitDie(c.hitDie) ?? def?.hitDie ?? null;
      if (!hitDie) problems.push(`class ${className || i + 1} needs a hit die (d6, d8, d10 or d12)`);
      const sub = c.subclassName ?? c.subclass;
      const spellAbility = ABILITIES.find((k) => k === c.spellcastingAbility) ?? def?.spellcastingAbility;
      if (className && Number.isInteger(level) && hitDie) {
        classes.push({
          className,
          ...(typeof sub === 'string' && sub ? { subclassName: sub } : {}),
          level,
          hitDie,
          casterProgression: (c.casterProgression as RawCharacterState['classes'][number]['casterProgression']) ?? def?.casterProgression ?? 'none',
          ...(spellAbility ? { spellcastingAbility: spellAbility } : {}),
        });
      }
    });
  }

  const hp = isObj(raw.hp) ? raw.hp : null;
  if (!hp || !isNum(hp.max) || !isNum(hp.current)) problems.push('hp needs current and max numbers');
  if (problems.length > 0 || !base || !hp) return { character: null, problems, warnings };

  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `custom-char-${slug(name)}`;
  const rulesetNamed = raw.ruleset === '2014' || raw.ruleset === '2024' || raw.ruleset === 'homebrew';
  const ruleset: Ruleset = rulesetNamed ? (raw.ruleset as Ruleset) : fallbackRuleset;

  if (native) {
    const skillProficiencies = Object.fromEntries(SKILLS.map((s) => [s, 0])) as RawCharacterState['skillProficiencies'];
    if (isObj(raw.skillProficiencies)) {
      for (const s of SKILLS) {
        const val = raw.skillProficiencies[s];
        if (val === 0 || val === 1 || val === 2 || val === 0.5) {
          skillProficiencies[s] = val;
        }
      }
    }
    const character: RawCharacterState = {
      ...(raw as unknown as RawCharacterState),
      id,
      name,
      ruleset,
      species: typeof raw.species === 'string' ? raw.species : '',
      background: typeof raw.background === 'string' ? raw.background : '',
      classes,
      baseAbilities: base,
      bonusAbilities: abilityMap(raw.bonusAbilities) ?? { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
      saveProficiencies: Array.isArray(raw.saveProficiencies) ? (raw.saveProficiencies as AbilityKey[]) : [],
      skillProficiencies,
      hp: { current: hp.current as number, max: hp.max as number, temp: isNum(hp.temp) ? hp.temp : 0 },
      deathSaves: isObj(raw.deathSaves) ? (raw.deathSaves as RawCharacterState['deathSaves']) : { successes: 0, failures: 0 },
      exhaustion: isNum(raw.exhaustion) ? raw.exhaustion : 0,
      conditions: Array.isArray(raw.conditions) ? (raw.conditions as string[]) : [],
      resources: Array.isArray(raw.resources) ? (raw.resources as ResourcePool[]) : [],
      items: Array.isArray(raw.items) ? (raw.items as CompendiumEntity[]) : [],
      overrides: isObj(raw.overrides) ? (raw.overrides as RawCharacterState['overrides']) : {},
    };
    // optional parts added later: kept only when they are the right shape
    const companions = sanitizeCompanions(raw.companions);
    if (companions) character.companions = companions;
    else delete character.companions;
    const featChoices = sanitizeFeatChoices(raw.featChoices);
    if (featChoices) character.featChoices = featChoices;
    else delete character.featChoices;
    const ledger = sanitizeAbilityBonusSources(raw.abilityBonusSources);
    if (ledger) character.abilityBonusSources = ledger;
    else delete character.abilityBonusSources;
    const profLedger = sanitizeProficiencySources(raw.proficiencySources);
    if (profLedger) character.proficiencySources = profLedger;
    else delete character.proficiencySources;
    const itemSrc = sanitizeItemSources(raw.itemSources);
    if (itemSrc) character.itemSources = itemSrc;
    else delete character.itemSources;
    const macros = sanitizeMacros(raw.macros);
    if (macros) character.macros = macros;
    else delete character.macros;
    if (character.details && typeof character.details === 'object' && !Array.isArray(character.details)) {
      if (typeof character.details.appearance !== 'string') delete character.details.appearance;
      else if (character.details.appearance) character.details.appearance = character.details.appearance.slice(0, 6000);
    } else if (character.details !== undefined) {
      delete character.details;
    }
    return { character, problems, warnings, rulesetNamed };
  }

  // simple shape
  const skillProficiencies = Object.fromEntries(SKILLS.map((s) => [s, 0])) as RawCharacterState['skillProficiencies'];
  for (const s of Array.isArray(raw.skills) ? raw.skills : []) {
    if (SKILLS.includes(s as SkillKey)) skillProficiencies[s as SkillKey] = 1;
    else warnings.push(`unknown skill "${String(s)}" ignored`);
  }
  const resources: ResourcePool[] = [];
  for (const r of Array.isArray(raw.resourcePools) ? raw.resourcePools : []) {
    if (!isObj(r) || typeof r.id !== 'string' || !isNum(r.max)) {
      warnings.push('a resource pool without id/max was ignored');
      continue;
    }
    resources.push({
      id: r.id,
      name: typeof r.name === 'string' ? r.name : r.id,
      current: isNum(r.current) ? r.current : r.max,
      max: r.max,
      recovery: toRecovery(r.resetOn ?? r.recovery),
    });
  }
  const items: CompendiumEntity[] = [];
  // a feature may be `{ "id": "<feat id>", "choices": { ... } }`: a feat with its picks (ability points, skills, granted spells)
  const featPicks: { sheetId: string; entity: CompendiumEntity; choices: ReturnType<typeof sanitizeFeatChoices> }[] = [];
  const addIds = (key: 'equipment' | 'features' | 'spells', equipped: boolean) => {
    for (const ref of Array.isArray(raw[key]) ? (raw[key] as unknown[]) : []) {
      const refId = typeof ref === 'string' ? ref : key === 'features' && isObj(ref) && typeof ref.id === 'string' ? ref.id : undefined;
      const found = refId ? resolve(refId) : undefined;
      if (!found) {
        if (refId && isQuietlyMissing(refId)) continue;
        warnings.push(`${key} "${String(refId ?? ref)}" was not found in the compendium and was skipped`);
        continue;
      }
      let sheetId = found.id;
      if (found.category === 'feat') {
        // a repeatable feat taken twice gets `<id>#2`
        for (let n = 2; items.some((i) => i.id === sheetId); n++) sheetId = `${found.id}#${n}`;
      }
      items.push({ ...structuredClone(found), id: sheetId, ...(equipped ? { equipped: true } : {}), ...(key === 'spells' ? { prepared: true } : {}) });
      if (key === 'features' && isObj(ref) && found.feat && isObj(ref.choices)) {
        featPicks.push({ sheetId, entity: found, choices: sanitizeFeatChoices({ [sheetId]: ref.choices }) });
      }
    }
  };
  addIds('equipment', true);
  addIds('features', false);
  addIds('spells', false);

  const overrides: RawCharacterState['overrides'] = {};
  if (isNum(raw.ac)) overrides.ac = raw.ac;
  if (isNum(raw.proficiencyBonus)) {
    const totalLevel = classes.reduce((sum, c) => sum + c.level, 0);
    const tableProf = computeProficiencyBonus(totalLevel);
    if (raw.proficiencyBonus !== tableProf) {
      overrides.proficiencyBonus = raw.proficiencyBonus;
      warnings.push(
        `proficiencyBonus ${raw.proficiencyBonus} overrides level ${totalLevel} table value (+${tableProf})`
      );
    }
  }
  const character: RawCharacterState = {
    id,
    name,
    ruleset,
    species: typeof raw.species === 'string' ? raw.species : '',
    background: typeof raw.background === 'string' ? raw.background : '',
    classes,
    baseAbilities: base,
    bonusAbilities: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
    saveProficiencies: (Array.isArray(raw.savingThrows) ? raw.savingThrows : []).filter((a): a is AbilityKey => ABILITIES.includes(a as AbilityKey)),
    skillProficiencies,
    hp: { current: hp.current as number, max: hp.max as number, temp: isNum(hp.temp) ? hp.temp : 0 },
    deathSaves: { successes: 0, failures: 0 },
    exhaustion: 0,
    conditions: [],
    resources,
    items,
    overrides,
    ...(isNum(raw.speed) ? { speeds: { walk: raw.speed } } : {}),
    ...(typeof raw.notes === 'string' && raw.notes ? { notes: { bio: '', campaign: raw.notes, proficiencies: '' } } : {}),
  };
  let built = character;
  if (featPicks.length > 0) {
    const ctx: FeatSpellContext = {
      spellById: resolve,
      onList: (spell, list) => (spell.classes ?? []).some((c) => c.trim().toLowerCase() === list),
    };
    for (const pick of featPicks) {
      const choices = pick.choices?.[pick.sheetId];
      if (!choices) continue;
      built = applyFeat(built, pick.entity.feat, pick.sheetId, choices, ctx).char;
    }
  }
  return { character: built, problems, warnings, rulesetNamed };
}
