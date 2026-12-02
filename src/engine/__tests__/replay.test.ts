import { describe, expect, it } from 'vitest';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';
import type { GameLogEvent } from '../game-log';
import {
  KEYFRAME_EVERY,
  applyEncounterDiff,
  assetHash,
  assetHashesIn,
  buildTimeline,
  diffEncounter,
  encounterAsPlayersSaw,
  eventsUpTo,
  frameFor,
  jsonEqual,
  listSessionEntries,
  nextRollAfter,
  nextSessionNumber,
  playbackClock,
  restoreImages,
  splitAutoSessions,
  stateAt,
  stripImages,
  type ReplayFrame,
  type SessionRecord,
} from '../replay';
import { createSeededRng } from '../encounter-math';

const econ = { action: false, bonus_action: false, reaction: false, free: false, special: false };

function node(i: number, over: Partial<CombatantNode> = {}): CombatantNode {
  return {
    id: `c${i}`,
    name: `Goblin ${i}`,
    kind: i === 0 ? 'pc' : 'monster',
    initiative: 10 + i,
    dexModifier: 1,
    ac: 13,
    hp: { current: 20, max: 20, temp: 0 },
    conditions: [],
    x: i % 10,
    y: Math.floor(i / 10),
    tokenColor: '#aa3333',
    turnEconomyUsed: econ,
    ...over,
  } as CombatantNode;
}

function encounter(n = 20): CombatEncounterState {
  return {
    id: 'enc1',
    name: 'Ambush',
    round: 1,
    activeTurnIndex: 0,
    combatants: Array.from({ length: n }, (_, i) => node(i)),
    activeEffects: [],
    log: [],
    map: { cols: 30, rows: 30, gridFeet: 5, templates: [], fogCells: [] },
  };
}

/** A random edit of one kind of thing the app does to an encounter. */
function randomEdit(enc: CombatEncounterState, rng: () => number): CombatEncounterState {
  const pick = (n: number) => Math.floor(rng() * n);
  const map = enc.map!;
  switch (pick(11)) {
    case 0: {
      const i = pick(enc.combatants.length);
      return { ...enc, combatants: enc.combatants.map((c, k) => (k === i ? { ...c, x: pick(30), y: pick(30) } : c)) };
    }
    case 1: {
      const i = pick(enc.combatants.length);
      return { ...enc, combatants: enc.combatants.map((c, k) => (k === i ? { ...c, hp: { ...c.hp, current: Math.max(0, c.hp.current - pick(8)) } } : c)) };
    }
    case 2: {
      const i = pick(enc.combatants.length);
      return { ...enc, combatants: enc.combatants.map((c, k) => (k === i ? { ...c, hidden: !c.hidden } : c)) };
    }
    case 3: {
      const i = pick(enc.combatants.length);
      const cond = ['prone', 'poisoned', 'stunned'][pick(3)]!;
      return {
        ...enc,
        combatants: enc.combatants.map((c, k) =>
          k === i ? { ...c, conditions: c.conditions.includes(cond) ? c.conditions.filter((x) => x !== cond) : [...c.conditions, cond] } : c
        ),
      };
    }
    case 4:
      return {
        ...enc,
        activeTurnIndex: (enc.activeTurnIndex + 1) % enc.combatants.length,
        round: enc.activeTurnIndex + 1 >= enc.combatants.length ? enc.round + 1 : enc.round,
      };
    case 5:
      return { ...enc, log: [...enc.log, { id: `l${enc.log.length}`, round: enc.round, timestamp: pick(1e6), message: 'hit', severity: 'info' }] };
    case 6: {
      const cell = `${pick(30)},${pick(30)}`;
      const fog = map.fogCells ?? [];
      return { ...enc, map: { ...map, fogCells: fog.includes(cell) ? fog.filter((c) => c !== cell) : [...fog, cell] } };
    }
    case 7:
      return { ...enc, map: { ...map, ambientLight: (['bright', 'dim', 'dark'] as const)[pick(3)] } };
    case 8: {
      if (enc.combatants.length < 3) return enc;
      const i = pick(enc.combatants.length);
      return { ...enc, combatants: enc.combatants.filter((_, k) => k !== i) };
    }
    case 9:
      return { ...enc, combatants: [...enc.combatants, node(100 + pick(100000), { id: `n${pick(1e9)}` })] };
    default: {
      const list = [...enc.combatants];
      const a = pick(list.length);
      const b = pick(list.length);
      [list[a], list[b]] = [list[b]!, list[a]!];
      return { ...enc, combatants: list };
    }
  }
}

