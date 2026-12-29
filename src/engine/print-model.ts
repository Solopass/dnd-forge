import { abilityRows } from './monster-abilities';
import { hitSaveText } from './hit-save';
import type { CombatantNode } from '../types/combat';
import { featChoiceSummary } from './feat-choices';
import type { ResolvedCharacterSheet, RawCharacterState } from '../types/character';
import type { AbilityKey, SkillKey } from '../types/core';
import type { Activity, CompendiumEntity } from '../types/compendium';

/* ------------------------------------------------------------------ */
/* What can be printed                                                  */
/* ------------------------------------------------------------------ */

export type PrintKind = 'sheet' | 'spell-cards' | 'item-cards' | 'monster-cards' | 'packet';

export type CardSize = 'poker' | 'large';

export interface PrintOptions {
  includeUnprepared: boolean;
  cardSize: CardSize;
  blackAndWhite: boolean;
}

export interface PrintRequest {
  kind: PrintKind;
  /** Character to print (sheet and spell/item cards). Defaults to the active character. */
  characterId?: string;
  options: PrintOptions;
}

export const DEFAULT_PRINT_OPTIONS: PrintOptions = {
  includeUnprepared: false,
  cardSize: 'poker',
  blackAndWhite: false,
};

export const PRINT_KIND_LABELS: Record<PrintKind, string> = {
  sheet: 'Character sheet',
  'spell-cards': 'Spell cards',
  'item-cards': 'Item cards',
  'monster-cards': 'Monster cards',
  packet: 'Session packet',
};

export function makePrintRequest(kind: PrintKind, characterId?: string, options?: Partial<PrintOptions>): PrintRequest {
  return { kind, characterId, options: { ...DEFAULT_PRINT_OPTIONS, ...options } };
}

export function cardsPerPage(size: CardSize): number {
  return size === 'poker' ? 9 : 4;
}

/* ------------------------------------------------------------------ */
/* Small formatting helpers                                             */
/* ------------------------------------------------------------------ */

export function signed(n: number): string {
  return n >= 0 ? `+${n}` : `−${Math.abs(n)}`;
}

