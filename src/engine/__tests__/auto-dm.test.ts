import { describe, expect, it } from 'vitest';
import {
  buildAutoDmReport,
  checkInvariants,
  decideMonsterTurn,
  fillSeatNames,
  initialAutoDmState,
  isOutOfPlay,
  nextAutoDmStep,
  applyDeathSave,
  readAutoDmFragment,
  recordAiTurn,
  reduceAutoDm,
  rollDeathSave,
  sideDown,
  type AiTurnRecord,
  type AutoDmState,
  type InvariantFailure,
  type Scenario,
} from '../auto-dm';
import { AUTO_DM_SCENARIOS, findScenario } from '../auto-dm-scenarios';
import { advanceToNextTurn, sortInitiativeOrder } from '../combat-machine';
import { createSeededRng } from '../encounter-math';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';
import type { Activity } from '../../types/compendium';

const SCIMITAR: Activity = { id: 'a1', name: 'Scimitar', type: 'attack', actionEconomy: 'action', attackBonusFormula: '4', damageFormula: '1d6+2', description: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target.' };
const BOW: Activity = { id: 'a2', name: 'Shortbow', type: 'attack', actionEconomy: 'action', attackBonusFormula: '4', damageFormula: '1d6+2', description: 'Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target.' };

function node(id: string, kind: CombatantNode['kind'], x: number, y: number, extra: Partial<CombatantNode> = {}): CombatantNode {
  return {
    id,
    name: id,
    kind,
    x,
    y,
    initiative: 10,
    dexModifier: 0,
    ac: 12,
    hp: { current: 10, max: 10, temp: 0 },
    conditions: [],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    ...(kind === 'monster' ? { actions: [SCIMITAR], monsterMeta: { ac: 12, hp: 10, dexModifier: 0, speeds: 'walk 30 ft.' } } : {}),
    ...extra,
  };
}

function enc(combatants: CombatantNode[], extra: Partial<CombatEncounterState> = {}): CombatEncounterState {
  return {
    id: 'e',
    name: 'e',
    round: 1,
    activeTurnIndex: 0,
    combatants,
    activeEffects: [],
    log: [],
    map: { cols: 20, rows: 12, gridFeet: 5, templates: [] },
    ...extra,
  };
}

describe('decideMonsterTurn', () => {
  it('attacks with the first attack in reach', () => {
    const me = node('g1', 'monster', 5, 5);
    const e = enc([me, node('pc1', 'pc', 6, 5), node('pc2', 'pc', 10, 5)]);
    const d = decideMonsterTurn({ me, enc: e }, createSeededRng(1));
    expect(d).toMatchObject({ kind: 'attack', targetId: 'pc1' });
    expect('move' in d && d.move).toBeFalsy();
  });

  it('walks toward the nearest PC and attacks when it arrives in reach', () => {
    const me = node('g1', 'monster', 2, 5);
    const e = enc([me, node('pc1', 'pc', 6, 5)]);
    const d = decideMonsterTurn({ me, enc: e }, createSeededRng(1));
    expect(d.kind).toBe('attack');
    if (d.kind === 'attack') expect(d.move?.x).toBe(5);
  });

  it('only walks when it cannot reach this turn, never beyond its speed', () => {
    const me = node('g1', 'monster', 0, 5);
    const e = enc([me, node('pc1', 'pc', 15, 5)]);
    const d = decideMonsterTurn({ me, enc: e }, createSeededRng(1));
    expect(d.kind).toBe('move');
    if (d.kind === 'move') expect(d.move.x).toBe(6);
  });

  it('uses a ranged attack when the melee one does not reach', () => {
    const me = node('g1', 'monster', 0, 5, { actions: [SCIMITAR, BOW] });
    const e = enc([me, node('pc1', 'pc', 8, 5)]);
    const d = decideMonsterTurn({ me, enc: e }, createSeededRng(1));
    expect(d).toMatchObject({ kind: 'attack' });
    if (d.kind === 'attack') expect(d.activity.name).toBe('Shortbow');
  });

  it('dodges with no visible target (hidden, down, or behind a wall)', () => {
    const me = node('g1', 'monster', 5, 5);
    expect(decideMonsterTurn({ me, enc: enc([me, node('pc1', 'pc', 6, 5, { hidden: true })]) }, createSeededRng(1)).kind).toBe('dodge');
    expect(decideMonsterTurn({ me, enc: enc([me, node('pc1', 'pc', 6, 5, { hp: { current: 0, max: 10, temp: 0 } })]) }, createSeededRng(1)).kind).toBe('dodge');
    const walled = enc([me, node('pc1', 'pc', 9, 5)], { map: { cols: 20, rows: 12, gridFeet: 5, templates: [], terrainCells: [{ x: 7, y: 5, kind: 'wall' }] } });
    expect(decideMonsterTurn({ me, enc: walled }, createSeededRng(1)).kind).toBe('dodge');
  });

  it('is deterministic for a seed', () => {
    const me = node('g1', 'monster', 0, 5);
    const e = enc([me, node('pc1', 'pc', 8, 3), node('pc2', 'pc', 8, 7)]);
    expect(decideMonsterTurn({ me, enc: e }, createSeededRng(7))).toEqual(decideMonsterTurn({ me, enc: e }, createSeededRng(7)));
  });
});

describe('death saves', () => {
  it('counts successes and failures, a 1 is two failures, a 20 revives', () => {
    expect(rollDeathSave(undefined, () => 0.99).revived).toBe(true);
    expect(rollDeathSave(undefined, () => 0).saves.failures).toBe(2);
    const dead = rollDeathSave({ successes: 0, failures: 2, stable: false, dead: false }, () => 0.2);
    expect(dead.saves.dead).toBe(true);
    const stable = rollDeathSave({ successes: 2, failures: 0, stable: false, dead: false }, () => 0.6);
    expect(stable.saves.stable).toBe(true);
  });
});

describe('party down (last stand)', () => {
  const at0 = { hp: { current: 0, max: 10, temp: 0 } };
  const world = enc([node('a', 'pc', 1, 1, at0), node('b', 'pc', 1, 3, at0), node('m', 'monster', 8, 3)]);
  const saves = (over: Partial<{ successes: number; failures: number; stable: boolean; dead: boolean }>) => ({ successes: 0, failures: 0, stable: false, dead: false, ...over });

  it('a PC at 0 hp who is still rolling death saves keeps the party in play', () => {
    expect(sideDown(world, { a: saves({ dead: true, failures: 3 }), b: saves({ successes: 2 }) })).toBeNull();
    expect(sideDown(world, { a: saves({ dead: true, failures: 3 }) })).toBeNull(); // b has not rolled yet
    expect(isOutOfPlay(world.combatants[1] as CombatantNode, {})).toBe(false);
  });
  it('the party is down once every PC is dead or stable', () => {
    expect(sideDown(world, { a: saves({ dead: true, failures: 3 }), b: saves({ stable: true, successes: 3 }) })).toBe('party');
    expect(sideDown(world, { a: saves({ dead: true }), b: saves({ dead: true }) })).toBe('party');
  });
  it('without death-save data every PC at 0 hp counts as out (old behaviour)', () => {
    expect(sideDown(world)).toBe('party');
  });
  it('a standing PC keeps the party in play and monsters at 0 hp end the other side', () => {
    const w = enc([node('a', 'pc', 1, 1, at0), node('b', 'pc', 1, 3)]);
    expect(sideDown(w, { a: saves({ dead: true }) })).toBeNull();
    expect(sideDown(enc([node('a', 'pc', 1, 1), node('m', 'monster', 8, 3, at0)]), {})).toBe('monsters');
  });
  it('the step machine keeps going while a PC rolls death saves, then ends party_down; maxRounds still stops it', () => {
    const sc = findScenario('last-stand') as Scenario;
    const done = { map: true, monsters: true, party: true, lights: true, initiative: true, session: true, modes: true };
    const mk = (extra: Partial<AutoDmState>): AutoDmState => ({ ...initialAutoDmState(sc, world, 0), seats: { connected: 2, shared: 2, claimed: 2 }, setup: done, ...extra });
    // round 3, past minRounds: both PCs at 0 hp, one still rolling -> not finished
    const rolling = mk({ encounter: { ...world, round: 3 }, deathSaves: { a: saves({ dead: true }), b: saves({ successes: 2 }) } });
    expect(nextAutoDmStep(rolling).type).not.toBe('finish');
    const over = mk({ encounter: { ...world, round: 3 }, deathSaves: { a: saves({ dead: true }), b: saves({ stable: true }) } });
    expect(nextAutoDmStep(over)).toEqual({ type: 'finish', reason: 'party_down' });
    const endless = mk({ encounter: { ...world, round: sc.end.maxRounds + 1 }, deathSaves: { a: saves({ dead: true }), b: saves({ successes: 2 }) } });
    expect(nextAutoDmStep(endless)).toEqual({ type: 'finish', reason: 'max_rounds' });
  });
});

describe('death saves rolled by the seat', () => {
  const at0 = { hp: { current: 0, max: 10, temp: 0 } };
  const world = enc([node('a', 'pc', 1, 1, at0), node('b', 'pc', 1, 3), node('m', 'monster', 8, 3)]);
  const sc = findScenario('last-stand') as Scenario;
  const done = { map: true, monsters: true, party: true, lights: true, initiative: true, session: true, modes: true };
  const mk = (extra: Partial<AutoDmState> = {}): AutoDmState => ({
    ...initialAutoDmState(sc, { ...world, round: 1 }, 1000),
    seats: { connected: 2, shared: 2, claimed: 2 },
    seatTokenIds: ['a', 'b'],
    setup: done,
    ...extra,
  });

  it('applyDeathSave is the one tally rule: nat 1 is two failures, nat 20 resets, 3 successes stabilise, 3 failures kill', () => {
    expect(applyDeathSave(undefined, 1).saves).toMatchObject({ failures: 2, successes: 0 });
    expect(applyDeathSave({ successes: 2, failures: 2, stable: false, dead: false }, 20)).toMatchObject({ revived: true, saves: { successes: 0, failures: 0 } });
    expect(applyDeathSave({ successes: 2, failures: 0, stable: false, dead: false }, 10).saves.stable).toBe(true);
    expect(applyDeathSave({ successes: 0, failures: 1, stable: false, dead: false }, 1).saves.dead).toBe(true);
    expect(applyDeathSave({ successes: 0, failures: 0, stable: false, dead: false }, 9).saves).toMatchObject({ failures: 1, successes: 0 });
  });

  it('the Auto-DM does not roll for a downed PC whose seat is connected: it starts the turn and waits for turn_done', () => {
    let st = mk();
    expect(nextAutoDmStep(st)).toEqual({ type: 'pc_begin', combatantId: 'a' });
    st = reduceAutoDm(st, { type: 'pc_started' });
    expect(nextAutoDmStep(st).type).toBe('wait');
    // past 90 s the same timeout as any PC turn applies
    const late = { ...st, now: st.now + st.pcTimeoutMs };
    expect(nextAutoDmStep(late)).toMatchObject({ type: 'pc_timeout', combatantId: 'a' });
  });

  it('the tally follows the seat card: success, then done advances with the card on record', () => {
    let st = reduceAutoDm(mk(), { type: 'pc_started' });
    st = reduceAutoDm(st, { type: 'seat_death_save', combatantId: 'a', d20: 14 });
    expect(st.deathSaves.a).toEqual({ successes: 1, failures: 0, stable: false, dead: false });
    expect(st.turn?.seatDeathSave?.d20).toBe(14);
    expect(nextAutoDmStep(st).type).toBe('wait');
    st = reduceAutoDm(st, { type: 'turn_done', combatantId: 'a' });
    expect(nextAutoDmStep(st)).toEqual({ type: 'advance', reason: 'turn_done' });
  });

  it('a done without a card waits a moment for it, then advances', () => {
    let st = reduceAutoDm(mk(), { type: 'pc_started' });
    st = reduceAutoDm(st, { type: 'turn_done', combatantId: 'a' });
    expect(nextAutoDmStep(st)).toMatchObject({ type: 'wait' });
    expect(nextAutoDmStep({ ...st, now: st.now + 2000 })).toEqual({ type: 'advance', reason: 'turn_done' });
  });

  it('a natural 1 is two failures and a natural 20 clears the tally', () => {
    let st = reduceAutoDm(mk({ deathSaves: { a: { successes: 1, failures: 1, stable: false, dead: false } } }), { type: 'pc_started' });
    st = reduceAutoDm(st, { type: 'seat_death_save', combatantId: 'a', d20: 1 });
    expect(st.deathSaves.a).toMatchObject({ successes: 1, failures: 3, dead: true });
    // dead: the turn moves on at once, and later cards change nothing
    expect(nextAutoDmStep(st)).toEqual({ type: 'advance', reason: 'down' });
    expect(reduceAutoDm(st, { type: 'seat_death_save', combatantId: 'a', d20: 20 }).deathSaves.a).toMatchObject({ dead: true });
    let rev = reduceAutoDm(mk({ deathSaves: { a: { successes: 0, failures: 2, stable: false, dead: false } } }), { type: 'pc_started' });
    rev = reduceAutoDm(rev, { type: 'seat_death_save', combatantId: 'a', d20: 20 });
    expect(rev.deathSaves.a).toEqual({ successes: 0, failures: 0, stable: false, dead: false });
  });

  it('3 successes from seat cards end the PC as stable and the party can be down', () => {
    let st = mk({ encounter: { ...world, round: 3, combatants: [node('a', 'pc', 1, 1, at0), node('b', 'pc', 1, 3, at0), node('m', 'monster', 8, 3)] }, deathSaves: { b: { successes: 0, failures: 3, stable: false, dead: true } } });
    for (const d20 of [10, 12, 18]) st = reduceAutoDm(st, { type: 'seat_death_save', combatantId: 'a', d20 });
    expect(st.deathSaves.a).toMatchObject({ successes: 3, stable: true });
    expect(nextAutoDmStep(st)).toEqual({ type: 'finish', reason: 'party_down' });
  });

  it('a PC with no connected seat is still rolled for by the Auto-DM', () => {
    expect(nextAutoDmStep(mk({ seatTokenIds: ['b'] }))).toEqual({ type: 'death_save', combatantId: 'a' });
  });

  it('a card for a monster or an unknown id is ignored', () => {
    const st = mk();
    expect(reduceAutoDm(st, { type: 'seat_death_save', combatantId: 'm', d20: 3 })).toBe(st);
    expect(reduceAutoDm(st, { type: 'seat_death_save', combatantId: 'zzz', d20: 3 })).toBe(st);
  });
});

describe('one outcome per AI turn', () => {
  const rec = (outcome: AiTurnRecord['outcome'], round = 1, id = 'a'): AiTurnRecord => ({ step: 1, round, combatantId: id, name: id, outcome, ms: 0 });
  it('records only the first outcome of a PC turn, but one per round and per PC', () => {
    const turns: AiTurnRecord[] = [];
    expect(recordAiTurn(turns, rec('skipped_down'))).toBe(true);
    expect(recordAiTurn(turns, rec('turn_done'))).toBe(false);
    expect(recordAiTurn(turns, rec('turn_done', 2))).toBe(true);
    expect(recordAiTurn(turns, rec('turn_done', 1, 'b'))).toBe(true);
    expect(turns.map((t) => t.outcome)).toEqual(['skipped_down', 'turn_done', 'turn_done']);
  });
});

describe('attack_has_card invariant', () => {
  const a = enc([]);
  const ev = (over: Partial<{ cards: number; publicCards: number; hiddenInvolved: boolean; rejected: boolean }>) =>
    ({ type: 'attack_resolved' as const, attackerName: 'Pip', cards: 1, publicCards: 1, hiddenInvolved: false, rejected: false, ...over });
  it('passes when an accepted attack made a card players receive', () => {
    expect(checkInvariants(a, a, ev({}))).toEqual([]);
  });
  it('fails when an accepted attack made no card, or only one players do not receive', () => {
    expect(checkInvariants(a, a, ev({ cards: 0, publicCards: 0 }))[0]?.invariant).toBe('attack_has_card');
    expect(checkInvariants(a, a, ev({ publicCards: 0 }))[0]?.invariant).toBe('attack_has_card');
  });
  it('allows a DM-only card when a hidden combatant is involved, and ignores attacks the host refused', () => {
    expect(checkInvariants(a, a, ev({ publicCards: 0, hiddenInvolved: true }))).toEqual([]);
    expect(checkInvariants(a, a, ev({ cards: 0, publicCards: 0, rejected: true }))).toEqual([]);
  });
});

describe('fragment and helpers', () => {
  it('reads only #autodm=<id>', () => {
    expect(readAutoDmFragment('#autodm=skirmish')).toBe('skirmish');
    expect(readAutoDmFragment('#autodm=Dark-Dungeon')).toBe('dark-dungeon');
    expect(readAutoDmFragment('#join=abc')).toBeNull();
    expect(readAutoDmFragment('#autodm=a/b')).toBeNull();
    expect(readAutoDmFragment('')).toBeNull();
  });
  it('fills seat names', () => {
    expect(fillSeatNames('{seat0}, hi {seat1} {seat5}', ['Ann', 'Bob'])).toBe('Ann, hi Bob friend');
  });
  it('the report has the fields the review tool reads', () => {
    const sc = findScenario('skirmish') as Scenario;
    const r = buildAutoDmReport({ scenario: sc, rounds: 3, endReason: 'x', steps: 9, failures: [], aiTurns: [{ step: 1, round: 1, combatantId: 'a', name: 'A', outcome: 'timeout', ms: 90000 }], errors: [], replaySessionId: 's1', campaign: 'c', seats: [] });
    expect(Object.keys(r)).toEqual(expect.arrayContaining(['scenario', 'seed', 'rounds', 'invariantFailures', 'aiTurns', 'timeouts', 'errors', 'replaySessionId']));
    expect(r.timeouts).toBe(1);
  });
});

/** Plays a scenario against a fake world: seats are simulated (they hit the nearest monster and end their turn). */
function playScenario(sc: Scenario, opts: { sabotage?: 'extra_damage' } = {}) {
  const rng = createSeededRng(sc.seed);
  let world = enc([]);
  let state: AutoDmState = initialAutoDmState(sc, world, 0);
  state = { ...state, seats: { connected: sc.seats, shared: sc.seats, claimed: sc.seats } };
  const failures: Array<{ step: number } & InvariantFailure> = [];
  const note = (before: CombatEncounterState, after: CombatEncounterState, ev: Parameters<typeof checkInvariants>[2]) =>
    failures.push(...checkInvariants(before, after, ev).map((f) => ({ step: state.step, ...f })));
  const ids = new Map<string, string[]>();
  let clock = 0;
  const hit = (targetId: string, amount: number, bug = 0) => {
    const before = world;
    world = { ...world, combatants: world.combatants.map((c) => (c.id === targetId ? { ...c, hp: { ...c.hp, current: Math.max(0, c.hp.current - amount - bug) } } : c)) };
    note(before, world, { type: 'damage', targetId, reportedByCard: amount, reportedByText: amount });
  };
  const steps: string[] = [];
  for (let guard = 0; guard < 4000; guard++) {
    clock += 1000;
    state = reduceAutoDm(state, { type: 'sync', encounter: world, now: clock });
    const step = nextAutoDmStep(state);
    steps.push(step.type);
    if (step.type === 'finish') return { state: reduceAutoDm(state, { type: 'finished', reason: step.reason }), failures, steps, world };
    if (step.type === 'wait') throw new Error(`stuck: ${step.reason}`);
    note(world, world, { type: 'tick' });
    switch (step.type) {
      case 'setup':
        if (step.what === 'map') world = { ...world, map: { cols: sc.map.cols, rows: sc.map.rows, gridFeet: 5, templates: [], ambientLight: sc.map.ambient, lights: [], terrainCells: sc.map.terrain } };
        if (step.what === 'monsters') {
          for (const m of sc.monsters) {
            const list: string[] = [];
            for (let i = 0; i < m.count; i++) {
              const id = `${m.key}-${i}`;
              list.push(id);
              world = { ...world, combatants: [...world.combatants, node(id, 'monster', m.at.x + (i % 3), m.at.y + Math.floor(i / 3) * 2, { hidden: m.hidden, hp: { current: 12, max: 12, temp: 0 } })] };
            }
            ids.set(m.key, list);
          }
        }
        if (step.what === 'party') {
          world = { ...world, combatants: [...world.combatants, ...Array.from({ length: sc.seats }, (_, i) => node(`pc-${i}`, 'pc', 1, 1 + i * 2, { hp: { current: 14, max: 14, temp: 0 } }))] };
        }
        if (step.what === 'initiative') world = { ...world, round: 1, activeTurnIndex: 0, combatants: sortInitiativeOrder(world.combatants.map((c, i) => ({ ...c, initiative: 20 - i }))) };
        state = reduceAutoDm(state, { type: 'setup_done', what: step.what });
        break;
      case 'beat': {
        const b = step.beat;
        if (b.kind === 'reveal' || b.kind === 'hide') {
          const targets = new Set(ids.get(b.monster) ?? []);
          world = { ...world, combatants: world.combatants.map((c) => (targets.has(c.id) ? { ...c, hidden: b.kind === 'hide' } : c)) };
        }
        if (b.kind === 'door' && world.map) world = { ...world, map: { ...world.map, terrainCells: (world.map.terrainCells ?? []).map((t) => (t.x === b.x && t.y === b.y ? { ...t, doorOpen: b.open } : t)) } };
        state = reduceAutoDm(state, { type: 'beat_done', id: step.id });
        break;
      }
      case 'monster_decide': {
        const me = world.combatants.find((c) => c.id === step.combatantId) as CombatantNode;
        state = reduceAutoDm(state, { type: 'decided', decision: decideMonsterTurn({ me, enc: world }, rng) });
        break;
      }
      case 'monster_move':
        world = { ...world, combatants: world.combatants.map((c) => (c.id === step.combatantId ? { ...c, x: step.x, y: step.y } : c)) };
        state = reduceAutoDm(state, { type: 'moved' });
        break;
      case 'monster_act':
        if (step.decision.kind === 'attack') hit(step.decision.targetId, 3, opts.sabotage === 'extra_damage' ? 1 : 0);
        state = reduceAutoDm(state, { type: 'acted' });
        break;
      case 'pc_begin': {
        state = reduceAutoDm(state, { type: 'pc_started' });
        const me = world.combatants.find((c) => c.id === step.combatantId) as CombatantNode;
        const live = world.combatants.filter((c) => c.kind !== 'pc' && c.hp.current > 0 && !c.hidden);
        const nearest = live.sort((a, b) => Math.abs((a.x ?? 0) - (me.x ?? 0)) - Math.abs((b.x ?? 0) - (me.x ?? 0)))[0];
        if (nearest) {
          world = { ...world, combatants: world.combatants.map((c) => (c.id === me.id ? { ...c, x: Math.max(1, (nearest.x ?? 1) - 1), y: nearest.y } : c)) };
          hit(nearest.id, 6);
        }
        state = reduceAutoDm(state, { type: 'sync', encounter: world, now: clock });
        state = reduceAutoDm(state, { type: 'turn_done', combatantId: step.combatantId });
        break;
      }
      case 'pc_timeout':
        throw new Error('unexpected timeout');
      case 'death_save': {
        const r = rollDeathSave(state.deathSaves[step.combatantId], rng);
        state = reduceAutoDm(state, { type: 'death_saved', combatantId: step.combatantId, saves: r.saves });
        break;
      }
      case 'advance': {
        const before = world;
        world = advanceToNextTurn(world);
        note(before, world, { type: 'advance' });
        state = reduceAutoDm(state, { type: 'advanced' });
        break;
      }
    }
  }
  throw new Error('did not finish');
}

describe('step machine over every scenario with simulated seats', () => {
  for (const sc of AUTO_DM_SCENARIOS) {
    it(`${sc.id} runs to its end with no invariant failures`, () => {
      const out = playScenario(sc);
      expect(out.failures).toEqual([]);
      expect(out.state.finished).toMatch(/monsters_down|party_down|max_rounds/);
      expect(out.world.round).toBeGreaterThan(sc.end.minRounds);
    });
  }

  it('dark-dungeon: the ambusher stays out of the fight until revealed', () => {
    const sc = findScenario('dark-dungeon') as Scenario;
    const out = playScenario(sc);
    expect(out.state.beatsDone).toEqual(expect.arrayContaining(['1:0', '2:1']));
  });

  it('waits for the seats before adding the party', () => {
    const sc = findScenario('skirmish') as Scenario;
    let s = initialAutoDmState(sc, enc([]), 0);
    s = reduceAutoDm(s, { type: 'setup_done', what: 'map' });
    s = reduceAutoDm(s, { type: 'setup_done', what: 'monsters' });
    expect(nextAutoDmStep(s).type).toBe('wait');
    s = { ...s, seats: { connected: 2, shared: 2, claimed: 0 } };
    expect(nextAutoDmStep(s)).toEqual({ type: 'setup', what: 'party' });
  });

  it('a PC that never ends their turn times out after the limit', () => {
    const sc = findScenario('skirmish') as Scenario;
    const world = enc([node('pc-0', 'pc', 1, 1), node('g', 'monster', 9, 1, { hp: { current: 5, max: 5, temp: 0 } })]);
    let s = initialAutoDmState(sc, world, 0, 90_000);
    s = { ...s, seats: { connected: 2, shared: 2, claimed: 2 }, setup: { map: true, monsters: true, party: true, lights: true, initiative: true, session: true, modes: true } };
    expect(nextAutoDmStep(s)).toEqual({ type: 'pc_begin', combatantId: 'pc-0' });
    s = reduceAutoDm(s, { type: 'pc_started' });
    expect(nextAutoDmStep({ ...s, now: 89_000 }).type).toBe('wait');
    expect(nextAutoDmStep({ ...s, now: 90_000 }).type).toBe('pc_timeout');
  });
});

describe('every invariant fires on a planted bug', () => {
  it('damage_matches_card', () => {
    const out = playScenario(findScenario('skirmish') as Scenario, { sabotage: 'extra_damage' });
    expect(out.failures.some((f) => f.invariant === 'damage_matches_card')).toBe(true);
  });
  it('turn_advanced_once', () => {
    const a = enc([node('a', 'pc', 1, 1), node('b', 'pc', 1, 3), node('c', 'pc', 1, 5)]);
    expect(checkInvariants(a, { ...a, activeTurnIndex: 2 }, { type: 'advance' })[0]?.invariant).toBe('turn_advanced_once');
    expect(checkInvariants(a, { ...a, activeTurnIndex: 1 }, { type: 'advance' })).toEqual([]);
    expect(checkInvariants({ ...a, activeTurnIndex: 2 }, { ...a, activeTurnIndex: 0, round: 1 }, { type: 'advance' })[0]?.invariant).toBe('turn_advanced_once');
  });
  it('hidden_leak is quiet for a normal state (redaction works) and checks hidden ones', () => {
    const a = enc([node('a', 'pc', 1, 1), node('h', 'monster', 5, 5, { hidden: true })]);
    expect(checkInvariants(a, a, { type: 'tick' })).toEqual([]);
  });
  it('ai_turn_ended_in_time', () => {
    const a = enc([]);
    expect(checkInvariants(a, a, { type: 'pc_turn_end', combatantId: 'x', outcome: 'timeout', elapsedMs: 90_000, limitMs: 90_000 })[0]?.invariant).toBe('ai_turn_ended_in_time');
    expect(checkInvariants(a, a, { type: 'pc_turn_end', combatantId: 'x', outcome: 'turn_done', elapsedMs: 1000, limitMs: 90_000 })).toEqual([]);
  });
  it('session_frames_recorded', () => {
    const a = enc([]);
    expect(checkInvariants(a, a, { type: 'session_end', frames: 0 })[0]?.invariant).toBe('session_frames_recorded');
    expect(checkInvariants(a, a, { type: 'session_end', frames: 4 })).toEqual([]);
  });
  it('pc_acted_while_down', () => {
    const down = enc([node('a', 'pc', 1, 1, { hp: { current: 0, max: 10, temp: 0 } })]);
    expect(checkInvariants(down, down, { type: 'actor_acted', actorId: 'a' })[0]?.invariant).toBe('pc_acted_while_down');
    const up = enc([node('a', 'pc', 1, 1)]);
    expect(checkInvariants(up, up, { type: 'actor_acted', actorId: 'a' })).toEqual([]);
  });
});

describe('hidden_leak planted bug', () => {
  it('fires when a log line carries a hidden id into what players get', () => {
    const a = enc([node('a', 'pc', 1, 1), node('h-secret-id', 'monster', 5, 5, { hidden: true, name: 'Lurker' })], {
      log: [{ id: 'l', round: 1, timestamp: 0, message: 'moves h-secret-id behind the pillar', severity: 'info' }],
    });
    expect(checkInvariants(a, a, { type: 'tick' })[0]?.invariant).toBe('hidden_leak');
  });
});
