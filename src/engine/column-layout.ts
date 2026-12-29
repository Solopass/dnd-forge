import type {
  BlockSize,
  CenterSectionEntry,
  CenterSectionId,
  ColumnLayoutConfig,
  ColumnLayoutKind,
  ColumnSide,
  HeroItemId,
  PassivesStripMode,
  RailMode,
  SheetBlockEntry,
  SheetBlockId,
  StripMode,
  TickerFeedId,
  TickerSpeed,
} from '../types/column-layout';

/** Pure helpers for the Classic / Unified column layout: defaults, move, hide, resize, and one cleaner for unknown input. */

export const BLOCK_IDS: readonly SheetBlockId[] = ['hp', 'abilities', 'resources', 'skills'];
export const BLOCK_SIZES: readonly BlockSize[] = ['small', 'normal', 'large'];
export const STRIP_MODES: readonly StripMode[] = ['slim', 'big', 'hidden'];
export const RAIL_MODES: readonly RailMode[] = ['full', 'icons'];
export const PASSIVES_STRIP_MODES: readonly PassivesStripMode[] = ['ticker', 'bar', 'compact', 'off'];
export const PASSIVES_STRIP_LABELS: Record<PassivesStripMode, string> = {
  ticker: 'Ticker',
  bar: 'Bar',
  compact: 'Compact',
  off: 'Off',
};
export const TICKER_SPEEDS: readonly TickerSpeed[] = ['slow', 'normal', 'fast'];
export const TICKER_SPEED_LABELS: Record<TickerSpeed, string> = {
  slow: 'Slow',
  normal: 'Normal',
  fast: 'Fast',
};
export const TICKER_FEED_IDS: readonly TickerFeedId[] = [
  'passives',
  'skills',
  'defense',
  'conditions',
  'combat',
  'resources',
  'spellSlots',
  'attunement',
  'currency',
  'xp',
  'senses',
  'latestRoll',
  'hp',
  'inspiration',
];
export const TICKER_FEED_LABELS: Record<TickerFeedId, string> = {
  passives: 'Passives',
  skills: 'Skills',
  defense: 'AC/Init/Spd',
  conditions: 'Status',
  combat: 'Combat',
  resources: 'Pools',
  spellSlots: 'Spell Slots',
  attunement: 'Attuned',
  currency: 'Gold',
  xp: 'XP',
  senses: 'Speeds',
  latestRoll: 'Latest',
  hp: 'HP',
  inspiration: 'Inspiration',
};
export const DEFAULT_TICKER_FEEDS: readonly TickerFeedId[] = ['passives', 'skills'];

export const HERO_ITEM_IDS: readonly HeroItemId[] = [
  'hp',
  'ac',
  'prof',
  'speed',
  'passive',
  'inspiration',
  'conditions',
  'concentration',
  'exhaustion',
  'xp',
  'currency',
  'builder',
  'attunement',
  'combatRail',
];

export const HERO_ITEM_LABELS: Record<HeroItemId, string> = {
  hp: 'HP',
  ac: 'AC',
  prof: 'Proficiency',
  speed: 'Speed',
  passive: 'Passive Perception',
  inspiration: 'Inspiration',
  conditions: 'Conditions',
  concentration: 'Concentration',
  exhaustion: 'Exhaustion',
  xp: 'XP',
  currency: 'Gold',
  builder: 'Build / Stats',
  attunement: 'Attuned',
  combatRail: 'Combat Rail',
};

export const DEFAULT_HERO_ITEMS: readonly HeroItemId[] = [
  'hp',
  'passive',
  'inspiration',
  'concentration',
  'conditions',
  'builder',
  'attunement',
  'combatRail',
];

export const BLOCK_LABELS: Record<SheetBlockId, string> = {
  hp: 'Health, rests & conditions',
  abilities: 'Abilities',
  resources: 'Resources & slots',
  skills: 'Skills',
};

