/**
 * Session replay. Pure engine file (no React, no DOM, no IndexedDB).
 *
 * A session is recorded as `ReplayFrame`s: a keyframe holds the whole encounter, a diff holds only what changed since
 * the previous frame, and a keyframe comes round every `KEYFRAME_EVERY` frames so a replay never has to apply more than
 * 49 diffs. Images (map and token pictures stored as data URLs) are replaced by `asset:<hash>` before a frame is made and
 * stored once, by hash, in the `replayAssets` table. The game log rows of the same time span give the rolls and chat.
 */
import type { CombatEncounterState, CombatantNode } from '../types/combat';
import type { GameLogEvent } from './game-log';
import { parseLiveTableMessage } from './live-protocol';
import { redactEncounterForPlayers } from './live-redact';

// ---------------------------------------------------------------------------------------------------------------
// Types

export interface SessionRecord {
  id: string;
  campaignId: string;
  /** Counts up per campaign ("Session 12"). The Live Table keeps everyone's number the same. */
  number: number;
  title: string;
  /** Epoch ms. */
  startedAt: number;
  endedAt?: number;
  /** Opened by the app (first change, or a 4-hour gap) rather than by the Start button. */
  auto?: boolean;
  /** Whose view was recorded: the DM's own state, or the redacted state a player received. */
  recordedAs?: 'dm' | 'player';
}

export interface ReplayFrame {
  /** Row number in the `replayFrames` table (assigned by the database). */
  seq?: number;
  sessionId: string;
  campaignId: string;
  /** Epoch ms of the change. */
  timestamp: number;
  kind: 'key' | 'diff';
  /** A keyframe: the whole encounter (images replaced by `asset:<hash>`). A diff: an `EncounterDiff`. */
  data: CombatEncounterState | EncounterDiff;
}

export interface ReplayAsset {
  hash: string;
  dataUrl: string;
}

/** What changed in one object, by key. Values that are arrays may be sent as an append or as an add/remove of strings. */
export interface ObjectPatch {
  set?: Record<string, unknown>;
  unset?: string[];
  /** Items added to the end of an array. */
  append?: Record<string, unknown[]>;
  /** Strings added to / removed from a list of strings (conditions, fog cells). */
  add?: Record<string, string[]>;
  remove?: Record<string, string[]>;
}

export interface EncounterDiff {
  /** The whole next state (used when the encounter itself was swapped; a keyframe is normally written instead). */
  replace?: CombatEncounterState;
  /** Top-level fields other than `combatants` and `map`. */
  fields?: ObjectPatch;
  /** The map appeared (whole value), disappeared, or changed (patch). */
  mapReplace?: NonNullable<CombatEncounterState['map']>;
  mapRemoved?: true;
  mapPatch?: ObjectPatch;
  combatantsAdded?: CombatantNode[];
  combatantsRemoved?: string[];
  combatantsChanged?: Record<string, ObjectPatch>;
  /** The full id order, only when it is not "survivors in their old order, then the added ones". */
  combatantOrder?: string[];
}

export const KEYFRAME_EVERY = 50;
export const MIN_FRAME_GAP_MS = 1000;
export const SESSION_GAP_MS = 4 * 60 * 60 * 1000;
export const QUIET_GAP_MS = 30 * 1000;

// ---------------------------------------------------------------------------------------------------------------
// Small JSON helpers

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Structural equality of plain JSON-like values (`undefined` properties count as absent). */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!jsonEqual(a[i], b[i])) return false;
    return true;
  }
  if (isObj(a)) {
    if (!isObj(b)) return false;
    const ka = Object.keys(a).filter((k) => a[k] !== undefined);
    const kb = Object.keys(b).filter((k) => b[k] !== undefined);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!jsonEqual(a[k], b[k])) return false;
    return true;
  }
  return false;
}

