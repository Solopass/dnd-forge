/**
 * What a player may see of the DM's encounter. Pure engine file.
 * Players never receive hidden combatants, any monster/NPC numbers (hp, ac), statblocks, actions or notes:
 * only a coarse health band. The DM's own data is never changed; this works on a copy.
 */
import type { CombatEncounterState, CombatantNode, HealthBand } from '../types/combat';

export const HEALTH_BANDS: readonly HealthBand[] = ['healthy', 'hurt', 'bloodied', 'critical', 'down'];

/** Coarse band from current and max HP (same cut-offs as the "Wounded / Bloodied / Critical" label). */
export function healthBandOf(hp: number, max: number): HealthBand {
  if (hp <= 0) return 'down';
  const ratio = max > 0 ? hp / max : 0;
  if (ratio <= 0.25) return 'critical';
  if (ratio <= 0.5) return 'bloodied';
  if (ratio <= 0.75) return 'hurt';
  return 'healthy';
}

export function isHealthBand(v: unknown): v is HealthBand {
  return typeof v === 'string' && (HEALTH_BANDS as readonly string[]).includes(v);
}

/**
 * Stand-in hp for a received combatant that only has a band, so code that reads `hp` keeps working
 * (label, bar, "down" checks). These are on a 100 scale and carry no real information.
 */
export function standInHpForBand(band: HealthBand): { current: number; max: number; temp: number } {
  const current = { healthy: 100, hurt: 60, bloodied: 40, critical: 15, down: 0 }[band];
  return { current, max: 100, temp: 0 };
}

/** Removes everything a player must not know about one non-PC combatant using an explicit allowlist, and adds its band. */
function redactCombatant(c: CombatantNode): CombatantNode {
  const redacted: Partial<CombatantNode> & { healthBand: HealthBand } = {
    id: c.id,
    name: c.name,
    kind: c.kind,
    initiative: c.initiative,
    dexModifier: c.dexModifier,
    conditions: c.conditions,
    healthBand: healthBandOf(c.hp.current, c.hp.max),
  };
  if (c.ownerId !== undefined) redacted.ownerId = c.ownerId;
  if (c.characterId !== undefined) redacted.characterId = c.characterId;
  if (c.cr !== undefined) redacted.cr = c.cr;
  if (c.size !== undefined) redacted.size = c.size;
  if (c.hidden !== undefined) redacted.hidden = c.hidden;
  if (c.portraitUrl !== undefined) redacted.portraitUrl = c.portraitUrl;
  if (c.visionFeet !== undefined) redacted.visionFeet = c.visionFeet;
  if (c.darkvisionFeet !== undefined) redacted.darkvisionFeet = c.darkvisionFeet;
  if (c.lightBrightFeet !== undefined) redacted.lightBrightFeet = c.lightBrightFeet;
  if (c.lightDimFeet !== undefined) redacted.lightDimFeet = c.lightDimFeet;
  if (c.speedFeet !== undefined) redacted.speedFeet = c.speedFeet;
  if (c.speedBeforeStop !== undefined) redacted.speedBeforeStop = c.speedBeforeStop;
  if (c.movementUsedFeet !== undefined) redacted.movementUsedFeet = c.movementUsedFeet;
  if (c.dashed !== undefined) redacted.dashed = c.dashed;
  if (c.disengaged !== undefined) redacted.disengaged = c.disengaged;
  if (c.dodging !== undefined) redacted.dodging = c.dodging;
  if (c.hasSentinel !== undefined) redacted.hasSentinel = c.hasSentinel;
  if (c.grappledById !== undefined) redacted.grappledById = c.grappledById;
  if (c.mountedOnId !== undefined) redacted.mountedOnId = c.mountedOnId;
  if (c.mountControl !== undefined) redacted.mountControl = c.mountControl;
  if (c.holdingBreath !== undefined) redacted.holdingBreath = c.holdingBreath;
  if (c.breathRoundsRemaining !== undefined) redacted.breathRoundsRemaining = c.breathRoundsRemaining;
  if (c.chokeRoundsRemaining !== undefined) redacted.chokeRoundsRemaining = c.chokeRoundsRemaining;
  if (c.helped !== undefined) redacted.helped = c.helped;
  if (c.readiedAction !== undefined) redacted.readiedAction = c.readiedAction;
  if (c.elevationFeet !== undefined) redacted.elevationFeet = c.elevationFeet;
  if (c.x !== undefined) redacted.x = c.x;
  if (c.y !== undefined) redacted.y = c.y;
  if (c.tokenColor !== undefined) redacted.tokenColor = c.tokenColor;
  if (c.raging !== undefined) redacted.raging = c.raging;
  if (c.shielded !== undefined) redacted.shielded = c.shielded;
  if (c.vexedBy !== undefined) redacted.vexedBy = c.vexedBy;
  if (c.sapped !== undefined) redacted.sapped = c.sapped;
  if (c.slowPenaltyFeet !== undefined) redacted.slowPenaltyFeet = c.slowPenaltyFeet;
  if (c.cleaveUsedThisTurn !== undefined) redacted.cleaveUsedThisTurn = c.cleaveUsedThisTurn;
  if (c.nickUsedThisTurn !== undefined) redacted.nickUsedThisTurn = c.nickUsedThisTurn;
  // the stripped copy deliberately has no hp/ac: `healthBand` stands in for them
  return redacted as unknown as CombatantNode;
}

/**
 * The encounter as a player may see it:
 * - hidden combatants (and their effects and log lines) are removed; `activeTurnIndex` is remapped
 *   (-1 while a hidden combatant is acting),
 * - non-PC combatants lose hp/ac/statblock/actions/notes and get `healthBand`,
 * - player characters are sent whole (the table shares those).
 */
export function redactEncounterForPlayers(enc: CombatEncounterState): CombatEncounterState {
  const hidden = enc.combatants.filter((c) => c.hidden);
  const hiddenIds = new Set(hidden.map((c) => c.id));
  const hiddenNames = hidden.map((c) => c.name.trim().toLowerCase()).filter((n) => n.length > 0);
  // a visible combatant that shares a name with a hidden one must not lose its own log lines by accident:
  // only names that no visible combatant uses are matched against the log
  const visibleNames = new Set(enc.combatants.filter((c) => !c.hidden).map((c) => c.name.trim().toLowerCase()));
  const logNames = hiddenNames.filter((n) => !visibleNames.has(n));

  const active = enc.combatants[enc.activeTurnIndex];
  const combatants: CombatantNode[] = [];
  let activeIndex = -1;
  for (const c of enc.combatants) {
    if (hiddenIds.has(c.id)) continue;
    if (active && c.id === active.id) activeIndex = combatants.length;
    combatants.push(c.kind === 'pc' ? c : redactCombatant(c));
  }

  const activeEffects = enc.activeEffects
    .filter((e) => !hiddenIds.has(e.sourceCombatantId) && !hiddenIds.has(e.targetCombatantId))
    .map((e) => {
      if (!e.linkedSummonIds?.some((id) => hiddenIds.has(id))) return e;
      return { ...e, linkedSummonIds: e.linkedSummonIds.filter((id) => !hiddenIds.has(id)) };
    });

  const log = enc.log
    .filter((l) => {
      if (l.visibility === 'dm' || l.visibility === 'self') return false;
      const text = (l.publicText ?? l.message).toLowerCase();
      return !logNames.some((n) => text.includes(n));
    })
    .map((l) => (typeof l.publicText === 'string' ? { ...l, message: l.publicText } : l));

  return { ...enc, combatants, activeTurnIndex: activeIndex, activeEffects, log };
}
