import {
  ThemeBodyFont,
  ThemeDefinition,
  ThemeDisplayFont,
  ThemeMonoFont,
  ThemeOverrideKey,
  ThemeOverrides,
  ThemeRadiusScale,
} from '../types/theme';

export const THEME_OVERRIDE_CSS_VARS: Record<ThemeOverrideKey, string> = {
  topbarBg: '--topbar-bg',
  topbarBorder: '--topbar-border',
  consoleBg: '--console-bg',
  pillActiveBg: '--pill-active-bg',
  pillActiveBorder: '--pill-active-border',
  btnPrimaryBg: '--btn-primary-bg',
  btnPrimaryBorder: '--btn-primary-border',
  btnPrimaryText: '--btn-primary-text',
  btnHoverBg: '--btn-hover-bg',
  btnInfoAccent: '--btn-info-accent',
  btnSuccessAccent: '--btn-success-accent',
  btnWarningAccent: '--btn-warning-accent',
  btnDangerAccent: '--btn-danger-accent',
  btnPurpleAccent: '--btn-purple-accent',
  btnTealAccent: '--btn-teal-accent',
  btnGoldAccent: '--btn-gold-accent',
  btnDiceAccent: '--btn-dice-accent',
  abStr: '--ab-str',
  abDex: '--ab-dex',
  abCon: '--ab-con',
  abInt: '--ab-int',
  abWis: '--ab-wis',
  abCha: '--ab-cha',
  econAction: '--econ-action',
  econBonus: '--econ-bonus',
  econReaction: '--econ-reaction',
  econFree: '--econ-free',
  vitalAc: '--vital-ac',
  vitalInit: '--vital-init',
  vitalSpeed: '--vital-speed',
  vitalSpell: '--vital-spell',
  vitalHp: '--vital-hp',
  vitalTempHp: '--vital-temp-hp',
  passivePerc: '--passive-perc',
  passiveInv: '--passive-inv',
  passiveIns: '--passive-ins',
  skillExpertise: '--skill-expertise',
};

export const THEME_OVERRIDE_KEYS = Object.keys(THEME_OVERRIDE_CSS_VARS) as ThemeOverrideKey[];

const OPTIONAL_TOKEN_CSS_VARS: Array<[keyof ThemeDefinition['tokens'], string]> = [
  ['accentTeal', '--accent-teal'],
  ['accentMagenta', '--accent-magenta'],
  ['accentPurple', '--accent-purple'],
  ['accentBlue', '--accent-blue'],
  ['accentGold', '--accent-gold'],
  ['bgHover', '--bg-hover'],
  ['bgRail', '--bg-rail'],
  ['borderAccent', '--border-accent'],
];

export function resetThemeOverride(theme: ThemeDefinition, key: ThemeOverrideKey): ThemeDefinition {
  if (!theme.overrides || !(key in theme.overrides)) return theme;
  const nextOverrides: ThemeOverrides = { ...theme.overrides };
  delete nextOverrides[key];
  return {
    ...theme,
    overrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
  };
}

export function resetAllThemeOverrides(theme: ThemeDefinition): ThemeDefinition {
  if (!theme.overrides) return theme;
  return { ...theme, overrides: undefined };
}

export const ACTIVE_THEME_STORAGE_KEY = 'dnd-forge-active-theme';
export const CUSTOM_THEMES_STORAGE_KEY = 'dnd-forge-custom-themes';

