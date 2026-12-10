/** Who sees "where my roll bonuses come from" on roll cards. Per browser (localStorage), default: nobody. */
export interface BreakdownAudience {
  me: boolean;
  dm: boolean;
  players: boolean;
}

export const BREAKDOWN_AUDIENCE_KEY = 'sidereroll-breakdown-audience';
export const NO_AUDIENCE: BreakdownAudience = { me: false, dm: false, players: false };

export function readBreakdownAudience(): BreakdownAudience {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(BREAKDOWN_AUDIENCE_KEY) ?? 'null');
    if (raw && typeof raw === 'object') {
      const o = raw as Record<string, unknown>;
      return { me: o['me'] === true, dm: o['dm'] === true, players: o['players'] === true };
    }
  } catch {
    // unreadable storage: nobody
  }
  return NO_AUDIENCE;
}

export function writeBreakdownAudience(next: BreakdownAudience): void {
  try {
    if (!next.me && !next.dm && !next.players) localStorage.removeItem(BREAKDOWN_AUDIENCE_KEY);
    else localStorage.setItem(BREAKDOWN_AUDIENCE_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event('sidereroll-breakdown-audience'));
  } catch {
    // ignore: the switch just stays as it was
  }
}
