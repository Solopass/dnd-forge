/**
 * Zero-dependency Bun HTTP server for the optional D&D Forge signaling relay.
 * Run: `bun run tools/signal-relay/server.ts`
 * Env: `PORT` (default 8787), `CORS_ORIGIN` (default `*`)
 */
import { createSignalRelayHandler } from './handler';

const port = Number.parseInt(process.env.PORT ?? '8787', 10) || 8787;
const corsOrigin = process.env.CORS_ORIGIN ?? '*';

const handle = createSignalRelayHandler({ corsOrigin });

Bun.serve({
  port,
  fetch: handle,
});

console.log(`D&D Forge signal relay listening on http://localhost:${port}`);
