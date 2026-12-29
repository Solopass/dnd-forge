import type { AcFormulaRule, CompendiumEntity, PassiveModifierRule } from '../types/compendium';
import { normalizeEntityName } from './compendium-dedupe';
import { normalizeEdition } from './edition-rules';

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
  return '2014' in row ? row[normalizeEdition(item.ruleset)] : row;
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

/** Why a switched-on spell effect ends by itself: the caster's concentration is over, or their next turn starts (Shield). */
export type SpellEffectEnd = 'concentration' | 'turn';

function endsWith(item: CompendiumEntity, why: SpellEffectEnd): boolean {
  if (why === 'concentration') return Boolean(item.concentration) || /concentration/i.test(item.duration ?? '');
  return normalizeEntityName(item.name) === 'shield' || /^\s*1 round\s*$/i.test(item.duration ?? '');
}

/** Switches those effects off. Returns the same list when there is nothing to end. */
export function endSpellEffects(items: CompendiumEntity[], why: SpellEffectEnd): CompendiumEntity[] {
  const ends = (i: CompendiumEntity) => Boolean(i.effectActive) && i.category === 'spell' && endsWith(i, why);
  return items.some(ends) ? items.map((i) => (ends(i) ? { ...i, effectActive: false } : i)) : items;
}

/** True while the Shield spell is up on a sheet. */
export function shieldIsUp(items: readonly CompendiumEntity[]): boolean {
  return items.some((i) => i.effectActive && i.category === 'spell' && normalizeEntityName(i.name) === 'shield');
}
