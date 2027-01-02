import {
  LayoutTier,
  WidgetAccent,
  WidgetColSpan,
  WidgetHeightPreset,
  WidgetId,
  WidgetLayoutItem,
  WidgetSize,
  WorkspaceLayoutConfig,
} from '../types/layout';

const VALID_LAYOUT_TIERS = new Set<LayoutTier>(['simple', 'standard', 'tactical', 'power', 'dm']);

function cleanLayoutTier(raw: unknown): LayoutTier | undefined {
  return typeof raw === 'string' && VALID_LAYOUT_TIERS.has(raw as LayoutTier) ? (raw as LayoutTier) : undefined;
}

function cleanLayoutTags(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((t): t is string => typeof t === 'string')
    .map((t) => t.trim().slice(0, 24))
    .filter(Boolean)
    .slice(0, 8);
  return cleaned.length > 0 ? cleaned : undefined;
}

export const ACTIVE_LAYOUT_STORAGE_KEY = 'dnd-forge-active-layout';
export const SAVED_LAYOUTS_STORAGE_KEY = 'dnd-forge-saved-layouts';

export const WIDGET_LABELS: Record<WidgetId, string> = {
  vitals: 'HP, AC, Init & Speed',
  abilities: 'Abilities & Saves',
  skills: 'Skills & Passives',
  conditions: 'Conditions & Defenses',
  buffs_actions: 'Actions & Combat Buffs',
  pinned_favorites: '★ Pinned Favorites',
  spells: 'Spell Slots & Spells',
  inventory: 'My Inventory & Coins',
  party_inventory: 'Party Shared Inventory',
  features_notes: 'Features & Notes',
  description: 'Description & Appearance',
  companions: 'Companions & Familiars',
  combat_tracker: 'Encounter & Turn Tracker',
  mini_vtt: 'Tactical Mini VTT',
  dice_console: 'Dice & Combat Log',
  dm_notes: 'DM Campaign & Clock',
  dm_loot: 'DM Party Stash & Gold',
  table_tools: 'Table Tools: Tables & Decks',
};

function makeWidgets(
  specs: Array<[WidgetId, WidgetColSpan, WidgetHeightPreset?, boolean?]>
): WidgetLayoutItem[] {
  return specs.map(([id, colSpan, heightPreset = 'auto', visible = true]) => ({
    id,
    label: WIDGET_LABELS[id],
    colSpan,
    heightPreset,
    visible,
  }));
}

