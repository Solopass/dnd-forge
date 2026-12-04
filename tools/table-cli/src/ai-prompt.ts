/**
 * Pure helpers for the AI brain: the turn view, the compact prompt, the JSON schema, parsing and checking the model's answer.
 * Nothing here talks to a network or a model.
 */
import type { Activity } from '../../../src/types/compendium';
import type { RawCharacterState, ResolvedActivity, ResolvedCharacterSheet } from '../../../src/types/character';
import type { CombatEncounterState, CombatantNode } from '../../../src/types/combat';
import { AI_ACTION_TYPES, type AiProposalAction } from '../../../src/engine/live-sync';
import { activityArea, activityRangeFeet, approachesToFoes, areaCatch, type Approach, activityRangeText, areaText, canSee, clampMove, distanceFeet, gridOf, hasPosition } from './movement';
import { healthWord, type TableState } from './table-state';

export type AiActionType = (typeof AI_ACTION_TYPES)[number];

export interface TurnDecision {
  move?: { x: number; y: number };
  /** `targetId` is the main target; `targetIds` (area activities only) lists every creature the area should catch, main target first. */
  action: { type: AiActionType; activityId?: string; targetId?: string; targetIds?: string[] };
  say?: string;
}

/** Most creatures one area action may name. */
export const MAX_AREA_TARGETS = 10;

/** Why an answer (or an action) was refused. Same codes for the AI brain, manual mode and the host's notices. */
export const REJECTION_CODES = [
  'unknown_activity',
  'needs_target',
  'unknown_target',
  'hidden_target',
  'self_target',
  'ally_target',
  'target_down',
  'not_visible',
  'out_of_range',
  'outside_area',
  'no_slot',
  'bad_json',
  'cut_off',
  'timeout',
  'model_error',
  'not_your_turn',
] as const;
export type RejectionCode = (typeof REJECTION_CODES)[number];

/** What would have been valid, so the next answer can be right. `text` is the same list as one readable line. */
export interface DecisionOptions {
  activities: Array<{ id: string; name: string; rangeFeet: number }>;
  targets: Array<{ id: string; name: string; distanceFeet: number | null; inReach: boolean }>;
  text: string;
}

/** A typed rejection. `message` carries the real numbers; `hint` says what to do about it. */
export interface DecisionError {
  code: RejectionCode;
  message: string;
  hint: string;
  options: DecisionOptions;
}

export const NO_OPTIONS: DecisionOptions = { activities: [], targets: [], text: '' };

export function makeError(code: RejectionCode, message: string, hint = '', options: DecisionOptions = NO_OPTIONS): DecisionError {
  return { code, message, hint, options };
}

/** `code: message` on one line, for logs and fallback reasons. */
export function errorLine(e: DecisionError): string {
  return `${e.code}: ${e.message}`;
}

/** A move that was changed on the way (speed, walls). Not a rejection: the changed move is used. */
export interface DecisionWarning {
  code: 'move_clamped';
  message: string;
}

/** A decision that passed the rules check (the move is reachable, the target visible and in range). */
export interface CheckedDecision extends TurnDecision {
  /** Why the model's action was replaced by Dodge, if it was (`code: message`). */
  fellBackBecause?: string;
  /** The typed reason behind `fellBackBecause`, when there is one. */
  fallbackError?: DecisionError;
  notes: string[];
  warnings: DecisionWarning[];
}

/** The rules check: a usable decision, or the typed rejection plus the Dodge to fall back on (its move and spoken line are kept). */
export type CheckResult = { ok: true; decision: CheckedDecision } | { ok: false; error: DecisionError; fallback: CheckedDecision };

export interface TurnView {
  character: RawCharacterState;
  sheet: ResolvedCharacterSheet;
  me: CombatantNode;
  enc: CombatEncounterState;
  speedFeet: number;
  activities: ResolvedActivity[];
  log: string[];
}

/** JSON schema for `response_format` (llama.cpp turns it into a grammar). */
export const TURN_SCHEMA = {
  type: 'object',
  properties: {
    move: {
      type: 'object',
      properties: { x: { type: 'integer' }, y: { type: 'integer' } },
      required: ['x', 'y'],
      additionalProperties: false,
    },
    action: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: [...AI_ACTION_TYPES] },
        activityId: { type: 'string' },
        targetId: { type: 'string' },
        targetIds: { type: 'array', items: { type: 'string' }, maxItems: MAX_AREA_TARGETS },
      },
      required: ['type'],
      additionalProperties: false,
    },
    say: { type: 'string' },
  },
  required: ['action'],
  additionalProperties: false,
} as const;

