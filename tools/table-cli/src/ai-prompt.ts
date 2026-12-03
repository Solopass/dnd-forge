/**
 * Pure helpers for the AI brain: the turn view, the compact prompt, the JSON schema, parsing and checking the model's answer.
 * Nothing here talks to a network or a model.
 */
import type { Activity } from '../../../src/types/compendium';
import type { RawCharacterState, ResolvedActivity, ResolvedCharacterSheet } from '../../../src/types/character';
import type { CombatEncounterState, CombatantNode } from '../../../src/types/combat';
import { AI_ACTION_TYPES, type AiProposalAction } from '../../../src/engine/live-sync';
import { activityRangeFeet, activityRangeText, canSee, clampMove, distanceFeet, gridOf, hasPosition } from './movement';
import { healthWord, type TableState } from './table-state';

export type AiActionType = (typeof AI_ACTION_TYPES)[number];

export interface TurnDecision {
  move?: { x: number; y: number };
  action: { type: AiActionType; activityId?: string; targetId?: string };
  say?: string;
}

/** A decision that passed the rules check (the move is reachable, the target visible and in range). */
export interface CheckedDecision extends TurnDecision {
  /** Why the model's action was replaced by Dodge, if it was. */
  fellBackBecause?: string;
  notes: string[];
}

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

export function dodgeDecision(reason: string): CheckedDecision {
  return { action: { type: 'dodge' }, fellBackBecause: reason, notes: [] };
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
  bits.push(`${a.type === 'heal' ? 'heals, ' : ''}range ${activityRangeText(a)} ft`);
  return `${a.id} | ${a.name} | ${bits.join(' | ')}`;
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
  role: 'system' | 'user';
  content: string;
}

const SYSTEM_PROMPT =
  'You play one character in a D&D 5e fight. Choose where to stand (optional move) and one action. ' +
  'move is where you want to end up; you stop as close as your speed allows and walls block the way. ' +
  'Attack or cast only at a listed creature that is a foe and within the stated range. Do not attack allies. ' +
  'Reply with JSON only, no other text. "say" is one short in-character line, optional.';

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
  lines.push('Creatures you see (id | name | side | position | distance | health):');
  // a foe that is already down is not a target; a fallen friend still matters (healing), so it stays
  const others = visibleOthers(view, 14).filter(({ node }) => !(isFoe(node) && healthWord(node) === 'down'));
  for (const { node, feet } of others.slice(0, opts.short ? 6 : 10)) {
    const where = hasPosition(node) ? `at ${node.x},${node.y}` : 'no position';
    lines.push(`- ${node.id} | ${node.name} | ${isFoe(node) ? 'foe' : 'ally'} | ${where} | ${feet === null ? '?' : `${feet} ft`} | ${healthWord(node)}`);
  }
  if (!opts.short && view.log.length > 0) {
    lines.push('Recent table log:');
    for (const l of view.log.slice(-8)) lines.push(`- ${clip(l, 110)}`);
  }
  if (opts.rejection !== undefined) lines.push(`The DM rejected your last plan${opts.rejection ? `: ${clip(opts.rejection, 200)}` : '.'} Pick a different plan.`);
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
  const targetId = idOf(action['targetId']);
  if (activityId) decision.action.activityId = activityId;
  if (targetId) decision.action.targetId = targetId;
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

/**
 * The rules check. The move is clamped to speed and walls (never an error). An activity must exist on the sheet and
 * its target must be a visible, standing foe within range from where the token ends up; anything else becomes Dodge.
 */
export function checkDecision(view: TurnView, d: TurnDecision): CheckedDecision {
  const { me, enc } = view;
  const notes: string[] = [];
  const speed = view.speedFeet * (d.action.type === 'dash' ? 2 : 1);
  let at = { x: me.x ?? 0, y: me.y ?? 0 };
  const out: CheckedDecision = { action: { type: d.action.type }, notes };
  if (d.move && hasPosition(me) && gridOf(enc)) {
    const r = clampMove(me, d.move, enc, speed);
    if (r.to) {
      out.move = r.to;
      at = r.to;
    }
    if (r.clamped) notes.push(`move changed to ${r.to ? `${r.to.x},${r.to.y}` : 'staying put'} (speed and walls)`);
  }
  if (d.say) out.say = d.say;

  const fallBack = (why: string): CheckedDecision => {
    const { say, move } = out;
    return { action: { type: 'dodge' }, ...(move ? { move } : {}), ...(say ? { say } : {}), fellBackBecause: why, notes };
  };

  if (d.action.type !== 'activity') return out;
  const activity = view.activities.find((a) => a.id === d.action.activityId);
  if (!activity) return fallBack(`no such action "${d.action.activityId ?? ''}" on the sheet`);
  out.action.activityId = activity.id;
  const needsTarget = activity.type === 'attack' || activity.type === 'save';
  const targetId = d.action.targetId;
  if (!targetId) {
    if (needsTarget) return fallBack(`${activity.name} needs a target`);
    return out; // a heal with no target heals the caster
  }
  const target = enc.combatants.find((c) => c.id === targetId);
  if (!target || target.hidden) return fallBack(`unknown target "${targetId}"`);
  if (needsTarget && target.id === me.id) return fallBack('cannot target yourself');
  if (needsTarget && !isFoe(target)) return fallBack(`${target.name} is an ally`);
  if (needsTarget && (target.healthBand === 'down' || (!target.healthBand && target.hp.current <= 0))) return fallBack(`${target.name} is already down`);
  if (!canSee(me, at, target, enc)) return fallBack(`${target.name} is not visible`);
  const moved: CombatantNode = { ...me, x: at.x, y: at.y };
  const dist = distanceFeet(moved, target, enc);
  const range = activityRangeFeet(activity);
  if (dist !== null && dist > range) return fallBack(`${target.name} is ${dist} ft away, ${activity.name} reaches ${range} ft`);
  out.action.targetId = target.id;
  return out;
}

/** One line for the DM (at most 500 characters). */
export function summarizeDecision(view: TurnView, d: CheckedDecision): string {
  const parts: string[] = [];
  if (d.move) parts.push(`move to ${d.move.x},${d.move.y}`);
  const a = d.action;
  if (a.type === 'activity') {
    const act = view.activities.find((x) => x.id === a.activityId);
    const target = a.targetId ? view.enc.combatants.find((c) => c.id === a.targetId) : undefined;
    parts.push(`${act?.name ?? a.activityId}${target ? ` on ${target.name}` : ''}`);
  } else {
    parts.push(a.type);
  }
  const head = `${view.character.name}: ${parts.join(', ')}`;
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
