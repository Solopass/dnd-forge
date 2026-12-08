import { describe, expect, it } from 'vitest';
import { isRollableExpression } from '../dice';
import { BUILTIN_THEMES, themeForScheme } from '../themes';

describe('dice tray input', () => {
  it('accepts dice math', () => {
    for (const ok of ['1d20+5', '2d6 + 1d4 + 3', '4d6kh3', 'd20', '10', '2d20kl1', '-1d4+2', '1d20-1']) {
      expect(isRollableExpression(ok), ok).toBe(true);
    }
  });
  it('refuses anything else instead of rolling it as 0', () => {
    for (const bad of ['', '   ', 'banana', '2d6+', 'd', '1d0', '1d20+abc', '2x4', '1d20++5', '999d6', '1d5000', 'DROP TABLE']) {
      expect(isRollableExpression(bad), bad).toBe(false);
    }
  });
});

describe('Light / Dark picks a theme of that kind', () => {
  const dark = BUILTIN_THEMES.find((t) => t.id === 'obsidian-forge')!;
  const light = BUILTIN_THEMES.find((t) => t.id === 'parchment-grimoire')!;
  const otherLight = BUILTIN_THEMES.find((t) => t.colorScheme === 'light' && t.id !== light.id)!;
  it('switches to the default light or dark theme', () => {
    expect(themeForScheme(dark, 'light').id).toBe('parchment-grimoire');
    expect(themeForScheme(light, 'dark').id).toBe('obsidian-forge');
    expect(themeForScheme(dark, 'light').colorScheme).toBe('light');
  });
  it('keeps a theme that already is that kind', () => {
    expect(themeForScheme(otherLight, 'light')).toBe(otherLight);
    expect(themeForScheme(dark, 'dark')).toBe(dark);
  });
});
