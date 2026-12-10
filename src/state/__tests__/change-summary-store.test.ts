// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { previewRest } from '../../engine/change-summary';
import { setupStore, useFreshDatabase } from './storeHarness';

useFreshDatabase();

describe('Rest and level-up summaries', () => {
  it('a long rest logs what came back and offers Undo, which puts the damage back', async () => {
    const h = await setupStore();
    const max = h.result.current.rawChar.hp.max;
    await act(async () => h.result.current.adjustHp(-30)); // more than any temporary HP on the demo sheet
    const hurt = h.result.current.rawChar.hp.current;
    expect(hurt).toBeLessThan(max);

    await act(async () => h.result.current.takeRest('long_rest'));
    expect(h.result.current.rawChar.hp.current).toBe(max);
    const line = h.result.current.consoleLines.find((l) => l.text.startsWith('Completed Long Rest'))!;
    expect(line.text).toContain(`HP ${hurt} → ${max} (+${max - hurt})`);

    const offers = h.result.current.toasts.filter((t) => t.undoToken !== undefined);
    expect(offers).toHaveLength(1);
    expect(offers[0]!.text.startsWith(`Long rest: +${max - hurt} HP`)).toBe(true);
    expect(offers[0]!.undoToken).toBe(h.result.current.undoToken);

    await act(async () => h.result.current.undo());
    expect(h.result.current.rawChar.hp.current).toBe(hurt);
  });

  it('a rest with nothing to regain says so', async () => {
    const h = await setupStore();
    await act(async () => h.result.current.takeRest('long_rest'));
    await act(async () => h.result.current.takeRest('long_rest'));
    expect(h.result.current.consoleLines[0]!.text).toBe('Completed Long Rest: nothing to regain.');
    expect(h.result.current.toasts[0]!.text).toBe('Long rest: nothing to regain.');
  });

  it('a level-up says what was gained and can be undone from the toast', async () => {
    const h = await setupStore();
    const cls = h.result.current.rawChar.classes[0]!;
    const maxBefore = h.result.current.rawChar.hp.max;
    await act(async () =>
      h.result.current.applyLevelUpPlan({
        className: cls.className,
        hitDie: cls.hitDie,
        casterProgression: cls.casterProgression,
        hpGain: 6,
      })
    );
    const after = h.result.current.rawChar;
    expect(after.classes[0]!.level).toBe(cls.level + 1);
    const line = h.result.current.consoleLines.find((l) => l.text.startsWith(`Leveled up ${cls.className}`))!;
    expect(line.text).toContain(`${cls.className} ${cls.level} → ${cls.level + 1}`);
    expect(line.text).toContain(`Max HP ${maxBefore} → ${maxBefore + 6} (+6)`);

    const offer = h.result.current.toasts.find((t) => t.undoToken !== undefined)!;
    expect(offer.text).toContain(`${cls.className} ${cls.level + 1}`);
    expect(offer.text).toContain('+6 HP');
    expect(offer.undoToken).toBe(h.result.current.undoToken);

    await act(async () => h.result.current.undo());
    expect(h.result.current.rawChar.classes[0]!.level).toBe(cls.level);
    expect(h.result.current.rawChar.hp.max).toBe(maxBefore);
  });

  it('level 20 is the top: Level Up changes nothing past it (no HP from a level that is not gained)', async () => {
    const h = await setupStore();
    const cls = h.result.current.rawChar.classes[0]!;
    const plan = { className: cls.className, hitDie: cls.hitDie, casterProgression: cls.casterProgression, hpGain: 6 };
    for (let i = 0; i < 25; i++) await act(async () => h.result.current.applyLevelUpPlan(plan));
    const total = (): number => h.result.current.rawChar.classes.reduce((n, c) => n + c.level, 0);
    expect(total()).toBe(20);
    const maxAt20 = h.result.current.rawChar.hp.max;
    await act(async () => h.result.current.applyLevelUpPlan(plan));
    expect(total()).toBe(20);
    expect(h.result.current.rawChar.hp.max).toBe(maxAt20);
  });
});

describe('Rest preview matches the rest', () => {
  it.each(['short_rest', 'long_rest'] as const)('previewRest for a %s equals the lines the real rest logs', async (restType) => {
    const h = await setupStore();
    // spent slots, a pool, hit dice, HP, exhaustion and an active spell effect
    await act(async () => h.result.current.adjustHp(-30));
    await act(async () => h.result.current.setExhaustion(1));
    await act(async () => h.result.current.addCustomResourcePool('Test pool', 2, 'short_rest'));
    for (const pool of h.result.current.rawChar.resources) {
      await act(async () => h.result.current.adjustResourcePool(pool.id, -pool.max));
    }
    const before = h.result.current.rawChar;
    const preview = previewRest(before, restType);
    expect(preview.lines.length).toBeGreaterThan(0);

    await act(async () => h.result.current.takeRest(restType));
    const label = restType === 'long_rest' ? 'Completed Long Rest' : 'Completed Short Rest';
    const line = h.result.current.consoleLines.find((l) => l.text.startsWith(label))!;
    expect(line.text).toBe(`${label}: ${preview.lines.join(' · ')}.`);
    expect(h.result.current.toasts.some((t) => t.text === preview.headline)).toBe(true);
  });
});
