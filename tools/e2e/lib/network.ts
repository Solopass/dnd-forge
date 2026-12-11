// Nothing may leave this PC: Chrome's DNS rule blocks every host but 127.0.0.1, and this adds routing + a log.
import type { BrowserContext } from 'playwright-core';

export interface NetworkLog {
  /** Requests to anything but 127.0.0.1 (all aborted). */
  blocked: string[];
}

const LOCAL = /^(http|ws)s?:\/\/127\.0\.0\.1(:\d+)?\//;
const INERT = /^(data|blob|about|chrome-extension):/;

export async function blockExternalNetwork(ctx: BrowserContext): Promise<NetworkLog> {
  const log: NetworkLog = { blocked: [] };
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    if (LOCAL.test(url) || INERT.test(url)) return route.continue();
    log.blocked.push(url.slice(0, 200));
    return route.abort('blockedbyclient');
  });
  return log;
}