function plain<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

describe('encounter diff', () => {
  it('returns null when nothing changed', () => {
    const e = encounter();
    expect(diffEncounter(e, plain(e))).toBeNull();
  });

  it('round-trips 500 random edits, one step at a time', () => {
    const rng = createSeededRng(42);
    let state = encounter();
    for (let i = 0; i < 500; i++) {
      const next = randomEdit(state, rng);
      const diff = diffEncounter(state, next);
      if (diff === null) {
        expect(jsonEqual(state, next)).toBe(true);
      } else {
        const applied = applyEncounterDiff(state, plain(diff));
        expect(plain(applied)).toEqual(plain(next));
      }
      state = next;
    }
  });

  it('does not change the state it was given', () => {
    const rng = createSeededRng(7);
    const before = encounter();
    const frozen = plain(before);
    const next = randomEdit(before, rng);
    const diff = diffEncounter(before, next);
    if (diff) applyEncounterDiff(before, diff);
    expect(before).toEqual(frozen);
  });

  it('a token move is a small diff that names only what moved', () => {
    const e = encounter();
    const moved = { ...e, combatants: e.combatants.map((c) => (c.id === 'c3' ? { ...c, x: 9, y: 9 } : c)) };
    const diff = diffEncounter(e, moved)!;
    expect(diff.combatantsChanged).toEqual({ c3: { set: { x: 9, y: 9 } } });
    expect(JSON.stringify(diff).length).toBeLessThan(120);
  });

  it('sends fog paint and combat log lines as add / append, not the whole list', () => {
    const e = encounter();
    e.map!.fogCells = Array.from({ length: 400 }, (_, i) => `${i % 30},${Math.floor(i / 30)}`);
    const next = {
      ...e,
      map: { ...e.map!, fogCells: [...e.map!.fogCells!.slice(1), '29,29x'] },
      log: [{ id: 'l1', round: 1, timestamp: 1, message: 'm', severity: 'info' as const }],
    };
    const diff = diffEncounter(e, next)!;
    expect(diff.mapPatch?.add).toEqual({ fogCells: ['29,29x'] });
    expect(diff.mapPatch?.remove).toEqual({ fogCells: ['0,0'] });
    expect(diff.fields?.append?.['log']).toHaveLength(1);
    expect(JSON.stringify(diff).length).toBeLessThan(300);
  });

  it('handles a map that appears and disappears, and a swapped encounter', () => {
    const e = encounter();
    const { map: _m, ...noMap } = e;
    void _m;
    const bare = noMap as CombatEncounterState;
    expect(plain(applyEncounterDiff(bare, diffEncounter(bare, e)!))).toEqual(plain(e));
    expect(plain(applyEncounterDiff(e, diffEncounter(e, bare)!))).toEqual(plain(bare));
    const other = { ...encounter(3), id: 'enc2' };
    expect(diffEncounter(e, other)?.replace).toBeDefined();
  });
});

