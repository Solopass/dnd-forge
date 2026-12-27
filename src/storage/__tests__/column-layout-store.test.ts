// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultColumnLayout } from '../../engine/column-layout';
import {
  columnLayoutKey,
  readColumnLayout,
  writeColumnLayout,
} from '../column-layout-store';

describe('column-layout-store', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('uses predictable per-kind localStorage keys', () => {
    expect(columnLayoutKey('classic')).toBe('sidereroll-column-layout-classic');
    expect(columnLayoutKey('unified')).toBe('sidereroll-column-layout-unified');
  });

  it('returns the default layout when missing or corrupt JSON', () => {
    expect(readColumnLayout('classic')).toEqual(defaultColumnLayout('classic'));
    localStorage.setItem(columnLayoutKey('classic'), '{not json');
    expect(readColumnLayout('classic')).toEqual(defaultColumnLayout('classic'));
  });

  it('removes storage entry when saving the default layout and returns error text on write failure', () => {
    const def = defaultColumnLayout('classic');
    localStorage.setItem(columnLayoutKey('classic'), JSON.stringify({ test: 1 }));
    expect(writeColumnLayout('classic', def)).toBeNull();
    expect(localStorage.getItem(columnLayoutKey('classic'))).toBeNull();

    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('Quota exceeded');
    });
    expect(writeColumnLayout('classic', def)).toBe('Quota exceeded');
  });
});
