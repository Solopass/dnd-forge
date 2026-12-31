/**
 * Live Table copy-paste handshake: turns a WebRTC offer/answer into a short code (and a join link) and back.
 * Codes: `DFO2:` invite / `DFA2:` reply = compact JSON, trimmed SDP, deflate-raw, base64url.
 * Where the browser has no CompressionStream they are written as uncompressed `DFO1:` / `DFA1:` codes, and those are always accepted.
 * Pure engine file: no React, no storage, no network. A code never leaves the page except where the user pastes or sends it.
 */
import type { LiveSdp } from './live-transport';

export interface SignalPayload {
  sdp: LiveSdp;
  senderId: string;
  senderName: string;
  /** Invite id: the host puts it in the invite and the player echoes it in the reply, so the host knows which invite a reply answers. */
  inviteId?: string;
}

export type SignalKind = 'invite' | 'reply';

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(encoded: string): Uint8Array {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const toBase64Url = (input: string): string => bytesToBase64Url(new TextEncoder().encode(input));
export const fromBase64Url = (encoded: string): string => new TextDecoder().decode(base64UrlToBytes(encoded));

/**
 * Drops SDP lines a data-channel link does not need, to shorten the code. The fingerprint, ICE credentials and candidates stay.
 * Removed: trickle option, msid semantic, mixed extmaps, IPv6 link-local candidates and TCP candidates.
 */
export function slimSdp(sdp: string): string {
  const lines = sdp.split(/\r?\n/).filter((line) => {
    if (line === '') return false;
    if (line.startsWith('a=ice-options:')) return false;
    if (line.startsWith('a=msid-semantic:')) return false;
    if (line.startsWith('a=extmap-allow-mixed')) return false;
    if (line.startsWith('a=candidate:') && (/ fe80:/i.test(line) || (/ tcp /i.test(line) && !/ typ relay\b/i.test(line)))) return false;
    return true;
  });
  return lines.join('\r\n') + '\r\n';
}

async function pipeThrough(
  bytes: Uint8Array,
  stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<BufferSource> },
  maxBytes?: number
): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes as unknown as BufferSource).catch(() => undefined);
  void writer.close().catch(() => undefined);
  const reader = stream.readable.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.length;
      if (maxBytes !== undefined && total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error('oversized');
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function canCompress(): boolean {
  if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') return false;
  try {
    new CompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
}

const PREFIX: Record<SignalKind, { v1: string; v2: string }> = {
  invite: { v1: 'DFO1:', v2: 'DFO2:' },
  reply: { v1: 'DFA1:', v2: 'DFA2:' },
};

/** Writes a code. Short (`DFO2:` / `DFA2:`) when the browser can compress, otherwise the uncompressed `DFO1:` / `DFA1:` form. */
export async function encodeSignal(kind: SignalKind, payload: SignalPayload): Promise<string> {
  if (canCompress()) {
    try {
      const compact = JSON.stringify({
        t: payload.sdp.type === 'offer' ? 'o' : 'a',
        s: slimSdp(payload.sdp.sdp),
        i: payload.senderId,
        n: payload.senderName,
        ...(payload.inviteId ? { k: payload.inviteId } : {}),
      });
      const packed = await pipeThrough(new TextEncoder().encode(compact), new CompressionStream('deflate-raw') as never);
      return PREFIX[kind].v2 + bytesToBase64Url(packed);
    } catch {
      // fall through to the plain form
    }
  }
  const plain = {
    sdp: { type: payload.sdp.type, sdp: slimSdp(payload.sdp.sdp) },
    senderId: payload.senderId,
    senderName: payload.senderName,
    ...(payload.inviteId ? { inviteId: payload.inviteId } : {}),
  };
  return PREFIX[kind].v1 + toBase64Url(JSON.stringify(plain));
}

function isSdp(v: unknown): v is LiveSdp {
  return typeof v === 'object' && v !== null && ((v as LiveSdp).type === 'offer' || (v as LiveSdp).type === 'answer') && typeof (v as LiveSdp).sdp === 'string' && (v as LiveSdp).sdp.length > 0 && (v as LiveSdp).sdp.length < 100_000;
}

function cleanName(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : fallback;
}

const MAX_SIGNAL_CODE_LENGTH = 150_000;
const MAX_DECOMPRESSED_BYTES = 160_000;

/** Reads any code (v1 or v2, with or without prefix, or a whole join link). Throws a plain-words Error when it cannot. */
export async function decodeSignal(kind: SignalKind, raw: string): Promise<SignalPayload> {
  const found = extractLiveCode(raw);
  let code = found.code || raw.trim();
  let version: 1 | 2 = 1;
  if (code.startsWith(PREFIX[kind].v2)) {
    version = 2;
    code = code.slice(PREFIX[kind].v2.length);
  } else if (code.startsWith(PREFIX[kind].v1)) {
    code = code.slice(PREFIX[kind].v1.length);
  } else if (/^DF[OAC][12]:/.test(code)) {
    throw new Error(kind === 'invite' ? 'That is not an invite code (it looks like a reply or a character code).' : 'That is not a reply code (it looks like an invite or a character code).');
  }
  const label = kind === 'invite' ? 'invite' : 'reply';
  if (code.length > MAX_SIGNAL_CODE_LENGTH) {
    throw new Error(`Invalid or oversized WebRTC ${label} code.`);
  }
  let parsed: unknown;
  try {
    if (version === 2) {
      if (!canCompress()) throw new Error('nocompress');
      const bytes = await pipeThrough(
        base64UrlToBytes(code),
        new DecompressionStream('deflate-raw') as never,
        MAX_DECOMPRESSED_BYTES
      );
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } else {
      parsed = JSON.parse(fromBase64Url(code));
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'nocompress') {
      throw new Error('This browser cannot read short codes. Use a current Chrome, Edge, Firefox or Safari.');
    }
    if (err instanceof Error && err.message === 'oversized') {
      throw new Error(`Invalid or oversized WebRTC ${label} code.`);
    }
    throw new Error(`Invalid or corrupted WebRTC ${label} code.`);
  }
  if (typeof parsed !== 'object' || parsed === null) throw new Error(`Invalid WebRTC ${label} code.`);
  const o = parsed as Record<string, unknown>;
  const inviteId = typeof (version === 2 ? o['k'] : o['inviteId']) === 'string' ? String(version === 2 ? o['k'] : o['inviteId']).slice(0, 120) : undefined;
  if (version === 2) {
    const type = o['t'] === 'o' ? 'offer' : o['t'] === 'a' ? 'answer' : null;
    if (!type || typeof o['s'] !== 'string') throw new Error(`Invalid WebRTC ${label} code.`);
    const sdp: LiveSdp = { type, sdp: o['s'] };
    if (!isSdp(sdp)) throw new Error(`Invalid WebRTC ${label} code.`);
    return { sdp, senderId: cleanName(o['i'], ''), senderName: cleanName(o['n'], kind === 'invite' ? 'DM Host' : 'Remote Player'), ...(inviteId ? { inviteId } : {}) };
  }
  if (!isSdp(o['sdp'])) throw new Error(`Invalid WebRTC ${label} code.`);
  return { sdp: o['sdp'], senderId: cleanName(o['senderId'], ''), senderName: cleanName(o['senderName'], kind === 'invite' ? 'DM Host' : 'Remote Player'), ...(inviteId ? { inviteId } : {}) };
}

export type FoundCode = { kind: 'invite' | 'reply' | 'character' | null; code: string };

const CODE_RE = /(DF[OAC][12]):([A-Za-z0-9_-]+)/;

/** Finds a Live Table code anywhere in pasted text: a bare code, a join/reply/character link, or a chat message that contains one. */
export function extractLiveCode(text: string): FoundCode {
  const m = CODE_RE.exec(text);
  if (!m) return { kind: null, code: '' };
  const prefix = m[1] ?? '';
  const kind = prefix.startsWith('DFO') ? 'invite' : prefix.startsWith('DFA') ? 'reply' : 'character';
  return { kind, code: `${prefix}:${m[2] ?? ''}` };
}

export function buildLiveLink(base: string, kind: 'join' | 'reply', code: string): string {
  return `${base.split('#')[0] ?? base}#${kind}=${code}`;
}

/** Reads `#join=<code>` / `#reply=<code>` from a URL hash. */
export function readLiveFragment(hash: string): { kind: 'invite' | 'reply'; code: string } | null {
  const m = /^#(join|reply)=(.+)$/.exec(hash);
  if (!m) return null;
  const found = extractLiveCode(m[2] ?? '');
  if (m[1] === 'join' && found.kind === 'invite') return { kind: 'invite', code: found.code };
  if (m[1] === 'reply' && found.kind === 'reply') return { kind: 'reply', code: found.code };
  return null;
}
