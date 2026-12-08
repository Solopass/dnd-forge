import { describe, expect, it, vi } from 'vitest';
import { createTabSync, type TabSyncChannel } from '../tab-sync';
import { createBlankCharacter } from '../../engine/rules-math';

/** Two ends of one channel: what one posts, the other receives (never its own message). */
function pair(): [TabSyncChannel, TabSyncChannel] {
  const a: TabSyncChannel = { postMessage: (m) => b.onmessage?.({ data: structuredClone(m) }), close: vi.fn(), onmessage: null };
  const b: TabSyncChannel = { postMessage: (m) => a.onmessage?.({ data: structuredClone(m) }), close: vi.fn(), onmessage: null };
  return [a, b];
}

describe('tab sync', () => {
  it("a save in one tab reaches the other tab as that character's newer copy", () => {
    const [a, b] = pair();
    const gotA = vi.fn();
    const gotB = vi.fn();
    const tabA = createTabSync(a, gotA);
    createTabSync(b, gotB);
    const hero = { ...createBlankCharacter('hero', 'Hero'), hp: { current: 3, max: 20, temp: 0 } };
    tabA.announceCharacter(hero);
    expect(gotB).toHaveBeenCalledTimes(1);
    expect(gotB.mock.calls[0]![0]).toMatchObject({ id: 'hero', hp: { current: 3 } });
    expect(gotA).not.toHaveBeenCalled();
  });

  it('ignores anything that is not a character message, and does nothing without a channel', () => {
    const [a, b] = pair();
    const got = vi.fn();
    createTabSync(b, got);
    a.postMessage({ type: 'character', character: { id: 5 } });
    a.postMessage('hello');
    a.postMessage(null);
    expect(got).not.toHaveBeenCalled();
    const none = createTabSync(null, got);
    expect(() => none.announceCharacter(createBlankCharacter('x', 'X'))).not.toThrow();
    none.close();
  });

  it('close stops listening', () => {
    const [a, b] = pair();
    const got = vi.fn();
    const tabB = createTabSync(b, got);
    tabB.close();
    a.postMessage({ type: 'character', character: createBlankCharacter('x', 'X') });
    expect(got).not.toHaveBeenCalled();
    expect(b.close).toHaveBeenCalled();
  });
});
