import type { Ruleset } from '../types/core';

/** The two editions an import can ask about. `homebrew` is only ever read from a file that names it. */
export type ChoosableRuleset = '2014' | '2024';

export interface RulesetSuggestion {
  /** null = no clear sign (nothing found, or the signs disagree). */
  ruleset: ChoosableRuleset | null;
  /** One short sentence for the import preview. */
  reason: string;
}

/** What a file shows about its edition. Strong signs decide; weak signs are only mentioned. */
export interface RulesetSignals {
  strong2024: string[];
  strong2014: string[];
  weak2024: string[];
  weak2014: string[];
}

const emptySignals = (): RulesetSignals => ({ strong2024: [], strong2014: [], weak2024: [], weak2014: [] });

export const MASTERY_WORDS = ['Cleave', 'Graze', 'Nick', 'Push', 'Sap', 'Slow', 'Topple', 'Vex'] as const;

/** Class features that exist only in the 2024 rules (feats are no proof: Savage Attacker and others exist in both). */
const FEATURES_2024 = [/^weapon mastery\b/i];
/** A racial trait line "Ability Score Increase" exists only in the 2014 rules (2024 species have none). */
const FEATURES_2014 = [/^ability score increase$/i];

const SOURCE_2024 = /\b2024\b|\bXPHB\b|\bXDMG\b|\bXMM\b|PHB\s*['’]\s*24/i;
const SOURCE_LEGACY = /\b(?:PHB|XGE|TCE|VGM|MToF|SCAG|EGW)\b|Player'?s Handbook(?!.*2024)|Xanathar|Tasha/i;

/** "2024", "5.5e", "2014", "5.1" ... from an explicit edition / ruleset / rules field. */
export function editionFromText(text: unknown): ChoosableRuleset | null {
  if (typeof text !== 'string' && typeof text !== 'number') return null;
  const t = String(text).trim().toLowerCase();
  if (/(^|\D)2024(\D|$)|^5\.5(e)?$|\b5\.5e\b|\b5e\s*2024\b/.test(t)) return '2024';
  if (/(^|\D)2014(\D|$)|^5\.1$|\b5\.1\b/.test(t)) return '2014';
  return null;
}

function note(list: string[], text: string): void {
  if (!list.includes(text)) list.push(text);
}

function classifyFeatureName(name: string, signals: RulesetSignals): void {
  const n = name.trim();
  if (FEATURES_2024.some((re) => re.test(n))) note(signals.strong2024, `it lists the feature "${n}", which only exists in the 2024 rules`);
  else if (FEATURES_2014.some((re) => re.test(n))) note(signals.strong2014, `it lists the trait "${n}", which only exists in the 2014 rules`);
}

function classifySourceLabel(label: string, signals: RulesetSignals): void {
  const l = label.trim();
  if (!l) return;
  if (SOURCE_2024.test(l)) note(signals.strong2024, `a source is labelled "${l}" (2024 book)`);
  else if (SOURCE_LEGACY.test(l)) note(signals.weak2014, `a source is labelled "${l}" (older book, but 2024 sheets can use those too)`);
}

function masteryIn(text: string): string | undefined {
  return MASTERY_WORDS.find((m) => new RegExp(`\\b${m}\\b`, 'i').test(text));
}

/** Signs in the fillable fields of a D&D Beyond character sheet PDF (the same keys the importer reads). */
export function signalsFromDdbFields(fields: Record<string, string>): RulesetSignals {
  const signals = emptySignals();
  const keyOf = (k: string) => k.trim().toLowerCase();
  const keys = Object.keys(fields);

  for (const k of keys) {
    const v = (fields[k] ?? '').trim();
    if (!v) continue;
    const key = keyOf(k);
    if (/^(ruleset|edition|rules|rules ?version)$/.test(key)) {
      const e = editionFromText(v);
      if (e === '2024') note(signals.strong2024, `the file says its rules are "${v}"`);
      if (e === '2014') note(signals.strong2014, `the file says its rules are "${v}"`);
      continue;
    }
    if (/^wpn\s*notes\s*\d+$|^wpn\d+\s*notes$|^wpnnotes\d+$/.test(key)) {
      const m = masteryIn(v);
      // weak: D&D Beyond prints mastery names on 2014 sheets too (seen on a real one)
      if (m) note(signals.weak2024, `a weapon lists the mastery "${m}", but D&D Beyond prints those on 2014 sheets too`);
    }
    if (/^spellsource\d+$/.test(key)) classifySourceLabel(v, signals);
    if (/^features(?:and)?traits\d+$|^actions\d+$/.test(key)) {
      for (const line of v.split(/\r?\n/)) {
        const m = line.trim().match(/^\*\s+(.+?)(?:\s+•\s+(.+))?$/);
        if (!m?.[1]) continue;
        classifyFeatureName(m[1], signals);
        if (m[2]) classifySourceLabel(m[2], signals);
      }
    }
  }
  const hasSpecies = keys.some((k) => keyOf(k) === 'species' && (fields[k] ?? '').trim());
  const hasRace = keys.some((k) => keyOf(k) === 'race' && (fields[k] ?? '').trim());
  if (hasSpecies && !hasRace) note(signals.weak2024, 'the sheet has a "Species" field instead of "Race"');
  if (hasRace && !hasSpecies) note(signals.weak2014, 'the sheet has a "Race" field instead of "Species"');
  return signals;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Signs in a character JSON object that does not name a usable `ruleset` itself. */
export function signalsFromCharacterJson(raw: Obj): RulesetSignals {
  const signals = emptySignals();
  for (const field of ['edition', 'rules', 'rulesVersion', 'ruleset'] as const) {
    const e = editionFromText(raw[field]);
    if (e === '2024') note(signals.strong2024, `the file says ${field}: "${String(raw[field])}"`);
    if (e === '2014') note(signals.strong2014, `the file says ${field}: "${String(raw[field])}"`);
  }
  const items: Obj[] = Array.isArray(raw.items) ? raw.items.filter(isObj) : [];
  const withRuleset = items.filter((i) => i.ruleset === '2014' || i.ruleset === '2024');
  const n2024 = withRuleset.filter((i) => i.ruleset === '2024').length;
  const n2014 = withRuleset.length - n2024;
  if (withRuleset.length >= 2 && n2024 === withRuleset.length) note(signals.strong2024, `all ${n2024} of its items are 2024 entries`);
  if (withRuleset.length >= 2 && n2014 === withRuleset.length) note(signals.strong2014, `all ${n2014} of its items are 2014 entries`);
  const mastered = items.find((i) => typeof i.weaponMastery === 'string' && i.weaponMastery);
  if (mastered) note(signals.weak2024, `a weapon has the mastery "${String(mastered.weaponMastery)}", which 2014 sheets can show too`);
  for (const i of items) {
    if (typeof i.name === 'string' && (i.category === 'feature' || i.category === 'feat')) classifyFeatureName(i.name, signals);
    if (typeof i.source === 'string') classifySourceLabel(i.source, signals);
  }
  const hasSpecies = typeof raw.species === 'string' && raw.species.trim() !== '';
  const hasRace = typeof raw.race === 'string' && raw.race.trim() !== '';
  if (hasRace && !hasSpecies) note(signals.weak2014, 'the file has a "race" field instead of "species"');
  return signals;
}

const sentence = (parts: string[]): string => {
  const text = parts.slice(0, 2).join('; ');
  const more = parts.length > 2 ? ` (and ${parts.length - 2} more)` : '';
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${more}.`;
};

/**
 * Only strong signs decide. Strong signs for both editions, or only weak ones, or none, mean "no clear sign":
 * a wrong guess silently changes weapons, spells, slots and limits, so an unsure answer asks the player.
 */
export function suggestFromSignals(signals: RulesetSignals): RulesetSuggestion {
  const has2024 = signals.strong2024.length > 0;
  const has2014 = signals.strong2014.length > 0;
  if (has2024 && has2014) {
    return { ruleset: null, reason: `The signs disagree: ${signals.strong2024[0]}, but ${signals.strong2014[0]}.` };
  }
  if (has2024) return { ruleset: '2024', reason: sentence(signals.strong2024) };
  if (has2014) return { ruleset: '2014', reason: sentence(signals.strong2014) };
  const weak = [...signals.weak2024, ...signals.weak2014];
  if (weak.length > 0) return { ruleset: null, reason: `No clear sign. Only a weak one: ${weak[0]}.` };
  return { ruleset: null, reason: 'No clear sign of which rules this sheet uses.' };
}

export function suggestRulesetFromDdbFields(fields: Record<string, string>): RulesetSuggestion {
  return suggestFromSignals(signalsFromDdbFields(fields));
}

export function suggestRulesetFromCharacterJson(raw: Obj): RulesetSuggestion {
  return suggestFromSignals(signalsFromCharacterJson(raw));
}

/** One answer for several characters: used only when every suggestion agrees. */
export function combineSuggestions(list: readonly RulesetSuggestion[]): RulesetSuggestion {
  const first = list[0];
  if (!first) return { ruleset: null, reason: 'No clear sign of which rules these characters use.' };
  if (list.length === 1) return first;
  const distinct = new Set(list.map((s) => s.ruleset));
  if (distinct.size === 1 && first.ruleset) return { ruleset: first.ruleset, reason: `All ${list.length} characters point to ${first.ruleset}. ${first.reason}` };
  if (distinct.size > 1 && list.some((s) => s.ruleset)) return { ruleset: null, reason: 'The characters point to different rules.' };
  return { ruleset: null, reason: 'No clear sign of which rules these characters use.' };
}

/** True when a file names its own edition in a form the app accepts: no question needed. */
export function namesItsRuleset(value: unknown): value is Ruleset {
  return value === '2014' || value === '2024' || value === 'homebrew';
}
