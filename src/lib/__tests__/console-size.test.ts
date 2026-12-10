// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONSOLE_SIZE_KEY, readConsoleSize, saveConsoleSize } from '../console-size';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('console size', () => {
  it('starts collapsed on a short viewport and normal on a tall one', () => {
    expect(readConsoleSize(768)).toBe('collapsed');
    expect(readConsoleSize(800)).toBe('collapsed');
    expect(readConsoleSize(1080)).toBe('normal');
  });

  it('keeps the full bar on a narrow screen (phone) even when it is short', () => {
    expect(readConsoleSize(667, 375)).toBe('normal');
    expect(readConsoleSize(667, 1366)).toBe('collapsed');
  });

  it('remembers the choice and the choice wins over the height', () => {
    saveConsoleSize('normal');
    expect(localStorage.getItem(CONSOLE_SIZE_KEY)).toBe('normal');
    expect(readConsoleSize(700)).toBe('normal');
    saveConsoleSize('collapsed');
    expect(readConsoleSize(1080)).toBe('collapsed');
  });

  it('ignores junk and survives blocked storage', () => {
    localStorage.setItem(CONSOLE_SIZE_KEY, 'huge');
    expect(readConsoleSize(1080)).toBe('normal');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readConsoleSize(700)).toBe('collapsed');
    expect(() => saveConsoleSize('expanded')).not.toThrow();
  });
});