function isStringList(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function patchIsEmpty(p: ObjectPatch): boolean {
  return !p.set && !p.unset && !p.append && !p.add && !p.remove;
}

// ---------------------------------------------------------------------------------------------------------------
// Diff and apply

/** Applies the add/remove of a string list: survivors in order, then the added ones. */
function applyStringDelta(list: readonly string[], add: readonly string[], remove: readonly string[]): string[] {
  const gone = new Set(remove);
  const out = list.filter((s) => !gone.has(s));
  for (const s of add) out.push(s);
  return out;
}

/** The smallest exact way to turn the array `prev` into `next`: an append, a string add/remove, or a whole replacement. */
function arrayChange(prev: unknown[], next: unknown[]): { kind: 'append'; items: unknown[] } | { kind: 'delta'; add: string[]; remove: string[] } | { kind: 'set' } {
  if (next.length > prev.length && prev.every((v, i) => jsonEqual(v, next[i]))) {
    return { kind: 'append', items: next.slice(prev.length) };
  }
  if (isStringList(prev) && isStringList(next)) {
    const nextSet = new Set(next);
    const prevSet = new Set(prev);
    const remove = prev.filter((s) => !nextSet.has(s));
    const add = next.filter((s) => !prevSet.has(s));
    // exact only when the order comes out the same (checked, not assumed)
    const result = applyStringDelta(prev, add, remove);
    if (jsonEqual(result, next) && add.length + remove.length < next.length) return { kind: 'delta', add, remove };
  }
  return { kind: 'set' };
}

function diffObject(prev: Obj, next: Obj, skip: ReadonlySet<string> = new Set()): ObjectPatch {
  const patch: ObjectPatch = {};
  const set: Obj = {};
  const unset: string[] = [];
  const append: Record<string, unknown[]> = {};
  const add: Record<string, string[]> = {};
  const remove: Record<string, string[]> = {};
  for (const key of Object.keys(next)) {
    if (skip.has(key)) continue;
    const nv = next[key];
    const pv = prev[key];
    if (nv === undefined) {
      if (pv !== undefined) unset.push(key);
      continue;
    }
    if (pv === undefined) {
      set[key] = nv;
      continue;
    }
    if (jsonEqual(pv, nv)) continue;
    if (Array.isArray(pv) && Array.isArray(nv)) {
      const change = arrayChange(pv, nv);
      if (change.kind === 'append') append[key] = change.items;
      else if (change.kind === 'delta') {
        if (change.add.length > 0) add[key] = change.add;
        if (change.remove.length > 0) remove[key] = change.remove;
      } else set[key] = nv;
      continue;
    }
    set[key] = nv;
  }
  for (const key of Object.keys(prev)) {
    if (skip.has(key)) continue;
    if (prev[key] !== undefined && next[key] === undefined && !unset.includes(key)) unset.push(key);
  }
  if (Object.keys(set).length > 0) patch.set = set;
  if (unset.length > 0) patch.unset = unset;
  if (Object.keys(append).length > 0) patch.append = append;
  if (Object.keys(add).length > 0) patch.add = add;
  if (Object.keys(remove).length > 0) patch.remove = remove;
  return patch;
}

function applyObjectPatch<T extends object>(base: T, patch: ObjectPatch): T {
  const out: Obj = { ...(base as Obj) };
  for (const key of patch.unset ?? []) delete out[key];
  for (const [key, value] of Object.entries(patch.set ?? {})) out[key] = value;
  for (const [key, items] of Object.entries(patch.append ?? {})) {
    const cur = out[key];
    out[key] = [...(Array.isArray(cur) ? cur : []), ...items];
  }
  const keys = new Set([...Object.keys(patch.add ?? {}), ...Object.keys(patch.remove ?? {})]);
  for (const key of keys) {
    const cur = out[key];
    out[key] = applyStringDelta(isStringList(cur) ? cur : [], patch.add?.[key] ?? [], patch.remove?.[key] ?? []);
  }
  return out as T;
}

function hasUniqueIds(list: readonly CombatantNode[]): boolean {
  return new Set(list.map((c) => c.id)).size === list.length;
}

const ENCOUNTER_SKIP = new Set(['combatants', 'map']);

/** What changed between two states of the same encounter, or null when nothing did. */
export function diffEncounter(prev: CombatEncounterState, next: CombatEncounterState): EncounterDiff | null {
  if (prev === next || jsonEqual(prev, next)) return null;
  if (prev.id !== next.id || !hasUniqueIds(prev.combatants) || !hasUniqueIds(next.combatants)) return { replace: next };

  const diff: EncounterDiff = {};
  const fields = diffObject(prev as unknown as Obj, next as unknown as Obj, ENCOUNTER_SKIP);
  if (!patchIsEmpty(fields)) diff.fields = fields;

  if (!jsonEqual(prev.map, next.map)) {
    if (!prev.map && next.map) diff.mapReplace = next.map;
    else if (prev.map && !next.map) diff.mapRemoved = true;
    else if (prev.map && next.map) {
      const mp = diffObject(prev.map as unknown as Obj, next.map as unknown as Obj);
      if (!patchIsEmpty(mp)) diff.mapPatch = mp;
    }
  }

  const prevById = new Map(prev.combatants.map((c) => [c.id, c] as const));
  const nextById = new Map(next.combatants.map((c) => [c.id, c] as const));
  const removed = prev.combatants.filter((c) => !nextById.has(c.id)).map((c) => c.id);
  const added = next.combatants.filter((c) => !prevById.has(c.id));
  const changed: Record<string, ObjectPatch> = {};
  for (const c of next.combatants) {
    const before = prevById.get(c.id);
    if (!before || before === c) continue;
    const p = diffObject(before as unknown as Obj, c as unknown as Obj);
    if (!patchIsEmpty(p)) changed[c.id] = p;
  }
  if (removed.length > 0) diff.combatantsRemoved = removed;
  if (added.length > 0) diff.combatantsAdded = added;
  if (Object.keys(changed).length > 0) diff.combatantsChanged = changed;
  const expectedOrder = [...prev.combatants.filter((c) => nextById.has(c.id)).map((c) => c.id), ...added.map((c) => c.id)];
  const nextOrder = next.combatants.map((c) => c.id);
  if (!jsonEqual(expectedOrder, nextOrder)) diff.combatantOrder = nextOrder;
  return diff;
}

/** The state after `diff` (a new object; `state` is not changed). */
export function applyEncounterDiff(state: CombatEncounterState, diff: EncounterDiff): CombatEncounterState {
  if (diff.replace) return diff.replace;
  let out: CombatEncounterState = diff.fields ? applyObjectPatch(state, diff.fields) : { ...state };
  if (diff.mapReplace) out = { ...out, map: diff.mapReplace };
  else if (diff.mapRemoved) {
    const { map: _map, ...rest } = out;
    void _map;
    out = rest;
  } else if (diff.mapPatch && out.map) out = { ...out, map: applyObjectPatch(out.map, diff.mapPatch) };

  let combatants = state.combatants;
  if (diff.combatantsRemoved || diff.combatantsChanged || diff.combatantsAdded) {
    const gone = new Set(diff.combatantsRemoved ?? []);
    combatants = combatants
      .filter((c) => !gone.has(c.id))
      .map((c) => {
        const p = diff.combatantsChanged?.[c.id];
        return p ? applyObjectPatch(c, p) : c;
      });
    if (diff.combatantsAdded) combatants = [...combatants, ...diff.combatantsAdded];
  }
  if (diff.combatantOrder) {
    const byId = new Map(combatants.map((c) => [c.id, c] as const));
    combatants = diff.combatantOrder.map((id) => byId.get(id)).filter((c): c is CombatantNode => c !== undefined);
  }
  return { ...out, combatants };
}

/**
 * The frame to write when the encounter went from `prev` to `next`, or null when nothing changed.
 * `framesSinceKey` is how many diff frames came after the last keyframe; with 49 of them the next frame is a keyframe,
 * so frames 0, 50, 100... are keyframes. No previous state, or a different encounter, also gives a keyframe.
 */
export function frameFor(
  prev: CombatEncounterState | null,
  next: CombatEncounterState,
  framesSinceKey: number
): { kind: 'key'; data: CombatEncounterState } | { kind: 'diff'; data: EncounterDiff } | null {
  if (!prev || prev.id !== next.id) return { kind: 'key', data: next };
  const diff = diffEncounter(prev, next);
  if (!diff) return null;
  if (framesSinceKey >= KEYFRAME_EVERY - 1 || diff.replace) return { kind: 'key', data: next };
  return { kind: 'diff', data: diff };
}

// ---------------------------------------------------------------------------------------------------------------
// Images

const ASSET_PREFIX = 'asset:';
const hashCache = new Map<string, string>();

/** True for a stored picture (a data URL). Short data URLs (tiny icons) are left in place. */
function isBigDataUrl(v: unknown): v is string {
  return typeof v === 'string' && v.length > 256 && v.startsWith('data:');
}

/**
 * Hash of a data URL: two FNV-1a passes (different seeds, 32 bit each) and the length. Not a security hash, only a
 * "same picture" key; like `builtin-fingerprint.ts`. Results are cached, since the same big string comes back every frame.
 */
export function assetHash(dataUrl: string): string {
  const hit = hashCache.get(dataUrl);
  if (hit !== undefined) return hit;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < dataUrl.length; i++) {
    const c = dataUrl.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
    h2 ^= h2 >>> 13;
  }
  const hash = `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}-${dataUrl.length.toString(36)}`;
  if (hashCache.size >= 32) {
    const oldest = hashCache.keys().next().value;
    if (oldest !== undefined) hashCache.delete(oldest);
  }
  hashCache.set(dataUrl, hash);
  return hash;
}