export const SAY_SCHEMA = {
  type: 'object',
  properties: { say: { type: 'string' } },
  required: ['say'],
  additionalProperties: false,
} as const;

const SAY_MAX = 200;

/** Activities the AI may pick: plain actions (attack, save, heal) whose resource is still available. */
export function usableActivities(character: RawCharacterState, sheet: ResolvedCharacterSheet): ResolvedActivity[] {
  return sheet.actionsByEconomy.action.filter((a) => {
    if (a.type !== 'attack' && a.type !== 'save' && a.type !== 'heal') return false;
    if (a.computedAttackBonus === null && a.computedSaveDc === null && !a.computedDamage) return false;
    const cost = a.resourceCost;
    if (cost) {
      const pool = character.resources.find((r) => r.id === cost.poolId);
      if (!pool || pool.current < cost.amount) return false;
    }
    return true;
  });
}

export function buildTurnView(state: TableState): TurnView | null {
  const me = state.me();
  const enc = state.encounter;
  if (!me || !enc) return null;
  const sheet = state.sheet();
  return {
    character: state.character,
    sheet,
    me,
    enc,
    speedFeet: me.speedFeet ?? sheet.speed.final,
    activities: usableActivities(state.character, sheet),
    log: state.log,
  };
}

export function dodgeDecision(reason: string | DecisionError): CheckedDecision {
  const error = typeof reason === 'string' ? undefined : reason;
  return { action: { type: 'dodge' }, fellBackBecause: error ? errorLine(error) : reason as string, ...(error ? { fallbackError: error } : {}), notes: [], warnings: [] };
}

function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** One line from the Description tab: traits, else appearance. */
export function personaOf(character: RawCharacterState): string {
  const d = character.details;
  return clip(d?.traits || d?.appearance || d?.backstory || '', 140);
}

function isFoe(c: CombatantNode): boolean {
  return c.kind !== 'pc' && c.kind !== 'summon';
}

function describeActivity(a: ResolvedActivity): string {
  const bits: string[] = [];
  if (a.computedAttackBonus !== null) bits.push(`atk ${a.computedAttackBonus >= 0 ? '+' : ''}${a.computedAttackBonus}`);
  if (a.computedSaveDc !== null && a.saveAbility) bits.push(`DC ${a.computedSaveDc} ${a.saveAbility} save`);
  if (a.computedDamage) bits.push(`${a.computedDamage.replace(/\s+/g, '')}${a.damageType ? ` ${a.damageType}` : ''}`);
  const area = activityArea(a);
  if (area) bits.push(`AREA ${areaText(area)}`);
  bits.push(`${a.type === 'heal' ? 'heals, ' : ''}range ${activityRangeText(a)} ft`);
  return `${a.id} | ${a.name} | ${bits.join(' | ')}`;
}

/** The attack the "reach" column is about: the first weapon attack that only reaches 10 ft or less. */
export function meleeActivity(view: TurnView): ResolvedActivity | undefined {
  return view.activities.find((a) => a.type === 'attack' && activityRangeFeet(a) <= 10);
}

function approachText(a: Approach | undefined): string {
  if (!a) return '';
  if (a.kind === 'now') return 'in reach';
  if (a.kind === 'move') return `${a.dash ? 'only with Dash: ' : ''}move to ${a.to.x},${a.to.y} (${a.feet} ft)`;
  return 'too far this turn';
}

/** Visible other tokens, nearest first, as `id | name | ally/foe | at x,y | N ft | health`. */
export function visibleOthers(view: TurnView, limit: number): Array<{ node: CombatantNode; feet: number | null }> {
  const { me, enc } = view;
  const out: Array<{ node: CombatantNode; feet: number | null }> = [];
  for (const c of enc.combatants) {
    if (c.id === me.id || c.hidden) continue;
    if (!canSee(me, { x: me.x ?? 0, y: me.y ?? 0 }, c, enc)) continue;
    out.push({ node: c, feet: distanceFeet(me, c, enc) });
  }
  out.sort((a, b) => (a.feet ?? 9999) - (b.feet ?? 9999));
  return out.slice(0, limit);
}

