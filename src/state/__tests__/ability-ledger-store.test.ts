// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('Level-Up writes the ability ledger', () => {
  it('a +2 STR ASI is one `asi` entry with the level, and the score card names it', async () => {
    const h = await setupStore();
    const cls = h.result.current.rawChar.classes[0]!;
    const before = h.result.current.rawChar;
    await act(async () =>
      h.result.current.applyLevelUpPlan({
        className: cls.className,
        hitDie: cls.hitDie,
        casterProgression: cls.casterProgression,
        hpGain: 6,
        abilityIncreases: { str: 2 },
      })
    );
    const after = h.result.current.rawChar;
    expect(after.bonusAbilities.str).toBe(before.bonusAbilities.str + 2);
    const entries = (after.abilityBonusSources ?? []).filter((e) => e.kind === 'asi');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ ability: 'str', value: 2, level: after.classes.reduce((n, c) => n + c.level, 0) });
    const parts = h.result.current.resolvedSheet.breakdowns['ability.str']!.parts;
    expect(parts.find((p) => p.source?.kind === 'asi')).toMatchObject({ value: 2, detail: `level ${entries[0]!.level}` });
  });

  it('a level-up without an ASI writes no entry', async () => {
    const h = await setupStore();
    const cls = h.result.current.rawChar.classes[0]!;
    const had = h.result.current.rawChar.abilityBonusSources?.length ?? 0;
    await act(async () => h.result.current.applyLevelUpPlan({ className: cls.className, hitDie: cls.hitDie, casterProgression: cls.casterProgression, hpGain: 6 }));
    expect(h.result.current.rawChar.abilityBonusSources?.length ?? 0).toBe(had);
  });
});