export function isAssetRef(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith(ASSET_PREFIX);
}

export function assetRefHash(ref: string): string {
  return ref.slice(ASSET_PREFIX.length);
}

/** Copies a value, mapping every big data-URL string through `fn`; unchanged branches keep their identity. */
function mapStrings<T>(value: T, fn: (s: string) => string | null): T {
  if (typeof value === 'string') {
    const r = fn(value);
    return (r ?? value) as T;
  }
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < value.length; i++) {
      const m = mapStrings(value[i], fn);
      if (m !== value[i]) {
        out ??= value.slice();
        out[i] = m;
      }
    }
    return (out ?? value) as T;
  }
  if (isObj(value)) {
    let out: Obj | null = null;
    for (const key of Object.keys(value)) {
      const m = mapStrings(value[key], fn);
      if (m !== value[key]) {
        out ??= { ...value };
        out[key] = m;
      }
    }
    return (out ?? value) as T;
  }
  return value;
}

/** The encounter with every picture replaced by `asset:<hash>`, and the pictures by hash. */
export function stripImages(enc: CombatEncounterState): { encounter: CombatEncounterState; assets: Record<string, string> } {
  const assets: Record<string, string> = {};
  const encounter = mapStrings(enc, (s) => {
    if (!isBigDataUrl(s)) return null;
    const hash = assetHash(s);
    assets[hash] = s;
    return `${ASSET_PREFIX}${hash}`;
  });
  return { encounter, assets };
}

