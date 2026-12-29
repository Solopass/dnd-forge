// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  applyThemeToDocument,
  BUILTIN_THEMES,
  resetAllThemeOverrides,
  resetThemeOverride,
} from '../themes';
import { sanitizeThemeDefinition, sanitizeThemeOverrides } from '../setup-sharing';

describe('theme overrides & extended tokens', () => {
  it('applies extended tokens and element overrides, then clears stale overrides on switch', () => {
    const base = BUILTIN_THEMES[0]!;
    const custom = {
      ...base,
      id: 'custom-test',
      tokens: {
        ...base.tokens,
        accentTeal: '#14b8a6',
        accentMagenta: '#e879f9',
      },
      overrides: {
        btnInfoAccent: '#38bdf8',
        abStr: '#ef4444',
        vitalAc: '#fbbf24',
      },
    };

    applyThemeToDocument(custom);
    const style = document.documentElement.style;
    expect(style.getPropertyValue('--accent-teal')).toBe('#14b8a6');
    expect(style.getPropertyValue('--accent-magenta')).toBe('#e879f9');
    expect(style.getPropertyValue('--btn-info-accent')).toBe('#38bdf8');
    expect(style.getPropertyValue('--ab-str')).toBe('#ef4444');
    expect(style.getPropertyValue('--vital-ac')).toBe('#fbbf24');

    applyThemeToDocument(base);
    expect(style.getPropertyValue('--accent-teal')).toBe('');
    expect(style.getPropertyValue('--accent-magenta')).toBe('');
    expect(style.getPropertyValue('--btn-info-accent')).toBe('');
    expect(style.getPropertyValue('--ab-str')).toBe('');
    expect(style.getPropertyValue('--vital-ac')).toBe('');
  });

  it('resets a single override or all overrides cleanly', () => {
    const base = BUILTIN_THEMES[0]!;
    const withOverrides = {
      ...base,
      overrides: { btnInfoAccent: '#112233', abDex: '#22cc88' },
    };
    const afterOne = resetThemeOverride(withOverrides, 'btnInfoAccent');
    expect(afterOne.overrides).toEqual({ abDex: '#22cc88' });

    const afterLast = resetThemeOverride(afterOne, 'abDex');
    expect(afterLast.overrides).toBeUndefined();

    const afterAll = resetAllThemeOverrides(withOverrides);
    expect(afterAll.overrides).toBeUndefined();
  });

  it('sanitizes valid hex overrides and drops invalid keys or CSS injection values', () => {
    const cleaned = sanitizeThemeOverrides({
      btnInfoAccent: '#00aaff',
      abStr: 'red; background:url(x)',
      unknownKey: '#ffffff',
    });
    expect(cleaned).toEqual({ btnInfoAccent: '#00aaff' });

    const theme = sanitizeThemeDefinition({
      name: 'Sanitized',
      tokens: {
        ...BUILTIN_THEMES[0]!.tokens,
        accentTeal: '#00ccbb',
      },
      overrides: {
        econAction: '#3366ff',
        topbarBg: 'javascript:alert(1)',
      },
    });
    expect(theme.tokens.accentTeal).toBe('#00ccbb');
    expect(theme.overrides).toEqual({ econAction: '#3366ff' });
  });

  it('computes --on-accent-brand against the darkened primary button fill', () => {
    const base = BUILTIN_THEMES[0]!;
    // #ff4d5e darkened by 18% black is dark enough to need light text (#f8fafc)
    applyThemeToDocument({ ...base, tokens: { ...base.tokens, accentBrand: '#ff4d5e' } });
    expect(document.documentElement.style.getPropertyValue('--on-accent-brand')).toBe('#f8fafc');

    // Bright yellow darkened by 18% black still needs dark text (#111827)
    applyThemeToDocument({ ...base, tokens: { ...base.tokens, accentBrand: '#fde047' } });
    expect(document.documentElement.style.getPropertyValue('--on-accent-brand')).toBe('#111827');
  });
});
