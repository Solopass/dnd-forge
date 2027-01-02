import { ThemeDefinition, ThemeOverrideKey, ThemeOverrides } from '../types/theme';
import { WorkspaceLayoutConfig } from '../types/layout';
import { clampUiSize } from '../lib/ui-size';
import { HouseRulesConfig, RULE_DEFINITIONS, RULESET_2024_DEFAULTS } from './ruleset-config';
import { BUILTIN_THEMES, THEME_OVERRIDE_KEYS } from './themes';
import { normalizeLayoutConfig } from './layout-engine';
import { PRESET_BASES, type PresetBase } from './layout-preset';

export interface DndForgeSetupBundle {
  schema: 'dnd-forge-setup-v1';
  name: string;
  author?: string;
  exportedAt: string;
  theme: ThemeDefinition;
  layout: WorkspaceLayoutConfig;
  layoutBase?: PresetBase;
  uiSize?: number;
  houseRules?: HouseRulesConfig;
}

const SETUP_PREFIX = 'FORGE-UI:';
const MAX_SETUP_CODE_LENGTH = 100_000;
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin);
}

function fromBase64Utf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function sanitizeColor(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Only known rule keys with one of their listed values; missing keys take the 2024 defaults (as stored rules do); undefined when nothing valid is left. Never copies unknown keys. */
export function sanitizeHouseRules(raw: unknown): HouseRulesConfig | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const out: Partial<Record<keyof HouseRulesConfig, string>> = {};
  for (const def of RULE_DEFINITIONS) {
    const allowed = def.options.map((o) => String(o.value));
    const v = src[def.key];
    if (typeof v === 'string' && allowed.includes(v)) out[def.key] = v;
  }
  return Object.keys(out).length > 0 ? ({ ...RULESET_2024_DEFAULTS, ...out } as HouseRulesConfig) : undefined;
}

function sanitizeOptionalColor(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : undefined;
}

export function sanitizeThemeOverrides(raw: unknown): ThemeOverrides | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const out: ThemeOverrides = {};
  for (const key of THEME_OVERRIDE_KEYS) {
    const clean = sanitizeOptionalColor(src[key]);
    if (clean) out[key as ThemeOverrideKey] = clean;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function sanitizeThemeDefinition(raw: Partial<ThemeDefinition>): ThemeDefinition {
  const base = BUILTIN_THEMES[0]!;
  const t = raw.tokens ?? ({} as Partial<ThemeDefinition['tokens']>);
  const typo = raw.typography ?? ({} as Partial<ThemeDefinition['typography']>);
  const surf = raw.surface ?? ({} as Partial<ThemeDefinition['surface']>);
  const overrides = sanitizeThemeOverrides(raw.overrides);

  const tokens: ThemeDefinition['tokens'] = {
    bgBase: sanitizeColor(t.bgBase, base.tokens.bgBase),
    bgSurface: sanitizeColor(t.bgSurface, base.tokens.bgSurface),
    bgElevated: sanitizeColor(t.bgElevated, base.tokens.bgElevated),
    bgCardHeader: sanitizeColor(t.bgCardHeader, base.tokens.bgCardHeader),
    borderSubtle: sanitizeColor(t.borderSubtle, base.tokens.borderSubtle),
    textPrimary: sanitizeColor(t.textPrimary, base.tokens.textPrimary),
    textSecondary: sanitizeColor(t.textSecondary, base.tokens.textSecondary),
    textMuted: sanitizeColor(t.textMuted, base.tokens.textMuted),
    accentBrand: sanitizeColor(t.accentBrand, base.tokens.accentBrand),
    accentSecondary: sanitizeColor(t.accentSecondary, base.tokens.accentSecondary),
    accentSuccess: sanitizeColor(t.accentSuccess, base.tokens.accentSuccess),
    accentDanger: sanitizeColor(t.accentDanger, base.tokens.accentDanger),
    accentWarning: sanitizeColor(t.accentWarning, base.tokens.accentWarning),
  };

  const optionalTokenKeys: Array<keyof ThemeDefinition['tokens']> = [
    'bgHover',
    'bgRail',
    'borderAccent',
    'accentBlue',
    'accentGold',
    'accentPurple',
    'accentTeal',
    'accentMagenta',
  ];
  for (const key of optionalTokenKeys) {
    const clean = sanitizeOptionalColor(t[key]);
    if (clean) tokens[key] = clean;
  }

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64)
        : `custom-theme-${Date.now().toString(36)}`,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 64) : 'Custom Theme',
    author: typeof raw.author === 'string' ? raw.author.trim().slice(0, 64) : undefined,
    description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 200) : undefined,
    colorScheme: raw.colorScheme === 'light' ? 'light' : 'dark',
    tokens,
    ...(overrides ? { overrides } : {}),
    typography: {
      displayFont: pick(['Inter', 'Cinzel', 'Fraunces', 'Space Grotesk', 'System'] as const, typo.displayFont, 'Inter'),
      bodyFont: pick(['Inter', 'Fraunces', 'System'] as const, typo.bodyFont, 'Inter'),
      monoFont: pick(['JetBrains Mono', 'Fira Code', 'System Monospace'] as const, typo.monoFont, 'JetBrains Mono'),
      fontScale:
        typeof typo.fontScale === 'number' && Number.isFinite(typo.fontScale)
          ? Math.max(0.85, Math.min(1.25, typo.fontScale))
          : 1,
    },
    surface: {
      radiusScale: pick(['sharp', 'balanced', 'rounded', 'pill'] as const, surf.radiusScale, 'balanced'),
      elevation: pick(['flat', 'subtle', 'elevated', 'glass'] as const, surf.elevation, 'subtle'),
      texture: pick(['none', 'parchment', 'grid', 'noise'] as const, surf.texture, 'none'),
      density: pick(['compact', 'comfortable', 'spacious'] as const, surf.density, 'comfortable'),
    },
  };
}

