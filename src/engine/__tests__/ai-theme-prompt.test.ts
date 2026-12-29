import { describe, expect, it } from 'vitest';
import {
  buildAiThemePrompt,
  isAllowedLocalOrHttpsEndpoint,
  parseAiThemeResponse,
} from '../ai-theme-prompt';
import { BUILTIN_THEMES } from '../themes';
import { BUILTIN_LAYOUT_PRESETS } from '../layout-engine';
import { encodeSetupShareCode } from '../setup-sharing';

describe('ai-theme-prompt', () => {
  it('builds prompts for theme, layout, and both', () => {
    const themePrompt = buildAiThemePrompt({
      description: 'Cozy tavern parchment',
      target: 'theme',
      moods: ['Warm', 'Parchment'],
      colorScheme: 'light',
    });
    expect(themePrompt).toContain('Cozy tavern parchment');
    expect(themePrompt).toContain('Warm, Parchment');
    expect(themePrompt).toContain('light colorScheme');
    expect(themePrompt).toContain('"overrides"');

    const layoutPrompt = buildAiThemePrompt({
      description: 'Compact combat HUD',
      target: 'layout',
    });
    expect(layoutPrompt).toContain('Allowed widget ids:');
    expect(layoutPrompt).toContain('"widgets"');

    const bothPrompt = buildAiThemePrompt({
      description: 'Arcane violet glass',
      target: 'both',
    });
    expect(bothPrompt).toContain('"theme"');
    expect(bothPrompt).toContain('"layout"');
  });

  it('parses fenced markdown JSON with theme and overrides', () => {
    const raw = `Here is your theme:\n\`\`\`json\n${JSON.stringify({
      name: 'Emerald Tavern',
      colorScheme: 'dark',
      tokens: {
        bgBase: '#0b1410',
        bgSurface: '#12211a',
        bgElevated: '#1b3026',
        bgCardHeader: '#162920',
        borderSubtle: '#2a4a3a',
        textPrimary: '#ecfdf5',
        textSecondary: '#a7f3d0',
        textMuted: '#6ee7b7',
        accentBrand: '#10b981',
        accentSecondary: '#f59e0b',
        accentSuccess: '#34d399',
        accentDanger: '#f87171',
        accentWarning: '#fbbf24',
      },
      overrides: {
        btnDiceAccent: '#d946ef',
        badKey: '#000000',
      },
    })}\n\`\`\`\nEnjoy!`;

    const res = parseAiThemeResponse(raw);
    expect(res.theme?.name).toBe('Emerald Tavern');
    expect(res.theme?.overrides).toEqual({ btnDiceAccent: '#d946ef' });
    expect(res.contrastRatio).toBeGreaterThan(7);
    expect(res.warnings).toEqual([]);
  });

  it('warns on low contrast and imports FORGE-UI share codes', () => {
    const lowContrast = parseAiThemeResponse(
      JSON.stringify({
        name: 'Hard To Read',
        colorScheme: 'dark',
        tokens: {
          ...BUILTIN_THEMES[0]!.tokens,
          bgSurface: '#222222',
          textPrimary: '#333333',
        },
      })
    );
    expect(lowContrast.contrastRatio).toBeLessThan(4.5);
    expect(lowContrast.warnings.length).toBeGreaterThan(0);

    const share = encodeSetupShareCode({
      schema: 'dnd-forge-setup-v1',
      name: 'Shared Test',
      exportedAt: new Date().toISOString(),
      theme: BUILTIN_THEMES[0]!,
      layout: BUILTIN_LAYOUT_PRESETS[0]!,
    });
    const decoded = parseAiThemeResponse(share);
    expect(decoded.theme?.name).toBe(BUILTIN_THEMES[0]!.name);
    expect(decoded.layout?.id).toBe(BUILTIN_LAYOUT_PRESETS[0]!.id);
  });

  it('validates endpoint URLs safely', () => {
    expect(isAllowedLocalOrHttpsEndpoint('http://127.0.0.1:11440/v1')).toBe(true);
    expect(isAllowedLocalOrHttpsEndpoint('http://localhost:1234/v1')).toBe(true);
    expect(isAllowedLocalOrHttpsEndpoint('https://api.example.com/v1')).toBe(true);
    expect(isAllowedLocalOrHttpsEndpoint('http://evil.example.com/v1')).toBe(false);
    expect(isAllowedLocalOrHttpsEndpoint('not-a-url')).toBe(false);
  });
});