export const BUILTIN_LAYOUT_PRESETS: WorkspaceLayoutConfig[] = [
  {
    id: 'layout-balanced-commander',
    name: 'Balanced Commander',
    description: '3-column tactical sheet with Vitals, Actions, Spells, and Combat Tracker.',
    builtIn: true,
    tier: 'standard',
    tags: ['balanced', 'sheet'],
    gap: 'normal',
    widgets: makeWidgets([
      ['vitals', 4],
      ['buffs_actions', 4],
      ['combat_tracker', 4],
      ['abilities', 4],
      ['pinned_favorites', 4],
      ['spells', 4],
      ['skills', 4, 'compact'],
      ['conditions', 4],
      ['inventory', 4, 'compact'],
      ['party_inventory', 4, 'compact'],
      ['features_notes', 4, 'compact'],
      ['mini_vtt', 6, 'compact', false],
      ['dice_console', 12, 'compact', false],
      ['description', 6, 'compact', false],
      ['companions', 6, 'compact', false],
      ['table_tools', 6, 'compact', false],
    ]),
  },
  {
    id: 'layout-combat-vtt',
    name: 'Combat & Mini VTT',
    description: 'Front-loads Actions, Pinned Favorites, Combat Tracker, and Live Mini VTT.',
    builtIn: true,
    tier: 'tactical',
    tags: ['combat', 'vtt'],
    gap: 'normal',
    widgets: makeWidgets([
      ['vitals', 4],
      ['buffs_actions', 4],
      ['combat_tracker', 4],
      ['mini_vtt', 8],
      ['pinned_favorites', 4],
      ['abilities', 6],
      ['conditions', 6],
      ['spells', 6, 'compact'],
      ['skills', 6, 'compact'],
      ['inventory', 6, 'compact', false],
      ['features_notes', 6, 'compact', false],
      ['dice_console', 12, 'compact', false],
    ]),
  },
  {
    id: 'layout-spellcaster',
    name: 'Spellcaster Grimoire',
    description: 'Wide Spells & Spell Slots block paired with Concentration, Vitals, and Skills.',
    builtIn: true,
    tier: 'tactical',
    tags: ['spells', 'caster'],
    gap: 'normal',
    widgets: makeWidgets([
      ['vitals', 4],
      ['spells', 8],
      ['abilities', 4],
      ['buffs_actions', 4],
      ['combat_tracker', 4],
      ['conditions', 4],
      ['skills', 4, 'compact'],
      ['pinned_favorites', 4],
      ['features_notes', 6, 'compact'],
      ['inventory', 6, 'compact'],
      ['mini_vtt', 6, 'compact', false],
      ['dice_console', 12, 'compact', false],
    ]),
  },
  {
    id: 'layout-dm-screen',
    name: 'DM Master Screen',
    description: 'Tactical VTT, Encounter Tracker, Campaign Clock, Party Stash, and Conditions side by side.',
    builtIn: true,
    tier: 'dm',
    tags: ['dm', 'vtt'],
    gap: 'tight',
    widgets: makeWidgets([
      ['combat_tracker', 4],
      ['mini_vtt', 8, 'tall'],
      ['dm_notes', 6, 'compact'],
      ['dm_loot', 6, 'compact'],
      ['table_tools', 6, 'compact'],
      ['vitals', 4],
      ['conditions', 4],
      ['features_notes', 4, 'compact'],
      ['buffs_actions', 6, 'compact'],
      ['spells', 6, 'compact'],
      ['abilities', 6, 'compact', false],
      ['skills', 6, 'compact', false],
      ['pinned_favorites', 4, 'compact', false],
      ['inventory', 6, 'compact', false],
      ['dice_console', 12, 'compact', false],
    ]),
  },
  {
    id: 'layout-starter-sheet',
    name: 'Starter Sheet',
    description: 'Simple 6-block sheet for new players: abilities, vitals, skills, actions, gear, and notes with roomy spacing.',
    builtIn: true,
    tier: 'simple',
    tags: ['beginner', 'minimal'],
    gap: 'wide',
    widgets: makeWidgets([
      ['abilities', 8],
      ['vitals', 4],
      ['skills', 4],
      ['buffs_actions', 8],
      ['inventory', 6, 'compact'],
      ['features_notes', 6, 'compact'],
      ['conditions', 4, 'auto', false],
      ['pinned_favorites', 4, 'compact', false],
      ['spells', 6, 'compact', false],
      ['party_inventory', 4, 'compact', false],
      ['combat_tracker', 4, 'auto', false],
      ['mini_vtt', 6, 'compact', false],
      ['dice_console', 12, 'compact', false],
      ['description', 6, 'compact', false],
      ['companions', 6, 'compact', false],
      ['table_tools', 6, 'compact', false],
    ]),
  },
  {
    id: 'layout-beyond-classic-grid',
    name: 'Beyond Classic Grid',
    description: 'Tight 12-column grid matching the classic online sheet: 6-across abilities + vitals header, skills & favorites next to wide actions, defenses & roll log next to spells.',
    builtIn: true,
    tier: 'standard',
    tags: ['classic', 'sheet'],
    gap: 'tight',
    widgets: [
      { id: 'abilities', label: WIDGET_LABELS.abilities, colSpan: 8, heightPreset: 'auto', accent: 'brand', visible: true },
      { id: 'vitals', label: WIDGET_LABELS.vitals, colSpan: 4, heightPreset: 'auto', accent: 'brand', visible: true },
      { id: 'skills', label: WIDGET_LABELS.skills, colSpan: 3, heightPreset: 'tall', accent: 'default', visible: true },
      { id: 'pinned_favorites', label: WIDGET_LABELS.pinned_favorites, colSpan: 3, heightPreset: 'compact', accent: 'gold', visible: true },
      { id: 'buffs_actions', label: WIDGET_LABELS.buffs_actions, colSpan: 6, heightPreset: 'tall', accent: 'brand', visible: true },
      { id: 'conditions', label: WIDGET_LABELS.conditions, colSpan: 3, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'dice_console', label: WIDGET_LABELS.dice_console, colSpan: 3, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'spells', label: WIDGET_LABELS.spells, colSpan: 6, heightPreset: 'tall', accent: 'default', visible: true },
      { id: 'inventory', label: WIDGET_LABELS.inventory, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'features_notes', label: WIDGET_LABELS.features_notes, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'party_inventory', label: WIDGET_LABELS.party_inventory, colSpan: 4, heightPreset: 'compact', accent: 'default', visible: false },
      { id: 'combat_tracker', label: WIDGET_LABELS.combat_tracker, colSpan: 4, heightPreset: 'auto', accent: 'default', visible: false },
      { id: 'mini_vtt', label: WIDGET_LABELS.mini_vtt, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: false },
      { id: 'description', label: WIDGET_LABELS.description, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: false },
      { id: 'companions', label: WIDGET_LABELS.companions, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: false },
      { id: 'table_tools', label: WIDGET_LABELS.table_tools, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: false },
    ],
  },
  {
    id: 'layout-all-in-one-command',
    name: 'All-in-One Command',
    description: 'High-density power-player layout keeping VTT, combat tracker, sheet, party stash, and roll log visible at once.',
    builtIn: true,
    tier: 'power',
    tags: ['power', 'vtt', 'dense'],
    gap: 'tight',
    widgets: [
      { id: 'vitals', label: WIDGET_LABELS.vitals, colSpan: 3, heightPreset: 'compact', accent: 'brand', visible: true },
      { id: 'abilities', label: WIDGET_LABELS.abilities, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'combat_tracker', label: WIDGET_LABELS.combat_tracker, colSpan: 3, heightPreset: 'compact', accent: 'brand', visible: true },
      { id: 'buffs_actions', label: WIDGET_LABELS.buffs_actions, colSpan: 4, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'mini_vtt', label: WIDGET_LABELS.mini_vtt, colSpan: 5, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'pinned_favorites', label: WIDGET_LABELS.pinned_favorites, colSpan: 3, heightPreset: 'compact', accent: 'gold', visible: true },
      { id: 'spells', label: WIDGET_LABELS.spells, colSpan: 4, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'skills', label: WIDGET_LABELS.skills, colSpan: 4, heightPreset: 'compact', size: 'small', accent: 'default', visible: true },
      { id: 'conditions', label: WIDGET_LABELS.conditions, colSpan: 4, heightPreset: 'compact', size: 'small', accent: 'default', visible: true },
      { id: 'inventory', label: WIDGET_LABELS.inventory, colSpan: 4, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'party_inventory', label: WIDGET_LABELS.party_inventory, colSpan: 4, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'features_notes', label: WIDGET_LABELS.features_notes, colSpan: 4, heightPreset: 'compact', size: 'small', accent: 'default', visible: true },
      { id: 'dice_console', label: WIDGET_LABELS.dice_console, colSpan: 12, heightPreset: 'compact', accent: 'default', visible: true },
      { id: 'description', label: WIDGET_LABELS.description, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: false },
      { id: 'companions', label: WIDGET_LABELS.companions, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: false },
      { id: 'table_tools', label: WIDGET_LABELS.table_tools, colSpan: 6, heightPreset: 'compact', accent: 'default', visible: false },
    ],
  },
];