export interface PromptOptions {
  /** A shorter prompt for the retry: no log, fewer creatures, no persona. */
  short?: boolean;
  /** Why the DM rejected the last plan. */
  rejection?: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const SYSTEM_PROMPT =
  'You play one character in a D&D 5e fight. Choose where to stand (optional move) and one action. ' +
  'move is where you want to end up; you stop as close as your speed allows and walls block the way. ' +
  'Attack or cast only at a listed creature that is a foe and within the stated range. Do not attack allies. ' +
  'Reply with JSON only, no other text. "say" is one short in-character line, optional.';

const AREA_HINT = 'An AREA action hits everything inside its shape: put every foe inside it in targetIds (the main one first), and no ally.';

/** Visible, standing foes as seen from where the token stands (or would stand). */
function standingFoes(view: TurnView, at: { x: number; y: number }): CombatantNode[] {
  const { me, enc } = view;
  return enc.combatants.filter((c) => c.id !== me.id && isFoe(c) && !c.hidden && healthWord(c) !== 'down' && canSee(me, at, c, enc));
}

/** The JSON for an area action aimed at these creatures, as the model should write it. */
function areaAnswer(caught: CombatantNode[]): string {
  const ids = caught.slice(0, MAX_AREA_TARGETS).map((c) => c.id);
  return `{"targetId":"${ids[0]}","targetIds":[${ids.map((id) => `"${id}"`).join(',')}]}`;
}

/** One line per area action: which foes it would catch if aimed from where the token stands now, and the answer that names them. */
function areaLines(view: TurnView): string[] {
  const { me, enc } = view;
  const foes = standingFoes(view, { x: me.x ?? 0, y: me.y ?? 0 });
  const allies = enc.combatants.filter((c) => c.id !== me.id && !isFoe(c) && !c.hidden && c.hp.current > 0);
  const out: string[] = [];
  for (const a of view.activities) {
    const area = activityArea(a);
    if (!area) continue;
    const hit = areaCatch(me, a, foes, enc);
    if (!hit) {
      out.push(`- ${a.name} (${areaText(area)}) would catch no foe from here.`);
      continue;
    }
    const size = area.sizeFeet;
    const hurt = allies.filter((c) => (distanceFeet(hit.centre, c, enc) ?? Infinity) <= size).map((c) => c.name);
    out.push(`- ${a.name} (${areaText(area)}) would catch ${hit.caught.map((c) => c.name).join(', ')}${hurt.length > 0 ? `; also ally ${hurt.join(', ')}` : ''}: ${areaAnswer(hit.caught)}`);
  }
  return out;
}

/** The compact turn prompt (about 2 KB). Only what the player at the table could see. */
export function buildPrompt(view: TurnView, opts: PromptOptions = {}): ChatMessage[] {
  const { character, sheet, me, enc } = view;
  const grid = gridOf(enc);
  const className = character.classes.map((c) => `${c.className} ${c.level}`).join('/');
  const lines: string[] = [];
  const persona = opts.short ? '' : personaOf(character);
  lines.push(`You are ${character.name}, ${character.species} ${className}.${persona ? ` ${persona}` : ''}`);
  const temp = me.hp.temp > 0 ? `+${me.hp.temp} temp` : '';
  lines.push(
    `Round ${enc.round}. HP ${me.hp.current}/${me.hp.max}${temp}, AC ${me.ac || sheet.ac.final}, speed ${view.speedFeet} ft, conditions: ${me.conditions.length ? me.conditions.join(', ') : 'none'}.`
  );
  if (grid && hasPosition(me)) {
    lines.push(`You stand at ${me.x},${me.y} on a ${grid.cols}x${grid.rows} grid, 1 cell = ${grid.gridFeet} ft, up to ${Math.floor(view.speedFeet / grid.gridFeet)} cells of movement.`);
    const walls = (enc.map?.terrainCells ?? [])
      .filter((t) => t.kind === 'wall' && Math.abs(t.x - (me.x ?? 0)) <= 10 && Math.abs(t.y - (me.y ?? 0)) <= 10)
      .slice(0, 40)
      .map((t) => `${t.x},${t.y}`);
    if (walls.length > 0) lines.push(`Walls near you: ${walls.join(' ')}`);
  }
  lines.push('Your actions (id | name | numbers):');
  if (view.activities.length === 0) lines.push('(none: use dash, dodge, disengage, help or none)');
  for (const a of view.activities) lines.push(`- ${describeActivity(a)}`);
  const melee = meleeActivity(view);
  lines.push(`Creatures you see (id | name | side | position | distance | health${melee ? ` | ${melee.name} (${activityRangeFeet(melee)} ft) reach` : ''}):`);
  // a foe that is already down is not a target; a fallen friend still matters (healing), so it stays
  const others = visibleOthers(view, 14).filter(({ node }) => !(isFoe(node) && healthWord(node) === 'down'));
  const shown = others.slice(0, opts.short ? 6 : 10);
  // which foes a melee attack can reach now, after a walk, or only after a Dash
  const approach = melee ? approachesToFoes(me, shown.map((o) => o.node).filter(isFoe), enc, view.speedFeet, activityRangeFeet(melee)) : new Map<string, Approach>();
  for (const { node, feet } of shown) {
    const where = hasPosition(node) ? `at ${node.x},${node.y}` : 'no position';
    const reach = approachText(approach.get(node.id));
    lines.push(`- ${node.id} | ${node.name} | ${isFoe(node) ? 'foe' : 'ally'} | ${where} | ${feet === null ? '?' : `${feet} ft`} | ${healthWord(node)}${reach ? ` | ${reach}` : ''}`);
  }
  if (!opts.short && view.log.length > 0) {
    lines.push('Recent table log:');
    for (const l of view.log.slice(-8)) lines.push(`- ${clip(l, 110)}`);
  }
  if (opts.rejection !== undefined) lines.push(`The DM rejected your last plan${opts.rejection ? `: ${clip(opts.rejection, 200)}` : '.'} Pick a different plan.`);
  if (view.activities.some((a) => activityArea(a))) lines.push(AREA_HINT, ...areaLines(view));
  lines.push('Answer with {"move":{"x":..,"y":..},"action":{"type":"activity|dash|dodge|disengage|help|none","activityId":"..","targetId":".."},"say":".."}. move and say are optional.');
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: lines.join('\n') },
  ];
}

