import type { RawCharacterState } from '../types/character';

/**
 * Keeps two tabs of the same browser from writing over each other. Every tab holds its own copy of the open
 * character and saves the whole thing, so without this a tab that was opened earlier saves its old copy over a
 * newer edit made in another tab. Each save is announced here; a tab showing the same character takes the newer
 * copy instead of keeping its stale one.
 */
export interface TabSyncChannel {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface TabSync {
  announceCharacter(character: RawCharacterState): void;
  close(): void;
}

export const TAB_SYNC_CHANNEL = 'sidereroll-tab-sync';

function isCharacterMessage(data: unknown): data is { type: 'character'; character: RawCharacterState } {
  if (!data || typeof data !== 'object') return false;
  const d = data as { type?: unknown; character?: { id?: unknown; name?: unknown; items?: unknown } };
  return d.type === 'character' && !!d.character && typeof d.character.id === 'string' && typeof d.character.name === 'string' && Array.isArray(d.character.items);
}

export function createTabSync(channel: TabSyncChannel | null, onCharacter: (character: RawCharacterState) => void): TabSync {
  if (!channel) return { announceCharacter: () => undefined, close: () => undefined };
  channel.onmessage = (event) => {
    if (isCharacterMessage(event.data)) onCharacter(event.data.character);
  };
  return {
    announceCharacter(character) {
      try {
        channel.postMessage({ type: 'character', character });
      } catch {
        // a copy that cannot be cloned is simply not announced; the save itself already happened
      }
    },
    close() {
      channel.onmessage = null;
      channel.close();
    },
  };
}

/** The real channel; none in tests (several stores share one process there) or where the browser has no BroadcastChannel. */
export function openTabSyncChannel(): TabSyncChannel | null {
  if (typeof BroadcastChannel === 'undefined' || import.meta.env.MODE === 'test') return null;
  return new BroadcastChannel(TAB_SYNC_CHANNEL) as unknown as TabSyncChannel;
}
