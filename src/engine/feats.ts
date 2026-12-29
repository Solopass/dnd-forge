/**
 * Feats as data: where a class gains a feat, who may take which feat, and the list Level-Up offers. Pure: no React,
 * DOM or storage. The feat data itself is `CompendiumEntity.feat` (`FeatMeta`, cleaned by `sanitizeEntity`).
 */
import type { RawCharacterState } from '../types/character';
import type { CompendiumEntity, FeatMeta, FeatPrerequisite } from '../types/compendium';
import type { AbilityKey, Ruleset } from '../types/core';
import { getClassDefinition, type ClassIndex } from './classes';
import { getEditionRule } from './edition-rules';
import { normalizeEntityName, onePerName } from './compendium-dedupe';
import type { FeatProficiency } from './content-vocabulary';
import { classKitFor } from './srd-starting-kits';
import { weaponProficiencyText } from './weapon-proficiency';

/** Levels with an Ability Score Improvement or feat when a class says nothing else. */
export const DEFAULT_FEAT_LEVELS: readonly number[] = [4, 8, 12, 16, 19];

/** The 2024 rules give every class an Epic Boon at this level instead of a plain Ability Score Improvement. */
export const EPIC_BOON_LEVEL = 19;

/** Levels at which `className` gains an Ability Score Improvement or feat (class data, else the default list). */
export function featLevelsFor(className: string, _ruleset: Ruleset, classIndex?: ClassIndex): number[] {
  const def = getClassDefinition(className, classIndex);
  return [...(def?.featLevels ?? DEFAULT_FEAT_LEVELS)];
}

/** `epic_boon` at the 2024 level-19 slot, else `asi`. */
export type FeatSlotKind = 'asi' | 'epic_boon';

/** The slot a class gains on reaching `classLevel`, or null when it gains none. */
export function featSlotAt(className: string, classLevel: number, ruleset: Ruleset, classIndex?: ClassIndex): FeatSlotKind | null {
  if (!featLevelsFor(className, ruleset, classIndex).includes(classLevel)) return null;
  return getEditionRule('epicBoonAtLevel19', ruleset) && classLevel >= EPIC_BOON_LEVEL ? 'epic_boon' : 'asi';
}

type PrereqSheet = Pick<RawCharacterState, 'classes' | 'baseAbilities' | 'bonusAbilities' | 'ruleset' | 'structuredProficiencies' | 'notes'>;

const ABILITY_LABEL: Record<AbilityKey, string> = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };

export interface PrerequisiteCheck {
  ok: boolean;
  /** One short sentence per unmet part ("Needs level 4", "Needs STR or DEX 13"). Empty when ok. */
  reasons: string[];
}

function totalAbility(sheet: PrereqSheet, key: AbilityKey): number {
  return (sheet.baseAbilities[key] ?? 10) + (sheet.bonusAbilities?.[key] ?? 0);
}

/** Armor / shield training of the sheet as one lower-case text, or null when a class has no list to check against. */
function armorProficiencyText(sheet: PrereqSheet): string | null {
  if (sheet.classes.length === 0) return null;
  const parts: string[] = [];
  for (const c of sheet.classes) {
    const kit = classKitFor(c.className, sheet.ruleset);
    if (!kit) return null;
    parts.push(...kit.armor);
  }
  parts.push(...(sheet.structuredProficiencies?.armor ?? []), sheet.notes?.proficiencies ?? '');
  return parts.join(' ; ').toLowerCase();
}

const PROFICIENCY_LABEL: Record<FeatProficiency, string> = {
  light_armor: 'light armor',
  medium_armor: 'medium armor',
  heavy_armor: 'heavy armor',
  shield: 'shield',
  martial_weapons: 'martial weapon',
};

/** Errs on "yes" like weapon proficiency: a class with no list to read leaves the feat available. */
function hasProficiency(sheet: PrereqSheet, need: FeatProficiency): boolean {
  if (need === 'martial_weapons') {
    const text = weaponProficiencyText(sheet);
    return text === null || /martial weapons|all weapons/.test(text);
  }
  const text = armorProficiencyText(sheet);
  if (text === null) return true;
  if (need === 'shield') return /shield/.test(text);
  if (need === 'light_armor') return /light armor|all armor/.test(text);
  if (need === 'medium_armor') return /medium armor|all armor/.test(text);
  return /heavy armor|all armor/.test(text);
}

function canCast(sheet: PrereqSheet): boolean {
  return sheet.classes.some((c) => c.casterProgression !== 'none');
}

/**
 * Whether the sheet meets a feat's prerequisite. `opts.totalLevel` is the level to test (Level-Up passes the level
 * being reached). A feat with no structured prerequisite always passes (a `text` alone cannot be checked).
 */
