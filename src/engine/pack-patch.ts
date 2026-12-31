import type { CompendiumEntity } from '../types/compendium';
import type { ContentFixPatch } from '../types/content-fix';
import { isPatchablePath, type FixFile } from './content-fixes';
import { scoreEntity } from './content-quality';
import { analyzePackFiles } from './import-pipeline';
import { sanitizeEntity } from './import-normalize';
import { assignPackIdentity, parsePackManifest } from './pack-manifest';

/**
 * Writes small patches into a pack's JSON files (`content:patch`, `content:apply-fixes`). Pure: files in
 * `{ path: text }` form in, changed files out; the CLI does the disk work.
 *
 * Patch map: `{ "<entity id>": { "weight": 1, "monsterMeta.cr": "1/2", "activities.<id>.damageFormula": "1d8" } }`
 * plus `{ "spellLists": { "<class>": ["Spell name", ...] } }` for pack.json. An entry's id is the one `content:gaps`
 * prints (its own `id`, or `<packId>:<slug>` for entries without one).
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface PatchResult {
  applied: string[];
  rejected: Array<{ id: string; reason: string }>;
  /** Only the files whose text changed. */
  changedFiles: Record<string, string>;
  scoreBefore: number;
  scoreAfter: number;
  entityCount: number;
}

const ENTITY_HINTS = ['category', 'spellLevel', 'monsterMeta', 'activities', 'entries'];
const looksLikeEntity = (o: Obj): boolean => typeof o.name === 'string' && ENTITY_HINTS.some((k) => k in o);
const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

interface FileFormat {
  indent: string | number;
  eol: '\n' | '\r\n';
  finalNewline: boolean;
  bom: boolean;
}

