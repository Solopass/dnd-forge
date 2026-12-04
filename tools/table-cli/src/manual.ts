/**
 * Manual / agent mode: a JSON-lines interface on stdin/stdout so a person, Claude or a script can play a seat.
 * One command per input line, either JSON (`{"cmd":"move","x":3,"y":4}`) or plain words (`move 3 4`).
 * Every command answers with a `{"event":"result",...}` line; table events stream as their own lines.
 */
import { executeDecision, rollCheck } from './actions';
import { buildTurnView, checkDecision, describeOptions, makeError, visibleOthers, type DecisionError, type TurnDecision } from './ai-prompt';
import { clampMove, hasPosition } from './movement';
import type { LiveTableMessage } from '../../../src/engine/live-sync';
import type { TableSeat } from './seat';
import { healthWord } from './table-state';

export type Json = Record<string, unknown>;

/** What the seat knows right now, for the `state` command. */
export function describeState(seat: TableSeat): Json {
  const st = seat.state;
  const enc = st.encounter;
  const me = st.me();
  const view = buildTurnView(st);
  const active = enc?.combatants[enc.activeTurnIndex];
  return {
    event: 'state',
    seat: seat.label,
    connected: seat.connected,
    mode: seat.mode,
    character: me
      ? { name: me.name, hp: me.hp, ac: me.ac, speedFeet: me.speedFeet ?? st.sheet().speed.final, conditions: me.conditions, x: me.x ?? null, y: me.y ?? null, tokenId: me.id }
      : { name: st.character.name, tokenId: null, note: 'no token yet: the DM has not added this character to the fight' },
    round: enc?.round ?? null,
    activeTurn: active ? { id: active.id, name: active.name } : null,
    myTurn: st.myTurnKey() !== null,
    map: enc?.map ? { cols: enc.map.cols, rows: enc.map.rows, gridFeet: enc.map.gridFeet } : null,
    actions: (view?.activities ?? []).map((a) => ({ id: a.id, name: a.name, type: a.type, attackBonus: a.computedAttackBonus, saveDc: a.computedSaveDc, damage: a.computedDamage })),
    combatants: view
      ? visibleOthers(view, 30).map(({ node, feet }) => ({ id: node.id, name: node.name, kind: node.kind, x: node.x ?? null, y: node.y ?? null, distanceFeet: feet, health: healthWord(node) }))
      : [],
  };
}

function words(line: string): Json {
  const w = line.trim().split(/\s+/);
  const cmd = (w.shift() ?? '').toLowerCase();
  if (cmd === 'move') return { cmd, x: Number(w[0]), y: Number(w[1]) };
  if (cmd === 'act') return { cmd, activityId: w[0], ...(w[1] ? { target: w[1] } : {}) };
  if (cmd === 'check') return w[0]?.toLowerCase() === 'save' ? { cmd, kind: 'save', what: w[1] } : { cmd, what: w[0] };
  if (cmd === 'say') return { cmd, text: w.join(' ') };
  return { cmd };
}

