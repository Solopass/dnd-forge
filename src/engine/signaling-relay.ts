/**
 * Optional HTTP signaling relay client for 6-character room-code WebRTC pairing.
 * Default Live Table pairing remains zero-server copy-paste / URL hash; this relay
 * is purely opt-in when the DM provides a relay endpoint URL.
 *
 * Expected minimal relay API:
 *   PUT  <relayUrl>/rooms/<ROOM_CODE>/<slot>  body: { code: string }
 *   GET  <relayUrl>/rooms/<ROOM_CODE>/<slot>  returns: { code: string }
 * where <slot> is "invite" or "reply".
 */

export const SIGNAL_RELAY_STORAGE_KEY = 'dnd-forge-signal-relay-url';

export type SignalSlot = 'invite' | 'reply';

export function normalizeRelayUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function readRelayUrl(): string {
  try {
    return localStorage.getItem(SIGNAL_RELAY_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveRelayUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    try {
      localStorage.removeItem(SIGNAL_RELAY_STORAGE_KEY);
    } catch {
      // best effort
    }
    return null;
  }
  const normalized = normalizeRelayUrl(trimmed);
  if (!normalized) return 'Relay URL must start with https:// or http://';
  try {
    localStorage.setItem(SIGNAL_RELAY_STORAGE_KEY, normalized);
  } catch {
    // best effort
  }
  return null;
}

export function sanitizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
}

const RELAY_TIMEOUT_MS = 12_000;

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RELAY_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Signaling relay timed out.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function publishSignalToRelay(
  relayUrl: string,
  roomCode: string,
  slot: SignalSlot,
  code: string,
): Promise<void> {
  const base = normalizeRelayUrl(relayUrl);
  const room = sanitizeRoomCode(roomCode);
  if (!base) throw new Error('Invalid signaling relay URL.');
  if (!room) throw new Error('Room code is required.');
  if (!code.trim()) throw new Error('Signal code is required.');
  const res = await fetchWithTimeout(`${base}/rooms/${encodeURIComponent(room)}/${slot}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: code.trim() }),
  });
  if (!res.ok) {
    throw new Error(`Relay returned HTTP ${res.status}`);
  }
}

export async function fetchSignalFromRelay(
  relayUrl: string,
  roomCode: string,
  slot: SignalSlot,
): Promise<string> {
  const base = normalizeRelayUrl(relayUrl);
  const room = sanitizeRoomCode(roomCode);
  if (!base) throw new Error('Invalid signaling relay URL.');
  if (!room) throw new Error('Room code is required.');
  const res = await fetchWithTimeout(`${base}/rooms/${encodeURIComponent(room)}/${slot}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Relay returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as { code?: unknown };
  if (typeof data?.code !== 'string' || !data.code.trim()) {
    throw new Error(`No ${slot} code found in room ${room}.`);
  }
  const trimmed = data.code.trim();
  if (trimmed.length > 65_536) {
    throw new Error(`Relay ${slot} code exceeds maximum allowed size.`);
  }
  return trimmed;
}
