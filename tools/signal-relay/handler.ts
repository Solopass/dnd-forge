/**
 * Zero-dependency Web-standard HTTP handler for the optional D&D Forge signaling relay.
 * Matches `src/engine/signaling-relay.ts`:
 *   PUT /rooms/<ROOM_CODE>/<slot>  body: { code: string }
 *   GET /rooms/<ROOM_CODE>/<slot>  returns: { code: string }
 *   GET /health                    returns: { ok: true, rooms: number }
 *
 * Where <slot> is "invite" or "reply".
 */

export const SIGNAL_TTL_MS = 5 * 60 * 1000;
export const MAX_CODE_CHARS = 65_536;
export const MAX_ROOMS = 2_000;
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX_REQUESTS = 60;

const ROOM_RE = /^[A-Z0-9-]{4,16}$/;
const SLOT_RE = /^(invite|reply)$/;

interface StoredSlot {
  code: string;
  expiresAt: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export interface RelayOptions {
  now?: () => number;
  ttlMs?: number;
  maxRooms?: number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  corsOrigin?: string;
}

function jsonResponse(body: unknown, status: number, corsOrigin: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
    },
  });
}

function getClientKey(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ??
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local'
  );
}

export function createSignalRelayHandler(options: RelayOptions = {}) {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? SIGNAL_TTL_MS;
  const maxRooms = options.maxRooms ?? MAX_ROOMS;
  const rateLimitMax = options.rateLimitMax ?? RATE_LIMIT_MAX_REQUESTS;
  const rateLimitWindowMs = options.rateLimitWindowMs ?? RATE_LIMIT_WINDOW_MS;
  const corsOrigin = options.corsOrigin ?? '*';

  const slots = new Map<string, StoredSlot>();
  const buckets = new Map<string, RateBucket>();

  function sweep(t: number): void {
    for (const [k, v] of slots) {
      if (v.expiresAt <= t) slots.delete(k);
    }
    for (const [ip, b] of buckets) {
      if (b.resetAt <= t) buckets.delete(ip);
    }
  }

  function checkRateLimit(req: Request, t: number): boolean {
    const ip = getClientKey(req);
    const existing = buckets.get(ip);
    if (!existing || existing.resetAt <= t) {
      buckets.set(ip, { count: 1, resetAt: t + rateLimitWindowMs });
      return true;
    }
    if (existing.count >= rateLimitMax) return false;
    existing.count += 1;
    return true;
  }

  return async function handleSignalRelayRequest(req: Request): Promise<Response> {
    const t = now();
    sweep(t);

    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': corsOrigin,
          'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Accept',
        },
      });
    }

    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (req.method === 'GET' && path === '/health') {
      return jsonResponse({ ok: true, rooms: slots.size }, 200, corsOrigin);
    }

    if (!checkRateLimit(req, t)) {
      return jsonResponse({ error: 'Rate limit exceeded. Try again shortly.' }, 429, corsOrigin);
    }

    const match = path.match(/^\/rooms\/([^/]+)\/([^/]+)$/);
    if (!match) {
      return jsonResponse({ error: 'Not found' }, 404, corsOrigin);
    }

    let roomCode: string;
    try {
      roomCode = decodeURIComponent(match[1] ?? '').toUpperCase();
    } catch {
      return jsonResponse({ error: 'Malformed room code encoding.' }, 400, corsOrigin);
    }
    const slot = match[2] ?? '';

    if (!ROOM_RE.test(roomCode)) {
      return jsonResponse({ error: 'Invalid room code. Use 4-16 alphanumeric/hyphen characters.' }, 400, corsOrigin);
    }
    if (!SLOT_RE.test(slot)) {
      return jsonResponse({ error: 'Invalid slot. Use "invite" or "reply".' }, 400, corsOrigin);
    }

    const key = `${roomCode}/${slot}`;

    if (req.method === 'PUT') {
      let body: { code?: unknown };
      try {
        body = (await req.json()) as { code?: unknown };
      } catch {
        return jsonResponse({ error: 'Invalid JSON body.' }, 400, corsOrigin);
      }
      if (typeof body?.code !== 'string' || !body.code.trim()) {
        return jsonResponse({ error: 'Field "code" must be a non-empty string.' }, 400, corsOrigin);
      }
      const code = body.code.trim();
      if (code.length > MAX_CODE_CHARS) {
        return jsonResponse({ error: `Signal code exceeds ${MAX_CODE_CHARS} characters.` }, 413, corsOrigin);
      }
      if (!slots.has(key) && slots.size >= maxRooms) {
        return jsonResponse({ error: 'Relay capacity reached. Try again later.' }, 503, corsOrigin);
      }
      slots.set(key, { code, expiresAt: t + ttlMs });
      return jsonResponse({ ok: true, roomCode, slot, expiresInMs: ttlMs }, 200, corsOrigin);
    }

    if (req.method === 'GET') {
      const entry = slots.get(key);
      if (!entry || entry.expiresAt <= t) {
        slots.delete(key);
        return jsonResponse({ error: `No ${slot} code found for room ${roomCode}.` }, 404, corsOrigin);
      }
      return jsonResponse({ code: entry.code }, 200, corsOrigin);
    }

    return jsonResponse({ error: 'Method not allowed' }, 405, corsOrigin);
  };
}
