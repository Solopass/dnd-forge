import type { RawCharacterState } from '../types/character';
import type { CompendiumEntity } from '../types/compendium';
import { computeProficiencyBonus } from './rules-math';
import { srdWeaponRow, srdWeaponValues } from './srd-weapon-table';

export type ContentLintCode =
  | 'weapon-missing-damage'
  | 'weapon-as-gear'
  | 'magic-bonus-missing'
  | 'weight-sanity'
  | 'category-placeholder-weight'
  | 'monster-stub'
  | 'magic-weapon-base-mismatch'
  | 'character-prof-mismatch';

export interface ContentLintIssue {
  code: ContentLintCode;
  severity: 'error' | 'warning';
  id: string;
  name: string;
  category: string;
  detail: string;
}

const DICE_RE = /\b\d*d\d+\b|\b1\b/i;

function isUmbrellaPlusItem(name: string): boolean {
  return /\+1,\s*\+2,\s*or\s*\+3/i.test(name);
}

function isMundaneShield(e: CompendiumEntity): boolean {
  return e.category === 'shield' && e.name.trim().toLowerCase() === 'shield';
}

function hasMagicBonusApplied(e: CompendiumEntity, bonus: number): boolean {
  if (e.magicBonus === bonus) return true;
  if (e.category === 'weapon') {
    const atk = e.activities.find((a) => a.type === 'attack');
    const re = new RegExp(`\\+\\s*${bonus}(?:\\b|$)`);
    if (atk && atk.attackBonusFormula && atk.damageFormula && re.test(atk.attackBonusFormula) && re.test(atk.damageFormula)) {
      return true;
    }
  }
  // Armor/shields often store their +N bonus as an AC modifier or acFlatBonus (e.g. `acFlatBonus: 2 + N` on a shield)
  // rather than in `magicBonus` (which would double-count if both were set).
  if (e.category === 'armor' || e.category === 'shield') {
    const acMods = (e.modifiers ?? []).filter((m) => m.target === 'ac.bonus');
    if (acMods.some((m) => m.value === bonus)) return true;
    if (e.category === 'shield' && (e.acFlatBonus === 2 + bonus || acMods.some((m) => m.value === 2 + bonus))) return true;
    if (e.category === 'armor' && e.acFormula && e.name.toLowerCase().includes('plate') && e.acFormula.base === 18 + bonus) return true;
  }
  return false;
}

const KNOWN_MAGIC_WEAPON_EXCEPTIONS: Readonly<Record<string, { damageType?: string; finesse?: boolean }>> = {
  'sun blade': { damageType: 'radiant', finesse: true },
};

function isNet(name: string): boolean {
  return name.trim().toLowerCase() === 'net';
}

function isAmmunition(e: CompendiumEntity): boolean {
  return /\b(arrows?|bolts?|bullets?|needles?|sling\s+bullets?)\b/i.test(e.name);
}

/** Extracts an expected magic bonus (+1, +2, or +3) from an item's name or first description lines. */
export function expectedMagicBonus(e: CompendiumEntity): number | null {
  if (e.category !== 'weapon' && e.category !== 'armor' && e.category !== 'shield') return null;

  // Name match: "+1 Longsword", "Longsword +2", "Shield, +3", "Arrow +1"
  const nameMatch = /(?:^|\s|,)\+([123])\b|\b\+([123])(?:\s|,|$)/.exec(e.name);
  if (nameMatch) {
    return Number(nameMatch[1] ?? nameMatch[2]);
  }

  // Description match for explicit magic bonus text (avoid matching generic "+1d6" or "+2 to Dexterity")
  const text = [...e.entries, ...e.activities.map((a) => a.description ?? '')].join(' ');
  const descMatch =
    /\b(?:gain|have|has|grants?)\s+a\s+\+([123])\s+bonus\s+to\s+(?:attack(?:\s+and\s+damage)?\s+rolls?|ac|armor\s+class)\b/i.exec(text) ??
    /\+\s*([123])\s+bonus\s+to\s+(?:attack\s+and\s+damage\s+rolls?|ac|armor\s+class)\b/i.exec(text);
  if (descMatch) {
    return Number(descMatch[1]);
  }
  return null;
}

/** Extracts a single named SRD base weapon from a magic weapon's header (e.g. "Weapon (Longsword)"). */
function namedSingleBaseWeapon(e: CompendiumEntity): string | null {
  if (e.category !== 'weapon') return null;
  const header = e.entries[0] ?? '';
  const m = /\bweapon\s*\(([^)]+)\)/i.exec(header);
  if (!m?.[1]) return null;
  const spec = m[1].trim();
  if (/\bany\b/i.test(spec) || /\bor\b/i.test(spec) || spec.includes(',')) return null;
  return spec;
}

function normalizeDice(formula: string | undefined): string {
  if (!formula) return '';
  const m = /(\d+d\d+)/i.exec(formula);
  if (m?.[1]) return m[1].toLowerCase();
  if (/^\s*1(?:\s*\+.*)?$/.test(formula.trim())) return '1';
  return '';
}

