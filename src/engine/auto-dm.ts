/**
 * Auto-DM engine (test tool, pure). Used only behind `#autodm=<scenario>`; see `src/state/store/auto-dm.ts`.
 *
 * - `Scenario`: what to set up and which scripted beats to play.
 * - `decideMonsterTurn`: what a monster does on its turn (randomness only through `rng`).
 * - `nextAutoDmStep` / `reduceAutoDm`: the step machine. The store asks for the next step, performs it through the
 *   normal DM actions and feeds the outcome back. Nothing here touches React, the DOM or storage.
 * - `checkInvariants`: DM-side checks run before/after a step.
 * - `buildAutoDmReport`: the JSON the playtest loop reads.
 */
import { isDefeated } from './combat-machine';
import type { AmbientLight, CombatEncounterState, CombatantNode, TerrainCell } from '../types/combat';
import type { Activity } from '../types/compendium';
import type { Rng } from './dice';
import { sizeToGridCells } from './dm-tools';
import { redactEncounterForPlayers } from './live-redact';
import { checkLineOfSightAndCover, measureGridDistanceFeet, parseAttackRangeFeet } from './vtt-aoe';

export type AutoDmSeatMode = 'auto' | 'approve';

export interface ScenarioMonster {
  /** Name used by beats ("reveal ambusher"). */
  key: string;
  /** SRD monster name as in the compendium. */
  name: string;
  count: number;
  at: { x: number; y: number };
  hidden?: boolean;
}

export type ScenarioBeat =
  | { kind: 'reveal'; monster: string }
  | { kind: 'hide'; monster: string }
  | { kind: 'door'; x: number; y: number; open: boolean }
  | { kind: 'roll_request'; label: string; check: 'check' | 'save'; ability: string; dc: number }
  | { kind: 'deal_card'; deck: string; seat: number }
  | { kind: 'light'; x: number; y: number; brightFeet: number; dimFeet: number }
  | { kind: 'ambient'; ambient: AmbientLight }
  | { kind: 'whisper'; seat: number; text: string }
  /** `{seat0}`, `{seat1}` ... are replaced with the seat's name, so a chat can name an AI player. */
  | { kind: 'chat'; text: string };

export interface ScheduledBeat {
  round: number;
  beat: ScenarioBeat;
}

export interface ScenarioMap {
  cols: number;
  rows: number;
  gridFeet: number;
  ambient: AmbientLight;
  lights: Array<{ x: number; y: number; brightFeet: number; dimFeet: number }>;
  terrain: TerrainCell[];
}

