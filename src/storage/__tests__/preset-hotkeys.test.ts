// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_PRESETS } from '../../engine/layout-preset';
import {
  assignPresetHotkey,
  cleanPresetHotkeys,
  DEFAULT_PRESET_HOTKEYS,
  PRESET_HOTKEYS_KEY,
  readPresetHotkeys,
  resolvePinnedPresets,
  slotForPreset,
  writePresetHotkeys,
} from '../preset-hotkeys';

describe('preset-hotkeys storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns default pinned slots when nothing is stored yet', () => {
    const map = readPresetHotkeys();
    expect(map).toEqual(DEFAULT_PRESET_HOTKEYS);
    const resolved = resolvePinnedPresets(map, []);
    expect(resolved.length).toBeGreaterThanOrEqual(3);
    expect(resolved[0]?.slot).toBe(1);
  });

  it('reassigns slots without duplicate preset IDs or slot collisions', () => {
    let map = { ...DEFAULT_PRESET_HOTKEYS };
    const combatId = 'builtin-classic-combat';
    // Move combat from slot 2 to slot 1 (displacing previous slot 1)
    map = assignPresetHotkey(map, combatId, 1);
    expect(map[1]).toBe(combatId);
    expect(map[2]).toBeUndefined();
    expect(slotForPreset(map, combatId)).toBe(1);

    // Clear binding
    map = assignPresetHotkey(map, combatId, null);
    expect(slotForPreset(map, combatId)).toBeNull();
    expect(map[1]).toBeUndefined();
  });

  it('persists and resolves custom saved presets alongside built-ins', () => {
    const custom = { ...BUILTIN_PRESETS[0]!, id: 'lp-custom-1', name: 'My Boss Fight' };
    const map = assignPresetHotkey({}, custom.id, 5);
    writePresetHotkeys(map);
    expect(localStorage.getItem(PRESET_HOTKEYS_KEY)).toContain('lp-custom-1');

    const loaded = readPresetHotkeys();
    const resolved = resolvePinnedPresets(loaded, [custom]);
    expect(resolved).toHaveLength(1);
    expect(resolved[0]).toEqual({ slot: 5, preset: custom });
  });

  it('rejects unsafe, forbidden, or oversized preset IDs', () => {
    expect(
      cleanPresetHotkeys({
        1: 'valid-preset_1',
        2: 'has spaces',
        3: '__proto__',
        4: 'x'.repeat(200),
      })
    ).toEqual({ 1: 'valid-preset_1' });

    const assigned = assignPresetHotkey({}, 'bad id!', 2);
    expect(assigned[2]).toBeUndefined();
  });
});
