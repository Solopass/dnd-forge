// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  cleanLayoutRules,
  readLayoutRules,
  resolvePresetById,
  restoreLayoutRulesFromBackup,
  writeLayoutRules,
} from '../layout-rules';

describe('layout-rules storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults to empty rules and sanitizes invalid entries', () => {
    expect(readLayoutRules()).toEqual({
      combatPresetId: null,
      outOfCombatPresetId: null,
      characterPresetIds: {},
    });

    const cleaned = cleanLayoutRules({
      combatPresetId: 'builtin-classic-combat',
      outOfCombatPresetId: 'bad id with spaces',
      characterPresetIds: {
        'pc-1': 'builtin-classic-focus',
        'bad char!': 'builtin-classic-standard',
        'pc-2': 123,
        __proto__: 'builtin-classic-standard',
        constructor: 'builtin-classic-standard',
        prototype: 'builtin-classic-standard',
      },
    });
    expect(cleaned).toEqual({
      combatPresetId: 'builtin-classic-combat',
      outOfCombatPresetId: null,
      characterPresetIds: { 'pc-1': 'builtin-classic-focus' },
    });
    expect(Object.prototype.hasOwnProperty.call(cleaned.characterPresetIds, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(cleaned.characterPresetIds, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(cleaned.characterPresetIds, 'prototype')).toBe(false);
  });

  it('merges and replaces rules safely during backup restore', () => {
    writeLayoutRules({
      combatPresetId: 'builtin-classic-combat',
      outOfCombatPresetId: null,
      characterPresetIds: { 'pc-1': 'builtin-classic-focus' },
    });

    restoreLayoutRulesFromBackup(
      {
        combatPresetId: 'builtin-unified-map-first',
        outOfCombatPresetId: 'builtin-classic-standard',
        characterPresetIds: {
          'pc-1': 'builtin-classic-big-text',
          'pc-2': 'builtin-unified-compact',
        },
      },
      'merge'
    );
    expect(readLayoutRules()).toEqual({
      combatPresetId: 'builtin-classic-combat',
      outOfCombatPresetId: 'builtin-classic-standard',
      characterPresetIds: {
        'pc-1': 'builtin-classic-focus',
        'pc-2': 'builtin-unified-compact',
      },
    });

    restoreLayoutRulesFromBackup(
      {
        combatPresetId: 'builtin-unified-map-first',
        outOfCombatPresetId: null,
        characterPresetIds: { 'pc-3': 'builtin-classic-standard' },
      },
      'replace'
    );
    expect(readLayoutRules()).toEqual({
      combatPresetId: 'builtin-unified-map-first',
      outOfCombatPresetId: null,
      characterPresetIds: { 'pc-3': 'builtin-classic-standard' },
    });
  });

  it('resolves both built-in and saved presets by id', () => {
    const custom = {
      v: 1 as const,
      id: 'lp-custom-1',
      name: 'Boss Night',
      base: 'modular' as const,
      size: 100,
    };
    expect(resolvePresetById('builtin-classic-combat', [custom])?.name).toBe('Combat');
    expect(resolvePresetById('lp-custom-1', [custom])?.name).toBe('Boss Night');
    expect(resolvePresetById('missing', [custom])).toBeNull();
  });
});
