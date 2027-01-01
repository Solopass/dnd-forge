# D&D Forge — Optional Signaling Relay

Minimal, zero-dependency HTTP relay matching `src/engine/signaling-relay.ts` for 6-character room-code WebRTC pairing. D&D Forge stays **100% functional without a relay** (copy-paste invite/reply codes and QR codes work offline/peer-to-peer).

## API
- `PUT /rooms/<ROOM_CODE>/<slot>` — body `{ "code": "<signal>" }` (`<slot>` is `invite` or `reply`)
- `GET /rooms/<ROOM_CODE>/<slot>` — returns `{ "code": "<signal>" }` or `404` if missing/expired
- `GET /health` — returns `{ "ok": true, "rooms": <count> }`

Defaults:
- **TTL:** 5 minutes per slot
- **Max payload:** 65,536 chars
- **Rate limit:** 60 requests / minute per client IP
- **Room codes:** 4–16 chars (`A-Z`, `0-9`, `-`)

## Run locally with Bun
```bash
bun run tools/signal-relay/server.ts
```
Set `PORT` (default `8787`) and optional `CORS_ORIGIN` (default `*`). Then paste `http://localhost:8787` (or your LAN/tunnel HTTPS URL) into **Live Table → Signaling Relay URL**.

## Deploy as a Cloudflare Worker
Deploy `tools/signal-relay/worker.ts` (it imports `handler.ts` directly with no npm dependencies). Note that in-memory state lives per Worker isolate, which is sufficient for short-lived 5-minute pairing handshakes.
