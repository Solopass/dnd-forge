import {
  AbilityKey,
  ActionEconomy,
  OverridableStat,
  RecoveryTrigger,
  Ruleset,
  SkillKey,
  WeaponMastery,
} from './core';
import { Activity, CompendiumEntity } from './compendium';
import type { CombatantNode } from './combat';
import type { CarryLoad } from '../engine/encumbrance';
import type { WeaponProperty } from '../engine/content-vocabulary';
import type { StatBreakdown } from './breakdown';

/** One recorded source of `bonusAbilities`. The ledger only explains the bonus; it never changes a score. */
export interface AbilityBonusSource {
  id: string;
  ability: AbilityKey;
  value: number;
  kind: 'species' | 'background' | 'asi' | 'feat' | 'manual';
  label: string;
  /** The feat's sheet item id (feat entries): removing the feat drops its entries. */
  itemId?: string;
  /** Character level an ASI was taken at. */
  level?: number;
}

/** One recorded source of a proficiency or expertise. Explains only: the sheet's own numbers decide what is true. */
export interface ProficiencySource {
  id: string;
  type: 'skill' | 'save' | 'tool' | 'armor' | 'weapon';
  /** Skill key, ability key (saves) or the proficiency text (tools, armor, weapons). */
  target: string;
  grants: 'proficiency' | 'expertise';
  kind: 'class' | 'species' | 'background' | 'feat' | 'manual';
  label: string;
  /** The feat's sheet item id (feat entries): removing the feat drops its entries. */
  itemId?: string;
  /** Class level the grant came with. */
  level?: number;
}

export interface ClassLevel {
  className: string;
  subclassName?: string;
  level: number;
  hitDie: 6 | 8 | 10 | 12;
  casterProgression: 'full' | 'half' | 'half_up' | 'third' | 'pact' | 'none';
  /** Ability this class casts with. Absent on older saves: the resolver then falls back to the class name. */
  spellcastingAbility?: AbilityKey;
}

export interface ResourcePool {
  id: string;
  name: string;
  current: number;
  max: number;
  recovery: RecoveryTrigger;
  isAutoSpellSlot?: boolean;
  isAutoClassPool?: boolean;
  /** Why the maximum is what it is ("Barbarian level 5"); stamped on automatic pools. */
  maxSource?: string;
}

export interface WildShapeForm {
  id: string;
  name: string;
  ac: number;
  hp: {
    current: number;
    max: number;
  };
  speed: number;
  attacks: Activity[];
}

export interface CharacterOverrides {
  abilities?: Partial<Record<AbilityKey, number>>;
  ac?: number | null;
  initiative?: number | null;
  speed?: number | null;
  proficiencyBonus?: number | null;
  spellSaveDc?: number | null;
  spellAttackBonus?: number | null;
  skills?: Partial<Record<SkillKey, number | null>>;
  saves?: Partial<Record<AbilityKey, number | null>>;
}

export type CompanionKind = 'companion' | 'familiar' | 'summon';

/** An animal companion, familiar or summoned creature kept on the sheet (see `engine/companions.ts`). */
export interface Companion {
  id: string;
  kind: CompanionKind;
  node: CombatantNode;
}

/** What a player chose for a feat on the sheet, and what that really changed (so removing the feat reverses it). */
export interface FeatChoices {
  abilities?: AbilityKey[];
  skills?: SkillKey[];
  expertise?: SkillKey[];
  saves?: AbilityKey[];
  tools?: string[];
  /** Granted spells (Magic Initiate): the class list, the casting ability, and the chosen entity ids. */
  spellList?: string;
  spellAbility?: AbilityKey;
  cantrips?: string[];
  spells?: string[];
  applied?: {
    abilities?: Partial<Record<AbilityKey, number>>;
    skills?: SkillKey[];
    expertise?: SkillKey[];
    saves?: AbilityKey[];
    tools?: string[];
    /** Sheet item ids of the granted spells and the free-cast pools made for them (removed with the feat). */
    grantedItemIds?: string[];
    poolIds?: string[];
    /** Maximum HP added because a CON change moved the modifier. */
    hp?: number;
  };
}

export interface RawCharacterState {
  id: string;
  name: string;
  ruleset: Ruleset;
  species: string;
  background: string;
  xp?: number;
  avatarUrl?: string;
  classes: ClassLevel[];
  baseAbilities: Record<AbilityKey, number>;
  bonusAbilities: Record<AbilityKey, number>;
  saveProficiencies: AbilityKey[];
  skillProficiencies: Record<SkillKey, 0 | 0.5 | 1 | 2>;
  hp: {
    current: number;
    max: number;
    temp: number;
    /** Temporary reduction to hit point maximum (e.g. Wight/Wraith Life Drain); cleared by Long Rest. */
    maxPenalty?: number;
  };
  deathSaves: {
    successes: number;
    failures: number;
  };
  exhaustion: number;
  inspiration?: boolean;
  conditions: string[];
  defenses?: {
    resistances: string[];
    immunities: string[];
    vulnerabilities: string[];
  };
  resources: ResourcePool[];
  items: CompendiumEntity[];
  overrides: CharacterOverrides;
  wildShapeForm?: WildShapeForm | null;
  currency?: {
    cp: number;
    sp: number;
    ep: number;
    gp: number;
    pp: number;
  };
  notes?: {
    bio: string;
    campaign: string;
    proficiencies: string;
  };
  senses?: {
    darkvision?: number;
    blindsight?: number;
    tremorsense?: number;
    truesight?: number;
  };
  speeds?: {
    walk?: number;
    fly?: number;
    swim?: number;
    climb?: number;
    burrow?: number;
  };
  structuredProficiencies?: {
    armor: string[];
    weapons: string[];
    tools: string[];
    languages: string[];
  };
  companions?: Companion[];
  /** Choices made for feats on the sheet, by sheet item id (see `engine/feats.ts` `applyFeat`). */
  featChoices?: Record<string, FeatChoices>;
  /** Where `bonusAbilities` came from (species, background, level-up ASI, feats). Missing on old sheets: the rest shows as "Other bonus (not recorded)". */
  abilityBonusSources?: AbilityBonusSource[];
  /** Where skill, save, tool, armor and weapon proficiencies came from. Missing on old sheets: the card says "not recorded". */
  proficiencySources?: ProficiencySource[];
  /** Where class / subclass / species items on the sheet came from (names them on the action rows; explains only). Missing on old sheets: nothing is shown. */
  itemSources?: import('../engine/item-sources').ItemSource[];
  /** One-click dice rolls shown in the Actions tab (see `engine/character-macros.ts`). */
  macros?: import('../engine/character-macros').CharacterMacro[];
  details?: {
    alignment?: string;
    size?: string;
    age?: string;
    height?: string;
    weight?: string;
    eyes?: string;
    skin?: string;
    hair?: string;
    traits?: string;
    ideals?: string;
    bonds?: string;
    flaws?: string;
    allies?: string;
    backstory?: string;
    /** Free text: what the character looks like (separate from the numbers above). */
    appearance?: string;
  };
}

