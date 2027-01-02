// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_EVENT_SFX,
  EVENT_SFX_STORAGE_KEY,
  getCustomInitiativeSoundUrl,
  isSafeAudioUrl,
  readEventSfxSettings,
  resolveSfxForLogLine,
  saveEventSfxSettings,
  setCustomInitiativeSoundUrl,
} from '../soundboard';

beforeEach(() => {
  localStorage.clear();
});

describe('soundboard event triggers', () => {
  it('defaults all event triggers off and persists updates in localStorage', () => {
    expect(readEventSfxSettings()).toEqual(DEFAULT_EVENT_SFX);
    saveEventSfxSettings({
      crit: true,
      fumble: false,
      spellCast: true,
      zeroHp: true,
      initiative: false,
      loot: true,
    });
    expect(readEventSfxSettings()).toEqual({
      crit: true,
      fumble: false,
      spellCast: true,
      zeroHp: true,
      initiative: false,
      loot: true,
    });
    expect(localStorage.getItem(EVENT_SFX_STORAGE_KEY)).toBeTruthy();
  });

  it('resolves Nat 20, Nat 1, spell casts, 0 HP, initiative, and loot according to enabled toggles', () => {
    const allOn = {
      crit: true,
      fumble: true,
      spellCast: true,
      zeroHp: true,
      initiative: true,
      loot: true,
    };
    expect(resolveSfxForLogLine({ text: 'Attack', card: { d20: { kept: [20] } } }, allOn)).toBe('fanfare');
    expect(resolveSfxForLogLine({ text: 'CRIT!', tone: 'crit' }, allOn)).toBe('fanfare');
    expect(resolveSfxForLogLine({ text: 'Attack', card: { d20: { kept: [1] } } }, allOn)).toBe('thunder');
    expect(resolveSfxForLogLine({ text: 'Critical miss!', tone: 'fumble' }, allOn)).toBe('thunder');
    expect(resolveSfxForLogLine({ text: 'Goblin drops to 0 HP!' }, allOn)).toBe('sword');
    expect(resolveSfxForLogLine({ text: 'Goblin dropped to 0 HP!' }, allOn)).toBe('sword');
    expect(resolveSfxForLogLine({ text: 'Hero is no longer unconscious.' }, allOn)).toBeNull();
    expect(resolveSfxForLogLine({ text: 'Rolled initiative for the party.' }, allOn)).toBe('initiative');
    expect(resolveSfxForLogLine({ text: 'Claimed 50 gp from the chest.' }, allOn)).toBe('coins');
    expect(resolveSfxForLogLine({ text: 'Pip casts Fireball (3rd-level spell slot).' }, allOn)).toBe('fireball');
    expect(resolveSfxForLogLine({ text: 'Attack', card: { d20: { kept: [14] } } }, allOn)).toBeNull();
    expect(resolveSfxForLogLine({ text: 'Attack', card: { d20: { kept: [20] } } }, DEFAULT_EVENT_SFX)).toBeNull();
  });

  it('validates custom initiative audio URLs and blocks unsafe schemes', () => {
    const safeHttps = ['https:', '//localhost/horn.mp3'].join('');
    expect(isSafeAudioUrl('')).toBe(true);
    expect(isSafeAudioUrl(safeHttps)).toBe(true);
    expect(isSafeAudioUrl('./sounds/horn.ogg')).toBe(true);
    expect(isSafeAudioUrl('/sounds/horn.wav')).toBe(true);
    expect(isSafeAudioUrl('data:audio/mpeg;base64,SUQz')).toBe(true);
    expect(isSafeAudioUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAudioUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeAudioUrl('//untrusted/a.mp3')).toBe(false);

    expect(setCustomInitiativeSoundUrl('javascript:alert(1)')).toBe(false);
    expect(getCustomInitiativeSoundUrl()).toBe('');
    expect(setCustomInitiativeSoundUrl(safeHttps)).toBe(true);
    expect(getCustomInitiativeSoundUrl()).toBe(safeHttps);
  });
});
