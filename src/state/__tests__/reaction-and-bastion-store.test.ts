// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { canCombatantTakeReaction, classifyReactionTrigger } from '../../engine/reactions';
import type { RawCharacterState, ResolvedActivity } from '../../types/character';
import type { CompendiumEntity } from '../../types/compendium';
import { logTexts, setupStore, useFreshDatabase, type StoreHook } from './storeHarness';

useFreshDatabase();

const COUNTERSPELL = {
  id: 'spell-counterspell',
  name: 'Counterspell',
  source: 'x',
  ruleset: '2014',
  category: 'spell',
  spellLevel: 3,
  castingTime: '1 reaction',
  range: '60 feet',
  duration: 'Instantaneous',
  components: 'S',
  prepared: true,
  entries: ['You attempt to interrupt a creature in the process of casting a spell within 60 feet.'],
  activities: [{ id: 'act-counterspell', name: 'Counterspell', type: 'utility', actionEconomy: 'reaction', spellLevel: 3 }],
} as unknown as CompendiumEntity;

const SILVERY_BARBS = {
  id: 'spell-silvery-barbs',
  name: 'Silvery Barbs',
  source: 'x',
  ruleset: '2014',
  category: 'spell',
  spellLevel: 1,
  castingTime: '1 reaction',
  range: '60 feet',
  duration: 'Instantaneous',
  components: 'V',
  prepared: true,
  entries: ['You magically distract the triggering creature and turn its momentary uncertainty into encouragement for another creature.'],
  activities: [{ id: 'act-silvery-barbs', name: 'Silvery Barbs', type: 'utility', actionEconomy: 'reaction', spellLevel: 1 }],
} as unknown as CompendiumEntity;

const ABSORB_ELEMENTS = {
  id: 'spell-absorb-elements',
  name: 'Absorb Elements',
  source: 'x',
  ruleset: '2014',
  category: 'spell',
  spellLevel: 1,
  castingTime: '1 reaction',
  range: 'Self',
  duration: '1 round',
  components: 'S',
  prepared: true,
  entries: ['You have resistance to the triggering elemental damage type until the start of your next turn.'],
  activities: [{ id: 'act-absorb-elements', name: 'Absorb Elements', type: 'utility', actionEconomy: 'reaction', spellLevel: 1 }],
} as unknown as CompendiumEntity;

async function newCharacter(h: StoreHook, name: string, patch: Partial<RawCharacterState> = {}) {
  await act(async () => h.result.current.createNewCharacter(name));
  await act(async () =>
    h.result.current.persistCharacter((c) => ({
      ...c,
      hp: { current: 40, max: 40, temp: 0 },
      ...patch,
    }))
  );
  return h.result.current.rawChar.id;
}

describe('2024 Bastion Turn clock reminder', () => {
  it('logs and toasts a Bastion Turn reminder only when crossing a 7-day boundary with a bastion project', async () => {
    const h = await setupStore();

    // Non-bastion project crossing Day 7 should stay silent.
    act(() => {
      h.result.current.upsertDowntimeProject({
        id: 'proj-craft',
        ownerName: 'Party',
        title: 'Scribe Scroll',
        kind: 'craft',
        daysDone: 0,
        daysTotal: 10,
      });
    });
    act(() => {
      h.result.current.advanceCampaignClock(7 * 24 * 60);
    });
    expect(logTexts(h).some((t) => t.includes('2024 Bastion Turn reached'))).toBe(false);

    // Add a bastion project; advancing 5 days (no boundary crossed) should not trigger.
    act(() => {
      h.result.current.upsertDowntimeProject({
        id: 'proj-bastion',
        ownerName: 'Party',
        title: 'Keep Garden',
        kind: 'bastion',
        daysDone: 0,
        daysTotal: 7,
      });
    });
    act(() => {
      h.result.current.advanceCampaignClock(5 * 24 * 60);
    });
    expect(logTexts(h).some((t) => t.includes('2024 Bastion Turn reached'))).toBe(false);

    // Advancing 2 more days crosses the Day 14 boundary -> triggers log + toast.
    act(() => {
      h.result.current.advanceCampaignClock(2 * 24 * 60);
    });
    const nextDay = h.result.current.campaign.clock.day;
    expect(logTexts(h).some((t) => t.includes(`2024 Bastion Turn reached (Day ${nextDay})`))).toBe(true);
    const toast = h.result.current.toasts.find((t) => t.text.includes(`2024 Bastion Turn reached (Day ${nextDay})`));
    expect(toast?.action?.label).toBe('Roll Event');
    act(() => {
      toast?.action?.onClick();
    });
    expect(logTexts(h).some((t) => /^Bastion Event \(d100: \d+\) — /.test(t))).toBe(true);
  });
});

