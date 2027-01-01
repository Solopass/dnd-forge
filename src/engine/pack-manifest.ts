import type { CompendiumEntity, ItemCategory } from '../types/compendium';
import type { AbilityKey, SkillKey } from '../types/core';
import {
  PACK_FORMAT_V1,
  type PackClassDef,
  type PackManifest,
  type PackSubclassDefinition,
  type PackSubclassResourceRule,
} from '../types/pack';
import { parseDecks, type DeckDef } from './card-decks';
import { pickIconRef, pickImageRef } from './image-ref';
import { parseRollTables, type RollTable } from './roll-tables';

/** Pure pack helpers: manifest parsing, glob expansion, legacy (v0) conversion, ids, the Free5e tree adapter. */

export type ManifestResult = { ok: true; manifest: PackManifest } | { ok: false; errors: string[] };

const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const RULESETS = ['2014', '2024', 'any'] as const;

export const FREE5E_PACK_ID = 'free5e';

export function slugifyPackText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizePackPath(p: string): string {
  return p.trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '');
}

function checkPathList(field: string, value: unknown, errors: string[]): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push(`"${field}" must be a list of file paths or globs.`);
    return [];
  }
  const out: string[] = [];
  value.forEach((p, i) => {
    if (typeof p !== 'string' || !p.trim()) {
      errors.push(`"${field}[${i}]" must be a non-empty string.`);
    } else if (/(^|[\\/])\.\.([\\/]|$)/.test(p) || /^[a-zA-Z]:|^[\\/]/.test(p.trim())) {
      errors.push(`"${field}[${i}]" ("${p}") must be a relative path inside the repo.`);
    } else {
      out.push(normalizePackPath(p));
    }
  });
  return out;
}

/** Reads a list of resource-pool rules (subclass or class `resourcePools`); drops invalid rules. */
function parseResourceRules(raw: unknown): PackSubclassResourceRule[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return (raw as unknown[])
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r): PackSubclassResourceRule | null => {
      const rid = typeof r.id === 'string' ? r.id.trim() : '';
      const rname = typeof r.name === 'string' ? r.name.trim() : '';
      const rec = r.recovery;
      if (
        !rid ||
        !rname ||
        (rec !== 'short_rest' && rec !== 'long_rest' && rec !== 'dawn' && rec !== 'turn_start' && rec !== 'manual')
      ) {
        return null;
      }
      const maxByLevel: Record<number, number> = {};
      if (r.maxByLevel && typeof r.maxByLevel === 'object' && !Array.isArray(r.maxByLevel)) {
        for (const [lk, lv] of Object.entries(r.maxByLevel as Record<string, unknown>)) {
          const lvl = Number.parseInt(lk, 10);
          if (Number.isFinite(lvl) && typeof lv === 'number' && lv >= 0) maxByLevel[lvl] = lv;
        }
      }
      return {
        id: rid,
        name: rname,
        recovery: rec,
        ...(Object.keys(maxByLevel).length > 0 ? { maxByLevel } : {}),
        ...(typeof r.maxFlat === 'number' ? { maxFlat: r.maxFlat } : {}),
        ...(typeof r.minLevel === 'number' ? { minLevel: r.minLevel } : {}),
      };
    })
    .filter((r): r is PackSubclassResourceRule => r !== null);
}

const ABILITY_KEYS: readonly AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const SKILL_KEYS: readonly SkillKey[] = [
  'acrobatics', 'animal_handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation',
  'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion',
  'sleight_of_hand', 'stealth', 'survival',
];
const CASTER_PROGRESSIONS = ['none', 'full', 'half', 'half_up', 'third', 'pact'] as const;

const isAbilityKey = (v: unknown): v is AbilityKey => typeof v === 'string' && (ABILITY_KEYS as readonly string[]).includes(v);
const isSkillKey = (v: unknown): v is SkillKey => typeof v === 'string' && (SKILL_KEYS as readonly string[]).includes(v);

