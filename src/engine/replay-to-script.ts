/**
 * Pure engine module: extracts reusable command scripts (`GameCommand[]` / DSL / JSON)
 * and one-click dice macros from a recorded `Timeline` slice. Zero DOM / React / IDB.
 */
import { isValidMacroExpression, cleanMacroExpression, MACRO_LIMITS } from './character-macros';
import { COMMAND_LIMITS, type GameCommand } from './command-api';
import { eventVisibleTo, type GameLogEvent } from './game-log';
import { stateAt, type Timeline } from './replay';
import type { CombatEncounterState, CombatantNode } from '../types/combat';

export interface ExtractedDiceMacro {
  label: string;
  expr: string;
}

export interface ReplayScriptOptions {
  /** Start timestamp (inclusive). Defaults to `timeline.startAt`. */
  from?: number;
  /** End timestamp (inclusive). Defaults to `timeline.endAt`. */
  to?: number;
  /** Combatant id or name to focus on; when set, its id is rewritten to `self`. */
  actorRef?: string;
  /** When true, only keep the focused actor's actions and rewrite it to `self`. */
  actorOnly?: boolean;
  /** When true, redact hidden tokens, DM-only logs, and other tokens' HP deltas. */
  playerView?: boolean;
  /** Include dice roll events (`roll <expr> "<label>"`). Default true. */
  includeRolls?: boolean;
  /** Include chat/log lines as `log "..."`. Default false. */
  includeLogs?: boolean;
  /** Collapse consecutive moves for the same token into the final coordinate. Default true. */
  collapseMoves?: boolean;
  /** Emit capped `wait` steps for gaps >= 200 ms. Default false. */
  includeWaits?: boolean;
  /** Include `end_turn` when turn order advances. Default true. */
  includeEndTurn?: boolean;
  /** Maximum emitted commands (defaults to `COMMAND_LIMITS.maxSteps`). */
  maxSteps?: number;
}

export interface ReplayScriptResult {
  commands: GameCommand[];
  dsl: string;
  json: string;
  totalCommands: number;
  truncated: boolean;
  diceMacros: ExtractedDiceMacro[];
  skippedHidden: number;
}

