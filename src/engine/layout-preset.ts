import type { LayoutTier, WorkspaceLayoutConfig } from '../types/layout';
import type { ColumnLayoutConfig } from '../types/column-layout';
import { clampUiSize, UI_SIZE_DEFAULT } from '../lib/ui-size';
import { availableBlocks, BLOCK_LABELS, CENTER_LABELS, defaultColumnLayout, normalizeColumnLayout } from './column-layout';
import { BUILTIN_LAYOUT_PRESETS, normalizeLayoutConfig } from './layout-engine';

/**
 * Layout presets: one preset = one layout (Classic, Unified or Modular) plus the sheet size.
 * Layout only: no theme, house rules or character data. Everything that comes from outside goes through `cleanPreset`.
 */
export type PresetBase = 'classic' | 'unified' | 'modular';
export const PRESET_BASES: readonly PresetBase[] = ['classic', 'unified', 'modular'];
export const BASE_LABELS: Record<PresetBase, string> = { classic: 'Beyond Classic', unified: 'Unified Command', modular: 'Modular Grid' };

export interface LayoutPreset {
  v: 1;
  id: string;
  name: string;
  base: PresetBase;
  /** Complexity tier for grouping presets from Simple to DM. */
  tier?: LayoutTier;
  /** Sheet size in percent (80-120). */
  size: number;
  columns?: ColumnLayoutConfig;
  modular?: WorkspaceLayoutConfig;
}

export const PRESET_CODE_PREFIX = 'SRL1:';
export const PRESET_FILE_SUFFIX = '.sidereroll-layout.json';
export const MAX_PRESETS = 30;
export const MAX_PRESET_BYTES = 32 * 1024;
export const MAX_NAME_LENGTH = 60;

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Control characters and angle brackets removed, cut to 60. Empty gives the fallback. */
export function cleanPresetName(raw: unknown, fallback = 'Shared layout'): string {
  if (typeof raw !== 'string') return fallback;
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
  return text || fallback;
}

