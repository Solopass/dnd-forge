import { describe, expect, it } from 'vitest';
import { fitZoom, MIN_FIT_ZOOM } from '../map-fit';

describe('fitZoom', () => {
  it('keeps 1 when the whole grid already fits', () => {
    // 20x12 grid in a 720x440 area: the width-fit grid is 432 tall
    expect(fitZoom(720, 440, 20, 12)).toBe(1);
  });

  it('shrinks to the height when the area is shorter than the width-fit grid', () => {
    // width-fit height would be 432; only 300 available -> 300 / 432
    expect(fitZoom(720, 300, 20, 12)).toBe(0.69);
  });

  it('also shrinks when the area is narrower than the smallest readable grid (32 px per cell)', () => {
    // 20 columns need 640 px; a 439 px wide area gives 439 / 640, and 333 px of height is no limit
    expect(fitZoom(439, 333, 20, 12)).toBe(0.68);
    const z = fitZoom(439, 333, 20, 12);
    expect(Math.max(439, 20 * 32) * z).toBeLessThanOrEqual(439);
  });

    it('never exceeds 1, even in a tall area', () => {
    expect(fitZoom(800, 1200, 20, 12)).toBe(1);
  });

  it('floors so the fitted grid is never taller than the area', () => {
    const z = fitZoom(700, 333, 20, 15);
    expect((700 * z * 15) / 20).toBeLessThanOrEqual(333);
  });

  it('has a lower limit and ignores bad sizes', () => {
    expect(fitZoom(1000, 20, 40, 30)).toBe(MIN_FIT_ZOOM);
    expect(fitZoom(0, 300, 20, 12)).toBe(1);
    expect(fitZoom(700, 300, 0, 12)).toBe(1);
  });
});
