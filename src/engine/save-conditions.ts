/**
 * The conditions a failed save (or a hit) puts on a target, for how long, and how the target gets rid of them.
 * An activity may carry them as data (`inflicts`); otherwise they are read from its text. The reader is careful:
 * anything it is not sure of stays text for the DM. Pure.
 */
import type { AbilityKey } from '../types/core';
import type { Activity, Affects, Inflicts, LaterCondition } from '../types/compendium';
import type { CreatureSize } from '../types/compendium';
import { affectsFromText } from './creature-types';

/** Conditions a save can put on someone (Exhaustion has levels and Invisible helps its owner: neither is one). */
export const INFLICTABLE_CONDITIONS = ['Blinded', 'Charmed', 'Deafened', 'Frightened', 'Grappled', 'Incapacitated', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Stunned', 'Unconscious'] as const;

const NAMES = INFLICTABLE_CONDITIONS.join('|');
const ABILITIES: Record<string, AbilityKey> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };
const SIZES: CreatureSize[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

/** "is blinded", "be knocked prone", "has the Paralyzed condition", "becomes frightened": the words that put a condition on someone. */
const PUTS = new RegExp(
  `\\b(?:be|is|are|become|becomes|becoming|fall|falls|knocked|lands|magically)(?: (?:also|then|magically|knocked|either|instead))* (${NAMES})\\b(?:(,| and| or)(?: is| be| becomes| falls?| knocked)? (${NAMES})\\b)?`,
  'gi'
);
const HAS = new RegExp(`\\b(?:has|have|having|gains?|with|subjected to) the (${NAMES})(?:(,| and| or) (${NAMES}))?(?: and (${NAMES}))? conditions?\\b`, 'gi');

function conditionsIn(clause: string): string[] {
  const out: string[] = [];
  const add = (name: string | undefined) => {
    const known = INFLICTABLE_CONDITIONS.find((c) => c.toLowerCase() === name?.toLowerCase());
    if (known && !out.includes(known)) out.push(known);
  };
  for (const re of [PUTS, HAS]) {
    for (const m of clause.matchAll(re)) {
      add(m[1]);
      // "blinded or deafened (your choice)": the first one
      if (m[2]?.trim() !== 'or') {
        add(m[3]);
        add(m[4]);
      }
    }
  }
  return out;
}

const UNITS: Record<string, number> = { round: 1, minute: 10, hour: 600 };

/** Rounds in "1 minute", "Concentration, up to 10 minutes"; undefined for anything longer or open. */
export function roundsIn(text: string | undefined): number | undefined {
  const m = /(\d+) (round|minute|hour)s?\b/i.exec(text ?? '');
  return m ? Number(m[1]) * UNITS[m[2]!.toLowerCase()]! : undefined;
}

function lasting(clause: string): Pick<Inflicts, 'rounds' | 'until'> | undefined {
  const turn = /until (?:the )?(?:(start|end) of )?(your|its|their|the target's|the creature's|the [a-z' -]+?'s|[a-z]+'s) next turn/i.exec(clause);
  if (turn) {
    const whose = turn[2]!.toLowerCase();
    const target = /^(its|their|the target's|the creature's)$/.test(whose);
    const end = turn[1]?.toLowerCase() === 'end';
    return { until: target ? (end ? 'end_of_target_turn' : 'start_of_target_turn') : end ? 'end_of_source_turn' : 'start_of_source_turn' };
  }
  const rounds = /\bfor (?:up to )?\d+ (?:round|minute|hour)s?\b/i.exec(clause);
  return rounds ? { rounds: roundsIn(rounds[0])! } : undefined;
}

function maxSizeIn(text: string): CreatureSize | undefined {
  const m = /\b(tiny|small|medium|large|huge)(?:-sized)? or smaller\b/i.exec(text);
  return SIZES.find((s) => s === m?.[1]?.toLowerCase());
}

export const fitsSize = (size: string | undefined, max: string | undefined): boolean =>
  !max || SIZES.indexOf((size?.toLowerCase() as CreatureSize) ?? 'medium') <= SIZES.indexOf(max as CreatureSize);

/** A result that depends on something the app cannot see is left to the DM. */
const UNSURE = /\bhit points? or (?:fewer|less)\b|\broll a d\d+\b|one of the following|\bfollowing effects\b|effects? of your choice/i;
/** Extra results for a save failed by 5 or more, or only after a second failure: text only. */
const LATER = /\bby 5 or more\b|\bsecond failure\b|\bfailure or success\b/i;
/** "Until the grapple ends, the target is restrained", "While charmed by this spell, it is incapacitated": part of the same result. */
const ALSO = /^(?:until (?:the|this) (?:grapple|poison|curse|spell)\b[^,]*ends|while (?:charmed|poisoned|grappled|frightened)\b[^,]*), (.+)$/i;

export interface InflictContext {
  /** The spell's duration text; a "for the duration" condition lasts that long. */
  duration?: string;
  concentration?: boolean;
}

/** Reads what a failed save, or a plain hit, does to a target. `null`: nothing the app can apply by itself. */
export function inflictsFromText(text: string, kind: 'save' | 'attack', ctx: InflictContext = {}): Inflicts | null {
  const clean = text.replace(/[‘’]/g, "'").replace(/\s+/g, ' ').replace(/\bft\./gi, 'ft');
  if (UNSURE.test(clean)) return null;
  const all = clean.split(/(?<=[.!?])\s+/);
  const cut = all.findIndex((s) => LATER.test(s));
  // being swallowed, or dropping to 0 hit points, is a story of its own
  const sentences = (cut >= 0 ? all.slice(0, cut) : all).filter((s) => !/\bswallow|\breduce[sd]? (?:\w+ ){1,3}to 0\b|\bdies\b|\bmoved? (?:at least )?\d+\+? (?:ft|feet)\b/i.test(s));

  let at = -1;
  let found = '';
  let save: Inflicts['save'];
  let hitSeen = false;
  for (const [i, s] of sentences.entries()) {
    hitSeen = hitSeen || /\bhit:/i.test(s);
    const needsSave = /\b(?:DC (\d+) )?(strength|dexterity|constitution|intelligence|wisdom|charisma) saving throw(?:: DC (\d+))?/i.exec(s);
    const dc = needsSave?.[1] ?? needsSave?.[3];
    if (kind === 'attack' && needsSave && dc) save = { ability: ABILITIES[needsSave[2]!.toLowerCase()]!, dc: Number(dc) };
    const failure = /\bfailure: ?(.+)$/i.exec(s)?.[1];
    if (failure) {
      // the 2024 layout: everything from "Failure:" to "Success:"
      const rest = sentences.slice(i + 1);
      const end = rest.findIndex((r) => /^success:/i.test(r));
      const block = [failure, ...(end >= 0 ? rest.slice(0, end) : rest)];
      const n = block.findIndex((r) => conditionsIn(r).length > 0);
      if (n >= 0) {
        at = i + n;
        found = block[n]!;
      }
      break;
    }
    const bad =
      /\b(?:saving throw(?: of [a-z]+)?|save)\b[^.]*?\bor (.+)$/i.exec(s)?.[1] ??
      /\b(?:on a fail(?:ed save|ed saving throw|ure)|if it fails(?: the sav(?:e|ing throw))?|if (?:a|the) (?:creature|target) fails(?: (?:the|this) sav(?:e|ing throw))?),? ?(.+)$/i.exec(s)?.[1];
    const plainHit = kind === 'attack' && !save && hitSeen && !/\b(?:can give|can't|unless|instead of|while)\b/i.test(s) ? s.replace(/^.*\bhit:/i, '') : undefined;
    const words = bad ?? plainHit;
    if (words && conditionsIn(words).length > 0) {
      at = i;
      found = words;
      break;
    }
  }
  if (at < 0) return null;
  const conditions = conditionsIn(found.split(/\bwhile\b/i)[0]!);
  if (conditions.length === 0) return null;
  // 2024 lists them one sentence each; then what the first condition brings with it
  for (const s of sentences.slice(at + 1, at + 4)) {
    const more = ALSO.exec(s)?.[1];
    if (more) for (const c of conditionsIn(more)) if (!conditions.includes(c)) conditions.push(c);
  }

  const turnEnd = /\bat the (end|start) of each (?:of (?:its|their|the target's|the creature's) turns?|round|turn)\b/i;
  // three saves to settle it, or a save that only some can make: by hand
  const again = sentences.find((s) => turnEnd.test(s) && /\b(?:sav(?:e|ing throw))\b/i.test(s) && !/\btaking\b|\btakes? \d/i.test(s));
  const counted = /\b(?:three times|three successes|three of these|three saves)\b/i.test(clean);
  const time = lasting(found) ?? (ctx.duration && !/instant/i.test(ctx.duration) && roundsIn(ctx.duration) ? { rounds: roundsIn(ctx.duration)! } : undefined);
  const maxSize = kind === 'attack' || /failure:/i.test(clean) ? maxSizeIn(sentences.slice(Math.max(0, at - 1), at + 1).join(' ')) : undefined;
  const later = thenIn(all);
  const by5 = by5In(all);
  return {
    conditions,
    ...(save ? { save } : {}),
    // with a second save to come, that save ends the first stage
    ...(later.then && time && 'until' in time ? (ctx.duration && roundsIn(ctx.duration) ? { rounds: roundsIn(ctx.duration)! } : {}) : (time ?? {})),
    ...later,
    ...(by5 ? { by5 } : {}),
    ...(later.then ? { repeat: 'end' as const } : again && !counted ? { repeat: turnEnd.exec(again)![1]!.toLowerCase() === 'start' ? ('start' as const) : ('end' as const) } : {}),
    ...(/\b(?:ends|until)\b[^.]*\btakes? (?:any )?damage\b/i.test(sentences.join(' ')) ? { endsOnDamage: true } : {}),
    ...(maxSize ? { maxSize } : {}),
    ...(ctx.concentration ? { concentration: true } : {}),
  };
}

/** "While Poisoned, the target has the Unconscious condition" and "poisoned for 5 (1d10) minutes and unconscious". */
function laterConditions(sentences: readonly string[]): LaterCondition | undefined {
  const own = (sentences[0] ?? '').replace(/\bwhile (?:poisoned|charmed|restrained)\b(?: in this way)?,? ?/gi, '');
  const conditions = conditionsIn(own.split(/,? instead of\b/i)[0]!);
  const and = /\band (unconscious|paralyzed|petrified)\b/i.exec(own)?.[1];
  for (const c of and ? conditionsIn(`is ${and}`) : []) if (!conditions.includes(c)) conditions.push(c);
  for (const s of sentences.slice(1, 3)) {
    const more = ALSO.exec(s)?.[1];
    if (more) for (const c of conditionsIn(more)) if (!conditions.includes(c)) conditions.push(c);
  }
  if (conditions.length === 0) return undefined;
  const text = sentences.join(' ');
  const rounds = roundsIn(/\bfor (?:up to )?\d+ (?:\([^)]*\) )?(?:round|minute|hour)s?\b/i.exec(text)?.[0].replace(/ \([^)]*\)/, ''));
  return { conditions, ...(rounds ? { rounds } : {}), ...(/\b(?:ends|until|wakes up if)\b[^.]*\btakes? (?:any )?damage\b/i.test(text) ? { endsOnDamage: true } : {}) };
}

/** A save failed by 5 or more: what comes on top. */
function by5In(all: readonly string[]): LaterCondition | undefined {
  const at = all.findIndex((s) => /\bby 5 or more\b/i.test(s));
  if (at < 0) return undefined;
  const first = all[at]!.replace(/^.*?\bby 5 or more\b[:,]? ?/i, '');
  const rest = all.slice(at + 1, at + 3);
  const end = rest.findIndex((s) => /^success\b/i.test(s));
  return laterConditions([first, ...(end >= 0 ? rest.slice(0, end) : rest)]);
}

/** The second failed save, where that is something new. */
function thenIn(all: readonly string[]): Pick<Inflicts, 'then' | 'tally'> {
  const three = all.find((s) => /\bfails its saves three times\b/i.test(s));
  if (three) {
    const then = laterConditions([three]);
    return then ? { then, tally: 3 } : {};
  }
  const again = /\b(?:repeats? the sav(?:e|ing throw))\b/i;
  const nextTurn = /\b(?:at|until) the end of its next turn\b/i;
  const asks = all.findIndex((s) => again.test(s) && nextTurn.test(s));
  if (asks < 0) return {};
  const at = all.findIndex((s, i) => i >= asks && /\bsecond failure:|\bon a failure,|\bfails the second save\b/i.test(s));
  if (at < 0) return {};
  const tail = [all[at]!.replace(/^.*?(?:\bsecond failure:|\bon a failure,|\bfails the second save,?) ?/i, ''), ...all.slice(at + 1, at + 2)];
  const then = laterConditions(tail);
  const repeat = /\bat the (end|start) of each of its turns\b/i.exec(tail[0]!)?.[1]?.toLowerCase();
  const minute = roundsIn(/\bafter (\d+ minutes?), it succeeds\b/i.exec(all.slice(at).join(' '))?.[1]);
  return then ? { then: { ...then, ...(minute ? { rounds: minute } : {}), ...(repeat ? { repeat: repeat as 'end' | 'start' } : {}) } } : {};
}

const UNTIL = ['end_of_target_turn', 'start_of_target_turn', 'end_of_source_turn', 'start_of_source_turn'] as const;

/** Data from a file or another player: known conditions and sane numbers only, or an error text. */
export function cleanInflicts(raw: unknown): { value: Inflicts } | { error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: '"inflicts" must be an object' };
  const r = raw as Record<string, unknown>;
  const conditions = (Array.isArray(r.conditions) ? r.conditions.slice(0, 20) : []).flatMap((x) => INFLICTABLE_CONDITIONS.filter((c) => typeof x === 'string' && c.toLowerCase() === x.trim().toLowerCase()));
  let turnDamage: Inflicts['turnDamage'];
  if (r.turnDamage !== undefined) {
    const td = (typeof r.turnDamage === 'object' && r.turnDamage !== null ? r.turnDamage : {}) as Record<string, unknown>;
    const dice = typeof td.dice === 'string' ? td.dice.trim() : '';
    const type = typeof td.type === 'string' ? td.type.trim().toLowerCase() : '';
    const when = td.when === 'start' || td.when === 'end' ? td.when : undefined;
    if (!dice || !type || !when) return { error: '"inflicts.turnDamage" needs dice, type, and when ("start" or "end")' };
    turnDamage = { dice, type, when };
  }
  if (conditions.length === 0 && !turnDamage) return { error: '"inflicts.conditions" needs at least one known condition' };
  const whole = (v: unknown, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= max ? v : undefined);
  let save: Inflicts['save'];
  if (r.save !== undefined) {
    const s = (typeof r.save === 'object' && r.save !== null ? r.save : {}) as Record<string, unknown>;
    const ability = Object.values(ABILITIES).find((a) => a === s.ability);
    const dc = whole(s.dc, 40);
    // without its save the condition would always land: drop it all
    if (!ability || !dc) return { error: '"inflicts.save" needs an ability and a DC from 1 to 40' };
    save = { ability, dc };
  }
  const rounds = whole(r.rounds, 1_000_000);
  const later = (v: unknown): LaterCondition | undefined => {
    const inner = typeof v === 'object' && v !== null ? cleanInflicts({ conditions: (v as Inflicts).conditions, rounds: (v as Inflicts).rounds, endsOnDamage: (v as Inflicts).endsOnDamage }) : undefined;
    if (!inner || !('value' in inner)) return undefined;
    return {
      ...inner.value,
      ...((v as LaterCondition).permanentOnExpire === true ? { permanentOnExpire: true } : {}),
    };
  };
  const then = later(r.then);
  const thenRepeat = (r.then as Inflicts | undefined)?.repeat;
  const by5 = later(r.by5);
  const tally = whole(r.tally, 9);
  const until = UNTIL.find((u) => u === r.until);
  const maxSize = typeof r.maxSize === 'string' ? SIZES.find((s) => s.toLowerCase() === (r.maxSize as string).trim().toLowerCase()) : undefined;
  return {
    value: {
      conditions: [...new Set(conditions)],
      ...(save ? { save } : {}),
      ...(rounds ? { rounds } : {}),
      ...(until ? { until } : {}),
      ...(r.repeat === 'end' || r.repeat === 'start' ? { repeat: r.repeat } : {}),
      ...(r.endsOnDamage === true ? { endsOnDamage: true } : {}),
      ...(maxSize ? { maxSize } : {}),
      ...(r.concentration === true ? { concentration: true } : {}),
      ...(then ? { then: { ...then, ...(thenRepeat === 'end' || thenRepeat === 'start' ? { repeat: thenRepeat } : {}) } } : {}),
      ...(then && tally ? { tally } : {}),
      ...(by5 ? { by5 } : {}),
      ...(turnDamage ? { turnDamage } : {}),
    },
  };
}

const spellCache = new Map<string, Inflicts | null>();

/** For the resolver: a sheet entry's save activity, read from the whole entry (duration and concentration too). Cached by text. */
export function inflictsOfItem(item: { category: string; entries: unknown[]; duration?: string; concentration?: boolean }, activity: Activity): Inflicts | null {
  if (activity.inflicts) return activity.inflicts;
  if (activity.type !== 'save' || !activity.saveAbility || item.category === 'weapon') return null;
  const text = [activity.description ?? '', ...item.entries.filter((x): x is string => typeof x === 'string')].join(' ');
  const key = `${item.duration ?? ''}|${item.concentration ? 1 : 0}|${text}`;
  const known = spellCache.get(key);
  if (known !== undefined) return known;
  const read = inflictsFromText(text, 'save', { ...(item.duration ? { duration: item.duration } : {}), ...(item.concentration ? { concentration: true } : {}) });
  if (spellCache.size > 2000) spellCache.clear();
  spellCache.set(key, read);
  return read;
}

const affectsCache = new Map<string, Affects | null>();

/** For the resolver: whom a sheet entry's save works on. Cached by text. */
export function affectsOfItem(item: { category: string; entries: unknown[] }, activity: Activity): Affects | null {
  if (activity.affects) return activity.affects;
  if (activity.type !== 'save' || !activity.saveAbility || item.category === 'weapon') return null;
  const text = [activity.description ?? '', ...item.entries.filter((x): x is string => typeof x === 'string')].join(' ');
  const known = affectsCache.get(text);
  if (known !== undefined) return known;
  if (affectsCache.size > 2000) affectsCache.clear();
  const read = affectsFromText(text, 'save');
  affectsCache.set(text, read);
  return read;
}

/** What an activity puts on its targets: its own data first, else its text. */
export function inflictsOf(activity: Activity): Inflicts | null {
  if (activity.inflicts) return activity.inflicts;
  if (activity.type !== 'save' && activity.type !== 'attack') return null;
  // a weapon on a sheet: what its text offers (a mastery, a charge to spend) is the player's choice
  if (activity.type === 'attack' && 'parentItemId' in activity) return null;
  return activity.description ? inflictsFromText(activity.description, activity.type) : null;
}
