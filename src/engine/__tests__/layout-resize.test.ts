import { describe, expect, it } from 'vitest';
import { ALL_COL_SPANS, BUILTIN_LAYOUT_PRESETS, reorderWidget, resizeWidget, spanForDrag } from '../layout-engine';

describe('spanForDrag', () => {
  it('always returns an allowed span, even for huge drags', () => {
    for (const start of ALL_COL_SPANS) {
      for (const dx of [-5000, -1700, -900, -91, 0, 91, 900, 1700, 5000, Number.NaN]) {
        expect(ALL_COL_SPANS).toContain(spanForDrag(start, dx, 1100));
      }
    }
  });

  it('clamps to the smallest span far left and to 12 far right', () => {
    expect(spanForDrag(8, -900, 1100)).toBe(3);
    expect(spanForDrag(8, 1700, 1100)).toBe(12);
    expect(spanForDrag(3, 1700, 1100)).toBe(12);
    expect(spanForDrag(12, -900, 1100)).toBe(3);
  });

  it('never shrinks when dragging right, never grows when dragging left', () => {
    for (const start of ALL_COL_SPANS) {
      let last: number = start;
      for (let dx = 0; dx <= 1400; dx += 20) {
        const s = spanForDrag(start, dx, 1100);
        expect(s).toBeGreaterThanOrEqual(last);
        last = s;
      }
      last = start;
      for (let dx = 0; dx >= -1400; dx -= 20) {
        const s = spanForDrag(start, dx, 1100);
        expect(s).toBeLessThanOrEqual(last);
        last = s;
      }
    }
  });

  it('copes with a zero-width canvas', () => {
    expect(ALL_COL_SPANS).toContain(spanForDrag(6, 200, 0));
  });
});

describe('reorderWidget', () => {
  it('keeps every block colSpan and heightPx', () => {
    const base = BUILTIN_LAYOUT_PRESETS[0]!;
    const first = base.widgets[0]!.id;
    const sized = resizeWidget(resizeWidget(base, first, 8, undefined, 333), base.widgets[1]!.id, 5, undefined, 410);
    const before = new Map(sized.widgets.map((w) => [w.id, [w.colSpan, w.heightPx]]));
    const out = reorderWidget(sized, 0, sized.widgets.length - 1);
    expect(out.widgets.length).toBe(sized.widgets.length);
    for (const w of out.widgets) expect([w.colSpan, w.heightPx]).toEqual(before.get(w.id));
    expect(out.widgets[out.widgets.length - 1]!.id).toBe(first);
  });
});
