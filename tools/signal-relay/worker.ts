/**
 * Cloudflare Worker entrypoint for the optional D&D Forge signaling relay.
 * Note: in-memory Maps are per-isolate (fine for lightweight 5-minute TTL pairing).
 */
import { createSignalRelayHandler } from './handler';

const handle = createSignalRelayHandler();

export default {
  fetch(request: Request): Promise<Response> {
    return handle(request);
  },
};
