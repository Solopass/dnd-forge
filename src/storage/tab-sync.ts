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

interface TabSyncCharacterMessage {
  type: 'character';
  character: RawCharacterState;
  revision?: number;
}

function isCharacterMessage(data: unknown): data is TabSyncCharacterMessage {
  if (!data || typeof data !== 'object') return false;
  const d = data as { type?: unknown; character?: { id?: unknown; name?: unknown; items?: unknown }; revision?: unknown };
  const validRevision = d.revision === undefined || (typeof d.revision === 'number' && Number.isFinite(d.revision));
  return d.type === 'character' && validRevision && !!d.character && typeof d.character.id === 'string' && typeof d.character.name === 'string' && Array.isArray(d.character.items);
}

export function createTabSync(channel: TabSyncChannel | null, onCharacter: (character: RawCharacterState) => void): TabSync {
  if (!channel) return { announceCharacter: () => undefined, close: () => undefined };
  const lastRevisionById = new Map<string, number>();
  channel.onmessage = (event) => {
    if (!isCharacterMessage(event.data)) return;
    const { character, revision } = event.data;
    if (revision !== undefined) {
      const seen = lastRevisionById.get(character.id);
      if (seen !== undefined && revision < seen) return;
      lastRevisionById.set(character.id, revision);
    }
    onCharacter(character);
  };
  return {
    announceCharacter(character) {
      const revision = Date.now();
      const prev = lastRevisionById.get(character.id);
      const nextRev = prev !== undefined && revision <= prev ? prev + 1 : revision;
      lastRevisionById.set(character.id, nextRev);
      try {
        channel.postMessage({ type: 'character', character, revision: nextRev });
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
