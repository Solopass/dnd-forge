import { describe, expect, it } from 'vitest';
import { dataUrlBytes, encodeWithinBudget, isPassThroughImage, maxEdgeFor, planDownscale, planSquareCrop } from '../image-upload';

/** Fake canvas: the "file" gets smaller as quality drops. */
function fakeCanvas(bytesAtQuality: (q: number) => number, supportsWebp = true) {
  const calls: Array<[string, number | undefined]> = [];
  return {
    calls,
    toDataURL(type = 'image/png', quality?: number) {
      calls.push([type, quality]);
      const actual = type === 'image/webp' && !supportsWebp ? 'image/png' : type;
      const raw = bytesAtQuality(quality ?? 1);
      return `data:${actual};base64,${'A'.repeat(Math.ceil((raw * 4) / 3))}`;
    },
  };
}

describe('image upload sizing', () => {
  it('fits the longer side into the limit and never enlarges', () => {
    expect(planDownscale(4000, 2000, 1600)).toEqual({ width: 1600, height: 800 });
    expect(planDownscale(1000, 3000, 512)).toEqual({ width: 171, height: 512 });
    expect(planDownscale(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(maxEdgeFor('avatar')).toBe(512);
    expect(maxEdgeFor('map')).toBe(1600);
  });

  it('measures data URL bytes', () => {
    expect(dataUrlBytes('data:image/png;base64,QUJD')).toBe(3);
    expect(dataUrlBytes('data:image/png;base64,QUI=')).toBe(2);
  });

  it('lowers WebP quality until under the target', () => {
    const canvas = fakeCanvas((q) => Math.round(q * 600_000));
    const out = encodeWithinBudget(canvas, 300 * 1024);
    expect(out.startsWith('data:image/webp')).toBe(true);
    expect(dataUrlBytes(out)).toBeLessThanOrEqual(300 * 1024);
    expect(canvas.calls.length).toBeGreaterThan(1);
  });

  it('uses JPEG when the browser cannot encode WebP, and returns the smallest if nothing fits', () => {
    const canvas = fakeCanvas(() => 900_000, false);
    const out = encodeWithinBudget(canvas, 300 * 1024);
    expect(out.startsWith('data:image/jpeg')).toBe(true);
    expect(canvas.calls.some(([t]) => t === 'image/jpeg')).toBe(true);
  });

  it('leaves SVG and GIF alone', () => {
    expect(isPassThroughImage('image/svg+xml')).toBe(true);
    expect(isPassThroughImage('image/gif')).toBe(true);
    expect(isPassThroughImage('image/png')).toBe(false);
  });

  it('measures data URL bytes including double padding', () => {
    expect(dataUrlBytes('data:image/png;base64,QUJD')).toBe(3);
    expect(dataUrlBytes('data:image/png;base64,QUI=')).toBe(2);
    expect(dataUrlBytes('data:image/png;base64,QQ==')).toBe(1);
    expect(dataUrlBytes('data:image/png;base64,')).toBe(0);
    expect(dataUrlBytes('no-comma')).toBe(6);
  });

  it('uses JPEG when WebP is unsupported and stops once JPEG fits', () => {
    const canvas = fakeCanvas((q) => Math.round(q * 350_000), false);
    const out = encodeWithinBudget(canvas, 300 * 1024);
    expect(out.startsWith('data:image/jpeg')).toBe(true);
    expect(dataUrlBytes(out)).toBeLessThanOrEqual(300 * 1024);
  });

  it('returns the smallest candidate when nothing fits the target', () => {
    const sizes: Record<number, number> = { 0.85: 900_000, 0.75: 700_000, 0.65: 450_000, 0.55: 600_000, 0.45: 500_000 };
    const canvas = fakeCanvas((q) => sizes[q] ?? 900_000, true);
    const out = encodeWithinBudget(canvas, 300 * 1024);
    expect(dataUrlBytes(out)).toBe(450_000);
  });

  it('computes a centered square crop rectangle for token portraits', () => {
    expect(planSquareCrop(800, 400)).toEqual({ sx: 200, sy: 0, size: 400 });
    expect(planSquareCrop(400, 800)).toEqual({ sx: 0, sy: 200, size: 400 });
    expect(planSquareCrop(512, 512)).toEqual({ sx: 0, sy: 0, size: 512 });
  });
});
