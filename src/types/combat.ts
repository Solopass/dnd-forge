import { ActionEconomy } from './core';
import type { AbilityKey } from './core';
import { Activity, CreatureSize, Inflicts, MonsterStatMeta, TurnDamage } from './compendium';

export type ExpirationTrigger =
  | 'start_of_source_turn'
  | 'end_of_source_turn'
  | 'start_of_target_turn'
  | 'end_of_target_turn'
  | 'rounds_remaining'
  | 'concentration'
  | 'indefinite';

export interface ActiveEffect {
  id: string;
  name: string;
  sourceCombatantId: string;
  targetCombatantId: string;
  isConcentration: boolean;
  /** Set on a Live Table player's own browser for an effect the DM may not know of; kept when the DM's state arrives. */
  localOnly?: boolean;
  expiration: ExpirationTrigger;
  roundsRemaining?: number;
  linkedSummonIds?: string[];
  notes?: string;
  /** Conditions this effect puts on its target; they go when it ends (`engine/effect-conditions.ts`). */
  conditions?: string[];
  /** The target saves again on each of its turns and ends the effect with a success. */
  repeatSave?: {
    ability: AbilityKey;
    dc: number;
    when: 'start' | 'end';
    spell?: boolean;
    /** "At the end of its next turn", set during its turn: the first end does not count. */
    skipFirst?: boolean;
    tally?: { of: number; passed: number; failed: number };
  };
  /** What a failed repeat save turns it into. */
  then?: Inflicts['then'];
  /** Goes when this other effect goes (unconscious while poisoned). */
  linkedTo?: string;
  endsOnDamage?: boolean;
  /** Passes over the first end of turn ("the end of your next turn", set during that turn). */
  skipNext?: boolean;
  /** Put there by the cast that is still being worked out: the concentration it starts does not end it. */
  justCast?: boolean;
  /** Damage rolled automatically at the start or end of each of the target's turns. */
  turnDamage?: TurnDamage;
  /** Becomes permanent (indefinite, no longer concentration) when its duration expires naturally (Flesh to Stone). */
  permanentOnExpire?: boolean;
}

/** Coarse health shown to players for monsters and NPCs (their HP numbers are never sent). */
export type HealthBand = 'healthy' | 'hurt' | 'bloodied' | 'critical' | 'down';

export interface CombatantNode {
  id: string;
  name: string;
  kind: 'pc' | 'npc' | 'monster' | 'summon';
  ownerId?: string;
  characterId?: string;
  cr?: string;
  size?: CreatureSize;
  hidden?: boolean;
  portraitUrl?: string;
  visionFeet?: number;
  /** Sees in darkness (as dim light) and dim light (as bright) out to this range. */
  darkvisionFeet?: number;
  lightBrightFeet?: number;
  lightDimFeet?: number;
  speedFeet?: number;
  /** Original speedFeet saved when Sentinel reduces speed to 0; restored on next turn. */
  speedBeforeStop?: number;
  /** Movement feet already spent during the current turn (reset when this combatant's turn starts). */
  movementUsedFeet?: number;
  dashed?: boolean;
  /** Took the Disengage action: movement does not provoke opportunity attacks (except from Sentinel) until start of next turn. */
  disengaged?: boolean;
  /** Took the Dodge action: attackers have disadvantage until start of next turn. */
  dodging?: boolean;
  /** Has the Sentinel feat/trait: opportunity attacks ignore Disengage. */
  hasSentinel?: boolean;
  /** Explicit ID of the combatant currently grappling this token. */
  grappledById?: string;
  /** Optional ID of the mount combatant this token is currently riding. */
  mountedOnId?: string;
  /** Controlled mounts share their rider's initiative (Dash/Disengage/Dodge only); independent mounts act on their own turn. */
  mountControl?: 'controlled' | 'independent';
  /** True when the player manually started holding breath off water (e.g., gas cloud or suffocation hazard). */
  holdingBreath?: boolean;
  /** Optional long-term holding-breath countdown in rounds (10 * hold minutes). */
  breathRoundsRemaining?: number;
  /** Remaining suffocation/choking rounds when holding breath underwater. */
  chokeRoundsRemaining?: number;
  /** Helped by an ally: the next attack against this target has advantage. */
  helped?: boolean;
  /** Readied action prepared with the Ready action; cleared at start of next turn. */
  readiedAction?: { trigger: string; description: string };
  /** Height above the battlemap grid in feet (flying / levitating / climbing). */
  elevationFeet?: number;
  x?: number;
  y?: number;
  tokenColor?: string;
  initiative: number;
  dexModifier: number;
  ac: number;
  hp: {
    current: number;
    max: number;
    temp: number;
    /** Temporary reduction to hit point maximum (e.g. Wight/Wraith Life Drain); cleared by Long Rest. */
    maxPenalty?: number;
  };
  conditions: string[];
  /** A character who is raging: their Bludgeoning, Piercing and Slashing resistance counts for every attacker. */
  raging?: boolean;
  /** A Live Table player's Shield spell is up (their sheet is in their own browser): it stops Magic Missile. */
  shielded?: boolean;
  actions?: Activity[];
  legendaryActions?: { current: number; max: number };
  /** Legendary Resistance uses remaining (e.g. 3/3) to auto-succeed on failed saving throws. */
  legendaryResistances?: { current: number; max: number };
  /** 2024 Vex mastery: grants the named attacker Advantage on their next attack vs this target. */
  vexedBy?: { attackerId: string; expiresRound: number };
  /** 2024 Sap mastery: imposes Disadvantage on this combatant's next attack roll. */
  sapped?: boolean;
  /** 2024 Slow mastery: flat speed reduction in feet (10 ft, non-stacking) until start of next turn. */
  slowPenaltyFeet?: number;
  /** 2024 Cleave mastery: once-per-turn extra attack used flag. */
  cleaveUsedThisTurn?: boolean;
  /** 2024 Nick mastery: once-per-turn extra Light attack in Attack action used flag. */
  nickUsedThisTurn?: boolean;
  rechargeStates?: Array<{ name: string; minRoll: number; available: boolean }>;
  monsterMeta?: MonsterStatMeta;
  notes?: string;
  turnEconomyUsed: Record<ActionEconomy, boolean>;
  /** Set only on copies sent to players: the real hp/ac were removed and the received node carries stand-in numbers. */
  healthBand?: HealthBand;
}