function expectedWeaponAbility(
  properties: readonly string[],
  ranged: boolean
): 'str' | 'dex' | 'either' {
  if (ranged) return 'dex';
  if (properties.includes('finesse')) return 'either';
  return 'str';
}

function isEquipmentPack(name: string): boolean {
  return /\bpack$/i.test(name.trim()) && !/\bbackpack$/i.test(name.trim());
}

function isMountOrVehicle(name: string): boolean {
  return /\b(horse|pony|camel|donkey|mule|elephant|mastiff|warhorse|riding horse|draft horse|cart|carriage|chariot|sled|wagon|rowboat|keelboat|longship|galley|sailing ship|warship|airship)\b/i.test(
    name.trim()
  );
}

/**
 * Lints a list of compendium entities for data bugs that have caused real QA regressions.
 * Returns structured issues suitable for CI failure reporting and Pack Doctor output.
 */
export function lintCompendiumEntities(
  entities: readonly CompendiumEntity[],
  opts: { checkCategoryUniformWeight?: boolean } = {}
): ContentLintIssue[] {
  const issues: ContentLintIssue[] = [];
  const checkUniform = opts.checkCategoryUniformWeight !== false;

  for (const e of entities) {
    // 1. Weapons missing damage dice/type, or stored as plain gear with no attack
    if (e.category === 'weapon' && !isNet(e.name)) {
      const atk =
        e.activities.find((a) => a.type === 'attack') ??
        e.activities.find((a) => a.type === 'save' && a.damageFormula && a.damageType);
      const hasDice = Boolean(atk?.damageFormula && DICE_RE.test(atk.damageFormula));
      const hasType = Boolean(atk?.damageType && atk.damageType.trim().length > 0);
      if (!atk || !hasDice || !hasType) {
        const missing = !atk
          ? 'no attack/save damage activity'
          : !hasDice && !hasType
            ? 'missing damage dice and damage type'
            : !hasDice
              ? 'missing damage dice'
              : 'missing damage type';
        issues.push({
          code: 'weapon-missing-damage',
          severity: isAmmunition(e) ? 'warning' : 'error',
          id: e.id,
          name: e.name,
          category: e.category,
          detail: `Weapon has ${missing}.`,
        });
      }
    }

    if (e.category === 'gear' && e.weapon && e.activities.length === 0 && !isNet(e.name)) {
      issues.push({
        code: 'weapon-as-gear',
        severity: 'error',
        id: e.id,
        name: e.name,
        category: e.category,
        detail: 'Stored as plain gear despite having weapon metadata and no attack activity.',
      });
    }

    // 2. "+1/+2/+3" items without a matching magicBonus field
    if (!isUmbrellaPlusItem(e.name) && !isMundaneShield(e)) {
      const bonus = expectedMagicBonus(e);
      if (bonus !== null && !hasMagicBonusApplied(e, bonus)) {
        issues.push({
          code: 'magic-bonus-missing',
          severity: 'error',
          id: e.id,
          name: e.name,
          category: e.category,
          detail: `Name/description indicates +${bonus} magic bonus, but magicBonus is ${e.magicBonus ?? 'missing'}.`,
        });
      }
    }

    // 3. Weight sanity checks
    if (e.weight !== undefined) {
      if (e.weight < 0 || !Number.isFinite(e.weight)) {
        issues.push({
          code: 'weight-sanity',
          severity: 'error',
          id: e.id,
          name: e.name,
          category: e.category,
          detail: `Invalid weight: ${e.weight} lb.`,
        });
      } else if (isEquipmentPack(e.name) && e.weight < 10) {
        issues.push({
          code: 'weight-sanity',
          severity: 'error',
          id: e.id,
          name: e.name,
          category: e.category,
          detail: `Equipment pack weighs ${e.weight} lb (expected >= 10 lb for sum of contents).`,
        });
      } else if (e.category === 'gear' && isMountOrVehicle(e.name) && e.weight <= 5) {
        issues.push({
          code: 'weight-sanity',
          severity: 'error',
          id: e.id,
          name: e.name,
          category: e.category,
          detail: `Mount/vehicle weighs ${e.weight} lb (placeholder weight).`,
        });
      } else if (e.category === 'armor' && (e.weight < 1 || e.weight > 100)) {
        issues.push({
          code: 'weight-sanity',
          severity: 'warning',
          id: e.id,
          name: e.name,
          category: e.category,
          detail: `Armor weight ${e.weight} lb is outside SRD range (1-100 lb).`,
        });
      } else if (e.category === 'weapon' && !isAmmunition(e) && e.weight > 30) {
        issues.push({
          code: 'weight-sanity',
          severity: 'warning',
          id: e.id,
          name: e.name,
          category: e.category,
          detail: `Weapon weight ${e.weight} lb is outside SRD range (<= 30 lb).`,
        });
      }
    }

    // 4. Monster stubs missing CR, AC, or HP
    if (e.category === 'monster') {
      const m = e.monsterMeta;
      const missing: string[] = [];
      if (!m) {
        missing.push('monsterMeta');
      } else {
        if (m.cr === undefined || m.cr === null || String(m.cr).trim() === '') missing.push('CR');
        if (m.ac === undefined || m.ac === null || !Number.isFinite(m.ac) || m.ac <= 0) missing.push('AC');
        if (m.hp === undefined || m.hp === null || !Number.isFinite(m.hp) || m.hp <= 0) missing.push('HP');
      }
      if (missing.length > 0) {
        issues.push({
          code: 'monster-stub',
          severity: 'error',
          id: e.id,
          name: e.name,
          category: e.category,
          detail: `Monster stub missing ${missing.join(', ')}.`,
        });
      }
    }

    // 5. 2014 magic weapons naming a base weapon that don't match its damage, type, or ability
    if (e.ruleset === '2014' && e.category === 'weapon') {
      const baseName = namedSingleBaseWeapon(e);
      if (baseName) {
        const baseRow = srdWeaponRow(baseName, '2014');
        const baseVals = srdWeaponValues(baseName, '2014');
        const atk = e.activities.find((a) => a.type === 'attack');
        if (baseRow && baseVals && atk) {
          const actualDice = normalizeDice(atk.damageFormula);
          const expectedDice = normalizeDice(baseVals.damage);
          if (expectedDice && actualDice && actualDice !== expectedDice) {
            issues.push({
              code: 'magic-weapon-base-mismatch',
              severity: 'error',
              id: e.id,
              name: e.name,
              category: e.category,
              detail: `Base weapon "${baseName}" deals ${expectedDice}, but entry has "${atk.damageFormula}".`,
            });
          }
          const exception = KNOWN_MAGIC_WEAPON_EXCEPTIONS[e.name.trim().toLowerCase()];
          if (
            baseVals.damageType &&
            atk.damageType &&
            atk.damageType.toLowerCase() !== baseVals.damageType.toLowerCase() &&
            atk.damageType.toLowerCase() !== exception?.damageType
          ) {
            issues.push({
              code: 'magic-weapon-base-mismatch',
              severity: 'error',
              id: e.id,
              name: e.name,
              category: e.category,
              detail: `Base weapon "${baseName}" deals ${baseVals.damageType}, but entry has ${atk.damageType}.`,
            });
          }
          const expAbil = exception?.finesse
            ? 'either'
            : expectedWeaponAbility(baseVals.properties, baseVals.ranged);
          if (atk.attackAbility && expAbil !== 'either' && atk.attackAbility !== expAbil) {
            issues.push({
              code: 'magic-weapon-base-mismatch',
              severity: 'error',
              id: e.id,
              name: e.name,
              category: e.category,
              detail: `Base weapon "${baseName}" uses ${expAbil.toUpperCase()}, but entry uses ${atk.attackAbility.toUpperCase()}.`,
            });
          }
        }
      }
    }
  }

  // Uniform placeholder weight check per category
  if (checkUniform) {
    const byCat = new Map<string, CompendiumEntity[]>();
    for (const e of entities) {
      if (e.weight === undefined) continue;
      // Shields are genuinely all 6 lb — skip shield category.
      if (e.category === 'shield') continue;
      const list = byCat.get(e.category);
      if (list) list.push(e);
      else byCat.set(e.category, [e]);
    }
    for (const [cat, list] of byCat) {
      if (list.length < 5) continue;
      const uniqueWeights = new Set(list.map((x) => x.weight));
      if (uniqueWeights.size === 1) {
        const w = [...uniqueWeights][0];
        issues.push({
          code: 'category-placeholder-weight',
          severity: 'error',
          id: `category:${cat}`,
          name: cat,
          category: cat,
          detail: `All ${list.length} "${cat}" entries share the exact same weight (${w} lb) — likely a placeholder.`,
        });
      }
    }
  }

  return issues;
}

/**
 * Checks pack characters for proficiency bonus overrides that don't match their total level.
 */
export function lintPackCharacters(
  characters: readonly RawCharacterState[]
): ContentLintIssue[] {
  const issues: ContentLintIssue[] = [];
  for (const ch of characters) {
    const override = ch.overrides?.proficiencyBonus;
    if (override === undefined || override === null) continue;
    const totalLevel = ch.classes.reduce((sum, c) => sum + c.level, 0);
    const expected = computeProficiencyBonus(totalLevel);
    if (override !== expected) {
      issues.push({
        code: 'character-prof-mismatch',
        severity: 'error',
        id: ch.id,
        name: ch.name,
        category: 'character',
        detail: `Level ${totalLevel} character has proficiency bonus +${override} (expected +${expected}).`,
      });
    }
  }
  return issues;
}