/** Puts the pictures back (for showing a frame). A reference whose picture is missing becomes `undefined`-free: it is left out as an empty string. */
export function restoreImages<T>(value: T, assets: Readonly<Record<string, string>>): T {
  return mapStrings(value, (s) => {
    if (!isAssetRef(s)) return null;
    const hash = assetRefHash(s);
    return Object.prototype.hasOwnProperty.call(assets, hash) ? assets[hash]! : null;
  });
}

/** Every picture hash a frame refers to. */
export function assetHashesIn(value: unknown): string[] {
  const found = new Set<string>();
  mapStrings(value, (s) => {
    if (isAssetRef(s)) found.add(assetRefHash(s));
    return null;
  });
  return [...found];
}

/**
 * The DM's recorded encounter as a player at the table would have seen it: redacted, then cleaned the way a received
 * state is (so tokens get the stand-in numbers the map expects). Hidden combatants are gone.
 */
export function encounterAsPlayersSaw(enc: CombatEncounterState): CombatEncounterState {
  const redacted = redactEncounterForPlayers(enc);
  const parsed = parseLiveTableMessage({ type: 'encounter_state', senderId: 'replay', senderName: 'DM', encounter: redacted });
  return parsed && parsed.type === 'encounter_state' ? parsed.encounter : redacted;
}

// ---------------------------------------------------------------------------------------------------------------
// Timeline

export interface TimelineStep {
  at: number;
  type: 'frame' | 'log';
  /** Index into `Timeline.frames` or `Timeline.events`. */
  index: number;
}

export interface TimelineMarker {
  at: number;
  kind: 'roll' | 'crit' | 'round';
  label: string;
}

