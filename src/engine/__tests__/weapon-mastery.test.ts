import { describe, expect, it } from 'vitest';
import { formatMasteryApplyPrompt, WEAPON_MASTERY_DESCRIPTIONS, weaponMasteryTip } from '../weapon-mastery';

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

  it('formats one-click apply prompts for masteries including Topple DC', () => {
    expect(formatMasteryApplyPrompt('Push', 'Goblin')).toBe('Push Goblin up to 10 ft away');
    expect(formatMasteryApplyPrompt('Topple', 'Orc', 14)).toBe('Topple Orc: CON save DC 14 or Prone');
    expect(formatMasteryApplyPrompt('Topple', 'Orc')).toBe('Topple Orc: CON save or Prone');
    expect(formatMasteryApplyPrompt('Vex', 'Bandit')).toContain('Advantage on your next attack');
    expect(formatMasteryApplyPrompt('Sap', 'Ogre')).toContain('Disadvantage');
    expect(formatMasteryApplyPrompt('Slow', 'Wolf')).toContain('-10 ft Speed');
    expect(formatMasteryApplyPrompt('Cleave', 'Skeleton')).toContain('another foe within 5 ft');
    expect(formatMasteryApplyPrompt('Graze', 'Knight')).toContain('on miss');
    expect(formatMasteryApplyPrompt('Nick', 'Imp')).toContain('Attack action');
    expect(formatMasteryApplyPrompt('Custom', '')).toBe('Apply Custom mastery to target');
  });
});
