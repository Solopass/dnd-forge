import type { CompendiumEntity } from '../types/compendium';
import type { RawCharacterState } from '../types/character';
import { srdWeaponRow } from './srd-weapon-table';

/** Item kinds that can carry a magic bonus on a character sheet. */
export type MagicBonus = 0 | 1 | 2 | 3;

export function canHaveMagicBonus(e: Pick<CompendiumEntity, 'category'>): boolean {
  return e.category === 'weapon' || e.category === 'armor' || e.category === 'shield';
}

export function clampMagicBonus(n: unknown): MagicBonus {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : 0;
  return (v <= 0 ? 0 : v >= 3 ? 3 : v) as MagicBonus;
}

export interface VariantName {
  /** The name without the bonus ("Longsword" for "+1 Longsword"; a "(+2 AC)" note is kept). */
  base: string;
  /** 1..3, or null for a "+1, +2, or +3" umbrella entry. */
  bonus: 1 | 2 | 3 | null;
}

const PREFIX_FORM = /^\+([123])\s+(.+)$/;
const SUFFIX_FORM = /^(.+?)\s*,?\s*\+([123])$/;
const UMBRELLA_FORM = /^(.+?)\s*,?\s*\+[123](?:\s*,\s*\+[123])*\s*,?\s*or\s*\+[123]$/i;

/** Reads "+N X", "X +N", "X, +N" (and the "X, +1, +2, or +3" umbrella); null for anything else. */
export function parseVariantName(name: string): VariantName | null {
  const n = name.trim();
  const um = UMBRELLA_FORM.exec(n);
  if (um) return { base: um[1]!.trim(), bonus: null };
  const pre = PREFIX_FORM.exec(n);
  if (pre) return { base: pre[2]!.trim(), bonus: Number(pre[1]) as 1 | 2 | 3 };
  const suf = SUFFIX_FORM.exec(n);
  if (suf) return { base: suf[1]!.trim(), bonus: Number(suf[2]) as 1 | 2 | 3 };
  return null;
}

/** Same folding as compendium-dedupe's normalizeEntityName (local, so the two modules do not import each other). */
function norm(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function stripNote(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, '').trim();
}

/** Key shared by an item and all its "+N" variants: normalized name without the bonus and a trailing "(note)". */
export function variantFamilyKey(name: string): string {
  const v = parseVariantName(name);
  return norm(stripNote(v ? v.base : name));
}

/** True when two names are the same base item or variants of it (so they are not "possible duplicates"). */
export function isVariantRelation(nameA: string, nameB: string): boolean {
  if (!parseVariantName(nameA) && !parseVariantName(nameB)) return false;
  return variantFamilyKey(nameA) === variantFamilyKey(nameB);
}

function familyIndexKey(e: CompendiumEntity): string {
  return `${e.category}|${e.ruleset}|${variantFamilyKey(e.name)}`;
}

