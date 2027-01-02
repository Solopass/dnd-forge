import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, tidyModularLayout } from '../layout-engine';

describe('tidyModularLayout', () => {
  it('fills trailing row gaps cleanly and keeps hidden widgets at the end', () => {
    const base = structuredClone(BUILTIN_LAYOUT_PRESETS[0]!);
    const modified = {
      ...base,
      widgets: base.widgets.map((w, i) => {
        if (i === 0) return { ...w, visible: true, colSpan: 4 as const };
        if (i === 1) return { ...w, visible: true, colSpan: 4 as const };
        if (i === 2) return { ...w, visible: false };
        return w;
      }),
    };

    const tidied = tidyModularLayout(modified);
    const visible = tidied.widgets.filter((w) => w.visible);
    const hidden = tidied.widgets.filter((w) => !w.visible);

    // Every packed row of visible widgets must sum cleanly to 12 columns.
    let rowSum = 0;
    for (const w of visible) {
      if (rowSum > 0 && rowSum + w.colSpan > 12) {
        expect(rowSum).toBe(12);
        rowSum = 0;
      }
      rowSum += w.colSpan;
    }
    expect(rowSum).toBe(12);

    // All hidden widgets sit after all visible widgets.
    expect(tidied.widgets.slice(visible.length).every((w) => !w.visible)).toBe(true);
    expect(hidden.length).toBeGreaterThanOrEqual(1);
  });
});
