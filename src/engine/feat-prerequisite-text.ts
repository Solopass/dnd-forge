// Reads the "Prerequisite: ..." line of a feat written as plain text (Free5e, Markdown, homebrew) into FeatMeta data. Pure.
import type { FeatPrerequisite } from '../types/compendium';
import type { AbilityKey } from '../types/core';
import type { FeatProficiency, FeatType } from './content-vocabulary';

const ABILITY_WORDS: Record<string, AbilityKey> = {
  strength: 'str', str: 'str', dexterity: 'dex', dex: 'dex', constitution: 'con', con: 'con',
  intelligence: 'int', int: 'int', wisdom: 'wis', wis: 'wis', charisma: 'cha', cha: 'cha',
};

const ABILITY_RE = '(strength|dexterity|constitution|intelligence|wisdom|charisma|str|dex|con|int|wis|cha)';

/** The text after "Prerequisite(s):", or "Prerequisite: " in italics / bold ("*Prerequisite: Strength 13*"), up to the end of the line. */
export function findPrerequisiteLine(entries: readonly string[]): string | undefined {
  for (const e of entries) {
    const m = e.match(/(?:^|[\s*_>(])prerequisites?\s*[:\-]\s*\**\s*([^\n]*)/i);
    if (m?.[1]) return m[1].replace(/[*_)]+\s*$/g, '').trim();
  }
  return undefined;
}

/** The feat type named in a 2024 heading line such as "General Feat (Prerequisite: Level 4+)". */
export function featTypeFromText(text: string): FeatType | undefined {
  const t = text.toLowerCase();
  if (/epic boon/.test(t)) return 'epic_boon';
  if (/fighting style/.test(t)) return 'fighting_style';
  if (/origin feat/.test(t)) return 'origin';
  if (/general feat/.test(t)) return 'general';
  return undefined;
}

/**
 * "Strength 13 or higher", "Strength or Dexterity 13+", "Level 4+", "4th level", "the ability to cast at least one spell",
 * "Spellcasting or Pact Magic feature", "Proficiency with medium armor". Parts it does not know stay in `text`.
 */
export function parseFeatPrerequisiteText(raw: string): FeatPrerequisite | undefined {
  const text = raw.replace(/\s+/g, ' ').trim().replace(/[.;]$/, '');
  if (!text || /^none$/i.test(text)) return undefined;
  const pre: FeatPrerequisite = { text: text.slice(0, 200) };
  const lvl = text.match(/\blevel\s+(\d{1,2})\b\+?/i) ?? text.match(/(?<!spells? of )\b(\d{1,2})(?:st|nd|rd|th)[- ]level\b/i);
  if (lvl?.[1]) {
    const n = Number(lvl[1]);
    if (n >= 1 && n <= 20) pre.level = n;
  }
  // "Strength or Dexterity 13", "Dexterity 13 or Strength 13", "Strength 13 or higher"
  const anyOf: { ability: AbilityKey; min: number }[] = [];
  const grouped = text.match(new RegExp(`${ABILITY_RE}((?:\\s*(?:,|or|and|/)\\s*${ABILITY_RE})*)\\s*(?:score of\\s*)?(\\d{1,2})\\b`, 'i'));
  if (grouped?.[1] && grouped[3] && !/level/i.test(text.slice(Math.max(0, (grouped.index ?? 0) - 6), grouped.index))) {
    const min = Number(grouped[grouped.length - 1]);
    const names = [grouped[1], ...(grouped[2] ?? '').split(/,|\bor\b|\band\b|\//i).map((s) => s.trim()).filter(Boolean)];
    for (const n of names) {
      const a = ABILITY_WORDS[n.toLowerCase()];
      if (a && min >= 1 && min <= 30 && !anyOf.some((x) => x.ability === a)) anyOf.push({ ability: a, min });
    }
  }
  for (const m of text.matchAll(new RegExp(`${ABILITY_RE}\\s*(\\d{1,2})\\b`, 'ig'))) {
    const a = ABILITY_WORDS[(m[1] ?? '').toLowerCase()];
    const min = Number(m[2]);
    if (a && min >= 1 && min <= 30 && !anyOf.some((x) => x.ability === a)) anyOf.push({ ability: a, min });
  }
  if (anyOf.length > 0) pre.abilities = { anyOf: anyOf.slice(0, 6) };
  if (/ability to cast|cast at least one spell|spellcasting|pact magic/i.test(text)) pre.spellcasting = true;
  const prof: FeatProficiency | undefined = /proficien\w* with (?:the )?(light|medium|heavy) armor/i.test(text)
    ? (`${(text.match(/(light|medium|heavy) armor/i)?.[1] ?? '').toLowerCase()}_armor` as FeatProficiency)
    : /proficien\w* with (?:the )?shields?/i.test(text)
    ? 'shield'
    : /proficien\w* with martial weapons/i.test(text)
    ? 'martial_weapons'
    : undefined;
  if (prof) pre.proficiency = prof;
  return pre;
}
