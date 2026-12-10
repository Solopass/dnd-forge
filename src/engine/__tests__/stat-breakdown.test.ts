import { describe, expect, it } from 'vitest';
import { breakdownText, startBreakdown, toOverridable } from '../stat-breakdown';

const sum = (b: { parts: { applied: number }[] }) => b.parts.reduce((n, p) => n + p.applied, 0);

describe('startBreakdown', () => {
  it('adds up base and add parts', () => {
    const b = startBreakdown('STR', { kind: 'base', label: 'Base score', value: 14 });
    b.add({ kind: 'add', label: 'Human', value: 1 });
    b.add({ kind: 'add', label: 'Curse', value: -2 });
    const fin = b.finish();
    expect(fin.total).toBe(13);
    expect(sum(fin)).toBe(13);
  });

  it('the best setter counts only when it beats the running total; losers stay listed, greyed out', () => {
    const b = startBreakdown('STR', { kind: 'base', label: 'Base score', value: 12 });
    b.applySets([
      { kind: 'set', label: 'Gauntlets', value: 19 },
      { kind: 'set', label: 'Belt', value: 21 },
    ]);
    const fin = b.finish();
    expect(fin.total).toBe(21);
    expect(sum(fin)).toBe(21);
    const belt = fin.parts.find((p) => p.label === 'Belt')!;
    const gauntlets = fin.parts.find((p) => p.label === 'Gauntlets')!;
    expect(belt.applied).toBe(9);
    expect(belt.ignored).toBeUndefined();
    expect(gauntlets.applied).toBe(0);
    expect(gauntlets.ignored).toBeTruthy();
  });

  it('a setter below the score does nothing and says why', () => {
    const b = startBreakdown('STR', { kind: 'base', label: 'Base score', value: 20 });
    b.applySets([{ kind: 'set', label: 'Gauntlets', value: 19 }]);
    const fin = b.finish();
    expect(fin.total).toBe(20);
    expect(fin.parts[1]!.ignored).toMatch(/already higher/);
  });

  it('on a tie the first setter wins', () => {
    const b = startBreakdown('STR', { kind: 'base', label: 'Base score', value: 10 });
    b.applySets([
      { kind: 'set', label: 'A', value: 19 },
      { kind: 'set', label: 'B', value: 19 },
    ]);
    const fin = b.finish();
    expect(fin.parts.find((p) => p.label === 'A')!.applied).toBe(9);
    expect(fin.parts.find((p) => p.label === 'B')!.applied).toBe(0);
  });

  it('a floor tops the total up', () => {
    const b = startBreakdown('AC', { kind: 'base', label: 'Unarmored', value: 11 });
    b.applyMin([{ kind: 'min', label: 'Barkskin', value: 16 }]);
    expect(b.finish().total).toBe(16);
    const high = startBreakdown('AC', { kind: 'base', label: 'Plate', value: 18 });
    high.applyMin([{ kind: 'min', label: 'Barkskin', value: 16 }]);
    const fin = high.finish();
    expect(fin.total).toBe(18);
    expect(fin.parts[1]!.ignored).toBeTruthy();
  });

  it('an override replaces the total and the parts still sum to it', () => {
    const b = startBreakdown('AC', { kind: 'base', label: 'Unarmored', value: 12 });
    b.add({ kind: 'add', label: 'Shield', value: 2 });
    b.applyOverride(25);
    const fin = b.finish();
    expect(fin.total).toBe(25);
    expect(sum(fin)).toBe(25);
    expect(fin.parts.at(-1)!.kind).toBe('override');
    const none = startBreakdown('AC', { kind: 'base', label: 'x', value: 5 });
    none.applyOverride(null);
    expect(none.finish().parts).toHaveLength(1);
  });
});

describe('toOverridable', () => {
  it('rebuilds base, modifiers (existing ids) and override', () => {
    const b = startBreakdown('STR', { kind: 'base', label: 'Base score', value: 12 });
    b.add({ kind: 'add', label: 'Human', value: 1, modId: 'asi-str', modSource: 'Species / ASI / Feats' });
    b.add({ kind: 'add', label: 'ASI', value: 2, modId: 'asi-str', modSource: 'Species / ASI / Feats' });
    b.applySets([{ kind: 'set', label: 'Belt', value: 21, modId: 'set-str', modSource: 'Belt' }]);
    const stat = toOverridable(b.finish());
    expect(stat.base).toBe(12);
    expect(stat.modifiers).toEqual([
      { id: 'asi-str', source: 'Species / ASI / Feats', value: 3 },
      { id: 'set-str', source: 'Belt', value: 6 },
    ]);
    expect(stat.override).toBeNull();
    expect(stat.final).toBe(21);
  });

  it('keeps every base part in `base`, leaves ignored parts out, and reports an override', () => {
    const b = startBreakdown('AC', [
      { kind: 'base', label: 'Chain Mail', value: 16 },
      { kind: 'base', label: 'DEX', value: 2 },
    ]);
    b.applyMin([{ kind: 'min', label: 'Barkskin', value: 10, modId: 'ac-floor' }]);
    b.applyOverride(30);
    const stat = toOverridable(b.finish());
    expect(stat.base).toBe(18);
    expect(stat.modifiers).toEqual([]);
    expect(stat.override).toBe(30);
    expect(stat.final).toBe(30);
  });
});

describe('breakdownText', () => {
  it('reads as one line', () => {
    const b = startBreakdown('AC', [
      { kind: 'base', label: 'Chain Mail', value: 16 },
      { kind: 'base', label: 'DEX', value: 2 },
    ]);
    b.add({ kind: 'add', label: 'Shield', value: 2 });
    b.applyMin([{ kind: 'min', label: 'Barkskin', value: 16 }]);
    expect(breakdownText(b.finish())).toBe('Chain Mail 16, DEX +2, Shield +2 = 20');
  });
});