/** Height of one row of the Modular grid. Blocks span as many rows as they are tall, so short blocks leave no holes. */
export const GRID_ROW_PX = 8;

/** Rows a block must span: its height plus the gap below it, in grid rows (never less than 1). Heights are in the canvas's own CSS pixels. */
export function rowSpanFor(heightPx: number, gapPx: number, rowPx: number = GRID_ROW_PX): number {
  const h = Number.isFinite(heightPx) && heightPx > 0 ? heightPx : 0;
  const g = Number.isFinite(gapPx) && gapPx > 0 ? gapPx : 0;
  return Math.max(1, Math.ceil((h + g) / rowPx));
}

export function gapPxFor(gap: WorkspaceLayoutConfig['gap']): number {
  return gap === 'tight' ? 6 : gap === 'wide' ? 16 : 10;
}

/** New stored height after a vertical drag. Pointer distances are on screen; a block's height is in its own pixels, so divide by every zoom above it. */
export function heightFromDrag(startScreenPx: number, deltaScreenPx: number, zoom: number): number {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return Math.max(180, Math.min(820, Math.round((startScreenPx + deltaScreenPx) / z)));
}

/** Small / Large are kept; anything else (incl. 'normal') means no size. */
export function cleanWidgetSize(raw: unknown): WidgetLayoutItem['size'] {
  return raw === 'small' || raw === 'large' ? raw : undefined;
}

