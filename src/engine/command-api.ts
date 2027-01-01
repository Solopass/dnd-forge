/** Pure, zero-DOM command script parser, validator, permission guard, and runner for in-browser macros. */
import { RULE_DEFINITIONS, type HouseRulesConfig } from './ruleset-config';

export const COMMAND_LIMITS = {
  maxSteps: 50,
  maxWaitMs: 5000,
  maxScriptChars: 12_000,
} as const;

export type GameCommand =
  | { type: 'roll'; expr: string; label?: string }
  | { type: 'log'; message: string; severity?: 'info' | 'warn' | 'crit' | 'fumble' }
  | { type: 'dash'; tokenId?: string }
  | { type: 'disengage'; tokenId?: string }
  | { type: 'dodge'; tokenId?: string }
  | { type: 'help'; tokenId?: string }
  | { type: 'hide'; tokenId?: string }
  | { type: 'utilize'; tokenId?: string }
  | { type: 'end_turn' }
  | { type: 'move_token'; tokenId: string; x: number; y: number }
  | { type: 'set_elevation'; tokenId: string; feet: number }
  | { type: 'mount'; riderId: string; mountId: string }
  | { type: 'dismount'; riderId: string }
  | { type: 'set_mount_control'; riderId: string; control: 'controlled' | 'independent' }
  | { type: 'hold_breath'; tokenId: string }
  | { type: 'surface_breath'; tokenId: string }
  | { type: 'toggle_condition'; tokenId: string; condition: string }
  | { type: 'adjust_hp'; tokenId: string; delta: number }
  | { type: 'resolve_repeat_save'; promptId: string; outcome?: 'roll' | 'pass' | 'fail' }
  | { type: 'set_house_rule'; key: keyof HouseRulesConfig; value: string }
  | { type: 'wait'; ms: number };

export interface CommandExample {
  name: string;
  script: string;
}

export const COMMAND_EXAMPLES: readonly CommandExample[] = [
  {
    name: 'Hold breath & Dodge',
    script: ['hold_breath self', 'dodge self', 'log "Bracing for the gas cloud"'].join('\n'),
  },
  {
    name: 'Stealth check & Hide',
    script: ['hide self', 'roll 1d20+5 "Stealth"'].join('\n'),
  },
  {
    name: 'Mount Dash',
    script: ['dash self', 'log "Taking the Dash action"'].join('\n'),
  },
];

export type ParseCommandResult =
  | { ok: true; commands: GameCommand[] }
  | { ok: false; error: string; line?: number };

export interface CommandContext {
  liveRole: 'none' | 'host' | 'player';
  ownedTokenId: string;
}

export interface CommandStepLog {
  index: number;
  type: GameCommand['type'];
  ok: boolean;
  message: string;
}

export interface CommandRunResult {
  ok: boolean;
  executed: number;
  aborted?: boolean;
  failedAt?: number;
  error?: string;
  log: CommandStepLog[];
}

export interface CommandHandlers {
  resolveTokenId: (ref: string | undefined) => string;
  roll: (expr: string, label: string) => void;
  log: (message: string, severity: 'info' | 'warn' | 'crit' | 'fumble') => void;
  dash: (tokenId: string) => void;
  disengage: (tokenId: string) => void;
  dodge: (tokenId: string) => void;
  help: (tokenId: string) => void;
  hide: (tokenId: string) => void;
  utilize: (tokenId: string) => void;
  endTurn: () => void;
  moveToken: (tokenId: string, x: number, y: number) => void;
  setElevation: (tokenId: string, feet: number) => void;
  mount: (riderId: string, mountId: string) => void;
  dismount: (riderId: string) => void;
  setMountControl: (riderId: string, control: 'controlled' | 'independent') => void;
  holdBreath: (tokenId: string) => void;
  surfaceBreath: (tokenId: string) => void;
  toggleCondition: (tokenId: string, condition: string) => void;
  adjustHp: (tokenId: string, delta: number) => void;
  resolveRepeatSave: (promptId: string, outcome: 'roll' | 'pass' | 'fail') => void;
  setHouseRule: (key: keyof HouseRulesConfig, value: string) => void;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const HOUSE_RULE_KEYS = new Map<string, readonly string[]>(
  RULE_DEFINITIONS.map((r) => [r.key, r.options.map((o) => String(o.value))])
);

function tokenizeLine(line: string): string[] | null {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let hasToken = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote) {
      if (ch === '\\' && i + 1 < line.length) {
        cur += line[++i]!;
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        out.push(cur);
        cur = '';
        hasToken = false;
      }
      continue;
    }
    cur += ch;
    hasToken = true;
  }
  if (quote) return null;
  if (hasToken) out.push(cur);
  return out;
}

