import type { RollMode } from '../types/core';
import { resolveRollMode } from './dice';
import { HAND_CAUSE, type ModeSource } from './conditions';

/**
 * Why a d20 roll has advantage or disadvantage, as the short notes a roll card shows ("Disadvantage: Poisoned").
 * Pure and explain-only: the mode itself is still decided by the callers (`resolveConditionRollMode`, flanking,
 * range), this only names the causes they counted. `finalMode` is the mode actually rolled, so the text can
 * never disagree with the dice.
 */

/** Causes named by one roll, split by direction (used to add more causes, such as long range, before explaining). */
export interface ModeCauses {
  advantage: string[];
  disadvantage: string[];
}

export function causesOf(sources: readonly ModeSource[]): ModeCauses {
  const out: ModeCauses = { advantage: [], disadvantage: [] };
  for (const s of sources) {
    const list = out[s.kind];
    if (!list.includes(s.cause)) list.push(s.cause);
  }
  return out;
}

/**
 * Notes for a card. One cause direction -> one note ("Advantage: Flanking, chosen by hand"). Both directions ->
 * one note each, then a last note saying what they came to ("Cancel out: rolled normally").
 * No causes -> no notes (a plain roll stays plain).
 */
export function rollModeNotes(causes: ModeCauses, finalMode: RollMode): string[] {
  const { advantage, disadvantage } = causes;
  const notes: string[] = [];
  if (advantage.length > 0) notes.push(`Advantage: ${advantage.join(', ')}`);
  if (disadvantage.length > 0) notes.push(`Disadvantage: ${disadvantage.join(', ')}`);
  if (advantage.length > 0 && disadvantage.length > 0) {
    notes.push(finalMode === 'normal' ? 'Cancel out: rolled normally' : `Net: ${finalMode}`);
  }
  return notes;
}

/**
 * The mode after more causes are added to a roll that already has some (the target's conditions, cover, long range).
 * Any advantage plus any disadvantage is a normal roll, however many of each. With no causes named (a mode that came
 * without them) the mode itself counts as one cause.
 */
export function modeWithExtraCauses(causes: ModeCauses, currentMode: RollMode, extra: ModeCauses): RollMode {
  let adv = causes.advantage.length;
  let dis = causes.disadvantage.length;
  if (adv + dis === 0) {
    if (currentMode === 'advantage') adv = 1;
    if (currentMode === 'disadvantage') dis = 1;
  }
  return resolveRollMode(adv + extra.advantage.length, dis + extra.disadvantage.length);
}

/** Shortcut for the common case: the sources a roll counted plus its final mode. */
export function explainRollMode(sources: readonly ModeSource[], finalMode: RollMode): string[] {
  return rollModeNotes(causesOf(sources), finalMode);
}

/** Sources for a roll that only has the hand switch (initiative, free dice). */
export function handSources(mode: RollMode): ModeSource[] {
  return mode === 'normal' ? [] : [{ kind: mode, cause: HAND_CAUSE }];
}