/** Pulls the first JSON object out of a model reply (tolerates code fences and stray words). */
function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // fall through to the brace scan
  }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in the reply');
  return JSON.parse(trimmed.slice(start, end + 1));
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function idOf(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 && v.length <= 80 ? v : undefined;
}

/** Checks the model's JSON against the schema by hand. Returns the decision or the reason it is unusable. */
export function parseDecision(text: string): { ok: true; decision: TurnDecision } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = extractJson(text);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  if (!isObj(raw)) return { ok: false, error: 'reply is not an object' };
  const action = raw['action'];
  if (!isObj(action)) return { ok: false, error: 'missing action' };
  const type = AI_ACTION_TYPES.find((t) => t === action['type']);
  if (!type) return { ok: false, error: `unknown action type ${JSON.stringify(action['type'])}` };
  const decision: TurnDecision = { action: { type } };
  const activityId = idOf(action['activityId']);
  // a model sometimes puts several ids in targetId ("a,b,c"): ids never contain separators, so read them as a list
  const rawTarget = action['targetId'];
  const named = typeof rawTarget === 'string' ? rawTarget.split(/[\s,;]+/).flatMap((v) => idOf(v) ?? []) : [];
  const list = action['targetIds'];
  const listed = Array.isArray(list) ? list.flatMap((v) => idOf(v) ?? []) : [];
  const ids = [...new Set([...named, ...listed])].slice(0, MAX_AREA_TARGETS);
  if (activityId) decision.action.activityId = activityId;
  if (ids[0]) decision.action.targetId = ids[0];
  if (ids.length > 1) decision.action.targetIds = ids;
  const move = raw['move'];
  if (isObj(move) && typeof move['x'] === 'number' && typeof move['y'] === 'number' && Number.isFinite(move['x']) && Number.isFinite(move['y'])) {
    decision.move = { x: Math.round(move['x']), y: Math.round(move['y']) };
  }
  if (typeof raw['say'] === 'string' && raw['say'].trim()) decision.say = clip(raw['say'], SAY_MAX);
  return { ok: true, decision };
}

