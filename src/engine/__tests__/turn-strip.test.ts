import { describe, expect, it } from 'vitest';
import { turnStripModel, type TurnStripViewer } from '../turn-strip';
import type { CombatEncounterState, CombatantNode } from '../../types/combat';

function node(id: string, name: string, kind: CombatantNode['kind'], extra: Partial<CombatantNode> = {}): CombatantNode {
  return {
    id,
    name,
    kind,
    initiative: 10,
    dexModifier: 0,
    ac: 12,
    hp: { current: 10, max: 10, temp: 0 },
    conditions: [],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    ...extra,
  };
}

function enc(activeTurnIndex: number, extra: Partial<CombatEncounterState> = {}, nodes?: CombatantNode[]): CombatEncounterState {
  return {
    id: 'e1',
    name: 'Fight',
    round: 2,
    activeTurnIndex,
    initiativeRolled: true,
    combatants: nodes ?? [node('pc1', 'Brenna', 'pc'), node('gob', 'Goblin', 'monster', { speedFeet: 30 }), node('pc2', 'Pip', 'pc')],
    activeEffects: [],
    log: [],
    ...extra,
  };
}

const player = (over: Partial<TurnStripViewer> = {}): TurnStripViewer => ({
  isPlayer: true,
  liveRole: 'idle',
  myTokenId: 'pc1',
  claimedTokenId: null,
  mySpeedFeet: 30,
  ...over,
});
const dm: TurnStripViewer = { isPlayer: false, liveRole: 'idle', myTokenId: 'pc1', claimedTokenId: null };

describe('turnStripModel', () => {
  it('shows nothing before the fight has begun or with nobody in it', () => {
    expect(turnStripModel(enc(0, { initiativeRolled: false }), player())).toBeNull();
    const { initiativeRolled: _gone, ...old } = enc(0);
    expect(turnStripModel(old, player())).toBeNull();
    expect(turnStripModel(enc(0, {}, []), dm)).toBeNull();
  });

  it('is "mine" on the player\'s own turn, with economy, speed and a button', () => {
    const e = enc(0, {}, [
      node('pc1', 'Brenna', 'pc', { turnEconomyUsed: { action: true, bonus_action: false, reaction: false, free: false, special: false } }),
      node('gob', 'Goblin', 'monster'),
    ]);
    const m = turnStripModel(e, player());
    expect(m).toMatchObject({
      mode: 'mine',
      activeName: 'Brenna',
      round: 2,
      economy: { action: true, bonusAction: false, reaction: false },
      speedFeet: 30,
      dashed: false,
      endTurn: 'next_turn',
    });
  });

  it('doubles the speed after Dash', () => {
    const e = enc(0, {}, [node('pc1', 'Brenna', 'pc', { dashed: true }), node('gob', 'Goblin', 'monster')]);
    expect(turnStripModel(e, player())).toMatchObject({ speedFeet: 60, dashed: true });
  });

  it('a Live Table player ends the turn with turn_done, only for the token the host confirmed', () => {
    expect(turnStripModel(enc(0), player({ liveRole: 'player', claimedTokenId: 'pc1' }))?.endTurn).toBe('turn_done');
    expect(turnStripModel(enc(0), player({ liveRole: 'player', claimedTokenId: null }))?.endTurn).toBeNull();
  });

  it('is "other" on someone else\'s turn and hides their economy', () => {
    const m = turnStripModel(enc(1), player());
    expect(m).toMatchObject({ mode: 'other', activeName: 'Goblin', economy: null, speedFeet: null, endTurn: null, upNext: false });
  });

  it('says the player is next, wrapping round the order', () => {
    expect(turnStripModel(enc(1), player({ myTokenId: 'pc2' }))?.upNext).toBe(true);
    expect(turnStripModel(enc(2), player({ myTokenId: 'pc1' }))?.upNext).toBe(true);
    expect(turnStripModel(enc(0, {}, [node('pc1', 'Brenna', 'pc')]), player({ myTokenId: 'pc9' }))?.upNext).toBe(false);
  });

  it('a player with no token in the fight gets the quiet line and no button', () => {
    const m = turnStripModel(enc(0), player({ myTokenId: null }));
    expect(m).toMatchObject({ mode: 'other', endTurn: null, upNext: false });
  });

  it('the DM sees the active combatant, Next Turn, and a player\'s "turn ended"', () => {
    const m = turnStripModel(enc(1), dm);
    expect(m).toMatchObject({ mode: 'dm', activeName: 'Goblin', endTurn: 'next_turn', speedFeet: 30, playerEndedTurn: false });
    expect(m?.economy).toEqual({ action: false, bonusAction: false, reaction: false });
    expect(turnStripModel(enc(0), { ...dm, turnDoneCombatantId: 'pc1' })?.playerEndedTurn).toBe(true);
    expect(turnStripModel(enc(1), { ...dm, turnDoneCombatantId: 'pc1' })?.playerEndedTurn).toBe(false);
  });

  it('gives each turn its own key', () => {
    expect(turnStripModel(enc(0), dm)?.turnKey).not.toBe(turnStripModel(enc(1), dm)?.turnKey);
    expect(turnStripModel(enc(0), dm)?.turnKey).not.toBe(turnStripModel(enc(0, { round: 3 }), dm)?.turnKey);
  });
});
