// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { applyUiSize, clampUiSize, readUiSize, UI_SIZE_KEY, writeUiSize } from '../ui-size';

describe('sheet size setting', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.style.removeProperty('--ui-size');
  });

  it('clamps to 80-120 and falls back to 100 for junk', () => {
    expect(clampUiSize(50)).toBe(80);
    expect(clampUiSize(500)).toBe(120);
    expect(clampUiSize('95')).toBe(95);
    expect(clampUiSize(94.6)).toBe(95);
    for (const bad of ['abc', '', null, undefined, NaN, Infinity, {}, []]) expect(clampUiSize(bad)).toBe(100);
  });

  it('reads the saved value, clamped, and 100 when nothing or junk is stored', () => {
    expect(readUiSize()).toBe(100);
    localStorage.setItem(UI_SIZE_KEY, '85');
    expect(readUiSize()).toBe(85);
    localStorage.setItem(UI_SIZE_KEY, '9999');
    expect(readUiSize()).toBe(120);
    localStorage.setItem(UI_SIZE_KEY, 'wide');
    expect(readUiSize()).toBe(100);
  });

  it('writes, applies --ui-size as a factor and forgets the default', () => {
    expect(writeUiSize(85)).toBe(85);
    expect(localStorage.getItem(UI_SIZE_KEY)).toBe('85');
    expect(document.documentElement.style.getPropertyValue('--ui-size')).toBe('0.85');
    expect(writeUiSize(100)).toBe(100);
    expect(localStorage.getItem(UI_SIZE_KEY)).toBeNull();
    applyUiSize(300);
    expect(document.documentElement.style.getPropertyValue('--ui-size')).toBe('1.2');
  });
});