export interface ResolvedActivity extends Activity {
  parentItemId: string;
  parentItemName: string;
  parentCategory?: CompendiumEntity['category'];
  parentImageUrl?: string;
  parentIcon?: string;
  /** Where the parent item came from ("from Fighter 2", "granted by Magic Initiate"); absent when not recorded. */
  sourceNote?: string;
  weaponMastery?: WeaponMastery;
  /** True when the parent item is a ranged weapon (from `item.weapon`, else a name/text guess). */
  weaponRanged?: boolean;
  /** Properties of the parent weapon (absent when the item has no `weapon` data). */
  weaponProperties?: WeaponProperty[];
  /** The character is not proficient with this weapon: the attack bonus has no proficiency bonus. */
  notProficient?: boolean;
  /** Versatile weapons: damage when used with two hands. */
  versatileDamage?: string;
  concentration: boolean;
  ritual?: boolean;
  spellMeta?: {
    castingTime?: string;
    range?: string;
    components?: string;
    duration?: string;
  };
  computedAttackBonus: number | null;
  computedSaveDc: number | null;
  computedDamage: string | null;
  /** Where the attack bonus, the save DC and the flat damage come from (absent on wild-shape attacks). */
  breakdowns?: { attack?: StatBreakdown; saveDc?: StatBreakdown; damage?: StatBreakdown };
  /** A granted spell with a free cast a day: the pool the cast spends first (see `freeCast` on the spell). */
  freeCastPoolId?: string;
  resolvedDescription?: string;
}

export interface ResolvedCharacterSheet {
  id: string;
  name: string;
  ruleset: Ruleset;
  totalLevel: number;
  proficiencyBonus: OverridableStat<number>;
  abilities: Record<
    AbilityKey,
    {
      score: OverridableStat<number>;
      modifier: number;
      save: OverridableStat<number>;
    }
  >;
  skills: Record<SkillKey, OverridableStat<number>>;
  passivePerception: number;
  passiveInvestigation: number;
  passiveInsight: number;
  ac: OverridableStat<number> & { activeFormulaSource: string };
  /** The parts of the numbers above (and later phases' keys): `ability.str`, `ac`. Only keys a phase fills exist. */
  breakdowns: Partial<Record<string, StatBreakdown>>;
  initiative: OverridableStat<number>;
  speed: OverridableStat<number>;
  speeds: {
    walk: number;
    fly: number;
    swim: number;
    climb: number;
    burrow: number;
  };
  senses: {
    darkvision: number;
    blindsight: number;
    tremorsense: number;
    truesight: number;
  };
  attunementCount: number;
  spellcasting: {
    primaryAbility: AbilityKey | null;
    effectiveCasterLevel: number;
    saveDc: OverridableStat<number>;
    attackBonus: OverridableStat<number>;
    /** Spell DC per casting ability, only when the sheet has two or more (multiclass casters); otherwise empty. */
    dcByAbility: { ability: AbilityKey; classNames: string[]; dc: number; breakdown?: StatBreakdown }[];
    preparedCount: number;
    maxPrepared: number | null;
    /** Leveled spells on the sheet (not always-prepared) and the class "spells known" limit (2014 bard, ranger, sorcerer, warlock). */
    knownCount: number;
    maxKnown: number | null;
    /** Cantrips on the sheet and the class cantrips-known limit. */
    cantripCount: number;
    maxCantrips: number | null;
  };
  wildShapeForm: WildShapeForm | null;
  hp: RawCharacterState['hp'];
  deathSaves: RawCharacterState['deathSaves'];
  exhaustion: number;
  inspiration: boolean;
  critThreshold: number;
  /** Carry weight and the encumbrance level under the active house rule ('off' = untracked). */
  carry: CarryLoad;
  conditions: string[];
  /** The conditions that bear on d20 rolls: `conditions` plus the 2014 exhaustion level ("Exhaustion 3"). */
  rollConditions: string[];
  defenses: {
    resistances: string[];
    immunities: string[];
    vulnerabilities: string[];
  };
  conditionWarnings: string[];
  resources: ResourcePool[];
  actionsByEconomy: Record<ActionEconomy, ResolvedActivity[]>;
}