/** How a JSON file was written, so a rewrite does not reformat it: indent (default 2 spaces), line ending, trailing newline. */
export function detectFormat(text: string): FileFormat {
  const bom = text.startsWith('﻿');
  const body = bom ? text.slice(1) : text;
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const m = /^[[{]\r?\n([ \t]+)\S/.exec(body);
  const indent = m ? (m[1]!.startsWith('\t') ? '\t' : m[1]!.length) : 2;
  return { indent, eol, finalNewline: body === '' ? true : /\n$/.test(body), bom };
}

export function serializeJson(value: unknown, fmt: FileFormat): string {
  let out = JSON.stringify(value, null, fmt.indent);
  if (fmt.eol === '\r\n') out = out.replace(/\n/g, '\r\n');
  return `${fmt.bom ? '﻿' : ''}${out}${fmt.finalNewline ? fmt.eol : ''}`;
}

/**
 * Adds a new top-level key at the end of a JSON object file by splicing text, so the rest of the file (for
 * example compact one-line arrays) is left exactly as it was. Null when the file is not a plain object.
 */
function appendTopLevelKey(text: string, key: string, value: unknown, fmt: FileFormat): string | null {
  const end = text.lastIndexOf('}');
  if (end < 0 || !/^\s*$/.test(text.slice(end + 1))) return null;
  const unit = typeof fmt.indent === 'number' ? ' '.repeat(fmt.indent) : fmt.indent;
  const before = text.slice(0, end).replace(/\s+$/, '');
  if (!before.endsWith('"') && !before.endsWith(']') && !before.endsWith('}') && !/[0-9el]$/.test(before)) return null;
  const body = JSON.stringify(value, null, fmt.indent).replace(/\n/g, '\n' + unit);
  const block = ',' + fmt.eol + unit + JSON.stringify(key) + ': ' + body.replace(/\n/g, fmt.eol) + fmt.eol + '}';
  return before + block + text.slice(end + 1);
}

interface Located {
  file: string;
  raw: Obj;
  entity: CompendiumEntity;
}

/** Walks a parsed JSON file for entity-shaped objects (same rule as the auto-fix). */
function rawEntities(parsed: unknown): Obj[] {
  const out: Obj[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (isObj(v)) {
      if (looksLikeEntity(v)) {
        out.push(v);
        return;
      }
      for (const child of Object.values(v)) if (typeof child === 'object' && child !== null) walk(child);
    }
  };
  walk(parsed);
  return out;
}

const parseText = (text: string): unknown => JSON.parse(text.replace(/^﻿/, ''));

function averageScore(entities: readonly CompendiumEntity[]): number {
  if (entities.length === 0) return 0;
  return Math.round((entities.reduce((s, e) => s + scoreEntity(e).score, 0) / entities.length) * 10) / 10;
}

/** The entries of a pack folder with the ids an install would give them (the ones `content:gaps` prints). */
export async function loadPackEntities(files: Readonly<Record<string, string>>, fallbackName = 'pack'): Promise<{ entities: CompendiumEntity[]; packId: string; items: Array<{ entity: CompendiumEntity; explicitId: boolean }> }> {
  const analysis = await analyzePackFiles(files, fallbackName);
  const items = analysis.result.items.map((i) => ({ entity: i.entity, explicitId: i.explicitId }));
  const entities = assignPackIdentity(
    items.map((i) => ({ entity: i.entity, hadId: i.explicitId })),
    { packId: analysis.packId, packVersion: '0' }
  ).map(({ packVersion: _v, ...rest }) => rest as CompendiumEntity);
  return { entities, packId: analysis.packId, items };
}

/** Sets `value` at a patch path on a raw JSON entity. Returns an error text, or null when it was set. */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function setRawPath(raw: Obj, path: string, value: unknown): string | null {
  const parts = path.split('.');
  if (parts.some((p) => UNSAFE_KEYS.has(p))) return `unsafe path "${path}"`;
  const unset = value === null;
  if (parts[0] === 'activities') {
    const acts = Array.isArray(raw.activities) ? raw.activities.filter(isObj) : [];
    const act = acts.find((a) => a.id === parts[1]) ?? acts.find((a) => typeof a.name === 'string' && a.name === parts[1]);
    if (!act) return `no activity "${parts[1]}"`;
    const subParts = parts.slice(2);
    if (subParts.length === 0) return `unsafe path "${path}"`;
    let cur: Obj = act;
    for (let i = 0; i < subParts.length - 1; i++) {
      const seg = subParts[i]!;
      const next = cur[seg];
      if (!isObj(next)) {
        if (unset) return null;
        cur[seg] = {};
      }
      cur = cur[seg] as Obj;
    }
    const leaf = subParts[subParts.length - 1]!;
    if (unset) delete cur[leaf];
    else cur[leaf] = structuredClone(value);
    return null;
  }
  if (parts[0] === 'monsterMeta') {
    if (!isObj(raw.monsterMeta)) {
      if (unset) return null;
      raw.monsterMeta = {};
    }
    const meta = raw.monsterMeta as Obj;
    if (unset) delete meta[parts[1]!];
    else meta[parts[1]!] = structuredClone(value);
    return null;
  }
  if (unset) delete raw[path];
  else raw[path] = structuredClone(value);
  return null;
}

function getPath(e: CompendiumEntity, path: string): unknown {
  const parts = path.split('.');
  if (parts[0] === 'activities') {
    const act =
      e.activities.find((a) => a.id === parts[1]) ??
      e.activities.find((a) => a.name === parts[1]);
    if (!act) return undefined;
    let cur: unknown = act;
    for (const seg of parts.slice(2)) {
      if (!isObj(cur)) return undefined;
      cur = cur[seg];
    }
    return cur;
  }
  if (parts[0] === 'monsterMeta') return (e.monsterMeta as unknown as Obj | undefined)?.[parts[1]!];
  return (e as unknown as Obj)[path];
}

/**
 * Applies a patch map to a pack's files. Each entry is checked: the paths must be patchable, the patched entry must
 * still pass the import clean-up, and a value the clean-up would drop is refused. Rejected entries change nothing.
 */
export async function patchPackFiles(
  files: Readonly<Record<string, string>>,
  patches: unknown,
  fallbackName = 'pack'
): Promise<PatchResult> {
  const rejected: PatchResult['rejected'] = [];
  const applied: string[] = [];
  const changedFiles: Record<string, string> = {};
  const loaded = await loadPackEntities(files, fallbackName);
  const scoreBefore = averageScore(loaded.entities);

  if (!isObj(patches)) {
    return { applied, rejected: [{ id: '(file)', reason: 'the patch file must be a JSON object: {"<entity id>": {"field": value}}' }], changedFiles, scoreBefore, scoreAfter: scoreBefore, entityCount: loaded.entities.length };
  }

  // find each entity's raw object: same file, same name, in order
  const parsed = new Map<string, unknown>();
  const located = new Map<string, Located>();
  const usedRaw = new Set<Obj>();
  const jsonFiles = Object.keys(files).filter((f) => f.toLowerCase().endsWith('.json') && f !== 'pack.json' && f !== 'campaign-pack.json' && !f.startsWith('characters/')).sort();
  const rawByFile = new Map<string, Obj[]>();
  for (const f of jsonFiles) {
    try {
      const p = parseText(files[f] ?? '');
      parsed.set(f, p);
      rawByFile.set(f, rawEntities(p));
    } catch {
      // unreadable files hold no entries we can patch
    }
  }
  for (const entity of loaded.entities) {
    const f = entity.packFile;
    const candidates = f ? rawByFile.get(f) : undefined;
    const raw = candidates?.find((r) => !usedRaw.has(r) && (r.id === entity.id || (typeof r.name === 'string' && oneLine(r.name) === entity.name)));
    if (f && raw) {
      usedRaw.add(raw);
      located.set(entity.id, { file: f, raw, entity });
    }
  }

  const dirty = new Set<string>();
  const spellLists = patches.spellLists;
  for (const [id, patch] of Object.entries(patches)) {
    if (id === 'spellLists') continue;
    const at = located.get(id);
    if (!at) {
      rejected.push({ id, reason: 'no entry with this id in a JSON file of the pack' });
      continue;
    }
    if (!isObj(patch) || Object.keys(patch).length === 0) {
      rejected.push({ id, reason: 'the patch must be a non-empty object' });
      continue;
    }
    const bad = Object.keys(patch).find((p) => !isPatchablePath(p));
    if (bad) {
      rejected.push({ id, reason: `"${bad}" cannot be patched` });
      continue;
    }
    const draft = structuredClone(at.raw) as Obj;
    let failure: string | null = null;
    for (const [path, value] of Object.entries(patch as ContentFixPatch)) {
      failure = setRawPath(draft, path, value);
      if (failure) {
        failure = `${path}: ${failure}`;
        break;
      }
    }
    if (!failure) {
      const checked = sanitizeEntity(draft, { fallbackCategory: at.entity.category, sourceLabel: at.entity.source });
      if (!checked.ok) failure = `the patched entry is rejected on import (${checked.reason})`;
      else {
        for (const [path, value] of Object.entries(patch as ContentFixPatch)) {
          if (value !== null && getPath(checked.entity, path) === undefined) {
            failure = `"${path}" would be dropped on import (value ${JSON.stringify(value).slice(0, 40)} is not valid there)`;
            break;
          }
        }
      }
    }
    if (failure) {
      rejected.push({ id, reason: failure });
      continue;
    }
    // commit: copy the draft over the raw object in place so the file keeps its structure
    for (const k of Object.keys(at.raw)) delete at.raw[k];
    Object.assign(at.raw, draft);
    dirty.add(at.file);
    applied.push(id);
  }

  for (const f of dirty) changedFiles[f] = serializeJson(parsed.get(f), detectFormat(files[f] ?? ''));

  if (spellLists !== undefined) {
    const manifestText = files['pack.json'];
    if (manifestText === undefined) rejected.push({ id: 'spellLists', reason: 'this pack has no pack.json to put them in' });
    else if (!isObj(spellLists)) rejected.push({ id: 'spellLists', reason: 'must be {"<class>": ["Spell", ...]}' });
    else {
      try {
        const manifest = parseText(manifestText) as Obj;
        const merged: Record<string, string[]> = isObj(manifest.spellLists) ? (structuredClone(manifest.spellLists) as Record<string, string[]>) : {};
        let added = 0;
        for (const [cls, names] of Object.entries(spellLists)) {
          const key = cls.trim().toLowerCase();
          if (!key || !Array.isArray(names) || names.some((n) => typeof n !== 'string')) {
            rejected.push({ id: `spellLists.${cls}`, reason: 'must be a list of spell names' });
            continue;
          }
          const list = merged[key] ?? [];
          const have = new Set(list.map((n) => n.toLowerCase()));
          for (const n of names as string[]) {
            const t = n.trim();
            if (t && !have.has(t.toLowerCase())) {
              list.push(t);
              have.add(t.toLowerCase());
              added++;
            }
          }
          merged[key] = list;
        }
        if (added > 0) {
          manifest.spellLists = merged;
          const check = parsePackManifest(manifest);
          if (!check.ok) rejected.push({ id: 'spellLists', reason: `pack.json would be invalid (${check.errors[0] ?? 'unknown'})` });
          else {
            const fmt = detectFormat(manifestText);
            const hadLists = isObj((parseText(manifestText) as Obj).spellLists);
            changedFiles['pack.json'] = (!hadLists && appendTopLevelKey(manifestText, 'spellLists', merged, fmt)) || serializeJson(manifest, fmt);
            applied.push(`spellLists (+${added} spells)`);
          }
        }
      } catch {
        rejected.push({ id: 'spellLists', reason: 'pack.json is not valid JSON' });
      }
    }
  }

  const after = Object.keys(changedFiles).length > 0 ? await loadPackEntities({ ...files, ...changedFiles }, fallbackName) : loaded;
  return { applied, rejected, changedFiles, scoreBefore, scoreAfter: averageScore(after.entities), entityCount: loaded.entities.length };
}

/**
 * `content:apply-fixes`: the approved fixes of an exported fixes file that belong to this pack, merged per entry
 * (oldest first) into a patch map, then applied like `content:patch`. Returns the result plus how many fixes were not used.
 */
export async function applyFixFileToPackFiles(
  files: Readonly<Record<string, string>>,
  fixFile: unknown,
  fallbackName = 'pack'
): Promise<PatchResult & { fixesUsed: number; notApproved: number; otherPack: number }> {
  const list = Array.isArray(fixFile) ? fixFile : (fixFile as Partial<FixFile> | null)?.fixes;
  const loaded = await loadPackEntities(files, fallbackName);
  const ids = new Set(loaded.entities.map((e) => e.id));
  const patches: Record<string, ContentFixPatch> = {};
  let fixesUsed = 0;
  let notApproved = 0;
  let otherPack = 0;
  const approved = (Array.isArray(list) ? list : [])
    .filter((f): f is { entityId: string; patch: ContentFixPatch; status?: string; createdAt?: string } => isObj(f) && typeof f.entityId === 'string' && isObj(f.patch))
    .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
  for (const f of approved) {
    if (f.status !== 'approved') {
      notApproved++;
      continue;
    }
    if (!ids.has(f.entityId)) {
      otherPack++;
      continue;
    }
    patches[f.entityId] = { ...(patches[f.entityId] ?? {}), ...f.patch };
    fixesUsed++;
  }
  const result = await patchPackFiles(files, patches, fallbackName);
  return { ...result, fixesUsed, notApproved, otherPack };
}