/** Reads `classes` from a pack.json. Each message names the class; a bad class is dropped, never repaired. */
export function parsePackClasses(raw: unknown, errors: string[]): PackClassDef[] {
  if (!Array.isArray(raw)) {
    errors.push('"classes" must be an array.');
    return [];
  }
  const out: PackClassDef[] = [];
  const seen = new Set<string>();
  raw.forEach((item: unknown, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`"classes[${i}]" must be an object.`);
      return;
    }
    const o = item as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    if (!name) {
      errors.push(`"classes[${i}]" requires "name".`);
      return;
    }
    const where = `"classes[${i}]" ("${name}")`;
    if (seen.has(name.toLowerCase())) {
      errors.push(`${where}: class listed twice.`);
      return;
    }
    const hitDie = o.hitDie;
    if (hitDie !== 6 && hitDie !== 8 && hitDie !== 10 && hitDie !== 12) {
      errors.push(`${where}: "hitDie" must be 6, 8, 10 or 12.`);
      return;
    }
    let ok = true;
    let casterProgression: PackClassDef['casterProgression'];
    if (o.casterProgression !== undefined) {
      const cp = o.casterProgression;
      if (typeof cp === 'string' && (CASTER_PROGRESSIONS as readonly string[]).includes(cp)) {
        casterProgression = cp as NonNullable<PackClassDef['casterProgression']>;
      } else {
        errors.push(`${where}: "casterProgression" must be one of ${CASTER_PROGRESSIONS.join(', ')}.`);
        ok = false;
      }
    }
    let spellcastingAbility: AbilityKey | undefined;
    if (o.spellcastingAbility !== undefined) {
      if (isAbilityKey(o.spellcastingAbility)) spellcastingAbility = o.spellcastingAbility;
      else {
        errors.push(`${where}: "spellcastingAbility" must be one of ${ABILITY_KEYS.join(', ')}.`);
        ok = false;
      }
    }
    let primaryAbility: AbilityKey | undefined;
    if (o.primaryAbility !== undefined) {
      if (isAbilityKey(o.primaryAbility)) primaryAbility = o.primaryAbility;
      else {
        errors.push(`${where}: "primaryAbility" must be one of ${ABILITY_KEYS.join(', ')}.`);
        ok = false;
      }
    }
    let saveProficiencies: AbilityKey[] | undefined;
    if (o.saveProficiencies !== undefined) {
      const list = o.saveProficiencies;
      if (Array.isArray(list) && list.every(isAbilityKey)) saveProficiencies = [...new Set(list)];
      else {
        errors.push(`${where}: "saveProficiencies" must be a list of ability keys (${ABILITY_KEYS.join(', ')}).`);
        ok = false;
      }
    }
    let skills: PackClassDef['skills'];
    if (o.skills !== undefined) {
      const sk = o.skills as { choose?: unknown; from?: unknown } | null;
      const from = sk && typeof sk === 'object' && Array.isArray(sk.from) ? sk.from : null;
      if (sk && from && typeof sk.choose === 'number' && Number.isInteger(sk.choose) && sk.choose >= 0 && from.every(isSkillKey)) {
        skills = { choose: Math.min(sk.choose, from.length), from: [...new Set(from)] };
      } else {
        errors.push(`${where}: "skills" must be { "choose": <number>, "from": [skill keys such as animal_handling] }.`);
        ok = false;
      }
    }
    let startingEntityIds: string[] | undefined;
    if (o.startingEntityIds !== undefined) {
      const v = o.startingEntityIds;
      if (Array.isArray(v) && v.every((x) => typeof x === 'string')) {
        const list = (v as string[]).map((x) => x.trim()).filter(Boolean);
        if (list.length > 0) startingEntityIds = list;
      } else {
        errors.push(`${where}: "startingEntityIds" must be a list of entity ids.`);
        ok = false;
      }
    }
    let grantsByLevel: Record<number, string[]> | undefined;
    if (o.grantsByLevel !== undefined) {
      const g = o.grantsByLevel;
      if (!g || typeof g !== 'object' || Array.isArray(g)) {
        errors.push(`${where}: "grantsByLevel" must map levels to lists of entity ids.`);
        ok = false;
      } else {
        const map: Record<number, string[]> = {};
        for (const [lk, ids] of Object.entries(g as Record<string, unknown>)) {
          const lvl = Number.parseInt(lk, 10);
          if (!Number.isInteger(lvl) || lvl < 1 || lvl > 20 || !Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) {
            errors.push(`${where}: "grantsByLevel.${lk}" must be a level from 1 to 20 with a list of entity ids.`);
            ok = false;
            continue;
          }
          const list = (ids as string[]).map((x) => x.trim()).filter(Boolean);
          if (list.length > 0) map[lvl] = list;
        }
        if (Object.keys(map).length > 0) grantsByLevel = map;
      }
    }
    let featLevels: number[] | undefined;
    if (o.featLevels !== undefined) {
      const raw = o.featLevels;
      const levels = Array.isArray(raw) && raw.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 20) ? [...new Set(raw as number[])].sort((a, b) => a - b) : null;
      if (levels) featLevels = levels;
      else {
        errors.push(`${where}: "featLevels" must be a list of levels from 1 to 20 (for example [4, 8, 12, 16, 19]).`);
        ok = false;
      }
    }
    let subclasses: NonNullable<PackClassDef['subclasses']> | undefined;
    if (o.subclasses !== undefined) {
      if (!Array.isArray(o.subclasses)) {
        errors.push(`${where}: "subclasses" must be a list of { "name", "summary"? }.`);
        ok = false;
      } else {
        const list: NonNullable<PackClassDef['subclasses']> = [];
        for (const sc of o.subclasses as unknown[]) {
          const so = (sc && typeof sc === 'object' ? sc : {}) as Record<string, unknown>;
          const scName = typeof so.name === 'string' ? so.name.trim() : '';
          if (!scName) {
            errors.push(`${where}: every subclass needs a "name".`);
            ok = false;
            continue;
          }
          const summary = typeof so.summary === 'string' ? so.summary.trim() : '';
          list.push({ name: scName, ...(summary ? { summary } : {}) });
        }
        if (list.length > 0) subclasses = list;
      }
    }
    let resourcePools: PackSubclassResourceRule[] | undefined;
    if (o.resourcePools !== undefined) {
      const parsed = parseResourceRules(o.resourcePools);
      if (parsed && parsed.length === (o.resourcePools as unknown[]).length) {
        if (parsed.length > 0) resourcePools = parsed;
      } else {
        errors.push(`${where}: every "resourcePools" rule needs "id", "name" and a "recovery" of short_rest, long_rest, dawn, turn_start or manual.`);
        ok = false;
      }
    }
    if (!ok) return;
    seen.add(name.toLowerCase());
    const imageUrl = pickImageRef(o, { keepRelative: true });
    const icon = pickIconRef(o, { keepRelative: true });
    out.push({
      name,
      ...(imageUrl ? { imageUrl } : {}),
      ...(icon ? { icon } : {}),
      hitDie,
      ...(casterProgression ? { casterProgression } : {}),
      ...(spellcastingAbility ? { spellcastingAbility } : {}),
      ...(primaryAbility ? { primaryAbility } : {}),
      ...(saveProficiencies ? { saveProficiencies } : {}),
      ...(skills ? { skills } : {}),
      ...(startingEntityIds ? { startingEntityIds } : {}),
      ...(grantsByLevel ? { grantsByLevel } : {}),
      ...(featLevels ? { featLevels } : {}),
      ...(subclasses ? { subclasses } : {}),
      ...(resourcePools ? { resourcePools } : {}),
    });
  });
  return out;
}

