import type { CompendiumEntity } from '../types/compendium';
import { acFormulaBlocker, isEntityActive, modifierConditionMet, wornContextOf } from './rules-math';
import { spellEffectOf } from './spell-effects';

/** Does this sheet item change any number by itself? Plain gear with no modifiers, AC or weapon data never does. */
function doesSomething(item: CompendiumEntity): boolean {
  if (item.category === 'armor' || item.category === 'shield' || item.category === 'weapon') return true;
  if (item.category === 'spell') return spellEffectOf(item) !== undefined;
  return Boolean(item.modifiers?.length || item.acFormula || item.acFlatBonus || item.magicBonus);
}

/**
 * Why a sheet item is not changing the character's numbers right now, in short phrases ("not equipped", "needs
 * attunement (not attuned)", "spell effect is off", "needs armor", "needs no armor or shield").
 * Asks the same questions as the resolver (`isEntityActive`, `modifierConditionMet`, `acFormulaBlocker`), so a note
 * appears exactly when the resolver leaves the item out. Empty for items that never do anything, and for items that
 * count fully. `sheetItems` is every item on the sheet (what is worn decides the armor conditions).
 */
export function itemInactiveReasons(item: CompendiumEntity, sheetItems: readonly CompendiumEntity[]): string[] {
  if (!doesSomething(item)) return [];
  const reasons: string[] = [];

  // A spell counts only through its switched-on effect; being prepared or not changes nothing here.
  const counts = item.category === 'spell' ? Boolean(item.effectActive) : isEntityActive(item);
  if (item.category === 'spell') {
    if (!counts) reasons.push('spell effect is off');
  } else {
    if (!counts) {
      const isWorn = item.category === 'armor' || item.category === 'shield' || item.category === 'weapon';
      if (isWorn ? !item.equipped : item.equipped === false) reasons.push('not equipped');
      if (item.requiresAttunement && !item.attuned) reasons.push('needs attunement (not attuned)');
    }
  }
  if (!counts) return reasons;

  // Counting, but single parts may still be dropped by what the character wears.
  const worn = wornContextOf(sheetItems);
  const effect = item.category === 'spell' ? spellEffectOf(item) : item;
  for (const mod of effect?.modifiers ?? []) {
    if (modifierConditionMet(mod.condition, worn)) continue;
    const need = mod.condition === 'wearing_armor' ? 'needs armor' : 'needs no armor or shield';
    if (!reasons.includes(need)) reasons.push(need);
  }
  if (effect) {
    const blocker = acFormulaBlocker({ id: item.id, acFormula: effect.acFormula }, worn);
    if (blocker === 'armor' && !reasons.includes('needs no armor')) reasons.push('needs no armor');
    if (blocker === 'shield' && !reasons.includes('needs no shield')) reasons.push('needs no shield');
  }
  return reasons;
}

/** The note shown under an item: "Not counting: not equipped, needs attunement (not attuned)". Empty when nothing is wrong. */
export function itemInactiveNote(item: CompendiumEntity, sheetItems: readonly CompendiumEntity[]): string {
  const reasons = itemInactiveReasons(item, sheetItems);
  return reasons.length > 0 ? `Not counting: ${reasons.join(', ')}` : '';
}
