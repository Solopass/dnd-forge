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

/** Removes everything a player must not know about one non-PC combatant, and adds its band. */
function redactCombatant(c: CombatantNode): CombatantNode {
  const {
    hp,
    ac: _ac,
    monsterMeta: _meta,
    actions: _actions,
    notes: _notes,
    legendaryActions: _legendary,
    rechargeStates: _recharge,
    ...rest
  } = c;
  void _ac;
  void _meta;
  void _actions;
  void _notes;
  void _legendary;
  void _recharge;
  // the stripped copy deliberately has no hp/ac: `healthBand` stands in for them
  return { ...rest, healthBand: healthBandOf(hp.current, hp.max) } as unknown as CombatantNode;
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

  const log = enc.log.filter((l) => {
    const text = l.message.toLowerCase();
    return !logNames.some((n) => text.includes(n));
  });

  return { ...enc, combatants, activeTurnIndex: activeIndex, activeEffects, log };
}