describe('spell_cast and failed_check_or_save reaction triggers', () => {
  it('prompts Counterspell within 60 ft on a leveled non-ritual spell, and skips out-of-range, ritual, and self', async () => {
    const h = await setupStore();
    const rival = await newCharacter(h, 'Rival Mage', { items: [structuredClone(COUNTERSPELL)] });
    const caster = await newCharacter(h, 'Caster', { items: [structuredClone(COUNTERSPELL)] });

    await act(async () => h.result.current.resetEncounter());
    for (const c of h.result.current.encounter.combatants) {
      await act(async () => h.result.current.removeCombatant(c.id));
    }
    await act(async () => h.result.current.addPartyToEncounter([caster, rival]));
    await act(async () => h.result.current.moveCombatantToken(caster, 0, 0));
    await act(async () => h.result.current.moveCombatantToken(rival, 6, 0)); // 30 ft at 5 ft/cell

    const spellActivity: ResolvedActivity = {
      id: 'act-test-spell',
      name: 'Test Bolt',
      type: 'utility',
      actionEconomy: 'action',
      spellLevel: 1,
      parentItemId: 'item-test-spell',
      parentItemName: 'Test Bolt',
      concentration: false,
      computedAttackBonus: null,
      computedSaveDc: null,
      computedDamage: null,
    };

    // Cast leveled non-ritual spell -> Rival Mage within 60 ft gets prompted (never the caster).
    await act(async () => {
      h.result.current.triggerActivity(spellActivity, 1, false, []);
    });
    expect(h.result.current.pendingReactionPrompt?.combatantId).toBe(rival);
    expect(h.result.current.pendingReactionPrompt?.event).toBe('spell_cast');
    expect(h.result.current.pendingReactionPrompt?.prompts.some((p) => p.activity.name === 'Counterspell')).toBe(true);

    // Clear and cast as ritual -> no prompt.
    await act(async () => h.result.current.clearPendingReactionPrompt());
    await act(async () => {
      h.result.current.triggerActivity(spellActivity, 1, true, []);
    });
    expect(h.result.current.pendingReactionPrompt).toBeNull();

    // Move rival beyond 60 ft (20 cells = 100 ft) -> no prompt.
    await act(async () => h.result.current.moveCombatantToken(rival, 20, 0));
    await act(async () => {
      h.result.current.triggerActivity(spellActivity, 1, false, []);
    });
    expect(h.result.current.pendingReactionPrompt).toBeNull();
  });

  it('triggers failed_check_or_save on a failed non-elemental save and prioritizes elemental_damage when elemental damage lands', async () => {
    const h = await setupStore();
    const saver = await newCharacter(h, 'Alden', {
      items: [structuredClone(SILVERY_BARBS), structuredClone(ABSORB_ELEMENTS)],
    });

    await act(async () => h.result.current.resetEncounter());
    for (const c of h.result.current.encounter.combatants) {
      await act(async () => h.result.current.removeCombatant(c.id));
    }
    await act(async () => h.result.current.addPartyToEncounter([saver]));

    // Force a failed save (d20 rolls 1).
    vi.spyOn(Math, 'random').mockReturnValue(0);

    // 1. Non-elemental psychic save -> failed_check_or_save prompt (Silvery Barbs).
    await act(async () => {
      h.result.current.targetSaveCombatants(
        'Goblin Hexer',
        [saver],
        {
          id: 'save-psychic',
          name: 'Mind Spike',
          type: 'save',
          actionEconomy: 'action',
          saveAbility: 'wis',
          damageFormula: '1d4',
          damageType: 'psychic',
        },
        30
      );
    });
    expect(h.result.current.pendingReactionPrompt?.combatantId).toBe(saver);
    expect(h.result.current.pendingReactionPrompt?.event).toBe('failed_check_or_save');
    expect(h.result.current.pendingReactionPrompt?.prompts.some((p) => p.activity.name === 'Silvery Barbs')).toBe(true);

    // 2. Elemental fire save -> elemental_damage prompt (Absorb Elements) takes precedence.
    await act(async () => h.result.current.clearPendingReactionPrompt());
    await act(async () => {
      h.result.current.targetSaveCombatants(
        'Red Wyrmling',
        [saver],
        {
          id: 'save-fire',
          name: 'Fire Breath',
          type: 'save',
          actionEconomy: 'action',
          saveAbility: 'dex',
          damageFormula: '2d6',
          damageType: 'fire',
        },
        30
      );
    });
    expect(h.result.current.pendingReactionPrompt?.combatantId).toBe(saver);
    expect(h.result.current.pendingReactionPrompt?.event).toBe('elemental_damage');
    expect(h.result.current.pendingReactionPrompt?.prompts.some((p) => p.activity.name === 'Absorb Elements')).toBe(true);
  });

  it('triggers damage_taken on non-elemental attack hits (Hellish Rebuke)', async () => {
    const h = await setupStore();
    const hellish = {
      id: 'spell-hellish-rebuke',
      name: 'Hellish Rebuke',
      source: 'x',
      ruleset: '2014',
      category: 'spell',
      spellLevel: 1,
      castingTime: '1 reaction',
      range: '60 feet',
      duration: 'Instantaneous',
      components: 'V, S',
      prepared: true,
      entries: ['You point your finger, and the creature that damaged you is momentarily surrounded by hellish flames.'],
      activities: [{ id: 'act-hellish-rebuke', name: 'Hellish Rebuke', type: 'save', actionEconomy: 'reaction', spellLevel: 1 }],
    } as unknown as CompendiumEntity;

    const target = await newCharacter(h, 'Tiefling', { items: [structuredClone(hellish)] });
    await act(async () => h.result.current.resetEncounter());
    for (const c of h.result.current.encounter.combatants) {
      await act(async () => h.result.current.removeCombatant(c.id));
    }
    await act(async () => h.result.current.addPartyToEncounter([target]));

    vi.spyOn(Math, 'random').mockReturnValue(0.95);
    await act(async () => {
      h.result.current.targetAttackCombatants('Bandit', [target], {
        id: 'atk-slash',
        name: 'Scimitar',
        type: 'attack',
        actionEconomy: 'action',
        attackBonusFormula: '+20',
        damageFormula: '4',
        damageType: 'slashing',
      });
    });
    expect(h.result.current.pendingReactionPrompt?.combatantId).toBe(target);
    expect(h.result.current.pendingReactionPrompt?.event).toBe('damage_taken');
    expect(h.result.current.pendingReactionPrompt?.prompts.some((p) => p.activity.name === 'Hellish Rebuke')).toBe(true);
  });

  it('triggers falling (Feather Fall) within 60 ft on a >= 10 ft fall, and skips 5 ft drops and out-of-range allies', async () => {
    const h = await setupStore();
    const featherFall = {
      id: 'spell-feather-fall',
      name: 'Feather Fall',
      source: 'x',
      ruleset: '2014',
      category: 'spell',
      spellLevel: 1,
      castingTime: '1 reaction',
      range: '60 feet',
      duration: '1 minute',
      components: 'V, M',
      prepared: true,
      entries: ['Choose up to five falling creatures within range.'],
      activities: [{ id: 'act-feather-fall', name: 'Feather Fall', type: 'utility', actionEconomy: 'reaction', spellLevel: 1 }],
    } as unknown as CompendiumEntity;

    const watcher = await newCharacter(h, 'Feather Watcher', { items: [structuredClone(featherFall)] });
    const climber = await newCharacter(h, 'Climber');
    await act(async () => h.result.current.resetEncounter());
    for (const c of h.result.current.encounter.combatants) {
      await act(async () => h.result.current.removeCombatant(c.id));
    }
    await act(async () => h.result.current.addPartyToEncounter([climber, watcher]));
    await act(async () => h.result.current.moveCombatantToken(climber, 0, 0));
    await act(async () => h.result.current.moveCombatantToken(watcher, 6, 0)); // 30 ft away

    // 5 ft hop (0 dice) -> no prompt
    await act(async () => h.result.current.setCombatantElevation(climber, 5));
    await act(async () => h.result.current.resolveCombatantFall(climber));
    expect(h.result.current.pendingReactionPrompt).toBeNull();

    // 30 ft fall with watcher within 60 ft -> Feather Fall prompt
    await act(async () => h.result.current.setCombatantElevation(climber, 30));
    await act(async () => h.result.current.resolveCombatantFall(climber));
    expect(h.result.current.pendingReactionPrompt?.combatantId).toBe(watcher);
    expect(h.result.current.pendingReactionPrompt?.event).toBe('falling');
    expect(h.result.current.pendingReactionPrompt?.prompts.some((p) => p.activity.name === 'Feather Fall')).toBe(true);

    // Move watcher beyond 60 ft -> no prompt
    await act(async () => h.result.current.clearPendingReactionPrompt());
    await act(async () => h.result.current.moveCombatantToken(watcher, 20, 0));
    await act(async () => h.result.current.setCombatantElevation(climber, 30));
    await act(async () => h.result.current.resolveCombatantFall(climber));
    expect(h.result.current.pendingReactionPrompt).toBeNull();
  });
});

describe('reaction engine eligibility and classification', () => {
  it('blocks reactions when spent, at 0 HP, or incapacitated', () => {
    expect(canCombatantTakeReaction({ hp: { current: 10 }, conditions: [] })).toBe(true);
    expect(canCombatantTakeReaction({ hp: { current: 10 }, conditions: ['Prone'] })).toBe(true);
    expect(canCombatantTakeReaction({ hp: { current: 10 }, conditions: [], turnEconomyUsed: { reaction: true } })).toBe(false);
    expect(canCombatantTakeReaction({ hp: { current: 0 }, conditions: [] })).toBe(false);
    for (const cond of ['Incapacitated', 'Paralyzed', 'Petrified', 'Stunned', 'Unconscious']) {
      expect(canCombatantTakeReaction({ hp: { current: 10 }, conditions: [cond] })).toBe(false);
    }
  });

  it('classifies Indomitable and Flash of Genius under failed_check_or_save', () => {
    expect(classifyReactionTrigger('Indomitable').trigger).toBe('failed_check_or_save');
    expect(classifyReactionTrigger('Flash of Genius').trigger).toBe('failed_check_or_save');
  });
});