export function encodeSetupShareCode(bundle: DndForgeSetupBundle): string {
  return `${SETUP_PREFIX}${toBase64Utf8(JSON.stringify(bundle))}`;
}

export function decodeSetupShareCode(rawInput: string): DndForgeSetupBundle {
  const trimmed = rawInput.trim();
  if (trimmed.length > MAX_SETUP_CODE_LENGTH) {
    throw new Error('Setup share code is too large.');
  }
  let parsed: Partial<DndForgeSetupBundle>;
  try {
    const jsonText = trimmed.startsWith(SETUP_PREFIX)
      ? fromBase64Utf8(trimmed.slice(SETUP_PREFIX.length))
      : trimmed;
    parsed = JSON.parse(jsonText) as Partial<DndForgeSetupBundle>;
  } catch {
    throw new Error('Invalid or corrupted setup share code.');
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.theme || !parsed.layout) {
    throw new Error('Invalid D&D Forge setup payload: missing theme or layout.');
  }

  const layoutBase =
    typeof parsed.layoutBase === 'string' && (PRESET_BASES as readonly string[]).includes(parsed.layoutBase)
      ? (parsed.layoutBase as PresetBase)
      : undefined;
  const uiSize =
    typeof parsed.uiSize === 'number' && Number.isFinite(parsed.uiSize)
      ? clampUiSize(parsed.uiSize)
      : undefined;

  return {
    schema: 'dnd-forge-setup-v1',
    name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : 'Shared Setup',
    author: typeof parsed.author === 'string' ? parsed.author.trim() : undefined,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    theme: sanitizeThemeDefinition(parsed.theme),
    layout: normalizeLayoutConfig(parsed.layout),
    ...(layoutBase ? { layoutBase } : {}),
    ...(uiSize !== undefined ? { uiSize } : {}),
    houseRules: sanitizeHouseRules(parsed.houseRules),
  };
}

export function downloadSetupJson(bundle: DndForgeSetupBundle): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = bundle.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'setup';
  a.href = url;
  a.download = `${slug}.dndforge-setup.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