export function parseSay(text: string): string | null {
  try {
    const raw = extractJson(text);
    if (isObj(raw) && typeof raw['say'] === 'string' && raw['say'].trim()) return clip(raw['say'], SAY_MAX);
  } catch {
    // not JSON: nothing to say
  }
  return null;
}

/** The valid actions and targets from where the token would stand, as data and as one line. */
export function describeOptions(view: TurnView, at: { x: number; y: number }, focus?: ResolvedActivity): DecisionOptions {
  const { me, enc } = view;
  const moved: CombatantNode = { ...me, x: at.x, y: at.y };
  const activities = view.activities.map((a) => ({ id: a.id, name: a.name, rangeFeet: activityRangeFeet(a) }));
  const reach = focus ? activityRangeFeet(focus) : null;
  const targets: DecisionOptions['targets'] = [];
  for (const c of enc.combatants) {
    if (c.id === me.id || c.hidden || !isFoe(c) || healthWord(c) === 'down') continue;
    if (!canSee(me, at, c, enc)) continue;
    const feet = distanceFeet(moved, c, enc);
    targets.push({ id: c.id, name: c.name, distanceFeet: feet, inReach: reach === null || feet === null || feet <= reach });
  }
  targets.sort((a, b) => (a.distanceFeet ?? 9999) - (b.distanceFeet ?? 9999));
  const acts = activities.length > 0 ? activities.map((a) => `${a.id} (${a.name}, reach ${a.rangeFeet} ft)`).join('; ') : 'none (use dash, dodge, disengage, help or none)';
  const tgts = targets.length > 0 ? targets.slice(0, 8).map((t) => `${t.id} (${t.name}, ${t.distanceFeet === null ? '?' : `${t.distanceFeet} ft`}${reach !== null && !t.inReach ? ', out of reach' : ''})`).join('; ') : 'none visible';
  return { activities, targets, text: `Actions: ${acts}. Targets you see: ${tgts}.` };
}

/** The follow-up message for a rejected answer: the reason, what is valid, and a request to answer again. */
export function rejectionFeedback(e: DecisionError): string {
  return `That action was rejected: ${e.message}${e.hint ? ` ${e.hint}` : ''} Valid options: ${e.options.text || 'see the lists above'} Answer again.`;
}

/**
 * The rules check. The move is clamped to speed and walls (a warning, never an error). An activity must exist on the sheet
 * and its target must be a visible, standing foe within range from where the token ends up; anything else is a typed
 * rejection (with the valid options), and `fallback` is the Dodge to use if the answer is not corrected.
 */