describe('frames', () => {
  it('writes a keyframe first, then diffs, and a keyframe every 50 frames', () => {
    const rng = createSeededRng(3);
    let state = encounter();
    let prev: CombatEncounterState | null = null;
    let sinceKey = 0;
    const kinds: string[] = [];
    while (kinds.length < 120) {
      const next: CombatEncounterState = prev === null ? state : randomEdit(state, rng);
      const f = frameFor(prev, next, sinceKey);
      if (f) {
        kinds.push(f.kind);
        sinceKey = f.kind === 'key' ? 0 : sinceKey + 1;
        prev = next;
      }
      state = next;
    }
    kinds.forEach((k, i) => expect(k).toBe(i % KEYFRAME_EVERY === 0 ? 'key' : 'diff'));
  });

  it('a different encounter always starts with a keyframe', () => {
    const f = frameFor(encounter(), { ...encounter(), id: 'other' }, 3);
    expect(f?.kind).toBe('key');
  });
});

describe('images stored once', () => {
  const big = `data:image/png;base64,${'A'.repeat(5000)}`;
  const big2 = `data:image/png;base64,${'B'.repeat(5000)}`;

  it('replaces data URLs with asset references and keeps the pictures by hash', () => {
    const e = encounter(3);
    e.map!.imageDataUrl = big;
    e.combatants[1]!.portraitUrl = big2;
    e.combatants[2]!.portraitUrl = big2;
    const { encounter: stripped, assets } = stripImages(e);
    expect(JSON.stringify(stripped)).not.toContain('base64');
    expect(Object.keys(assets)).toHaveLength(2);
    expect(stripped.map!.imageDataUrl).toBe(`asset:${assetHash(big)}`);
    expect(stripped.combatants[1]!.portraitUrl).toBe(stripped.combatants[2]!.portraitUrl);
    expect(assetHashesIn(stripped).sort()).toEqual(Object.keys(assets).sort());
    expect(restoreImages(stripped, assets)).toEqual(e);
  });

  it('gives different pictures different hashes and the same picture the same hash', () => {
    expect(assetHash(big)).toBe(assetHash(`${big}`));
    expect(assetHash(big)).not.toBe(assetHash(big2));
  });

  it('leaves small data URLs and web links alone', () => {
    const e = encounter(2);
    e.combatants[0]!.portraitUrl = 'data:image/png;base64,AAAA';
    e.combatants[1]!.portraitUrl = 'https://example.com/x.png';
    const { encounter: stripped, assets } = stripImages(e);
    expect(stripped).toBe(e);
    expect(assets).toEqual({});
  });

  it('a frame whose only change is a token move carries no picture', () => {
    const e = encounter(3);
    e.map!.imageDataUrl = big;
    const a = stripImages(e).encounter;
    const moved = { ...e, combatants: e.combatants.map((c) => (c.id === 'c1' ? { ...c, x: 7 } : c)) };
    const f = frameFor(a, stripImages(moved).encounter, 1);
    expect(f?.kind).toBe('diff');
    expect(JSON.stringify(f)).not.toContain('asset:');
  });
});

function logEvent(timestamp: number, over: Partial<GameLogEvent> = {}): GameLogEvent {
  return { campaignId: 'camp', timestamp, kind: 'roll', senderId: 's', senderName: 'Ann', visibility: 'public', tone: 'roll', text: 'roll', ...over };
}

function framesFor(states: CombatEncounterState[], t0: number, stepMs: number): ReplayFrame[] {
  const out: ReplayFrame[] = [];
  let prev: CombatEncounterState | null = null;
  let sinceKey = 0;
  states.forEach((s, i) => {
    const f = frameFor(prev, s, sinceKey);
    if (!f) return;
    out.push({ sessionId: 'ses', campaignId: 'camp', timestamp: t0 + i * stepMs, kind: f.kind, data: plain(f.data), seq: out.length + 1 });
    sinceKey = f.kind === 'key' ? 0 : sinceKey + 1;
    prev = s;
  });
  return out;
}

