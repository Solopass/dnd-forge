// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  TURN_ASSISTANT_STORAGE_KEY,
  analyzeTurnOptions,
  getConcentrationOverwriteWarning,
  readTurnAssistantEnabled,
  saveTurnAssistantEnabled,
  type TurnAssistantCharacterLike,
} from '../turn-assistant';

describe('turn-assistant', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults to off and persists toggle changes', () => {
    expect(readTurnAssistantEnabled()).toBe(false);
    saveTurnAssistantEnabled(true);
    expect(localStorage.getItem(TURN_ASSISTANT_STORAGE_KEY)).toBe('1');
    expect(readTurnAssistantEnabled()).toBe(true);
    saveTurnAssistantEnabled(false);
    expect(readTurnAssistantEnabled()).toBe(false);
  });

  it('extracts legal Action, Bonus Action, Reaction options and concentration spell', () => {
    const mockChar: TurnAssistantCharacterLike = {
      activeConditions: ["Concentrating: Hunter's Mark"],
      attacks: [{ name: 'Longbow' }],
      spells: [
        { name: 'Cure Wounds', level: 1, prepared: true, castingTime: '1 action' },
        { name: 'Misty Step', level: 2, prepared: true, castingTime: '1 bonus action' },
        { name: 'Shield', level: 1, prepared: true, castingTime: '1 reaction' },
        { name: 'Unprepared Spell', level: 1, prepared: false, castingTime: '1 bonus action' },
      ],
      features: [
        { name: 'Cunning Action', description: 'Take Dash, Disengage, or Hide as a bonus action.' },
      ],
    };

    const opts = analyzeTurnOptions(mockChar);
    expect(opts.actions).toContain('Longbow');
    expect(opts.actions).toContain('Cure Wounds');
    expect(opts.bonusActions).toContain('Misty Step');
    expect(opts.bonusActions).toContain('Cunning Action');
    expect(opts.bonusActions).not.toContain('Unprepared Spell');
    expect(opts.reactions).toContain('Shield');
    expect(opts.concentrationSpell).toBe("Hunter's Mark");
  });

  it('warns only when casting another concentration spell while concentrating', () => {
    expect(getConcentrationOverwriteWarning('Bless', 'Spirit Guardians', true)).toContain('Bless');
    expect(getConcentrationOverwriteWarning('Bless', 'Fireball', false)).toBeNull();
    expect(getConcentrationOverwriteWarning(null, 'Spirit Guardians', true)).toBeNull();
  });

  it('surfaces condition reminders and adds Escape Grapple when grappled', () => {
    const opts = analyzeTurnOptions({ activeConditions: ['Prone', 'Grappled'] });
    expect(opts.conditionTips.map((t) => t.condition)).toEqual(['Prone', 'Grappled']);
    expect(opts.actions).toContain('Escape Grapple');
  });

  it('clears actions, reactions, and concentration when incapacitated and ignores negated conditions', () => {
    const stunned = analyzeTurnOptions({
      activeConditions: ['Stunned', 'Concentrating: Bless'],
      attacks: [{ name: 'Longsword' }],
      spells: [{ name: 'Shield', level: 1, prepared: true, castingTime: '1 reaction' }],
    });
    expect(stunned.actions).toEqual([]);
    expect(stunned.bonusActions).toEqual([]);
    expect(stunned.reactions).toEqual([]);
    expect(stunned.concentrationSpell).toBeNull();

    const immune = analyzeTurnOptions({ activeConditions: ['immune: poisoned', 'not prone'] });
    expect(immune.conditionTips).toEqual([]);
  });

  it('does not truncate weapons/spells past 10 actions and matches bonus/reaction wording', () => {
    const opts = analyzeTurnOptions({
      attacks: [{ name: 'Longbow' }, { name: 'Dagger' }, { name: 'Shortsword' }],
      features: [
        { name: 'Cunning Action', description: 'You can take a bonus action on each of your turns.' },
        { name: 'Uncanny Dodge', description: 'You can use your reaction to halve the attack damage.' },
      ],
    });
    expect(opts.actions).toContain('Longbow');
    expect(opts.actions).toContain('Dagger');
    expect(opts.actions).toContain('Shortsword');
    expect(opts.bonusActions).toContain('Cunning Action');
    expect(opts.reactions).toContain('Uncanny Dodge');
  });

  it('includes 2024 standard actions when ruleset is 2024 and surfaces Heroic Inspiration', () => {
    const opts2024 = analyzeTurnOptions({
      ruleset: '2024',
      inspiration: true,
    });
    expect(opts2024.actions).toEqual(
      expect.arrayContaining(['Influence', 'Magic', 'Search', 'Study', 'Utilize'])
    );
    expect(opts2024.actions).not.toContain('Cast a Spell');
    expect(opts2024.heroicInspirationAvailable).toBe(true);

    const opts2014 = analyzeTurnOptions({ ruleset: '2014', inspiration: false });
    expect(opts2014.actions).toContain('Cast a Spell');
    expect(opts2014.actions).not.toContain('Utilize');
    expect(opts2014.heroicInspirationAvailable).toBeUndefined();
  });
});
