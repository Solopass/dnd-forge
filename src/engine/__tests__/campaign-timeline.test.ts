import { describe, expect, it } from 'vitest';
import { buildCampaignTimeline } from '../campaign-timeline';
import type { CampaignRecord } from '../../types/campaign';

function makeCampaign(overrides: Partial<CampaignRecord> = {}): CampaignRecord {
  return {
    id: 'camp-1',
    name: 'Moonwell',
    setting: 'Sword Coast',
    clock: { day: 12, hour: 8, minute: 30, calendarName: 'Harptos', weather: 'Clear', activeTimers: [] },
    partyXpTotal: 0,
    partyLootGp: 0,
    partyLootItems: [],
    entries: [],
    packs: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('campaign-timeline', () => {
  it('merges clock, sessions, completed downtime, and public binder milestones newest first', () => {
    const campaign = makeCampaign({
      sessions: [
        { id: 's-1', campaignId: 'camp-1', number: 1, title: 'Session 1: Ambush', startedAt: Date.parse('2026-12-10T18:00:00.000Z'), endedAt: Date.parse('2026-12-10T21:00:00.000Z') },
      ],
      downtimeProjects: [
        { id: 'd-done', ownerName: 'Brenna', title: 'Craft Shield', kind: 'craft', daysDone: 5, daysTotal: 5 },
        { id: 'd-wip', ownerName: 'Pip', title: 'Scribe Scroll', kind: 'scribe', daysDone: 2, daysTotal: 5 },
      ],
      entries: [
        { id: 'e-quest', category: 'quest', title: 'Clear the Ruins', summary: 'Found the relic', body: '', tags: [], status: 'completed', updatedAt: '2026-12-15T12:00:00.000Z' },
        { id: 'e-secret', category: 'quest', title: 'Secret Traitor', summary: 'Hidden', body: '', tags: [], status: 'secret', updatedAt: '2026-12-20T12:00:00.000Z' },
      ],
    });

    const items = buildCampaignTimeline(campaign);
    expect(items.map((i) => i.id)).toEqual([
      'timeline-clock-now',
      'timeline-entry-e-quest',
      'timeline-session-s-1',
      'timeline-downtime-d-done',
    ]);
    expect(items[0]?.title).toBe('Current Day 12 (08:30)');
  });

  it('includes secret entries only when includeSecrets is true', () => {
    const campaign = makeCampaign({
      entries: [
        { id: 'e-secret', category: 'quest', title: 'Secret Plot', summary: '', body: '', tags: [], status: 'secret', updatedAt: '2026-12-20T12:00:00.000Z' },
      ],
    });

    expect(buildCampaignTimeline(campaign).some((i) => i.entryId === 'e-secret')).toBe(false);
    expect(buildCampaignTimeline(campaign, { includeSecrets: true }).some((i) => i.entryId === 'e-secret')).toBe(true);
  });

  it('handles empty campaign without clock, in-progress sessions, timestamp ties, and invalid updatedAt', () => {
    const empty = makeCampaign({ clock: undefined });
    expect(buildCampaignTimeline(empty)).toEqual([]);

    const campaign = makeCampaign({
      clock: { day: 3, hour: 99, minute: -5, calendarName: 'Harptos', weather: '', activeTimers: [] },
      sessions: [
        { id: 's-live', campaignId: 'camp-1', number: 2, title: 'Live Session', startedAt: Date.parse('2026-12-12T10:00:00.000Z') },
      ],
      entries: [
        { id: 'e-tie-b', category: 'quest', title: 'Tie B', summary: '', body: '', tags: [], status: 'active', updatedAt: '2026-12-12T10:00:00.000Z' },
        { id: 'e-tie-a', category: 'quest', title: 'Tie A', summary: '', body: '', tags: [], status: 'active', updatedAt: '2026-12-12T10:00:00.000Z' },
        { id: 'e-bad-date', category: 'quest', title: 'Bad Date', summary: '', body: '', tags: [], status: 'active', updatedAt: 'not-a-date' },
        { id: 'e-npc-done', category: 'npc', title: 'Finished NPC', summary: '', body: '', tags: [], status: 'completed', updatedAt: '2026-12-14T10:00:00.000Z' },
      ],
    });

    const items = buildCampaignTimeline(campaign);
    expect(items[0]?.title).toBe('Current Day 3 (23:00)');
    expect(items.find((i) => i.id === 'timeline-session-s-live')?.detail).toBe('In progress');
    expect(items.some((i) => i.entryId === 'e-npc-done')).toBe(false);
    expect(items.find((i) => i.entryId === 'e-bad-date')?.dateLabel).toBe('');
    expect(items.find((i) => i.entryId === 'e-bad-date')?.sortAt).toBe(0);
    // Deterministic id tie-breaker on matching timestamps
    const tieIds = items.filter((i) => i.sortAt === Date.parse('2026-12-12T10:00:00.000Z')).map((i) => i.id);
    expect(tieIds).toEqual(['timeline-entry-e-tie-a', 'timeline-entry-e-tie-b', 'timeline-session-s-live']);
  });
});