describe('timeline', () => {
  const rng = createSeededRng(11);
  const states: CombatEncounterState[] = [encounter()];
  for (let i = 0; i < 260; i++) states.push(randomEdit(states[states.length - 1]!, rng));
  const T0 = 1_000_000;
  const frames = framesFor(states, T0, 1000);

  it('stateAt equals the live state after N edits, scrubbing forward and back', () => {
    const tl = buildTimeline(frames, []);
    const order = [0, 5, 49, 50, 51, 120, 259, 100, 3, 200, 199, 260, 50, 49];
    for (const n of order) {
      const t = T0 + n * 1000;
      // the live state at that moment is the newest state at or before it
      expect(plain(stateAt(tl, t))).toEqual(plain(states[n]));
    }
  });

  it('is null with no frames and the first state before the start', () => {
    expect(stateAt(buildTimeline([], []), 5)).toBeNull();
    const tl = buildTimeline(frames, []);
    expect(plain(stateAt(tl, 0))).toEqual(plain(states[0]));
  });

  it('merges frames and log rows in time order and marks rolls, crits and rounds', () => {
    const events = [
      logEvent(T0 + 2500, { card: { label: 'Attack', mode: 'normal', total: 20, crit: true }, tone: 'crit' }),
      logEvent(T0 + 1500, { card: { label: 'Save', mode: 'normal', total: 8 } }),
      logEvent(T0 + 1600, { kind: 'chat', tone: 'info', text: 'hi' }),
    ];
    const tl = buildTimeline(frames.slice(0, 5), events);
    const times = tl.steps.map((s) => s.at);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(tl.steps.filter((s) => s.type === 'log')).toHaveLength(3);
    expect(tl.markers.filter((m) => m.kind === 'crit')).toHaveLength(1);
    expect(tl.markers.filter((m) => m.kind === 'roll')).toHaveLength(1);
    expect(nextRollAfter(tl, T0)).toBe(T0 + 1500);
    expect(nextRollAfter(tl, T0 + 1500)).toBe(T0 + 2500);
    expect(nextRollAfter(tl, T0 + 2500)).toBeNull();
    expect(eventsUpTo(tl, T0 + 1550).map((e) => e.text)).toEqual(['roll']);
    expect(eventsUpTo(tl, T0 + 3000)).toHaveLength(3);
  });

  it('marks a new round', () => {
    const a = encounter(3);
    const b = { ...a, round: 2 };
    const tl = buildTimeline(framesFor([a, b], T0, 1000), []);
    expect(tl.markers).toEqual([{ at: T0 + 1000, kind: 'round', label: 'Round 2' }]);
  });
});

describe('playback clock', () => {
  it('runs at 1x, 2x and 8x and stops at the end', () => {
    expect(playbackClock(1).advance(1000, 500, [], 1e9)).toBe(1500);
    expect(playbackClock(2).advance(1000, 500, [], 1e9)).toBe(2000);
    expect(playbackClock(8).advance(1000, 500, [], 1e9)).toBe(5000);
    expect(playbackClock(8).advance(1000, 500, [], 3000)).toBe(3000);
  });

  it('fast skips a quiet stretch and goes to a second before the next event', () => {
    const clock = playbackClock('fast', 30_000);
    expect(clock.advance(0, 100, [500, 120_000], 1e9)).toBe(800);
    expect(clock.advance(1000, 100, [500, 120_000], 1e9)).toBe(119_000);
    expect(clock.advance(1000, 100, [500, 20_000], 1e9)).toBe(1800);
  });
});

