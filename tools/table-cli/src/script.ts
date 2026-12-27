/** Runs a MacroBar / Replay-to-Script DSL or JSON command script against a connected Live Table player seat. */
import { evaluateDiceExpression } from '../../../src/engine/dice';
import {
  parseCommandScript,
  runCommands,
  type CommandHandlers,
  type CommandRunResult,
  type CommandStepLog,
} from '../../../src/engine/command-api';
import { rollCardFromResult, rollCardText } from '../../../src/engine/game-log';
import { runCombatAction, runDismountAction, runHoldBreath, runMountAction, runSurface } from './actions';
import { buildTurnView } from './ai-prompt';
import type { TableSeat } from './seat';

const unsupported = (name: string) => () => {
  throw new Error(`"${name}" is not supported over a Live Table player seat.`);
};

/** Waits until the seat has received an encounter snapshot containing its own token. */
export function waitForSeatToken(seat: TableSeat, timeoutMs = 15_000): Promise<boolean> {
  if (seat.state.me()) return Promise.resolve(true);
  if (seat.closed) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer);
      seat.off('change', onChange);
      seat.off('lost', onLost);
      seat.off('closed', onLost);
      resolve(ok);
    };
    const onChange = () => {
      if (seat.state.me()) done(true);
    };
    const onLost = () => done(false);
    const timer = setTimeout(() => done(false), timeoutMs);
    seat.on('change', onChange);
    seat.on('lost', onLost);
    seat.on('closed', onLost);
  });
}

/** Parses and executes a command script (DSL or JSON array) using the seat's Live Table player permissions. */
export async function runScriptOnSeat(
  seat: TableSeat,
  raw: string,
  opts?: { stopOnError?: boolean; signal?: AbortSignal; onStep?: (entry: CommandStepLog) => void }
): Promise<CommandRunResult> {
  const parsed = parseCommandScript(raw);
  if (!parsed.ok) {
    return { ok: false, executed: 0, failedAt: parsed.line ? parsed.line - 1 : 0, error: parsed.error, log: [] };
  }

  const ownedTokenId = seat.state.me()?.id ?? '';
  const resolveTokenId = (ref: string | undefined): string => {
    const me = seat.state.me();
    if (!ref || ref === 'self') return me?.id ?? '';
    const lower = ref.toLowerCase();
    const match = seat.state.encounter?.combatants.find(
      (c) => c.id === ref || c.characterId === ref || c.name.toLowerCase() === lower
    );
    return match ? match.id : ref;
  };

  const requireView = () => {
    const view = buildTurnView(seat.state);
    if (!view) throw new Error('No token on the map yet.');
    return view;
  };

  const handlers: CommandHandlers = {
    resolveTokenId,
    roll: (expr, label) => {
      const sheet = seat.state.sheet();
      const result = evaluateDiceExpression(expr, 'normal', sheet.critThreshold, seat.rng);
      const card = rollCardFromResult(label, result);
      seat.roll(rollCardText(card), result.isCrit ? 'crit' : 'roll', card);
    },
    log: (message) => seat.chat(message),
    dash: () => {
      if (!runCombatAction(seat, 'dash')) throw new Error('No token on the map yet.');
    },
    disengage: () => {
      if (!runCombatAction(seat, 'disengage')) throw new Error('No token on the map yet.');
    },
    dodge: () => {
      if (!runCombatAction(seat, 'dodge')) throw new Error('No token on the map yet.');
    },
    help: () => {
      if (!runCombatAction(seat, 'help')) throw new Error('No token on the map yet.');
    },
    hide: () => {
      if (!runCombatAction(seat, 'hide')) throw new Error('No token on the map yet.');
    },
    utilize: () => {
      if (!runCombatAction(seat, 'utilize')) throw new Error('No token on the map yet.');
    },
    endTurn: () => {
      seat.chat(`*${seat.name} ends their turn.*`);
      const me = seat.state.me();
      if (me) seat.turnDone(me.id);
    },
    moveToken: (_id, x, y) => {
      if (!seat.moveToken(x, y)) throw new Error('No token on the map yet.');
    },
    mount: (_riderId, mountId) => {
      const res = runMountAction(seat, requireView(), mountId);
      if (!res.ok) throw new Error(res.error);
    },
    dismount: () => {
      runDismountAction(seat, requireView());
    },
    holdBreath: () => {
      runHoldBreath(seat, requireView());
    },
    surfaceBreath: () => {
      const res = runSurface(seat, requireView());
      if (!res.ok) throw new Error(res.error);
    },
    setElevation: unsupported('set_elevation'),
    setMountControl: unsupported('set_mount_control'),
    toggleCondition: unsupported('toggle_condition'),
    adjustHp: unsupported('adjust_hp'),
    resolveRepeatSave: unsupported('resolve_repeat_save'),
    setHouseRule: unsupported('set_house_rule'),
  };

  return runCommands(
    parsed.commands,
    handlers,
    { liveRole: 'player', ownedTokenId },
    { stopOnError: opts?.stopOnError, signal: opts?.signal, onStep: opts?.onStep }
  );
}
