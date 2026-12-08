// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act, cleanup } from '@testing-library/react';
import { setupStore, useFreshDatabase } from './storeHarness';
import { ACTIVE_CHARACTER_KEY } from '../store/core';

useFreshDatabase();

describe('the open character sheet survives a page reload', () => {
  it('reopens the sheet that was open, and falls back to the first one when that character is gone', async () => {
    const first = await setupStore();
    const demoId = first.result.current.rawChar.id;
    await act(async () => {
      await first.result.current.createNewCharacter('Reload Hero');
    });
    const heroId = first.result.current.rawChar.id;
    expect(heroId).not.toBe(demoId);
    expect(localStorage.getItem(ACTIVE_CHARACTER_KEY)).toBe(heroId);

    // "reload": the app is torn down and started again on the same database and storage
    cleanup();
    const second = await setupStore();
    expect(second.result.current.rawChar).toMatchObject({ id: heroId, name: 'Reload Hero' });

    await act(async () => {
      await second.result.current.switchCharacter(demoId);
    });
    expect(localStorage.getItem(ACTIVE_CHARACTER_KEY)).toBe(demoId);

    cleanup();
    localStorage.setItem(ACTIVE_CHARACTER_KEY, 'char-that-was-deleted');
    const third = await setupStore();
    expect(third.result.current.rawChar.id).toBe(demoId);
  });
});
