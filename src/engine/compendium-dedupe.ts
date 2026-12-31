import type { CompendiumEntity } from '../types/compendium';
import { isVariantRelation } from './magic-variants';

/**
 * Where an entry comes from, for the source-priority order. "mine" is everything that is not SRD or
 * Free5e: homebrew, imported files, repo syncs, custom packs.
 */
export type SourceTier = 'mine' | 'srd2024' | 'srd2014' | 'free5e';

export const DEFAULT_SOURCE_PRIORITY: readonly SourceTier[] = ['mine', 'srd2024', 'srd2014', 'free5e'];

export const SOURCE_TIER_LABELS: Record<SourceTier, string> = {
  mine: 'Mine (homebrew / imported / custom)',
  srd2024: 'SRD 5.2 (2024)',
  srd2014: 'SRD 5.1 (2014)',
  free5e: 'Free5e',
};

/** Accepts anything (e.g. parsed localStorage) and returns a complete, valid priority list. */
export function sanitizeSourcePriority(raw: unknown): SourceTier[] {
  const out: SourceTier[] = [];
  if (Array.isArray(raw)) {
    for (const v of raw) {
      if (DEFAULT_SOURCE_PRIORITY.includes(v as SourceTier) && !out.includes(v as SourceTier)) out.push(v as SourceTier);
    }
  }
  for (const t of DEFAULT_SOURCE_PRIORITY) if (!out.includes(t)) out.push(t);
  return out;
}