describe('sessions from the log', () => {
  const H = 60 * 60 * 1000;

  it('splits on a gap longer than 4 hours', () => {
    const rows = [0, 1 * H, 2 * H, 7 * H, 7 * H + 10, 40 * H].map((timestamp) => ({ timestamp }));
    expect(splitAutoSessions(rows)).toEqual([
      { startedAt: 0, endedAt: 2 * H, count: 3 },
      { startedAt: 7 * H, endedAt: 7 * H + 10, count: 2 },
      { startedAt: 40 * H, endedAt: 40 * H, count: 1 },
    ]);
    expect(splitAutoSessions([])).toEqual([]);
    // a gap of exactly 4 hours stays in one session
    expect(splitAutoSessions([{ timestamp: 0 }, { timestamp: 4 * H }])).toHaveLength(1);
  });

  it('lists recorded sessions and log-only stretches outside them, newest first', () => {
    const rec: SessionRecord = { id: 's1', campaignId: 'c', number: 1, title: 'One', startedAt: 10 * H, endedAt: 12 * H };
    const rows = [0, H, 10 * H + 5, 11 * H, 30 * H].map((timestamp) => ({ timestamp }));
    const list = listSessionEntries([rec], rows, undefined, 100 * H);
    expect(list.map((e) => e.kind)).toEqual(['log', 'recorded', 'log']);
    const logs = list.filter((e) => e.kind === 'log');
    expect(logs.map((e) => (e.kind === 'log' ? e.count : 0))).toEqual([1, 2]);
  });

  it('numbers the next session', () => {
    expect(nextSessionNumber(undefined)).toBe(1);
    expect(nextSessionNumber([{ number: 3 } as SessionRecord, { number: 12 } as SessionRecord])).toBe(13);
  });
});

describe('storage size', () => {
  it('1,000 token moves on a 20-combatant encounter stay far under a few MB of frame data', () => {
    const rng = createSeededRng(99);
    let state = encounter(20);
    state.map!.imageDataUrl = `data:image/png;base64,${'Z'.repeat(2_000_000)}`;
    const hash = assetHash(state.map!.imageDataUrl);
    let prev: CombatEncounterState | null = null;
    let sinceKey = 0;
    let bytes = 0;
    let frames = 0;
    let keys = 0;
    const assets = new Map<string, number>();
    for (let i = 0; i < 1000; i++) {
      const id = `c${Math.floor(rng() * 20)}`;
      state = { ...state, combatants: state.combatants.map((c) => (c.id === id ? { ...c, x: Math.floor(rng() * 30), y: Math.floor(rng() * 30) } : c)) };
      const stripped = stripImages(state);
      for (const [h, url] of Object.entries(stripped.assets)) assets.set(h, url.length);
      const f = frameFor(prev, stripped.encounter, sinceKey);
      if (!f) continue;
      bytes += JSON.stringify(f.data).length;
      frames++;
      if (f.kind === 'key') keys++;
      sinceKey = f.kind === 'key' ? 0 : sinceKey + 1;
      prev = stripped.encounter;
    }
    // the 2 MB map picture is stored once, not once per frame
    expect([...assets.keys()]).toEqual([hash]);
    expect(frames).toBeGreaterThan(900);
    expect(keys).toBe(Math.ceil(frames / KEYFRAME_EVERY));
    // a generous bound that still fails if a picture or whole states leak into every frame
    expect(bytes).toBeLessThan(2_000_000);
    console.info(`replay size: ${frames} frames, ${keys} keyframes, ${bytes} bytes of frame data, ${assets.get(hash)} bytes of picture stored once`);
  });
});

describe('player view of a recorded encounter', () => {
  it('drops hidden combatants and monster numbers but keeps every token the map needs a number for', () => {
    const e = encounter(4);
    e.combatants[2] = { ...e.combatants[2]!, hidden: true, name: 'Lurker' };
    const seen = encounterAsPlayersSaw(e);
    expect(seen.combatants.map((c) => c.name)).not.toContain('Lurker');
    expect(seen.combatants).toHaveLength(3);
    for (const c of seen.combatants) expect(c.hp.max).toBeGreaterThan(0);
    const monster = seen.combatants.find((c) => c.kind === 'monster')!;
    expect(monster.hp.max).toBe(100); // stand-in scale, not the real 20
    expect(monster.ac).not.toBe(13);
  });
});
