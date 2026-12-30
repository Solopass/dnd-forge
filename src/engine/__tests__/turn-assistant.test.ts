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
});
