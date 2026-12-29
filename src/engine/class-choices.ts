import { CompendiumEntity } from '../types/compendium';
import { RawCharacterState } from '../types/character';
import { Ruleset, SkillKey } from '../types/core';
import { normalizeEntityName } from './compendium-dedupe';
import { normalizeEdition } from './edition-rules';

/**
 * Per-level class choices: how many fighting styles, invocations, metamagic options or expertise
 * skills a class gains at a level, and which compendium entries can fill the slots.
 *
 * Counts are the NEW picks gained at that level (not the running total). The numbers come from the
 * SRD 5.1 / 5.2 class features and tables; see `needs a check` notes next to each table.
 */

export type ChoiceKind = 'fighting-style' | 'invocation' | 'metamagic' | 'expertise';

export interface ChoiceSlot {
  kind: ChoiceKind;
  /** Picks gained (at one level) or in total (for `choiceSlotsUpToLevel`). */
  count: number;
  label: string;
  hint: string;
}

type GainTable = Record<number, number>;
type RulesetGains = { '2014': GainTable; '2024': GainTable };

const SAME = (t: GainTable): RulesetGains => ({ '2014': t, '2024': t });

/** kind -> lower-case class name -> gains by ruleset. */
const GAINS: Record<ChoiceKind, Record<string, RulesetGains>> = {
  'fighting-style': {
    fighter: SAME({ 1: 1 }),
    paladin: SAME({ 2: 1 }),
    ranger: SAME({ 2: 1 }),
  },
  metamagic: {
    // 2014: two at level 3, one more at 10 and 17 (SRD 5.1 text). 2024: two at level 2, two more at 10 and 17 (SRD 5.2 text).
    sorcerer: { '2014': { 3: 2, 10: 1, 17: 1 }, '2024': { 2: 2, 10: 2, 17: 2 } },
  },
  invocation: {
    // Invocations Known column. 2014: 2,2,3,3,4,4,5,5,6,6,6,7,7,7,8... gains at 2,5,7,9,12,15,18.
    // 2024: 1 at level 1 (SRD 5.2 text), then the Warlock table: 3,3,3,5,5,6,6,7,7,7,8,8,8,9,9,9,10 (checked against the SRD 5.2 table).
    warlock: {
      '2014': { 2: 2, 5: 1, 7: 1, 9: 1, 12: 1, 15: 1, 18: 1 },
      '2024': { 1: 1, 2: 2, 5: 2, 7: 1, 9: 1, 12: 1, 15: 1, 18: 1 },
    },
  },
  expertise: {
    rogue: SAME({ 1: 2, 6: 2 }),
    bard: { '2014': { 3: 2, 10: 2 }, '2024': { 2: 2, 9: 2 } },
    // 2024: Deft Explorer gives one Expertise at level 2, then two more at level 9 (SRD 5.2 text).
    ranger: { '2014': {}, '2024': { 2: 1, 9: 2 } },
  },
};

const LABELS: Record<ChoiceKind, { label: string; hint: string }> = {
  'fighting-style': { label: 'Fighting Style', hint: 'Choose a fighting style.' },
  invocation: { label: 'Eldritch Invocations', hint: 'Choose eldritch invocations.' },
  metamagic: { label: 'Metamagic', hint: 'Choose Metamagic options.' },
  expertise: { label: 'Expertise', hint: 'Pick skills you are already proficient in; their bonus doubles.' },
};

const KINDS = Object.keys(GAINS) as ChoiceKind[];

function gainsFor(kind: ChoiceKind, className: string, ruleset: Ruleset): GainTable {
  const row = GAINS[kind][className.trim().toLowerCase()];
  if (!row) return {};
  return row[normalizeEdition(ruleset)];
}

/** Choices a class gains on reaching `newLevel` (empty when none). */
export function choiceSlotsForLevel(className: string, newLevel: number, ruleset: Ruleset): ChoiceSlot[] {
  const out: ChoiceSlot[] = [];
  for (const kind of KINDS) {
    const count = gainsFor(kind, className, ruleset)[newLevel] ?? 0;
    if (count > 0) out.push({ kind, count, ...LABELS[kind] });
  }
  return out;
}

