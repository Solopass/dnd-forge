import type { CompendiumEntity } from '../types/compendium';
import type { Ruleset } from '../types/core';
import { normalizeEntityName } from './compendium-dedupe';

const SRD_CLASS_NAMES = [
  'artificer', 'barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin',
  'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard',
];

function featureText(e: CompendiumEntity): string {
  return `${e.name} ${e.entries.join(' ')}`.toLowerCase();
}

/**
 * The class a built-in feature belongs to. The SRD feature data has no class field, so count the
 * class names in the text. A class named only as the source of spells ("two Cleric cantrips",
 * "Druid spell lists") does not count: Paladin Fighting Style and Bard Magical Secrets say so.
 */
export function dominantClassOf(e: CompendiumEntity, extraClassNames: string[] = []): string | null {
  const names = [...new Set([...SRD_CLASS_NAMES, ...extraClassNames.map((n) => n.toLowerCase())])];
  const text = featureText(e);
  // a class named as a list of spell sources: "Cleric cantrips", "Cleric, Druid, and Wizard spell lists"
  const spellSource = /^(?:,|\s+and|\s+or|\s+[a-z]+(?:,|\s+and|\s+or))*\s+(?:cantrips?|spells?|spell\s+lists?)/;
  let best: string | null = null;
  let bestCount = 0;
  let bestPos = Infinity;
  for (const n of names) {
    const re = new RegExp(String.raw`\b${n.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)}\b`, 'g');
    let count = 0;
    let first = Infinity;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const after = text.slice(m.index + n.length);
      if (spellSource.test(after) || /^\s+class['\u2019]s/.test(after)) continue;
      // "whenever you gain a Paladin level" says whose feature this is
      count += /^\s+levels?/.test(after) ? 3 : 1;
      first = Math.min(first, m.index);
    }
    if (count > bestCount || (count === bestCount && count > 0 && first < bestPos)) {
      best = n;
      bestCount = count;
      bestPos = first;
    }
  }
  return best;
}

export interface LevelUpFeatureQuery {
  selectedClass: string;
  subclass: string;
  ownedIds: ReadonlySet<string>;
  ruleset: Ruleset;
  /** Show every class's and ruleset's features (the visible switch). */
  showAll: boolean;
  limit?: number;
}

/** Features offered on the Level-Up dialog: the class being levelled, the sheet's ruleset, one per name. */
export function classFeaturesFor(entities: CompendiumEntity[], q: LevelUpFeatureQuery): CompendiumEntity[] {
  const cls = q.selectedClass.toLowerCase();
  const sub = q.subclass.toLowerCase();
  const rows = entities.filter((e) => {
    if (e.category !== 'feature' || q.ownedIds.has(e.id)) return false;
    if (!q.showAll && e.ruleset !== q.ruleset && e.ruleset !== 'homebrew') return false;
    const text = featureText(e);
    if (sub && text.includes(sub)) return true;
    if (q.showAll) return text.includes(cls);
    const owner = dominantClassOf(e, [q.selectedClass]);
    return owner === cls;
  });
  // the 2014 and 2024 copies of a feature share a name: keep the sheet's ruleset copy when there is one.
  // Same-ruleset entries that share a name (five "Domain Spells") all stay.
  const hasOwn = new Set(rows.filter((e) => e.ruleset === q.ruleset).map((e) => normalizeEntityName(e.name)));
  const folded = rows.filter((e) => e.ruleset === q.ruleset || !hasOwn.has(normalizeEntityName(e.name)));
  return folded.slice(0, q.limit ?? 24);
}
