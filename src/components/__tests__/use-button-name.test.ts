import { describe, expect, it } from 'vitest';
import { useButtonName } from '../ActionEconomyBoard';

describe('useButtonName', () => {
  it('names the spell and keeps the visible label in the name', () => {
    expect(useButtonName('Bless', 'Use')).toBe('Use Bless');
    expect(useButtonName('Fire Bolt', '+7 / 2d10')).toBe('Use Fire Bolt (+7 / 2d10)');
  });
});
