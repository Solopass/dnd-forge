// @vitest-environment jsdom
// Light checks of the headless combat simulator (tools/combat-sim): a few short fights through the real store.
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { parseArgs } from '../../../tools/combat-sim/src/args';
import { diceBounds } from '../../../tools/combat-sim/src/checks';
import { runFight, type FightOptions } from '../../../tools/combat-sim/src/fight';
import { buildParty } from '../../../tools/combat-sim/src/party';
import { findSimScenario } from '../../../tools/combat-sim/src/scenarios';
import { loadCustomRepoEntities } from '../../engine/custom-content-loader';
import { useSlimCompendium } from './test-compendium';

vi.setConfig({ testTimeout: 60_000 });
useSlimCompendium();

async function fight(seed: number, options: FightOptions = {}, id = 'skirmish') {
  const scenario = findSimScenario(id);
  if (!scenario) throw new Error(`no scenario ${id}`);
  return runFight(scenario, seed, buildParty(scenario.party, await loadCustomRepoEntities()), options);
}

describe('combat simulator', () => {
  it('plays a fight to the end with no broken rule, and the same seed gives the same fight', async () => {
    const first = await fight(1);
    expect(first.errors).toEqual([]);
    expect(first.broken).toEqual([]);
    expect(first.outcome).not.toBe('error');
    expect(first.events.length).toBeGreaterThan(10);
    const again = await fight(1);
    expect(again.events).toEqual(first.events);
  });

  it('reports a deliberately injected fault', async () => {
    let hurt = false;
    let refilled = false;
    // upcast: the casters spend a slot on their first turns
    const result = await fight(1, {
      maxRounds: 2,
      afterAction: async (m, info) => {
        const bystander = m.get().encounter.combatants.find((c) => c.kind === 'monster' && c.id !== info.actorId && !info.targetIds?.includes(c.id));
        if (!hurt && info.kind === 'advance' && bystander) {
          hurt = true;
          await m.run((s) => s.adjustCombatantHp(bystander.id, -1));
        }
        if (!refilled && info.spend) {
          refilled = true;
          const pool = info.spend.poolId;
          await m.run((s) => s.persistCharacter((c) => ({ ...c, resources: c.resources.map((r) => (r.id === pool ? { ...r, current: r.max } : r)) })));
        }
      },
    }, 'upcast');
    const rules = result.broken.map((f) => f.rule);
    expect(hurt).toBe(true);
    expect(rules).toContain('untargeted_hp_changed');
    expect(refilled).toBe(true);
    expect(rules).toContain('resource_spend');
  });

  it('rejects bad input with a plain message and bounds dice', () => {
    for (const argv of [[], ['--scenario', 'nope'], ['--fights', 'x'], ['--party', 'fighter'], ['--bogus']]) {
      const parsed = parseArgs(argv);
      expect(parsed.ok).toBe(false);
    }
    expect(parseArgs(['--party', 'fighter,wizard', '--level', '5', '--monsters', 'Ogre,Goblin x3'])).toMatchObject({ ok: true });
    expect(diceBounds('2d6+3')).toEqual({ min: 5, max: 15 });
    expect(diceBounds('1d8', true)).toEqual({ min: 2, max: 16 });
  });
});
