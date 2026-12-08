import type { ResolvedCharacterSheet } from '../types/character';

/** Text for the header "SPELL DC" tile: one number, or "13 WIS · 10 INT" for a multiclass caster with two abilities. */
export function spellDcLabel(spellcasting: ResolvedCharacterSheet['spellcasting']): { text: string; title: string } {
  const rows = spellcasting.dcByAbility;
  if (rows.length < 2) {
    const dc = String(spellcasting.saveDc.final);
    return { text: dc, title: '' };
  }
  const text = rows.map((r) => `${r.dc} ${r.ability.toUpperCase()}`).join(' · ');
  const title = rows.map((r) => `${r.classNames.join(' / ')}: DC ${r.dc} (${r.ability.toUpperCase()})`).join('; ');
  return { text, title };
}
