import { ClassLevel, RawCharacterState } from '../types/character';
import { AbilityKey, ActionEconomy, Ruleset, SkillKey, WeaponMastery } from '../types/core';
import { CompendiumEntity, ItemCategory } from '../types/compendium';
import {
  computeAbilityModifier,
  computeCharacterSheet,
  computeProficiencyBonus,
  createBlankCharacter,
  syncSpellSlotPools,
} from './rules-math';
import { BUILTIN_CONTENT_PACKS } from './srd-packs';
import { sourceTierOf } from './compendium-dedupe';
import type { ChoosableRuleset } from './ruleset-suggestion';

function slugifyPdfToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeLookupName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\s*[+-]\d+\s*$/, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function pickBestMatch(
  pool: readonly CompendiumEntity[],
  exact: string,
  norm: string,
  ruleset: Ruleset,
  strictRuleset = false
): CompendiumEntity | undefined {
  const sameRuleset = pool.filter((e) => e.ruleset === ruleset || e.ruleset === 'homebrew');
  const exactOrNormSame =
    sameRuleset.find((e) => e.name.toLowerCase() === exact) ??
    sameRuleset.find((e) => normalizeLookupName(e.name) === norm);
  if (exactOrNormSame || strictRuleset) return exactOrNormSame;
  return (
    pool.find((e) => e.name.toLowerCase() === exact) ??
    pool.find((e) => normalizeLookupName(e.name) === norm)
  );
}

/**
 * Matches a PDF entity name against custom content ("mine"), built-in SRD packs + SRD entries,
 * and finally Free5e fallback entries. Exact name matches beat normalized matches within each tier.
 * When `strictRuleset` is true, cross-ruleset matches are disallowed (used for class features/feats
 * whose mechanics and text differ sharply between 2014 and 2024).
 */
function findSrdEntityMatch(
  rawName: string,
  categories: ItemCategory[],
  ruleset: Ruleset,
  extraPool: readonly CompendiumEntity[] = [],
  strictRuleset = false
): CompendiumEntity | undefined {
  const exact = rawName.trim().toLowerCase();
  const norm = normalizeLookupName(rawName);
  const usableExtra = extraPool.filter(
    (e) => categories.includes(e.category) && !e.id.startsWith('ddb-')
  );
  const minePool = usableExtra.filter((e) => sourceTierOf(e) === 'mine');
  const srdExtraPool = usableExtra.filter((e) => {
    const tier = sourceTierOf(e);
    return tier === 'srd2014' || tier === 'srd2024';
  });
  const builtinPool = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter((e) =>
    categories.includes(e.category)
  );
  const srdPool = [...builtinPool, ...srdExtraPool];
  const free5ePool = usableExtra.filter((e) => sourceTierOf(e) === 'free5e');

  return (
    pickBestMatch(minePool, exact, norm, ruleset, strictRuleset) ??
    pickBestMatch(srdPool, exact, norm, ruleset, strictRuleset) ??
    pickBestMatch(free5ePool, exact, norm, ruleset, strictRuleset)
  );
}

const SPELLCASTING_CLASS_RE = /\b(artificer|bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard)\s+spells\b/gi;

function isWrongClassFeature(entity: CompendiumEntity, classes: readonly ClassLevel[]): boolean {
  if (entity.category !== 'feature') return false;
  if (!/\bspellcasting\b/i.test(entity.name)) return false;
  if (classes.length === 0) return false;
  const charClassSet = new Set(classes.map((c) => c.className.toLowerCase()));
  const text = entity.entries.join(' ');
  const mentioned = new Set<string>();
  for (const m of text.matchAll(SPELLCASTING_CLASS_RE)) {
    if (m[1]) mentioned.add(m[1].toLowerCase());
  }
  if (mentioned.size === 0) return false;
  return ![...mentioned].some((cls) => charClassSet.has(cls));
}

export interface PdfImportSummary {
  character: RawCharacterState;
  extractedFieldsCount: number;
  warnings: string[];
  unmappedFields?: string[];
}

const KNOWN_DDB_KEY_PATTERN =
  /^(?:charactername(?:\s*\d+)?|name|race|species|background|classlevel|class\s+level|class\s*&\s*level|(?:str|dex|con|int|wis|cha)(?:score)?|strength|dexterity|constitution|intelligence|wisdom|charisma|(?:max|current|temp)hp|hp(?:max|current|temp)|ac|speed|senses|initiative|profbonus|pass(?:ive)?perc|hd|hitdice|cp|sp|ep|gp|pp|spell(?:header|name|castingability|castingtime|savedc|savehit|atkbonus|slots|prepared?|source|range|save|hit|duration|components|notes)\d*|spells\s+\d+|eq\s*(?:name|qty|weight)\d*|attuned\s*name\d*|wpn\d*\s*(?:name|atk(?:bonus)?|dmg|damage|notes)(?:\s*\d+)?|wpn\s*notes\s*\d+|actions\d*|features(?:and)?traits\d*|personality|ideals|bonds|flaws|backstory|allies|additionalnotes|proficiencieslang|save[\w\s]*prof|st\s*prof)$/i;