export function setWidgetSize(
  layout: WorkspaceLayoutConfig,
  widgetId: WidgetId,
  size: WidgetSize
): WorkspaceLayoutConfig {
  return {
    ...layout,
    widgets: layout.widgets.map((w) => {
      if (w.id !== widgetId) return w;
      const { size: _old, ...rest } = w;
      const next = cleanWidgetSize(size);
      return next ? { ...rest, size: next } : rest;
    }),
  };
}

/** The newest console lines. `consoleLines` is newest first, so this is the head of the list (not the tail). */
export function newestLines<T>(lines: readonly T[], count: number): T[] {
  return lines.slice(0, Math.max(0, count));
}

export const ALL_COL_SPANS: WidgetColSpan[] = [3, 4, 5, 6, 7, 8, 9, 10, 12];

/** Span after dragging a width handle by deltaPx: whole columns, clamped, snapped to an allowed span. */
export function spanForDrag(startSpan: WidgetColSpan, deltaPx: number, canvasWidth: number): WidgetColSpan {
  const colWidth = Math.max(40, (canvasWidth > 0 ? canvasWidth : 1100) / 12);
  const deltaCols = Math.round((Number.isFinite(deltaPx) ? deltaPx : 0) / colWidth);
  const targetRaw = Math.max(3, Math.min(12, startSpan + deltaCols));
  return ALL_COL_SPANS.reduce((best, cand) =>
    Math.abs(cand - targetRaw) < Math.abs(best - targetRaw) ? cand : best
  );
}

export function reorderWidget(
  layout: WorkspaceLayoutConfig,
  fromIndex: number,
  toIndex: number
): WorkspaceLayoutConfig {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= layout.widgets.length ||
    toIndex >= layout.widgets.length
  ) {
    return layout;
  }
  const next = [...layout.widgets];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return layout;
  next.splice(toIndex, 0, moved);
  return { ...layout, widgets: next };
}

export function moveWidgetById(
  layout: WorkspaceLayoutConfig,
  widgetId: WidgetId,
  delta: -1 | 1
): WorkspaceLayoutConfig {
  const idx = layout.widgets.findIndex((w) => w.id === widgetId);
  if (idx < 0) return layout;
  return reorderWidget(layout, idx, idx + delta);
}

export function resizeWidget(
  layout: WorkspaceLayoutConfig,
  widgetId: WidgetId,
  colSpan: WidgetColSpan,
  heightPreset?: WidgetHeightPreset,
  heightPx?: number | null
): WorkspaceLayoutConfig {
  return {
    ...layout,
    widgets: layout.widgets.map((w) =>
      w.id === widgetId
        ? {
            ...w,
            colSpan,
            heightPreset: heightPreset ?? w.heightPreset,
            heightPx:
              heightPx === null
                ? undefined
                : typeof heightPx === 'number' && Number.isFinite(heightPx)
                  ? Math.max(180, Math.min(820, Math.round(heightPx)))
                  : w.heightPx,
          }
        : w
    ),
  };
}

export function setWidgetAccent(
  layout: WorkspaceLayoutConfig,
  widgetId: WidgetId,
  accent: WidgetAccent
): WorkspaceLayoutConfig {
  return {
    ...layout,
    widgets: layout.widgets.map((w) => (w.id === widgetId ? { ...w, accent } : w)),
  };
}

export function toggleWidgetVisibility(
  layout: WorkspaceLayoutConfig,
  widgetId: WidgetId
): WorkspaceLayoutConfig {
  return {
    ...layout,
    widgets: layout.widgets.map((w) =>
      w.id === widgetId ? { ...w, visible: !w.visible } : w
    ),
  };
}