/** Everything a class has gained from level 1 to `level` (used when creating a character above level 1). */
export function choiceSlotsUpToLevel(className: string, level: number, ruleset: Ruleset): ChoiceSlot[] {
  const out: ChoiceSlot[] = [];
  for (const kind of KINDS) {
    let count = 0;
    for (const [lvl, n] of Object.entries(gainsFor(kind, className, ruleset))) {
      if (Number(lvl) <= level) count += n;
    }
    if (count > 0) out.push({ kind, count, ...LABELS[kind] });
  }
  return out;
}

/** The option key an entity fills for a choice kind (e.g. "archery"), or null when it is not an option. */
export function choiceOptionKey(kind: ChoiceKind, e: Pick<CompendiumEntity, 'id' | 'name' | 'category' | 'feat'>): string | null {
  if (e.category !== 'feature' && e.category !== 'feat') return null;
  if (kind === 'fighting-style') {
    // a feat typed `fighting_style` (SRD 5.2 "Archery", a pack's own style) is an option under its plain name;
    // the "Fighting Style: X" name stays as the fallback for entries without feat data
    const m = /^fighting style:\s*(.+)$/i.exec(e.name);
    if (m) return normalizeEntityName(m[1] ?? '');
    return e.feat?.type === 'fighting_style' ? normalizeEntityName(e.name) : null;
  }
  if (kind === 'invocation') {
    const m = /^(?:eldritch )?invocation:\s*(.+)$/i.exec(e.name);
    return m ? normalizeEntityName(m[1] ?? '') : null;
  }
  if (kind === 'metamagic') {
    const m = /^metamagic:\s*(.+)$/i.exec(e.name);
    return m ? normalizeEntityName(m[1] ?? '') : null;
  }
  return null;
}

/**
 * Entries that can fill a slot, one per option (the copy matching the sheet's ruleset wins), minus
 * options the sheet already has. Sorted by name.
 */
export function choiceOptions(
  kind: Exclude<ChoiceKind, 'expertise'>,
  pool: CompendiumEntity[],
  sheet: Pick<RawCharacterState, 'items' | 'ruleset'>
): CompendiumEntity[] {
  const ownedKeys = new Set<string>();
  const ownedIds = new Set(sheet.items.map((i) => i.id));
  for (const it of sheet.items) {
    const k = choiceOptionKey(kind, it);
    if (k) ownedKeys.add(k);
  }
  const best = new Map<string, CompendiumEntity>();
  for (const e of pool) {
    const key = choiceOptionKey(kind, e);
    if (!key || ownedKeys.has(key) || ownedIds.has(e.id)) continue;
    const cur = best.get(key);
    // the sheet's ruleset wins; between two copies of that ruleset the one with rules data (modifiers) wins
    const better = cur && cur.ruleset === e.ruleset && !cur.modifiers?.length && !!e.modifiers?.length;
    if (!cur || (cur.ruleset !== sheet.ruleset && e.ruleset === sheet.ruleset) || better) best.set(key, e);
  }
  return Array.from(best.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/** Skills a sheet can take Expertise in: proficient (1) and not already doubled. */
export function expertiseOptions(skillProficiencies: Record<SkillKey, 0 | 0.5 | 1 | 2>): SkillKey[] {
  return (Object.keys(skillProficiencies) as SkillKey[]).filter((s) => skillProficiencies[s] === 1);
}

/** Totals picked per kind, for "n of m chosen" readouts. */
export interface ChoiceSelection {
  entityIds: string[];
  expertiseSkills: SkillKey[];
}

export function pickedCount(slot: ChoiceSlot, pool: CompendiumEntity[], sel: ChoiceSelection): number {
  if (slot.kind === 'expertise') return sel.expertiseSkills.length;
  const picked = new Set(sel.entityIds);
  return pool.filter((e) => picked.has(e.id) && choiceOptionKey(slot.kind, e) !== null).length;
}