function escapeQuoted(raw: string): string {
  return raw
    .replace(/\r?\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .trim();
}

function quoteIfNeeded(raw: string): string {
  const cleaned = raw.replace(/\r?\n/g, ' ').trim();
  if (!cleaned) return '""';
  if (/[\s"'#]/.test(cleaned)) return `"${escapeQuoted(cleaned)}"`;
  return cleaned;
}

/** Formats a single `GameCommand` into a DSL line accepted by `parseCommandScript`. */
export function formatCommandDsl(cmd: GameCommand): string {
  switch (cmd.type) {
    case 'roll':
      return cmd.label ? `roll ${cmd.expr} "${escapeQuoted(cmd.label)}"` : `roll ${cmd.expr}`;
    case 'log':
      return `log "${escapeQuoted(cmd.message)}"`;
    case 'dash':
    case 'disengage':
    case 'dodge':
    case 'help':
    case 'hide':
    case 'utilize':
      return cmd.tokenId ? `${cmd.type} ${quoteIfNeeded(cmd.tokenId)}` : cmd.type;
    case 'end_turn':
      return 'end_turn';
    case 'move_token':
      return `move ${quoteIfNeeded(cmd.tokenId)} ${cmd.x} ${cmd.y}`;
    case 'set_elevation':
      return `elev ${quoteIfNeeded(cmd.tokenId)} ${cmd.feet}`;
    case 'mount':
      return `mount ${quoteIfNeeded(cmd.riderId)} ${quoteIfNeeded(cmd.mountId)}`;
    case 'dismount':
      return `dismount ${quoteIfNeeded(cmd.riderId)}`;
    case 'set_mount_control':
      return `mount_control ${quoteIfNeeded(cmd.riderId)} ${cmd.control}`;
    case 'hold_breath':
      return `hold_breath ${quoteIfNeeded(cmd.tokenId)}`;
    case 'surface_breath':
      return `surface_breath ${quoteIfNeeded(cmd.tokenId)}`;
    case 'toggle_condition':
      return `condition ${quoteIfNeeded(cmd.tokenId)} "${escapeQuoted(cmd.condition)}"`;
    case 'adjust_hp':
      return `hp ${quoteIfNeeded(cmd.tokenId)} ${cmd.delta}`;
    case 'resolve_repeat_save':
      return cmd.outcome ? `repeat_save ${quoteIfNeeded(cmd.promptId)} ${cmd.outcome}` : `repeat_save ${quoteIfNeeded(cmd.promptId)}`;
    case 'set_house_rule':
      return `rule ${cmd.key} ${cmd.value}`;
    case 'wait':
      return `wait ${cmd.ms}`;
  }
}

function matchesActor(c: CombatantNode, actorRef: string | undefined): boolean {
  if (!actorRef) return false;
  const lower = actorRef.toLowerCase();
  return c.id === actorRef || c.characterId === actorRef || c.name.toLowerCase() === lower;
}

function isHiddenNameMatch(e: GameLogEvent, hiddenNames: Set<string>): boolean {
  if (hiddenNames.size === 0) return false;
  const text = e.text.toLowerCase();
  const label = (e.card?.label ?? '').toLowerCase();
  const sender = e.senderName.toLowerCase();
  for (const n of hiddenNames) {
    if (sender === n || text.includes(n) || label.includes(n)) return true;
  }
  return false;
}

/** Deduplicated list of valid plain-dice macros found in replay log roll cards. */
export function extractDiceMacros(
  events: readonly GameLogEvent[],
  opts?: { playerView?: boolean; hiddenNames?: ReadonlySet<string>; actorName?: string }
): ExtractedDiceMacro[] {
  const seen = new Set<string>();
  const out: ExtractedDiceMacro[] = [];
  const actorLower = opts?.actorName?.trim().toLowerCase();
  for (const e of events) {
    if (opts?.playerView && !eventVisibleTo(e, { isHost: false, ids: [] })) continue;
    if (opts?.hiddenNames && isHiddenNameMatch(e, opts.hiddenNames as Set<string>)) continue;
    if (actorLower && e.senderName.trim().toLowerCase() !== actorLower) continue;
    const rawExpr = e.card?.expression;
    if (!rawExpr) continue;
    const expr = cleanMacroExpression(rawExpr);
    if (!isValidMacroExpression(expr)) continue;
    const label = (e.card?.label || expr).trim().slice(0, MACRO_LIMITS.label);
    const key = `${label.toLowerCase()}|${expr}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, expr });
  }
  return out;
}

/** Finds the `[from, to]` timestamp window of the combat turn containing `t`. */
export function findTurnBounds(timeline: Timeline, t: number): { from: number; to: number } {
  if (timeline.frames.length === 0) return { from: timeline.startAt, to: timeline.endAt };
  const turnStarts: number[] = [];
  let lastTurnKey: string | null = null;
  for (const f of timeline.frames) {
    const state = stateAt(timeline, f.timestamp);
    if (!state) continue;
    const key = `${state.round}:${state.activeTurnIndex}`;
    if (key !== lastTurnKey) {
      turnStarts.push(f.timestamp);
      lastTurnKey = key;
    }
  }
  if (turnStarts.length === 0) return { from: timeline.startAt, to: timeline.endAt };
  let start = timeline.startAt;
  let end = timeline.endAt;
  for (let i = 0; i < turnStarts.length; i++) {
    const s = turnStarts[i]!;
    if (s <= t) {
      start = s;
      end = i + 1 < turnStarts.length ? Math.max(start, turnStarts[i + 1]! - 1) : timeline.endAt;
    } else {
      break;
    }
  }
  return { from: start, to: end };
}

function tokenRef(c: CombatantNode, actorRef: string | undefined): string {
  return matchesActor(c, actorRef) ? 'self' : c.id;
}

function diffSnapshots(
  prev: CombatEncounterState,
  curr: CombatEncounterState,
  opts: {
    actorRef?: string;
    actorOnly: boolean;
    playerView: boolean;
    includeEndTurn: boolean;
  }
): { commands: GameCommand[]; skippedHidden: number } {
  const commands: GameCommand[] = [];
  let skippedHidden = 0;
  const prevById = new Map(prev.combatants.map((c) => [c.id, c]));

  for (const next of curr.combatants) {
    const before = prevById.get(next.id);
    if (!before) continue;
    const isActor = matchesActor(next, opts.actorRef);
    if (opts.actorOnly && !isActor) continue;
    if (opts.playerView && (next.hidden || before.hidden) && !isActor) {
      skippedHidden++;
      continue;
    }
    const id = tokenRef(next, opts.actorRef);

    // Position
    if (
      typeof next.x === 'number' &&
      typeof next.y === 'number' &&
      (next.x !== before.x || next.y !== before.y)
    ) {
      commands.push({ type: 'move_token', tokenId: id, x: Math.round(next.x), y: Math.round(next.y) });
    }

    // Elevation
    const prevElev = before.elevationFeet ?? 0;
    const nextElev = next.elevationFeet ?? 0;
    if (nextElev !== prevElev) {
      commands.push({ type: 'set_elevation', tokenId: id, feet: Math.max(0, Math.round(nextElev)) });
    }

    // Mount state
    if (next.mountedOnId !== before.mountedOnId) {
      if (next.mountedOnId) {
        const mountNode = curr.combatants.find((c) => c.id === next.mountedOnId);
        if (!opts.playerView || !mountNode?.hidden) {
          commands.push({ type: 'mount', riderId: id, mountId: next.mountedOnId });
        }
      } else {
        commands.push({ type: 'dismount', riderId: id });
      }
    }
    if (next.mountedOnId && next.mountControl && next.mountControl !== before.mountControl) {
      commands.push({ type: 'set_mount_control', riderId: id, control: next.mountControl });
    }

    // Holding breath
    if (Boolean(next.holdingBreath) !== Boolean(before.holdingBreath)) {
      commands.push({ type: next.holdingBreath ? 'hold_breath' : 'surface_breath', tokenId: id });
    }

    // Action flags transitioning false -> true
    if (next.dashed && !before.dashed) commands.push({ type: 'dash', tokenId: id });
    if (next.disengaged && !before.disengaged) commands.push({ type: 'disengage', tokenId: id });
    if (next.dodging && !before.dodging) commands.push({ type: 'dodge', tokenId: id });
    if (next.helped && !before.helped) commands.push({ type: 'help', tokenId: id });
    if (next.hidden && !before.hidden && (!opts.playerView || isActor)) commands.push({ type: 'hide', tokenId: id });

    // Conditions added or removed
    const prevConds = new Set(before.conditions.map((c) => c.trim()).filter(Boolean));
    const nextConds = new Set(next.conditions.map((c) => c.trim()).filter(Boolean));
    for (const c of nextConds) {
      if (!prevConds.has(c)) commands.push({ type: 'toggle_condition', tokenId: id, condition: c });
    }
    for (const c of prevConds) {
      if (!nextConds.has(c)) commands.push({ type: 'toggle_condition', tokenId: id, condition: c });
    }

    // HP delta (omit other combatants' HP deltas in playerView)
    const hpDelta = next.hp.current - before.hp.current;
    if (hpDelta !== 0 && (!opts.playerView || isActor)) {
      commands.push({ type: 'adjust_hp', tokenId: id, delta: Math.round(hpDelta) });
    }
  }

  if (opts.includeEndTurn && (curr.activeTurnIndex !== prev.activeTurnIndex || curr.round !== prev.round)) {
    const prevActive = prev.combatants[prev.activeTurnIndex];
    if (!opts.actorOnly || (prevActive && matchesActor(prevActive, opts.actorRef))) {
      commands.push({ type: 'end_turn' });
    }
  }

  return { commands, skippedHidden };
}

/** Extracts a validated, portable script and dice macros from a slice of a replay timeline. */
export function extractScriptFromReplay(timeline: Timeline, opts: ReplayScriptOptions = {}): ReplayScriptResult {
  const from = opts.from ?? timeline.startAt;
  const to = opts.to ?? timeline.endAt;
  const actorRef = opts.actorRef?.trim() || undefined;
  const actorOnly = opts.actorOnly ?? false;
  const playerView = opts.playerView ?? false;
  const includeRolls = opts.includeRolls ?? true;
  const includeLogs = opts.includeLogs ?? false;
  const collapseMoves = opts.collapseMoves ?? true;
  const includeWaits = opts.includeWaits ?? false;
  const includeEndTurn = opts.includeEndTurn ?? true;
  const maxSteps = Math.max(1, Math.min(COMMAND_LIMITS.maxSteps, opts.maxSteps ?? COMMAND_LIMITS.maxSteps));

  const rawCommands: GameCommand[] = [];
  let skippedHidden = 0;
  let prevState: CombatEncounterState | null = from > timeline.startAt ? stateAt(timeline, from - 1) : null;
  let lastAt: number | null = null;
  const hiddenNames = new Set<string>();
  const sliceEvents: GameLogEvent[] = [];

  const pushWait = (at: number) => {
    if (!includeWaits || lastAt === null) return;
    const gap = at - lastAt;
    if (gap < 200) return;
    rawCommands.push({ type: 'wait', ms: Math.min(COMMAND_LIMITS.maxWaitMs, Math.round(gap)) });
  };

  for (const step of timeline.steps) {
    if (step.at < from || step.at > to) continue;

    if (step.type === 'frame') {
      const nextState = stateAt(timeline, step.at);
      if (nextState) {
        if (playerView) {
          for (const c of nextState.combatants) {
            if (c.hidden && c.name.trim() && !matchesActor(c, actorRef)) {
              hiddenNames.add(c.name.trim().toLowerCase());
            }
          }
        }
        if (prevState) {
          const { commands, skippedHidden: s } = diffSnapshots(prevState, nextState, {
            ...(actorRef ? { actorRef } : {}),
            actorOnly,
            playerView,
            includeEndTurn,
          });
          skippedHidden += s;
          if (commands.length > 0) {
            let pushedNonCollapse = false;
            for (const cmd of commands) {
              if (
                collapseMoves &&
                cmd.type === 'move_token' &&
                rawCommands.length > 0 &&
                rawCommands[rawCommands.length - 1]?.type === 'move_token' &&
                (rawCommands[rawCommands.length - 1] as Extract<GameCommand, { type: 'move_token' }>).tokenId === cmd.tokenId
              ) {
                rawCommands[rawCommands.length - 1] = cmd;
              } else {
                if (!pushedNonCollapse) {
                  pushWait(step.at);
                  pushedNonCollapse = true;
                }
                rawCommands.push(cmd);
              }
            }
            lastAt = step.at;
          }
        }
        prevState = nextState;
      }
    } else {
      const e = timeline.events[step.index];
      if (!e) continue;
      if (playerView && (!eventVisibleTo(e, { isHost: false, ids: [] }) || isHiddenNameMatch(e, hiddenNames))) {
        skippedHidden++;
        continue;
      }
      if (actorOnly && actorRef && e.senderName.trim().toLowerCase() !== actorRef.toLowerCase()) {
        // Resolve the actor's display name from prevState, or fall back to scanning timeline frames when a log arrives before the first frame
        let actorNode = prevState?.combatants.find((c) => matchesActor(c, actorRef));
        if (!actorNode) {
          for (const f of timeline.frames) {
            const st = stateAt(timeline, f.timestamp);
            const found = st?.combatants.find((c) => matchesActor(c, actorRef));
            if (found) {
              actorNode = found;
              break;
            }
          }
        }
        if (!actorNode || e.senderName.trim().toLowerCase() !== actorNode.name.trim().toLowerCase()) continue;
      }
      sliceEvents.push(e);

      if (includeRolls && e.card?.expression) {
        const expr = cleanMacroExpression(e.card.expression);
        if (isValidMacroExpression(expr)) {
          pushWait(step.at);
          rawCommands.push({
            type: 'roll',
            expr,
            ...(e.card.label?.trim() ? { label: e.card.label.trim().slice(0, MACRO_LIMITS.label) } : {}),
          });
          lastAt = step.at;
          continue;
        }
      }
      if (includeLogs && e.text.trim() && (e.kind === 'chat' || e.kind === 'system')) {
        pushWait(step.at);
        const msg = e.senderName ? `${e.senderName}: ${e.text}` : e.text;
        rawCommands.push({ type: 'log', message: msg.replace(/\r?\n/g, ' ').slice(0, 160) });
        lastAt = step.at;
      }
    }
  }

  const totalCommands = rawCommands.length;
  const truncated = totalCommands > maxSteps;
  const commands = truncated ? rawCommands.slice(0, maxSteps) : rawCommands;
  const dsl = commands.map(formatCommandDsl).join('\n');
  const json = JSON.stringify(commands, null, 2);
  const diceMacros = extractDiceMacros(sliceEvents, {
    playerView,
    ...(playerView ? { hiddenNames } : {}),
  });

  return { commands, dsl, json, totalCommands, truncated, diceMacros, skippedHidden };
}
