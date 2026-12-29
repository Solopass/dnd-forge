import { AbilityKey, ActionEconomy, Ruleset, WeaponMastery } from './core';
import type { FeatProficiency, FeatType, RiderMode, RiderTarget, WeaponKind, WeaponProperty } from '../engine/content-vocabulary';

export type ActivityType = 'attack' | 'save' | 'heal' | 'summon' | 'utility';

export interface ResourceCost {
  poolId: string;
  amount: number;
}

/** Extra damage a hit forces a save against (a spider's poison): rolled per target after the hit. */
export interface HitSave {
  ability: AbilityKey;
  dc: number;
  /** Plain dice, not doubled on a critical hit. */
  damageFormula: string;
  damageType: string;
  onSuccess: 'half' | 'none';
}

/** Damage an active effect deals automatically at the start or end of each of its target's turns. */
export interface TurnDamage {
  dice: string;
  type: string;
  when: 'start' | 'end';
}

/** Conditions a failed save, or a hit, puts on a target (`engine/save-conditions.ts` reads them from the text when this is missing). */
export interface Inflicts {
  conditions: string[];
  /** Attacks only: the save a hit forces. Left out, the hit alone does it. */
  save?: { ability: AbilityKey; dc: number };
  /** How long, in rounds. Left out with no `until`: until someone ends it. */
  rounds?: number;
  until?: 'end_of_target_turn' | 'start_of_target_turn' | 'end_of_source_turn' | 'start_of_source_turn';
  /** The target saves again at the end (or start) of each of its turns. */
  repeat?: 'end' | 'start';
  /** Any damage ends it (Hypnotic Pattern). */
  endsOnDamage?: boolean;
  /** Nothing happens to a larger target. */
  maxSize?: string;
  /** Lasts only as long as the caster concentrates. */
  concentration?: boolean;
  /** What a failed repeat save turns it into: a cockatrice's Restrained becomes Petrified. */
  then?: LaterCondition & { repeat?: 'end' | 'start' };
  /** It takes this many passed or failed repeat saves to settle it (Flesh to Stone: 3). */
  tally?: number;
  /** What a save failed by 5 or more adds. */
  by5?: LaterCondition;
  /** Repeating damage at the start or end of each of the target's turns (e.g. on fire, bleeding). */
  turnDamage?: TurnDamage;
}

export interface LaterCondition {
  conditions: string[];
  rounds?: number;
  endsOnDamage?: boolean;
  /** When true, the condition becomes permanent if concentration/duration runs out naturally. */
  permanentOnExpire?: boolean;
}

/** Whom an activity works on, by creature type ("humanoid", "undead"; "elf" counts as one too). */
export interface Affects {
  only?: string[];
  not?: string[];
  /** Nothing happens to a creature immune to one of these conditions. */
  notIfImmune?: string[];
  /** Creature types with disadvantage on this saving throw (e.g. Shatter vs construct). */
  disadvantage?: string[];
  /** Creature types with advantage on this saving throw. */
  advantage?: string[];
}

/** One attack repeated `count` times inside a Multiattack. */
export interface MultiattackStep {
  /** Exact name of one of the creature's attack activities (matched case-insensitively). */
  actionName: string;
  count: number;
}

/** A creature's Multiattack routine: either fixed `steps`, or `options` the DM chooses between. */
export interface Multiattack {
  /** Fixed sequence of attacks when there is no choice. */
  steps?: MultiattackStep[];
  /** Alternative sequences (e.g. "one Bite and one Claw, or two Hurl Flame"). */
  options?: MultiattackStep[][];
}

export interface Activity {
  id: string;
  name: string;
  type: ActivityType;
  actionEconomy: ActionEconomy;
  resourceCost?: ResourceCost;
  attackBonusFormula?: string;
  attackAbility?: AbilityKey;
  saveAbility?: AbilityKey;
  saveDcFormula?: string;
  damageFormula?: string;
  damageType?: string;
  /** Selectable damage types at cast time (e.g. Chromatic Orb, Dragon's Breath, Sorcerous Burst). */
  damageTypeOptions?: string[];
  upcastDicePerLevel?: string;
  /** Number of slot levels above base required per upcastDicePerLevel increment (default 1; e.g. 2 for Flame Blade). */
  upcastStep?: number;
  spellLevel?: number;
  summonTemplateId?: string;
  description?: string;
  /** Hits without an attack roll or a save (Magic Missile): the damage goes straight to the chosen targets. */
  autoHit?: boolean;
  /** Filled by the resolver from the entry it belongs to: how far it reaches ("120 feet", "reach 5 ft. or range 20/60 ft."). */
  attackRange?: string;
  /** Attacks only. */
  hitSave?: HitSave;
  /** Conditions on a failed save or a hit. */
  inflicts?: Inflicts;
  /** For a save: who can be affected at all. For an attack: whom the conditions of its hit can reach. */
  affects?: Affects;
  /** Multiattack only: structured steps or choices (`engine/multiattack.ts` reads the text when missing). */
  multiattack?: Multiattack;
}

