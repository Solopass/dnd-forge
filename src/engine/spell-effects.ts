import type { AcFormulaRule, CompendiumEntity, PassiveModifierRule } from '../types/compendium';
import { normalizeEntityName } from './compendium-dedupe';

/** What a spell changes on the sheet while its effect is switched on (`effectActive` on the sheet copy). */
export interface SpellEffect {
  modifiers?: PassiveModifierRule[];
  acFormula?: AcFormulaRule;
}

type Row = SpellEffect | { '2014': SpellEffect; '2024': SpellEffect };

/**
 * Effects of the SRD spells that change AC, by normalized spell name. A test checks each number against the
 * spell's own text. Pack and homebrew spells carry `modifiers` / `acFormula` in their data instead.
 */
export const SRD_SPELL_EFFECTS: Readonly<Record<string, Row>> = {
  shieldoffaith: { modifiers: [{ target: 'ac.bonus', value: 2 }] },
  shield: { modifiers: [{ target: 'ac.bonus', value: 5 }] },
  haste: { modifiers: [{ target: 'ac.bonus', value: 2 }] },
  magearmor: { acFormula: { base: 13, dexCap: null, requiresUnarmored: true } },
  barkskin: {
    '2014': { modifiers: [{ target: 'ac.min', value: 16 }] },
    '2024': { modifiers: [{ target: 'ac.min', value: 17 }] },
  },
};

/** The sheet effect of a spell: its own data first, else the SRD table by name. Undefined when it has none. */
export function spellEffectOf(item: Pick<CompendiumEntity, 'category' | 'name' | 'ruleset' | 'modifiers' | 'acFormula'>): SpellEffect | undefined {
  if (item.category !== 'spell') return undefined;
  if (item.modifiers?.length || item.acFormula) {
    return { ...(item.modifiers?.length ? { modifiers: item.modifiers } : {}), ...(item.acFormula ? { acFormula: item.acFormula } : {}) };
  }
  const row = SRD_SPELL_EFFECTS[normalizeEntityName(item.name)];
  if (!row) return undefined;
  return '2014' in row ? (item.ruleset === '2024' ? row['2024'] : row['2014']) : row;
}

/** One short line for the button and the log: "+2 AC", "AC 13 + DEX", "AC at least 16". */
export function describeSpellEffect(effect: SpellEffect): string {
  const parts: string[] = [];
  if (effect.acFormula) {
    const f = effect.acFormula;
    parts.push(`AC ${f.base}${f.dexCap === 0 ? '' : ' + DEX'}${f.extraAbility ? ` + ${f.extraAbility.toUpperCase()}` : ''}${f.requiresUnarmored ? ' (no armor)' : ''}`);
  }
  for (const m of effect.modifiers ?? []) {
    const signed = `${m.value >= 0 ? '+' : ''}${m.value}`;
    if (m.target === 'ac.bonus') parts.push(`${signed} AC`);
    else if (m.target === 'ac.min') parts.push(`AC at least ${m.value}`);
    else parts.push(`${signed} ${m.target}`);
  }
  return parts.join(', ');
}

/** Spell effects that are switched on, for the note next to an AC readout: ["Shield of Faith +2 AC"]. */
export function activeSpellEffectNotes(items: readonly CompendiumEntity[]): string[] {
  const seen = new Set<string>();
  const notes: string[] = [];
  for (const item of items) {
    if (!item.effectActive || seen.has(item.name)) continue;
    const effect = spellEffectOf(item);
    if (!effect) continue;
    seen.add(item.name);
    notes.push(`${item.name} ${describeSpellEffect(effect)}`);
  }
  return notes;
}

/** The whole AC sum in words: "Chain Mail (16) + 2 (Shield) + 2 (Shield of Faith) = 20". */
export function acBreakdownText(ac: { base: number; final: number; activeFormulaSource: string; modifiers: readonly { source: string; value: number }[] }): string {
  const mods = ac.modifiers.map((m) => ` ${m.value < 0 ? '-' : '+'} ${Math.abs(m.value)} (${m.source})`).join('');
  return `${ac.activeFormulaSource} (${ac.base})${mods} = ${ac.final}`;
}