export const BUILTIN_THEMES: ThemeDefinition[] = [
  {
    id: 'obsidian-forge',
    name: 'Obsidian Forge',
    author: 'Sidereroll',
    description: 'Deep slate obsidian with arcane sapphire and warm amber accents.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#0d1117',
      bgSurface: '#161b22',
      bgElevated: '#21262d',
      bgCardHeader: '#1b222c',
      borderSubtle: '#30363d',
      textPrimary: '#f0f6fc',
      textSecondary: '#9ba3b0',
      textMuted: '#7d8590',
      accentBrand: '#3b82f6',
      accentSecondary: '#f59e0b',
      accentSuccess: '#3fb950',
      accentDanger: '#f85149',
      accentWarning: '#d29922',
    },
    typography: {
      displayFont: 'Inter',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'balanced',
      elevation: 'subtle',
      texture: 'none',
      density: 'comfortable',
    },
  },
  {
    id: 'crimson-keep',
    name: 'Crimson Keep',
    author: 'Sidereroll',
    description: 'Classic tabletop charcoal with crimson steel and antique brass.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#12161c',
      bgSurface: '#1a2028',
      bgElevated: '#232b36',
      bgCardHeader: '#252126',
      borderSubtle: '#333d4b',
      textPrimary: '#f5f2eb',
      textSecondary: '#b8b2a6',
      textMuted: '#8a857b',
      accentBrand: '#ff4d5e',
      accentSecondary: '#c5a059',
      accentSuccess: '#3fb950',
      accentDanger: '#ff5c5c',
      accentWarning: '#d4a72c',
    },
    typography: {
      displayFont: 'Cinzel',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'balanced',
      elevation: 'elevated',
      texture: 'none',
      density: 'comfortable',
    },
  },
  {
    id: 'parchment-grimoire',
    name: 'Parchment Grimoire',
    author: 'Sidereroll',
    description: 'Warm aged vellum with deep sepia ink and burgundy wax seals.',
    colorScheme: 'light',
    builtIn: true,
    tokens: {
      bgBase: '#f4efe6',
      bgSurface: '#fbf8f3',
      bgElevated: '#ebe2d3',
      bgCardHeader: '#efe6d7',
      borderSubtle: '#c9bba5',
      textPrimary: '#241c14',
      textSecondary: '#544638',
      textMuted: '#736454',
      accentBrand: '#dc2626',
      accentSecondary: '#8c621c',
      accentSuccess: '#1e6f38',
      accentDanger: '#b42318',
      accentWarning: '#9a6700',
    },
    typography: {
      displayFont: 'Fraunces',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'balanced',
      elevation: 'subtle',
      texture: 'parchment',
      density: 'comfortable',
    },
  },
  {
    id: 'astral-spelljammer',
    name: 'Astral Spelljammer',
    author: 'Sidereroll',
    description: 'Deep cosmic indigo with violet nebula glass and cyan starlight.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#090b1a',
      bgSurface: '#11152c',
      bgElevated: '#1a2040',
      bgCardHeader: '#171b38',
      borderSubtle: '#2c3566',
      textPrimary: '#eef2ff',
      textSecondary: '#a5b4fc',
      textMuted: '#7c88c4',
      accentBrand: '#8b5cf6',
      accentSecondary: '#22d3ee',
      accentSuccess: '#34d399',
      accentDanger: '#fb7185',
      accentWarning: '#fbbf24',
    },
    typography: {
      displayFont: 'Space Grotesk',
      bodyFont: 'Inter',
      monoFont: 'Fira Code',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'rounded',
      elevation: 'glass',
      texture: 'grid',
      density: 'comfortable',
    },
  },
  {
    id: 'feywild-emerald',
    name: 'Feywild Emerald',
    author: 'Sidereroll',
    description: 'Deep enchanted forest moss with emerald canopies and sunlit gold.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#091510',
      bgSurface: '#102119',
      bgElevated: '#183024',
      bgCardHeader: '#14291f',
      borderSubtle: '#274938',
      textPrimary: '#ecfdf5',
      textSecondary: '#a7f3d0',
      textMuted: '#6ee7b7',
      accentBrand: '#10b981',
      accentSecondary: '#f59e0b',
      accentSuccess: '#34d399',
      accentDanger: '#f87171',
      accentWarning: '#fbbf24',
    },
    typography: {
      displayFont: 'Fraunces',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'rounded',
      elevation: 'subtle',
      texture: 'noise',
      density: 'comfortable',
    },
  },
  {
    id: 'underdark-neon',
    name: 'Underdark Neon',
    author: 'Sidereroll',
    description: 'Pitch obsidian cavern with electric magenta and bioluminescent teal.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#07070c',
      bgSurface: '#10101a',
      bgElevated: '#19192a',
      bgCardHeader: '#161426',
      borderSubtle: '#2d294a',
      textPrimary: '#f8f7ff',
      textSecondary: '#c4b5fd',
      textMuted: '#8b83b8',
      accentBrand: '#ec4899',
      accentSecondary: '#14b8a6',
      accentSuccess: '#2dd4bf',
      accentDanger: '#fb7185',
      accentWarning: '#facc15',
    },
    typography: {
      displayFont: 'Space Grotesk',
      bodyFont: 'Inter',
      monoFont: 'Fira Code',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'sharp',
      elevation: 'elevated',
      texture: 'grid',
      density: 'compact',
    },
  },
  {
    id: 'icewind-frost',
    name: 'Icewind Frost',
    author: 'Sidereroll',
    description: 'Crisp glacial light slate with cobalt ice and silver trim.',
    colorScheme: 'light',
    builtIn: true,
    tokens: {
      bgBase: '#eef4fb',
      bgSurface: '#ffffff',
      bgElevated: '#e2ebf6',
      bgCardHeader: '#e8f0fa',
      borderSubtle: '#b8cae0',
      textPrimary: '#0f172a',
      textSecondary: '#334155',
      textMuted: '#64748b',
      accentBrand: '#1d4ed8',
      accentSecondary: '#0284c7',
      accentSuccess: '#15803d',
      accentDanger: '#dc2626',
      accentWarning: '#b45309',
    },
    typography: {
      displayFont: 'Inter',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'balanced',
      elevation: 'subtle',
      texture: 'none',
      density: 'comfortable',
    },
  },
  {
    id: 'high-contrast-tactical',
    name: 'High-Contrast Tactical',
    author: 'Sidereroll',
    description: 'WCAG AAA 7:1+ contrast dark mode with crisp borders and zero clutter.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#000000',
      bgSurface: '#0c0c0f',
      bgElevated: '#18181f',
      bgCardHeader: '#14141a',
      borderSubtle: '#525266',
      textPrimary: '#ffffff',
      textSecondary: '#e4e4e7',
      textMuted: '#b4b4c4',
      accentBrand: '#60a5fa',
      accentSecondary: '#fbbf24',
      accentSuccess: '#4ade80',
      accentDanger: '#f87171',
      accentWarning: '#facc15',
    },
    typography: {
      displayFont: 'Inter',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1.05,
    },
    surface: {
      radiusScale: 'sharp',
      elevation: 'flat',
      texture: 'none',
      density: 'comfortable',
    },
  },
  {
    id: 'solaris-guild',
    name: 'Solaris Guild',
    author: 'Sidereroll',
    description: 'Deep midnight navy with radiant solar gold, warm coral, and turquoise.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#070f21',
      bgSurface: '#0f1b33',
      bgElevated: '#172747',
      bgCardHeader: '#142442',
      borderSubtle: '#283f6b',
      textPrimary: '#f8fafc',
      textSecondary: '#cbd5e1',
      textMuted: '#94a3b8',
      accentBrand: '#f59e0b',
      accentSecondary: '#38bdf8',
      accentSuccess: '#2dd4bf',
      accentDanger: '#fb7185',
      accentWarning: '#fbbf24',
    },
    typography: {
      displayFont: 'Space Grotesk',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'balanced',
      elevation: 'elevated',
      texture: 'none',
      density: 'comfortable',
    },
  },
  {
    id: 'amethyst-citadel',
    name: 'Amethyst Citadel',
    author: 'Sidereroll',
    description: 'Royal plum-obsidian with luminous amethyst, rose-gold, and sky cyan.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#0e0a1a',
      bgSurface: '#18112b',
      bgElevated: '#241a3f',
      bgCardHeader: '#1f1636',
      borderSubtle: '#3c2d63',
      textPrimary: '#faf5ff',
      textSecondary: '#d8b4fe',
      textMuted: '#a78bfa',
      accentBrand: '#a855f7',
      accentSecondary: '#f472b6',
      accentSuccess: '#34d399',
      accentDanger: '#fb7185',
      accentWarning: '#fbbf24',
    },
    typography: {
      displayFont: 'Cinzel',
      bodyFont: 'Inter',
      monoFont: 'Fira Code',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'rounded',
      elevation: 'glass',
      texture: 'none',
      density: 'comfortable',
    },
  },
  {
    id: 'emerald-canopy',
    name: 'Emerald Canopy',
    author: 'Sidereroll',
    description: 'Vibrant botanical jade and sunlit teal with warm marigold highlights.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#071716',
      bgSurface: '#0d2624',
      bgElevated: '#153835',
      bgCardHeader: '#11302d',
      borderSubtle: '#225450',
      textPrimary: '#ecfdf5',
      textSecondary: '#99f6e4',
      textMuted: '#5eead4',
      accentBrand: '#14b8a6',
      accentSecondary: '#facc15',
      accentSuccess: '#4ade80',
      accentDanger: '#fb7185',
      accentWarning: '#fbbf24',
    },
    typography: {
      displayFont: 'Fraunces',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'rounded',
      elevation: 'elevated',
      texture: 'none',
      density: 'comfortable',
    },
  },
  {
    id: 'crimson-horizon',
    name: 'Crimson Horizon',
    author: 'Sidereroll',
    description: 'Volcanic indigo dusk with vivid sunset coral, amber gold, and electric cyan.',
    colorScheme: 'dark',
    builtIn: true,
    tokens: {
      bgBase: '#120b18',
      bgSurface: '#1d1226',
      bgElevated: '#2a1b36',
      bgCardHeader: '#241630',
      borderSubtle: '#472d59',
      textPrimary: '#fff7ed',
      textSecondary: '#fed7aa',
      textMuted: '#c4b5fd',
      accentBrand: '#f97316',
      accentSecondary: '#06b6d4',
      accentSuccess: '#4ade80',
      accentDanger: '#f43f5e',
      accentWarning: '#facc15',
    },
    typography: {
      displayFont: 'Space Grotesk',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'balanced',
      elevation: 'elevated',
      texture: 'none',
      density: 'comfortable',
    },
  },
  {
    id: 'beyond-classic',
    name: 'Beyond Classic',
    author: 'Sidereroll',
    description: 'Clean crimson-and-white light character sheet inspired by classic online sheets.',
    colorScheme: 'light',
    builtIn: true,
    tokens: {
      bgBase: '#f2f2f2',
      bgSurface: '#ffffff',
      bgElevated: '#f8f8f8',
      bgCardHeader: '#ececec',
      borderSubtle: '#d3d5d7',
      textPrimary: '#1c1e21',
      textSecondary: '#4a4e54',
      textMuted: '#666b72',
      accentBrand: '#c53131',
      accentSecondary: '#8b6508',
      accentSuccess: '#227a3e',
      accentDanger: '#b42318',
      accentWarning: '#9a6700',
      bgHover: '#f0f0f0',
      bgRail: '#eaeaea',
      borderAccent: '#c53131',
      accentBlue: '#1a5fa0',
      accentGold: '#a67c00',
      accentPurple: '#6f42c1',
      accentTeal: '#0f766e',
    },
    overrides: {
      topbarBg: '#f7f7f7',
      topbarBorder: '#c53131',
      consoleBg: '#f7f7f7',
      pillActiveBg: '#c53131',
      pillActiveBorder: '#a02626',
      btnPrimaryBg: '#c53131',
      btnPrimaryBorder: '#a02626',
      btnPrimaryText: '#ffffff',
      btnHoverBg: '#f0f0f0',
      btnInfoAccent: '#1a5fa0',
      btnSuccessAccent: '#227a3e',
      btnWarningAccent: '#9a6700',
      btnDangerAccent: '#c53131',
      btnPurpleAccent: '#6f42c1',
      btnTealAccent: '#0f766e',
      btnGoldAccent: '#a67c00',
      btnDiceAccent: '#c53131',
      econAction: '#c53131',
      econBonus: '#1a5fa0',
      econReaction: '#6f42c1',
      econFree: '#4a4e54',
      vitalAc: '#1c1e21',
      vitalInit: '#1c1e21',
      vitalSpeed: '#1c1e21',
      vitalSpell: '#6f42c1',
      vitalHp: '#227a3e',
      vitalTempHp: '#1a5fa0',
      passivePerc: '#1c1e21',
      passiveInv: '#1c1e21',
      passiveIns: '#1c1e21',
      skillExpertise: '#a67c00',
    },
    typography: {
      displayFont: 'Inter',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1,
    },
    surface: {
      radiusScale: 'balanced',
      elevation: 'subtle',
      texture: 'none',
      density: 'comfortable',
    },
  },
];

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  return [r, g, b];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const linear = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