function isGenericMagicTemplate(e: CompendiumEntity): boolean {
  const n = norm(e.name);
  if (n !== 'weapon' && n !== 'armor') return false;
  return /^(?:weapon|armor)\s*\(/i.test((e.entries[0] ?? '').trim());
}

function isFree5eEntry(e: CompendiumEntity): boolean {
  return e.packId === 'free5e' || /^free5e/i.test(e.id) || /free5e/i.test(e.source);
}

/** Plain (non-variant) weapon/armor/shield entries by family. */
export function buildVariantBaseIndex(pool: readonly CompendiumEntity[]): Map<string, CompendiumEntity> {
  const idx = new Map<string, CompendiumEntity>();
  for (const e of pool) {
    if (!canHaveMagicBonus(e) || parseVariantName(e.name) || isGenericMagicTemplate(e)) continue;
    const k = familyIndexKey(e);
    if (!idx.has(k)) idx.set(k, e);
  }
  return idx;
}

type BaseIndex = Map<string, CompendiumEntity>;

export interface VariantMatch {
  base: CompendiumEntity;
  bonus: 1 | 2 | 3;
}

/** The base item and bonus of a "+N X" entry, when the base exists in the index. */
export function findVariantBase(variant: CompendiumEntity, idx: BaseIndex): VariantMatch | null {
  if (!canHaveMagicBonus(variant)) return null;
  const v = parseVariantName(variant.name);
  if (!v || v.bonus === null) return null;
  const base = idx.get(familyIndexKey(variant));
  return base ? { base, bonus: v.bonus } : null;
}

/**
 * Hides the "+N X" weapon/armor/shield entries whose base item exists: players add the base item and
 * set its Magic bonus instead. Nothing is deleted; entries without a base (or umbrella entries) stay.
 */
export function foldMagicVariants(entities: readonly CompendiumEntity[]): CompendiumEntity[] {
  const idx = buildVariantBaseIndex(entities);
  return entities.filter((e) => !findVariantBase(e, idx));
}

/** Name to show on a sheet: customName, else "+N Base" when the item has a magic bonus. */
export function displayItemName(item: Pick<CompendiumEntity, 'name' | 'customName' | 'magicBonus'>): string {
  const custom = item.customName?.trim();
  if (custom) return custom;
  return item.magicBonus && item.magicBonus > 0 ? `+${item.magicBonus} ${item.name}` : item.name;
}

/**
 * Old saves hold the built-in "+1 Longsword" as its own item. When the base item exists, turn it into
 * the base item with magicBonus (keeping the sheet item's id and its equipped / attuned / quantity /
 * container state). Items whose base cannot be found are left as they are.
 */
export function migrateVariantItems(
  items: readonly CompendiumEntity[],
  idx: BaseIndex
): { items: CompendiumEntity[]; changed: boolean } {
  let changed = false;
  const out = items.map((it) => {
    if (it.magicBonus !== undefined) return it;
    const m = findVariantBase(it, idx);
    if (!m) return it;
    changed = true;
    const next: CompendiumEntity = { ...structuredClone(m.base), id: it.id, magicBonus: m.bonus };
    for (const k of ['equipped', 'prepared', 'attuned', 'quantity', 'container', 'customName'] as const) {
      if (it[k] !== undefined) (next as unknown as Record<string, unknown>)[k] = it[k];
    }
    return next;
  });
  return { items: out, changed };
}

export function migrateCharacterVariants(
  character: RawCharacterState,
  idx: BaseIndex
): { character: RawCharacterState; changed: boolean } {
  const r = migrateVariantItems(character.items, idx);
  return r.changed ? { character: { ...character, items: r.items }, changed: true } : { character, changed: false };
}

const SWORD_NAMES = new Set(['greatsword', 'longsword', 'rapier', 'scimitar', 'shortsword']);
const AXE_NAMES = new Set(['battleaxe', 'greataxe', 'handaxe']);

/**
 * Returns valid base weapons for a generic or multi-base magic weapon entry
 * (e.g. "Weapon (any sword)", "Weapon (Battleaxe, Greataxe, or Halberd)"), or [] if fixed.
 */
export function parseMagicWeaponChoices(
  item: CompendiumEntity,
  pool: readonly CompendiumEntity[]
): CompendiumEntity[] {
  if (item.category !== 'weapon') return [];
  const header = item.entries[0] ?? item.activities[0]?.description ?? '';
  const match = /\bweapon\s*\(([^)]+)\)/i.exec(header);
  const spec = match?.[1]?.trim().toLowerCase() ?? '';
  if (!spec) return [];

  const isMulti =
    /\bany\b/.test(spec) ||
    /\bor\b/.test(spec) ||
    spec.includes(',');
  if (!isMulti) return [];

  const itemIsFree5e = isFree5eEntry(item);
  const plainWeapons = pool.filter(
    (e) =>
      e.category === 'weapon' &&
      e.ruleset === item.ruleset &&
      e.id !== item.id &&
      (itemIsFree5e || (!isFree5eEntry(e) && Boolean(srdWeaponRow(e.name, item.ruleset)))) &&
      Boolean(e.weapon) &&
      e.activities.length > 0 &&
      norm(e.name) !== 'net' &&
      !parseVariantName(e.name) &&
      !e.requiresAttunement &&
      !e.magicBonus &&
      !(/\bweapon\s*\(/i.test(e.entries[0] ?? ''))
  );

  // Fold "Crossbow, hand" and "Hand Crossbow" into one canonical base-weapon key, preferring natural order.
  const canonicalWeaponKey = (name: string): string => {
    const comma = /^([^,]+),\s*(.+)$/.exec(name.trim());
    return norm(comma ? `${comma[2]} ${comma[1]}` : name);
  };
  const byNorm = new Map<string, CompendiumEntity>();
  for (const w of plainWeapons) {
    const key = canonicalWeaponKey(w.name);
    const existing = byNorm.get(key);
    if (!existing || (existing.name.includes(',') && !w.name.includes(','))) {
      byNorm.set(key, w);
    }
  }
  const unique = Array.from(byNorm.values());

  let filtered: CompendiumEntity[];
  if (/\bany\s+sword\b/.test(spec) && /\baxe\b/.test(spec)) {
    filtered = unique.filter((w) => SWORD_NAMES.has(norm(w.name)) || AXE_NAMES.has(norm(w.name)));
  } else if (/\bany\s+sword\b/.test(spec)) {
    filtered = unique.filter((w) => SWORD_NAMES.has(norm(w.name)));
  } else if (/\bany\s+axe\b/.test(spec)) {
    filtered = unique.filter((w) => AXE_NAMES.has(norm(w.name)));
  } else if (/\bany\s+melee\b/.test(spec)) {
    filtered = unique.filter((w) => !w.weapon?.ranged);
  } else if (/\bany\b/.test(spec)) {
    filtered = unique;
  } else {
    const listed = spec
      .split(/,|\bor\b/)
      .map((s) => norm(s))
      .filter(Boolean);
    const listedSet = new Set(listed);
    filtered = unique.filter((w) => listedSet.has(norm(w.name)));
  }

  return filtered.length > 1 ? filtered.sort((a, b) => a.name.localeCompare(b.name)) : [];
}

/**
 * Applies a chosen base weapon's stats (damage die, type, ability, properties, mastery, weight)
 * to a multi-base magic weapon while preserving the magic item's bonus and extra elemental dice.
 */
export function applyBaseWeaponToMagicItem(
  magicItem: CompendiumEntity,
  baseWeapon: CompendiumEntity
): CompendiumEntity {
  const out = structuredClone(magicItem);
  out.name = `${magicItem.name} (${baseWeapon.name})`;
  if (baseWeapon.weapon) out.weapon = structuredClone(baseWeapon.weapon);
  if (baseWeapon.weaponMastery) out.weaponMastery = baseWeapon.weaponMastery;
  else delete out.weaponMastery;
  if (baseWeapon.weight !== undefined) out.weight = baseWeapon.weight;

  const magicAct = out.activities[0];
  const baseAct = baseWeapon.activities[0];
  if (magicAct && baseAct) {
    const baseDie = /^(\d+d\d+|\d+)/.exec((baseAct.damageFormula ?? '').trim())?.[1];
    const magicFormula = (magicAct.damageFormula ?? '').trim();
    const extraDiceMatch = /^\d+d\d+((?:\+\d+d\d+)+)/.exec(magicFormula)?.[1] ?? '';
    const nextDamageFormula = baseDie
      ? `${baseDie}${extraDiceMatch}+@mod`
      : magicAct.damageFormula;

    const nextAct = {
      ...magicAct,
      name: out.name,
      attackAbility: magicAct.damageType === 'radiant' ? magicAct.attackAbility : baseAct.attackAbility ?? magicAct.attackAbility,
      damageFormula: nextDamageFormula,
      damageType: magicAct.damageType === 'radiant' ? 'radiant' : baseAct.damageType ?? magicAct.damageType,
    };
    if (baseAct.attackRange) nextAct.attackRange = baseAct.attackRange;
    else delete nextAct.attackRange;
    out.activities[0] = nextAct;
  }
  return out;
}