/** Parses and validates a v1 `pack.json`. Every problem is reported, with the field it is about. */
export function parsePackManifest(raw: unknown): ManifestResult {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['pack.json must be a JSON object.'] };
  }
  const o = raw as Record<string, unknown>;

  if (o.format !== PACK_FORMAT_V1) {
    errors.push(
      typeof o.format === 'string' && o.format.startsWith('dnd-forge-pack@')
        ? `Unsupported pack format "${o.format}" (this app reads "${PACK_FORMAT_V1}").`
        : `"format" must be "${PACK_FORMAT_V1}".`
    );
  }
  const id = typeof o.id === 'string' ? o.id.trim() : '';
  if (!id) errors.push('"id" is required.');
  else if (!PACK_ID_RE.test(id)) {
    errors.push(`"id" ("${id}") must be lower-case letters, digits and hyphens, starting with a letter or digit.`);
  }

  const name = typeof o.name === 'string' ? o.name.trim() : '';
  if (!name) errors.push('"name" is required.');
  const version =
    typeof o.version === 'string' ? o.version.trim() : typeof o.version === 'number' ? String(o.version) : '';
  if (!version) errors.push('"version" is required (for example "1.0.0").');

  for (const f of ['author', 'license', 'description'] as const) {
    if (o[f] !== undefined && typeof o[f] !== 'string') errors.push(`"${f}" must be text.`);
  }
  if (o.ruleset !== undefined && !(RULESETS as readonly unknown[]).includes(o.ruleset)) {
    errors.push('"ruleset" must be "2014", "2024" or "any".');
  }

  let requires: string[] = [];
  if (o.requires !== undefined) {
    if (!Array.isArray(o.requires) || o.requires.some((r) => typeof r !== 'string' || !PACK_ID_RE.test(r))) {
      errors.push('"requires" must be a list of pack ids.');
    } else {
      requires = o.requires as string[];
    }
  }

  const content = checkPathList('content', o.content, errors);
  const characters = checkPathList('characters', o.characters, errors);
  let campaign: string | undefined;
  if (o.campaign !== undefined) {
    if (typeof o.campaign !== 'string' || !o.campaign.trim()) errors.push('"campaign" must be a file path.');
    else {
      const checked = checkPathList('campaign', [o.campaign], errors);
      campaign = checked[0];
    }
  }

  let subclasses: PackSubclassDefinition[] | undefined;
  if (o.subclasses !== undefined) {
    if (!Array.isArray(o.subclasses)) {
      errors.push('"subclasses" must be an array.');
    } else {
      subclasses = [];
      for (let i = 0; i < o.subclasses.length; i++) {
        const sc = o.subclasses[i];
        if (!sc || typeof sc !== 'object' || Array.isArray(sc)) {
          errors.push(`"subclasses[${i}]" must be an object.`);
          continue;
        }
        const sObj = sc as Record<string, unknown>;
        const scName = typeof sObj.name === 'string' ? sObj.name.trim() : '';
        const parentClass = typeof sObj.parentClass === 'string' ? sObj.parentClass.trim() : '';
        if (!scName || !parentClass) {
          errors.push(`"subclasses[${i}]" requires "name" and "parentClass".`);
          continue;
        }
        const parseLevelMap = (rawMap: unknown): Record<number, string[]> | undefined => {
          if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return undefined;
          const out: Record<number, string[]> = {};
          for (const [lvlKey, vals] of Object.entries(rawMap as Record<string, unknown>)) {
            const lvl = Number.parseInt(lvlKey, 10);
            if (!Number.isFinite(lvl) || lvl < 1 || !Array.isArray(vals)) continue;
            const list = vals.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim());
            if (list.length > 0) out[lvl] = list;
          }
          return Object.keys(out).length > 0 ? out : undefined;
        };
        const resourcePools = parseResourceRules(sObj.resourcePools);
        const imageUrl = pickImageRef(sObj, { keepRelative: true });
        const icon = pickIconRef(sObj, { keepRelative: true });
        subclasses.push({
          id: typeof sObj.id === 'string' && sObj.id.trim() ? sObj.id.trim() : slugifyPackText(scName),
          parentClass,
          name: scName,
          ...(imageUrl ? { imageUrl } : {}),
          ...(icon ? { icon } : {}),
          ...(typeof sObj.summary === 'string' ? { summary: sObj.summary.trim() } : {}),
          ...(sObj.grantsByLevel ? { grantsByLevel: parseLevelMap(sObj.grantsByLevel) } : {}),
          ...(sObj.bonusPreparedSpells ? { bonusPreparedSpells: parseLevelMap(sObj.bonusPreparedSpells) } : {}),
          ...(resourcePools && resourcePools.length > 0 ? { resourcePools } : {}),
        });
      }
    }
  }

  let classes: PackClassDef[] | undefined;
  if (o.classes !== undefined) {
    const parsedClasses = parsePackClasses(o.classes, errors);
    if (parsedClasses.length > 0) classes = parsedClasses;
  }

  let spellLists: Record<string, string[]> | undefined;
  if (o.spellLists !== undefined) {
    if (!o.spellLists || typeof o.spellLists !== 'object' || Array.isArray(o.spellLists)) {
      errors.push('"spellLists" must be an object mapping class names to spell lists.');
    } else {
      spellLists = {};
      for (const [clsKey, listVal] of Object.entries(o.spellLists as Record<string, unknown>)) {
        if (!Array.isArray(listVal)) {
          errors.push(`"spellLists.${clsKey}" must be an array of spell ids or names.`);
          continue;
        }
        const cleaned = listVal
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((v) => v.trim());
        const normalizedKey = clsKey.trim().toLowerCase();
        if (normalizedKey === '__proto__' || normalizedKey === 'constructor' || normalizedKey === 'prototype') {
          errors.push(`"spellLists.${clsKey}" is not a valid class key.`);
          continue;
        }
        if (cleaned.length > 0) spellLists[normalizedKey] = cleaned;
      }
    }
  }

  let rollTables: RollTable[] | undefined;
  if (o.rollTables !== undefined) {
    const parsedTables = parseRollTables(o.rollTables);
    errors.push(...parsedTables.errors);
    if (parsedTables.tables.length > 0) rollTables = parsedTables.tables;
  }
  let decks: DeckDef[] | undefined;
  if (o.decks !== undefined) {
    const parsedDecks = parseDecks(o.decks);
    errors.push(...parsedDecks.errors);
    if (parsedDecks.decks.length > 0) decks = parsedDecks.decks;
  }

  const hasAnything =
    content.length > 0 ||
    characters.length > 0 ||
    Boolean(campaign) ||
    Boolean(subclasses && subclasses.length > 0) ||
    Boolean(classes && classes.length > 0) ||
    Boolean(spellLists && Object.keys(spellLists).length > 0) ||
    Boolean(rollTables && rollTables.length > 0) ||
    Boolean(decks && decks.length > 0);
  if (errors.length === 0 && !hasAnything) {
    errors.push(
      'The pack lists nothing to import: add "content", "characters", "campaign", "classes", "subclasses", "spellLists", "rollTables" or "decks".'
    );
  }

  if (errors.length > 0) return { ok: false, errors };

  const manifest: PackManifest = {
    format: PACK_FORMAT_V1,
    id,
    name,
    version,
    requires,
    content,
    characters,
    ...(typeof o.author === 'string' ? { author: o.author } : {}),
    ...(typeof o.license === 'string' ? { license: o.license } : {}),
    ...(typeof o.description === 'string' ? { description: o.description } : {}),
    ...(o.ruleset ? { ruleset: o.ruleset as PackManifest['ruleset'] } : {}),
    ...(campaign ? { campaign } : {}),
    ...(subclasses && subclasses.length > 0 ? { subclasses } : {}),
    ...(classes ? { classes } : {}),
    ...(spellLists && Object.keys(spellLists).length > 0 ? { spellLists } : {}),
    ...(rollTables ? { rollTables } : {}),
    ...(decks ? { decks } : {}),
  };
  return { ok: true, manifest };
}

