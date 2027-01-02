import { ThemeDefinition, ThemeSurfaceStyle, ThemeTypography } from '../types/theme';

export interface UiStylePreset {
  id: string;
  name: string;
  description: string;
  typography: ThemeTypography;
  surface: ThemeSurfaceStyle;
}

/**
 * Orthogonal UI feel presets: adjust fonts, font scale, corner radius,
 * elevation, texture, and density WITHOUT touching any color tokens or overrides.
 */
export const BUILTIN_UI_STYLES: UiStylePreset[] = [
  {
    id: 'clean-sheet',
    name: 'Clean Sheet',
    description: 'Crisp sans-serif layout with balanced corners and subtle card depth.',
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
    id: 'sharp-tactical',
    name: 'Sharp Tactical',
    description: 'Compact, high-density VTT layout with sharp corners and a subtle grid.',
    typography: {
      displayFont: 'Space Grotesk',
      bodyFont: 'Inter',
      monoFont: 'Fira Code',
      fontScale: 0.95,
    },
    surface: {
      radiusScale: 'sharp',
      elevation: 'flat',
      texture: 'grid',
      density: 'compact',
    },
  },
  {
    id: 'soft-tabletop',
    name: 'Soft Tabletop',
    description: 'Warm editorial headings with rounded cards and gentle elevation.',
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
    id: 'grimoire-tome',
    name: 'Grimoire Tome',
    description: 'Classic fantasy serif display headings over a soft parchment texture.',
    typography: {
      displayFont: 'Cinzel',
      bodyFont: 'Fraunces',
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
    id: 'large-accessible',
    name: 'Large & Accessible',
    description: 'Roomier spacing, larger text (115%), flat surfaces, and crisp borders.',
    typography: {
      displayFont: 'Inter',
      bodyFont: 'Inter',
      monoFont: 'JetBrains Mono',
      fontScale: 1.15,
    },
    surface: {
      radiusScale: 'sharp',
      elevation: 'flat',
      texture: 'none',
      density: 'spacious',
    },
  },
];

/** Applies typography and surface feel from a preset while preserving all colors and overrides. */
export function applyUiStyleToTheme(theme: ThemeDefinition, style: UiStylePreset): ThemeDefinition {
  return {
    ...theme,
    typography: { ...style.typography },
    surface: { ...style.surface },
  };
}

/** Returns true when a theme's current typography and surface match the given UI style preset. */
export function matchesUiStyle(theme: ThemeDefinition, style: UiStylePreset): boolean {
  return (
    theme.typography.displayFont === style.typography.displayFont &&
    theme.typography.bodyFont === style.typography.bodyFont &&
    theme.typography.monoFont === style.typography.monoFont &&
    Math.abs((theme.typography.fontScale || 1) - style.typography.fontScale) < 0.001 &&
    theme.surface.radiusScale === style.surface.radiusScale &&
    theme.surface.elevation === style.surface.elevation &&
    theme.surface.texture === style.surface.texture &&
    theme.surface.density === style.surface.density
  );
}
