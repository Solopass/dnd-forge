import { describe, expect, it } from 'vitest';
import { simulateEncounterDifficulty } from '../encounter-sim';

describe('encounter-sim', () => {
  it('returns deterministic results and ranks easy vs deadly encounters accurately', () => {
    const party = [
      { id: 'p1', hp: 40, ac: 16, attackBonus: 6, avgDamage: 10 },
      { id: 'p2', hp: 32, ac: 14, attackBonus: 6, avgDamage: 12 },
    ];
    const easy = simulateEncounterDifficulty(
      party,
      [{ id: 'g1', hp: 7, ac: 12, attackBonus: 3, avgDamage: 4 }],
      { trials: 60, seed: 42 }
    );
    const deadly = simulateEncounterDifficulty(
      party,
      [
        { id: 'd1', hp: 180, ac: 18, attackBonus: 10, avgDamage: 24 },
        { id: 'd2', hp: 180, ac: 18, attackBonus: 10, avgDamage: 24 },
      ],
      { trials: 60, seed: 42 }
    );

    expect(easy.partyWinPct).toBeGreaterThan(95);
    expect(easy.difficulty).toBe('easy');
    expect(deadly.tpkRiskPct).toBeGreaterThan(80);
    expect(deadly.difficulty).toBe('deadly');

    // Deterministic across runs with the same seed
    expect(simulateEncounterDifficulty(party, [{ id: 'g1', hp: 7, ac: 12, attackBonus: 3, avgDamage: 4 }], { trials: 60, seed: 42 })).toEqual(easy);
  });

  it('responds sensitively to depleted party HP', () => {
    const enemy = [{ id: 'e1', hp: 45, ac: 14, attackBonus: 5, avgDamage: 9 }];
    const healthy = simulateEncounterDifficulty([{ id: 'p1', hp: 50, ac: 16, attackBonus: 6, avgDamage: 10 }], enemy, { seed: 7 });
    const hurt = simulateEncounterDifficulty([{ id: 'p1', hp: 10, ac: 16, attackBonus: 6, avgDamage: 10 }], enemy, { seed: 7 });
    expect(hurt.tpkRiskPct).toBeGreaterThan(healthy.tpkRiskPct);
  });
});
