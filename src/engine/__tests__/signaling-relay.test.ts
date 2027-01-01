import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  fetchSignalFromRelay,
  normalizeRelayUrl,
  publishSignalToRelay,
  sanitizeRoomCode,
} from '../signaling-relay';
import { createSignalRelayHandler, MAX_CODE_CHARS, SIGNAL_TTL_MS } from '../../../tools/signal-relay/handler';

const RELAY_BASE = 'http://localhost:8787';

describe('signaling-relay client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes relay URLs and rejects non-http protocols', () => {
    expect(normalizeRelayUrl('  http://localhost:8787/// ')).toBe(RELAY_BASE);
    expect(normalizeRelayUrl('http://localhost:8787/api/')).toBe(`${RELAY_BASE}/api`);
    expect(normalizeRelayUrl('ftp://localhost:8787')).toBeNull();
    expect(normalizeRelayUrl('not a url')).toBeNull();
    expect(normalizeRelayUrl('')).toBeNull();
  });

  it('sanitizes room codes to uppercase alphanumeric and hyphens', () => {
    expect(sanitizeRoomCode('ab-12!@#')).toBe('AB-12');
    expect(sanitizeRoomCode('abcdefghijklmnopqrst')).toBe('ABCDEFGHIJKLMNOP');
  });

  it('publishes and fetches signals via relay fetch', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'DF1:abc' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await publishSignalToRelay(`${RELAY_BASE}/`, 'ab-12', 'invite', ' DF1:abc ');
    const got = await fetchSignalFromRelay(RELAY_BASE, 'ab-12', 'invite');

    expect(got).toBe('DF1:abc');
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      `${RELAY_BASE}/rooms/AB-12/invite`,
      expect.objectContaining({ method: 'PUT' })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `${RELAY_BASE}/rooms/AB-12/invite`,
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('rejects invalid URLs, empty codes, oversized codes, and non-ok HTTP responses', async () => {
    await expect(publishSignalToRelay('bad', 'ROOM1', 'invite', 'x')).rejects.toThrow(/Invalid signaling relay URL/);
    await expect(publishSignalToRelay(RELAY_BASE, '', 'invite', 'x')).rejects.toThrow(/Room code/);
    await expect(publishSignalToRelay(RELAY_BASE, 'ROOM1', 'invite', '   ')).rejects.toThrow(/Signal code/);

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({ code: 'A'.repeat(MAX_CODE_CHARS + 1) }), { status: 200 }))
    );
    await expect(fetchSignalFromRelay(RELAY_BASE, 'ROOM1', 'invite')).rejects.toThrow(/exceeds maximum/);

    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('missing', { status: 404 })));
    await expect(fetchSignalFromRelay(RELAY_BASE, 'ROOM1', 'reply')).rejects.toThrow(/HTTP 404/);
  });
});

describe('tools/signal-relay handler', () => {
  it('supports PUT/GET round-trip, CORS preflight, and TTL expiry', async () => {
    let now = 1_000_000;
    const handle = createSignalRelayHandler({ now: () => now });

    const preflight = await handle(new Request(`${RELAY_BASE}/rooms/AB12CD/invite`, { method: 'OPTIONS' }));
    expect(preflight.status).toBe(204);

    const putRes = await handle(
      new Request(`${RELAY_BASE}/rooms/ab12cd/invite`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'DF1:offer' }),
      })
    );
    expect(putRes.status).toBe(200);

    const getRes = await handle(new Request(`${RELAY_BASE}/rooms/AB12CD/invite`));
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ code: 'DF1:offer' });

    const healthRes = await handle(new Request(`${RELAY_BASE}/health`));
    expect(await healthRes.json()).toEqual({ ok: true, rooms: 1 });

    now += SIGNAL_TTL_MS + 1;
    const expiredRes = await handle(new Request(`${RELAY_BASE}/rooms/AB12CD/invite`));
    expect(expiredRes.status).toBe(404);
  });

  it('rejects bad room codes, bad slots, oversized payloads, and enforces rate limits', async () => {
    const handle = createSignalRelayHandler({ rateLimitMax: 4 });

    const badRoom = await handle(new Request(`${RELAY_BASE}/rooms/ab/invite`));
    expect(badRoom.status).toBe(400);

    const malformedEncoding = await handle(new Request(`${RELAY_BASE}/rooms/%E0%A4%A/invite`));
    expect(malformedEncoding.status).toBe(400);

    const badSlot = await handle(new Request(`${RELAY_BASE}/rooms/AB12CD/other`));
    expect(badSlot.status).toBe(400);

    const tooBig = await handle(
      new Request(`${RELAY_BASE}/rooms/AB12CD/invite`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'X'.repeat(MAX_CODE_CHARS + 1) }),
      })
    );
    expect(tooBig.status).toBe(413);

    const limited = await handle(new Request(`${RELAY_BASE}/rooms/AB12CD/invite`));
    expect(limited.status).toBe(429);
  });
});
