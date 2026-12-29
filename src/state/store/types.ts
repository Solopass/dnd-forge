import { ClassLevel } from '../../types/character';
import { AbilityKey, SkillKey } from '../../types/core';
import type { GameLogKind, LogVisibility, RollCard } from '../../engine/game-log';

export interface ConsoleLine {
  id: string;
  /** Local clock text, for display. */
  timestamp: string;
  text: string;
  tone: 'info' | 'roll' | 'warn' | 'crit';
  /** Epoch ms (time of play; for a received line, when this browser got it). */
  at?: number;
  kind?: GameLogKind;
  senderName?: string;
  visibility?: LogVisibility;
  /** Whisper target: 'dm' or a player id. */
  to?: string;
  card?: RollCard;
  /** Received from another player: the line shows who it came from. */
  remote?: boolean;
  /** Received line: the seat that sent it (stamped by the host session). */
  senderId?: string;
  /** Row number in the `gameLog` table once saved (older lines are loaded by it). */
  seq?: number;
}

/** What `appendLog` can add to a plain line. */
export interface LogOptions {
  card?: RollCard;
  /** Default 'public'. 'dm_hidden' never leaves this browser; 'whisper_dm' is sent as a whisper. */
  visibility?: LogVisibility;
  /** Default: 'roll' for roll/crit tone, else 'system' (system lines are not saved to the game log). */
  kind?: GameLogKind;
  senderName?: string;
  senderId?: string;
  to?: string;
  /** A line received from a peer: shown and saved, never sent again, no sound or toast from here. */
  remote?: boolean;
  at?: number;
  /** Text sent to the table instead of `text` (e.g. without the DM's monster hit point numbers). */
  publicText?: string;
  /** Show and save the line here without sending anything to the table (the caller sends its own message). */
  localOnly?: boolean;
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'roll' | 'crit' | 'warn';
  /** Set on a toast that offers Undo: the store's `undoToken` when it was made. The button shows only while they match. */
  undoToken?: number;
  /** An Undo that is not a history step (a deleted content fix): the button always shows and runs this. */
  undoAction?: () => void;
  /** Optional custom one-click action button shown on the toast (e.g. "Consume 1"). */
  action?: { label: string; onClick: () => void };
  /** Repeat count when identical consecutive toasts are merged (shown as xN). */
  count?: number;
}

export interface LevelUpPlanInput {
  className: string;
  hitDie: 6 | 8 | 10 | 12;
  casterProgression: ClassLevel['casterProgression'];
  /** Ability the class casts with; stamped on the sheet (older saves get it on their next level-up). */
  spellcastingAbility?: AbilityKey;
  hpGain: number;
  subclassName?: string;
  applySubclassGrants?: boolean;
  abilityIncreases?: Partial<Record<AbilityKey, number>>;
  bonusEntityIds?: string[];
  /** Class choices (fighting style, invocations, metamagic) picked in the level-up dialog. */
  choiceEntityIds?: string[];
  /** Skills that gain Expertise at this level (proficiency doubled). */
  expertiseSkills?: SkillKey[];
  /** A feat taken at this level with its choices (ability points, skills, ...): applied with `applyFeat`, recorded in `featChoices`. The feat's own id must also be in `bonusEntityIds`. */
  featPick?: { entityId: string; choices: import('../../types/character').FeatChoices };
}
