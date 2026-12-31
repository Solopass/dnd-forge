/**
 * Pure parser, validator, and formatter for monster Multiattack routines.
 * No React, DOM, or IndexedDB imports.
 *
 * Unreadable text returns null so the existing Multiattack button stays unchanged.
 * Recharge actions are never selected automatically.
 */
import type { Activity, Multiattack, MultiattackStep } from '../types/compendium';

const WORD_NUMBERS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};

const MAX_STEPS_COUNT = 8;
const MAX_OPTIONS = 12;

function isRechargeAction(a: Activity): boolean {
  return /\(\s*recharge\b/i.test(a.name) || /\brecharge\s+\d+(?:\s*[-–—]\s*\d+)?/i.test(a.name);
}

function usableAttacks(actions: readonly Activity[]): Activity[] {
  return actions.filter((a) => a.type === 'attack' && !isRechargeAction(a));
}

function parseCount(word: string | undefined): number | null {
  if (!word) return null;
  const w = word.trim().toLowerCase();
  if (w in WORD_NUMBERS) return WORD_NUMBERS[w]!;
  const n = Number(w);
  return Number.isInteger(n) && n >= 1 && n <= MAX_STEPS_COUNT ? n : null;
}

function normName(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9\s'-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Matches a phrase like "claws", "bite", "thunderous slam", or "melee" to one usable attack activity. */
function matchAttack(rawPhrase: string, attacks: readonly Activity[]): Activity | null {
  const cleaned = normName(rawPhrase)
    .replace(/^(?:with\s+)?(?:its|his|her|their)\s+/, '')
    .replace(/\s+attacks?$/, '')
    .trim();
  if (!cleaned) return null;

  if (cleaned === 'melee' || cleaned === 'melee weapon') {
    const melee = attacks.filter((a) => /\bmelee\b|\breach\b/i.test(a.description ?? ''));
    return melee.length === 1 ? melee[0]! : null;
  }
  if (cleaned === 'ranged' || cleaned === 'ranged weapon') {
    const ranged = attacks.filter((a) => /\branged\b|\brange\s+\d+/i.test(a.description ?? ''));
    return ranged.length === 1 ? ranged[0]! : null;
  }

  // Exact match first
  const exact = attacks.find((a) => normName(a.name) === cleaned);
  if (exact) return exact;

  // Simple singular/plural tolerance ("claws" <-> "claw", "stings" <-> "sting")
  const singular = cleaned.endsWith('es') ? cleaned.slice(0, -2) : cleaned.endsWith('s') ? cleaned.slice(0, -1) : cleaned;
  const plural = cleaned.endsWith('s') ? cleaned : `${cleaned}s`;
  const byStem = attacks.find((a) => {
    const n = normName(a.name);
    const nSing = n.endsWith('es') ? n.slice(0, -2) : n.endsWith('s') ? n.slice(0, -1) : n;
    return n === singular || n === plural || nSing === singular;
  });
  return byStem ?? null;
}

function mergeSteps(steps: readonly MultiattackStep[]): MultiattackStep[] {
  const out: MultiattackStep[] = [];
  for (const s of steps) {
    if (s.count <= 0) continue;
    const prev = out[out.length - 1];
    if (prev && prev.actionName.toLowerCase() === s.actionName.toLowerCase()) {
      prev.count += s.count;
    } else {
      out.push({ actionName: s.actionName, count: s.count });
    }
  }
  return out;
}

/** Parses "one with its bite and two with its claws" or "one Flame Whip attack and one Lightning Blade attack". */
function parseStepList(clause: string, attacks: readonly Activity[]): MultiattackStep[] | null {
  const trimmed = clause
    .replace(/^(?:it\s+)?makes?\s+/i, '')
    .replace(/\s+attacks?\.?$/i, '')
    .replace(/\.$/, '')
    .trim();
  if (!trimmed) return null;

  const parts = trimmed.split(/\s*,\s*and\s+|\s+and\s+|\s*,\s*/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;

  const steps: MultiattackStep[] = [];
  for (const part of parts) {
    const m = /^(a|an|one|two|three|four|five|six|\d+)\s+(?:attacks?\s+with\s+(?:its|his|her|their)\s+|with\s+(?:its|his|her|their)\s+)?(.+?)(?:\s+attacks?)?$/i.exec(part);
    if (!m) return null;
    const count = parseCount(m[1]);
    const atk = matchAttack(m[2]!, attacks);
    if (!count || !atk) return null;
    steps.push({ actionName: atk.name, count });
  }
  return steps.length > 0 ? mergeSteps(steps) : null;
}

/** Generates all combinations of `total` attacks across `chosen` attack names (e.g. 2x [Scimitar, Pistol]). */
function generateCombinations(total: number, names: readonly string[]): MultiattackStep[][] | null {
  if (total < 1 || total > MAX_STEPS_COUNT || names.length < 2) return null;
  const out: MultiattackStep[][] = [];
  const rec = (idx: number, left: number, cur: MultiattackStep[]) => {
    if (out.length > MAX_OPTIONS) return;
    if (idx === names.length - 1) {
      const next = left > 0 ? [...cur, { actionName: names[idx]!, count: left }] : [...cur];
      out.push(next);
      return;
    }
    for (let k = left; k >= 0; k--) {
      const next = k > 0 ? [...cur, { actionName: names[idx]!, count: k }] : cur;
      rec(idx + 1, left - k, next);
    }
  };
  rec(0, total, []);
  return out.length > 0 && out.length <= MAX_OPTIONS ? out : null;
}

/** Parses an SRD Multiattack description against the creature's own attack activities. */
export function parseMultiattackText(description: string | undefined, actions: readonly Activity[]): Multiattack | null {
  if (!description) return null;
  const attacks = usableAttacks(actions);
  if (attacks.length === 0) return null;

  let text = description.replace(/\s+/g, ' ').trim();
  if (!text) return null;

  // Strip optional leading non-attack sentence ("The dragon can use its Frightful Presence. It then makes ...")
  const thenMatch = /\.\s*It then (makes?\b.*)$/i.exec(text);
  if (thenMatch) text = thenMatch[1]!;

  // Strip optional trailing "It can replace ..." / "and uses ... if available" / "and can use ..." clauses
  const cut = text
    .replace(/\.\s*It can (?:replace|substitute|make)\b.*$/i, '.')
    .replace(/\s+and (?:can )?uses?\b.*$/i, '')
    .replace(/,\s*if it can\b.*$/i, '')
    .trim();

  // Pattern 0: two sentences joined by ". Or " / ". Alternatively, "
  const altSentence = /^(.+?)\.\s*(?:Or|Alternatively,?\s+(?:the\s+\w+\s+|it\s+)?)\s*(.+?)\.?$/i.exec(cut);
  if (altSentence) {
    const first = parseMultiattackText(altSentence[1]!, attacks);
    const secondClause = altSentence[2]!.replace(/^(?:can\s+)?(?:use|uses)\s+(?:its\s+)?/i, 'makes ');
    const second = parseMultiattackText(secondClause, attacks);
    const aOpts = first?.options ?? (first?.steps ? [first.steps] : []);
    const bOpts = second?.options ?? (second?.steps ? [second.steps] : []);
    if (aOpts.length > 0 && bOpts.length > 0) {
      return { options: [...aOpts, ...bOpts] };
    }
    if (aOpts.length > 0) {
      return first;
    }
  }

  // Pattern 1: "makes N attacks, using A or/and B in any combination"
  const comboMatch = /makes?\s+(a|an|one|two|three|four|five|six|\d+)\s+(?:melee\s+|ranged\s+)?attacks?,?\s+using\s+(.+?)\s+in any combination/i.exec(cut);
  if (comboMatch) {
    const total = parseCount(comboMatch[1]);
    if (!total) return null;
    const names = comboMatch[2]!
      .split(/\s*,\s*(?:or|and)\s+|\s+(?:or|and)\s+|\s*,\s*/i)
      .map((p) => matchAttack(p, attacks)?.name)
      .filter((n): n is string => Boolean(n));
    const uniqueNames = [...new Set(names)];
    const options = generateCombinations(total, uniqueNames);
    return options ? { options } : null;
  }

  // Pattern 1b: "makes N A or B attacks" (e.g. "two Javelin or Morningstar attacks")
  const eitherMatch = /makes?\s+(a|an|one|two|three|four|five|six|\d+)\s+([a-zA-Z0-9\s'-]+?)\s+or\s+([a-zA-Z0-9\s'-]+?)\s+attacks?\.?$/i.exec(cut);
  if (eitherMatch) {
    const total = parseCount(eitherMatch[1]);
    const a = matchAttack(eitherMatch[2]!, attacks);
    const b = matchAttack(eitherMatch[3]!, attacks);
    if (total && a && b && a.name !== b.name) {
      return { options: [[{ actionName: a.name, count: total }], [{ actionName: b.name, count: total }]] };
    }
  }

  // Pattern 2: "makes <A>, or (it makes) <B>" / "makes N attacks: <A> or <B>"
  const colonOr = /makes?\s+(?:a|an|one|two|three|four|five|six|\d+)\s+(?:melee\s+|ranged\s+)?attacks?:\s*(.+?)\s+or\s+(.+?)\.?$/i.exec(cut);
  if (colonOr) {
    const optA = parseStepList(colonOr[1]!, attacks);
    const optB = parseStepList(colonOr[2]!, attacks);
    if (optA && optB) {
      return { options: [optA, optB] };
    }
  }
  const orSplit = /\b(?:makes?)\s+(.+?)(?:,\s*or(?:\s+(?:it|the\s+\w+)\s+makes?)?|\s+or(?:\s+(?:it|the\s+\w+)\s+makes?)?)\s+(.+?)\.?$/i.exec(cut);
  if (orSplit) {
    const optA = parseStepList(orSplit[1]!, attacks);
    const optB = parseStepList(orSplit[2]!, attacks);
    if (optA && optB) {
      return { options: [optA, optB] };
    }
  }

  // Pattern 3: "makes N attacks: one with its bite and two with its claws"
  const colonMatch = /makes?\s+(?:a|an|one|two|three|four|five|six|\d+)\s+(?:melee\s+|ranged\s+)?attacks?:\s*(.+?)\.?$/i.exec(cut);
  if (colonMatch) {
    const steps = parseStepList(colonMatch[1]!, attacks);
    if (steps) return { steps };
  }

  // Pattern 4: "makes two Tentacle attacks" / "makes one Flame Whip attack and one Lightning Blade attack"
  const simpleMatch = /makes?\s+([^.;]+?)\.?$/i.exec(cut);
  if (simpleMatch) {
    const body = simpleMatch[1]!.replace(/,\s*with either\b.*$/i, '').trim();
    const steps = parseStepList(body, attacks);
    if (steps) return { steps };
  }

  return null;
}

/** Validates and cleans a raw `activity.multiattack` field for imports/packs. */
export function cleanMultiattack(raw: unknown): { value: Multiattack } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: '"multiattack" must be an object with "steps" or "options"' };
  }
  const obj = raw as Record<string, unknown>;
  const cleanSteps = (list: unknown): MultiattackStep[] | null => {
    if (!Array.isArray(list) || list.length === 0) return null;
    const out: MultiattackStep[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const rec = item as Record<string, unknown>;
      const actionName = typeof rec.actionName === 'string' ? rec.actionName.trim() : '';
      const count = typeof rec.count === 'number' ? rec.count : NaN;
      if (!actionName || !Number.isInteger(count) || count < 1 || count > MAX_STEPS_COUNT) return null;
      out.push({ actionName, count });
    }
    return out;
  };

  if (obj.steps !== undefined) {
    const steps = cleanSteps(obj.steps);
    if (!steps) return { error: '"multiattack.steps" needs non-empty { actionName, count } entries' };
    return { value: { steps } };
  }
  if (obj.options !== undefined) {
    if (!Array.isArray(obj.options) || obj.options.length === 0) {
      return { error: '"multiattack.options" must be a non-empty array of step lists' };
    }
    const options: MultiattackStep[][] = [];
    for (const opt of obj.options) {
      const steps = cleanSteps(opt);
      if (!steps) return { error: '"multiattack.options" entries must be non-empty { actionName, count } lists' };
      options.push(steps);
    }
    return { value: { options } };
  }
  return { error: '"multiattack" needs either "steps" or "options"' };
}

/** Returns structured Multiattack data for an activity: explicit field first, else parsed from text. */
export function multiattackOf(activity: Activity, actions: readonly Activity[]): Multiattack | null {
  if (!/^multiattack$/i.test(activity.name) && !activity.multiattack) return null;
  if (activity.multiattack) return activity.multiattack;
  return parseMultiattackText(activity.description, actions);
}

/** Resolves a step list into concrete attack activities (dropping any missing or recharge actions). */
export function expandMultiattackSteps(steps: readonly MultiattackStep[], actions: readonly Activity[]): Activity[] {
  const attacks = usableAttacks(actions);
  const out: Activity[] = [];
  for (const step of steps) {
    const act = attacks.find((a) => a.name.toLowerCase() === step.actionName.toLowerCase());
    if (!act) continue;
    for (let i = 0; i < step.count; i++) out.push(act);
  }
  return out;
}

/** Human-readable label for a Multiattack step list (e.g. "2× Claw, 1× Bite"). */
export function formatMultiattackSteps(steps: readonly MultiattackStep[]): string {
  return steps.map((s) => `${s.count}× ${s.actionName}`).join(', ');
}