export function computeContrastRatio(fgHex: string, bgHex: string): number {
  const fg = hexToRgb(fgHex);
  const bg = hexToRgb(bgHex);
  if (!fg || !bg) return 1;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function autoFixContrastHex(bgHex: string): string {
  const whiteRatio = computeContrastRatio('#ffffff', bgHex);
  const darkRatio = computeContrastRatio('#111827', bgHex);
  return whiteRatio >= darkRatio ? '#f8fafc' : '#111827';
}

/** Mixes a hex color with black (ratio = weight of original color, matching color-mix in tokens.css). */
export function darkenHex(hex: string, colorWeight = 0.82): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const w = Math.max(0, Math.min(1, colorWeight));
  const toHex = (n: number) => Math.round(n * w).toString(16).padStart(2, '0');
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
}

function mapDisplayFont(font: ThemeDisplayFont): string {
  switch (font) {
    case 'Cinzel':
      return "'Cinzel', Georgia, serif";
    case 'Fraunces':
      return "'Fraunces', Georgia, serif";
    case 'Space Grotesk':
      return "'Space Grotesk', system-ui, sans-serif";
    case 'System':
      return 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    default:
      return "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";
  }
}

function mapBodyFont(font: ThemeBodyFont): string {
  switch (font) {
    case 'Fraunces':
      return "'Fraunces', Georgia, serif";
    case 'System':
      return 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    default:
      return "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";
  }
}