export interface Timeline {
  frames: ReplayFrame[];
  events: GameLogEvent[];
  steps: TimelineStep[];
  markers: TimelineMarker[];
  startAt: number;
  endAt: number;
  frameTimes: number[];
  eventTimes: number[];
  /** For each frame, the index of the keyframe it builds on (-1 when the frames start with a diff). */
  keyIndex: number[];
  /** The last state `stateAt` built, so scrubbing forward only applies the new diffs. */
  cursor: { index: number; state: CombatEncounterState | null } | null;
}

export function buildTimeline(
  inputFrames: readonly ReplayFrame[],
  inputEvents: readonly GameLogEvent[],
  bounds: { startAt?: number; endAt?: number } = {}
): Timeline {
  const frames = [...inputFrames].sort((a, b) =>
    a.seq !== undefined && b.seq !== undefined ? a.seq - b.seq : a.timestamp - b.timestamp || (a.seq ?? 0) - (b.seq ?? 0)
  );
  const events = [...inputEvents].sort((a, b) =>
    a.seq !== undefined && b.seq !== undefined ? a.seq - b.seq : a.timestamp - b.timestamp || (a.seq ?? 0) - (b.seq ?? 0)
  );

  const steps: TimelineStep[] = [];
  let fi = 0;
  let ei = 0;
  while (fi < frames.length || ei < events.length) {
    const f = frames[fi];
    const e = events[ei];
    if (f && (!e || f.timestamp <= e.timestamp)) steps.push({ at: f.timestamp, type: 'frame', index: fi++ });
    else if (e) steps.push({ at: e.timestamp, type: 'log', index: ei++ });
  }

  const keyIndex: number[] = [];
  let lastKey = -1;
  const markers: TimelineMarker[] = [];
  let round: number | null = null;
  frames.forEach((f, i) => {
    if (f.kind === 'key') {
      lastKey = i;
      const r = (f.data as CombatEncounterState).round;
      if (round !== null && r > round) markers.push({ at: f.timestamp, kind: 'round', label: `Round ${r}` });
      round = r;
    } else {
      const set = (f.data as EncounterDiff).fields?.set;
      const r = set?.['round'];
      if (typeof r === 'number') {
        if (round !== null && r > round) markers.push({ at: f.timestamp, kind: 'round', label: `Round ${r}` });
        round = r;
      }
    }
    keyIndex.push(lastKey);
  });
  for (const e of events) {
    if (e.kind !== 'roll') continue;
    const crit = e.card?.crit === true || e.tone === 'crit';
    markers.push({ at: e.timestamp, kind: crit ? 'crit' : 'roll', label: e.card?.label ?? e.text });
  }
  markers.sort((a, b) => a.at - b.at);

  const first = steps[0]?.at ?? bounds.startAt ?? 0;
  const last = steps[steps.length - 1]?.at ?? bounds.endAt ?? first;
  return {
    frames,
    events,
    steps,
    markers,
    startAt: bounds.startAt ?? first,
    endAt: Math.max(bounds.endAt ?? last, last),
    frameTimes: frames.map((f) => f.timestamp),
    eventTimes: events.map((e) => e.timestamp),
    keyIndex,
    cursor: null,
  };
}

