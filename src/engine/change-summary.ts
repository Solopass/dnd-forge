import type { RawCharacterState } from '../types/character';
import { applyRestRecovery } from './rules-math';

/** What a rest or a level-up changed, in words: a short headline for a toast and one line per change for the log. */
export interface ChangeSummary {
  headline: string;
  lines: string[];
}

const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/**
 * What a rest gave back. `before` is the character as the rest began, `after` the result of `applyRestRecovery`.
 * Pure: only compares the two.
 */
export function summarizeRest(
  before: RawCharacterState,
  after: RawCharacterState,
  restType: 'short_rest' | 'long_rest'
): ChangeSummary {
  const label = restType === 'long_rest' ? 'Long rest' : 'Short rest';
  const lines: string[] = [];
  const short: string[] = [];

  const hpGain = after.hp.current - before.hp.current;
  if (hpGain > 0) {
    lines.push(`HP ${before.hp.current} → ${after.hp.current} (+${hpGain})`);
    short.push(`+${hpGain} HP`);
  }

  let slotsBack = 0;
  let poolsBack = 0;
  const beforePools = new Map(before.resources.map((p) => [p.id, p]));
  for (const pool of after.resources) {
    const was = beforePools.get(pool.id);
    if (!was || pool.current <= was.current) continue;
    lines.push(`${pool.name} ${was.current} → ${pool.current}`);
    if (pool.isAutoSpellSlot) slotsBack += pool.current - was.current;
    else poolsBack += 1;
  }
  if (slotsBack > 0) short.push(`${plural(slotsBack, 'spell slot')} back`);
  if (poolsBack > 0) short.push(`${plural(poolsBack, 'pool')} refilled`);

  if (after.exhaustion < before.exhaustion) {
    lines.push(`Exhaustion ${before.exhaustion} → ${after.exhaustion}`);
    short.push('exhaustion -1');
  }

  const afterItems = new Map(after.items.map((i) => [i.id, i]));
  const ended = before.items.filter((i) => i.effectActive && !afterItems.get(i.id)?.effectActive).map((i) => i.name);
  if (ended.length > 0) {
    lines.push(`Ended: ${ended.join(', ')}`);
    short.push(`${ended.join(', ')} ended`);
  }

  if (before.deathSaves.successes > 0 || before.deathSaves.failures > 0) {
    lines.push('Death saves cleared');
  }

  if (lines.length === 0) {
    return { headline: `${label}: nothing to regain.`, lines: [] };
  }
  return { headline: `${label}: ${short.length > 0 ? short.join(', ') : lines[0]}.`, lines };
}

/** What each kind of rest would give back right now. */
export interface RestPreviews {
  short: ChangeSummary;
  long: ChangeSummary;
}

export function previewBothRests(char: RawCharacterState): RestPreviews {
  return { short: previewRest(char, 'short_rest'), long: previewRest(char, 'long_rest') };
}

/** What a rest would give back, without doing it: dry-runs `applyRestRecovery` and summarizes it. Pure. */
export function previewRest(char: RawCharacterState, restType: 'short_rest' | 'long_rest'): ChangeSummary {
  return summarizeRest(char, applyRestRecovery(char, restType), restType);
}

/** The one-line "Will restore: ..." text for a rest preview, or "Nothing to restore". */
export function restPreviewText(preview: ChangeSummary): string {
  return preview.lines.length > 0 ? `Will restore: ${preview.lines.join(' · ')}` : 'Nothing to restore';
}

/** The rest preview lines worth showing: only a rest that would restore something. Empty when neither would. */
export function restPreviewRows(previews: RestPreviews): { label: 'Short' | 'Long'; text: string }[] {
  const rows: { label: 'Short' | 'Long'; text: string }[] = [];
  if (previews.short.lines.length > 0) rows.push({ label: 'Short', text: restPreviewText(previews.short) });
  if (previews.long.lines.length > 0) rows.push({ label: 'Long', text: restPreviewText(previews.long) });
  return rows;
}

/**
 * What a level-up gave. `before` is the character as it was, `after` the levelled character with its automatic
 * pools already brought in line (`withSyncedPools`), so new spell slots and class resources show. Pure.
 */
export function summarizeLevelUp(before: RawCharacterState, after: RawCharacterState): ChangeSummary {
  const lines: string[] = [];
  const classBits: string[] = [];

  for (const cls of after.classes) {
    const was = before.classes.find((c) => c.className.toLowerCase() === cls.className.toLowerCase());
    if (!was) {
      lines.push(`New class: ${cls.className} ${cls.level}`);
      classBits.push(`${cls.className} ${cls.level}`);
    } else if (cls.level !== was.level) {
      lines.push(`${cls.className} ${was.level} → ${cls.level}`);
      classBits.push(`${cls.className} ${cls.level}`);
    }
    if (cls.subclassName && cls.subclassName !== was?.subclassName) lines.push(`Subclass: ${cls.subclassName}`);
  }

  const short: string[] = [];
  const hpGain = after.hp.max - before.hp.max;
  if (hpGain !== 0) {
    lines.push(`Max HP ${before.hp.max} → ${after.hp.max} (${hpGain > 0 ? '+' : ''}${hpGain})`);
    short.push(`${hpGain > 0 ? '+' : ''}${hpGain} HP`);
  }

  const abilityBits = ABILITY_KEYS.flatMap((k) => {
    const delta = (after.bonusAbilities[k] ?? 0) - (before.bonusAbilities[k] ?? 0);
    return delta !== 0 ? [`${k.toUpperCase()} ${delta > 0 ? '+' : ''}${delta}`] : [];
  });
  if (abilityBits.length > 0) {
    lines.push(`Ability scores: ${abilityBits.join(', ')}`);
    short.push(abilityBits.join(', '));
  }

  const hadIds = new Set(before.items.map((i) => i.id));
  const gained = after.items.filter((i) => !hadIds.has(i.id));
  const spells = gained.filter((i) => i.category === 'spell').map((i) => i.name);
  const features = gained.filter((i) => i.category !== 'spell').map((i) => i.name);
  if (features.length > 0) {
    lines.push(`New features: ${features.join(', ')}`);
    short.push(features.length <= 2 ? features.join(', ') : plural(features.length, 'new feature'));
  }
  if (spells.length > 0) {
    lines.push(`New spells: ${spells.join(', ')}`);
    short.push(plural(spells.length, 'new spell'));
  }

  const beforePools = new Map(before.resources.map((p) => [p.id, p]));
  for (const pool of after.resources) {
    const was = beforePools.get(pool.id);
    if (!was) lines.push(`New: ${pool.name} (${pool.max})`);
    else if (pool.max > was.max) lines.push(`${pool.name} ${was.max} → ${pool.max}`);
  }

  const expertise = Object.entries(after.skillProficiencies ?? {})
    .filter(([skill, level]) => level === 2 && (before.skillProficiencies as Record<string, number | undefined>)?.[skill] !== 2)
    .map(([skill]) => skill);
  if (expertise.length > 0) lines.push(`Expertise: ${expertise.join(', ')}`);

  const who = classBits.length > 0 ? classBits.join(', ') : 'Level up';
  return {
    headline: `${after.name}: ${who}${short.length > 0 ? ` (${short.join(', ')})` : ''}.`,
    lines,
  };
}
