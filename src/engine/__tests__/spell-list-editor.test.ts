import { describe, expect, it } from 'vitest';
import { exportSpellListsJson, mergedSpellLists, withSpellList } from '../spell-list-editor';

describe('spell list editor helpers', () => {
  it('exports 2-space JSON with a trailing newline, sorted by class', () => {
    const text = exportSpellListsJson({ wizard: ['B', 'b', 'A'], artificer: ['X'] });
    expect(text.endsWith('}\n')).toBe(true);
    expect(JSON.parse(text)).toEqual({ spellLists: { artificer: ['X'], wizard: ['B', 'A'] } });
    expect(text).toContain('\n  "spellLists": {\n    "artificer"');
  });

  it('withSpellList keeps other classes and installedAt', () => {
    const a = withSpellList(undefined, 'Artificer', ['A'], '2026-01-01');
    const b = withSpellList(a, 'bard', ['B'], '2026-02-02');
    expect(b.installedAt).toBe('2026-01-01');
    expect(b.spellLists).toEqual({ artificer: ['A'], bard: ['B'] });
    expect(mergedSpellLists([a, b]).artificer).toEqual(['A']);
  });
});
