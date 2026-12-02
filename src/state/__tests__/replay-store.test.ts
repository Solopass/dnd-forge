// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import { db } from '../../storage/db';
import { buildTimeline, restoreImages, stateAt } from '../../engine/replay';

useFreshDatabase();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('session replay in the store', () => {
  it('records a session between Start and End: a keyframe, coalesced diffs, log rows with the session id', async () => {
    const h = await setupStore();
    expect(h.result.current.activeSession).toBeNull();
    act(() => {
      h.result.current.setAutoRecordSessions(false);
    });
    let id = '';
    act(() => {
      const s = h.result.current.startSession('Opening night');
      id = s!.id;
    });
    expect(h.result.current.activeSession?.title).toBe('Opening night');
    expect(h.result.current.activeSession?.number).toBe(1);
    expect(h.result.current.campaign.sessions?.map((s) => s.id)).toEqual([id]);

    const mover = h.result.current.encounter.combatants[0]!.id;
    // two quick moves: the second state wins and no more than one frame a second is made
    act(() => h.result.current.moveCombatantToken(mover, 3, 3));
    act(() => h.result.current.moveCombatantToken(mover, 4, 5));
    act(() => h.result.current.rollCheck({ label: 'Stealth', modifier: 5, kind: 'skill', skill: 'stealth' }));
    await sleep(1300);
    act(() => h.result.current.moveCombatantToken(mover, 6, 7));
    await act(async () => {
      await h.result.current.endSession();
    });
    expect(h.result.current.activeSession).toBeNull();
    const ended = h.result.current.campaign.sessions?.find((s) => s.id === id);
    expect(ended?.endedAt).toBeGreaterThan(ended!.startedAt);

    const campaignId = h.result.current.campaign.id;
    const data = await h.result.current.loadReplayData({ sessionId: id, campaignId, from: ended!.startedAt - 1, to: ended!.endedAt! + 1 });
    expect(data.frames[0]?.kind).toBe('key');
    expect(data.frames.length).toBeLessThanOrEqual(4);
    expect(data.frames.length).toBeGreaterThanOrEqual(2);
    expect(data.events.some((e) => e.text.startsWith('Stealth'))).toBe(true);
    const rows = await db.gameLog.where('campaignId').equals(campaignId).toArray();
    expect(rows.find((r) => r.text.startsWith('Stealth'))?.sessionId).toBe(id);

    const tl = buildTimeline(data.frames, data.events);
    const last = stateAt(tl, tl.endAt)!;
    expect(restoreImages(last, data.assets).combatants.find((c) => c.id === mover)).toMatchObject({ x: 6, y: 7 });
    const middle = stateAt(tl, data.frames[1]!.timestamp)!;
    expect(middle.combatants.find((c) => c.id === mover)).toMatchObject({ x: 4, y: 5 });
  });

  it('with auto-record on, the first change opens a session; with it off, nothing is recorded', async () => {
    const h = await setupStore();
    const mover = h.result.current.encounter.combatants[0]!.id;
    expect(h.result.current.activeSession).toBeNull();
    act(() => h.result.current.moveCombatantToken(mover, 2, 2));
    await waitFor(() => expect(h.result.current.activeSession?.auto).toBe(true));
    await act(async () => {
      await h.result.current.endSession();
    });
    expect(await db.replayFrames.count()).toBeGreaterThan(0);

    act(() => h.result.current.setAutoRecordSessions(false));
    const before = await db.replayFrames.count();
    act(() => h.result.current.moveCombatantToken(mover, 5, 5));
    await sleep(500);
    expect(h.result.current.activeSession).toBeNull();
    expect(await db.replayFrames.count()).toBe(before);
  });

  it('numbers sessions, renames one, and deleting a replay keeps the game log', async () => {
    const h = await setupStore();
    act(() => h.result.current.setAutoRecordSessions(false));
    act(() => {
      h.result.current.startSession();
    });
    act(() => h.result.current.rollCheck({ label: 'Arcana', modifier: 1, kind: 'skill', skill: 'arcana' }));
    await act(async () => {
      await h.result.current.endSession();
    });
    let second = '';
    act(() => {
      second = h.result.current.startSession()!.id;
    });
    expect(h.result.current.activeSession?.number).toBe(2);
    act(() => h.result.current.renameSession(second, 'The Vault'));
    expect(h.result.current.activeSession?.title).toBe('The Vault');
    const firstId = h.result.current.campaign.sessions![0]!.id;
    await act(async () => {
      await h.result.current.deleteSessionReplay(firstId);
    });
    expect(await db.replayFrames.where('sessionId').equals(firstId).count()).toBe(0);
    expect(h.result.current.campaign.sessions?.map((s) => s.id)).toEqual([second]);
    await waitFor(async () => {
      const rows = await db.gameLog.toArray();
      expect(rows.some((r) => r.text.startsWith('Arcana'))).toBe(true);
    });
  });

  it('stores a map picture once however many frames follow', async () => {
    const h = await setupStore();
    act(() => h.result.current.setAutoRecordSessions(false));
    act(() => h.result.current.setEncounterMapImage(`data:image/png;base64,${'Q'.repeat(3000)}`));
    act(() => {
      h.result.current.startSession();
    });
    const mover = h.result.current.encounter.combatants[0]!.id;
    for (let i = 0; i < 3; i++) {
      act(() => h.result.current.moveCombatantToken(mover, i, i));
      await sleep(1100);
    }
    await act(async () => {
      await h.result.current.endSession();
    });
    expect(await db.replayAssets.count()).toBe(1);
    const frames = await db.replayFrames.toArray();
    expect(frames.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(frames)).not.toContain('base64');
  });
});