/** Light level of a whole map when no light source reaches a cell. */
export type AmbientLight = 'bright' | 'dim' | 'dark';

/** A light placed on the map itself (a brazier, a lit window); not tied to any token. */
export interface MapLight {
  id: string;
  x: number;
  y: number;
  brightFeet: number;
  /** Extra dim light beyond the bright radius. */
  dimFeet: number;
  /** Optional tint hex color (e.g. "#ffb347" torch amber, "#60a5fa" arcane blue). */
  color?: string;
  /** Optional subtle torch/brazier flicker effect. */
  flicker?: boolean;
}

export interface TerrainCell {
  x: number;
  y: number;
  kind: 'wall' | 'difficult' | 'water' | 'door' | 'window' | 'secret' | 'hazard';
  doorOpen?: boolean;
  /** Locked door/secret passage marker (DM-facing state). */
  doorLocked?: boolean;
  /** True once a secret door/passage has been revealed to players. */
  revealed?: boolean;
  /** Optional cell elevation in feet (e.g. +10 for ledge, -5 for pit). */
  elevationFeet?: number;
  /** Optional metadata for painted hazard cells. */
  hazardLabel?: string;
  hazardSaveDc?: number;
  hazardDamage?: string;
}

export interface TemplateHazard {
  label: string;
  saveAbility: AbilityKey;
  saveDc: number;
  damageFormula: string;
  damageType?: string;
  halfOnSave?: boolean;
  triggerOn: 'enter_or_start' | 'start_turn' | 'end_turn';
}

export interface BattlemapTemplate {
  id: string;
  kind: 'sphere' | 'cone' | 'line' | 'cube';
  x: number;
  y: number;
  radiusFeet: number;
  angleDeg?: number;
  color: string;
  /** Optional label for persistent spell zones (e.g. "Web", "Fog Cloud"). */
  label?: string;
  /** Optional link to the casting combatant for concentration cleanup. */
  sourceCombatantId?: string;
  /** True when the persistent zone lasts while its caster concentrates. */
  isConcentration?: boolean;
  /** Optional persistent hazard rule (e.g., Spirit Guardians, Moonbeam, Wall of Fire). */
  hazard?: TemplateHazard;
}

export interface CombatLogEntry {
  id: string;
  round: number;
  timestamp: number;
  message: string;
  severity: 'info' | 'warning' | 'crit' | 'fumble';
  /** Optional visibility marker: 'dm' and 'self' entries are omitted from player encounter snapshots. */
  visibility?: 'public' | 'dm' | 'self';
  /** Optional player-safe replacement text used instead of `message` when redacting for players. */
  publicText?: string;
}

export interface MapSketchStroke {
  id: string;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

export interface MapPingEvent {
  id: string;
  x: number;
  y: number;
  color: string;
  senderName: string;
  timestamp: number;
}

export interface MapPin {
  id: string;
  x: number;
  y: number;
  label: string;
  note?: string;
  dmOnly?: boolean;
  color?: string;
}

export interface BattlemapScene {
  id: string;
  name: string;
  imageDataUrl?: string;
  cols: number;
  rows: number;
  gridFeet: number;
  gridType?: 'square' | 'hex';
  fogCells?: string[];
  terrainCells?: TerrainCell[];
  sketches?: MapSketchStroke[];
  gridOpacity?: number;
  imageScale?: number;
  imageOffsetX?: number;
  imageOffsetY?: number;
  dynamicVision?: boolean;
  autoRevealFog?: boolean;
  ambientLight?: AmbientLight;
  ambientPresetId?: 'tavern' | 'rain' | 'dungeon' | 'battle';
  lights?: MapLight[];
  updatedAt: string;
}

export interface CombatEncounterState {
  id: string;
  name: string;
  round: number;
  activeTurnIndex: number;
  /**
   * True once the fight has begun: the DM rolled initiative (or stepped to the next turn). Before that the order is
   * provisional and no token is really "active". Optional: older saves and hosts do not have it.
   */
  initiativeRolled?: boolean;
  /** Optional Lair Action reminder triggered at Initiative 20 (losing ties). */
  lairAction?: { enabled: boolean; name: string; description?: string };
  combatants: CombatantNode[];
  activeEffects: ActiveEffect[];
  log: CombatLogEntry[];
  map?: {
    imageDataUrl?: string;
    cols: number;
    rows: number;
    gridFeet: number;
    gridType?: 'square' | 'hex';
    ambientPresetId?: 'tavern' | 'rain' | 'dungeon' | 'battle';
    templates: BattlemapTemplate[];
    fogCells?: string[];
    terrainCells?: TerrainCell[];
    sketches?: MapSketchStroke[];
    gridOpacity?: number;
    imageScale?: number;
    imageOffsetX?: number;
    imageOffsetY?: number;
    dynamicVision?: boolean;
    autoRevealFog?: boolean;
    ambientLight?: AmbientLight;
    lights?: MapLight[];
    pins?: MapPin[];
  };
}