export function checkDecision(view: TurnView, d: TurnDecision): CheckResult {
  const { me, enc } = view;
  const notes: string[] = [];
  const warnings: DecisionWarning[] = [];
  const speed = view.speedFeet * (d.action.type === 'dash' ? 2 : 1);
  let at = { x: me.x ?? 0, y: me.y ?? 0 };
  const out: CheckedDecision = { action: { type: d.action.type }, notes, warnings };
  if (d.move && hasPosition(me) && gridOf(enc)) {
    const r = clampMove(me, d.move, enc, speed);
    if (r.to) {
      out.move = r.to;
      at = r.to;
    }
    if (r.clamped) {
      const message = `move changed to ${r.to ? `${r.to.x},${r.to.y}` : 'staying put'} (speed and walls)`;
      notes.push(message);
      warnings.push({ code: 'move_clamped', message });
    }
  }
  if (d.say) out.say = d.say;

  const reject = (error: DecisionError): CheckResult => {
    const { say, move } = out;
    return {
      ok: false,
      error,
      fallback: { action: { type: 'dodge' }, ...(move ? { move } : {}), ...(say ? { say } : {}), fellBackBecause: errorLine(error), fallbackError: error, notes, warnings },
    };
  };

  if (d.action.type !== 'activity') return { ok: true, decision: out };
  const activity = view.activities.find((a) => a.id === d.action.activityId);
  if (!activity) {
    const spent = view.sheet.actionsByEconomy.action.find((a) => a.id === d.action.activityId && a.resourceCost);
    if (spent) {
      return reject(makeError('no_slot', `${spent.name} cannot be used: its slot or charge is used up.`, 'Pick an action that is still available.', describeOptions(view, at)));
    }
    return reject(makeError('unknown_activity', `There is no action "${d.action.activityId ?? ''}" on your sheet.`, 'Use one of the listed action ids.', describeOptions(view, at)));
  }
  out.action.activityId = activity.id;
  const needsTarget = activity.type === 'attack' || activity.type === 'save';
  const targetId = d.action.targetId;
  const options = describeOptions(view, at, activity);
  if (!targetId) {
    if (needsTarget) {
      // an area action: show the answer that names every foe it would catch from where the token would stand
      const hit = activityArea(activity) ? areaCatch({ ...me, x: at.x, y: at.y }, activity, standingFoes(view, at), enc) : null;
      const hint = hit ? `Name the main target in targetId and every foe the area catches in targetIds: ${areaAnswer(hit.caught)}` : 'Name a targetId from the list.';
      return reject(makeError('needs_target', `${activity.name} needs a target.`, hint, options));
    }
    return { ok: true, decision: out }; // a heal with no target heals the caster
  }
  // the same checks for the main target and for every extra one of an area action (range and area are checked below)
  const isDown = (c: CombatantNode) => c.healthBand === 'down' || (!c.healthBand && c.hp.current <= 0);
  const checkTarget = (id: string): CombatantNode | DecisionError => {
    const t = enc.combatants.find((c) => c.id === id);
    if (!t) return makeError('unknown_target', `There is no creature "${id}" you can target.`, 'Use a targetId from the list.', options);
    if (t.hidden) return makeError('hidden_target', `"${id}" is not a creature you can see.`, 'Use a targetId from the list.', options);
    if (needsTarget && t.id === me.id) return makeError('self_target', `${activity.name} cannot target yourself.`, 'Pick a foe from the list.', options);
    if (needsTarget && !isFoe(t)) return makeError('ally_target', `${t.name} is an ally.`, 'Pick a foe from the list.', options);
    if (needsTarget && isDown(t)) return makeError('target_down', `${t.name} is already down.`, 'Pick a foe that is still standing.', options);
    if (!canSee(me, at, t, enc)) return makeError('not_visible', `${t.name} is not visible from where you would stand.`, 'Pick a creature you can see.', options);
    return t;
  };
  const first = checkTarget(targetId);
  if ('code' in first) return reject(first);
  const target = first;
  const moved: CombatantNode = { ...me, x: at.x, y: at.y };
  const dist = distanceFeet(moved, target, enc);
  const range = activityRangeFeet(activity);
  if (dist !== null && dist > range) {
    const inReach = options.targets.filter((t) => t.inReach);
    const reachText = inReach.length > 0 ? ` Targets in reach: ${inReach.slice(0, 5).map((t) => `${t.name} (${t.id}, ${t.distanceFeet === null ? '?' : `${t.distanceFeet} ft`})`).join(', ')}.` : ' No visible foe is in reach from there.';
    return reject(
      makeError(
        'out_of_range',
        `${target.name} is ${dist} ft away; ${activity.name} reaches ${range} ft.${reachText}`,
        `Move closer (up to ${speed} ft) or pick another target or action.`,
        options
      )
    );
  }
  const extraIds = [...new Set((d.action.targetIds ?? []).filter((id) => id !== target.id))];
  const area = activityArea(activity);
  const targets: CombatantNode[] = [target];
  if (extraIds.length > 0 && !area) {
    notes.push(`${activity.name} hits one target; only ${target.name} is kept`);
  } else if (area) {
    // Approximation: the area is measured as a distance, not as its exact shape. From the caster for a cone, line or "Self"
    // spell (everyone within the area's size of where the caster ends up); around the main target for a sphere or cube
    // the caster aims at a point in range (everyone within the area's size of that target).
    const centre: CombatantNode = area.origin === 'self' ? moved : target;
    const where = area.origin === 'self' ? 'you' : target.name;
    const inside = (t: CombatantNode): number | null => distanceFeet(centre, t, enc);
    const insideList = () =>
      enc.combatants
        .filter((c) => c.id !== me.id && c.id !== target.id && isFoe(c) && !c.hidden && !isDown(c) && canSee(me, at, c, enc) && (inside(c) ?? Infinity) <= area.sizeFeet)
        .map((c) => `${c.name} (${c.id}, ${inside(c)} ft)`);
    for (const id of extraIds.slice(0, MAX_AREA_TARGETS - 1)) {
      const t = checkTarget(id);
      if ('code' in t) return reject(t);
      const far = inside(t);
      if (far !== null && far > area.sizeFeet) {
        const list = insideList();
        return reject(
          makeError(
            'outside_area',
            `${t.name} is ${far} ft from ${where}; ${activity.name} covers a ${areaText(area)}${area.origin === 'self' ? '' : ` around ${target.name}`}.`,
            `Leave ${t.name} out of targetIds${list.length > 0 ? ` (also inside the area: ${list.slice(0, 6).join(', ')})` : ''} or pick a different main target.`,
            options
          )
        );
      }
      targets.push(t);
    }
    if (extraIds.length === 0) {
      // The model named only the main target (it often ignores targetIds even when the prompt spells it out). An area
      // hits everything inside it, so the rules fill in every visible standing foe the area catches; allies are left out.
      const caught = enc.combatants
        .filter((c) => c.id !== me.id && c.id !== target.id && isFoe(c) && !c.hidden && !isDown(c) && canSee(me, at, c, enc) && (inside(c) ?? Infinity) <= area.sizeFeet)
        .sort((a, b) => (inside(a) ?? 0) - (inside(b) ?? 0))
        .slice(0, MAX_AREA_TARGETS - 1);
      if (caught.length > 0) {
        targets.push(...caught);
        notes.push(`${activity.name} also catches ${caught.map((c) => c.name).join(', ')} (added by the rules)`);
      }
    }
  }
  out.action.targetId = target.id;
  if (targets.length > 1) out.action.targetIds = targets.map((t) => t.id);
  return { ok: true, decision: out };
}