export type ItemCategory =
  | 'weapon'
  | 'armor'
  | 'shield'
  | 'gear'
  | 'spell'
  | 'feature'
  | 'feat'
  | 'infusion'
  | 'monster'
  | 'background'
  | 'species';

export interface AcFormulaRule {
  base: number;
  dexCap: number | null;
  extraAbility?: AbilityKey;
  requiresUnarmored?: boolean;
  /** Also lost while a shield is equipped (Monk Unarmored Defense; the Barbarian keeps it). */
  requiresNoShield?: boolean;
}

export interface PassiveModifierRule {
  target: string;
  /** The amount. With a `formula` it is 0 and the formula's result is used. */
  value: number;
  condition?: string;
  /** A number written with formula tokens only (for example `@prof` or `@con`): Alert adds your proficiency bonus to initiative. */
  formula?: string;
}

/** What a feat needs before a character may take it (every part present must hold). */
export interface FeatPrerequisite {
  /** Minimum total character level. */
  level?: number;
  /** Met when ANY of these holds ("Strength or Dexterity 13"). */
  abilities?: { anyOf: { ability: AbilityKey; min: number }[] };
  /** Needs the ability to cast at least one spell. */
  spellcasting?: boolean;
  /** Needs training with this armor or weapon group. */
  proficiency?: FeatProficiency;
  /** The rule as printed; shown as the reason when the prerequisite is not met. */
  text?: string;
}

/**
 * Structured data of a feat (category `feat`). Phase 1 reads `type`, `prerequisite` and `repeatable`; the other
 * fields are part of the type so later phases (choices, granted spells) do not change it again.
 */
export interface FeatMeta {
  type: FeatType;
  prerequisite?: FeatPrerequisite;
  /** May be taken more than once. */
  repeatable?: boolean;
  /** For a repeatable feat: the choice that must differ between copies (e.g. `spellList`). */
  repeatKey?: string;
  /** Ability points the player hands out when taking the feat (Grappler: 1 from STR/DEX; Epic Boons cap at 30). */
  abilityIncrease?: { points: number; from: AbilityKey[]; maxPerAbility: number; cap: number };
  /** What the feat gives the player a choice of. Skills, expertise, saves, tools and spells are read; armor and weapons are typed for later. */
  grants?: {
    skills?: { choose: number; from?: string[] };
    expertise?: { choose: number };
    saves?: { choose: number; from?: AbilityKey[] };
    tools?: { choose: number };
    armor?: string[];
    weapons?: string[];
    spells?: { lists: string[]; cantrips: number; level1: number; abilityFrom: AbilityKey[]; freeCast?: 'long_rest' };
  };
}

export type CreatureSize = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';

export interface MonsterStatMeta {
  ac: number;
  hp: number;
  dexModifier: number;
  cr?: string;
  size?: CreatureSize;
  /** "humanoid (goblinoid)", "undead". */
  creatureType?: string;
  /** Ability scores (1-30). A save that `saves` does not list is the plain modifier of its score. */
  abilities?: Partial<Record<AbilityKey, number>>;
  speeds?: string;
  /** Only the saves with proficiency, as a stat block prints them: "Dex +6, Con +13". */
  saves?: string;
  skills?: string;
  resistances?: string[];
  immunities?: string[];
  /** Conditions it cannot have: "poisoned", "charmed". */
  conditionImmunities?: string[];
  vulnerabilities?: string[];
  senses?: string;
  legendaryActionsMax?: number;
  rechargeAbility?: { name: string; minRoll: number };
  traits?: string[];
}

/** Weapon rules as data (weapon items): the resolver reads these instead of guessing from the name or text. */
export interface WeaponData {
  kind: WeaponKind;
  ranged: boolean;
  properties: WeaponProperty[];
  /** Ranged or thrown range in feet. */
  range?: { normal: number; long: number };
  /** Damage when wielded with two hands (versatile), e.g. "1d10". */
  versatileDamage?: string;
}

