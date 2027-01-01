import { describe, expect, it } from 'vitest';
import { buildStarterSessionPack } from '../starter-session';

describe('buildStarterSessionPack', () => {
  it('creates 1 location, 2 NPCs, 1 quest with @[Entity] cross-links and a starter encounter', () => {
    const pack = buildStarterSessionPack({ partyLevels: [1, 1, 1, 1], seed: 'test1' });

    expect(pack.entries).toHaveLength(4);
    expect(pack.entries.filter((e) => e.category === 'location')).toHaveLength(1);
    expect(pack.entries.filter((e) => e.category === 'npc')).toHaveLength(2);
    expect(pack.entries.filter((e) => e.category === 'quest')).toHaveLength(1);

    const loc = pack.entries.find((e) => e.category === 'location')!;
    const quest = pack.entries.find((e) => e.category === 'quest')!;
    expect(loc.id).toBe('starter-loc-test1');
    expect(loc.pinned).toBe(true);
    expect(loc.body).toContain('@[Maren Hearthwell]');
    expect(loc.body).toContain('@[Verrin Slate]');
    expect(quest.body).toContain('@[Oakhaven Crossroads]');

    expect(pack.encounter.title).toBe('Ambush at the Old Mill');
    expect(pack.encounter.monsters.length).toBeGreaterThan(0);
    expect(pack.encounter.monsters[0]?.name).toBe('Goblin');
  });

  it('scales monster selection for higher-level parties', () => {
    const low = buildStarterSessionPack({ partyLevels: [1, 1, 1, 1], seed: 'low' });
    const mid = buildStarterSessionPack({ partyLevels: [5, 5, 5, 5], seed: 'mid' });
    const high = buildStarterSessionPack({ partyLevels: [9, 9, 9, 9], seed: 'high' });

    expect(low.encounter.monsters.map((m) => m.name)).toEqual(['Goblin']);
    expect(mid.encounter.monsters.map((m) => m.name)).toContain('Bugbear');
    expect(high.encounter.monsters.map((m) => m.name)).toContain('Ogre');
    expect(high.encounter.adjustedXp).toBeGreaterThan(low.encounter.adjustedXp);
  });
});