export function newPresetId(): string {
  const rnd = typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function' ? crypto.getRandomValues(new Uint32Array(2)) : [Math.random() * 4294967296, Math.random() * 4294967296];
  return `lp-${Date.now().toString(36)}-${Array.from(rnd, (n) => Math.floor(n).toString(36)).join('')}`;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

function cleanModular(raw: unknown, id: string, name: string): WorkspaceLayoutConfig {
  const m = isRecord(raw) ? raw : {};
  const widgets = Array.isArray(m.widgets) ? m.widgets.slice(0, 64) : [];
  const cfg = normalizeLayoutConfig({ gap: m.gap as WorkspaceLayoutConfig['gap'], widgets: widgets as WorkspaceLayoutConfig['widgets'] });
  const list = cfg.widgets.some((w) => w.visible) ? cfg.widgets : cfg.widgets.map((w, i) => (i === 0 ? { ...w, visible: true } : w));
  return { id, name, gap: cfg.gap, widgets: list };
}

/**
 * Rebuilds a preset from untrusted input, reading known fields only. Returns null when it is not a preset.
 * `keepId` keeps a well-formed id (our own storage); otherwise a fresh local id is made.
 */
const VALID_TIERS: readonly LayoutTier[] = ['simple', 'standard', 'tactical', 'power', 'dm'];
function cleanTier(raw: unknown): LayoutTier | undefined {
  return typeof raw === 'string' && (VALID_TIERS as readonly string[]).includes(raw) ? (raw as LayoutTier) : undefined;
}

export function cleanPreset(raw: unknown, opts: { keepId?: boolean } = {}): LayoutPreset | null {
  if (!isRecord(raw)) return null;
  const base = raw.base;
  if (base !== 'classic' && base !== 'unified' && base !== 'modular') return null;
  const id = opts.keepId && typeof raw.id === 'string' && SAFE_ID.test(raw.id) ? raw.id : newPresetId();
  const name = cleanPresetName(raw.name);
  const tier = cleanTier(raw.tier);
  const size = raw.size === undefined ? UI_SIZE_DEFAULT : clampUiSize(raw.size);
  if (base === 'modular') return { v: 1, id, name, base, ...(tier ? { tier } : {}), size, modular: cleanModular(raw.modular, id, name) };
  return { v: 1, id, name, base, ...(tier ? { tier } : {}), size, columns: normalizeColumnLayout(base, raw.columns) };
}

/** Shareable payload: no id (the receiver makes its own). */
function payloadOf(p: LayoutPreset): Record<string, unknown> {
  return { v: 1, name: p.name, base: p.base, ...(p.tier ? { tier: p.tier } : {}), size: p.size, ...(p.columns ? { columns: p.columns } : {}), ...(p.modular ? { modular: { gap: p.modular.gap, widgets: p.modular.widgets.map(({ id, colSpan, heightPreset, heightPx, accent, size, visible }) => ({ id, colSpan, heightPreset, heightPx, accent, size, visible })) } } : {}) };
}

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64Utf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function encodePresetCode(p: LayoutPreset): string {
  return `${PRESET_CODE_PREFIX}${toBase64Utf8(JSON.stringify(payloadOf(p)))}`;
}

export function presetFileText(p: LayoutPreset): string {
  return JSON.stringify(payloadOf(p), null, 2);
}

export function presetFileName(p: LayoutPreset): string {
  const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'layout';
  return `${slug}${PRESET_FILE_SUFFIX}`;
}

/** Reads an `SRL1:` code or the text of a layout file. Throws an Error with a plain message; always returns a cleaned copy with a fresh id. */
export function decodePresetText(input: string): LayoutPreset {
  if (typeof input !== 'string') throw new Error('Nothing to import.');
  const text = input.trim();
  if (!text) throw new Error('Paste a layout code or choose a layout file.');
  if (text.length > MAX_PRESET_BYTES * 1.4) throw new Error('This is too big to be a layout (over 32 KB).');
  let parsed: unknown;
  try {
    const json = text.startsWith(PRESET_CODE_PREFIX) ? fromBase64Utf8(text.slice(PRESET_CODE_PREFIX.length).replace(/\s+/g, '')) : text;
    if (json.length > MAX_PRESET_BYTES) throw new Error('too big');
    parsed = JSON.parse(json);
  } catch {
    throw new Error('This is not a layout code or file (SRL1: code or .sidereroll-layout.json).');
  }
  const preset = cleanPreset(parsed);
  if (!preset) throw new Error('This is not a Sidereroll layout.');
  return preset;
}

/** Labels of what the preset shows, for the import preview. */
export function presetShownBlocks(p: LayoutPreset): string[] {
  if (p.base === 'modular') return (p.modular?.widgets ?? []).filter((w) => w.visible).map((w) => w.label);
  const kind = p.base;
  const cfg = p.columns ?? defaultColumnLayout(kind);
  return [
    ...availableBlocks(kind, cfg).filter((b) => !b.hidden).map((b) => BLOCK_LABELS[b.id]),
    ...cfg.center.filter((c) => !c.hidden).map((c) => CENTER_LABELS[c.id]),
  ];
}

/** Old `dnd-forge-saved-layouts` entries become Modular presets with the same blocks and sizes. */
export function presetFromSavedLayout(layout: WorkspaceLayoutConfig): LayoutPreset {
  const id = newPresetId();
  const name = cleanPresetName(layout.name, 'Saved layout');
  return { v: 1, id, name, base: 'modular', size: UI_SIZE_DEFAULT, modular: cleanModular(layout, id, name) };
}

function builtInColumns(kind: 'classic' | 'unified', patch: Partial<ColumnLayoutConfig>): ColumnLayoutConfig {
  return normalizeColumnLayout(kind, { ...defaultColumnLayout(kind), ...patch });
}

const classicBlocks = (order: Array<'hp' | 'abilities' | 'resources' | 'skills'>) => order.map((id) => ({ id, side: 'left', hidden: false, size: 'normal' }));

/** Built-in presets. Standard = what Reset gives. They are not stored and cannot be renamed or deleted. */
export const BUILTIN_PRESETS: LayoutPreset[] = [
  { v: 1, id: 'builtin-classic-standard', name: 'Standard', base: 'classic', tier: 'standard', size: 100, columns: defaultColumnLayout('classic') },
  { v: 1, id: 'builtin-classic-focus', name: 'Focus Sheet', base: 'classic', tier: 'simple', size: 105, columns: defaultColumnLayout('classic') },
  {
    v: 1,
    id: 'builtin-classic-combat',
    name: 'Combat',
    base: 'classic',
    tier: 'tactical',
    size: 100,
    columns: builtInColumns('classic', { blocks: classicBlocks(['hp', 'resources', 'skills', 'abilities']) as ColumnLayoutConfig['blocks'], rightWidth: 440 }),
  },
  { v: 1, id: 'builtin-classic-big-text', name: 'Big text', base: 'classic', tier: 'simple', size: 115, columns: defaultColumnLayout('classic') },
  { v: 1, id: 'builtin-unified-standard', name: 'Standard', base: 'unified', tier: 'standard', size: 100, columns: defaultColumnLayout('unified') },
  { v: 1, id: 'builtin-unified-map-first', name: 'Map first', base: 'unified', tier: 'tactical', size: 100, columns: builtInColumns('unified', { leftWidth: 260, rightWidth: 560 }) },
  { v: 1, id: 'builtin-unified-compact', name: 'Compact Unified', base: 'unified', tier: 'power', size: 90, columns: builtInColumns('unified', { leftWidth: 250, rightWidth: 360 }) },
  ...BUILTIN_LAYOUT_PRESETS.map((l): LayoutPreset => ({ v: 1, id: `builtin-${l.id}`, name: l.name, base: 'modular', ...(l.tier ? { tier: l.tier } : {}), size: 100, modular: structuredClone(l) })),
];

export function isBuiltInPreset(id: string): boolean {
  return BUILTIN_PRESETS.some((p) => p.id === id);
}

/** The Standard preset of a base (what Reset loads). */
export function standardPreset(base: PresetBase): LayoutPreset {
  return BUILTIN_PRESETS.find((p) => p.base === base)!;
}
