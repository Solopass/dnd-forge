export type ThemeDisplayFont = 'Inter' | 'Cinzel' | 'Fraunces' | 'Space Grotesk' | 'System';
export type ThemeBodyFont = 'Inter' | 'Fraunces' | 'System';
export type ThemeMonoFont = 'JetBrains Mono' | 'Fira Code' | 'System Monospace';

export type ThemeRadiusScale = 'sharp' | 'balanced' | 'rounded' | 'pill';
export type ThemeElevation = 'flat' | 'subtle' | 'elevated' | 'glass';
export type ThemeTexture = 'none' | 'parchment' | 'grid' | 'noise';
export type ThemeDensity = 'compact' | 'comfortable' | 'spacious';

export interface ThemeTokens {
  bgBase: string;
  bgSurface: string;
  bgElevated: string;
  bgCardHeader: string;
  borderSubtle: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentBrand: string;
  accentSecondary: string;
  accentSuccess: string;
  accentDanger: string;
  accentWarning: string;
  /* Optional extended tokens (backward-compatible) */
  bgHover?: string;
  bgRail?: string;
  borderAccent?: string;
  accentBlue?: string;
  accentGold?: string;
  accentPurple?: string;
  accentTeal?: string;
  accentMagenta?: string;
}

/**
 * Per-element CSS custom property overrides so players can recolor
 * any button, ability tile, action band, vital box, or chrome region.
 */
export type ThemeOverrideKey =
  | 'topbarBg'
  | 'topbarBorder'
  | 'consoleBg'
  | 'pillActiveBg'
  | 'pillActiveBorder'
  | 'btnPrimaryBg'
  | 'btnPrimaryBorder'
  | 'btnPrimaryText'
  | 'btnHoverBg'
  | 'btnInfoAccent'
  | 'btnSuccessAccent'
  | 'btnWarningAccent'
  | 'btnDangerAccent'
  | 'btnPurpleAccent'
  | 'btnTealAccent'
  | 'btnGoldAccent'
  | 'btnDiceAccent'
  | 'abStr'
  | 'abDex'
  | 'abCon'
  | 'abInt'
  | 'abWis'
  | 'abCha'
  | 'econAction'
  | 'econBonus'
  | 'econReaction'
  | 'econFree'
  | 'vitalAc'
  | 'vitalInit'
  | 'vitalSpeed'
  | 'vitalSpell'
  | 'vitalHp'
  | 'vitalTempHp'
  | 'passivePerc'
  | 'passiveInv'
  | 'passiveIns'
  | 'skillExpertise';

export type ThemeOverrides = Partial<Record<ThemeOverrideKey, string>>;

export interface ThemeTypography {
  displayFont: ThemeDisplayFont;
  bodyFont: ThemeBodyFont;
  monoFont: ThemeMonoFont;
  fontScale: number; // 0.9 to 1.2
}

export interface ThemeSurfaceStyle {
  radiusScale: ThemeRadiusScale;
  elevation: ThemeElevation;
  texture: ThemeTexture;
  density: ThemeDensity;
}

export interface ThemeDefinition {
  id: string;
  name: string;
  author?: string;
  description?: string;
  colorScheme: 'dark' | 'light';
  builtIn?: boolean;
  tokens: ThemeTokens;
  overrides?: ThemeOverrides;
  typography: ThemeTypography;
  surface: ThemeSurfaceStyle;
}