export interface Scenario {
  id: string;
  title: string;
  description: string;
  /** Fixed seed for everything the Auto-DM rolls itself (monster choices, death saves). */
  seed: number;
  /** How many AI seats to wait for. */
  seats: number;
  /** Mode per seat (cycled when there are more seats than entries). */
  seatModes: AutoDmSeatMode[];
  /** Approve-mode seats: a proposal is approved after this long. */
  autoApproveMs: number;
  map: ScenarioMap;
  /** A torch (token light) for a seat's token. */
  seatLights: Array<{ seat: number; brightFeet: number; dimFeet: number }>;
  monsters: ScenarioMonster[];
  beats: ScheduledBeat[];
  end: {
    /** Do not end on "one side down" before this round has been played. */
    minRounds: number;
    /** Stop after this many rounds. */
    maxRounds: number;
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Monster turns

export interface MonsterTurnView {
  me: CombatantNode;
  enc: CombatEncounterState;
}

export type MonsterDecision =
  | { kind: 'attack'; activity: Activity; targetId: string; move?: { x: number; y: number }; note: string }
  | { kind: 'move'; move: { x: number; y: number }; targetId: string; note: string }
  | { kind: 'dodge'; note: string };

const key = (x: number, y: number) => `${x},${y}`;

/** "walk 30 ft., fly 60 ft." -> 30 (the first number). */
export function parseSpeedFeet(speeds: string | undefined): number {
  const m = speeds ? /(\d{1,3})\s*ft/i.exec(speeds) : null;
  return m?.[1] ? Number.parseInt(m[1], 10) : 30;
}

function hasPos(c: Pick<CombatantNode, 'x' | 'y'>): boolean {
  return typeof c.x === 'number' && typeof c.y === 'number';
}

function isDown(c: CombatantNode): boolean {
  return c.hp.current <= 0;
}

function attackLike(a: Activity): boolean {
  return Boolean(a.attackBonusFormula || a.damageFormula || (a.saveAbility && a.saveDcFormula));
}

function blockedCells(enc: CombatEncounterState, me: CombatantNode): Set<string> {
  const out = new Set<string>();
  for (const t of enc.map?.terrainCells ?? []) {
    if (t.kind === 'wall' || (t.kind === 'door' && !t.doorOpen)) out.add(key(t.x, t.y));
  }
  for (const c of enc.combatants) {
    if (c.id === me.id || !hasPos(c) || isDown(c)) continue;
    const span = sizeToGridCells(c.size);
    for (let dx = 0; dx < span; dx++) for (let dy = 0; dy < span; dy++) out.add(key((c.x ?? 0) + dx, (c.y ?? 0) + dy));
  }
  return out;
}

/** Cells the monster can walk to this turn (cost in cells; difficult ground and water cost double; walls and closed doors block). */
export function reachableForMonster(me: CombatantNode, enc: CombatEncounterState, speedFeet: number): Map<string, number> {
  const out = new Map<string, number>();
  const m = enc.map;
  if (!m || !hasPos(me)) return out;
  const gridFeet = Math.max(1, m.gridFeet || 5);
  const budget = Math.floor(speedFeet / gridFeet);
  const blocked = blockedCells(enc, me);
  const slow = new Set<string>();
  for (const t of m.terrainCells ?? []) if (t.kind === 'difficult' || t.kind === 'water') slow.add(key(t.x, t.y));
  const start = key(me.x ?? 0, me.y ?? 0);
  out.set(start, 0);
  const queue: Array<[number, number]> = [[me.x ?? 0, me.y ?? 0]];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur) break;
    const base = out.get(key(cur[0], cur[1])) ?? 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cur[0] + dx;
        const ny = cur[1] + dy;
        if (nx < 0 || ny < 0 || nx >= m.cols || ny >= m.rows) continue;
        const k = key(nx, ny);
        if (blocked.has(k)) continue;
        const cost = base + (slow.has(k) ? 2 : 1);
        if (cost > budget) continue;
        const prev = out.get(k);
        if (prev !== undefined && prev <= cost) continue;
        out.set(k, cost);
        queue.push([nx, ny]);
      }
    }
  }
  return out;
}

/** A PC the monster can see: standing, not hidden, and not behind a wall or closed door (fog is the party's, not the monster's). */
function visiblePcs(me: CombatantNode, enc: CombatEncounterState): CombatantNode[] {
  const clear: CombatEncounterState = enc.map ? { ...enc, map: { ...enc.map, fogCells: [] } } : enc;
  return enc.combatants.filter((c) => {
    if (c.kind !== 'pc' || c.hidden || isDown(c)) return false;
    if (!hasPos(me) || !hasPos(c)) return true;
    return !checkLineOfSightAndCover(me, c, clear).obscuredOrCover;
  });
}