export function isFree5eRepo(owner: string, repo: string): boolean {
  return owner.toLowerCase() === 'solopass' && repo.toLowerCase() === 'free5e';
}

export interface LegacyConversion {
  manifest: PackManifest;
  /** Category the old manifest gave for a content path (`{ path, category }`). */
  categoryHints: Record<string, ItemCategory>;
  /** Entities written straight into the old manifest. */
  inlineEntities: Record<string, unknown>[];
  inlineCharacters: Record<string, unknown>[];
  entries: unknown[];
  /** The old `source` label, used for entities that have none. */
  sourceLabel: string;
}

/** Reads a v0 `campaign-pack.json` (the old CampaignPackManifest) as a v1 manifest plus its inline data. */
export function convertLegacyManifest(raw: unknown, repo: { owner: string; repo: string }): LegacyConversion {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const content: string[] = [];
  const categoryHints: Record<string, ItemCategory> = {};
  const inlineEntities: Record<string, unknown>[] = [];
  const isSafeLegacyPath = (p: string): boolean =>
    Boolean(p) && !p.startsWith('/') && !/^[A-Za-z]:/.test(p) && !/(^|\/)\.\.(\/|$)/.test(p) && !/%2e%2e/i.test(p);
  for (const spec of Array.isArray(o.entities) ? o.entities : []) {
    if (typeof spec === 'string') {
      const p = normalizePackPath(spec);
      if (isSafeLegacyPath(p)) content.push(p);
    } else if (typeof spec === 'object' && spec !== null) {
      const s = spec as { path?: unknown; category?: unknown };
      if (typeof s.path === 'string') {
        const p = normalizePackPath(s.path);
        if (isSafeLegacyPath(p)) {
          content.push(p);
          if (typeof s.category === 'string') categoryHints[p] = s.category as ItemCategory;
        }
      } else {
        inlineEntities.push(spec as Record<string, unknown>);
      }
    }
  }
  const characters: string[] = [];
  const inlineCharacters: Record<string, unknown>[] = [];
  for (const spec of Array.isArray(o.characters) ? o.characters : []) {
    if (typeof spec === 'string') {
      const p = normalizePackPath(spec);
      if (isSafeLegacyPath(p)) characters.push(p);
    } else if (typeof spec === 'object' && spec !== null) inlineCharacters.push(spec as Record<string, unknown>);
  }
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : repo.repo;
  const id = isFree5eRepo(repo.owner, repo.repo) ? FREE5E_PACK_ID : slugifyPackText(repo.repo) || 'pack';
  const sourceLabel =
    typeof o.source === 'string' && o.source.trim() ? o.source.trim() : name || `${repo.owner}/${repo.repo}`;
  return {
    manifest: {
      format: PACK_FORMAT_V1,
      id,
      name,
      version: '0.0.0',
      ruleset: o.ruleset === '2014' || o.ruleset === '2024' ? o.ruleset : 'any',
      requires: [],
      content,
      characters,
    },
    categoryHints,
    inlineEntities,
    inlineCharacters,
    entries: Array.isArray(o.entries) ? o.entries : [],
    sourceLabel,
  };
}

