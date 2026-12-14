import { cleanHitSave } from './hit-save';
import { cleanAbilityScores } from './monster-abilities';
import { Companion, CompanionKind } from '../types/character';
import { CombatantNode } from '../types/combat';
import { Activity, ActivityType, CompendiumEntity, CreatureSize, MonsterStatMeta } from '../types/compendium';
import { AbilityKey, ActionEconomy } from '../types/core';

/**
 * Companions on a character sheet: animal companions, familiars and summoned creatures. Each one is
 * a creature (the same `CombatantNode` shape the encounter uses) kept on the sheet, so its hit points
 * and statblock persist between sessions and it can be dropped into the encounter with one click.
 */

export const COMPANION_KINDS: readonly CompanionKind[] = ['companion', 'familiar', 'summon'];
export const COMPANION_KIND_LABELS: Record<CompanionKind, string> = {
  companion: 'Companion',
  familiar: 'Familiar',
  summon: 'Summon',
};

/** Forms the SRD 5.1 Find Familiar spell offers (matched against compendium monster names). */
export const FIND_FAMILIAR_FORMS: readonly string[] = [
  'bat', 'cat', 'crab', 'frog', 'hawk', 'lizard', 'octopus', 'owl', 'poisonous snake', 'fish', 'quipper', 'rat',
  'raven', 'sea horse', 'spider', 'weasel',
];

export function isFindFamiliarForm(name: string): boolean {
  return FIND_FAMILIAR_FORMS.includes(name.trim().toLowerCase());
}

const NO_ECONOMY_USED: Record<ActionEconomy, boolean> = {
  action: false,
  bonus_action: false,
  reaction: false,
  free: false,
  special: false,
};

