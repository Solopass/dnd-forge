import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../layout-engine';
import { BUILTIN_THEMES } from '../themes';
import {
  decodeSetupShareCode,
  encodeSetupShareCode,
  sanitizeHouseRules,
  sanitizeThemeDefinition,
  type DndForgeSetupBundle,
} from '../setup-sharing';

describe('setup-sharing', () => {
  const validBundle: DndForgeSetupBundle = {
    schema: 'dnd-forge-setup-v1',
    name: 'Test Setup',
    exportedAt: '2027-01-01T00:00:00.000Z',
    theme: BUILTIN_THEMES[0]!,
    layout: BUILTIN_LAYOUT_PRESETS[0]!,
    layoutBase: 'modular',
    uiSize: 110,
  };

  it('round-trips a valid FORGE-UI bundle with layoutBase and uiSize', () => {
    const code = encodeSetupShareCode(validBundle);
    expect(code.startsWith('FORGE-UI:')).toBe(true);
    const decoded = decodeSetupShareCode(code);
    expect(decoded.name).toBe('Test Setup');
    expect(decoded.layoutBase).toBe('modular');
    expect(decoded.uiSize).toBe(110);
    expect(decoded.theme.id).toBe(validBundle.theme.id);
    expect(decoded.layout.widgets.length).toBeGreaterThan(0);
  });

  it('rejects oversized setup share codes', () => {
    const huge = `FORGE-UI:${'A'.repeat(100_005)}`;
    expect(() => decodeSetupShareCode(huge)).toThrow(/too large/i);
  });

  it('rejects malformed base64 and invalid JSON', () => {
    expect(() => decodeSetupShareCode('FORGE-UI:%%%not-base64%%%')).toThrow(/invalid or corrupted/i);
    expect(() => decodeSetupShareCode('{not valid json')).toThrow(/invalid or corrupted/i);
  });

  it('rejects payloads missing theme or layout', () => {
    expect(() => decodeSetupShareCode(JSON.stringify({ name: 'Incomplete' }))).toThrow(/missing theme or layout/i);
    expect(() => decodeSetupShareCode(JSON.stringify({ theme: validBundle.theme }))).toThrow(/missing theme or layout/i);
  });

  it('sanitizes unsafe theme tokens, unknown layoutBase, out-of-range uiSize, and invalid houseRules', () => {
    const dirtyJson = JSON.stringify({
      name: '  Dirty Setup  ',
      theme: {
        id: 'bad id!@#',
        colorScheme: 'neon',
        tokens: {
          bgBase: 'javascript:alert(1)',
          accentBrand: '#12ab34',
        },
        typography: {
          displayFont: 'Comic Sans',
          fontScale: 99,
        },
        surface: {
          density: 'ultra-mega',
        },
      },
      layout: validBundle.layout,
      layoutBase: 'unknown-base',
      uiSize: 500,
      houseRules: {
        __proto__: { polluted: true },
        unknownRule: 'yes',
      },
    });

    const decoded = decodeSetupShareCode(dirtyJson);
    expect(decoded.name).toBe('Dirty Setup');
    expect(decoded.theme.id).toBe('bad-id---');
    expect(decoded.theme.colorScheme).toBe('dark');
    expect(decoded.theme.tokens.bgBase).toBe(BUILTIN_THEMES[0]!.tokens.bgBase);
    expect(decoded.theme.tokens.accentBrand).toBe('#12ab34');
    expect(decoded.theme.typography.displayFont).toBe('Inter');
    expect(decoded.theme.typography.fontScale).toBe(1.25);
    expect(decoded.theme.surface.density).toBe('comfortable');
    expect(decoded.layoutBase).toBeUndefined();
    expect(decoded.uiSize).toBeLessThanOrEqual(130);
    expect(decoded.houseRules).toBeUndefined();
    expect(sanitizeHouseRules('not-an-object')).toBeUndefined();
    expect(sanitizeThemeDefinition({}).name).toBe('Custom Theme');
  });
});