/** Returns sorted non-empty PDF AcroForm field names that do not match known D&D Beyond importer keys. */
export function findUnmappedDdbFields(fields: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [rawKey, rawVal] of Object.entries(fields)) {
    if (!rawVal || !rawVal.trim()) continue;
    const key = rawKey.trim();
    if (!key) continue;
    if (KNOWN_DDB_KEY_PATTERN.test(key)) continue;
    const cleanedSkill = key.replace(/prof|check|box|skill/gi, '').trim();
    if (PDF_SKILL_MAP.some(({ pattern }) => pattern.test(cleanedSkill))) continue;
    out.push(key);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

const PDF_SKILL_MAP: Array<{ pattern: RegExp; key: SkillKey }> = [
  { pattern: /^acrobatics$/i, key: 'acrobatics' },
  { pattern: /^animal(?:\s*handling)?$/i, key: 'animal_handling' },
  { pattern: /^arcana$/i, key: 'arcana' },
  { pattern: /^athletics$/i, key: 'athletics' },
  { pattern: /^deception$/i, key: 'deception' },
  { pattern: /^history$/i, key: 'history' },
  { pattern: /^insight$/i, key: 'insight' },
  { pattern: /^intimidation$/i, key: 'intimidation' },
  { pattern: /^investigation$/i, key: 'investigation' },
  { pattern: /^medicine$/i, key: 'medicine' },
  { pattern: /^nature$/i, key: 'nature' },
  { pattern: /^perception$/i, key: 'perception' },
  { pattern: /^performance$/i, key: 'performance' },
  { pattern: /^persuasion$/i, key: 'persuasion' },
  { pattern: /^religion$/i, key: 'religion' },
  { pattern: /^sleight\s*of\s*hand$/i, key: 'sleight_of_hand' },
  { pattern: /^stealth$/i, key: 'stealth' },
  { pattern: /^survival$/i, key: 'survival' },
];

/** Same abilities as the built-in class definitions (this file does not import classes.ts: import cycle). */
const DDB_CASTING_ABILITY: Record<string, AbilityKey> = {
  artificer: 'int',
  wizard: 'int',
  cleric: 'wis',
  druid: 'wis',
  ranger: 'wis',
  bard: 'cha',
  paladin: 'cha',
  sorcerer: 'cha',
  warlock: 'cha',
};

function parseClassString(rawClassLevel: string): ClassLevel[] {
  const parts = rawClassLevel.split('/').map((p) => p.trim()).filter(Boolean);
  const classes: ClassLevel[] = [];

  for (const part of parts) {
    const match = part.match(/^([A-Za-z\s]+?)(?:\s*\(([^)]*)\))?\s+(\d+)$/);
    if (!match || !match[1] || !match[3]) continue;
    const className = match[1].trim();
    const subclass = match[2]?.trim();
    const level = Math.max(1, Number.parseInt(match[3], 10) || 1);
    const lower = className.toLowerCase();

    const casterProgression: ClassLevel['casterProgression'] =
      lower === 'artificer'
        ? 'half_up'
        : ['bard', 'cleric', 'druid', 'sorcerer', 'wizard'].includes(lower)
        ? 'full'
        : ['paladin', 'ranger'].includes(lower)
        ? 'half'
        : ['warlock', 'blood hunter'].includes(lower)
        ? 'pact'
        : 'none';

    const hitDie: 6 | 8 | 10 | 12 =
      lower === 'barbarian'
        ? 12
        : ['fighter', 'paladin', 'ranger', 'blood hunter'].includes(lower)
        ? 10
        : ['sorcerer', 'wizard'].includes(lower)
        ? 6
        : 8;

    const spellcastingAbility = DDB_CASTING_ABILITY[lower];
    classes.push({
      className,
      level,
      hitDie,
      casterProgression,
      ...(subclass ? { subclassName: subclass } : {}),
      ...(spellcastingAbility ? { spellcastingAbility } : {}),
    });
  }

  return classes.length > 0
    ? classes
    : [{ className: 'Adventurer', level: 1, hitDie: 8, casterProgression: 'none' }];
}

function parseCastingActionEconomy(castingTime?: string): ActionEconomy {
  if (!castingTime) return 'action';
  const t = castingTime.trim().toLowerCase();
  if (/bonus\s*action|\b\d*\s*ba\b/.test(t)) return 'bonus_action';
  if (/reaction|\b\d*\s*r\b/.test(t)) return 'reaction';
  if (/\bfree\b|\bno\s*action\b/.test(t)) return 'free';
  return 'action';
}

function inferWeaponFormulas(
  atkBonusRaw: string,
  dmgFormulaRaw: string,
  srdAttackAbility: AbilityKey | undefined,
  abilityMods: Record<AbilityKey, number>,
  profBonus: number,
  isFinesse: boolean,
  isRanged: boolean,
  parsedAbilities: ReadonlySet<AbilityKey>
): { attackAbility: AbilityKey; attackBonusFormula: string; damageFormula: string } | undefined {
  const atkMatch = atkBonusRaw.trim().match(/^([+-]?\d+)$/);
  const dmgMatch = dmgFormulaRaw.trim().match(/^(\d+d\d+)([+-]\d+)?$/i);
  if (!atkMatch?.[1] || !dmgMatch?.[1]) return undefined;

  const atkVal = Number.parseInt(atkMatch[1], 10);
  const dice = dmgMatch[1].toLowerCase();
  const dmgBonus = dmgMatch[2] ? Number.parseInt(dmgMatch[2], 10) : 0;

  const candidates: AbilityKey[] = isFinesse
    ? abilityMods.dex >= abilityMods.str
      ? ['dex', 'str']
      : ['str', 'dex']
    : srdAttackAbility
    ? [srdAttackAbility]
    : isRanged
    ? ['dex', 'str']
    : ['str', 'dex'];

  for (const ab of candidates) {
    if (!parsedAbilities.has(ab)) continue;
    const mod = abilityMods[ab];
    for (const magicBonus of [0, 1, 2, 3]) {
      if (atkVal === mod + profBonus + magicBonus && dmgBonus === mod + magicBonus) {
        const bonusSuffix = magicBonus > 0 ? `+${magicBonus}` : '';
        return {
          attackAbility: ab,
          attackBonusFormula: `@mod+@prof${bonusSuffix}`,
          damageFormula: `${dice}+@mod${bonusSuffix}`,
        };
      }
    }
  }
  return undefined;
}

/**
 * Pure map-based converter from extracted PDF AcroForm key/value pairs into RawCharacterState.
 * Testable in Node/Vitest without needing a browser Canvas/DOM.
 */
