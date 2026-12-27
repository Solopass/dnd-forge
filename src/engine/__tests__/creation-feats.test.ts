import { describe, expect, it } from 'vitest';
import {
  backgroundAbilityPoints,
  creationPicksToInput,
  creationSlotLevels,
  type CreationSlotPick,
} from '../creation-feats';

describe('creation-feats', () => {
  describe('backgroundAbilityPoints', () => {
    it('gives +1 to each listed ability in one_each mode', () => {
      expect(backgroundAbilityPoints(['str', 'dex', 'con'], 'one_each', 'str', 'dex')).toEqual({
        str: 1,
        dex: 1,
        con: 1,
      });
    });

    it('gives +2 and +1 in two_one mode for distinct allowed abilities', () => {
      expect(backgroundAbilityPoints(['str', 'wis', 'cha'], 'two_one', 'cha', 'wis')).toEqual({
        cha: 2,
        wis: 1,
      });
    });

    it('ignores abilities outside the allowed list and prevents stacking +1 onto +2', () => {
      expect(backgroundAbilityPoints(['str', 'dex'], 'two_one', 'int', 'dex')).toEqual({
        dex: 1,
      });
      expect(backgroundAbilityPoints(['str', 'dex'], 'two_one', 'str', 'str')).toEqual({
        str: 2,
      });
      expect(backgroundAbilityPoints(['str', 'dex'], 'two_one', undefined, undefined)).toEqual({});
    });
  });

  describe('creationSlotLevels', () => {
    it('filters to levels at or below target level and sorts ascending', () => {
      expect(creationSlotLevels([12, 4, 8, 16, 19], 8)).toEqual([4, 8]);
      expect(creationSlotLevels([12, 4, 8], 3)).toEqual([]);
      expect(creationSlotLevels([6, 4], 6)).toEqual([4, 6]);
    });

    it('does not mutate the input array', () => {
      const levels = [8, 4, 12];
      creationSlotLevels(levels, 12);
      expect(levels).toEqual([8, 4, 12]);
    });
  });

  describe('creationPicksToInput', () => {
    it('combines origin feat, slot feats, and ASI score increases', () => {
      const slots: CreationSlotPick[] = [
        { kind: 'asi', first: 'str', second: 'str' },
        { kind: 'asi', first: 'dex', second: 'con' },
        { kind: 'feat', entityId: 'feat-alert', choices: { abilities: ['dex'] } },
        { kind: 'feat', entityId: undefined, choices: {} },
      ];
      expect(creationPicksToInput('feat-lucky', {}, slots)).toEqual({
        feats: [
          { entityId: 'feat-lucky', choices: {} },
          { entityId: 'feat-alert', choices: { abilities: ['dex'] } },
        ],
        scoreIncreases: { str: 2, dex: 1, con: 1 },
      });
    });

    it('omits origin feat when undefined and handles empty slots', () => {
      expect(creationPicksToInput(undefined, {}, [])).toEqual({
        feats: [],
        scoreIncreases: {},
      });
    });
  });
});
