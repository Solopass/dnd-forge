import type { CombatEncounterState } from '../types/combat';

export interface SummaryLogEntry {
  message: string;
  timestamp?: string | number;
}

export interface EncounterSummary {
  encounterName: string;
  rounds: number;
  totalDamageDealt: number;
  critCount: number;
  downedNames: string[];
  survivingAllies: number;
  survivingEnemies: number;
  summaryText: string;
}

/** Summarize an encounter's combat stats and log highlights for post-fight recap. */
export function summarizeEncounter(
  encounter: CombatEncounterState,
  logs: readonly SummaryLogEntry[],
): EncounterSummary {
  const relevantLogs = logs.slice(0, 120);

  let totalDamageDealt = 0;
  let critCount = 0;

  for (const entry of relevantLogs) {
    const msg = entry.message;
    if (/\bcrit(?:ical)?\b/i.test(msg)) {
      critCount += 1;
    }
    const dmgMatches = msg.matchAll(/\b(\d+)\s+(?:[a-z]+\s+)?damage\b/gi);
    for (const m of dmgMatches) {
      if (!m[1]) continue;
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > 0 && n < 10000) totalDamageDealt += n;
    }
    const tookMatch = /\btook\s+(\d+)\s+dmg\b/i.exec(msg);
    if (tookMatch?.[1]) {
      const n = Number.parseInt(tookMatch[1], 10);
      if (Number.isFinite(n) && n > 0 && n < 10000) totalDamageDealt += n;
    }
  }

  const downedNames = encounter.combatants
    .filter((c) => c.hp.current <= 0)
    .map((c) => c.name);
  const isEnemy = (c: CombatEncounterState['combatants'][number]) =>
    c.kind === 'monster' ||
    (c.kind === 'summon' &&
      Boolean(c.ownerId) &&
      encounter.combatants.some((o) => o.id === c.ownerId && o.kind === 'monster'));
  const survivingAllies = encounter.combatants.filter(
    (c) => !isEnemy(c) && c.hp.current > 0,
  ).length;
  const survivingEnemies = encounter.combatants.filter(
    (c) => isEnemy(c) && c.hp.current > 0,
  ).length;

  const rounds = Math.max(1, encounter.round);
  const parts = [
    `${encounter.name} — ${rounds} round${rounds === 1 ? '' : 's'}`,
    totalDamageDealt > 0 ? `${totalDamageDealt} total dmg` : null,
    critCount > 0 ? `${critCount} crit${critCount === 1 ? '' : 's'}` : null,
    `Allies up: ${survivingAllies}`,
    `Enemies up: ${survivingEnemies}`,
    downedNames.length > 0 ? `Downed: ${downedNames.join(', ')}` : null,
  ].filter(Boolean);

  return {
    encounterName: encounter.name,
    rounds,
    totalDamageDealt,
    critCount,
    downedNames,
    survivingAllies,
    survivingEnemies,
    summaryText: parts.join(' • '),
  };
}