export function buildCharacterFromDdbFields(
  fields: Record<string, string>,
  fallbackName = 'Imported D&D Beyond Hero',
  /** Which rules the sheet uses: decides which weapon / spell entries match and how slots are worked out. */
  ruleset: ChoosableRuleset = '2014',
  /** Extra SRD entries to match against (the built-in JSON content, e.g. the 2024 spells); the hand-made ones win ties. */
  extraPool: readonly CompendiumEntity[] = []
): PdfImportSummary {
  const warnings: string[] = [];
  const char = createBlankCharacter(`ddb-${Date.now().toString(36)}`, fallbackName);
  char.ruleset = ruleset;
  char.bonusAbilities = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };
  char.saveProficiencies = [];
  char.resources = [];
  (Object.keys(char.skillProficiencies) as SkillKey[]).forEach((k) => {
    char.skillProficiencies[k] = 0;
  });

  const normalizedFields = new Map<string, string>();
  for (const [rawKey, rawVal] of Object.entries(fields)) {
    const trimmedVal = rawVal.trim();
    if (!trimmedVal) continue;
    const normKey = rawKey.trim().toLowerCase();
    if (!normalizedFields.has(normKey)) {
      normalizedFields.set(normKey, trimmedVal);
    }
  }

  const getField = (...candidates: string[]): string => {
    for (const c of candidates) {
      const exact = fields[c];
      if (exact && exact.trim()) return exact.trim();
      const norm = normalizedFields.get(c.trim().toLowerCase());
      if (norm) return norm;
    }
    return '';
  };

  const hasFieldKey = (candidate: string): boolean => {
    const target = candidate.trim().toLowerCase();
    return Object.keys(fields).some((k) => k.trim().toLowerCase() === target);
  };

  const charName = getField('CharacterName', 'CharacterName 2', 'Name');
  if (charName) char.name = charName;

  const species = getField('Race ', 'Race', 'Species');
  if (species) char.species = species;

  const bg = getField('Background');
  if (bg) char.background = bg;

  const classLevelRaw = getField('ClassLevel', 'CLASS  LEVEL', 'Class & Level');
  if (classLevelRaw) {
    char.classes = parseClassString(classLevelRaw);
  } else {
    warnings.push('Could not locate Class & Level field in PDF; defaulted to Level 1.');
  }

  const abilityKeys: Array<{ key: AbilityKey; names: string[] }> = [
    { key: 'str', names: ['STR', 'STRscore', 'Strength'] },
    { key: 'dex', names: ['DEX', 'DEXscore', 'Dexterity'] },
    { key: 'con', names: ['CON', 'CONscore', 'Constitution'] },
    { key: 'int', names: ['INT', 'INTscore', 'Intelligence'] },
    { key: 'wis', names: ['WIS', 'WISscore', 'Wisdom'] },
    { key: 'cha', names: ['CHA', 'CHAscore', 'Charisma'] },
  ];

  const parsedAbilities = new Set<AbilityKey>();
  for (const { key, names } of abilityKeys) {
    const rawVal = getField(...names);
    const parsed = Number.parseInt(rawVal, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 30) {
      char.baseAbilities[key] = parsed;
      parsedAbilities.add(key);
    }
  }

  const maxHp = Number.parseInt(getField('MaxHP', 'HPMax'), 10);
  const curHp = Number.parseInt(getField('CurrentHP', 'HPCurrent'), 10);
  const tempHp = Number.parseInt(getField('TempHP', 'HPTemp'), 10);
  if (!Number.isNaN(maxHp) && maxHp > 0) {
    char.hp.max = maxHp;
    char.hp.current = !Number.isNaN(curHp) ? Math.min(maxHp, Math.max(0, curHp)) : maxHp;
  }
  if (!Number.isNaN(tempHp) && tempHp > 0) {
    char.hp.temp = tempHp;
  }

  const acVal = Number.parseInt(getField('AC'), 10);
  const parsedAc = !Number.isNaN(acVal) && acVal > 0 ? acVal : undefined;

  // Extract Save & Skill Proficiencies from D&D Beyond checkbox fields
  const addSaveProf = (ab: AbilityKey) => {
    if (!char.saveProficiencies.includes(ab)) {
      char.saveProficiencies.push(ab);
    }
  };
  for (const [k, v] of Object.entries(fields)) {
    const trimmedKey = k.trim();
    const trimmedVal = v.trim();
    const isChecked =
      trimmedVal === 'Yes' ||
      trimmedVal === 'On' ||
      trimmedVal === 'true' ||
      trimmedVal === 'P' ||
      trimmedVal === 'E' ||
      trimmedVal === '•';
    if (!isChecked) continue;

    if (/save.*prof|st\s*prof|^(str|dex|con|int|wis|cha)prof$/i.test(trimmedKey)) {
      if (/str/i.test(trimmedKey)) addSaveProf('str');
      if (/dex/i.test(trimmedKey)) addSaveProf('dex');
      if (/con/i.test(trimmedKey)) addSaveProf('con');
      if (/int/i.test(trimmedKey)) addSaveProf('int');
      if (/wis/i.test(trimmedKey)) addSaveProf('wis');
      if (/cha/i.test(trimmedKey)) addSaveProf('cha');
    }

    const cleanedSkillName = trimmedKey.replace(/prof|check|box|skill/gi, '').trim();
    for (const { pattern, key } of PDF_SKILL_MAP) {
      if (pattern.test(cleanedSkillName)) {
        char.skillProficiencies[key] = trimmedVal === 'E' ? 2 : 1;
      }
    }
  }

  // Extract Speed, Senses, Proficiencies, and Details if present
  const speedRaw = getField('Speed');
  const walkMatch = speedRaw.match(/(\d+)\s*ft/i);
  if (walkMatch?.[1]) {
    char.speeds = { walk: Number.parseInt(walkMatch[1], 10) };
  }
  const sensesRaw = [getField('Senses'), getField('AdditionalSenses'), getField('Passive1')]
    .filter(Boolean)
    .join(' ');
  const dvMatch = sensesRaw.match(/darkvision\s*(\d+)\s*ft/i);
  if (dvMatch?.[1]) {
    char.senses = { darkvision: Number.parseInt(dvMatch[1], 10) };
  } else if (/(?<!half[-\s])\borc\b/i.test(char.species) && char.ruleset === '2024') {
    char.senses = { darkvision: 120 };
  } else if (/elf|dwarf|gnome|half-orc|\borc\b|tiefling/i.test(char.species)) {
    char.senses = { darkvision: 60 };
  }
  const profLangRaw = getField('ProficienciesLang', 'Proficiencies');
  if (profLangRaw) {
    char.notes = {
      bio: char.notes?.bio ?? '',
      campaign: char.notes?.campaign ?? '',
      proficiencies: profLangRaw,
    };
    const structured = {
      armor: [] as string[],
      weapons: [] as string[],
      tools: [] as string[],
      languages: [] as string[],
    };
    let currentSection: keyof typeof structured | null = null;
    let foundSection = false;
    for (const rawLine of profLangRaw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const headerMatch = line.match(/^===\s*([A-Z\s]+?)\s*===$/i);
      if (headerMatch?.[1]) {
        const key = headerMatch[1].trim().toLowerCase();
        if (key === 'armor') currentSection = 'armor';
        else if (key === 'weapons') currentSection = 'weapons';
        else if (key === 'tools') currentSection = 'tools';
        else if (key === 'languages') currentSection = 'languages';
        else currentSection = null;
        foundSection = true;
        continue;
      }
      if (!currentSection) continue;
      const tokens = line
        .split(/,+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && !/^(none|—|-)$/i.test(s) && !/^===.*===$/.test(s));
      for (const token of tokens) {
        if (!structured[currentSection].includes(token)) {
          structured[currentSection].push(token);
        }
      }
    }
    if (foundSection) {
      char.structuredProficiencies = structured;
    }
  }
  const alignment = getField('Alignment');
  const size = getField('Size', 'SIZE');
  const traits = getField('PersonalityTraits ', 'PersonalityTraits');
  const ideals = getField('Ideals');
  const bonds = getField('Bonds');
  const flaws = getField('Flaws');
  const backstory = getField('Backstory').replace(/\u00a0/g, ' ');
  if (alignment || size || traits || ideals || bonds || flaws || backstory) {
    char.details = {
      ...(char.details ?? {}),
      alignment: alignment || undefined,
      size: size || undefined,
      traits: traits || undefined,
      ideals: ideals || undefined,
      bonds: bonds || undefined,
      flaws: flaws || undefined,
      backstory: backstory || undefined,
    };
  }

  const totalLevel = char.classes.reduce((sum, c) => sum + c.level, 0) || 1;
  const profBonus = computeProficiencyBonus(totalLevel);
  const abilityMods: Record<AbilityKey, number> = {
    str: computeAbilityModifier(char.baseAbilities.str + char.bonusAbilities.str),
    dex: computeAbilityModifier(char.baseAbilities.dex + char.bonusAbilities.dex),
    con: computeAbilityModifier(char.baseAbilities.con + char.bonusAbilities.con),
    int: computeAbilityModifier(char.baseAbilities.int + char.bonusAbilities.int),
    wis: computeAbilityModifier(char.baseAbilities.wis + char.bonusAbilities.wis),
    cha: computeAbilityModifier(char.baseAbilities.cha + char.bonusAbilities.cha),
  };

  // Extract Weapons / Attacks (Wpn Name, Wpn1 AtkBonus, Wpn1 Damage, Wpn Notes 1..5)
  const importedItems: CompendiumEntity[] = [];
  const masteryKeywords: WeaponMastery[] = ['Cleave', 'Graze', 'Nick', 'Push', 'Sap', 'Slow', 'Topple', 'Vex'];
  for (let i = 1; i <= 5; i++) {
    const wpnName = getField(`Wpn Name ${i === 1 ? '' : i}`.trim(), `Wpn${i} Name`);
    if (!wpnName) continue;
    const atkBonus = getField(`Wpn${i} AtkBonus`, `Wpn${i} AtkBonus `);
    const dmgRaw = getField(`Wpn${i} Damage`, `Wpn${i} Damage `);
    const wpnNotes = getField(`Wpn Notes ${i}`, `Wpn${i} Notes`, `WpnNotes${i}`);
    const dmgTrimmed = dmgRaw.trim();
    const dmgPrimaryMatch = dmgTrimmed.match(/^([0-9dD+\-\s]+?)\s+([a-zA-Z]{3,})(?:\s|$)/);
    const parsedDmgFormula = (dmgPrimaryMatch ? dmgPrimaryMatch[1] ?? '' : dmgTrimmed).replace(/\s+/g, '');
    const parsedDmgType = dmgPrimaryMatch?.[2]?.toLowerCase();
    if (dmgPrimaryMatch && dmgPrimaryMatch[0].length < dmgTrimmed.length) {
      const trailing = dmgTrimmed.slice(dmgPrimaryMatch[0].length).trim();
      if (trailing && /\d+d\d+/i.test(trailing)) {
        warnings.push(`${wpnName}: kept primary damage "${parsedDmgFormula}${parsedDmgType ? ` ${parsedDmgType}` : ''}"; extra damage "${trailing}" needs manual review.`);
      }
    }

    const srdWpn = findSrdEntityMatch(wpnName, ['weapon', 'gear'], char.ruleset, extraPool);
    if (srdWpn) {
      const clone = structuredClone(srdWpn);
      clone.id = `ddb-wpn-${i}-${srdWpn.id}`;
      clone.name = wpnName;
      clone.equipped = true;
      if (clone.activities[0]) {
        const propsText = [wpnNotes, ...(clone.weapon?.properties ?? []), ...clone.entries].join(' ');
        const isFinesse = /\bfinesse\b/i.test(propsText);
        const isRanged =
          Boolean(clone.weapon?.ranged) ||
          (/\branged\b/i.test(propsText) && !/\bmelee\b/i.test(propsText));
        const inferred =
          atkBonus && parsedDmgFormula
            ? inferWeaponFormulas(
                atkBonus,
                parsedDmgFormula,
                clone.activities[0].attackAbility,
                abilityMods,
                profBonus,
                isFinesse,
                isRanged,
                parsedAbilities
              )
            : undefined;
        if (inferred) {
          clone.activities[0].attackAbility = inferred.attackAbility;
          clone.activities[0].attackBonusFormula = inferred.attackBonusFormula;
          clone.activities[0].damageFormula = inferred.damageFormula;
        } else {
          if (atkBonus) clone.activities[0].attackBonusFormula = atkBonus;
          if (parsedDmgFormula) clone.activities[0].damageFormula = parsedDmgFormula;
        }
        if (parsedDmgType) clone.activities[0].damageType = parsedDmgType;
      }
      if (wpnNotes && !clone.entries.includes(wpnNotes)) {
        clone.entries = [wpnNotes, ...clone.entries];
      }
      importedItems.push(clone);
      continue;
    }

    const detectedMastery = masteryKeywords.find((m) =>
      new RegExp(`\\b${m}\\b`, 'i').test(wpnNotes)
    );
    const propertyHints = [
      'Simple',
      'Martial',
      'Melee',
      'Ranged',
      'Finesse',
      'Light',
      'Thrown',
      'Versatile',
      'Two-Handed',
      'Heavy',
      'Reach',
      'Loading',
      'Ammunition',
    ].filter((prop) => new RegExp(`\\b${prop}\\b`, 'i').test(wpnNotes));
    const entries: string[] = [];
    if (wpnNotes) entries.push(wpnNotes);
    if (propertyHints.length > 0 && !wpnNotes) entries.push(`Properties: ${propertyHints.join(', ')}`);
    if (entries.length === 0) entries.push(`Imported weapon: ${wpnName}`);

    const inferredFallback =
      atkBonus && parsedDmgFormula
        ? inferWeaponFormulas(
            atkBonus,
            parsedDmgFormula,
            undefined,
            abilityMods,
            profBonus,
            /\bfinesse\b/i.test(wpnNotes),
            /\branged\b/i.test(wpnNotes) && !/\bmelee\b/i.test(wpnNotes),
            parsedAbilities
          )
        : undefined;

    const isUnarmedStrike = /^unarmed\s+strike$/i.test(wpnName.trim());
    const parsedAtkNum = Number.parseInt(atkBonus.replace(/\s+/g, ''), 10);
    const parsedDmgNum = Number.parseInt(parsedDmgFormula, 10);
    const unarmedMatchesStr =
      isUnarmedStrike &&
      Number.isFinite(parsedAtkNum) &&
      parsedAtkNum === abilityMods.str + profBonus &&
      /^\d+$/.test(parsedDmgFormula) &&
      parsedDmgNum === 1 + abilityMods.str;

    importedItems.push({
      id: `ddb-wpn-${i}-${Date.now().toString(36)}`,
      name: wpnName,
      source: 'D&D Beyond PDF',
      ruleset: char.ruleset,
      category: 'weapon',
      equipped: true,
      weaponMastery: detectedMastery,
      activities: [
        {
          id: `ddb-act-wpn-${i}`,
          name: wpnName,
          type: 'attack',
          actionEconomy: 'action',
          ...(unarmedMatchesStr
            ? { attackAbility: 'str' as AbilityKey }
            : inferredFallback
              ? { attackAbility: inferredFallback.attackAbility }
              : {}),
          attackBonusFormula: unarmedMatchesStr
            ? '@mod+@prof'
            : inferredFallback?.attackBonusFormula || atkBonus || '@str + @prof',
          damageFormula: unarmedMatchesStr
            ? '1+@mod'
            : inferredFallback?.damageFormula || parsedDmgFormula || '1d8',
          damageType: parsedDmgType || (isUnarmedStrike ? 'bludgeoning' : 'slashing'),
          description: wpnNotes
            ? `${wpnNotes} (${atkBonus || 'attack'}, ${dmgRaw || 'damage'})`
            : `Imported from D&D Beyond PDF (${atkBonus || 'attack'}, ${dmgRaw || 'damage'}).`,
        },
      ],
      entries,
    });
  }

  // Extract Spells (Spells 1014..1099 and spellName0..spellName99)
  const seenSpellKeys = new Set<string>();
  const addImportedSpell = (
    spellName: string,
    opts?: {
      source?: string;
      prepared?: boolean;
      castingTime?: string;
      range?: string;
      components?: string;
      duration?: string;
      notes?: string;
      saveHit?: string;
      inferredLevel?: number;
    }
  ) => {
    const sourceLabel = opts?.source?.trim() || '';
    const dedupeKey = `${normalizeLookupName(spellName)}::${normalizeLookupName(sourceLabel)}`;
    if (seenSpellKeys.has(dedupeKey)) return;
    seenSpellKeys.add(dedupeKey);

    const isAlwaysPrep = /\balways\s+prepared\b/i.test(spellName) || /\balways\s+prepared\b/i.test(opts?.notes ?? '');
    const prepared = opts?.prepared ?? true;
    const extraEntries: string[] = [];
    if (sourceLabel) extraEntries.push(`Source: ${sourceLabel}`);
    if (opts?.notes) extraEntries.push(opts.notes);

    const saveMatch = opts?.saveHit?.match(/\b(STR|DEX|CON|INT|WIS|CHA)\b(?:\s*(\d+))?/i);
    const saveAbility = saveMatch?.[1] ? (saveMatch[1].toLowerCase() as AbilityKey) : undefined;
    const hasSpellAttack = Boolean(opts?.saveHit?.match(/\b(?:Melee|Ranged)\s*([+-]\d+)\b/i));

    const chargeMatch = opts?.notes?.match(/\b(\d+)\s*Charges?\b/i);
    let chargeResourceCost: { poolId: string; amount: number } | undefined;
    if (chargeMatch?.[1] && sourceLabel) {
      const maxCharges = Math.max(1, Number.parseInt(chargeMatch[1], 10) || 1);
      const poolId = `item-charge-${slugifyPdfToken(sourceLabel) || 'item'}`;
      if (!char.resources.some((r) => r.id === poolId)) {
        char.resources.push({
          id: poolId,
          name: `${sourceLabel} Charges`,
          current: maxCharges,
          max: maxCharges,
          recovery: 'long_rest',
        });
      }
      chargeResourceCost = { poolId, amount: 1 };
    }

    const isConcentration = Boolean(opts?.duration && /\bconcentration\b/i.test(opts.duration));
    const spellActionEconomy = parseCastingActionEconomy(opts?.castingTime);
    const isClassSource =
      !sourceLabel ||
      /^(ranger|wizard|cleric|druid|bard|paladin|sorcerer|warlock|artificer)$/i.test(sourceLabel);
    const excludeFromSpellLimits = !isClassSource || Boolean(chargeResourceCost);

    const srdSpell = findSrdEntityMatch(spellName, ['spell'], char.ruleset, extraPool);
    if (srdSpell) {
      const clone = structuredClone(srdSpell);
      const sourceSlug = sourceLabel ? slugifyPdfToken(sourceLabel) : '';
      const sourceSuffix = sourceSlug ? `-${sourceSlug}` : '';
      clone.id = `ddb-spell-${srdSpell.id}${sourceSuffix}`;
      if (sourceLabel && !isClassSource) {
        clone.source = sourceLabel;
      }
      clone.equipped = true;
      clone.prepared = prepared;
      if (isAlwaysPrep) clone.alwaysPrepared = true;
      if (excludeFromSpellLimits) clone.excludeFromSpellLimits = true;
      if (clone.concentration === undefined && isConcentration) clone.concentration = true;
      if (opts?.castingTime) clone.castingTime = opts.castingTime;
      if (opts?.range) clone.range = opts.range;
      if (opts?.components) clone.components = opts.components;
      if (opts?.duration) clone.duration = opts.duration;
      if (extraEntries.length > 0) {
        clone.entries = [...extraEntries, ...clone.entries];
      }
      if (!clone.activities[0]) {
        clone.activities.push({
          id: `act-${clone.id}`,
          name: `Cast ${clone.name}`,
          type: 'utility',
          actionEconomy: spellActionEconomy,
          description: opts?.notes || clone.entries[0] || clone.name,
        });
      }
      if (clone.activities[0]) {
        if (saveAbility) {
          clone.activities[0].type = 'save';
          clone.activities[0].saveAbility = saveAbility;
          clone.activities[0].saveDcFormula = clone.activities[0].saveDcFormula || '8+@prof+@spell';
        } else if (hasSpellAttack && clone.activities[0].type === 'utility') {
          clone.activities[0].type = 'attack';
          clone.activities[0].attackBonusFormula = clone.activities[0].attackBonusFormula || '@prof+@spell';
        }
        if (chargeResourceCost) {
          clone.activities[0].resourceCost = chargeResourceCost;
        }
      }
      importedItems.push(clone);
      return;
    }

    const inferredLevel = opts?.inferredLevel ?? 1;
    const spellSlotCost =
      !chargeResourceCost && isClassSource && inferredLevel >= 1
        ? { poolId: `spell_slot_${inferredLevel}`, amount: 1 }
        : undefined;

    const spellSlug = slugifyPdfToken(spellName) || 'spell';
    importedItems.push({
      id: `ddb-spell-${spellSlug}-${seenSpellKeys.size}`,
      name: spellName,
      source: sourceLabel || 'D&D Beyond PDF',
      ruleset: char.ruleset,
      category: 'spell',
      equipped: true,
      prepared,
      alwaysPrepared: isAlwaysPrep || undefined,
      excludeFromSpellLimits: excludeFromSpellLimits || undefined,
      concentration: isConcentration || undefined,
      castingTime: opts?.castingTime || undefined,
      range: opts?.range || undefined,
      components: opts?.components || undefined,
      duration: opts?.duration || undefined,
      spellLevel: inferredLevel,
      activities: [
        {
          id: `act-ddb-${spellSlug}-${seenSpellKeys.size}`,
          name: `Cast ${spellName}`,
          type: saveAbility ? 'save' : hasSpellAttack ? 'attack' : 'utility',
          actionEconomy: spellActionEconomy,
          saveAbility,
          saveDcFormula: saveAbility ? '8+@prof+@spell' : undefined,
          attackBonusFormula: hasSpellAttack ? '@prof+@spell' : undefined,
          resourceCost: chargeResourceCost ?? spellSlotCost,
          description: opts?.notes || 'Imported spell from D&D Beyond character sheet PDF.',
        },
      ],
      entries: extraEntries.length > 0 ? extraEntries : [`Imported spell: ${spellName}`],
    });
  };

  const headerLevels = new Map<number, number>();
  let sawSpellBeforeHeader = false;
  let sawAnySpell = false;
  for (const [k, v] of Object.entries(fields)) {
    const trimmedKey = k.trim();
    const trimmedVal = v.trim();
    if (!trimmedVal) continue;
    const hm = trimmedKey.match(/^spellHeader(\d*)$/i);
    if (hm) {
      if (sawAnySpell) sawSpellBeforeHeader = true;
      const hIdx = hm[1] ? Number.parseInt(hm[1], 10) : 0;
      if (/cantrip/i.test(trimmedVal)) {
        headerLevels.set(hIdx, 0);
      } else {
        const lvlMatch = trimmedVal.match(/(\d+)(?:st|nd|rd|th)\s*level/i);
        if (lvlMatch?.[1]) {
          headerLevels.set(hIdx, Math.max(0, Number.parseInt(lvlMatch[1], 10) || 1));
        }
      }
    } else if (/^spellName\d+$/i.test(trimmedKey) && trimmedVal.length > 1) {
      sawAnySpell = true;
    }
  }
  const headersGroupedBeforeSpells = !sawSpellBeforeHeader && headerLevels.size > 0;
  const sortedHeaderIndices = [...headerLevels.keys()].sort((a, b) => a - b);
  const resolveSpellLevelForIndex = (idxNum: number, fallbackLevel: number): number => {
    const firstHeader = sortedHeaderIndices[0];
    let resolved = firstHeader !== undefined ? (headerLevels.get(firstHeader) ?? fallbackLevel) : fallbackLevel;
    for (const hIdx of sortedHeaderIndices) {
      if (hIdx <= idxNum) resolved = headerLevels.get(hIdx) ?? resolved;
      else break;
    }
    return resolved;
  };

  let currentSpellLevel = 1;
  for (const [k, v] of Object.entries(fields)) {
    const trimmedKey = k.trim();
    const trimmedVal = v.trim();
    if (!trimmedVal) continue;

    if (/^spellHeader\d*$/i.test(trimmedKey)) {
      if (/cantrip/i.test(trimmedVal)) {
        currentSpellLevel = 0;
      } else {
        const lvlMatch = trimmedVal.match(/(\d+)(?:st|nd|rd|th)\s*level/i);
        if (lvlMatch?.[1]) {
          currentSpellLevel = Math.max(0, Number.parseInt(lvlMatch[1], 10) || 1);
        }
      }
      continue;
    }

    if (trimmedVal.length <= 1) continue;

    const spellNameMatch = trimmedKey.match(/^spellName(\d+)$/i);
    if (spellNameMatch?.[1]) {
      const idx = spellNameMatch[1];
      const idxNum = Number.parseInt(idx, 10) || 0;
      const prepRaw = getField(`spellPrepared${idx}`);
      const hasPrepKey = hasFieldKey(`spellPrepared${idx}`);
      const isPrepared = hasPrepKey
        ? ['o', 'on', 'yes', 'p', 'true', '•'].includes(prepRaw.toLowerCase())
        : true;
      addImportedSpell(trimmedVal, {
        source: getField(`spellSource${idx}`),
        prepared: isPrepared,
        castingTime: getField(`spellCastingTime${idx}`),
        range: getField(`spellRange${idx}`),
        components: getField(`spellComponents${idx}`),
        duration: getField(`spellDuration${idx}`),
        notes: getField(`spellNotes${idx}`),
        saveHit: getField(`spellSaveHit${idx}`),
        inferredLevel: headersGroupedBeforeSpells
          ? resolveSpellLevelForIndex(idxNum, currentSpellLevel)
          : currentSpellLevel,
      });
      continue;
    }

    if (/^Spells\s+\d+$/i.test(trimmedKey)) {
      addImportedSpell(trimmedVal, { inferredLevel: currentSpellLevel });
    }
  }

  // Extract Equipment lines (Eq Name0..29 & EqName0..29) & match against SRD Gear/Armor
  for (let i = 0; i < 30; i++) {
    const eqName = getField(`Eq Name${i}`, `EqName${i}`);
    if (!eqName) continue;
    const qtyRaw = getField(`Eq Qty${i}`, `EqQty${i}`);
    const weightRaw = getField(`Eq Weight${i}`, `EqWeight${i}`);
    const parsedQty = Number.parseInt(qtyRaw.replace(/[^\d]/g, ''), 10);
    const quantity = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;
    const parsedWeight = Number.parseFloat(weightRaw.replace(/[^\d.]/g, ''));
    // D&D Beyond PDF's Eq Weight column is total stack weight, while computeCarryLoad multiplies weight * quantity.
    const weight =
      Number.isFinite(parsedWeight) && parsedWeight >= 0
        ? quantity > 1
          ? Math.round((parsedWeight / quantity) * 1000) / 1000
          : parsedWeight
        : undefined;

    const existing = importedItems.find(
      (it) => it.name.toLowerCase() === eqName.toLowerCase() && it.category !== 'spell'
    );
    if (existing) {
      const fromEquipmentRow = existing.id.startsWith('ddb-eq-');
      if (fromEquipmentRow) {
        const prevQty = existing.quantity ?? 1;
        const nextQty = prevQty + quantity;
        if (existing.weight !== undefined && weight !== undefined) {
          existing.weight = Math.round(((existing.weight * prevQty + weight * quantity) / nextQty) * 1000) / 1000;
        } else if (weight !== undefined) {
          existing.weight = weight;
        }
        existing.quantity = nextQty;
      } else {
        if (qtyRaw) existing.quantity = quantity;
        if (weight !== undefined) existing.weight = weight;
      }
      continue;
    }

    const srdEq = findSrdEntityMatch(eqName, ['armor', 'shield', 'gear', 'weapon'], char.ruleset, extraPool);
    if (srdEq) {
      const clone = structuredClone(srdEq);
      clone.id = `ddb-eq-${i}-${srdEq.id}`;
      clone.name = eqName;
      clone.equipped = clone.category === 'armor' || clone.category === 'shield';
      clone.quantity = quantity;
      if (weight !== undefined) clone.weight = weight;
      importedItems.push(clone);
    } else {
      importedItems.push({
        id: `ddb-eq-${i}-${slugifyPdfToken(eqName) || 'item'}`,
        name: eqName,
        source: 'D&D Beyond PDF',
        ruleset: char.ruleset,
        category: 'gear',
        quantity,
        weight,
        activities: [],
        entries: [`Imported equipment: ${eqName}`],
      });
    }
  }

  // Extract Attunement (Attuned Name1..5 & AttunedName1..5)
  const attunedNames = new Set<string>();
  for (let i = 1; i <= 5; i++) {
    const attuned = getField(`Attuned Name${i}`, `AttunedName${i}`);
    if (attuned) attunedNames.add(attuned.toLowerCase());
  }
  if (attunedNames.size > 0) {
    for (const item of importedItems) {
      if (attunedNames.has(item.name.toLowerCase())) {
        item.attuned = true;
      }
    }
  }

  // Extract Currency (CP, SP, EP, GP, PP)
  const parseCoin = (key: string): number => {
    const raw = getField(key).replace(/,/g, '');
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  };
  if (
    hasFieldKey('CP') ||
    hasFieldKey('SP') ||
    hasFieldKey('EP') ||
    hasFieldKey('GP') ||
    hasFieldKey('PP')
  ) {
    char.currency = {
      cp: parseCoin('CP'),
      sp: parseCoin('SP'),
      ep: parseCoin('EP'),
      gp: parseCoin('GP'),
      pp: parseCoin('PP'),
    };
  }

  // Extract Features, Traits, Subclass & Feats (FeaturesTraits1..4, Actions1, Actions2)
  const featureBlocks = [
    getField('FeaturesTraits1'),
    getField('FeaturesTraits2'),
    getField('FeaturesTraits3'),
    getField('FeaturesTraits4'),
    getField('Actions1'),
    getField('Actions2'),
  ]
    .filter(Boolean)
    .join('\n');

  if (featureBlocks) {
    const lines = featureBlocks.split(/\r?\n/);
    let currentCategory: 'feature' | 'feat' = 'feature';
    let currentName = '';
    let currentSource = '';
    let currentBody: string[] = [];

    const bestMeleeWeapon = importedItems.find(
      (it) =>
        it.category === 'weapon' &&
        it.equipped &&
        it.activities[0]?.damageFormula &&
        !it.entries.some((e) => /\branged\b/i.test(e))
    );

    const flushFeature = () => {
      const name = currentName.trim();
      if (!name) return;
      const bodyText = currentBody.join('\n').trim();
      if (!bodyText && /^(?:hit points|proficiencies)$/i.test(name)) return;

      if (/archetype|subclass/i.test(name)) {
        const subMatch = bodyText.match(/^\|\s*(.+)$/m);
        if (subMatch?.[1] && char.classes[0] && !char.classes[0].subclassName) {
          char.classes[0].subclassName = subMatch[1].trim();
        }
      }

      const norm = normalizeLookupName(name);
      const alreadyExists = importedItems.some(
        (it) =>
          (it.category === 'feature' || it.category === 'feat') &&
          normalizeLookupName(it.name) === norm
      );
      if (!alreadyExists) {
        const slug = slugifyPdfToken(name) || `feature-${importedItems.length}`;
        let actionEconomy: ActionEconomy = 'free';
        if (/\b1\s*Bonus\s*Action\b/i.test(bodyText)) actionEconomy = 'bonus_action';
        else if (/\b1\s*Reaction\b/i.test(bodyText)) actionEconomy = 'reaction';
        else if (/\b1\s*Action\b/i.test(bodyText)) actionEconomy = 'action';

        const isReactionWeaponAttack =
          /\bmake a melee weapon attack\b/i.test(bodyText) || /\bsentinel\s*attack\b/i.test(name);
        if (isReactionWeaponAttack && actionEconomy === 'free') {
          actionEconomy = 'reaction';
        }

        const restMatch = bodyText.match(/\b(\d+)\s*\/\s*(Long|Short)\s*Rest\b/i);
        let resourceCost: { poolId: string; amount: number } | undefined;
        if (restMatch?.[1] && restMatch[2]) {
          const maxUses = Math.max(1, Number.parseInt(restMatch[1], 10) || 1);
          const recovery = restMatch[2].toLowerCase() === 'short' ? 'short_rest' : 'long_rest';
          const poolId = `ddb-pool-${slug}`;
          if (!char.resources.some((r) => r.id === poolId)) {
            char.resources.push({
              id: poolId,
              name,
              current: maxUses,
              max: maxUses,
              recovery,
            });
          }
          resourceCost = { poolId, amount: 1 };
        }

        const entries: string[] = [];
        if (restMatch?.[0]) entries.push(`Uses: ${restMatch[0]}`);
        if (bodyText) entries.push(bodyText);

        const rawMatchedFeature = findSrdEntityMatch(
          name,
          ['feature', 'feat'],
          char.ruleset,
          extraPool,
          true
        );
        const matchedFeature =
          rawMatchedFeature && !isWrongClassFeature(rawMatchedFeature, char.classes)
            ? rawMatchedFeature
            : undefined;
        if (matchedFeature) {
          const clone = structuredClone(matchedFeature);
          clone.id = `ddb-${clone.category}-${slug}`;
          if (restMatch?.[0] && !clone.entries.some((e) => /Uses:/i.test(e))) {
            clone.entries = [`Uses: ${restMatch[0]}`, ...clone.entries];
          }
          if (resourceCost && clone.activities[0] && !clone.activities[0].resourceCost) {
            clone.activities[0].resourceCost = resourceCost;
          }
          if (clone.activities.length === 0) {
            clone.activities.push(
              isReactionWeaponAttack
                ? {
                    id: `ddb-act-${clone.category}-${slug}`,
                    name: clone.name,
                    type: 'attack',
                    actionEconomy,
                    attackAbility: bestMeleeWeapon?.activities[0]?.attackAbility || 'str',
                    attackBonusFormula:
                      bestMeleeWeapon?.activities[0]?.attackBonusFormula || '@str + @prof',
                    damageFormula:
                      bestMeleeWeapon?.activities[0]?.damageFormula || '1d8 + @str',
                    damageType: bestMeleeWeapon?.activities[0]?.damageType || 'slashing',
                    resourceCost,
                    description: bodyText || clone.entries[0] || clone.name,
                  }
                : {
                    id: `ddb-act-${clone.category}-${slug}`,
                    name: clone.name,
                    type: 'utility',
                    actionEconomy,
                    resourceCost,
                    description: bodyText || clone.entries[0] || clone.name,
                  }
            );
          }
          importedItems.push(clone);
        } else {
          importedItems.push({
            id: `ddb-${currentCategory}-${slug}`,
            name,
            source: currentSource || 'D&D Beyond PDF',
            ruleset: char.ruleset,
            category: currentCategory,
            activities: [
              isReactionWeaponAttack
                ? {
                    id: `ddb-act-${currentCategory}-${slug}`,
                    name,
                    type: 'attack',
                    actionEconomy,
                    attackAbility: bestMeleeWeapon?.activities[0]?.attackAbility || 'str',
                    attackBonusFormula:
                      bestMeleeWeapon?.activities[0]?.attackBonusFormula || '@str + @prof',
                    damageFormula:
                      bestMeleeWeapon?.activities[0]?.damageFormula || '1d8 + @str',
                    damageType: bestMeleeWeapon?.activities[0]?.damageType || 'slashing',
                    resourceCost,
                    description: bodyText || `${name} (${currentSource || 'D&D Beyond PDF'})`,
                  }
                : {
                    id: `ddb-act-${currentCategory}-${slug}`,
                    name,
                    type: 'utility',
                    actionEconomy,
                    resourceCost,
                    description: bodyText || `${name} (${currentSource || 'D&D Beyond PDF'})`,
                  },
            ],
            entries: entries.length > 0 ? entries : [name],
          });
        }
      }

      currentName = '';
      currentSource = '';
      currentBody = [];
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      const sectionMatch = line.match(/^===\s*(.+?)\s*===$/);
      if (sectionMatch?.[1]) {
        flushFeature();
        currentCategory = /\bfeats?\b/i.test(sectionMatch[1]) ? 'feat' : 'feature';
        continue;
      }
      const featureMatch = line.match(/^\*\s+(.+?)(?:\s+•\s+(.+))?$/);
      if (featureMatch?.[1]) {
        flushFeature();
        currentName = featureMatch[1].trim();
        currentSource = featureMatch[2]?.trim() ?? '';
        continue;
      }
      if (currentName && line) {
        currentBody.push(line);
      }
    }
    flushFeature();
  }

  char.items = importedItems;
  char.resources = syncSpellSlotPools(char.classes, char.resources, char.ruleset);
  if (parsedAc !== undefined) {
    const resolved = computeCharacterSheet(char);
    if (resolved.ac.final !== parsedAc) {
      char.overrides.ac = parsedAc;
    }
  }
  const unmappedFields = findUnmappedDdbFields(fields);
  if (unmappedFields.length > 0) {
    const preview = unmappedFields.slice(0, 8).join(', ');
    const more = unmappedFields.length > 8 ? ` (+${unmappedFields.length - 8} more)` : '';
    warnings.push(`${unmappedFields.length} unmapped PDF field${unmappedFields.length === 1 ? '' : 's'} skipped: ${preview}${more}.`);
  }

  return {
    character: char,
    extractedFieldsCount: Object.keys(fields).length,
    warnings,
    ...(unmappedFields.length > 0 ? { unmappedFields } : {}),
  };
}