function parseIntArg(raw: string | undefined, name: string, line: number): { ok: true; value: number } | { ok: false; error: string; line: number } {
  if (raw === undefined || !/^-?\d+$/.test(raw)) {
    return { ok: false, error: `Line ${line}: "${name}" must be an integer.`, line };
  }
  return { ok: true, value: Number.parseInt(raw, 10) };
}

function validateCommandObject(raw: unknown, line?: number): { ok: true; command: GameCommand } | { ok: false; error: string; line?: number } {
  const prefix = line ? `Line ${line}: ` : '';
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: `${prefix}Command must be an object.`, line };
  }
  const o = raw as Record<string, unknown>;
  const type = typeof o.type === 'string' ? o.type : '';
  switch (type) {
    case 'roll':
      if (typeof o.expr !== 'string' || !o.expr.trim()) {
        return { ok: false, error: `${prefix}"roll" requires a non-empty "expr".`, line };
      }
      return {
        ok: true,
        command: {
          type: 'roll',
          expr: o.expr.trim(),
          ...(typeof o.label === 'string' && o.label.trim() ? { label: o.label.trim() } : {}),
        },
      };
    case 'log':
      if (typeof o.message !== 'string' || !o.message.trim()) {
        return { ok: false, error: `${prefix}"log" requires a non-empty "message".`, line };
      }
      return {
        ok: true,
        command: {
          type: 'log',
          message: o.message,
          ...(o.severity === 'info' || o.severity === 'warn' || o.severity === 'crit' || o.severity === 'fumble'
            ? { severity: o.severity }
            : {}),
        },
      };
    case 'dash':
    case 'disengage':
    case 'dodge':
    case 'help':
    case 'hide':
    case 'utilize':
      return {
        ok: true,
        command: {
          type,
          ...(typeof o.tokenId === 'string' && o.tokenId.trim() ? { tokenId: o.tokenId.trim() } : {}),
        },
      };
    case 'end_turn':
      return { ok: true, command: { type: 'end_turn' } };
    case 'move_token':
      if (typeof o.tokenId !== 'string' || !o.tokenId.trim() || typeof o.x !== 'number' || typeof o.y !== 'number' || !Number.isFinite(o.x) || !Number.isFinite(o.y)) {
        return { ok: false, error: `${prefix}"move_token" requires tokenId, finite x, and finite y.`, line };
      }
      return { ok: true, command: { type: 'move_token', tokenId: o.tokenId.trim(), x: Math.round(o.x), y: Math.round(o.y) } };
    case 'set_elevation':
      if (typeof o.tokenId !== 'string' || !o.tokenId.trim() || typeof o.feet !== 'number' || !Number.isFinite(o.feet)) {
        return { ok: false, error: `${prefix}"set_elevation" requires tokenId and finite feet.`, line };
      }
      return { ok: true, command: { type: 'set_elevation', tokenId: o.tokenId.trim(), feet: Math.max(0, Math.round(o.feet)) } };
    case 'mount':
      if (typeof o.riderId !== 'string' || !o.riderId.trim() || typeof o.mountId !== 'string' || !o.mountId.trim()) {
        return { ok: false, error: `${prefix}"mount" requires riderId and mountId.`, line };
      }
      return { ok: true, command: { type: 'mount', riderId: o.riderId.trim(), mountId: o.mountId.trim() } };
    case 'dismount':
      if (typeof o.riderId !== 'string' || !o.riderId.trim()) {
        return { ok: false, error: `${prefix}"dismount" requires riderId.`, line };
      }
      return { ok: true, command: { type: 'dismount', riderId: o.riderId.trim() } };
    case 'set_mount_control':
      if (typeof o.riderId !== 'string' || !o.riderId.trim() || (o.control !== 'controlled' && o.control !== 'independent')) {
        return { ok: false, error: `${prefix}"set_mount_control" requires riderId and control ("controlled" | "independent").`, line };
      }
      return { ok: true, command: { type: 'set_mount_control', riderId: o.riderId.trim(), control: o.control } };
    case 'hold_breath':
    case 'surface_breath':
      if (typeof o.tokenId !== 'string' || !o.tokenId.trim()) {
        return { ok: false, error: `${prefix}"${type}" requires tokenId.`, line };
      }
      return { ok: true, command: { type, tokenId: o.tokenId.trim() } };
    case 'toggle_condition':
      if (typeof o.tokenId !== 'string' || !o.tokenId.trim() || typeof o.condition !== 'string' || !o.condition.trim()) {
        return { ok: false, error: `${prefix}"toggle_condition" requires tokenId and condition.`, line };
      }
      return { ok: true, command: { type: 'toggle_condition', tokenId: o.tokenId.trim(), condition: o.condition.trim() } };
    case 'adjust_hp':
      if (typeof o.tokenId !== 'string' || !o.tokenId.trim() || typeof o.delta !== 'number' || !Number.isFinite(o.delta)) {
        return { ok: false, error: `${prefix}"adjust_hp" requires tokenId and finite delta.`, line };
      }
      return { ok: true, command: { type: 'adjust_hp', tokenId: o.tokenId.trim(), delta: Math.round(o.delta) } };
    case 'resolve_repeat_save':
      if (typeof o.promptId !== 'string' || !o.promptId.trim()) {
        return { ok: false, error: `${prefix}"resolve_repeat_save" requires promptId.`, line };
      }
      if (o.outcome !== undefined && o.outcome !== 'roll' && o.outcome !== 'pass' && o.outcome !== 'fail') {
        return { ok: false, error: `${prefix}"resolve_repeat_save" outcome must be "roll", "pass", or "fail".`, line };
      }
      return {
        ok: true,
        command: {
          type: 'resolve_repeat_save',
          promptId: o.promptId.trim(),
          ...(o.outcome ? { outcome: o.outcome } : {}),
        },
      };
    case 'set_house_rule': {
      const key = typeof o.key === 'string' ? o.key.trim() : '';
      const val = typeof o.value === 'string' ? o.value.trim() : '';
      const allowed = HOUSE_RULE_KEYS.get(key);
      if (!allowed || !allowed.includes(val)) {
        return { ok: false, error: `${prefix}Invalid house rule "${key}=${val}".`, line };
      }
      return { ok: true, command: { type: 'set_house_rule', key: key as keyof HouseRulesConfig, value: val } };
    }
    case 'wait':
      if (typeof o.ms !== 'number' || !Number.isFinite(o.ms) || o.ms < 0) {
        return { ok: false, error: `${prefix}"wait" requires a non-negative "ms".`, line };
      }
      return { ok: true, command: { type: 'wait', ms: Math.min(COMMAND_LIMITS.maxWaitMs, Math.round(o.ms)) } };
    default:
      return { ok: false, error: `${prefix}Unknown command "${type || '(missing type)'}".`, line };
  }
}

