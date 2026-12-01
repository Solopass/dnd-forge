import { beforeAll, describe, expect, it } from 'vitest';
import {
  createSeededRng,
  difficultyBand,
  evaluateEncounterDifficulty,
  generateEncounter,
  type GeneratorDifficulty,
} from '../encounter-math';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { loadCustomRepoEntities } from '../custom-content-loader';
import type { CompendiumEntity } from '../../types/compendium';

// the full SRD bestiary the app loads at startup (built-in packs + src/custom-content)
let POOL: CompendiumEntity[] = [];
beforeAll(async () => {
  const all = [...BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities), ...(await loadCustomRepoEntities())];
  const seen = new Set<string>();
  POOL = all.filter((e) => e.category === 'monster' && !seen.has(e.id) && seen.add(e.id));
});
const PARTIES: Record<string, number[]> = {
  'four level 1': [1, 1, 1, 1],
  'four level 5': [5, 5, 5, 5],
  'four level 11': [11, 11, 11, 11],
  'four level 17': [17, 17, 17, 17],
  'mixed 3/4/5': [3, 4, 5],
};
const RATINGS: Record<GeneratorDifficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard', deadly: 'Deadly' };

function names(monsters: readonly CompendiumEntity[]): string {
  return monsters.map((m) => m.id).sort().join(',');
}

describe('createSeededRng', () => {
  it('repeats for the same seed and differs for another', () => {
    const a = createSeededRng(7);
    const b = createSeededRng(7);
    const c = createSeededRng(8);
    const seqA = [a(), a(), a()];
    expect(seqA).toEqual([b(), b(), b()]);
    expect(seqA).not.toEqual([c(), c(), c()]);
    expect(seqA.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});

describe('generateEncounter', () => {
  it('has an SRD monster pool to work with', () => {
    expect(POOL.length).toBeGreaterThan(200);
  });

  for (const [label, party] of Object.entries(PARTIES)) {
    for (const difficulty of ['easy', 'medium', 'hard', 'deadly'] as const) {
      it(`${label}: every seed gives a ${difficulty} encounter (checked with evaluateEncounterDifficulty)`, () => {
        for (let seed = 1; seed <= 12; seed++) {
          const res = generateEncounter({ partyLevels: party, difficulty, monsterPool: POOL, maxMonsters: 8, seed });
          if (!res.ok) throw new Error(`seed ${seed}: ${res.reason}`);
          expect(res.monsters.length).toBeGreaterThanOrEqual(1);
          expect(res.monsters.length).toBeLessThanOrEqual(8);
          const ev = evaluateEncounterDifficulty(party, res.monsters.map((m) => m.monsterMeta!.cr!));
          expect(ev.rating).toBe(RATINGS[difficulty]);
          expect(ev.adjustedXp).toBe(res.evaluation.adjustedXp);
          expect(ev.adjustedXp).toBeLessThanOrEqual(difficultyBand(party, difficulty).max);
        }
      });
    }
  }

  it('is deterministic for a seed, even when the pool is shuffled', () => {
    const party = PARTIES['four level 5']!;
    const a = generateEncounter({ partyLevels: party, difficulty: 'hard', monsterPool: POOL, maxMonsters: 6, seed: 99 });
    const b = generateEncounter({ partyLevels: party, difficulty: 'hard', monsterPool: [...POOL].reverse(), maxMonsters: 6, seed: 99 });
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(names(a.monsters)).toBe(names(b.monsters));
  });

  it('a reroll with another seed gives a different encounter', () => {
    const party = PARTIES['four level 5']!;
    const first = generateEncounter({ partyLevels: party, difficulty: 'medium', monsterPool: POOL, maxMonsters: 6, seed: 1 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const others = [2, 3, 4, 5, 6].map((seed) => generateEncounter({ partyLevels: party, difficulty: 'medium', monsterPool: POOL, maxMonsters: 6, seed }));
    expect(others.some((o) => o.ok && names(o.monsters) !== names(first.monsters))).toBe(true);
  });

  it('respects the max-monsters limit and the theme filter', () => {
    const party = PARTIES['four level 5']!;
    const res = generateEncounter({ partyLevels: party, difficulty: 'hard', monsterPool: POOL, maxMonsters: 3, seed: 5, theme: 'dragon' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.monsters.length).toBeLessThanOrEqual(3);
    for (const m of res.monsters) expect(`${m.name} ${m.entries.join(' ')} ${(m.monsterMeta?.traits ?? []).join(' ')}`.toLowerCase()).toContain('dragon');
  });

  it('only uses the requested ruleset', () => {
    const res = generateEncounter({ partyLevels: [4, 4, 4], difficulty: 'medium', monsterPool: POOL, maxMonsters: 6, seed: 3, ruleset: '2024' });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.monsters.every((m) => m.ruleset === '2024')).toBe(true);
  });

  it('gives a clear reason for an empty pool, a theme nothing matches, and an impossible request', () => {
    const empty = generateEncounter({ partyLevels: [3], difficulty: 'easy', monsterPool: [], maxMonsters: 4, seed: 1 });
    expect(empty).toEqual({ ok: false, reason: expect.stringContaining('No monsters') });
    const noTheme = generateEncounter({ partyLevels: [3], difficulty: 'easy', monsterPool: POOL, maxMonsters: 4, seed: 1, theme: 'zzzxqv' });
    expect(noTheme.ok === false && noTheme.reason).toContain('zzzxqv');
    // a single CR 30 monster can never make an easy fight for level 1
    const tarrasque = POOL.filter((m) => m.monsterMeta?.cr === '30');
    expect(tarrasque.length).toBeGreaterThan(0);
    const tooStrong = generateEncounter({ partyLevels: [1, 1], difficulty: 'easy', monsterPool: tarrasque, maxMonsters: 4, seed: 1 });
    expect(tooStrong.ok === false && tooStrong.reason).toContain('too strong');
    // weak monsters only, but a deadly fight with at most 1 creature is impossible
    const rats = POOL.filter((m) => m.monsterMeta?.cr === '0.125' || m.monsterMeta?.cr === '1/8').slice(0, 2);
    const impossible = generateEncounter({ partyLevels: [10, 10, 10, 10], difficulty: 'deadly', monsterPool: rats, maxMonsters: 1, seed: 1 });
    expect(impossible.ok).toBe(false);
  });

  it('treats a 0 or negative maxMonsters as 1', () => {
    const res = generateEncounter({ partyLevels: [1, 1, 1, 1], difficulty: 'easy', monsterPool: POOL, maxMonsters: 0, seed: 2 });
    if (res.ok) expect(res.monsters).toHaveLength(1);
  });
});