/** Reads every filled form field of a D&D Beyond character sheet PDF (once; the rules choice can change afterwards). */
export async function readDdbPdfFields(arrayBuffer: ArrayBuffer): Promise<Record<string, string>> {
  const pdfjsLib = await import('pdfjs-dist');
  const { default: pdfWorkerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const fields: Record<string, string> = {};

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const annotations = await page.getAnnotations();
    for (const ann of annotations) {
      const fieldName = typeof ann.fieldName === 'string' ? ann.fieldName : '';
      if (!fieldName) continue;
      if (typeof ann.fieldValue === 'string' && ann.fieldValue.trim() !== '') {
        fields[fieldName] = ann.fieldValue.trim();
      } else if (ann.checkBox && Boolean(ann.fieldValue) && ann.fieldValue !== 'Off') {
        fields[fieldName] = 'Yes';
      } else if (ann.checkBox && ann.fieldValue === 'Off' && /^spellPrepared\d+$/i.test(fieldName)) {
        fields[fieldName] = 'Off';
      }
    }
  }
  return fields;
}

/** Fields (already read) -> character, for the chosen rules. */
export function buildCharacterFromPdfFields(
  fields: Record<string, string>,
  fileName: string | undefined,
  ruleset: ChoosableRuleset = '2014',
  extraPool: readonly CompendiumEntity[] = []
): PdfImportSummary {
  const baseTitle = fileName ? fileName.replace(/\.pdf$/i, '') : 'Imported D&D Beyond Hero';
  const summary = buildCharacterFromDdbFields(fields, baseTitle, ruleset, extraPool);
  if (summary.extractedFieldsCount === 0) {
    summary.warnings.push(
      'No fillable AcroForm fields detected (PDF may be flattened). Created baseline sheet—use Ctrl+K Markdown/JSON import or Build/Level Up to customize.'
    );
  }
  return summary;
}

/** Reads a D&D Beyond exported character sheet PDF in the browser (pdfjs-dist) into a character. */
export async function parseDndBeyondPdfBuffer(
  arrayBuffer: ArrayBuffer,
  fileName?: string,
  ruleset: ChoosableRuleset = '2014'
): Promise<PdfImportSummary> {
  return buildCharacterFromPdfFields(await readDdbPdfFields(arrayBuffer), fileName, ruleset);
}
