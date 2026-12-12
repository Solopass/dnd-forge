import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PRESETS,
  cleanPreset,
  cleanPresetName,
  decodePresetText,
  encodePresetCode,
  MAX_PRESET_BYTES,
  presetFileText,
  presetFromSavedLayout,
  presetShownBlocks,
  standardPreset,
  type LayoutPreset,
} from '../layout-preset';
import { BUILTIN_LAYOUT_PRESETS, normalizeLayoutConfig } from '../layout-engine';
import { defaultColumnLayout, moveBlock, normalizeColumnLayout, setBlockHidden } from '../column-layout';
import { decodeSetupShareCode, encodeSetupShareCode, sanitizeHouseRules, sanitizeThemeDefinition } from '../setup-sharing';
import { BUILTIN_THEMES } from '../themes';
import { RULESET_2024_DEFAULTS } from '../ruleset-config';

const b64 = (o: unknown) => btoa(unescape(encodeURIComponent(JSON.stringify(o))));

function savedClassic(): LayoutPreset {
  let cfg = defaultColumnLayout('classic');
  cfg = moveBlock('classic', cfg, 'skills', -1);
  cfg = setBlockHidden('classic', cfg, 'resources', true);
  cfg = { ...cfg, rightWidth: 400, strip: 'big' };
  return cleanPreset({ id: 'lp-test', name: 'Mine', base: 'classic', size: 110, columns: cfg }, { keepId: true })!;
}

describe('layout presets: round trip', () => {
  it('a classic preset survives code and file', () => {
    const p = savedClassic();
    const viaCode = decodePresetText(encodePresetCode(p));
    const viaFile = decodePresetText(presetFileText(p));
    for (const back of [viaCode, viaFile]) {
      expect(back.id).not.toBe(p.id); // always a fresh local id
      expect({ ...back, id: p.id }).toEqual(p);
    }
  });

  it('a modular preset survives the code', () => {
    const src = cleanPreset({ id: 'lp-m', name: 'Wide', base: 'modular', size: 90, modular: BUILTIN_LAYOUT_PRESETS[1] }, { keepId: true })!;
    const back = decodePresetText(encodePresetCode(src));
    expect(back.modular!.widgets.map((w) => [w.id, w.colSpan, w.visible])).toEqual(src.modular!.widgets.map((w) => [w.id, w.colSpan, w.visible]));
    expect(back.size).toBe(90);
    expect(back.modular!.id).toBe(back.id);
  });

  it('built-in presets are already clean and Standard equals the defaults', () => {
    for (const p of BUILTIN_PRESETS) {
      if (p.columns) expect(normalizeColumnLayout(p.base as 'classic', p.columns)).toEqual(p.columns);
      expect(presetShownBlocks(p).length).toBeGreaterThan(0);
    }
    expect(standardPreset('classic').columns).toEqual(defaultColumnLayout('classic'));
    expect(BUILTIN_PRESETS.find((p) => p.id === 'builtin-classic-big-text')!.size).toBe(115);
  });
});