/** Parses either a JSON array of GameCommand objects or a line-by-line DSL script. */
export function parseCommandScript(raw: string): ParseCommandResult {
  if (raw.length > COMMAND_LIMITS.maxScriptChars) {
    return { ok: false, error: `Script is too long (max ${COMMAND_LIMITS.maxScriptChars} characters).` };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Script is empty.' };

  if (trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: 'Invalid JSON array.' };
    }
    if (!Array.isArray(parsed)) return { ok: false, error: 'JSON script must be an array of commands.' };
    if (parsed.length === 0) return { ok: false, error: 'Script has no commands.' };
    if (parsed.length > COMMAND_LIMITS.maxSteps) {
      return { ok: false, error: `Script exceeds ${COMMAND_LIMITS.maxSteps} steps.` };
    }
    const commands: GameCommand[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const checked = validateCommandObject(parsed[i], i + 1);
      if (!checked.ok) return checked;
      commands.push(checked.command);
    }
    return { ok: true, commands };
  }

  const lines = raw.split(/\r?\n/);
  const commands: GameCommand[] = [];
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const text = lines[i]!.trim();
    if (!text || text.startsWith('#') || text.startsWith('//')) continue;
    const args = tokenizeLine(text);
    if (!args || args.length === 0) {
      return { ok: false, error: `Line ${lineNo}: Unclosed quote.`, line: lineNo };
    }
    const cmd = args[0]!.toLowerCase();
    let candidate: Record<string, unknown> | null = null;
    switch (cmd) {
      case 'roll':
        candidate = { type: 'roll', expr: args[1], ...(args[2] ? { label: args.slice(2).join(' ') } : {}) };
        break;
      case 'log':
        candidate = { type: 'log', message: args.slice(1).join(' ') };
        break;
      case 'dash':
      case 'disengage':
      case 'dodge':
      case 'help':
      case 'hide':
      case 'utilize':
        candidate = { type: cmd, ...(args[1] ? { tokenId: args[1] } : {}) };
        break;
      case 'end_turn':
        candidate = { type: 'end_turn' };
        break;
      case 'move':
      case 'move_token': {
        const x = parseIntArg(args[2], 'x', lineNo);
        if (!x.ok) return x;
        const y = parseIntArg(args[3], 'y', lineNo);
        if (!y.ok) return y;
        candidate = { type: 'move_token', tokenId: args[1], x: x.value, y: y.value };
        break;
      }
      case 'elev':
      case 'set_elevation': {
        const feet = parseIntArg(args[2], 'feet', lineNo);
        if (!feet.ok) return feet;
        candidate = { type: 'set_elevation', tokenId: args[1], feet: feet.value };
        break;
      }
      case 'mount':
        candidate = { type: 'mount', riderId: args[1], mountId: args[2] };
        break;
      case 'dismount':
        candidate = { type: 'dismount', riderId: args[1] };
        break;
      case 'mount_control':
      case 'set_mount_control':
        candidate = { type: 'set_mount_control', riderId: args[1], control: args[2] };
        break;
      case 'hold_breath':
      case 'surface_breath':
        candidate = { type: cmd, tokenId: args[1] };
        break;
      case 'condition':
      case 'toggle_condition':
        candidate = { type: 'toggle_condition', tokenId: args[1], condition: args.slice(2).join(' ') };
        break;
      case 'hp':
      case 'adjust_hp': {
        const delta = parseIntArg(args[2], 'delta', lineNo);
        if (!delta.ok) return delta;
        candidate = { type: 'adjust_hp', tokenId: args[1], delta: delta.value };
        break;
      }
      case 'repeat_save':
      case 'resolve_repeat_save':
        candidate = { type: 'resolve_repeat_save', promptId: args[1], ...(args[2] ? { outcome: args[2] } : {}) };
        break;
      case 'rule':
      case 'set_house_rule':
        candidate = { type: 'set_house_rule', key: args[1], value: args[2] };
        break;
      case 'wait': {
        const ms = parseIntArg(args[1], 'ms', lineNo);
        if (!ms.ok) return ms;
        candidate = { type: 'wait', ms: ms.value };
        break;
      }
      default:
        return { ok: false, error: `Line ${lineNo}: Unknown command "${cmd}".`, line: lineNo };
    }
    const checked = validateCommandObject(candidate, lineNo);
    if (!checked.ok) return checked;
    if (commands.length >= COMMAND_LIMITS.maxSteps) {
      return { ok: false, error: `Script exceeds ${COMMAND_LIMITS.maxSteps} steps.`, line: lineNo };
    }
    commands.push(checked.command);
  }
  if (commands.length === 0) return { ok: false, error: 'Script has no executable commands.' };
  return { ok: true, commands };
}

