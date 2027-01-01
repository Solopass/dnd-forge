import { describe, expect, it } from 'vitest';
import { WEAPON_MASTERY_DESCRIPTIONS, weaponMasteryTip } from '../weapon-mastery';

describe('weapon-mastery', () => {
  it('covers all eight 2024 PHB weapon mastery properties', () => {
    expect(Object.keys(WEAPON_MASTERY_DESCRIPTIONS).sort()).toEqual([
      'cleave',
      'graze',
      'nick',
      'push',
      'sap',
      'slow',
      'topple',
      'vex',
    ]);
  });

  it('formats tooltips for all eight masteries, case-insensitively, and handles empty/custom input', () => {
    expect(weaponMasteryTip('Cleave')).toContain('extra attack');
    expect(weaponMasteryTip('Graze')).toContain('On a miss');
    expect(weaponMasteryTip('Nick')).toContain('Light weapon');
    expect(weaponMasteryTip('Push')).toContain('10 ft');
    expect(weaponMasteryTip('Sap')).toContain('Disadvantage');
    expect(weaponMasteryTip('Slow')).toContain('Speed by 10 ft');
    expect(weaponMasteryTip('TOPple')).toContain('Prone');
    expect(weaponMasteryTip('Vex')).toContain('Advantage');
    expect(weaponMasteryTip('Homebrew')).toBe('2024 Weapon Mastery: Homebrew');
    expect(weaponMasteryTip('')).toBe('2024 Weapon Mastery: ');
    expect(weaponMasteryTip('   ')).toBe('2024 Weapon Mastery:    ');
  });
});
