import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES, computeContrastRatio } from '../themes';
import { BUILTIN_LAYOUT_PRESETS, normalizeLayoutConfig } from '../layout-engine';
import { BUILTIN_PRESETS, cleanPreset, decodePresetText, encodePresetCode } from '../layout-preset';
import { applyUiStyleToTheme, BUILTIN_UI_STYLES, matchesUiStyle } from '../ui-styles';

describe('orthogonal UI style presets', () => {
  it('updates typography and surface without changing color tokens or overrides', () => {
    const base = BUILTIN_THEMES.find((t) => t.id === 'beyond-classic');
    expect(base).toBeDefined();

    for (const style of BUILTIN_UI_STYLES) {
      const next = applyUiStyleToTheme(base!, style);
      expect(next.tokens).toEqual(base!.tokens);
      expect(next.overrides).toEqual(base!.overrides);
      expect(next.colorScheme).toBe(base!.colorScheme);
      expect(matchesUiStyle(next, style)).toBe(true);
    }
  });

  it('ships Beyond Classic built-in theme with AA+ text contrast', () => {
    const beyond = BUILTIN_THEMES.find((t) => t.id === 'beyond-classic');
    expect(beyond?.builtIn).toBe(true);
    expect(beyond?.colorScheme).toBe('light');
    expect(computeContrastRatio(beyond!.tokens.textPrimary, beyond!.tokens.bgSurface)).toBeGreaterThanOrEqual(7);
    expect(computeContrastRatio(beyond!.tokens.textSecondary, beyond!.tokens.bgSurface)).toBeGreaterThanOrEqual(4.5);
    expect(computeContrastRatio(beyond!.tokens.textMuted, beyond!.tokens.bgSurface)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps balanced commander at index 0 and adds Simple to Power presets with valid tiers', () => {
    expect(BUILTIN_LAYOUT_PRESETS[0]!.id).toBe('layout-balanced-commander');
    const tiers = new Set(BUILTIN_LAYOUT_PRESETS.map((l) => l.tier));
    expect(tiers.has('simple')).toBe(true);
    expect(tiers.has('standard')).toBe(true);
    expect(tiers.has('tactical')).toBe(true);
    expect(tiers.has('power')).toBe(true);
    expect(tiers.has('dm')).toBe(true);

    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const norm = normalizeLayoutConfig(preset);
      expect(norm.tier).toBe(preset.tier);
      expect(norm.widgets.some((w) => w.visible)).toBe(true);
    }
  });

  it('preserves tier metadata across LayoutPreset encode/decode round-trip', () => {
    const focus = BUILTIN_PRESETS.find((p) => p.id === 'builtin-classic-focus');
    const compact = BUILTIN_PRESETS.find((p) => p.id === 'builtin-unified-compact');
    expect(focus?.tier).toBe('simple');
    expect(compact?.tier).toBe('power');

    for (const preset of [focus!, compact!]) {
      const decoded = decodePresetText(encodePresetCode(preset));
      expect(decoded.tier).toBe(preset.tier);
    }
    expect(cleanPreset({ name: 'Bad tier', base: 'classic', tier: 'invalid' })?.tier).toBeUndefined();
  });

  it('sanitizes and round-trips optional layoutBase and uiSize in setup share codes', async () => {
    const { decodeSetupShareCode, encodeSetupShareCode } = await import('../setup-sharing');
    const theme = BUILTIN_THEMES.find((t) => t.id === 'beyond-classic')!;
    const layout = BUILTIN_LAYOUT_PRESETS[0]!;

    const withMeta = decodeSetupShareCode(
      encodeSetupShareCode({
        schema: 'dnd-forge-setup-v1',
        name: 'With Meta',
        exportedAt: '2027-01-01T00:00:00.000Z',
        theme,
        layout,
        layoutBase: 'modular',
        uiSize: 112,
      })
    );
    expect(withMeta.layoutBase).toBe('modular');
    expect(withMeta.uiSize).toBe(112);

    const legacy = decodeSetupShareCode(
      encodeSetupShareCode({
        schema: 'dnd-forge-setup-v1',
        name: 'Legacy',
        exportedAt: '2027-01-01T00:00:00.000Z',
        theme,
        layout,
      })
    );
    expect(legacy.layoutBase).toBeUndefined();
    expect(legacy.uiSize).toBeUndefined();
  });
});