function titleCase(key: string): string {
  return key
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function ordinal(level: number): string {
  if (level === 1) return '1st';
  if (level === 2) return '2nd';
  if (level === 3) return '3rd';
  return `${level}th`;
}

function truncate(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

/* ------------------------------------------------------------------ */
/* Card text splitting                                                  */
/* ------------------------------------------------------------------ */

/** Most body characters one card holds before the text continues on a second card. */
export const CARD_BODY_LIMIT = 560;

export type CardTextSize = 'lg' | 'md' | 'sm';

/** Text size tier for a card body of the given length (CSS picks the font size from it). */
export function cardTextSize(length: number): CardTextSize {
  if (length <= 220) return 'lg';
  if (length <= 380) return 'md';
  return 'sm';
}

/**
 * Splits card text into chunks of at most `limit` characters, breaking at paragraph, then
 * sentence, then word boundaries. Always returns at least one chunk.
 */
export function splitCardText(text: string, limit: number = CARD_BODY_LIMIT): string[] {
  const clean = text.trim();
  if (clean.length <= limit) return [clean];

  const pieces: string[] = [];
  for (const para of clean.split(/\n{2,}|\n/)) {
    const p = para.trim();
    if (!p) continue;
    const sentences = p.match(/[^.!?]+(?:[.!?]+(?:\s+|$)|$)/g) ?? [p];
    for (const raw of sentences) {
      let s = raw.trim();
      while (s.length > limit) {
        let cut = s.lastIndexOf(' ', limit);
        if (cut <= 0) cut = limit;
        pieces.push(s.slice(0, cut).trim());
        s = s.slice(cut).trim();
      }
      if (s) pieces.push(s);
    }
  }

  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    if (!current) current = piece;
    else if (current.length + 1 + piece.length <= limit) current = `${current} ${piece}`;
    else {
      chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [''];
}

/* ------------------------------------------------------------------ */
/* Cards                                                                */
/* ------------------------------------------------------------------ */

export interface PrintCard {
  id: string;
  kind: 'spell' | 'item' | 'monster';
  title: string;
  subtitle: string;
  stats: Array<{ label: string; value: string }>;
  body: string;
  size: CardTextSize;
  /** True for the second and later cards of a long entry. */
  continued: boolean;
  footer: string;
}

interface CardSeed {
  id: string;
  kind: PrintCard['kind'];
  title: string;
  subtitle: string;
  stats: PrintCard['stats'];
  body: string;
  footer: string;
}

/** Turns one card seed into one or more cards (long text continues on further cards). */
function seedToCards(seed: CardSeed): PrintCard[] {
  const chunks = splitCardText(seed.body);
  return chunks.map((chunk, i) => ({
    id: i === 0 ? seed.id : `${seed.id}#${i + 1}`,
    kind: seed.kind,
    title: i === 0 ? seed.title : `${seed.title} (cont.)`,
    subtitle: seed.subtitle,
    // The stat block shows on the first card only; the continuation is all text.
    stats: i === 0 ? seed.stats : [],
    body: chunk,
    size: cardTextSize(chunk.length),
    continued: i > 0,
    footer: chunks.length > 1 ? `${seed.footer}${seed.footer ? ' • ' : ''}${i + 1}/${chunks.length}` : seed.footer,
  }));
}

export function paginate<T>(items: T[], perPage: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) pages.push(items.slice(i, i + perPage));
  return pages;
}

function damageText(a: Activity): string {
  if (!a.damageFormula) return '';
  return a.damageType ? `${a.damageFormula} ${a.damageType}` : a.damageFormula;
}

function entryText(entity: CompendiumEntity): string {
  return entity.entries.join('\n\n').trim();
}

export function buildSpellCards(spells: CompendiumEntity[]): PrintCard[] {
  return spells.flatMap((s) => {
    const level = s.spellLevel ?? 0;
    const act = s.activities.find((a) => a.damageFormula || a.saveAbility || a.type === 'heal') ?? s.activities[0];
    const stats: PrintCard['stats'] = [];
    if (s.castingTime) stats.push({ label: 'Casting time', value: s.castingTime });
    if (s.range) stats.push({ label: 'Range', value: s.range });
    if (s.components) stats.push({ label: 'Components', value: s.components });
    if (s.duration) stats.push({ label: 'Duration', value: `${s.concentration ? 'Concentration, ' : ''}${s.duration}` });
    if (act) {
      const dmgBase = damageText(act);
      const dmg = dmgBase && !act.damageType && act.damageTypeOptions?.length ? `${dmgBase} (${act.damageTypeOptions.join('/')})` : dmgBase;
      if (dmg) stats.push({ label: act.type === 'heal' ? 'Healing' : 'Damage', value: dmg });
      if (act.saveAbility) stats.push({ label: 'Save', value: act.saveAbility.toUpperCase() });
    }
    const upcastAct = s.activities.find((a) => a.upcastDicePerLevel);
    const upcast = upcastAct?.upcastDicePerLevel;
    const upcastUnit = upcastAct?.upcastStep && upcastAct.upcastStep > 1 ? `${upcastAct.upcastStep} slot levels` : 'slot level';
    const body = [entryText(s), upcast ? `At higher levels: +${upcast} per ${upcastUnit}.` : ''].filter(Boolean).join('\n\n');
    const tags = [s.ritual ? 'Ritual' : '', s.concentration ? 'Concentration' : ''].filter(Boolean).join(', ');
    return seedToCards({
      id: s.id,
      kind: 'spell',
      title: s.customName ?? s.name,
      subtitle: `${level === 0 ? 'Cantrip' : `${ordinal(level)}-level spell`}${tags ? ` • ${tags}` : ''}`,
      stats,
      body,
      footer: [s.classes?.join(', ') ?? '', s.source].filter(Boolean).join(' • '),
    });
  });
}

export function buildItemCards(items: CompendiumEntity[]): PrintCard[] {
  return items.flatMap((it) => {
    const stats: PrintCard['stats'] = [];
    const attack = it.activities.find((a) => a.damageFormula);
    if (attack) stats.push({ label: 'Damage', value: damageText(attack) });
    if (it.acFormula) stats.push({ label: 'AC', value: String(it.acFormula.base) });
    if (it.acFlatBonus) stats.push({ label: 'AC bonus', value: signed(it.acFlatBonus) });
    if (it.magicBonus) stats.push({ label: 'Bonus', value: signed(it.magicBonus) });
    if (it.weight !== undefined) stats.push({ label: 'Weight', value: `${it.weight} lb` });
    if (it.quantity !== undefined && it.quantity !== 1) stats.push({ label: 'Qty', value: String(it.quantity) });
    if (it.requiresAttunement) stats.push({ label: 'Attunement', value: 'Required' });
    return seedToCards({
      id: it.id,
      kind: 'item',
      title: it.customName ?? it.name,
      subtitle: titleCase(it.category),
      stats,
      body: entryText(it) || it.activities.map((a) => a.description ?? '').filter(Boolean).join('\n\n'),
      footer: it.source,
    });
  });
}

export function buildMonsterCards(combatants: CombatantNode[]): PrintCard[] {
  return combatants
    .filter((c) => c.kind !== 'pc')
    .flatMap((c) => {
      const meta = c.monsterMeta;
      const stats: PrintCard['stats'] = [
        { label: 'AC', value: String(c.ac) },
        { label: 'HP', value: `${c.hp.max}` },
      ];
      if (meta?.speeds) stats.push({ label: 'Speed', value: meta.speeds });
      const abilities = abilityRows(meta);
      if (abilities.length) stats.push({ label: 'Abilities', value: abilities.map((r) => `${r.key.toUpperCase()} ${r.score} (${r.mod})`).join(', ') });
      if (meta?.saves) stats.push({ label: 'Saves', value: meta.saves });
      if (meta?.skills) stats.push({ label: 'Skills', value: meta.skills });
      if (meta?.senses) stats.push({ label: 'Senses', value: meta.senses });
      const resist = [
        meta?.resistances?.length ? `Resist ${meta.resistances.join(', ')}` : '',
        meta?.immunities?.length || meta?.conditionImmunities?.length ? `Immune ${[...(meta.immunities ?? []), ...(meta.conditionImmunities ?? [])].join(', ')}` : '',
        meta?.vulnerabilities?.length ? `Vulnerable ${meta.vulnerabilities.join(', ')}` : '',
      ].filter(Boolean);
      if (resist.length) stats.push({ label: 'Defenses', value: resist.join('; ') });
      const lines: string[] = [];
      for (const t of meta?.traits ?? []) lines.push(t);
      for (const a of c.actions ?? []) {
        const parts = [
          a.attackBonusFormula ? `${a.attackBonusFormula} to hit` : '',
          a.saveAbility ? `${a.saveAbility.toUpperCase()} save${a.saveDcFormula ? ` DC ${a.saveDcFormula}` : ''}` : '',
          damageText(a),
          a.hitSave ? hitSaveText(a.hitSave) : '',
        ].filter(Boolean);
        const detail = parts.length ? parts.join(', ') : (a.description ?? '');
        lines.push(`${a.name}: ${detail}`.trim());
      }
      return seedToCards({
        id: c.id,
        kind: 'monster',
        title: c.name,
        subtitle: [meta?.cr ? `CR ${meta.cr}` : c.cr ? `CR ${c.cr}` : '', [meta?.size ?? c.size, meta?.creatureType].filter(Boolean).join(' ')].filter(Boolean).join(' • ') || 'Creature',
        stats,
        body: lines.join('\n\n'),
        footer: '',
      });
    });
}

/* ------------------------------------------------------------------ */
/* Character sheet view-model                                           */
/* ------------------------------------------------------------------ */

const ABILITY_ORDER: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const ABILITY_NAMES: Record<AbilityKey, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

export interface SheetPrintModel {
  name: string;
  subtitle: string;
  vitals: Array<{ label: string; value: string }>;
  abilities: Array<{ key: AbilityKey; name: string; score: number; modifier: string; save: string; saveProficient: boolean }>;
  skills: Array<{ key: SkillKey; name: string; bonus: string; proficiency: '' | 'half' | 'proficient' | 'expertise' }>;
  passives: string;
  attacks: Array<{ name: string; bonus: string; damage: string }>;
  proficiencies: Array<{ label: string; value: string }>;
  features: Array<{ name: string; text: string }>;
  inventory: Array<{ name: string; quantity: number; weight: number; equipped: boolean }>;
  totalWeight: number;
  currency: Array<{ label: string; value: number }>;
  spellcasting: null | {
    ability: string;
    saveDc: number;
    attackBonus: string;
    slots: Array<{ label: string; current: number; max: number }>;
    levels: Array<{ label: string; spells: Array<{ name: string; prepared: boolean }> }>;
  };
}

const FEATURE_CATEGORIES = new Set(['feature', 'feat', 'species', 'background', 'infusion']);
const NON_GEAR = new Set(['spell', 'monster', ...FEATURE_CATEGORIES]);

export function buildSheetModel(
  raw: RawCharacterState,
  sheet: ResolvedCharacterSheet,
  options: Pick<PrintOptions, 'includeUnprepared'>
): SheetPrintModel {
  const classText = raw.classes.map((c) => `${c.className}${c.subclassName ? ` (${c.subclassName})` : ''} ${c.level}`).join(' / ') || 'Adventurer';
  const speedBits = [`Walk ${sheet.speeds.walk} ft`];
  if (sheet.speeds.fly > 0) speedBits.push(`Fly ${sheet.speeds.fly} ft`);
  if (sheet.speeds.swim > 0) speedBits.push(`Swim ${sheet.speeds.swim} ft`);
  if (sheet.speeds.climb > 0) speedBits.push(`Climb ${sheet.speeds.climb} ft`);
  if (sheet.speeds.burrow > 0) speedBits.push(`Burrow ${sheet.speeds.burrow} ft`);
  const senseBits: string[] = [];
  if (sheet.senses.darkvision > 0) senseBits.push(`Darkvision ${sheet.senses.darkvision} ft`);
  if (sheet.senses.blindsight > 0) senseBits.push(`Blindsight ${sheet.senses.blindsight} ft`);
  if (sheet.senses.tremorsense > 0) senseBits.push(`Tremorsense ${sheet.senses.tremorsense} ft`);
  if (sheet.senses.truesight > 0) senseBits.push(`Truesight ${sheet.senses.truesight} ft`);

  const vitals: SheetPrintModel['vitals'] = [
    { label: 'Armor Class', value: String(sheet.ac.final) },
    { label: 'Initiative', value: signed(sheet.initiative.final) },
    { label: 'Hit Points', value: `${sheet.hp.current} / ${sheet.hp.max}${sheet.hp.temp > 0 ? ` (+${sheet.hp.temp} temp)` : ''}` },
    { label: 'Proficiency', value: signed(sheet.proficiencyBonus.final) },
    { label: 'Speed', value: speedBits.join(', ') },
  ];
  if (senseBits.length) vitals.push({ label: 'Senses', value: senseBits.join(', ') });
  if (sheet.defenses.resistances.length) vitals.push({ label: 'Resistances', value: sheet.defenses.resistances.join(', ') });
  if (sheet.defenses.immunities.length) vitals.push({ label: 'Immunities', value: sheet.defenses.immunities.join(', ') });

  const abilities = ABILITY_ORDER.map((key) => ({
    key,
    name: ABILITY_NAMES[key],
    score: sheet.abilities[key].score.final,
    modifier: signed(sheet.abilities[key].modifier),
    save: signed(sheet.abilities[key].save.final),
    saveProficient: raw.saveProficiencies.includes(key),
  }));

  const skills = (Object.keys(sheet.skills) as SkillKey[])
    .sort((a, b) => a.localeCompare(b))
    .map((key) => {
      const p = raw.skillProficiencies[key] ?? 0;
      return {
        key,
        name: titleCase(key),
        bonus: signed(sheet.skills[key].final),
        proficiency: (p === 2 ? 'expertise' : p === 1 ? 'proficient' : p === 0.5 ? 'half' : '') as SheetPrintModel['skills'][number]['proficiency'],
      };
    });

  const itemById = new Map(raw.items.map((i) => [i.id, i]));
  const attacks: SheetPrintModel['attacks'] = [];
  for (const list of Object.values(sheet.actionsByEconomy)) {
    for (const a of list) {
      if (a.type !== 'attack' || a.computedAttackBonus === null) continue;
      if (itemById.get(a.parentItemId)?.category === 'spell') continue;
      attacks.push({
        name: a.name === a.parentItemName ? a.name : `${a.parentItemName}: ${a.name}`,
        bonus: signed(a.computedAttackBonus),
        damage: a.computedDamage ? `${a.computedDamage}${a.damageType ? ` ${a.damageType}` : ''}` : '',
      });
    }
  }

  const prof = raw.structuredProficiencies;
  const proficiencies: SheetPrintModel['proficiencies'] = [];
  if (prof) {
    if (prof.armor.length) proficiencies.push({ label: 'Armor', value: prof.armor.join(', ') });
    if (prof.weapons.length) proficiencies.push({ label: 'Weapons', value: prof.weapons.join(', ') });
    if (prof.tools.length) proficiencies.push({ label: 'Tools', value: prof.tools.join(', ') });
    if (prof.languages.length) proficiencies.push({ label: 'Languages', value: prof.languages.join(', ') });
  }

  const features = raw.items
    .filter((i) => FEATURE_CATEGORIES.has(i.category))
    .map((i) => {
      const choice = featChoiceSummary(raw.featChoices?.[i.id]);
      return { name: `${i.customName ?? i.name}${choice ? ` (${choice})` : ''}`, text: truncate(i.entries.join(' '), 420) };
    });

  const inventory = raw.items
    .filter((i) => !NON_GEAR.has(i.category))
    .map((i) => ({
      name: i.customName ?? i.name,
      quantity: i.quantity ?? 1,
      weight: (i.weight ?? 0) * (i.quantity ?? 1),
      equipped: Boolean(i.equipped),
    }));
  const totalWeight = Math.round(inventory.reduce((s, i) => s + i.weight, 0) * 100) / 100;

  const cur = raw.currency;
  const currency = [
    { label: 'CP', value: cur?.cp ?? 0 },
    { label: 'SP', value: cur?.sp ?? 0 },
    { label: 'EP', value: cur?.ep ?? 0 },
    { label: 'GP', value: cur?.gp ?? 0 },
    { label: 'PP', value: cur?.pp ?? 0 },
  ];

  const spellItems = raw.items.filter((i) => i.category === 'spell');
  let spellcasting: SheetPrintModel['spellcasting'] = null;
  if (spellItems.length > 0 || sheet.spellcasting.primaryAbility) {
    const byLevel = new Map<number, Array<{ name: string; prepared: boolean }>>();
    for (const s of spellItems) {
      const level = s.spellLevel ?? 0;
      const prepared = level === 0 || Boolean(s.prepared || s.alwaysPrepared || s.excludeFromSpellLimits);
      if (!prepared && !options.includeUnprepared) continue;
      const list = byLevel.get(level) ?? [];
      list.push({ name: s.customName ?? s.name, prepared });
      byLevel.set(level, list);
    }
    spellcasting = {
      ability: sheet.spellcasting.primaryAbility ? sheet.spellcasting.primaryAbility.toUpperCase() : '—',
      saveDc: sheet.spellcasting.saveDc.final,
      attackBonus: signed(sheet.spellcasting.attackBonus.final),
      slots: sheet.resources
        .filter((r) => r.isAutoSpellSlot)
        .map((r) => ({ label: r.name, current: r.current, max: r.max })),
      levels: [...byLevel.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([level, spells]) => ({
          label: level === 0 ? 'Cantrips' : `${ordinal(level)} level`,
          spells: spells.sort((a, b) => a.name.localeCompare(b.name)),
        })),
    };
  }

  return {
    name: raw.name,
    subtitle: `${raw.species} • ${classText} • ${raw.background}`,
    vitals,
    abilities,
    skills,
    passives: `Passive Perception ${sheet.passivePerception} • Investigation ${sheet.passiveInvestigation} • Insight ${sheet.passiveInsight}`,
    attacks,
    proficiencies,
    features,
    inventory,
    totalWeight,
    currency,
    spellcasting,
  };
}

/** Spells of a character to print as cards (prepared ones unless `includeUnprepared`). */
export function pickSpellsForCards(raw: RawCharacterState, includeUnprepared: boolean): CompendiumEntity[] {
  return raw.items
    .filter((i) => i.category === 'spell')
    .filter((i) => includeUnprepared || (i.spellLevel ?? 0) === 0 || i.prepared || i.alwaysPrepared || i.excludeFromSpellLimits)
    .sort((a, b) => (a.spellLevel ?? 0) - (b.spellLevel ?? 0) || a.name.localeCompare(b.name));
}

/** Gear items of a character to print as cards. */
export function pickItemsForCards(raw: RawCharacterState): CompendiumEntity[] {
  return raw.items.filter((i) => !NON_GEAR.has(i.category));
}
