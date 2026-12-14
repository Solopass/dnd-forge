import { isDefeated } from './combat-machine';
import type { CombatEncounterState, CombatantNode } from '../types/combat';

/** Who is looking at the turn strip. */
export interface TurnStripViewer {
  /** True for a player (Live Table player, or Player view with no table); false for the DM. */
  isPlayer: boolean;
  /** Live Table role of this browser. */
  liveRole: 'idle' | 'host' | 'player';
  /** The combatant this viewer plays: the claimed token, else the open character's id. */
  myTokenId: string | null;
  /** Live Table player only: the token the host confirmed as theirs (End turn needs it). */
  claimedTokenId: string | null;
  /** The open character's resolved speed, used for the viewer's own token. */
  mySpeedFeet?: number;
  /** DM: the combatant whose player said their turn is over (cleared when the turn changes). */
  turnDoneCombatantId?: string | null;
}

export interface TurnStripModel {
  /** `mine`: the viewer's own turn. `other`: a player watching someone else's turn. `dm`: the DM's view. */
  mode: 'mine' | 'other' | 'dm';
  activeId: string;
  activeName: string;
  round: number;
  /** Changes whenever the turn does; the component keys its "turn ended" note on it. */
  turnKey: string;
  /** Player: their token is the next one in the order. */
  upNext: boolean;
  /** Action, bonus action and reaction already used this turn. Null when the viewer has no business seeing them. */
  economy: { action: boolean; bonusAction: boolean; reaction: boolean } | null;
  /** Speed this turn (doubled after Dash). Movement already spent is not tracked. Null when unknown to the viewer. */
  speedFeet: number | null;
  dashed: boolean;
  /**
   * What the button does: `turn_done` tells the DM (Live Table player), `next_turn` advances the turn
   * (the DM, or a player with no table who runs their own fight), null = no button.
   */
  endTurn: 'turn_done' | 'next_turn' | null;
  /** DM: the active combatant's player has said their turn is over. */
  playerEndedTurn: boolean;
}

function economyOf(node: CombatantNode): TurnStripModel['economy'] {
  const used = node.turnEconomyUsed;
  return { action: Boolean(used?.action), bonusAction: Boolean(used?.bonus_action), reaction: Boolean(used?.reaction) };
}

/**
 * The "whose turn is it" strip. Null until the fight has begun (`initiativeRolled`) or when nobody is active.
 * Pure: reads the encounter as this browser has it (a player's copy has no hidden tokens).
 */
export function turnStripModel(encounter: CombatEncounterState, viewer: TurnStripViewer): TurnStripModel | null {
  if (!encounter.initiativeRolled) return null;
  const count = encounter.combatants.length;
  const active = encounter.combatants[encounter.activeTurnIndex];
  if (!active || count === 0) return null;

  const base = {
    activeId: active.id,
    activeName: active.name,
    round: encounter.round,
    turnKey: `${encounter.round}:${encounter.activeTurnIndex}:${active.id}`,
    dashed: Boolean(active.dashed),
  };

  if (!viewer.isPlayer) {
    const speed = active.speedFeet ?? null;
    return {
      ...base,
      mode: 'dm',
      upNext: false,
      economy: economyOf(active),
      speedFeet: speed === null ? null : speed * (active.dashed ? 2 : 1),
      endTurn: 'next_turn',
      playerEndedTurn: Boolean(viewer.turnDoneCombatantId) && viewer.turnDoneCombatantId === active.id,
    };
  }

  const mine = viewer.myTokenId !== null && active.id === viewer.myTokenId;
  if (mine) {
    const speed = viewer.mySpeedFeet ?? active.speedFeet ?? null;
    const endTurn: TurnStripModel['endTurn'] =
      viewer.liveRole === 'player'
        ? viewer.claimedTokenId === active.id
          ? 'turn_done'
          : null
        : viewer.liveRole === 'idle'
          ? 'next_turn'
          : null;
    return {
      ...base,
      mode: 'mine',
      upNext: false,
      economy: economyOf(active),
      speedFeet: speed === null ? null : speed * (active.dashed ? 2 : 1),
      endTurn,
      playerEndedTurn: false,
    };
  }

  const after = encounter.combatants.map((_, i) => encounter.combatants[(encounter.activeTurnIndex + 1 + i) % count]!);
  const next = count > 1 ? after.find((c) => !isDefeated(c)) : undefined;
  return {
    ...base,
    mode: 'other',
    upNext: viewer.myTokenId !== null && next?.id === viewer.myTokenId,
    economy: null,
    speedFeet: null,
    dashed: false,
    endTurn: null,
    playerEndedTurn: false,
  };
}
