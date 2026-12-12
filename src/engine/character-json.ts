import type { RawCharacterState } from '../types/character';
import type { CompendiumEntity } from '../types/compendium';
import { normalizeIncomingCharacter, type ClassLookup } from './character-adapter';
import { getClassDefinition } from './classes';
import { suggestRulesetFromCharacterJson, type ChoosableRuleset, type RulesetSuggestion } from './ruleset-suggestion';

export type CharacterJsonResult =
  | {
      ok: true;
      character: RawCharacterState;
      warnings: string[];
      /** The file named its own ruleset (2014, 2024 or homebrew): no question needed. */
      rulesetNamed: boolean;
      /** Only when `rulesetNamed` is false: what the file's content suggests. */
      suggestion?: RulesetSuggestion;
    }
  | { ok: false; reason: string };

export interface CharacterJsonOptions {
  /** Looks up the gear, features and spells a simple-shape file lists (by id or by name). Without it they are skipped. */
  resolveEntity?: (ref: string) => CompendiumEntity | undefined;
  classLookup?: ClassLookup;
  /** Ruleset for a file that names none (the player's answer); default 2014. */
  fallbackRuleset?: ChoosableRuleset;
}

/** Parses a character JSON file's text; on failure says why, so the UI can report it. */
export function parseCharacterJson(text: string, opts: CharacterJsonOptions = {}): CharacterJsonResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: `not valid JSON (${detail})` };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'the file is not a single character object' };
  }
  const obj = parsed as Record<string, unknown>;
  const missing: string[] = [];
  if (typeof obj.name !== 'string' || !obj.name.trim()) missing.push('name');
  if (!Array.isArray(obj.classes)) missing.push('classes');
  if (missing.length > 0) {
    return { ok: false, reason: `missing ${missing.join(' and ')}, so it does not look like a character export` };
  }
  const res = normalizeIncomingCharacter(obj, opts.resolveEntity ?? (() => undefined), opts.classLookup ?? getClassDefinition, undefined, opts.fallbackRuleset ?? '2014');
  if (!res.character) return { ok: false, reason: `not a usable character: ${res.problems.join('; ')}` };
  const rulesetNamed = res.rulesetNamed === true;
  return {
    ok: true,
    character: res.character,
    warnings: res.warnings,
    rulesetNamed,
    ...(rulesetNamed ? {} : { suggestion: suggestRulesetFromCharacterJson(obj) }),
  };
}
