// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import { db } from '../../storage/db';
import type { Activity } from '../../types/compendium';

useFreshDatabase();
// Fixed dice: a natural 1 rolls no damage, and these tests look for the damage part of a card.
beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const attack: Activity = {
  id: 'act-claw',
  name: 'Claw',
  type: 'attack',
  actionEconomy: 'action',
  attackBonusFormula: '+4',
  damageFormula: '1d6+2',
  damageType: 'slashing',
};

function stubRoomChannel() {
  const posted: string[] = [];
  class FakeChannel {
    onmessage: ((ev: unknown) => void) | null = null;
    constructor(readonly name: string) {}
    postMessage(m: unknown) {
      if (this.name.startsWith('dnd-forge-room-')) posted.push(JSON.stringify(m));
    }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  return posted;
}

describe('game log in the store', () => {
  it('a sheet check makes one roll card and the line is saved to the gameLog table', async () => {
    const h = await setupStore();
    act(() => h.result.current.rollCheck({ label: 'Stealth', modifier: 5, kind: 'skill', skill: 'stealth' }));
    const line = h.result.current.consoleLines.find((l) => l.text.startsWith('Stealth'));
    expect(line?.card?.label).toBe('Stealth');
    expect(line?.card?.d20?.kept).toHaveLength(1);
    expect(line?.visibility).toBe('public');
    const campaignId = h.result.current.campaign.id;
    await waitFor(async () => {
      const rows = await db.gameLog.where('campaignId').equals(campaignId).toArray();
      expect(rows.some((r) => r.kind === 'roll' && r.text.startsWith('Stealth') && r.card?.label === 'Stealth')).toBe(true);
    });
    // the console line learns its row number once saved
    await waitFor(() => expect(h.result.current.consoleLines.find((l) => l.text.startsWith('Stealth'))?.seq).toBeGreaterThan(0));
  });

  it('system lines are not saved, chat is', async () => {
    const h = await setupStore();
    act(() => h.result.current.appendLog('just a system note', 'info'));
    act(() => {
      h.result.current.sendChat('  hello table  ');
    });
    const campaignId = h.result.current.campaign.id;
    await waitFor(async () => {
      const rows = await db.gameLog.where('campaignId').equals(campaignId).toArray();
      expect(rows.map((r) => r.text)).toEqual(['hello table']);
      expect(rows[0]?.kind).toBe('chat');
    });
  });

  it('a DM monster attack is hidden by default and never leaves the DM browser; the switch makes it public', async () => {
    const posted = stubRoomChannel();
    const h = await setupStore();
    act(() => h.result.current.addMonsterToEncounter('Ghoul', 12, 22, 2));
    act(() => h.result.current.hostLocalTable('LOG-HIDE'));
    posted.length = 0;
    const ghoul = () => h.result.current.encounter.combatants.find((c) => c.name === 'Ghoul')!;

    act(() => h.result.current.triggerCombatantActivity(ghoul().id, attack));
    const hidden = h.result.current.consoleLines.find((l) => l.text.includes('Claw Attack'));
    expect(hidden?.visibility).toBe('dm_hidden');
    expect(hidden?.card?.damage?.[0]?.type).toBe('slashing');
    expect(posted.join('\n')).not.toContain('Ghoul');
    expect(posted.join('\n')).not.toContain('"type":"roll"');
    // still saved for the DM's replay
    await waitFor(async () => expect((await db.gameLog.toArray()).some((r) => r.visibility === 'dm_hidden' && r.text.includes('Claw Attack'))).toBe(true));

    act(() => h.result.current.setDmRollsHidden(false));
    expect(localStorage.getItem('sidereroll-dm-rolls-hidden')).toBe('0');
    act(() => h.result.current.triggerCombatantActivity(ghoul().id, attack));
    expect(posted.join('\n')).toContain('"type":"roll"');
    expect(posted.join('\n')).toContain('Ghoul');
    act(() => h.result.current.disconnectLiveTable());
  });

  it('a hidden combatant rolling "publicly" is still hidden, so its name stays off the wire', async () => {
    const posted = stubRoomChannel();
    const h = await setupStore();
    act(() => h.result.current.addMonsterToEncounter('Lurkerwyrm', 12, 22, 2));
    act(() => h.result.current.setDmRollsHidden(false));
    const wyrm = () => h.result.current.encounter.combatants.find((c) => c.name === 'Lurkerwyrm')!;
    act(() => h.result.current.toggleCombatantHidden(wyrm().id));
    act(() => h.result.current.hostLocalTable('LOG-HIDDEN2'));
    posted.length = 0;
    act(() => h.result.current.triggerCombatantActivity(wyrm().id, attack));
    expect(h.result.current.consoleLines.find((l) => l.text.includes('Claw Attack'))?.visibility).toBe('dm_hidden');
    expect(posted.join('\n')).not.toContain('Lurkerwyrm');
    act(() => h.result.current.disconnectLiveTable());
  });

  it('attack and damage from a sheet activity are one card', async () => {
    const h = await setupStore();
    const activity = Object.values(h.result.current.resolvedSheet.actionsByEconomy)
      .flat()
      .find((a) => a.computedAttackBonus !== null && a.computedDamage);
    expect(activity).toBeDefined();
    act(() => h.result.current.triggerActivity(activity!));
    const line = h.result.current.consoleLines.find((l) => l.card?.damage && l.card.attack);
    expect(line?.card?.attack?.total).toBe(line?.card?.total);
    expect(line?.card?.damage).toHaveLength(1);
    expect(line?.text).toContain('Attack');
    expect(line?.text).toContain('Damage');
  });

  it('loads the last 200 lines of the campaign and pages older ones', async () => {
    const h = await setupStore();
    const campaignId = h.result.current.campaign.id;
    const rows = Array.from({ length: 450 }, (_, i) => ({
      campaignId,
      timestamp: 1000 + i,
      kind: 'chat' as const,
      senderId: 's',
      senderName: 'Ann',
      visibility: 'public' as const,
      tone: 'info' as const,
      text: `old ${i}`,
    }));
    await db.gameLog.bulkAdd(rows);
    // a campaign switch (away and back) re-runs the load of the last 200 lines
    await act(async () => {
      await h.result.current.createCampaign('Second', '');
    });
    await waitFor(() => expect(h.result.current.consoleLines.filter((l) => l.text.startsWith('old ')).length).toBe(0));
    await act(async () => {
      await h.result.current.switchCampaign(campaignId);
    });
    await waitFor(() => expect(h.result.current.consoleLines.filter((l) => l.text.startsWith('old ')).length).toBe(200));
    expect(h.result.current.consoleLines.find((l) => l.text.startsWith('old '))?.text).toBe('old 449');
    expect(h.result.current.canLoadOlderLog).toBe(true);
    await act(async () => {
      await h.result.current.loadOlderLog();
    });
    expect(h.result.current.consoleLines.filter((l) => l.text.startsWith('old ')).length).toBe(400);
    await act(async () => {
      await h.result.current.loadOlderLog();
    });
    expect(h.result.current.consoleLines.filter((l) => l.text.startsWith('old ')).length).toBe(450);
    expect(h.result.current.canLoadOlderLog).toBe(false);
  });
});
