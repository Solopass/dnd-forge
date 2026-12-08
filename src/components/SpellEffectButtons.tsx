import { describeSpellEffect, spellEffectOf } from '../engine/spell-effects';
import type { CompendiumEntity } from '../types/compendium';

/**
 * One pill per sheet spell that changes the sheet while it lasts (Shield of Faith, Mage Armor, pack spells with
 * `modifiers`). On = the effect counts and shows by the spell's name in the AC breakdown.
 */
export function SpellEffectButtons({
  items,
  onToggle,
}: {
  items: readonly CompendiumEntity[];
  onToggle: (itemId: string) => void;
}) {
  const seen = new Set<string>();
  return (
    <>
      {items.map((item) => {
        const effect = spellEffectOf(item);
        if (!effect || seen.has(item.name)) return null;
        seen.add(item.name);
        const text = describeSpellEffect(effect);
        return (
          <button
            key={item.id}
            type="button"
            className={`pill ${item.effectActive ? 'active' : ''}`}
            data-spell-effect={item.name}
            aria-pressed={Boolean(item.effectActive)}
            title={`${item.name}: ${text} while its effect is on. Click when the spell is on you; click again when it ends. A long rest switches it off.`}
            onClick={() => onToggle(item.id)}
          >
            {item.name} {text}
          </button>
        );
      })}
    </>
  );
}