/** One line for the DM (at most 500 characters). */
export function summarizeDecision(view: TurnView, d: CheckedDecision): string {
  const parts: string[] = [];
  if (d.move) parts.push(`move to ${d.move.x},${d.move.y}`);
  const a = d.action;
  if (a.type === 'activity') {
    const act = view.activities.find((x) => x.id === a.activityId);
    const ids = a.targetIds ?? (a.targetId ? [a.targetId] : []);
    const names = ids.map((id) => view.enc.combatants.find((c) => c.id === id)?.name).filter((n): n is string => n !== undefined);
    parts.push(`${act?.name ?? a.activityId}${names.length > 0 ? ` on ${names.join(', ')}` : ''}`);
  } else {
    parts.push(a.type);
  }
  const head = `${view.character.name}: ${parts.join(', ')}${d.fellBackBecause ? ` [fallback: ${clip(d.fellBackBecause, 300)}]` : ''}`;
  return clip(d.say ? `${head}. "${d.say}"` : head, 500);
}

export function toProposalAction(d: CheckedDecision): AiProposalAction {
  return {
    type: d.action.type,
    ...(d.action.activityId ? { activityId: d.action.activityId } : {}),
    ...(d.action.targetId ? { targetId: d.action.targetId } : {}),
    ...(d.move ? { move: d.move } : {}),
  };
}

/** The activity as the host wants it for a targeted roll (computed numbers written into the formulas). */
export function activityForTarget(activity: ResolvedActivity, damageFormula: string | undefined): Activity {
  const { parentItemId: _p, parentItemName: _n, weaponMastery: _w, concentration: _c, ritual: _r, spellMeta, computedAttackBonus, computedSaveDc, computedDamage: _d, resolvedDescription: _rd, ...base } = activity;
  void [_p, _n, _w, _c, _r, _d, _rd];
  // the host reads an activity's reach from its description, and a spell's range lives on the spell, not the activity
  const description = spellMeta?.range ? `${activity.name}. Range ${activityRangeFeet(activity)} ft.` : base.description;
  return {
    ...base,
    ...(description !== undefined ? { description } : {}),
    ...(computedAttackBonus !== null ? { attackBonusFormula: String(computedAttackBonus) } : {}),
    ...(computedSaveDc !== null ? { saveDcFormula: String(computedSaveDc) } : {}),
    ...(damageFormula !== undefined ? { damageFormula } : {}),
  };
}