describe('layout presets: hostile input', () => {
  it('rejects non-presets and unknown bases', () => {
    expect(cleanPreset(null)).toBeNull();
    expect(cleanPreset('x')).toBeNull();
    expect(cleanPreset([])).toBeNull();
    expect(cleanPreset({ base: 'evil' })).toBeNull();
    expect(() => decodePresetText('')).toThrow();
    expect(() => decodePresetText('SRL1:%%%not base64')).toThrow();
    expect(() => decodePresetText('{"base":"nope"}')).toThrow(/not a Sidereroll layout/);
  });

  it('refuses text over the size cap', () => {
    expect(() => decodePresetText('SRL1:' + 'A'.repeat(MAX_PRESET_BYTES * 2))).toThrow(/too big/);
    expect(() => decodePresetText(JSON.stringify({ base: 'classic', name: 'x'.repeat(MAX_PRESET_BYTES + 5) }))).toThrow();
  });

  it('wrong types, unknown ids and huge numbers fall back to safe values', () => {
    const p = cleanPreset({
      name: 12,
      base: 'classic',
      size: 'enormous',
      columns: { leftWidth: 1e9, rightWidth: 'wide', strip: 'x', rail: {}, blocks: [{ id: 'evil', side: 'up' }, { id: 'hp', side: 'right', hidden: 'yes', size: 'huge' }, 7, null], center: 'no' },
    })!;
    expect(p.name).toBe('Shared layout');
    expect(p.size).toBe(100);
    expect(p.columns!.leftWidth).toBe(560);
    expect(p.columns!.rightWidth).toBeNull();
    expect(p.columns!.strip).toBe('slim');
    expect(p.columns!.blocks.map((b) => b.id).sort()).toEqual(['abilities', 'hp', 'resources', 'skills']);
    expect(p.columns!.blocks.find((b) => b.id === 'hp')).toMatchObject({ side: 'right', hidden: false, size: 'normal' });
  });

  it('never leaves everything hidden', () => {
    const cols = defaultColumnLayout('unified');
    const hidden = { ...cols, blocks: cols.blocks.map((b) => ({ ...b, hidden: true })), center: cols.center.map((c) => ({ ...c, hidden: true })) };
    const p = cleanPreset({ base: 'unified', columns: hidden })!;
    expect(p.columns!.blocks.some((b) => !b.hidden)).toBe(true);
    expect(p.columns!.center.some((c) => !c.hidden)).toBe(true);
    const m = cleanPreset({ base: 'modular', modular: { widgets: BUILTIN_LAYOUT_PRESETS[0]!.widgets.map((w) => ({ ...w, visible: false })) } })!;
    expect(m.modular!.widgets.some((w) => w.visible)).toBe(true);
  });

  it('__proto__, constructor and toString are not widget ids', () => {
    const raw = JSON.parse('{"base":"modular","name":"x","modular":{"widgets":[{"id":"__proto__","colSpan":4,"visible":true},{"id":"constructor"},{"id":"toString"},{"id":"vitals","visible":true}],"__proto__":{"polluted":1}},"__proto__":{"polluted":1}}');
    const p = cleanPreset(raw)!;
    expect(p.modular!.widgets.map((w) => w.id)).not.toContain('__proto__');
    expect(p.modular!.widgets.every((w) => typeof w.label === 'string')).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(normalizeLayoutConfig({ widgets: raw.modular.widgets }).widgets.every((w) => typeof w.label === 'string')).toBe(true);
    const viaCode = decodePresetText('SRL1:' + b64(raw));
    expect(viaCode.base).toBe('modular');
    expect(Object.keys(viaCode)).not.toContain('polluted');
  });

  it('script-like and control-character names become plain short text', () => {
    expect(cleanPresetName('<script>alert(1)</script>\u0000\u0007\n')).not.toMatch(/[<>\u0000-\u001f]/);
    expect(cleanPresetName('x'.repeat(500))).toHaveLength(60);
    expect(cleanPresetName('   ')).toBe('Shared layout');
    expect(cleanPreset({ base: 'classic', name: '<img src=x onerror=1>' })!.name).not.toContain('<');
  });

  it('unknown fields are dropped and the id is never taken from a code', () => {
    const out = decodePresetText(JSON.stringify({ base: 'classic', id: 'builtin-classic-standard', token: 'secret', characters: [{ name: 'Brenna' }], theme: {}, houseRules: {} }));
    expect(out.id).not.toBe('builtin-classic-standard');
    expect(Object.keys(out).sort()).toEqual(['base', 'columns', 'id', 'name', 'size', 'v']);
  });
});