/** Index of the last element whose time is <= t (-1 if none). `times` is ascending. */
function lastAtOrBefore(times: readonly number[], t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** The encounter as it was at time `t`, rebuilt from the nearest earlier keyframe. Null when there are no frames. */
export function stateAt(timeline: Timeline, t: number): CombatEncounterState | null {
  if (timeline.frames.length === 0) return null;
  let idx = lastAtOrBefore(timeline.frameTimes, t);
  if (idx < 0) idx = 0;
  return stateAtFrame(timeline, idx);
}

/** The encounter after frame `idx` has been applied. */
export function stateAtFrame(timeline: Timeline, idx: number): CombatEncounterState | null {
  const { frames, keyIndex } = timeline;
  const key = keyIndex[idx];
  if (key === undefined || key < 0) return null;
  let state: CombatEncounterState | null = null;
  let from = key;
  const cur = timeline.cursor;
  if (cur && cur.state && cur.index <= idx && cur.index >= key) {
    state = cur.state;
    from = cur.index + 1;
  }
  for (let i = from; i <= idx; i++) {
    const f = frames[i]!;
    if (f.kind === 'key') state = f.data as CombatEncounterState;
    else if (state) state = applyEncounterDiff(state, f.data as EncounterDiff);
  }
  timeline.cursor = { index: idx, state };
  return state;
}

/** Clears the cached sequential playback cursor (call after mutating `timeline.frames` in place). */
export function resetTimelineCursor(timeline: Timeline): void {
  timeline.cursor = null;
}

/** Log rows up to and including time `t`, oldest first. */
export function eventsUpTo(timeline: Timeline, t: number): GameLogEvent[] {
  const n = lastAtOrBefore(timeline.eventTimes, t);
  return timeline.events.slice(0, n + 1);
}

/** The time of the next roll after `t`, or null. */
export function nextRollAfter(timeline: Timeline, t: number): number | null {
  const m = timeline.markers.find((x) => x.at > t && (x.kind === 'roll' || x.kind === 'crit'));
  return m ? m.at : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Playback

export type PlaybackSpeed = 1 | 2 | 8 | 'fast';

/**
 * Maps wall-clock time to session time. 1x is real time, 2x and 8x are faster, "fast" runs at 8x and jumps over quiet
 * stretches: when nothing happens for longer than `skipGapsOverMs`, it moves to 1 s before the next thing.
 * `activity` is the ascending list of times something happens (frames and log rows).
 */
export function playbackClock(speed: PlaybackSpeed, skipGapsOverMs = QUIET_GAP_MS) {
  const factor = speed === 'fast' ? 8 : speed;
  return {
    advance(current: number, wallDeltaMs: number, activity: readonly number[], end: number): number {
      const safeDelta = Number.isFinite(wallDeltaMs) && wallDeltaMs > 0 ? wallDeltaMs : 0;
      let next = current + safeDelta * factor;
      if (speed === 'fast') {
        // first activity strictly after `current`
        let lo = 0;
        let hi = activity.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (activity[mid]! <= current) lo = mid + 1;
          else hi = mid;
        }
        const upcoming = activity[lo];
        if (upcoming !== undefined && upcoming - current > skipGapsOverMs) next = Math.max(next, upcoming - 1000);
      }
      return Math.min(next, end);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Sessions from the log alone

export interface LogOnlySession {
  startedAt: number;
  endedAt: number;
  count: number;
}

/** Splits a list of timestamps into stretches: a gap longer than `gapMs` starts a new one. */
export function splitAutoSessions(events: ReadonlyArray<{ timestamp: number }>, gapMs = SESSION_GAP_MS): LogOnlySession[] {
  const times = events.map((e) => e.timestamp).sort((a, b) => a - b);
  const out: LogOnlySession[] = [];
  for (const t of times) {
    const last = out[out.length - 1];
    if (last && t - last.endedAt <= gapMs) {
      last.endedAt = t;
      last.count++;
    } else out.push({ startedAt: t, endedAt: t, count: 1 });
  }
  return out;
}

export type SessionListEntry =
  | { kind: 'recorded'; session: SessionRecord }
  | { kind: 'log'; startedAt: number; endedAt: number; count: number };

/**
 * Everything the replay list shows, newest first: the recorded sessions, plus log-only stretches for game-log rows that
 * fall outside every recorded session (v1.46 logs, or play with recording turned off), split on a 4-hour gap.
 */
export function listSessionEntries(
  recorded: readonly SessionRecord[],
  events: ReadonlyArray<{ timestamp: number }>,
  gapMs = SESSION_GAP_MS,
  now = Date.now()
): SessionListEntry[] {
  const uncovered = events.filter((e) => !recorded.some((s) => e.timestamp >= s.startedAt && e.timestamp <= (s.endedAt ?? now)));
  const entries: SessionListEntry[] = [
    ...recorded.map((session): SessionListEntry => ({ kind: 'recorded', session })),
    ...splitAutoSessions(uncovered, gapMs).map((s): SessionListEntry => ({ kind: 'log', ...s })),
  ];
  const startOf = (e: SessionListEntry) => (e.kind === 'recorded' ? e.session.startedAt : e.startedAt);
  return entries.sort((a, b) => startOf(b) - startOf(a));
}

export function nextSessionNumber(sessions: readonly SessionRecord[] | undefined): number {
  return (sessions ?? []).reduce((m, s) => Math.max(m, s.number), 0) + 1;
}

/** "1:05:09" or "4:30" for a duration in ms. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