function mapMonoFont(font: ThemeMonoFont): string {
  switch (font) {
    case 'Fira Code':
      return "'Fira Code', ui-monospace, monospace";
    case 'System Monospace':
      return 'ui-monospace, SFMono-Regular, Menlo, monospace';
    default:
      return "'JetBrains Mono', 'Fira Code', ui-monospace, monospace";
  }
}

function mapRadiusPx(scale: ThemeRadiusScale): { sm: string; md: string; lg: string } {
  switch (scale) {
    case 'sharp':
      return { sm: '2px', md: '3px', lg: '4px' };
    case 'rounded':
      return { sm: '6px', md: '11px', lg: '16px' };
    case 'pill':
      return { sm: '8px', md: '14px', lg: '20px' };
    default:
      return { sm: '4px', md: '7px', lg: '10px' };
  }
}

/**
 * The theme for a Light / Dark choice: the current one when it already is that scheme, else the default
 * light (Parchment Grimoire) or dark (Obsidian Forge) theme. A theme sets every colour, so the scheme can
 * only change by changing the theme.
 */
export function themeForScheme(current: ThemeDefinition, scheme: 'light' | 'dark'): ThemeDefinition {
  if (current.colorScheme === scheme) return current;
  const id = scheme === 'light' ? 'parchment-grimoire' : 'obsidian-forge';
  return BUILTIN_THEMES.find((t) => t.id === id) ?? BUILTIN_THEMES.find((t) => t.colorScheme === scheme) ?? current;
}

