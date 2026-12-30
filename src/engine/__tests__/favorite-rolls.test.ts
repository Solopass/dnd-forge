// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { addFavoriteRoll, readFavoriteRolls, removeFavoriteRoll } from '../favorite-rolls';

describe('favorite-rolls', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('adds, reads, and removes per-character favorite roll macros', () => {
    expect(readFavoriteRolls('pc-1')).toEqual([]);
    const afterAdd = addFavoriteRoll('pc-1', 'Stealth', '1d20+7');
    expect(afterAdd).toHaveLength(1);
    expect(afterAdd[0]?.label).toBe('Stealth');
    expect(readFavoriteRolls('pc-1')).toHaveLength(1);
    expect(readFavoriteRolls('pc-2')).toEqual([]);

    const afterRemove = removeFavoriteRoll('pc-1', afterAdd[0]!.id);
    expect(afterRemove).toEqual([]);
    expect(readFavoriteRolls('pc-1')).toEqual([]);
  });

  it('ignores blank labels or expressions', () => {
    addFavoriteRoll('pc-1', '   ', '1d20');
    addFavoriteRoll('pc-1', 'Attack', '  ');
    expect(readFavoriteRolls('pc-1')).toEqual([]);
  });
});