export function normalizeLayoutConfig(raw: Partial<WorkspaceLayoutConfig>): WorkspaceLayoutConfig {
  const fallback = BUILTIN_LAYOUT_PRESETS[0]!;
  const incomingWidgets = Array.isArray(raw.widgets) ? raw.widgets : [];
  const seen = new Set<WidgetId>();
  const validSpans = new Set<WidgetColSpan>([3, 4, 5, 6, 7, 8, 9, 10, 12]);
  const normalized: WidgetLayoutItem[] = [];

  for (const w of incomingWidgets) {
    if (!w || typeof w.id !== 'string' || !Object.prototype.hasOwnProperty.call(WIDGET_LABELS, w.id) || seen.has(w.id as WidgetId)) {
      continue;
    }
    const id = w.id as WidgetId;
    seen.add(id);
    const span: WidgetColSpan = validSpans.has(w.colSpan as WidgetColSpan)
      ? (w.colSpan as WidgetColSpan)
      : 4;
    const heightPreset: WidgetHeightPreset =
      w.heightPreset === 'compact' || w.heightPreset === 'tall' ? w.heightPreset : 'auto';
    const heightPx =
      typeof w.heightPx === 'number' && Number.isFinite(w.heightPx)
        ? Math.max(180, Math.min(820, Math.round(w.heightPx)))
        : undefined;
    const accent: WidgetAccent =
      w.accent === 'brand' || w.accent === 'gold' ? w.accent : 'default';
    const size = cleanWidgetSize((w as { size?: unknown }).size);
    normalized.push({
      id,
      label: WIDGET_LABELS[id],
      colSpan: span,
      heightPreset,
      heightPx,
      accent,
      ...(size ? { size } : {}),
      visible: typeof w.visible === 'boolean' ? w.visible : true,
    });
  }

  for (const def of fallback.widgets) {
    if (!seen.has(def.id)) {
      normalized.push({ ...def, visible: false });
    }
  }

  const tier = cleanLayoutTier(raw.tier);
  const tags = cleanLayoutTags(raw.tags);
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : 'layout-custom',
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Custom Layout',
    description: typeof raw.description === 'string' ? raw.description : undefined,
    ...(tier ? { tier } : {}),
    ...(tags ? { tags } : {}),
    gap: raw.gap === 'tight' || raw.gap === 'wide' ? raw.gap : 'normal',
    widgets: normalized,
  };
}

export function readStoredLayout(): WorkspaceLayoutConfig {
  try {
    const raw = localStorage.getItem(ACTIVE_LAYOUT_STORAGE_KEY);
    if (!raw) return structuredClone(BUILTIN_LAYOUT_PRESETS[0]!);
    return normalizeLayoutConfig(JSON.parse(raw) as Partial<WorkspaceLayoutConfig>);
  } catch {
    return structuredClone(BUILTIN_LAYOUT_PRESETS[0]!);
  }
}

export function saveStoredLayout(layout: WorkspaceLayoutConfig): void {
  try {
    localStorage.setItem(ACTIVE_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage errors
  }
}

export function readStoredSavedLayouts(): WorkspaceLayoutConfig[] {
  try {
    const raw = localStorage.getItem(SAVED_LAYOUTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((item) => normalizeLayoutConfig(item as Partial<WorkspaceLayoutConfig>))
      : [];
  } catch {
    return [];
  }
}

/**
 * Compacts visible widgets into balanced 12-column rows so hidden/resized blocks leave no awkward trailing gaps.
 * Hidden widgets are preserved in their relative order after visible widgets.
 */
export function tidyModularLayout(layout: WorkspaceLayoutConfig): WorkspaceLayoutConfig {
  const visible = layout.widgets.filter((w) => w.visible).map((w) => ({ ...w }));
  const hidden = layout.widgets.filter((w) => !w.visible).map((w) => ({ ...w }));

  const nearestSpan = (target: number): WidgetColSpan => {
    const clamped = Math.max(ALL_COL_SPANS[0]!, Math.min(12, target));
    let best: WidgetColSpan = ALL_COL_SPANS[0]!;
    for (const s of ALL_COL_SPANS) {
      if (Math.abs(s - clamped) < Math.abs(best - clamped)) best = s;
    }
    return best;
  };

  let row: typeof visible = [];
  let rowSum = 0;
  const flushRow = () => {
    if (row.length === 0) return;
    if (rowSum < 12) {
      const gap = 12 - rowSum;
      if (row.length === 1) {
        row[0]!.colSpan = 12;
      } else if (gap <= 4) {
        const last = row[row.length - 1]!;
        last.colSpan = nearestSpan(last.colSpan + gap);
      } else {
        const each = Math.floor(12 / row.length);
        for (const w of row) w.colSpan = nearestSpan(each);
        const total = row.reduce((acc, w) => acc + w.colSpan, 0);
        if (total < 12) {
          const last = row[row.length - 1]!;
          last.colSpan = nearestSpan(last.colSpan + (12 - total));
        }
      }
    }
    row = [];
    rowSum = 0;
  };

  for (const w of visible) {
    if (row.length > 0 && rowSum + w.colSpan > 12) {
      flushRow();
    }
    row.push(w);
    rowSum += w.colSpan;
  }
  flushRow();

  return {
    ...layout,
    widgets: [...visible, ...hidden],
  };
}