export function applyThemeToDocument(theme: ThemeDefinition): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const { tokens, typography, surface } = theme;
  const radii = mapRadiusPx(surface.radiusScale);

  const vars: Record<string, string> = {
    '--bg-base': tokens.bgBase,
    '--bg-surface': tokens.bgSurface,
    '--bg-elevated': tokens.bgElevated,
    '--bg-hover': tokens.bgHover ?? tokens.bgElevated,
    '--bg-card-header': tokens.bgCardHeader,
    '--bg-rail': tokens.bgRail ?? tokens.bgBase,
    '--border-subtle': tokens.borderSubtle,
    '--border-accent': tokens.borderAccent ?? tokens.accentBrand,
    '--text-primary': tokens.textPrimary,
    '--text-secondary': tokens.textSecondary,
    '--text-muted': tokens.textMuted,
    '--accent-brand': tokens.accentBrand,
    '--on-accent-brand': autoFixContrastHex(darkenHex(tokens.accentBrand, 0.82)),
    '--accent-blue': tokens.accentBlue ?? tokens.accentBrand,
    '--accent-gold': tokens.accentGold ?? tokens.accentSecondary,
    '--accent-amber': tokens.accentWarning,
    '--accent-green': tokens.accentSuccess,
    '--accent-red': tokens.accentDanger,
    '--accent-purple': tokens.accentPurple ?? tokens.accentSecondary,
    '--scrollbar-track': tokens.bgBase,
    '--scrollbar-thumb': tokens.borderSubtle,
    '--font-display': mapDisplayFont(typography.displayFont),
    '--font-sans': mapBodyFont(typography.bodyFont),
    '--font-mono': mapMonoFont(typography.monoFont),
    '--font-scale': String(Math.max(0.85, Math.min(1.25, typography.fontScale || 1))),
    '--radius-sm': radii.sm,
    '--radius-md': radii.md,
    '--radius-lg': radii.lg,
    '--density': surface.density,
  };

  for (const [k, v] of Object.entries(vars)) {
    root.style.setProperty(k, v);
  }

  for (const [tokenKey, cssVar] of OPTIONAL_TOKEN_CSS_VARS) {
    const val = tokens[tokenKey];
    if (tokenKey === 'accentTeal' || tokenKey === 'accentMagenta') {
      if (val) root.style.setProperty(cssVar, val);
      else root.style.removeProperty(cssVar);
    }
  }

  for (const key of THEME_OVERRIDE_KEYS) {
    const cssVar = THEME_OVERRIDE_CSS_VARS[key];
    const val = theme.overrides?.[key];
    if (val) root.style.setProperty(cssVar, val);
    else root.style.removeProperty(cssVar);
  }

  root.dataset.themeId = theme.id;
  root.dataset.density = surface.density;
  root.dataset.elevation = surface.elevation;
  root.dataset.texture = surface.texture;
  root.dataset.radius = surface.radiusScale;

  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = theme.colorScheme;
  }

  try {
    localStorage.setItem(ACTIVE_THEME_STORAGE_KEY, theme.id);
  } catch {
    // Ignore storage errors
  }
}

