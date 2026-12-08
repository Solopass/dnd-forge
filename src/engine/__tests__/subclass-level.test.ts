import { describe, expect, it } from 'vitest';
import { subclassLevelFor } from '../classes';

describe('subclassLevelFor', () => {
  it('SRD 5.1: Cleric, Sorcerer, Warlock at 1; Druid, Wizard at 2; the rest at 3', () => {
    expect(['Cleric', 'Sorcerer', 'Warlock'].map((c) => subclassLevelFor(c, '2014'))).toEqual([1, 1, 1]);
    expect(['Druid', 'Wizard'].map((c) => subclassLevelFor(c, '2014'))).toEqual([2, 2]);
    expect(['Fighter', 'Barbarian', 'Some Pack Class'].map((c) => subclassLevelFor(c, '2014'))).toEqual([3, 3, 3]);
  });
  it('SRD 5.2: every class at 3', () => {
    expect(['Cleric', 'Wizard', 'Fighter'].map((c) => subclassLevelFor(c, '2024'))).toEqual([3, 3, 3]);
  });
});