function pick<T>(items: T[], rng: Rng): T | undefined {
  if (items.length === 0) return undefined;
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

/**
 * The monster's turn: the nearest visible PC. Attack with its first attack that reaches (after walking, if it must),
 * otherwise walk toward it, otherwise Dodge. `rng` only breaks ties.
 */
export function decideMonsterTurn(view: MonsterTurnView, rng: Rng): MonsterDecision {
  const { me, enc } = view;
  const gridFeet = Math.max(1, enc.map?.gridFeet || 5);
  const targets = visiblePcs(me, enc);
  if (targets.length === 0) return { kind: 'dodge', note: 'no visible target' };

  const distOf = (from: Pick<CombatantNode, 'x' | 'y' | 'size'>, to: CombatantNode) =>
    hasPos(from) && hasPos(to) ? measureGridDistanceFeet(from, to, gridFeet) : 0;
  const nearestDist = Math.min(...targets.map((t) => distOf(me, t)));
  const target = pick(targets.filter((t) => distOf(me, t) === nearestDist), rng);
  if (!target) return { kind: 'dodge', note: 'no visible target' };

  const attacks = (me.actions ?? []).filter(attackLike);
  const reaching = (from: Pick<CombatantNode, 'x' | 'y' | 'size'>): Activity | undefined => {
    const d = distOf(from, target);
    return attacks.find((a) => {
      const r = parseAttackRangeFeet(a);
      return d <= (r.longFeet ?? r.normalFeet);
    });
  };

  const now = reaching(me);
  if (now) return { kind: 'attack', activity: now, targetId: target.id, note: `${now.name} on ${target.name} (${distOf(me, target)} ft)` };
  if (attacks.length === 0) return { kind: 'dodge', note: 'no attack to use' };
  if (!hasPos(me) || !enc.map) return { kind: 'dodge', note: 'no position to move from' };

  // walk: the reachable cell that ends closest to the target (ties: random)
  const speed = me.speedFeet ?? parseSpeedFeet(me.monsterMeta?.speeds);
  const cells = reachableForMonster(me, enc, speed);
  const taken = new Set<string>();
  for (const c of enc.combatants) if (c.id !== me.id && hasPos(c)) taken.add(key(c.x ?? 0, c.y ?? 0));
  let best = Number.POSITIVE_INFINITY;
  let bestCells: Array<{ x: number; y: number }> = [];
  for (const k of cells.keys()) {
    if (taken.has(k)) continue;
    const [sx, sy] = k.split(',');
    const x = Number(sx);
    const y = Number(sy);
    const d = distOf({ x, y, size: me.size }, target);
    if (d < best) {
      best = d;
      bestCells = [{ x, y }];
    } else if (d === best) bestCells.push({ x, y });
  }
  const dest = pick(bestCells, rng);
  const here = distOf(me, target);
  if (!dest || best >= here) return { kind: 'dodge', note: 'cannot get closer' };
  const after = reaching({ x: dest.x, y: dest.y, size: me.size });
  if (after) return { kind: 'attack', activity: after, targetId: target.id, move: dest, note: `walk to ${dest.x},${dest.y}, ${after.name} on ${target.name}` };
  return { kind: 'move', move: dest, targetId: target.id, note: `walk toward ${target.name} to ${dest.x},${dest.y}` };
}

// ---------------------------------------------------------------------------------------------------------------------
// Step machine

export interface DeathSaves {
  successes: number;
  failures: number;
  stable: boolean;
  dead: boolean;
}

export interface TurnProgress {
  /** `round:index:id` */
  key: string;
  combatantId: string;
  startedAt: number;
  decision?: MonsterDecision;
  moved?: boolean;
  acted?: boolean;
  /** PC turn: the seat said it was done. */
  done?: boolean;
  /** When the seat said it was done (lets a death-save card that is still on its way be waited for). */
  doneAt?: number;
  savedDeath?: boolean;
  /** A downed PC whose seat rolls its own death saves: the roll the DM saw on the seat's card this turn. */
  seatDeathSave?: { d20: number; summary: string };
}

export interface AutoDmSetupFlags {
  map: boolean;
  monsters: boolean;
  party: boolean;
  lights: boolean;
  initiative: boolean;
  session: boolean;
  modes: boolean;
}

export interface AutoDmState {
  scenario: Scenario;
  now: number;
  paused: boolean;
  seats: { connected: number; shared: number; claimed: number };
  /** Tokens claimed by a connected AI seat. Their players roll their own death saves; the Auto-DM only records them. */
  seatTokenIds: string[];
  setup: AutoDmSetupFlags;
  encounter: CombatEncounterState;
  beatsDone: string[];
  turn: TurnProgress | null;
  deathSaves: Record<string, DeathSaves>;
  /** Set when the run is over (reason). */
  finished: string | null;
  /** Counts performed steps. */
  step: number;
  /** How long a PC may take. */
  pcTimeoutMs: number;
}

export interface AiTurnRecord {
  step: number;
  round: number;
  combatantId: string;
  name: string;
  outcome: 'turn_done' | 'timeout' | 'skipped_down' | 'death_save';
  ms: number;
  /** `death_save`: what the seat rolled, e.g. "14: success (2 successes, 0 failures)". */
  detail?: string;
}

export function initialAutoDmState(scenario: Scenario, encounter: CombatEncounterState, now: number, pcTimeoutMs = 90_000): AutoDmState {
  return {
    scenario,
    now,
    paused: false,
    seats: { connected: 0, shared: 0, claimed: 0 },
    seatTokenIds: [],
    setup: { map: false, monsters: false, party: false, lights: false, initiative: false, session: false, modes: false },
    encounter,
    beatsDone: [],
    turn: null,
    deathSaves: {},
    finished: null,
    step: 0,
    pcTimeoutMs,
  };
}

export type AutoDmStep =
  | { type: 'wait'; reason: string }
  | { type: 'setup'; what: keyof AutoDmSetupFlags }
  | { type: 'beat'; id: string; beat: ScenarioBeat }
  | { type: 'monster_decide'; combatantId: string }
  | { type: 'monster_move'; combatantId: string; x: number; y: number }
  | { type: 'monster_act'; combatantId: string; decision: MonsterDecision }
  | { type: 'pc_begin'; combatantId: string }
  | { type: 'pc_timeout'; combatantId: string; elapsedMs: number }
  | { type: 'death_save'; combatantId: string }
  | { type: 'advance'; reason: 'done' | 'down' | 'skipped' | 'timeout' | 'turn_done' }
  | { type: 'finish'; reason: string };

export type AutoDmOutcome =
  | { type: 'sync'; encounter: CombatEncounterState; now: number; seats?: AutoDmState['seats']; seatTokenIds?: string[] }
  /** A seat's own death-save card for its downed PC (d20 read from the card the host received). */
  | { type: 'seat_death_save'; combatantId: string; d20: number }
  | { type: 'setup_done'; what: keyof AutoDmSetupFlags }
  | { type: 'beat_done'; id: string }
  | { type: 'decided'; decision: MonsterDecision }
  | { type: 'moved' }
  | { type: 'acted' }
  | { type: 'pc_started' }
  | { type: 'turn_done'; combatantId: string }
  | { type: 'death_saved'; combatantId: string; saves: DeathSaves }
  | { type: 'advanced' }
  | { type: 'finished'; reason: string }
  | { type: 'pause'; paused: boolean };

/** How long a downed seat's "done" waits for its death-save card to show up. */
const SEAT_CARD_GRACE_MS = 1500;

const turnKey = (enc: CombatEncounterState): string => {
  const c = enc.combatants[enc.activeTurnIndex];
  return `${enc.round}:${enc.activeTurnIndex}:${c?.id ?? '-'}`;
};

/**
 * A PC is out of play at 0 hp once they are dead (3 death-save failures) or stable (3 successes). A PC at 0 hp who has
 * not rolled yet, or is still rolling, is still in play: the next death save can bring them back. A monster is out at 0 hp.
 */
export function isOutOfPlay(c: CombatantNode, deathSaves?: Record<string, DeathSaves>): boolean {
  if (!isDown(c)) return false;
  if (c.kind !== 'pc') return true;
  const saves = deathSaves?.[c.id];
  return Boolean(saves && (saves.dead || saves.stable));
}

/**
 * Which side is finished. The party is down when no PC is left in play (see `isOutOfPlay`); without `deathSaves` every PC
 * at 0 hp counts as out. A run cannot go on forever on this rule: death saves end in dead or stable, and `maxRounds` still applies.
 */
export function sideDown(enc: CombatEncounterState, deathSaves?: Record<string, DeathSaves>): 'party' | 'monsters' | null {
  const pcs = enc.combatants.filter((c) => c.kind === 'pc');
  const mobs = enc.combatants.filter((c) => c.kind !== 'pc');
  if (pcs.length > 0 && pcs.every((c) => (deathSaves ? isOutOfPlay(c, deathSaves) : isDown(c)))) return 'party';
  if (mobs.length > 0 && mobs.every(isDown)) return 'monsters';
  return null;
}

/**
 * Adds one record for a PC's turn, unless that PC already has one this round (a turn has exactly one outcome:
 * `turn_done`, `timeout` or `skipped_down`). Returns whether it was added.
 */
export function recordAiTurn(turns: AiTurnRecord[], record: AiTurnRecord): boolean {
  if (turns.some((t) => t.round === record.round && t.combatantId === record.combatantId)) return false;
  turns.push(record);
  return true;
}

/** What to do next. Pure: the same state gives the same step. */
export function nextAutoDmStep(state: AutoDmState): AutoDmStep {
  const { scenario: sc, encounter: enc, setup } = state;
  if (state.finished) return { type: 'finish', reason: state.finished };
  if (state.paused) return { type: 'wait', reason: 'paused' };

  if (!setup.map) return { type: 'setup', what: 'map' };
  if (!setup.monsters) return { type: 'setup', what: 'monsters' };
  if (!setup.party) {
    if (state.seats.connected < sc.seats || state.seats.shared < sc.seats) return { type: 'wait', reason: `waiting for ${sc.seats} AI seat(s): ${state.seats.connected} connected, ${state.seats.shared} shared a character` };
    return { type: 'setup', what: 'party' };
  }
  if (state.seats.claimed < sc.seats) return { type: 'wait', reason: `waiting for seats to claim a token (${state.seats.claimed}/${sc.seats})` };
  if (!setup.lights) return { type: 'setup', what: 'lights' };
  if (!setup.initiative) return { type: 'setup', what: 'initiative' };
  if (!setup.session) return { type: 'setup', what: 'session' };
  if (!setup.modes) return { type: 'setup', what: 'modes' };

  // the end
  const down = sideDown(enc, state.deathSaves);
  if (enc.round > sc.end.maxRounds) return { type: 'finish', reason: 'max_rounds' };
  if (down && enc.round > sc.end.minRounds) return { type: 'finish', reason: down === 'party' ? 'party_down' : 'monsters_down' };

  const active = enc.combatants[enc.activeTurnIndex];
  if (!active) return { type: 'finish', reason: 'no_combatants' };
  const k = turnKey(enc);
  const turn = state.turn && state.turn.key === k ? state.turn : null;

  // scripted beats of this round run before anyone acts in it (its first turn need not be index 0: the dead are passed over)
  if (!turn) {
    for (let i = 0; i < sc.beats.length; i++) {
      const sb = sc.beats[i];
      if (!sb || sb.round !== enc.round) continue;
      const id = `${sb.round}:${i}`;
      if (!state.beatsDone.includes(id)) return { type: 'beat', id, beat: sb.beat };
    }
  }

  if (active.kind === 'pc') {
    if (isDown(active)) {
      const saves = state.deathSaves[active.id];
      if (saves && (saves.dead || saves.stable)) return { type: 'advance', reason: 'down' };
      if (state.seatTokenIds.includes(active.id)) {
        // the player rolls its own death saves: this turn runs like any PC turn and the DM only reads the card
        if (!turn) return { type: 'pc_begin', combatantId: active.id };
        if (turn.done) {
          if (!turn.seatDeathSave && state.now - (turn.doneAt ?? state.now) < SEAT_CARD_GRACE_MS) return { type: 'wait', reason: `waiting for ${active.name}'s death save card` };
          return { type: 'advance', reason: 'turn_done' };
        }
        const waited = state.now - turn.startedAt;
        if (waited >= state.pcTimeoutMs) return { type: 'pc_timeout', combatantId: active.id, elapsedMs: waited };
        return { type: 'wait', reason: `waiting for ${active.name} to roll a death save and end their turn` };
      }
      if (!turn?.savedDeath) return { type: 'death_save', combatantId: active.id };
      return { type: 'advance', reason: 'down' };
    }
    if (!turn) return { type: 'pc_begin', combatantId: active.id };
    if (turn.done) return { type: 'advance', reason: 'turn_done' };
    const elapsed = state.now - turn.startedAt;
    if (elapsed >= state.pcTimeoutMs) return { type: 'pc_timeout', combatantId: active.id, elapsedMs: elapsed };
    return { type: 'wait', reason: `waiting for ${active.name} to end their turn` };
  }

  // a monster (or NPC): down or hidden monsters skip
  if (isDown(active)) return { type: 'advance', reason: 'down' };
  if (active.hidden) return { type: 'advance', reason: 'skipped' };
  if (!turn || !turn.decision) return { type: 'monster_decide', combatantId: active.id };
  const d = turn.decision;
  if ((d.kind === 'move' || d.kind === 'attack') && d.move && !turn.moved) return { type: 'monster_move', combatantId: active.id, x: d.move.x, y: d.move.y };
  if (!turn.acted && d.kind !== 'move') return { type: 'monster_act', combatantId: active.id, decision: d };
  return { type: 'advance', reason: 'done' };
}

/** Applies what happened to the state. Pure. */
export function reduceAutoDm(state: AutoDmState, outcome: AutoDmOutcome): AutoDmState {
  switch (outcome.type) {
    case 'sync':
      return { ...state, encounter: outcome.encounter, now: outcome.now, ...(outcome.seats ? { seats: outcome.seats } : {}), ...(outcome.seatTokenIds ? { seatTokenIds: outcome.seatTokenIds } : {}) };
    case 'pause':
      return { ...state, paused: outcome.paused };
    case 'setup_done':
      return { ...state, setup: { ...state.setup, [outcome.what]: true }, step: state.step + 1 };
    case 'beat_done':
      return { ...state, beatsDone: [...state.beatsDone, outcome.id], step: state.step + 1 };
    case 'finished':
      return { ...state, finished: outcome.reason, step: state.step + 1 };
    case 'decided': {
      const c = state.encounter.combatants[state.encounter.activeTurnIndex];
      const k = turnKey(state.encounter);
      return { ...state, turn: { key: k, combatantId: c?.id ?? '', startedAt: state.now, decision: outcome.decision }, step: state.step + 1 };
    }
    case 'moved':
      return state.turn ? { ...state, turn: { ...state.turn, moved: true }, step: state.step + 1 } : state;
    case 'acted':
      return state.turn ? { ...state, turn: { ...state.turn, acted: true }, step: state.step + 1 } : state;
    case 'pc_started': {
      const c = state.encounter.combatants[state.encounter.activeTurnIndex];
      return { ...state, turn: { key: turnKey(state.encounter), combatantId: c?.id ?? '', startedAt: state.now }, step: state.step + 1 };
    }
    case 'turn_done': {
      const t = state.turn;
      const active = state.encounter.combatants[state.encounter.activeTurnIndex];
      if (!active || active.id !== outcome.combatantId) return state;
      // a seat can be quicker than the next tick: the turn starts as already done
      if (!t || t.key !== turnKey(state.encounter)) return { ...state, turn: { key: turnKey(state.encounter), combatantId: active.id, startedAt: state.now, done: true, doneAt: state.now } };
      return { ...state, turn: { ...t, done: true, doneAt: state.now } };
    }
    case 'death_saved': {
      const k = turnKey(state.encounter);
      const base: TurnProgress = state.turn && state.turn.key === k ? state.turn : { key: k, combatantId: outcome.combatantId, startedAt: state.now };
      return { ...state, deathSaves: { ...state.deathSaves, [outcome.combatantId]: outcome.saves }, turn: { ...base, savedDeath: true }, step: state.step + 1 };
    }
    case 'seat_death_save': {
      const c = state.encounter.combatants.find((x) => x.id === outcome.combatantId);
      if (!c || c.kind !== 'pc') return state;
      const prev = state.deathSaves[c.id];
      if (prev && (prev.dead || prev.stable)) return state;
      const r = applyDeathSave(prev, outcome.d20);
      const k = turnKey(state.encounter);
      const active = state.encounter.combatants[state.encounter.activeTurnIndex];
      // the card belongs to this turn only when the PC is the active one; otherwise the tally still counts it
      const turn =
        active?.id === c.id
          ? { ...(state.turn && state.turn.key === k ? state.turn : { key: k, combatantId: c.id, startedAt: state.now }), seatDeathSave: { d20: outcome.d20, summary: r.text } }
          : state.turn;
      return { ...state, deathSaves: { ...state.deathSaves, [c.id]: r.saves }, turn };
    }
    case 'advanced':
      return { ...state, turn: null, step: state.step + 1 };
  }
}

/** Applies one death-save d20 to a tally (10+ success, 1 = two failures, 20 = back up at 1 hp). Pure. */
export function applyDeathSave(prev: DeathSaves | undefined, d20: number): { saves: DeathSaves; revived: boolean; text: string } {
  const cur: DeathSaves = prev ?? { successes: 0, failures: 0, stable: false, dead: false };
  if (d20 === 20) return { saves: { successes: 0, failures: 0, stable: false, dead: false }, revived: true, text: 'natural 20, back on their feet with 1 hp' };
  let { successes, failures } = cur;
  if (d20 === 1) failures += 2;
  else if (d20 >= 10) successes += 1;
  else failures += 1;
  const dead = failures >= 3;
  const stable = !dead && successes >= 3;
  const text = `${d20}: ${dead ? 'dies' : stable ? 'stabilises' : d20 >= 10 ? 'success' : 'failure'} (${successes} successes, ${failures} failures)`;
  return { saves: { successes, failures, stable, dead }, revived: false, text };
}

/** One death saving throw rolled by the Auto-DM itself (only for a PC with no connected seat). Pure. */
export function rollDeathSave(prev: DeathSaves | undefined, rng: Rng): { saves: DeathSaves; d20: number; revived: boolean; text: string } {
  const d20 = Math.min(20, Math.floor(rng() * 20) + 1);
  return { ...applyDeathSave(prev, d20), d20 };
}

// ---------------------------------------------------------------------------------------------------------------------
// Invariants

export type InvariantName =
  | 'damage_matches_card'
  | 'turn_advanced_once'
  | 'hidden_leak'
  | 'ai_turn_ended_in_time'
  | 'session_frames_recorded'
  | 'pc_acted_while_down'
  | 'attack_has_card';

export interface InvariantFailure {
  invariant: InvariantName;
  message: string;
}

export type InvariantEvent =
  /** After an attack or save resolved: what the log said was dealt to one target. */
  | { type: 'damage'; targetId: string; reportedByCard: number | null; reportedByText: number | null }
  | { type: 'advance' }
  /** Any state change: checks that nothing hidden would reach a player. */
  | { type: 'tick' }
  | { type: 'pc_turn_end'; combatantId: string; outcome: 'turn_done' | 'timeout'; elapsedMs: number; limitMs: number }
  | { type: 'session_end'; frames: number }
  | { type: 'actor_acted'; actorId: string }
  /**
   * A `target_attack` from a seat was handled. `cards` = roll cards the table's log got for it, `publicCards` = those players
   * receive; `hiddenInvolved` = the attacker or a target is hidden (then the card stays with the DM); `rejected` = the host
   * refused it on purpose (out of range, target gone) and said so.
   */
  | { type: 'attack_resolved'; attackerName: string; cards: number; publicCards: number; hiddenInvolved: boolean; rejected: boolean };

const totalHp = (c: CombatantNode | undefined): number => (c ? c.hp.current + c.hp.temp : 0);

export function checkInvariants(before: CombatEncounterState, after: CombatEncounterState, event: InvariantEvent): InvariantFailure[] {
  const out: InvariantFailure[] = [];
  switch (event.type) {
    case 'damage': {
      const b = before.combatants.find((c) => c.id === event.targetId);
      const a = after.combatants.find((c) => c.id === event.targetId);
      if (!b || !a) {
        out.push({ invariant: 'damage_matches_card', message: `target ${event.targetId} vanished while damage was applied` });
        break;
      }
      const actual = totalHp(b) - totalHp(a);
      const cap = totalHp(b);
      const reported = event.reportedByCard ?? event.reportedByText ?? 0;
      const ok = actual === Math.min(reported, cap) || (event.reportedByText !== null && actual === Math.min(event.reportedByText, cap));
      if (!ok) {
        out.push({
          invariant: 'damage_matches_card',
          message: `${b.name}: hp went down by ${actual}, the roll card says ${event.reportedByCard ?? 'nothing'} and the log line says ${event.reportedByText ?? 'nothing'}`,
        });
      }
      break;
    }
    case 'advance': {
      const n = before.combatants.length;
      if (after.combatants.length !== n || n === 0) break; // summons expiring change the list; nothing to compare
      // the next one still in the fight: dead monsters are passed over (advanceToNextTurn)
      let steps = 1;
      while (steps < n && isDefeated(before.combatants[(before.activeTurnIndex + steps) % n]!)) steps += 1;
      if (before.combatants.every(isDefeated)) steps = 1;
      const expectedIndex = (before.activeTurnIndex + steps) % n;
      const expectedRound = before.round + (before.activeTurnIndex + steps >= n ? 1 : 0);
      if (after.activeTurnIndex !== expectedIndex || after.round !== expectedRound) {
        out.push({
          invariant: 'turn_advanced_once',
          message: `turn went from round ${before.round} index ${before.activeTurnIndex} to round ${after.round} index ${after.activeTurnIndex}; expected round ${expectedRound} index ${expectedIndex}`,
        });
      }
      break;
    }
    case 'tick': {
      const hidden = after.combatants.filter((c) => c.hidden);
      if (hidden.length === 0) break;
      const seen = redactEncounterForPlayers(after);
      const leaked = hidden.filter((h) => seen.combatants.some((c) => c.id === h.id) || seen.log.some((l) => l.message.includes(h.id)));
      for (const h of leaked) out.push({ invariant: 'hidden_leak', message: `hidden combatant ${h.name} (${h.id}) is in what players are sent` });
      break;
    }
    case 'pc_turn_end': {
      if (event.outcome === 'timeout' || event.elapsedMs > event.limitMs) {
        out.push({ invariant: 'ai_turn_ended_in_time', message: `${event.combatantId} did not end their turn within ${Math.round(event.limitMs / 1000)} s (${event.outcome}, ${Math.round(event.elapsedMs / 1000)} s)` });
      }
      break;
    }
    case 'session_end': {
      if (event.frames <= 0) out.push({ invariant: 'session_frames_recorded', message: 'the session was ended but no replay frames were saved' });
      break;
    }
    case 'actor_acted': {
      const a = after.combatants.find((c) => c.id === event.actorId);
      if (a && a.kind === 'pc' && a.hp.current <= 0) out.push({ invariant: 'pc_acted_while_down', message: `${a.name} acted while at 0 hp` });
      break;
    }
    case 'attack_resolved': {
      if (event.rejected) break;
      if (event.cards === 0) out.push({ invariant: 'attack_has_card', message: `${event.attackerName}'s attack was accepted but produced no roll card` });
      else if (!event.hiddenInvolved && event.publicCards === 0) out.push({ invariant: 'attack_has_card', message: `${event.attackerName}'s attack produced a roll card, but none that players receive` });
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Report

export interface AutoDmReportFailure {
  step: number;
  invariant: string;
  message: string;
}

export interface AutoDmReport {
  scenario: string;
  seed: number;
  rounds: number;
  endReason: string;
  steps: number;
  invariantFailures: AutoDmReportFailure[];
  aiTurns: AiTurnRecord[];
  timeouts: number;
  errors: string[];
  replaySessionId: string | null;
  campaign: string;
  seats: Array<{ name: string; mode: string }>;
}

export function buildAutoDmReport(input: {
  scenario: Scenario;
  rounds: number;
  endReason: string;
  steps: number;
  failures: AutoDmReportFailure[];
  aiTurns: AiTurnRecord[];
  errors: string[];
  replaySessionId: string | null;
  campaign: string;
  seats: Array<{ name: string; mode: string }>;
}): AutoDmReport {
  return {
    scenario: input.scenario.id,
    seed: input.scenario.seed,
    rounds: input.rounds,
    endReason: input.endReason,
    steps: input.steps,
    invariantFailures: input.failures,
    aiTurns: input.aiTurns,
    timeouts: input.aiTurns.filter((t) => t.outcome === 'timeout').length,
    errors: input.errors,
    replaySessionId: input.replaySessionId,
    campaign: input.campaign,
    seats: input.seats,
  };
}

/** `#autodm=skirmish` -> `skirmish` (letters, digits and dashes only); null for any other fragment. */
export function readAutoDmFragment(hash: string): string | null {
  const m = /^#autodm=([a-z0-9-]{1,40})$/i.exec(hash.trim());
  return m?.[1] ? m[1].toLowerCase() : null;
}

/** Fills `{seat0}` placeholders in a scripted chat line. */
export function fillSeatNames(text: string, names: readonly string[]): string {
  return text.replace(/\{seat(\d)\}/g, (_m, d: string) => names[Number(d)] ?? 'friend');
}