export async function handleCommand(seat: TableSeat, raw: Json): Promise<Json> {
  const cmd = String(raw['cmd'] ?? '');
  const ok = (extra: Json = {}): Json => ({ event: 'result', cmd, ok: true, ...extra });
  const fail = (error: string): Json => ({ event: 'result', cmd, ok: false, error });
  /** The typed rejection: `error` stays the message, with `code`, `hint` and `options` beside it. */
  const reject = (e: DecisionError): Json => ({ event: 'result', cmd, ok: false, error: e.message, code: e.code, hint: e.hint, options: e.options });
  const view = buildTurnView(seat.state);
  switch (cmd) {
    case 'state':
      return describeState(seat);
    case 'log':
      return { event: 'log', lines: seat.state.log.slice(-30) };
    case 'move': {
      const x = Number(raw['x']);
      const y = Number(raw['y']);
      if (!Number.isInteger(x) || !Number.isInteger(y)) return fail('move needs integer x and y');
      if (!view || !hasPosition(view.me)) return fail('no token on the map yet');
      const r = clampMove(view.me, { x, y }, view.enc, view.speedFeet);
      if (!r.to) return fail('cannot get any closer: out of speed, blocked, or already there');
      if (r.clamped) return fail(`cannot reach ${x},${y}; the nearest cell you can reach is ${r.to.x},${r.to.y} (say move ${r.to.x} ${r.to.y} to go there)`);
      seat.moveToken(r.to.x, r.to.y);
      return ok({ to: r.to });
    }
    case 'act': {
      if (!view) return fail('no token on the map yet');
      const target = typeof raw['target'] === 'string' ? raw['target'] : undefined;
      // an area spell may name several: {"cmd":"act","activityId":"..","targets":["a","b"]}
      const list = Array.isArray(raw['targets']) ? raw['targets'].filter((t): t is string => typeof t === 'string') : [];
      const ids = [...new Set([...(target ? [target] : []), ...list])];
      const decision: TurnDecision = { action: { type: 'activity', activityId: String(raw['activityId'] ?? ''), ...(ids[0] ? { targetId: ids[0] } : {}), ...(ids.length > 1 ? { targetIds: ids } : {}) } };
      const enc = view.enc;
      const active = enc.combatants[enc.activeTurnIndex];
      if (active && active.id !== view.me.id) {
        const at = { x: view.me.x ?? 0, y: view.me.y ?? 0 };
        return reject(makeError('not_your_turn', `It is ${active.name}'s turn, not yours.`, 'Wait for your_turn.', describeOptions(view, at)));
      }
      const checked = checkDecision(view, decision);
      if (!checked.ok) return reject(checked.error);
      await executeDecision(seat, view, checked.decision);
      return ok(checked.decision.warnings.length > 0 ? { warnings: checked.decision.warnings } : {});
    }
    case 'check': {
      const what = String(raw['what'] ?? '');
      const kind = raw['kind'] === 'save' ? 'save' : 'check';
      const total = rollCheck(seat, kind, what, `${what} ${kind}`);
      return total === null ? fail(`"${what}" is not a skill or ability`) : ok({ total });
    }
    case 'say': {
      const text = String(raw['text'] ?? '').trim();
      if (!text) return fail('say needs text');
      seat.chat(text);
      return ok();
    }
    case 'end': {
      // tells the table, and the DM with turn_done (the host only takes it from the seat whose token is the active one)
      seat.chat(`*${seat.name} ends their turn.*`);
      const me = seat.state.me();
      if (me) seat.turnDone(me.id);
      return ok();
    }
    default:
      return fail(`unknown command "${cmd}" (state, log, move, act, check, say, end)`);
  }
}

/** Streams table events as JSON lines and answers commands read from `lines`. Resolves when input ends or the seat is lost. */
export async function runManual(seat: TableSeat, lines: AsyncIterable<string>, write: (obj: Json) => void): Promise<void> {
  let lastTurn: string | null = null;
  seat.on('change', () => {
    const key = seat.state.myTurnKey();
    if (key && key !== lastTurn) write({ event: 'your_turn', round: seat.state.encounter?.round ?? null });
    lastTurn = key;
  });
  seat.on('roll_request', (r: Extract<LiveTableMessage, { type: 'roll_request' }>) =>
    write({ event: 'roll_request', id: r.id, label: r.label, kind: r.kind, what: r.abilityOrSkill, dc: r.dc ?? null })
  );
  seat.on('chat', (m: Extract<LiveTableMessage, { type: 'chat' }>) => write({ event: 'chat', from: m.senderName, text: m.text }));
  seat.on('decision', (d: Json) => write({ event: 'decision', ...d }));
  seat.on('notice', (n: Json) => write({ event: 'notice', ...n }));
  seat.on('mode', (mode: string) => write({ event: 'mode', mode }));
  seat.on('connected', () => write({ event: 'connected', seat: seat.label }));
  const lost = new Promise<void>((resolve) => seat.on('lost', (reason: string) => {
    write({ event: 'lost', reason });
    resolve();
  }));
  const input = (async () => {
    for await (const line of lines) {
      const text = line.trim();
      if (!text) continue;
      let cmd: Json;
      try {
        cmd = text.startsWith('{') ? (JSON.parse(text) as Json) : words(text);
      } catch {
        write({ event: 'result', ok: false, error: 'not valid JSON' });
        continue;
      }
      write(await handleCommand(seat, cmd));
    }
  })();
  await Promise.race([lost, input]);
}
