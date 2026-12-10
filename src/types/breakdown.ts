/** Pure types for "where does this number come from": the parts a resolved number is made of. */

export type BreakdownPartKind = 'base' | 'add' | 'set' | 'min' | 'override';

export interface BreakdownSource {
  kind: 'item' | 'class' | 'species' | 'background' | 'asi' | 'feat' | 'rule' | 'condition' | 'manual';
  name: string;
  /** The sheet item, so the card can name it (and later link to it). */
  itemId?: string;
}

export interface BreakdownPart {
  kind: BreakdownPartKind;
  /** "Base score", "DEX", "Chain Mail", "Belt of Hill Giant Strength". */
  label: string;
  /** The rule's own number: +1, "sets 21", "at least 16". */
  value: number;
  /** How much it actually moved the total (0 when it lost). */
  applied: number;
  /** "max +2", "proficiency bonus". */
  detail?: string;
  /** Shown instead of the signed value (dice: "2d6"). */
  display?: string;
  /** Why it did nothing ("your score is already higher"): shown greyed out, counts 0. */
  ignored?: string;
  source?: BreakdownSource;
  /** The `StatModifier` id this part folds into when the number is rebuilt as an `OverridableStat`. */
  modId?: string;
  /** The `StatModifier.source` text of that modifier (default: the label). */
  modSource?: string;
}

export interface StatBreakdown {
  label: string;
  parts: BreakdownPart[];
  /** Always the sum of every part's `applied`. */
  total: number;
  unit?: 'ft' | 'lb';
  /** One extra line under the total ("Modifier +3"). */
  note?: string;
}
