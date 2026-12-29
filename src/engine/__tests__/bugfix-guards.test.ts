import { describe, expect, it } from 'vitest';
import { evaluateDiceExpression } from '../dice';
import { tabletopSoundboard } from '../soundboard';

describe('soundboard setVolume guards', () => {
  it('ignores non-finite volume values instead of propagating NaN', () => {
    tabletopSoundboard.setVolume(0.4);
    expect(tabletopSoundboard.getVolume()).toBe(0.4);

    tabletopSoundboard.setVolume(Number.NaN);
    expect(tabletopSoundboard.getVolume()).toBe(0.4);

    tabletopSoundboard.setVolume(Number.POSITIVE_INFINITY);
    expect(tabletopSoundboard.getVolume()).toBe(0.4);
  });
});

describe('evaluateDiceExpression defensive guards', () => {
  it('skips zero-sided or zero-count dice terms cleanly', () => {
    const zeroSides = evaluateDiceExpression('1d0 + 3', 'normal', 20, () => 0.5);
    expect(zeroSides.terms).toHaveLength(0);
    expect(zeroSides.total).toBe(3);

    const zeroCount = evaluateDiceExpression('0d6 + 2', 'normal', 20, () => 0.5);
    expect(zeroCount.terms).toHaveLength(0);
    expect(zeroCount.total).toBe(2);
  });

  it('clamps huge dice counts and side counts to safe bounds', () => {
    const huge = evaluateDiceExpression('999999d99999', 'normal', 20, () => 0);
    expect(huge.terms).toHaveLength(1);
    expect(huge.terms[0]!.kept).toHaveLength(200);
    expect(huge.total).toBe(200);
  });
});
