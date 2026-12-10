import type { ResolvedCharacterSheet } from '../types/character';
import type { StatBreakdown } from '../types/breakdown';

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

/** The cards behind the DC tile: one per casting ability on a multiclass caster, else the one spell DC card. */
export function spellDcBreakdowns(sheet: Pick<ResolvedCharacterSheet, 'spellcasting' | 'breakdowns'>): StatBreakdown[] {
  const rows = sheet.spellcasting.dcByAbility;
  if (rows.length >= 2) return rows.flatMap((r) => (r.breakdown ? [r.breakdown] : []));
  const one = sheet.breakdowns['spell.dc'];
  return one ? [one] : [];
}