export function isGlob(pattern: string): boolean {
  return /[*?]/.test(pattern);
}

function globToRegExp(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`);
}

/**
 * Expands paths / globs (`*` within a folder, `**` across folders) against the repo's file list.
 * Results keep pattern order, sorted within a pattern, no duplicates. A plain path is returned as is
 * (a missing file then fails when fetched, with a clear error).
 */
export function expandGlobs(patterns: readonly string[], repoFiles: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (p: string) => {
    if (!seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  };
  for (const raw of patterns) {
    const pattern = normalizePackPath(raw);
    if (!isGlob(pattern)) {
      push(pattern);
      continue;
    }
    const re = globToRegExp(pattern);
    repoFiles
      .filter((f) => re.test(f))
      .sort()
      .forEach(push);
  }
  return out;
}

/** `<packId>:<slug>` */
export function namespacedId(packId: string, slug: string): string {
  return `${packId}:${slug}`;
}

export interface PackIdentity {
  packId: string;
  packVersion: string;
  packRef?: string;
}

/**
 * Stamps provenance on every entity and gives the ones that had no id of their own a namespaced id
 * `<packId>:<slug>` (so two packs can both carry an "Alert"). Entities with an id keep it. Inside one
 * pack, a name clash gets the category (and then a counter) appended.
 */
export function assignPackIdentity(
  items: ReadonlyArray<{ entity: CompendiumEntity; hadId: boolean }>,
  identity: PackIdentity
): CompendiumEntity[] {
  const taken = new Set<string>();
  for (const it of items) if (it.hadId) taken.add(it.entity.id);
  return items.map(({ entity, hadId }) => {
    let id = entity.id;
    if (!hadId) {
      const slug = slugifyPackText(entity.name) || 'entry';
      id = namespacedId(identity.packId, slug);
      if (taken.has(id)) id = namespacedId(identity.packId, `${slug}-${entity.category}`);
      for (let n = 2; taken.has(id); n++) id = namespacedId(identity.packId, `${slug}-${entity.category}-${n}`);
      taken.add(id);
    }
    return {
      ...entity,
      id,
      packId: identity.packId,
      packVersion: identity.packVersion,
      ...(identity.packRef ? { packRef: identity.packRef } : {}),
    };
  });
}

export function guessCategoryFromPath(path: string): ItemCategory {
  const p = path.toLowerCase();
  if (/spell/.test(p)) return 'spell';
  if (/monster|creature|bestiary/.test(p)) return 'monster';
  if (/feat/.test(p)) return 'feat';
  if (/background/.test(p)) return 'background';
  if (/species|race/.test(p)) return 'species';
  if (/infusion/.test(p)) return 'infusion';
  if (/feature|class/.test(p)) return 'feature';
  if (/weapon/.test(p)) return 'weapon';
  if (/armor|armour/.test(p)) return 'armor';
  return 'gear';
}

/**
 * Built-in Free5e adapter: which files of a Free5e-shaped repo tree are content, and of what category.
 * (This is the tree walk that used to live inside fetchFree5eTreeFromGitHub.)
 */
export function free5eTargetsFromTree(paths: readonly string[]): Array<{ path: string; category: ItemCategory }> {
  const targets: Array<{ path: string; category: ItemCategory }> = [];
  for (const p of paths) {
    if (!p.endsWith('.md')) continue;
    // `_A.md`-style files are alphabetical index pages, not content
    if ((p.split('/').pop() ?? '').startsWith('_')) continue;
    if (
      p.startsWith('en-US/Characters_Codex/06_Spellcasting/Spell_Descriptions/') &&
      !p.endsWith('/Spell_Descriptions.md')
    ) {
      targets.push({ path: p, category: 'spell' });
    } else if (p.startsWith('en-US/Characters_Codex/03_Creating_a_Character/Feats/Feats/')) {
      targets.push({ path: p, category: 'feat' });
    } else if (p === 'en-US/Characters_Codex/03_Creating_a_Character/Equipment/Weapons_table.md') {
      targets.push({ path: p, category: 'weapon' });
    } else if (p === 'en-US/Characters_Codex/03_Creating_a_Character/Equipment/Armor_table.md') {
      targets.push({ path: p, category: 'armor' });
    } else if (
      p === 'en-US/Characters_Codex/03_Creating_a_Character/Equipment/Adventuring_Gear.md' ||
      p === 'en-US/Characters_Codex/03_Creating_a_Character/Equipment/Tools.md'
    ) {
      targets.push({ path: p, category: 'gear' });
    } else if (p.startsWith('en-US/Monstrous_Manuscript/02_Monsters_A-Z/Monsters/')) {
      targets.push({ path: p, category: 'monster' });
    }
  }
  return targets;
}

export interface PackEntityDiff {
  added: string[];
  changed: string[];
  removed: string[];
  unchanged: number;
}

function comparable(e: CompendiumEntity): string {
  const copy: Record<string, unknown> = { ...e };
  for (const k of ['packVersion', 'packRef', 'alsoIn', 'fixedBy', 'searchTokens']) delete copy[k];
  return stableStringify(copy);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** What updating a pack changes, by entity id; content is compared, not the version / commit stamps. */
export function diffPackEntities(
  previous: readonly CompendiumEntity[],
  next: readonly CompendiumEntity[]
): PackEntityDiff {
  const prev = new Map(previous.map((e) => [e.id, e]));
  const seen = new Set<string>();
  const added: string[] = [];
  const changed: string[] = [];
  let unchanged = 0;
  for (const e of next) {
    seen.add(e.id);
    const old = prev.get(e.id);
    if (!old) added.push(e.id);
    else if (comparable(old) !== comparable(e)) changed.push(e.id);
    else unchanged++;
  }
  const removed = previous.filter((e) => !seen.has(e.id)).map((e) => e.id);
  return { added, changed, removed, unchanged };
}

/** The key two entries share when they are "the same thing": category + name without case, spacing or punctuation. */
export function adoptionKey(e: Pick<CompendiumEntity, 'category' | 'name'>): string {
  return `${e.category}|${e.name.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
}

/**
 * Entries that an older repo sync left behind (`custom-*` ids, no pack provenance) and that the pack
 * being installed now carries again: matched by (category, normalized name). Returns old id -> new id.
 * Only entries whose source is one the pack uses (or the old default "Custom Repo") are considered, and
 * a name that is ambiguous on either side is skipped, so a hand-made entry is never swallowed by accident.
 */
export function planLegacyAdoption(
  existing: readonly CompendiumEntity[],
  incoming: readonly CompendiumEntity[],
  packSourceLabels: readonly string[]
): Map<string, string> {
  const labels = new Set([...packSourceLabels, ...incoming.map((e) => e.source), 'Custom Repo'].map((l) => l.toLowerCase()));
  const byKey = new Map<string, CompendiumEntity[]>();
  for (const e of incoming) (byKey.get(adoptionKey(e)) ?? byKey.set(adoptionKey(e), []).get(adoptionKey(e))!).push(e);
  const legacyByKey = new Map<string, CompendiumEntity[]>();
  for (const e of existing) {
    if (e.packId || !e.id.startsWith('custom-') || !labels.has(e.source.toLowerCase())) continue;
    (legacyByKey.get(adoptionKey(e)) ?? legacyByKey.set(adoptionKey(e), []).get(adoptionKey(e))!).push(e);
  }
  const existingIds = new Set(existing.map((e) => e.id));
  const plan = new Map<string, string>();
  for (const [key, olds] of legacyByKey) {
    const news = byKey.get(key);
    if (!news || news.length !== 1 || olds.length !== 1) continue;
    const [old] = olds;
    const [next] = news;
    if (!old || !next || old.id === next.id || existingIds.has(next.id)) continue;
    plan.set(old.id, next.id);
  }
  return plan;
}