let idCounter = 0;
function newCompanionId(): string {
  idCounter += 1;
  return `comp-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
}

/** A companion built from a compendium monster (its activities, statblock text, hit points and armor class). */
export function companionFromMonster(
  entity: CompendiumEntity,
  kind: CompanionKind,
  opts: { name?: string; id?: string } = {}
): Companion {
  const meta = entity.monsterMeta;
  const hp = Math.max(1, meta?.hp ?? 1);
  const id = opts.id ?? newCompanionId();
  const node: CombatantNode = {
    id,
    name: (opts.name ?? entity.name).trim() || entity.name,
    kind: 'summon',
    ...(meta?.cr ? { cr: meta.cr } : {}),
    size: meta?.size ?? 'medium',
    ...(entity.imageUrl ? { portraitUrl: entity.imageUrl } : {}),
    initiative: 0,
    dexModifier: meta?.dexModifier ?? 0,
    ac: meta?.ac ?? 10,
    hp: { current: hp, max: hp, temp: 0 },
    conditions: [],
    actions: structuredClone(entity.activities),
    ...(meta ? { monsterMeta: structuredClone(meta) } : {}),
    notes: entity.entries.join('\n'),
    turnEconomyUsed: { ...NO_ECONOMY_USED },
  };
  return { id, kind, node };
}

/** A blank companion for homebrew creatures: just a name, armor class and hit points. */
export function blankCompanion(kind: CompanionKind, name: string, ac: number, hp: number): Companion {
  const id = newCompanionId();
  const max = Math.max(1, Math.round(hp));
  return {
    id,
    kind,
    node: {
      id,
      name: name.trim() || COMPANION_KIND_LABELS[kind],
      kind: 'summon',
      size: 'small',
      initiative: 0,
      dexModifier: 0,
      ac: Math.max(0, Math.round(ac)),
      hp: { current: max, max, temp: 0 },
      conditions: [],
      actions: [],
      turnEconomyUsed: { ...NO_ECONOMY_USED },
    },
  };
}

/** Damage (negative delta) uses temporary hit points first; healing is capped at the maximum. */
export function adjustCompanionHp(c: Companion, delta: number): Companion {
  const hp = c.node.hp;
  let { current, temp } = hp;
  if (delta < 0) {
    const fromTemp = Math.min(temp, -delta);
    temp -= fromTemp;
    current = Math.max(0, current - (-delta - fromTemp));
  } else {
    current = Math.min(hp.max, current + delta);
  }
  return { ...c, node: { ...c.node, hp: { ...hp, current, temp } } };
}

/** The encounter combatant for a companion: owned by the character, placed next to the party. */
export function companionToCombatant(c: Companion, ownerId: string, initiative: number, slot = 0): CombatantNode {
  return {
    ...structuredClone(c.node),
    id: `${c.id}-enc-${Date.now().toString(36)}`,
    kind: 'summon',
    ownerId,
    initiative,
    x: 2 + (slot % 6),
    y: 8 + Math.floor(slot / 6) * 2,
    tokenColor: '#58a6ff',
    turnEconomyUsed: { ...NO_ECONOMY_USED },
  };
}

// ---------- sanitizing (saved sheets, imports and received data are untrusted) ----------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number, min = -1000, max = 100000): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const text = (v: unknown, cap: number): string | undefined => (typeof v === 'string' && v.trim() ? v.slice(0, cap) : undefined);

const ACTIVITY_TYPES: readonly ActivityType[] = ['attack', 'save', 'heal', 'summon', 'utility'];
const ECONOMIES: readonly ActionEconomy[] = ['action', 'bonus_action', 'reaction', 'free', 'special'];
const ABILITIES: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const SIZES: readonly CreatureSize[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

function sanitizeActivity(raw: unknown, index: number): Activity | null {
  if (!isObj(raw)) return null;
  const name = text(raw.name, 120);
  if (!name) return null;
  const type = ACTIVITY_TYPES.find((t) => t === raw.type) ?? 'utility';
  const actionEconomy = ECONOMIES.find((t) => t === raw.actionEconomy) ?? 'action';
  const act: Activity = { id: text(raw.id, 80) ?? `act-${index}`, name, type, actionEconomy };
  const attackBonusFormula = text(raw.attackBonusFormula, 80);
  const damageFormula = text(raw.damageFormula, 120);
  const saveDcFormula = text(raw.saveDcFormula, 80);
  const damageType = text(raw.damageType, 40);
  const description = text(raw.description, 2000);
  const saveAbility = ABILITIES.find((a) => a === raw.saveAbility);
  const attackAbility = ABILITIES.find((a) => a === raw.attackAbility);
  if (attackBonusFormula) act.attackBonusFormula = attackBonusFormula;
  if (damageFormula) act.damageFormula = damageFormula;
  if (saveDcFormula) act.saveDcFormula = saveDcFormula;
  if (damageType) act.damageType = damageType;
  if (description) act.description = description;
  if (saveAbility) act.saveAbility = saveAbility;
  if (attackAbility) act.attackAbility = attackAbility;
  const hitSave = cleanHitSave(raw.hitSave);
  if ('value' in hitSave) act.hitSave = hitSave.value;
  return act;
}

function sanitizeMeta(raw: unknown): MonsterStatMeta | undefined {
  if (!isObj(raw)) return undefined;
  const meta: MonsterStatMeta = {
    ac: num(raw.ac, 10, 0, 40),
    hp: num(raw.hp, 1, 0, 100000),
    dexModifier: num(raw.dexModifier, 0, -5, 15),
  };
  const cr = text(raw.cr, 10);
  if (cr) meta.cr = cr;
  const size = SIZES.find((s) => s === raw.size);
  if (size) meta.size = size;
  const abilities = cleanAbilityScores(raw.abilities);
  if (abilities) meta.abilities = abilities;
  for (const k of ['speeds', 'saves', 'skills', 'senses'] as const) {
    const v = text(raw[k], 300);
    if (v) meta[k] = v;
  }
  for (const k of ['resistances', 'immunities', 'vulnerabilities', 'traits'] as const) {
    const v = raw[k];
    if (Array.isArray(v)) {
      const list = v.filter((s): s is string => typeof s === 'string').slice(0, 30).map((s) => s.slice(0, 300));
      if (list.length > 0) meta[k] = list;
    }
  }
  return meta;
}

function sanitizeCompanion(raw: unknown): Companion | null {
  if (!isObj(raw) || !isObj(raw.node)) return null;
  const kind = COMPANION_KINDS.find((k) => k === raw.kind) ?? 'companion';
  const n = raw.node;
  const name = text(n.name, 80);
  const id = text(raw.id, 80) ?? text(n.id, 80);
  if (!name || !id) return null;
  const hp = isObj(n.hp) ? n.hp : {};
  const max = num(hp.max, 1, 1, 100000);
  const actions = (Array.isArray(n.actions) ? n.actions : [])
    .slice(0, 40)
    .map((a, i) => sanitizeActivity(a, i))
    .filter((a): a is Activity => a !== null);
  const meta = sanitizeMeta(n.monsterMeta);
  const size = SIZES.find((s) => s === n.size);
  const node: CombatantNode = {
    id,
    name,
    kind: 'summon',
    initiative: 0,
    dexModifier: num(n.dexModifier, 0, -5, 15),
    ac: num(n.ac, 10, 0, 40),
    hp: { max, current: Math.min(max, num(hp.current, max, 0, 100000)), temp: num(hp.temp, 0, 0, 100000) },
    conditions: (Array.isArray(n.conditions) ? n.conditions : [])
      .filter((c): c is string => typeof c === 'string')
      .slice(0, 20)
      .map((c) => c.slice(0, 40)),
    actions,
    turnEconomyUsed: { ...NO_ECONOMY_USED },
  };
  const cr = text(n.cr, 10);
  const notes = text(n.notes, 6000);
  const portraitUrl = text(n.portraitUrl, 500);
  if (cr) node.cr = cr;
  if (size) node.size = size;
  if (meta) node.monsterMeta = meta;
  if (notes) node.notes = notes;
  if (portraitUrl) node.portraitUrl = portraitUrl;
  return { id, kind, node };
}

/** Cleans the `companions` field of a loaded or imported sheet; undefined when there is nothing valid. */
export function sanitizeCompanions(raw: unknown): Companion[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: Companion[] = [];
  for (const item of raw.slice(0, 30)) {
    const c = sanitizeCompanion(item);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out.length > 0 ? out : undefined;
}
