import type { LiveTurnConfig } from '../engine/live-transport';

/**
 * The optional TURN relay for Live Table links. Lives only in this browser's localStorage:
 * it is never part of a backup bundle, a log line or a Live Table message.
 */
export const LIVE_TURN_KEY = 'sidereroll-live-turn';

export function isValidTurnUrl(url: string): boolean {
  return /^turns?:[^\s]+$/i.test(url.trim());
}

export function getStoredTurn(): LiveTurnConfig | null {
  try {
    const raw = localStorage.getItem(LIVE_TURN_KEY);
    if (!raw) return null;
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return null;
    const { url, username, credential } = v as Record<string, unknown>;
    if (typeof url !== 'string' || !isValidTurnUrl(url)) return null;
    return { url: url.trim(), username: typeof username === 'string' ? username : '', credential: typeof credential === 'string' ? credential : '' };
  } catch {
    return null;
  }
}

/** Returns false (and stores nothing) when the address is not a turn: / turns: URL. */
export function saveTurn(config: LiveTurnConfig): boolean {
  if (!isValidTurnUrl(config.url)) return false;
  try {
    localStorage.setItem(LIVE_TURN_KEY, JSON.stringify({ url: config.url.trim(), username: config.username, credential: config.credential }));
    return true;
  } catch {
    return false;
  }
}

export function clearTurn(): void {
  try {
    localStorage.removeItem(LIVE_TURN_KEY);
  } catch {
    // best effort
  }
}
