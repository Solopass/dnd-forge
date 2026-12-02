// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act } from '@testing-library/react';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('level-up class choices', () => {
  it('adds the picked fighting style and doubles a chosen proficient skill', async () => {
    const h = await setupStore();
    const style = h.result.current.compendium.find((e) => e.name === 'Fighting Style: Defense' && e.ruleset === '2014')!;
    expect(style).toBeTruthy();
    expect(h.result.current.rawChar.skillProficiencies.history).toBe(1);
    act(() =>
      h.result.current.applyLevelUpPlan({
        className: 'Fighter',
        hitDie: 10,
        casterProgression: 'none',
        hpGain: 6,
        choiceEntityIds: [style.id],
        expertiseSkills: ['history', 'arcana'],
      })
    );
    const raw = h.result.current.rawChar;
    expect(raw.classes.find((c) => c.className === 'Fighter')?.level).toBe(1);
    expect(raw.items.some((i) => i.id === style.id)).toBe(true);
    expect(raw.skillProficiencies.history).toBe(2);
    // arcana was already expertise: stays 2; a non-proficient skill is never promoted
    expect(raw.skillProficiencies.arcana).toBe(2);
    act(() =>
      h.result.current.applyLevelUpPlan({
        className: 'Fighter', hitDie: 10, casterProgression: 'none', hpGain: 6, expertiseSkills: ['athletics'],
      })
    );
    expect(h.result.current.rawChar.skillProficiencies.athletics).toBe(0);
  });
});