export const CENTER_LABELS: Record<CenterSectionId, string> = {
  actions: 'Actions',
  spells: 'Spells',
  inventory: 'Inventory',
  features: 'Features & Notes',
  description: 'Description',
  companions: 'Companions',
};

export const CENTER_IDS: Record<ColumnLayoutKind, readonly CenterSectionId[]> = {
  classic: ['actions', 'spells', 'inventory', 'features', 'description', 'companions'],
  unified: ['actions', 'companions', 'description'],
};

export const LEFT_WIDTH_RANGE = { min: 240, max: 560 } as const;
export const RIGHT_WIDTH_RANGE = { min: 260, max: 620 } as const;

export function widthRange(side: ColumnSide) {
  return side === 'left' ? LEFT_WIDTH_RANGE : RIGHT_WIDTH_RANGE;
}

export function clampWidth(side: ColumnSide, value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const { min, max } = widthRange(side);
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function normalizeHeroItems(input: unknown): HeroItemId[] {
  if (!Array.isArray(input)) return [...DEFAULT_HERO_ITEMS];
  const seen = new Set<HeroItemId>();
  const out: HeroItemId[] = [];
  for (const raw of input.slice(0, 40)) {
    if (typeof raw !== 'string') continue;
    if ((HERO_ITEM_IDS as readonly string[]).includes(raw) && !seen.has(raw as HeroItemId)) {
      seen.add(raw as HeroItemId);
      out.push(raw as HeroItemId);
    }
  }
  return out;
}

export function getHeroItems(cfg: ColumnLayoutConfig): HeroItemId[] {
  return cfg.heroItems ? normalizeHeroItems(cfg.heroItems) : [...DEFAULT_HERO_ITEMS];
}

export function setHeroItems(cfg: ColumnLayoutConfig, items: HeroItemId[]): ColumnLayoutConfig {
  return { ...cfg, heroItems: normalizeHeroItems(items) };
}

export function toggleHeroItem(cfg: ColumnLayoutConfig, id: HeroItemId): ColumnLayoutConfig {
  const current = getHeroItems(cfg);
  const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
  return { ...cfg, heroItems: next };
}

export function moveHeroItem(cfg: ColumnLayoutConfig, id: HeroItemId, dir: -1 | 1): ColumnLayoutConfig {
  const current = getHeroItems(cfg);
  const idx = current.indexOf(id);
  const j = idx + dir;
  if (idx < 0 || j < 0 || j >= current.length) return cfg;
  const next = current.slice();
  const tmp = next[idx]!;
  next[idx] = next[j]!;
  next[j] = tmp;
  return { ...cfg, heroItems: next };
}

export function normalizeTickerFeeds(input: unknown): TickerFeedId[] {
  if (!Array.isArray(input)) return [...DEFAULT_TICKER_FEEDS];
  const seen = new Set<TickerFeedId>();
  const out: TickerFeedId[] = [];
  for (const raw of input.slice(0, 20)) {
    if (typeof raw !== 'string') continue;
    if ((TICKER_FEED_IDS as readonly string[]).includes(raw) && !seen.has(raw as TickerFeedId)) {
      seen.add(raw as TickerFeedId);
      out.push(raw as TickerFeedId);
    }
  }
  return out.length > 0 ? out : [...DEFAULT_TICKER_FEEDS];
}

export function getPassivesBar(cfg: ColumnLayoutConfig): PassivesStripMode {
  return oneOf(PASSIVES_STRIP_MODES, cfg.passivesBar, 'ticker');
}

export function setPassivesBar(cfg: ColumnLayoutConfig, mode: PassivesStripMode): ColumnLayoutConfig {
  return { ...cfg, passivesBar: oneOf(PASSIVES_STRIP_MODES, mode, 'ticker') };
}

export function getTickerFeeds(cfg: ColumnLayoutConfig): TickerFeedId[] {
  return cfg.tickerFeeds ? normalizeTickerFeeds(cfg.tickerFeeds) : [...DEFAULT_TICKER_FEEDS];
}

export function toggleTickerFeed(cfg: ColumnLayoutConfig, feed: TickerFeedId): ColumnLayoutConfig {
  const current = getTickerFeeds(cfg);
  if (current.includes(feed)) {
    // Keep at least one feed enabled so the ticker never goes completely blank.
    if (current.length <= 1) return cfg;
    return { ...cfg, tickerFeeds: current.filter((f) => f !== feed) };
  }
  return { ...cfg, tickerFeeds: [...current, feed] };
}

/** Move an enabled ticker feed one slot earlier (-1) or later (+1). */
export function moveTickerFeed(
  cfg: ColumnLayoutConfig,
  feed: TickerFeedId,
  direction: -1 | 1
): ColumnLayoutConfig {
  const current = [...getTickerFeeds(cfg)];
  const idx = current.indexOf(feed);
  if (idx < 0) return cfg;
  const target = idx + direction;
  if (target < 0 || target >= current.length) return cfg;
  [current[idx], current[target]] = [current[target]!, current[idx]!];
  return { ...cfg, tickerFeeds: current };
}

export function getTickerSpeed(cfg: ColumnLayoutConfig): TickerSpeed {
  return oneOf(TICKER_SPEEDS, cfg.tickerSpeed, 'normal');
}

export function setTickerSpeed(cfg: ColumnLayoutConfig, speed: TickerSpeed): ColumnLayoutConfig {
  return { ...cfg, tickerSpeed: oneOf(TICKER_SPEEDS, speed, 'normal') };
}

export function defaultColumnLayout(kind: ColumnLayoutKind): ColumnLayoutConfig {
  return {
    v: 1,
    leftWidth: null,
    rightWidth: null,
    blocks: BLOCK_IDS.map((id) => ({ id, side: 'left', hidden: false, size: 'normal' })),
    center: CENTER_IDS[kind].map((id) => ({ id, hidden: false, size: 'normal' })),
    strip: 'slim',
    ...(kind === 'classic'
      ? {
          heroItems: [...DEFAULT_HERO_ITEMS],
          passivesBar: 'ticker' as PassivesStripMode,
          tickerFeeds: [...DEFAULT_TICKER_FEEDS],
          tickerSpeed: 'normal' as TickerSpeed,
        }
      : {}),
    rail: 'full',
  };
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function oneOf<T extends string>(list: readonly T[], value: unknown, fallback: T): T {
  return typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Known ids only (first mention wins), clamped numbers, missing entries added at the end. Never throws. */
export function normalizeColumnLayout(kind: ColumnLayoutKind, input: unknown): ColumnLayoutConfig {
  const base = defaultColumnLayout(kind);
  if (!isRecord(input)) return base;

  const blocks: SheetBlockEntry[] = [];
  const seenBlocks = new Set<string>();
  if (Array.isArray(input.blocks)) {
    for (const raw of input.blocks.slice(0, 40)) {
      if (!isRecord(raw)) continue;
      const id = oneOf(BLOCK_IDS, raw.id, 'hp' as SheetBlockId);
      if (typeof raw.id !== 'string' || raw.id !== id || seenBlocks.has(id)) continue;
      seenBlocks.add(id);
      blocks.push({ id, side: oneOf(['left', 'right'] as const, raw.side, 'left'), hidden: raw.hidden === true, size: oneOf(BLOCK_SIZES, raw.size, 'normal') });
    }
  }
  for (const b of base.blocks) if (!seenBlocks.has(b.id)) blocks.push(b);

  const centerIds = CENTER_IDS[kind];
  const center: CenterSectionEntry[] = [];
  const seenCenter = new Set<string>();
  if (Array.isArray(input.center)) {
    for (const raw of input.center.slice(0, 40)) {
      if (!isRecord(raw) || typeof raw.id !== 'string') continue;
      if (!(centerIds as readonly string[]).includes(raw.id) || seenCenter.has(raw.id)) continue;
      seenCenter.add(raw.id);
      center.push({ id: raw.id as CenterSectionId, hidden: raw.hidden === true, size: oneOf(BLOCK_SIZES, raw.size, 'normal') });
    }
  }
  for (const c of base.center) if (!seenCenter.has(c.id)) center.push(c);

  const cfg: ColumnLayoutConfig = {
    v: 1,
    leftWidth: clampWidth('left', input.leftWidth),
    rightWidth: clampWidth('right', input.rightWidth),
    blocks,
    center,
    strip: kind === 'classic' ? oneOf(STRIP_MODES, input.strip, 'slim') : 'slim',
    ...(kind === 'classic'
      ? {
          heroItems: normalizeHeroItems(input.heroItems),
          passivesBar: oneOf(PASSIVES_STRIP_MODES, input.passivesBar, 'ticker'),
          tickerFeeds: normalizeTickerFeeds(input.tickerFeeds),
          tickerSpeed: oneOf(TICKER_SPEEDS, input.tickerSpeed, 'normal'),
        }
      : {}),
    rail: kind === 'unified' ? oneOf(RAIL_MODES, input.rail, 'full') : 'full',
  };
  return ensureVisible(kind, cfg);
}

/** At least one sheet block and one centre section stay visible. */
function ensureVisible(kind: ColumnLayoutKind, cfg: ColumnLayoutConfig): ColumnLayoutConfig {
  let next = cfg;
  const avail = availableBlocks(kind, cfg);
  if (!avail.some((b) => !b.hidden) && avail.length > 0) {
    const firstId = avail[0]!.id;
    next = { ...next, blocks: next.blocks.map((b) => (b.id === firstId ? { ...b, hidden: false } : b)) };
  }
  if (!next.center.some((c) => !c.hidden)) {
    next = { ...next, center: next.center.map((c, i) => (i === 0 ? { ...c, hidden: false } : c)) };
  }
  return next;
}

/** Blocks that exist in this layout right now. In Classic the Abilities block is the top strip's job while the strip shows. */
export function availableBlocks(kind: ColumnLayoutKind, cfg: ColumnLayoutConfig): SheetBlockEntry[] {
  return cfg.blocks.filter((b) => !(kind === 'classic' && b.id === 'abilities' && cfg.strip !== 'hidden'));
}

/** Visible blocks of one side, in order. `flat` ignores sides (narrow screens): all go to the left list, left side first. */
export function visibleBlocks(kind: ColumnLayoutKind, cfg: ColumnLayoutConfig, side: ColumnSide, flat = false): SheetBlockEntry[] {
  const list = availableBlocks(kind, cfg).filter((b) => !b.hidden);
  if (flat) {
    if (side === 'right') return [];
    return [...list.filter((b) => b.side === 'left'), ...list.filter((b) => b.side === 'right')];
  }
  return list.filter((b) => b.side === side);
}

export function visibleCenter(cfg: ColumnLayoutConfig): CenterSectionEntry[] {
  return cfg.center.filter((c) => !c.hidden);
}

/** Moves one step up or down among the entries of the same side (blocks) or among all entries (centre). */
export function moveBlock(kind: ColumnLayoutKind, cfg: ColumnLayoutConfig, id: SheetBlockId, dir: -1 | 1): ColumnLayoutConfig {
  const idx = cfg.blocks.findIndex((b) => b.id === id);
  const entry = cfg.blocks[idx];
  if (!entry) return cfg;
  const avail = availableBlocks(kind, cfg);
  let j = idx + dir;
  while (j >= 0 && j < cfg.blocks.length) {
    const other = cfg.blocks[j]!;
    if (other.side === entry.side && avail.includes(other)) break;
    j += dir;
  }
  if (j < 0 || j >= cfg.blocks.length) return cfg;
  const blocks = cfg.blocks.slice();
  blocks[idx] = blocks[j]!;
  blocks[j] = entry;
  return { ...cfg, blocks };
}

/** Sends a block to the other side (end of that column). */
export function moveBlockToSide(cfg: ColumnLayoutConfig, id: SheetBlockId, side: ColumnSide): ColumnLayoutConfig {
  const entry = cfg.blocks.find((b) => b.id === id);
  if (!entry || entry.side === side) return cfg;
  return { ...cfg, blocks: [...cfg.blocks.filter((b) => b.id !== id), { ...entry, side }] };
}

export function setBlockHidden(kind: ColumnLayoutKind, cfg: ColumnLayoutConfig, id: SheetBlockId, hidden: boolean): ColumnLayoutConfig {
  const blocks = cfg.blocks.map((b) => (b.id === id ? { ...b, hidden } : b));
  const next = { ...cfg, blocks };
  if (hidden && !availableBlocks(kind, next).some((b) => !b.hidden)) return cfg;
  return next;
}

export function setBlockSize(cfg: ColumnLayoutConfig, id: SheetBlockId, size: BlockSize): ColumnLayoutConfig {
  return { ...cfg, blocks: cfg.blocks.map((b) => (b.id === id ? { ...b, size } : b)) };
}

export function moveCenter(cfg: ColumnLayoutConfig, id: CenterSectionId, dir: -1 | 1): ColumnLayoutConfig {
  const idx = cfg.center.findIndex((c) => c.id === id);
  const j = idx + dir;
  if (idx < 0 || j < 0 || j >= cfg.center.length) return cfg;
  const center = cfg.center.slice();
  const tmp = center[idx]!;
  center[idx] = center[j]!;
  center[j] = tmp;
  return { ...cfg, center };
}

export function setCenterHidden(cfg: ColumnLayoutConfig, id: CenterSectionId, hidden: boolean): ColumnLayoutConfig {
  const center = cfg.center.map((c) => (c.id === id ? { ...c, hidden } : c));
  if (hidden && !center.some((c) => !c.hidden)) return cfg;
  return { ...cfg, center };
}

export function setCenterSize(cfg: ColumnLayoutConfig, id: CenterSectionId, size: BlockSize): ColumnLayoutConfig {
  return { ...cfg, center: cfg.center.map((c) => (c.id === id ? { ...c, size } : c)) };
}

/** Sets a column width (clamped). `null` goes back to the default width. */
export function resizeColumn(cfg: ColumnLayoutConfig, side: ColumnSide, px: number | null): ColumnLayoutConfig {
  const value = px === null ? null : clampWidth(side, px);
  return side === 'left' ? { ...cfg, leftWidth: value } : { ...cfg, rightWidth: value };
}

export function setStrip(cfg: ColumnLayoutConfig, strip: StripMode): ColumnLayoutConfig {
  return { ...cfg, strip: oneOf(STRIP_MODES, strip, 'slim') };
}

export function setRail(cfg: ColumnLayoutConfig, rail: RailMode): ColumnLayoutConfig {
  return { ...cfg, rail: oneOf(RAIL_MODES, rail, 'full') };
}

export function isDefaultColumnLayout(kind: ColumnLayoutKind, cfg: ColumnLayoutConfig): boolean {
  return JSON.stringify(normalizeColumnLayout(kind, cfg)) === JSON.stringify(defaultColumnLayout(kind));
}

/** Which grid columns exist: sheet blocks on the left, the centre, and the right (blocks moved there, or the combat panel). */
export function columnShape(kind: ColumnLayoutKind, cfg: ColumnLayoutConfig, opts: { combatRail: boolean; flat: boolean }): 'lcr' | 'lc' | 'cr' | 'c' {
  const left = visibleBlocks(kind, cfg, 'left', opts.flat).length > 0;
  const right = opts.combatRail || visibleBlocks(kind, cfg, 'right', opts.flat).length > 0;
  return `${left ? 'l' : ''}c${right ? 'r' : ''}` as 'lcr' | 'lc' | 'cr' | 'c';
}
