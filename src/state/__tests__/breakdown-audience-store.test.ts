// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupStore, useFreshDatabase } from './storeHarness';
import { BREAKDOWN_AUDIENCE_KEY } from '../../lib/breakdown-audience';

useFreshDatabase();
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem(BREAKDOWN_AUDIENCE_KEY);
});

function captureRoom() {
  const posted: Array<Record<string, unknown>> = [];
  class FakeChannel {
    onmessage: ((ev: unknown) => void) | null = null;
    constructor(readonly name: string) {}
    postMessage(m: unknown) {
      if (this.name.startsWith('dnd-forge-room-')) posted.push(m as Record<string, unknown>);
    }
    close() {}
  }
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  return posted;
}

const cardOf = (m: Record<string, unknown> | undefined) => m?.['card'] as { breakdown?: string } | undefined;

describe('roll card breakdown line: who gets it', () => {
  async function rollStr(audience: unknown, role: 'host' | 'player') {
    if (audience) localStorage.setItem(BREAKDOWN_AUDIENCE_KEY, JSON.stringify(audience));
    const posted = captureRoom();
    const h = await setupStore();
    if (role === 'host') act(() => void h.result.current.hostLocalTable('BD-TEST'));
    else act(() => void h.result.current.joinLocalTable('BD-TEST'));
    posted.length = 0;
    act(() => h.result.current.rollCheck({ label: 'STR Check', modifier: h.result.current.resolvedSheet.abilities.str.modifier, kind: 'ability', ability: 'str' }));
    const local = h.result.current.consoleLines.find((l) => l.text.startsWith('STR Check'));
    act(() => h.result.current.disconnectLiveTable());
    return { posted, local };
  }

  it('default off: nobody gets the line, the card is unchanged', async () => {
    const { posted, local } = await rollStr(null, 'host');
    expect(local?.card?.breakdown).toBeUndefined();
    expect(cardOf(posted.find((m) => m['type'] === 'roll'))?.breakdown).toBeUndefined();
  });

  it('Me only: the local log has it, the table does not', async () => {
    const { posted, local } = await rollStr({ me: true, dm: false, players: false }, 'host');
    expect(local?.card?.breakdown).toMatch(/^[+-]\d+ = STR /);
    expect(cardOf(posted.find((m) => m['type'] === 'roll'))?.breakdown).toBeUndefined();
  });

  it('Other players: the broadcast card carries it', async () => {
    const { posted, local } = await rollStr({ me: false, dm: false, players: true }, 'host');
    expect(local?.card?.breakdown).toBeUndefined();
    expect(cardOf(posted.find((m) => m['type'] === 'roll'))?.breakdown).toMatch(/= STR /);
  });

  it('DM only, rolled by a player: the broadcast card has no line, a whisper to the DM does', async () => {
    const { posted } = await rollStr({ me: false, dm: true, players: false }, 'player');
    const roll = posted.find((m) => m['type'] === 'roll');
    expect(roll).toBeDefined();
    expect(cardOf(roll)?.breakdown).toBeUndefined();
    const whisper = posted.find((m) => m['type'] === 'whisper');
    expect(whisper?.['to']).toBe('dm');
    expect(String(whisper?.['text'])).toMatch(/STR Check: [+-]\d+ = STR /);
  });
});