/** Checks Live Table player permissions before executing a command. */
export function checkCommandPermission(cmd: GameCommand, ctx: CommandContext): { ok: true } | { ok: false; error: string } {
  if (ctx.liveRole !== 'player') return { ok: true };
  const isOwn = (id: string | undefined) =>
    Boolean(ctx.ownedTokenId) && (!id || id === 'self' || id === ctx.ownedTokenId);
  switch (cmd.type) {
    case 'set_house_rule':
      return { ok: false, error: 'Players cannot change house rules during a Live Table.' };
    case 'resolve_repeat_save':
      return { ok: false, error: 'Only the DM can resolve queued repeat-save banners.' };
    case 'dash':
    case 'disengage':
    case 'dodge':
    case 'help':
    case 'hide':
    case 'utilize':
      return isOwn(cmd.tokenId) ? { ok: true } : { ok: false, error: ctx.ownedTokenId ? 'Players can only act with their own token.' : 'Claim a token before running token commands during a Live Table.' };
    case 'move_token':
    case 'set_elevation':
    case 'hold_breath':
    case 'surface_breath':
    case 'toggle_condition':
    case 'adjust_hp':
      return isOwn(cmd.tokenId) ? { ok: true } : { ok: false, error: ctx.ownedTokenId ? `Players can only modify their own token (${ctx.ownedTokenId}).` : 'Claim a token before running token commands during a Live Table.' };
    case 'mount':
      return isOwn(cmd.riderId) && isOwn(cmd.mountId)
        ? { ok: true }
        : { ok: false, error: 'Players can only mount their own tokens.' };
    case 'dismount':
    case 'set_mount_control':
      return isOwn(cmd.riderId) ? { ok: true } : { ok: false, error: 'Players can only mount or dismount their own token.' };
    case 'roll':
    case 'log':
    case 'end_turn':
    case 'wait':
      return { ok: true };
  }
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Runs a validated list of commands sequentially against store handlers. */
export async function runCommands(
  commands: readonly GameCommand[],
  handlers: CommandHandlers,
  ctx: CommandContext,
  opts?: { stopOnError?: boolean; signal?: AbortSignal; onStep?: (entry: CommandStepLog) => void }
): Promise<CommandRunResult> {
  const stopOnError = opts?.stopOnError ?? true;
  const log: CommandStepLog[] = [];
  let executed = 0;

  for (let i = 0; i < commands.length; i++) {
    if (opts?.signal?.aborted) {
      return { ok: false, executed, aborted: true, failedAt: i, error: 'Script cancelled.', log };
    }
    const cmd = commands[i]!;
    const resolvedCmd: GameCommand = (() => {
      if ('tokenId' in cmd) {
        return { ...cmd, tokenId: handlers.resolveTokenId(cmd.tokenId) };
      }
      if ('riderId' in cmd) {
        const riderId = handlers.resolveTokenId(cmd.riderId);
        if ('mountId' in cmd) {
          return { ...cmd, riderId, mountId: handlers.resolveTokenId(cmd.mountId) };
        }
        return { ...cmd, riderId };
      }
      return cmd;
    })();
    const perm = checkCommandPermission(resolvedCmd, ctx);
    if (!perm.ok) {
      const entry: CommandStepLog = { index: i, type: resolvedCmd.type, ok: false, message: perm.error };
      log.push(entry);
      opts?.onStep?.(entry);
      if (stopOnError) return { ok: false, executed, failedAt: i, error: perm.error, log };
      continue;
    }
    try {
      let message: string = resolvedCmd.type;
      switch (resolvedCmd.type) {
        case 'roll':
          handlers.roll(resolvedCmd.expr, resolvedCmd.label ?? `Script: ${resolvedCmd.expr}`);
          message = `Rolled ${resolvedCmd.expr}${resolvedCmd.label ? ` (${resolvedCmd.label})` : ''}`;
          break;
        case 'log':
          handlers.log(resolvedCmd.message, resolvedCmd.severity ?? 'info');
          message = `Logged: ${resolvedCmd.message}`;
          break;
        case 'dash':
          handlers.dash(resolvedCmd.tokenId!);
          message = `Dash (${resolvedCmd.tokenId})`;
          break;
        case 'disengage':
          handlers.disengage(resolvedCmd.tokenId!);
          message = `Disengage (${resolvedCmd.tokenId})`;
          break;
        case 'dodge':
          handlers.dodge(resolvedCmd.tokenId!);
          message = `Dodge (${resolvedCmd.tokenId})`;
          break;
        case 'help':
          handlers.help(resolvedCmd.tokenId!);
          message = `Help (${resolvedCmd.tokenId})`;
          break;
        case 'hide':
          handlers.hide(resolvedCmd.tokenId!);
          message = `Hide (${resolvedCmd.tokenId})`;
          break;
        case 'utilize':
          handlers.utilize(resolvedCmd.tokenId!);
          message = `Utilize (${resolvedCmd.tokenId})`;
          break;
        case 'end_turn':
          handlers.endTurn();
          message = 'Ended turn';
          break;
        case 'move_token':
          handlers.moveToken(resolvedCmd.tokenId, resolvedCmd.x, resolvedCmd.y);
          message = `Moved ${resolvedCmd.tokenId} to (${resolvedCmd.x}, ${resolvedCmd.y})`;
          break;
        case 'set_elevation':
          handlers.setElevation(resolvedCmd.tokenId, resolvedCmd.feet);
          message = `Elevation ${resolvedCmd.tokenId} -> ${resolvedCmd.feet} ft`;
          break;
        case 'mount':
          handlers.mount(resolvedCmd.riderId, resolvedCmd.mountId);
          message = `Mounted ${resolvedCmd.riderId} on ${resolvedCmd.mountId}`;
          break;
        case 'dismount':
          handlers.dismount(resolvedCmd.riderId);
          message = `Dismounted ${resolvedCmd.riderId}`;
          break;
        case 'set_mount_control':
          handlers.setMountControl(resolvedCmd.riderId, resolvedCmd.control);
          message = `Mount control ${resolvedCmd.riderId} -> ${resolvedCmd.control}`;
          break;
        case 'hold_breath':
          handlers.holdBreath(resolvedCmd.tokenId);
          message = `Holding breath (${resolvedCmd.tokenId})`;
          break;
        case 'surface_breath':
          handlers.surfaceBreath(resolvedCmd.tokenId);
          message = `Surfaced / gasped (${resolvedCmd.tokenId})`;
          break;
        case 'toggle_condition':
          handlers.toggleCondition(resolvedCmd.tokenId, resolvedCmd.condition);
          message = `Toggled ${resolvedCmd.condition} on ${resolvedCmd.tokenId}`;
          break;
        case 'adjust_hp':
          handlers.adjustHp(resolvedCmd.tokenId, resolvedCmd.delta);
          message = `Adjusted HP ${resolvedCmd.tokenId} by ${resolvedCmd.delta >= 0 ? `+${resolvedCmd.delta}` : resolvedCmd.delta}`;
          break;
        case 'resolve_repeat_save':
          handlers.resolveRepeatSave(resolvedCmd.promptId, resolvedCmd.outcome ?? 'roll');
          message = `Resolved repeat save ${resolvedCmd.promptId} (${resolvedCmd.outcome ?? 'roll'})`;
          break;
        case 'set_house_rule':
          handlers.setHouseRule(resolvedCmd.key, resolvedCmd.value);
          message = `Rule ${resolvedCmd.key} -> ${resolvedCmd.value}`;
          break;
        case 'wait': {
          const ms = Math.min(COMMAND_LIMITS.maxWaitMs, Math.max(0, resolvedCmd.ms));
          await (handlers.sleep ?? defaultSleep)(ms, opts?.signal);
          if (opts?.signal?.aborted) {
            return { ok: false, executed, aborted: true, failedAt: i, error: 'Script cancelled.', log };
          }
          message = `Waited ${ms} ms`;
          break;
        }
      }
      executed++;
      const entry: CommandStepLog = { index: i, type: cmd.type, ok: true, message };
      log.push(entry);
      opts?.onStep?.(entry);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const entry: CommandStepLog = { index: i, type: cmd.type, ok: false, message: msg };
      log.push(entry);
      opts?.onStep?.(entry);
      if (stopOnError) return { ok: false, executed, failedAt: i, error: msg, log };
    }
  }
  const firstFail = log.find((e) => !e.ok);
  if (firstFail) {
    return { ok: false, executed, failedAt: firstFail.index, error: firstFail.message, log };
  }
  return { ok: true, executed, log };
}
