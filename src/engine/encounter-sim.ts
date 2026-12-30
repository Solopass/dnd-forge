export interface SimCombatantInput {
  id: string;
  hp: number;
  ac: number;
  attackBonus: number;
  avgDamage: number;
  initiativeBonus?: number;
}

export type EncounterRiskBand = 'easy' | 'medium' | 'hard' | 'deadly';

export interface EncounterSimResult {
  trials: number;
  expectedRounds: number;
  avgPartyHpLossPct: number;
  tpkRiskPct: number;
  partyWinPct: number;
  difficulty: EncounterRiskBand;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface LiveUnit {
  side: 'party' | 'enemy';
  hp: number;
  maxHp: number;
  ac: number;
  attackBonus: number;
  avgDamage: number;
  init: number;
}

/**
 * Fast, deterministic browser-safe Monte Carlo encounter estimator using actual
 * current party HP/AC/offense vs. staged enemies.
 */
export function simulateEncounterDifficulty(
  party: readonly SimCombatantInput[],
  enemies: readonly SimCombatantInput[],
  opts?: { trials?: number; maxRounds?: number; seed?: number }
): EncounterSimResult {
  const rawTrials = Number.isFinite(opts?.trials) ? (opts!.trials as number) : 80;
  const rawMaxRounds = Number.isFinite(opts?.maxRounds) ? (opts!.maxRounds as number) : 20;
  const trials = Math.max(10, Math.min(500, Math.round(rawTrials)));
  const maxRounds = Math.max(1, Math.min(100, Math.round(rawMaxRounds)));
  const rand = mulberry32(opts?.seed ?? 1337);

  if (party.length === 0 || enemies.length === 0) {
    return {
      trials: 0,
      expectedRounds: 0,
      avgPartyHpLossPct: 0,
      tpkRiskPct: 0,
      partyWinPct: party.length > 0 ? 100 : 0,
      difficulty: 'easy',
    };
  }

  const totalPartyMax = party.reduce(
    (sum, u) => sum + (Number.isFinite(u.hp) ? Math.max(0, u.hp) : 0),
    0
  );
  let sumRounds = 0;
  let sumLossPct = 0;
  let tpks = 0;
  let partyWins = 0;

  const rollD20 = () => Math.floor(rand() * 20) + 1;

  for (let t = 0; t < trials; t++) {
    const units: LiveUnit[] = [
      ...party.map((u) => ({
        side: 'party' as const,
        hp: Math.max(0, Number.isFinite(u.hp) ? u.hp : 0),
        maxHp: Math.max(1, Number.isFinite(u.hp) ? u.hp : 1),
        ac: Number.isFinite(u.ac) ? u.ac : 10,
        attackBonus: Number.isFinite(u.attackBonus) ? u.attackBonus : 0,
        avgDamage: Math.max(1, Number.isFinite(u.avgDamage) ? u.avgDamage : 1),
        init: rollD20() + (Number.isFinite(u.initiativeBonus) ? (u.initiativeBonus as number) : 0),
      })),
      ...enemies.map((u) => ({
        side: 'enemy' as const,
        hp: Math.max(0, Number.isFinite(u.hp) ? u.hp : 0),
        maxHp: Math.max(1, Number.isFinite(u.hp) ? u.hp : 1),
        ac: Number.isFinite(u.ac) ? u.ac : 10,
        attackBonus: Number.isFinite(u.attackBonus) ? u.attackBonus : 0,
        avgDamage: Math.max(1, Number.isFinite(u.avgDamage) ? u.avgDamage : 1),
        init: rollD20() + (Number.isFinite(u.initiativeBonus) ? (u.initiativeBonus as number) : 0),
      })),
    ].sort((a, b) => b.init - a.init || rand() - 0.5);

    let rounds = 0;
    while (rounds < maxRounds) {
      const aliveParty = units.filter((u) => u.side === 'party' && u.hp > 0);
      const aliveEnemies = units.filter((u) => u.side === 'enemy' && u.hp > 0);
      if (aliveParty.length === 0 || aliveEnemies.length === 0) break;
      rounds++;

      for (const actor of units) {
        if (actor.hp <= 0) continue;
        const foes = units.filter((u) => u.side !== actor.side && u.hp > 0);
        if (foes.length === 0) break;
        const target = foes[Math.floor(rand() * foes.length)]!;
        const nat = rollD20();
        const hit = nat === 20 || (nat !== 1 && nat + actor.attackBonus >= target.ac);
        if (hit) {
          const swing = 0.75 + rand() * 0.5;
          const dmg = Math.max(1, Math.round(actor.avgDamage * swing * (nat === 20 ? 2 : 1)));
          target.hp = Math.max(0, target.hp - dmg);
        }
      }
    }

    const remainingParty = units.filter((u) => u.side === 'party').reduce((sum, u) => sum + u.hp, 0);
    const remainingEnemies = units.filter((u) => u.side === 'enemy').reduce((sum, u) => sum + u.hp, 0);
    sumRounds += rounds;
    sumLossPct += totalPartyMax > 0 ? ((totalPartyMax - remainingParty) / totalPartyMax) * 100 : 100;
    if (remainingParty <= 0) tpks++;
    if (remainingEnemies <= 0 && remainingParty > 0) partyWins++;
  }

  const avgPartyHpLossPct = Math.round((sumLossPct / trials) * 10) / 10;
  const tpkRiskPct = Math.round((tpks / trials) * 1000) / 10;
  const partyWinPct = Math.round((partyWins / trials) * 1000) / 10;
  const expectedRounds = Math.round((sumRounds / trials) * 10) / 10;

  const difficulty: EncounterRiskBand =
    tpkRiskPct >= 25 || avgPartyHpLossPct >= 75
      ? 'deadly'
      : tpkRiskPct >= 5 || avgPartyHpLossPct >= 45
        ? 'hard'
        : avgPartyHpLossPct >= 20
          ? 'medium'
          : 'easy';

  return {
    trials,
    expectedRounds,
    avgPartyHpLossPct,
    tpkRiskPct,
    partyWinPct,
    difficulty,
  };
}