/**
 * A "rider": a short data block on a feature, feat or spell that adds a bonus to attacks while its sheet button is
 * on (or, for a spend rider, once when the button is pressed). The sheet shows one button per rider.
 */
export interface RiderDef {
  /** Stable key, e.g. "rage" or "my-pack:storm-fury". */
  id: string;
  /** Button text. */
  label: string;
  mode: RiderMode;
  /** Which attacks the bonus applies to (empty for a spend rider). */
  appliesTo: RiderTarget[];
  /** Dice or number added to the attack roll, e.g. "1d4" (Bless). */
  attackBonus?: string;
  /** Dice or number added to the damage, e.g. "1d6"; may use "@scale". */
  damageBonus?: string;
  /** Note on the roll card only (the damage keeps the attack's own type in this version). */
  damageType?: string;
  /** Class level -> value of "@scale", e.g. rogue { "1": "1d6", "3": "2d6" }. The highest level at or below the class level wins. */
  scale?: { className: string; table: Record<string, string> };
  /** Note on the card; the toggle switches itself off after an attack roll that used it. */
  oncePerTurn?: boolean;
  /** Spend riders: damage dice by spell slot level, e.g. Divine Smite 2d8 + 1d8 per level above 1st, at most 5d8. */
  spend?: { poolPattern: 'spell_slot'; baseDice: string; perLevelAbove1: string; maxDice?: string; damageType: string };
}

export interface CompendiumEntity {
  id: string;
  name: string;
  source: string;
  ruleset: Ruleset;
  category: ItemCategory;
  imageUrl?: string;
  /** Optional credit line shown under the image. */
  artCredit?: string;
  /** Optional compact icon: a built-in icon key (`engine/icon-catalog.ts`) or an image ref (`sanitizeIconRef`). */
  icon?: string;
  equipped?: boolean;
  prepared?: boolean;
  /** Sheet spells only: the player switched this spell's effect on (its `modifiers` / `acFormula` count while true). */
  effectActive?: boolean;
  alwaysPrepared?: boolean;
  /** Sheet spells only: granted by a weapon, item, or other non-class source (does not count toward class prepared/known/cantrip limits). */
  excludeFromSpellLimits?: boolean;
  /** Sheet spells only: id of the sheet feat that granted this spell (it leaves the sheet with the feat). */
  grantedBy?: string;
  /** Sheet spells only: the ability this spell is cast with, whatever the character's classes say (Magic Initiate). */
  castingAbility?: AbilityKey;
  /** Sheet spells only: one free cast a day, kept in this resource pool (Magic Initiate's level 1 spell). */
  freeCast?: { poolId: string };
  attuned?: boolean;
  requiresAttunement?: boolean;
  concentration?: boolean;
  ritual?: boolean;
  castingTime?: string;
  range?: string;
  components?: string;
  duration?: string;
  spellLevel?: number;
  classes?: string[];
  acFormula?: AcFormulaRule;
  acFlatBonus?: number;
  quantity?: number;
  /** Sheet items only (weapon, armor, shield): +0..+3 added by the player on top of the base item. */
  magicBonus?: 0 | 1 | 2 | 3;
  /** Sheet items only: a name the player gave this copy; shown instead of the base name. */
  customName?: string;
  weight?: number;
  container?: string;
  weaponMastery?: WeaponMastery;
  weapon?: WeaponData;
  monsterMeta?: MonsterStatMeta;
  modifiers?: PassiveModifierRule[];
  /** Features, feats and spells: a sheet button that adds to attacks (see RiderDef). */
  rider?: RiderDef;
  /** Feats: type, prerequisite and what taking it does (see FeatMeta). */
  feat?: FeatMeta;
  activities: Activity[];
  entries: string[];
  /** Provenance: the installed pack this entry came from (absent for built-in SRD / hand-made content). */
  packId?: string;
  packVersion?: string;
  /** Commit sha (or ref) of the pack repo the entry was read from. */
  packRef?: string;
  /** Path of the pack file this entry was read from (lets an update tell "removed" from "file unreadable"). */
  packFile?: string;
  /** Derived by the duplicate folding (never stored): the other sources that carry this same entry. */
  alsoIn?: string[];
  /** Derived (never stored): ids of the approved content fixes applied to this entry. */
  fixedBy?: string[];
}