export function checkFeatPrerequisite(sheet: PrereqSheet, feat: Pick<CompendiumEntity, 'feat'> | FeatMeta | undefined, opts: { totalLevel?: number } = {}): PrerequisiteCheck {
  const meta: FeatMeta | undefined = feat && 'type' in feat ? feat : (feat as Pick<CompendiumEntity, 'feat'> | undefined)?.feat;
  const pre: FeatPrerequisite | undefined = meta?.prerequisite;
  if (!pre) return { ok: true, reasons: [] };
  const reasons: string[] = [];
  const level = opts.totalLevel ?? sheet.classes.reduce((n, c) => n + c.level, 0);
  if (pre.level !== undefined && level < pre.level) reasons.push(`Needs level ${pre.level}`);
  if (pre.abilities && pre.abilities.anyOf.length > 0) {
    const met = pre.abilities.anyOf.some((a) => totalAbility(sheet, a.ability) >= a.min);
    if (!met) {
      const mins = [...new Set(pre.abilities.anyOf.map((a) => a.min))];
      const names = pre.abilities.anyOf.map((a) => ABILITY_LABEL[a.ability]).join(' or ');
      reasons.push(mins.length === 1 ? `Needs ${names} ${mins[0]}` : `Needs ${pre.abilities.anyOf.map((a) => `${ABILITY_LABEL[a.ability]} ${a.min}`).join(' or ')}`);
    }
  }
  if (pre.spellcasting && !canCast(sheet)) reasons.push('Needs the ability to cast a spell');
  if (pre.proficiency && !hasProficiency(sheet, pre.proficiency)) reasons.push(`Needs ${PROFICIENCY_LABEL[pre.proficiency]} training`);
  return { ok: reasons.length === 0, reasons };
}

/** The id of a sheet copy without its repeat suffix (`srd24-feat-skilled#2` -> `srd24-feat-skilled`). */
export function baseFeatId(id: string): string {
  const i = id.lastIndexOf('#');
  return i > 0 && /^\d+$/.test(id.slice(i + 1)) ? id.slice(0, i) : id;
}

/** The sheet id for a feat being added: the plain id, or `<id>#2`, `<id>#3` when the sheet already has that feat. */
export function uniqueFeatSheetId(id: string, existingIds: Iterable<string>): string {
  const taken = new Set(existingIds);
  if (!taken.has(id)) return id;
  for (let n = 2; ; n++) {
    const next = `${id}#${n}`;
    if (!taken.has(next)) return next;
  }
}

export function isRepeatableFeat(e: Pick<CompendiumEntity, 'feat'>): boolean {
  return e.feat?.repeatable === true;
}

export interface FeatOption {
  entity: CompendiumEntity;
  check: PrerequisiteCheck;
}

export interface FeatOptionsQuery {
  /** The level being reached, for the level prerequisite. */
  totalLevel: number;
  slot: FeatSlotKind;
  /** Only entries of the sheet's ruleset (or homebrew). Default true. */
  rulesetOnly?: boolean;
}

/** The hidden "Ability Score Improvement" feat: Level-Up's +2 / +1+1 modes are that feat. */
function isAsiFeat(e: CompendiumEntity): boolean {
  return normalizeEntityName(e.name) === normalizeEntityName('Ability Score Improvement');
}

/**
 * What Level-Up offers for "Take Feat": real feats only (class features, fighting styles and the Ability Score
 * Improvement feat are not), one per name (the sheet's ruleset wins), feats the sheet already has removed unless
 * they are repeatable. A feat whose prerequisite is unmet stays in the list with `check.ok === false`. At the 2024
 * Epic Boon slot the Epic Boons come first; otherwise feats that can be taken come before those that cannot.
 */
export function featOptions(pool: readonly CompendiumEntity[], sheet: PrereqSheet & Pick<RawCharacterState, 'items'>, q: FeatOptionsQuery): FeatOption[] {
  const ownedIds = new Set(sheet.items.map((i) => baseFeatId(i.id)));
  const ownedNames = new Set(sheet.items.filter((i) => i.category === 'feat').map((i) => normalizeEntityName(i.name)));
  const rulesetOnly = q.rulesetOnly ?? true;
  const candidates = pool.filter((e) => {
    if (e.category !== 'feat') return false;
    if (e.feat?.type === 'fighting_style' || isAsiFeat(e)) return false;
    if (rulesetOnly && e.ruleset !== sheet.ruleset && e.ruleset !== 'homebrew') return false;
    if (!isRepeatableFeat(e) && (ownedIds.has(e.id) || ownedNames.has(normalizeEntityName(e.name)))) return false;
    return true;
  });
  const rows = onePerName(candidates, sheet.ruleset).map((entity): FeatOption => ({ entity, check: checkFeatPrerequisite(sheet, entity, { totalLevel: q.totalLevel }) }));
  const boonFirst = (o: FeatOption) => (q.slot === 'epic_boon' && o.entity.feat?.type === 'epic_boon' ? 0 : 1);
  return rows.sort(
    (a, b) =>
      boonFirst(a) - boonFirst(b) ||
      Number(b.check.ok) - Number(a.check.ok) ||
      a.entity.name.localeCompare(b.entity.name)
  );
}
