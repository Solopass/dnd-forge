/**
 * Shared game log: structured roll cards, chat and whisper events. Pure engine file (no React, no storage).
 * One `GameLogEvent` is one row of the append-only Dexie `gameLog` table; a replay can rebuild the feed from the rows
 * in `seq` order, so everything needed to draw a line (sender, visibility, card, time) is on the row.
 */
import type { DiceRollResult } from './dice';
import type { RollMode } from '../types/core';

export type LogVisibility = 'public' | 'whisper_dm' | 'dm_hidden';
export type GameLogKind = 'roll' | 'chat' | 'whisper' | 'system';
export type LogTone = 'info' | 'roll' | 'warn' | 'crit';

export interface RollCardDamage {
  formula: string;
  total: number;
  type?: string;
  crit?: boolean;
}

export interface RollCard {
  /** "Longsword Attack", "Dexterity Save", ... */
  label: string;
  mode: RollMode;
  /** Both d20s: `kept` counts, `dropped` is the die thrown away (advantage / disadvantage). */
  d20?: { kept: number[]; dropped: number[] };
  /** Total of the d20 roll (check/save/attack) or of the whole expression for a plain roll. */
  total: number;
  /** Plain expression for a non-d20 roll, e.g. "2d6+3". */
  expression?: string;
  crit?: boolean;
  fumble?: boolean;
  /** Attack part of an attack-and-damage card. */
  attack?: { total: number; vsAc?: number; hit?: boolean };
  damage?: RollCardDamage[];
  /** Short notes shown under the dice ("Bless", "Poisoned", ...). */
  notes?: string[];
}

/** One row of the game log. `seq` is assigned by the database. */
export interface GameLogEvent {
  seq?: number;
  campaignId: string;
  /** Epoch ms. */
  timestamp: number;
  kind: GameLogKind;
  senderId: string;
  senderName: string;
  visibility: LogVisibility;
  tone: LogTone;
  /** Plain-text line (also the fallback sent to older clients). */
  text: string;
  card?: RollCard;
  /** Whispers: 'dm' or the receiving player's id. */
  to?: string;
}

export const LOG_UI_LIMIT = 200;
export const LOG_PAGE = 200;

/** A d20-based result: the dice that were kept and dropped, joined over all d20 terms. */
export function d20Of(result: DiceRollResult): RollCard['d20'] | undefined {
  const term = result.terms.find((t) => t.expression.startsWith('1d20') || t.dropped.length > 0);
  if (!term) return undefined;
  return { kept: [...term.kept], dropped: [...term.dropped] };
}

export function rollCardFromResult(label: string, result: DiceRollResult, notes: string[] = []): RollCard {
  const d20 = d20Of(result);
  const card: RollCard = {
    label,
    mode: result.mode,
    total: result.total,
    ...(d20 ? { d20 } : { expression: result.expression }),
    ...(result.isCrit ? { crit: true } : {}),
    ...(result.isFumble ? { fumble: true } : {}),
    ...(notes.length > 0 ? { notes } : {}),
  };
  return card;
}

/** Turns a d20 attack card and a damage roll into one card ("Longsword: hit 17, 8 slashing"). */
export function mergeAttackDamage(attack: RollCard, damage: RollCardDamage): RollCard {
  return {
    ...attack,
    attack: attack.attack ?? { total: attack.total },
    damage: [...(attack.damage ?? []), damage],
  };
}

/** Plain-text line for a card (what old clients and the status line show). */
export function rollCardText(card: RollCard): string {
  const flag = card.crit ? ' [CRIT!]' : card.fumble ? ' [FUMBLE]' : '';
  const modeTag = card.mode === 'normal' ? '' : ` (${card.mode})`;
  const parts = [`${card.label}${modeTag}: ${card.total}${flag}`];
  if (card.attack?.hit !== undefined) parts.push(card.attack.hit ? 'hit' : 'miss');
  for (const d of card.damage ?? []) {
    parts.push(`${d.total}${d.type ? ` ${d.type}` : ''} damage${d.crit ? ' (crit)' : ''}`);
  }
  return parts.length > 1 ? `${parts[0]} — ${parts.slice(1).join(', ')}` : parts[0]!;
}

/** Keeps the newest `max` lines of a newest-first list. */
export function capLog<T>(list: readonly T[], max = LOG_UI_LIMIT): T[] {
  return list.length <= max ? [...list] : list.slice(0, max);
}

export type GameLogFilter = 'all' | 'chat' | 'system';

/** Rolls and chat are play; everything else is a system line. */
export function matchesLogFilter(kind: GameLogKind | 'system' | undefined, filter: GameLogFilter): boolean {
  if (filter === 'all') return true;
  const isPlay = kind === 'roll' || kind === 'chat' || kind === 'whisper';
  return filter === 'chat' ? isPlay : !isPlay;
}

/**
 * Who sees a line. A hidden roll never leaves the DM's browser; a whisper to the DM only goes to the host.
 * `isHost`: this browser is the DM (or plays offline, alone).
 */
export function visibilityForRoll(options: { fromMonsterOrNpc: boolean; dmHidesMonsterRolls: boolean; isHost: boolean }): LogVisibility {
  return options.isHost && options.fromMonsterOrNpc && options.dmHidesMonsterRolls ? 'dm_hidden' : 'public';
}

/** True when a hidden combatant (by id) is the one rolling: treated as hidden even if the DM chose "public". */
export function rollIsHidden(visibility: LogVisibility, combatant?: { hidden?: boolean }): LogVisibility {
  return combatant?.hidden ? 'dm_hidden' : visibility;
}

/** True if this log row is something this browser may show: the viewer is the DM, or it is public or addressed to them. */
export function eventVisibleTo(event: Pick<GameLogEvent, 'visibility' | 'to' | 'senderId'>, viewer: { isHost: boolean; ids: readonly string[] }): boolean {
  if (event.visibility === 'public') return true;
  if (event.visibility === 'dm_hidden') return viewer.isHost;
  if (viewer.ids.includes(event.senderId)) return true;
  if (event.to === 'dm') return viewer.isHost;
  return event.to !== undefined && viewer.ids.includes(event.to);
}

/** Whether a received whisper is for this browser. BroadcastChannel rooms deliver every message to every tab. */
export function whisperIsForMe(to: string, me: { isHost: boolean; ids: readonly string[] }): boolean {
  if (to === 'dm') return me.isHost;
  return me.ids.includes(to);
}