export function readStoredActiveThemeId(): string {
  try {
    return localStorage.getItem(ACTIVE_THEME_STORAGE_KEY) || BUILTIN_THEMES[0]!.id;
  } catch {
    return BUILTIN_THEMES[0]!.id;
  }
}

const VALID_DENSITIES = new Set(['compact', 'comfortable', 'spacious']);
const VALID_ELEVATIONS = new Set(['flat', 'subtle', 'elevated']);
const VALID_TEXTURES = new Set(['none', 'grain', 'parchment']);
const VALID_RADII = new Set(['sharp', 'rounded', 'pill']);
const VALID_DISPLAY_FONTS = new Set(['cinzel', 'serif', 'sans', 'mono']);
const VALID_BODY_FONTS = new Set(['inter', 'serif', 'sans', 'system']);
const VALID_MONO_FONTS = new Set(['jetbrains', 'mono', 'system']);
const SAFE_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

function sanitizeStoredTheme(item: unknown): ThemeDefinition | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const raw = item as Record<string, unknown>;
  if (typeof raw.id !== 'string' || !raw.id.trim() || typeof raw.name !== 'string' || !raw.name.trim()) return null;
  if (!raw.tokens || typeof raw.tokens !== 'object' || Array.isArray(raw.tokens)) return null;
  if (!raw.typography || typeof raw.typography !== 'object' || Array.isArray(raw.typography)) return null;
  if (!raw.surface || typeof raw.surface !== 'object' || Array.isArray(raw.surface)) return null;

  const fallback = BUILTIN_THEMES[0]!;
  const rawTokens = raw.tokens as Record<string, unknown>;
  const safeHex = (val: unknown, fb: string): string =>
    typeof val === 'string' && SAFE_COLOR_RE.test(val.trim()) ? val.trim() : fb;
  const optHex = (val: unknown): string | undefined =>
    typeof val === 'string' && SAFE_COLOR_RE.test(val.trim()) ? val.trim() : undefined;

  const tokens: ThemeDefinition['tokens'] = {
    bgBase: safeHex(rawTokens.bgBase, fallback.tokens.bgBase),
    bgSurface: safeHex(rawTokens.bgSurface, fallback.tokens.bgSurface),
    bgElevated: safeHex(rawTokens.bgElevated, fallback.tokens.bgElevated),
    bgCardHeader: safeHex(rawTokens.bgCardHeader, fallback.tokens.bgCardHeader),
    borderSubtle: safeHex(rawTokens.borderSubtle, fallback.tokens.borderSubtle),
    textPrimary: safeHex(rawTokens.textPrimary, fallback.tokens.textPrimary),
    textSecondary: safeHex(rawTokens.textSecondary, fallback.tokens.textSecondary),
    textMuted: safeHex(rawTokens.textMuted, fallback.tokens.textMuted),
    accentBrand: safeHex(rawTokens.accentBrand, fallback.tokens.accentBrand),
    accentSecondary: safeHex(rawTokens.accentSecondary, fallback.tokens.accentSecondary),
    accentSuccess: safeHex(rawTokens.accentSuccess, fallback.tokens.accentSuccess),
    accentWarning: safeHex(rawTokens.accentWarning, fallback.tokens.accentWarning),
    accentDanger: safeHex(rawTokens.accentDanger, fallback.tokens.accentDanger),
    ...(optHex(rawTokens.bgHover) ? { bgHover: optHex(rawTokens.bgHover) } : {}),
    ...(optHex(rawTokens.bgRail) ? { bgRail: optHex(rawTokens.bgRail) } : {}),
    ...(optHex(rawTokens.borderAccent) ? { borderAccent: optHex(rawTokens.borderAccent) } : {}),
    ...(optHex(rawTokens.accentBlue) ? { accentBlue: optHex(rawTokens.accentBlue) } : {}),
    ...(optHex(rawTokens.accentGold) ? { accentGold: optHex(rawTokens.accentGold) } : {}),
    ...(optHex(rawTokens.accentPurple) ? { accentPurple: optHex(rawTokens.accentPurple) } : {}),
    ...(optHex(rawTokens.accentTeal) ? { accentTeal: optHex(rawTokens.accentTeal) } : {}),
    ...(optHex(rawTokens.accentMagenta) ? { accentMagenta: optHex(rawTokens.accentMagenta) } : {}),
  };

  const rawTypo = raw.typography as Record<string, unknown>;
  const fontScale =
    typeof rawTypo.fontScale === 'number' && Number.isFinite(rawTypo.fontScale)
      ? Math.max(0.85, Math.min(1.25, rawTypo.fontScale))
      : fallback.typography.fontScale;
  const typography: ThemeDefinition['typography'] = {
    displayFont: (VALID_DISPLAY_FONTS.has(String(rawTypo.displayFont))
      ? rawTypo.displayFont
      : fallback.typography.displayFont) as ThemeDefinition['typography']['displayFont'],
    bodyFont: (VALID_BODY_FONTS.has(String(rawTypo.bodyFont))
      ? rawTypo.bodyFont
      : fallback.typography.bodyFont) as ThemeDefinition['typography']['bodyFont'],
    monoFont: (VALID_MONO_FONTS.has(String(rawTypo.monoFont))
      ? rawTypo.monoFont
      : fallback.typography.monoFont) as ThemeDefinition['typography']['monoFont'],
    fontScale,
  };

  const rawSurf = raw.surface as Record<string, unknown>;
  const surface: ThemeDefinition['surface'] = {
    density: (VALID_DENSITIES.has(String(rawSurf.density))
      ? rawSurf.density
      : fallback.surface.density) as ThemeDefinition['surface']['density'],
    elevation: (VALID_ELEVATIONS.has(String(rawSurf.elevation))
      ? rawSurf.elevation
      : fallback.surface.elevation) as ThemeDefinition['surface']['elevation'],
    texture: (VALID_TEXTURES.has(String(rawSurf.texture))
      ? rawSurf.texture
      : fallback.surface.texture) as ThemeDefinition['surface']['texture'],
    radiusScale: (VALID_RADII.has(String(rawSurf.radiusScale))
      ? rawSurf.radiusScale
      : fallback.surface.radiusScale) as ThemeDefinition['surface']['radiusScale'],
  };

  const overrides: NonNullable<ThemeDefinition['overrides']> = {};
  if (raw.overrides && typeof raw.overrides === 'object' && !Array.isArray(raw.overrides)) {
    const rawOv = raw.overrides as Record<string, unknown>;
    for (const key of THEME_OVERRIDE_KEYS) {
      const hex = optHex(rawOv[key]);
      if (hex) overrides[key] = hex;
    }
  }

  return {
    id: raw.id.trim().slice(0, 80),
    name: raw.name.trim().slice(0, 80),
    colorScheme: raw.colorScheme === 'light' ? 'light' : 'dark',
    builtIn: false,
    tokens,
    typography,
    surface,
    ...(Object.keys(overrides).length > 0 ? { overrides } : {}),
  };
}

export function readStoredCustomThemes(): ThemeDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeStoredTheme)
      .filter((t): t is ThemeDefinition => t !== null);
  } catch {
    return [];
  }
}

export function saveCustomThemes(themes: ThemeDefinition[]): void {
  try {
    localStorage.setItem(CUSTOM_THEMES_STORAGE_KEY, JSON.stringify(themes));
  } catch {
    // Ignore storage errors
  }
}