describe('layout presets: no character data in a code', () => {
  it('a code holds layout fields only', () => {
    const p = savedClassic();
    const json = JSON.parse(atob(encodePresetCode(p).slice(5))) as Record<string, unknown>;
    expect(Object.keys(json).sort()).toEqual(['base', 'columns', 'name', 'size', 'v']);
    const text = JSON.stringify(json);
    expect(text).not.toMatch(/token|credential|password|turn|hp\b.*\d{3}|characters/i);
    const m = JSON.parse(atob(encodePresetCode(presetFromSavedLayout(BUILTIN_LAYOUT_PRESETS[0]!)).slice(5))) as { modular: { widgets: Array<Record<string, unknown>> } };
    for (const w of m.modular.widgets) expect(Object.keys(w).every((k) => ['id', 'colSpan', 'heightPreset', 'heightPx', 'accent', 'size', 'visible'].includes(k))).toBe(true);
  });
});

describe('old saved layouts become Modular presets', () => {
  it('keeps blocks, sizes and the name', () => {
    const old = { ...BUILTIN_LAYOUT_PRESETS[1]!, id: 'layout-user-x', name: 'My old one', widgets: BUILTIN_LAYOUT_PRESETS[1]!.widgets.map((w) => (w.id === 'vitals' ? { ...w, size: 'large' as const, colSpan: 8 as const } : w)) };
    const p = presetFromSavedLayout(old);
    expect(p).toMatchObject({ base: 'modular', name: 'My old one', size: 100 });
    expect(p.modular!.widgets.find((w) => w.id === 'vitals')).toMatchObject({ size: 'large', colSpan: 8 });
    expect(p.modular!.widgets.slice(0, old.widgets.length).map((w) => [w.id, w.visible])).toEqual(old.widgets.map((w) => [w.id, w.visible]));
  });
});

describe('setup-sharing cleaning (FORGE-UI codes keep working)', () => {
  const theme = BUILTIN_THEMES[0]!;
  it('house rules: known keys and listed values only', () => {
    expect(sanitizeHouseRules(null)).toBeUndefined();
    expect(sanitizeHouseRules('x')).toBeUndefined();
    expect(sanitizeHouseRules({ exhaustionRule: 'evil', junk: 1 })).toBeUndefined();
    const out = sanitizeHouseRules({ flankingRule: 'plus2', critRule: '<b>', junk: { a: 1 }, __proto__: { x: 1 } })!;
    expect(out).toEqual({ ...RULESET_2024_DEFAULTS, flankingRule: 'plus2' });
    expect(Object.keys(out)).not.toContain('junk');
  });

  it('font and surface values come from allow-lists', () => {
    const t = sanitizeThemeDefinition({ ...theme, typography: { displayFont: 'url(javascript:1)', bodyFont: 5, monoFont: {}, fontScale: 1 } as never, surface: { radiusScale: 'x', elevation: 1, texture: '"><', density: null } as never });
    expect(t.typography).toMatchObject({ displayFont: 'Inter', bodyFont: 'Inter', monoFont: 'JetBrains Mono' });
    expect(t.surface).toEqual({ radiusScale: 'balanced', elevation: 'subtle', texture: 'none', density: 'comfortable' });
    const ok = sanitizeThemeDefinition({ ...theme, typography: { ...theme.typography, displayFont: 'Cinzel' }, surface: { ...theme.surface, texture: 'grid' } });
    expect(ok.typography.displayFont).toBe('Cinzel');
    expect(ok.surface.texture).toBe('grid');
  });

  it('an old FORGE-UI code round trips and has clean house rules', () => {
    const code = encodeSetupShareCode({ schema: 'dnd-forge-setup-v1', name: 'Old', exportedAt: 'now', theme, layout: BUILTIN_LAYOUT_PRESETS[0]!, houseRules: { ...RULESET_2024_DEFAULTS, critRule: 'crunchy' } });
    const back = decodeSetupShareCode(code);
    expect(back.name).toBe('Old');
    expect(back.houseRules?.critRule).toBe('crunchy');
    expect(back.layout.widgets.length).toBeGreaterThan(0);
  });
});
