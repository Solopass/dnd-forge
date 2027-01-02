import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  cleanWidgetSize,
  gapPxFor,
  heightFromDrag,
  newestLines,
  normalizeLayoutConfig,
  rowSpanFor,
  setWidgetSize,
} from '../layout-engine';

describe('rowSpanFor', () => {
  it('spans enough 8 px rows for the height plus the gap, at least one', () => {
    expect(rowSpanFor(0, 10)).toBe(2);
    expect(rowSpanFor(234, 10)).toBe(31); // (234+10)/8 = 30.5
    expect(rowSpanFor(150, 0)).toBe(19);
    expect(rowSpanFor(0, 0)).toBe(1);
  });
  it('never gives a block less room than it is tall', () => {
    for (const h of [1, 7, 8, 9, 100, 333.4, 820]) {
      for (const g of [6, 10, 16]) expect(rowSpanFor(h, g) * 8).toBeGreaterThanOrEqual(h + g);
    }
  });
  it('survives bad numbers', () => {
    expect(rowSpanFor(Number.NaN, Number.NaN)).toBe(1);
    expect(rowSpanFor(-5, -5)).toBe(1);
  });
  it('gap sizes', () => {
    expect([gapPxFor('tight'), gapPxFor('normal'), gapPxFor('wide')]).toEqual([6, 10, 16]);
  });
});

describe('heightFromDrag', () => {
  it('divides screen distance by the combined zoom and clamps', () => {
    expect(heightFromDrag(300, 100, 1)).toBe(400);
    expect(heightFromDrag(300, 100, 0.85)).toBe(471);
    expect(heightFromDrag(300, 100, 0.85 * 1.15)).toBe(409);
    expect(heightFromDrag(300, -900, 1)).toBe(180);
    expect(heightFromDrag(300, 9000, 1)).toBe(820);
    expect(heightFromDrag(300, 100, 0)).toBe(400);
  });
});

describe('block size', () => {
  it('keeps small and large, drops everything else', () => {
    expect(cleanWidgetSize('small')).toBe('small');
    expect(cleanWidgetSize('large')).toBe('large');
    for (const bad of ['normal', 'huge', 3, null, undefined, {}]) expect(cleanWidgetSize(bad)).toBeUndefined();
  });
  it('setWidgetSize stores small / large and removes the key for normal', () => {
    const base = BUILTIN_LAYOUT_PRESETS[0]!;
    const big = setWidgetSize(base, 'vitals', 'large');
    expect(big.widgets.find((w) => w.id === 'vitals')?.size).toBe('large');
    const back = setWidgetSize(big, 'vitals', 'normal');
    expect('size' in back.widgets.find((w) => w.id === 'vitals')!).toBe(false);
    expect(back.widgets).toEqual(base.widgets);
  });
  it('normalize keeps a valid size and ignores a bad one', () => {
    const raw = structuredClone(BUILTIN_LAYOUT_PRESETS[0]!);
    (raw.widgets[0] as { size?: unknown }).size = 'large';
    (raw.widgets[1] as { size?: unknown }).size = 'gigantic';
    const n = normalizeLayoutConfig(raw);
    expect(n.widgets[0]!.size).toBe('large');
    expect(n.widgets[1]!.size).toBeUndefined();
  });
});

describe('saved layouts from before this version', () => {
  it('every built-in and an old stored layout normalize with the same blocks, order and sizes', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const n = normalizeLayoutConfig(JSON.parse(JSON.stringify(preset)));
      expect(n.widgets.slice(0, preset.widgets.length).map((w) => [w.id, w.colSpan, w.heightPreset, w.visible])).toEqual(
        preset.widgets.map((w) => [w.id, w.colSpan, w.heightPreset, w.visible])
      );
      expect(n.widgets.slice(0, preset.widgets.length).map((w) => w.size)).toEqual(
        preset.widgets.map((w) => w.size)
      );
      expect(n.widgets.slice(preset.widgets.length).some((w) => 'size' in w)).toBe(false);
    }
    const old = {
      id: 'layout-user-x-1',
      name: 'Mine',
      gap: 'tight',
      widgets: [
        { id: 'spells', label: 'Spells', colSpan: 8, heightPreset: 'tall', heightPx: 500, accent: 'gold', visible: true },
        { id: 'vitals', label: 'x', colSpan: 4, heightPreset: 'auto', visible: false },
      ],
    };
    const n = normalizeLayoutConfig(old as never);
    expect(n.widgets.slice(0, 2)).toEqual([
      { id: 'spells', label: n.widgets[0]!.label, colSpan: 8, heightPreset: 'tall', heightPx: 500, accent: 'gold', visible: true },
      { id: 'vitals', label: n.widgets[1]!.label, colSpan: 4, heightPreset: 'auto', heightPx: undefined, accent: 'default', visible: false },
    ]);
    expect(n.gap).toBe('tight');
  });
});

describe('newestLines', () => {
  it('takes from the head of the newest-first list', () => {
    const lines = ['newest', 'b', 'c', 'd', 'oldest'];
    expect(newestLines(lines, 3)).toEqual(['newest', 'b', 'c']);
    expect(newestLines(lines, 99)).toEqual(lines);
    expect(newestLines(lines, 0)).toEqual([]);
  });
});
