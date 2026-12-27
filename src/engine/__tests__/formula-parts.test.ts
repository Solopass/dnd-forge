import { describe, expect, it } from 'vitest';
import { formulaParts } from '../formula-parts';

describe('formulaParts', () => {
  const vars: Record<string, string> = {
    '@mod': '3',
    '@prof': '2',
  };
  const resolve = (term: string) => vars[term.toLowerCase()] ?? term;
  const evaluate = (expr: string) => Number(expr) || 0;
  const describeToken = (token: string) => {
    if (token === '@mod') return { label: 'Ability mod', detail: 'STR' };
    if (token === '@prof') return { label: 'Proficiency' };
    return undefined;
  };

  it('splits flat bonuses and tokens with signs', () => {
    expect(formulaParts('@mod + @prof + 2 - 1', resolve, evaluate, describeToken)).toEqual([
      { kind: 'base', label: 'Ability mod', value: 3, detail: 'STR' },
      { kind: 'base', label: 'Proficiency', value: 2 },
      { kind: 'base', label: 'Flat bonus', value: 2 },
      { kind: 'base', label: 'Flat bonus', value: -1 },
    ]);
  });

  it('records dice terms with applied: 0 and display text', () => {
    expect(formulaParts('1d8 + @mod - 1d4', resolve, evaluate, describeToken, 'Magic')).toEqual([
      { kind: 'base', label: 'Dice', value: 0, applied: 0, display: '1d8' },
      { kind: 'base', label: 'Ability mod', value: 3, detail: 'STR' },
      { kind: 'base', label: 'Dice', value: 0, applied: 0, display: '-1d4' },
    ]);
  });

  it('returns empty array for empty or whitespace formula', () => {
    expect(formulaParts('   ', resolve, evaluate, describeToken)).toEqual([]);
  });
});