/** Lower-cases, strips diacritics, punctuation and spaces, so "Cure  Wounds" == "cure-wounds" == "Cüre Wounds". */
export function normalizeEntityName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * One entry per name for a pick list that shows several rulesets at once: the 2014 and 2024 copies of a spell or
 * feat have the same name and do not fold (folding is per ruleset), so the list would show the name twice. The
 * copy in `preferred` (the sheet's ruleset) wins, then a homebrew one, then the first seen. Order is kept.
 */
export function onePerName<T extends { name: string; ruleset: string }>(entries: readonly T[], preferred: string): T[] {
  const rank = (e: T): number => (e.ruleset === preferred ? 0 : e.ruleset === 'homebrew' ? 1 : 2);
  const best = new Map<string, T>();
  for (const e of entries) {
    const key = normalizeEntityName(e.name);
    const have = best.get(key);
    if (!have || rank(e) < rank(have)) best.set(key, e);
  }
  const keep = new Set(best.values());
  return entries.filter((e) => keep.has(e));
}

export function sourceTierOf(e: CompendiumEntity): SourceTier {
  // provenance first: the Free5e pack is the Free5e tier, any other installed pack is "mine"
  if (e.packId) return e.packId === 'free5e' ? 'free5e' : 'mine';
  // old data without provenance: fall back to the source / id strings
  if (/^free5e/i.test(e.id) || /free5e/i.test(e.source)) return 'free5e';
  // "Hand-made (not SRD)": the app's own built-in entries rank with the SRD, never as the user's own content
  const isSrdSource = /^SRD/i.test(e.source) || /^Hand-made/i.test(e.source) || /^PHB \/ SRD/i.test(e.source) || /^srd/i.test(e.id);
  if (isSrdSource) {
    if (/5\.2|2024/.test(e.source) || /^srd24/i.test(e.id) || e.ruleset === '2024') return 'srd2024';
    return 'srd2014';
  }
  return 'mine';
}

/** Rough "how much data does this entry carry" score, used to pick between two copies of the same tier. */
function richness(e: CompendiumEntity): number {
  return (
    (e.monsterMeta ? 5 : 0) +
    e.activities.length * 3 +
    // a monster whose actions come with their text: conditions, ranges and limits are read from it
    (e.category === 'monster' ? e.activities.filter((a) => a.description).length * 3 : 0) +
    e.entries.length +
    (e.classes?.length ? 2 : 0) +
    (e.components ? 1 : 0) +
    (e.imageUrl ? 1 : 0)
  );
}

const ARMOR_SUFFIX_ALIASES = new Set([
  'padded',
  'leather',
  'studdedleather',
  'hide',
  'halfplate',
  'splint',
  'plate',
]);

export function exactKey(e: CompendiumEntity): string {
  const baseName = (e as CompendiumEntity & { originalName?: string }).originalName ?? e.name;
  let norm = normalizeEntityName(baseName);
  if (e.category === 'armor' && norm.endsWith('armor')) {
    const stem = norm.slice(0, -5);
    if (ARMOR_SUFFIX_ALIASES.has(stem)) norm = stem;
  }
  return `${norm}|${e.category}|${e.ruleset}`;
}

/** True when `a` should be shown instead of `b`. */
function outranks(a: CompendiumEntity, b: CompendiumEntity, priority: readonly SourceTier[]): boolean {
  const pa = priority.indexOf(sourceTierOf(a));
  const pb = priority.indexOf(sourceTierOf(b));
  if (pa !== pb) return pa < pb;
  const diff = richness(a) - richness(b);
  if (diff !== 0) return diff > 0;
  // equally rich: the order of the list must not decide
  const described = (e: CompendiumEntity) => (e.category === 'monster' ? e.activities.filter((x) => x.description).length : 0);
  return described(a) !== described(b) ? described(a) > described(b) : a.id < b.id;
}

/** Fills fields the winner lacks from the other copies. Never overwrites what the winner has. */
export function mergeEntities(winner: CompendiumEntity, others: readonly CompendiumEntity[]): CompendiumEntity {
  const out: CompendiumEntity = { ...winner };
  const donors = others.filter((o) => o !== winner);
  const fillable = ['imageUrl', 'castingTime', 'range', 'components', 'duration', 'spellLevel', 'monsterMeta', 'weight', 'weaponMastery', 'weapon', 'acFormula', 'rider'] as const;
  for (const d of donors) {
    if (d.classes?.length) {
      if (!out.classes?.length) {
        out.classes = [...d.classes];
      } else {
        const seen = new Set(out.classes.map((c) => c.trim().toLowerCase()));
        const merged = [...out.classes];
        for (const c of d.classes) {
          const key = c.trim().toLowerCase();
          if (key && !seen.has(key)) {
            seen.add(key);
            merged.push(c);
          }
        }
        out.classes = merged;
      }
    }
    if (!out.entries.length && d.entries.length) out.entries = [...d.entries];
    if (!out.activities.length && d.activities.length) out.activities = structuredClone(d.activities);
    if (!out.modifiers?.length && d.modifiers?.length) out.modifiers = structuredClone(d.modifiers);
    for (const k of fillable) {
      if (out[k] === undefined && d[k] !== undefined) {
        const val = d[k];
        (out as unknown as Record<string, unknown>)[k] = typeof val === 'object' && val !== null ? structuredClone(val) : val;
      }
    }
  }
  return out;
}

export interface ExactDuplicateGroup {
  key: string;
  winner: CompendiumEntity;
  folded: CompendiumEntity[];
}

/** Groups entries that share normalized name + category + ruleset; groups of one are left out. */
export function groupExactDuplicates(
  entities: readonly CompendiumEntity[],
  priority: readonly SourceTier[] = DEFAULT_SOURCE_PRIORITY
): ExactDuplicateGroup[] {
  const byKey = new Map<string, CompendiumEntity[]>();
  for (const e of entities) {
    const k = exactKey(e);
    const list = byKey.get(k);
    if (list) list.push(e);
    else byKey.set(k, [e]);
  }
  const out: ExactDuplicateGroup[] = [];
  for (const [key, list] of byKey) {
    if (list.length < 2) continue;
    let winner = list[0]!;
    for (const e of list) if (outranks(e, winner, priority)) winner = e;
    out.push({ key, winner, folded: list.filter((e) => e !== winner) });
  }
  return out;
}

/**
 * Collapses exact duplicates for list building (search, Add Spell/Gear, Level-Up, Encounter Builder).
 * Two entries are exact duplicates when they share normalized name + category + ruleset. The copy
 * from the highest-priority source is shown (richer data breaks ties); the others are folded into
 * it: it gets `alsoIn` (their sources) and any field it lacks (class lists, description, image...)
 * from them. Nothing is deleted; input order is kept.
 */
export function dedupeCompendium(
  entities: readonly CompendiumEntity[],
  priority: readonly SourceTier[] = DEFAULT_SOURCE_PRIORITY
): CompendiumEntity[] {
  const groups = new Map(groupExactDuplicates(entities, priority).map((g) => [g.key, g]));
  if (groups.size === 0) return [...entities];
  const out: CompendiumEntity[] = [];
  const emitted = new Set<string>();
  for (const e of entities) {
    const key = exactKey(e);
    const g = groups.get(key);
    if (!g) {
      out.push(e);
      continue;
    }
    if (g.winner !== e || emitted.has(key)) continue;
    emitted.add(key);
    const merged = mergeEntities(g.winner, g.folded);
    const also = [...new Set(g.folded.map((f) => f.source).filter((s) => s !== g.winner.source))];
    out.push(also.length > 0 ? { ...merged, alsoIn: also } : merged);
  }
  return out;
}

// ---------------------------------------------------------------- near duplicates

const POSSESSIVE_PREFIX = /^[\p{L}][\p{L}\p{N}-]*['’]s\s+/u;
const GENERIC_ITEM_NOUNS = new Set([
  'pack',
  'tools',
  'supplies',
  'kit',
  'set',
  'bag',
  'box',
  'case',
  'book',
  'deck',
  'gear',
  'flask',
  'vial',
  'potion',
  'scroll',
  'ring',
  'rod',
  'staff',
  'wand',
  'amulet',
  'belt',
  'boots',
  'cloak',
  'gloves',
  'helm',
  'robe',
  'stone',
  'sword',
  'axe',
  'bow',
  'dagger',
  'shield',
  'armor',
]);

/** Name without a leading possessive ("Melf's Acid Arrow" -> "Acid Arrow") and without a trailing "(...)" note. */
export function stripPossessiveAndNotes(name: string): string {
  const base = name.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const stripped = base.replace(POSSESSIVE_PREFIX, '');
  if (stripped.length < 3) return base;
  // Keep possessive when removing it leaves only a generic noun ("Carpenter's Tools", "Explorer's Pack").
  if (GENERIC_ITEM_NOUNS.has(normalizeEntityName(stripped))) return base;
  return stripped;
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** 0..1 similarity: the larger of token Jaccard and character-bigram Dice on the normalized names. */
export function nameSimilarity(a: string, b: string): number {
  const na = normalizeEntityName(a);
  const nb = normalizeEntityName(b);
  if (na === nb) return 1;
  if (na.length < 2 || nb.length < 2) return 0;
  const tok = (s: string) =>
    new Set(
      s
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean)
    );
  const ta = tok(a);
  const tb = tok(b);
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  const jaccard = inter / (ta.size + tb.size - inter || 1);
  const ba = bigrams(na);
  const bb = bigrams(nb);
  let common = 0;
  for (const [g, n] of ba) common += Math.min(n, bb.get(g) ?? 0);
  const dice = (2 * common) / (na.length - 1 + (nb.length - 1));
  return Math.max(jaccard, dice);
}

export const NEAR_DUPLICATE_THRESHOLD = 0.9;

function crValue(e: CompendiumEntity): number | undefined {
  const cr = e.monsterMeta?.cr;
  if (cr === undefined || cr === null || cr === '') return undefined;
  const s = String(cr).trim();
  const frac = /^(\d+)\s*\/\s*(\d+)$/.exec(s);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function sameRulesetFamily(a: CompendiumEntity, b: CompendiumEntity): boolean {
  return a.ruleset === b.ruleset || a.ruleset === 'homebrew' || b.ruleset === 'homebrew';
}

const NEGATION_PREFIXES = ['in', 'im', 'un', 'dis', 'non'] as const;

function hasNegationContrast(a: string, b: string): boolean {
  const words = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  const wa = words(a);
  const wb = words(b);
  if (wa.length !== wb.length) return false;
  let contrasted = false;
  for (let i = 0; i < wa.length; i++) {
    const x = wa[i]!;
    const y = wb[i]!;
    if (x === y) continue;
    const isNegPair =
      NEGATION_PREFIXES.some((p) => (x === `${p}${y}` && y.length >= 4) || (y === `${p}${x}` && x.length >= 4));
    if (!isNegPair) return false;
    contrasted = true;
  }
  return contrasted;
}

/**
 * True when two entries are possible duplicates without being exact ones: same category, names equal
 * after stripping a possessive prefix / trailing note, or similar by >= 0.90, and the same spell
 * level / monster CR whenever both entries state one.
 */
const CONTRAST_WORD_GROUPS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['air', 'earth', 'fire', 'water']),
  new Set(['black', 'blue', 'brass', 'bronze', 'copper', 'gold', 'green', 'red', 'silver', 'white']),
  new Set(['lesser', 'greater']),
  new Set(['minor', 'major']),
  new Set(['good', 'evil', 'lawful', 'chaotic']),
  new Set(['light', 'dark']),
  new Set(['hot', 'cold', 'frost', 'flame']),
];

function hasWordGroupContrast(a: string, b: string): boolean {
  const words = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  const wa = words(a);
  const wb = words(b);
  if (wa.length !== wb.length) return false;
  let contrasted = false;
  for (let i = 0; i < wa.length; i++) {
    const x = wa[i]!;
    const y = wb[i]!;
    if (x === y) continue;
    const sameGroup = CONTRAST_WORD_GROUPS.some((g) => g.has(x) && g.has(y));
    if (!sameGroup) return false;
    contrasted = true;
  }
  return contrasted;
}

export function areNearDuplicates(a: CompendiumEntity, b: CompendiumEntity): boolean {
  if (a === b || a.category !== b.category || !sameRulesetFamily(a, b)) return false;
  if (a.ruleset === b.ruleset && normalizeEntityName(a.name) === normalizeEntityName(b.name)) return false;
  // "+1 Longsword" / "Longsword +1" / "Longsword, +1" are variants of Longsword, not duplicates of it.
  if (isVariantRelation(a.name, b.name)) return false;
  if (a.spellLevel !== undefined && b.spellLevel !== undefined && a.spellLevel !== b.spellLevel) return false;
  const ca = crValue(a);
  const cb = crValue(b);
  if (ca !== undefined && cb !== undefined && ca !== cb) return false;
  // Monsters with materially different AC or HP are distinct creatures, not duplicates.
  if (a.monsterMeta && b.monsterMeta) {
    if (Math.abs(a.monsterMeta.ac - b.monsterMeta.ac) > 2) return false;
    const maxHp = Math.max(a.monsterMeta.hp, b.monsterMeta.hp);
    if (maxHp > 0 && Math.abs(a.monsterMeta.hp - b.monsterMeta.hp) / maxHp > 0.25) return false;
  }
  const sa = stripPossessiveAndNotes(a.name);
  const sb = stripPossessiveAndNotes(b.name);
  // Antonym or elemental/color pairs ("Armor of Invulnerability" vs "Armor of Vulnerability",
  // "Air Elemental" vs "Fire Elemental") are never duplicates.
  if (hasNegationContrast(sa, sb) || hasWordGroupContrast(sa, sb)) return false;
  if (normalizeEntityName(sa) === normalizeEntityName(sb)) return true;
  return nameSimilarity(sa, sb) >= NEAR_DUPLICATE_THRESHOLD;
}

export interface NearDuplicateGroup {
  /** Stable id: the member ids, sorted. Decisions are stored against it. */
  id: string;
  category: CompendiumEntity['category'];
  /** Highest priority first. */
  members: CompendiumEntity[];
}

export function nearGroupId(memberIds: readonly string[]): string {
  return [...memberIds].sort().join('|');
}

/**
 * Finds groups of possible duplicates. Exact duplicates are collapsed first (only each group's
 * winner takes part), so these are the cases dedupeCompendium cannot decide. Never hides anything.
 */
export function findNearDuplicates(
  entities: readonly CompendiumEntity[],
  priority: readonly SourceTier[] = DEFAULT_SOURCE_PRIORITY
): NearDuplicateGroup[] {
  const pool = dedupeCompendium(entities, priority);
  const byCat = new Map<string, CompendiumEntity[]>();
  for (const e of pool) {
    const list = byCat.get(e.category);
    if (list) list.push(e);
    else byCat.set(e.category, [e]);
  }
  const groups: NearDuplicateGroup[] = [];
  for (const [category, list] of byCat) {
    const n = list.length;
    const parent = list.map((_, i) => i);
    const find = (i: number): number => {
      let r = i;
      while (parent[r] !== r) r = parent[r]!;
      while (parent[i] !== r) {
        const next = parent[i]!;
        parent[i] = r;
        i = next;
      }
      return r;
    };
    const concreteRuleset = list.map((e) => (e.ruleset === '2014' || e.ruleset === '2024' ? e.ruleset : null));
    const rootRuleset: Array<'2014' | '2024' | null> = [...concreteRuleset];
    const union = (a: number, b: number): void => {
      const ra = find(a);
      const rb = find(b);
      if (ra === rb) return;
      const ca = rootRuleset[ra];
      const cb = rootRuleset[rb];
      // Never chain concrete 2014 and 2024 entries into one group via a homebrew bridge.
      if (ca && cb && ca !== cb) return;
      parent[ra] = rb;
      rootRuleset[rb] = ca ?? cb ?? null;
    };
    // Cheap pre-filter: a similarity >= 0.85 needs comparable name lengths, and possessive-stripped
    // names are compared through the same helper, so sort by stripped length to prune.
    const keyLen = list.map((e) => normalizeEntityName(stripPossessiveAndNotes(e.name)).length);
    const order = list.map((_, i) => i).sort((x, y) => keyLen[x]! - keyLen[y]!);
    for (let oi = 0; oi < n; oi++) {
      const i = order[oi]!;
      for (let oj = oi + 1; oj < n; oj++) {
        const j = order[oj]!;
        if (keyLen[j]! > keyLen[i]! * 1.4 + 2) break;
        if (find(i) === find(j)) continue;
        if (areNearDuplicates(list[i]!, list[j]!)) union(i, j);
      }
    }
    const buckets = new Map<number, CompendiumEntity[]>();
    list.forEach((e, i) => {
      const r = find(i);
      const b = buckets.get(r);
      if (b) b.push(e);
      else buckets.set(r, [e]);
    });
    for (const members of buckets.values()) {
      if (members.length < 2) continue;
      const sorted = [...members].sort((a, b) =>
        outranks(a, b, priority) ? -1 : outranks(b, a, priority) ? 1 : 0
      );
      groups.push({ id: nearGroupId(sorted.map((m) => m.id)), category: category as CompendiumEntity['category'], members: sorted });
    }
  }
  return groups.sort((a, b) => a.members[0]!.name.localeCompare(b.members[0]!.name));
}

// ---------------------------------------------------------------- review decisions

export type DuplicateAction = 'keep-one' | 'keep-both' | 'merge';

export interface DuplicateDecision {
  /** NearDuplicateGroup.id */
  id: string;
  memberIds: string[];
  action: DuplicateAction;
  /** The entry that stays (keep-one / merge). */
  keepId?: string;
  decidedAt: string;
  /** A member's pack was uninstalled: the decision is kept (for a reinstall) but does nothing meanwhile. */
  orphaned?: boolean;
}

/** Applies review decisions to a (already exact-deduped) list: hides the non-kept members, merges fields. */
export function applyDuplicateDecisions(
  entities: readonly CompendiumEntity[],
  decisions: readonly DuplicateDecision[]
): CompendiumEntity[] {
  if (decisions.length === 0) return [...entities];
  const hide = new Set<string>();
  const replace = new Map<string, CompendiumEntity>();
  const byId = new Map(entities.map((e) => [e.id, e]));
  for (const d of decisions) {
    if (d.action === 'keep-both' || !d.keepId) continue;
    const rawKeep = byId.get(d.keepId);
    const keep = rawKeep ? (replace.get(rawKeep.id) ?? rawKeep) : undefined;
    const others = d.memberIds.filter((m) => m !== d.keepId).map((m) => byId.get(m)).filter((o): o is CompendiumEntity => !!o);
    if (!keep || others.length === 0) continue;
    for (const o of others) hide.add(o.id);
    const base = d.action === 'merge' ? mergeEntities(keep, others) : keep;
    const also = [...new Set([...(keep.alsoIn ?? []), ...others.map((o) => o.source)].filter((s) => s !== keep.source))];
    replace.set(keep.id, also.length > 0 ? { ...base, alsoIn: also } : base);
  }
  return entities.filter((e) => !hide.has(e.id)).map((e) => replace.get(e.id) ?? e);
}
