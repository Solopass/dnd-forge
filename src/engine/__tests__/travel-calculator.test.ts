import { describe, expect, it } from 'vitest';
import { computeTravelPlan } from '../travel-calculator';

describe('travel-calculator', () => {
  it('computes baseline road travel from hexes at normal pace', () => {
    const plan = computeTravelPlan({
      hexes: 4,
      milesPerHex: 6,
      pace: 'normal',
      terrain: 'road',
      partySize: 4,
    });
    expect(plan.totalMiles).toBe(24);
    expect(plan.effectiveMilesPerDay).toBe(24);
    expect(plan.days).toBe(1);
    expect(plan.rationsNeeded).toBe(4);
    expect(plan.waterGallonsNeeded).toBe(4);
    expect(plan.passivePerceptionPenalty).toBe(0);
    expect(plan.stealthAvailable).toBe(false);
  });

  it('applies difficult terrain, storm weather, and pace modifiers', () => {
    const plan = computeTravelPlan({
      distanceMiles: 24,
      pace: 'fast',
      terrain: 'mountain',
      partySize: 3,
      weather: 'Thunderstorm',
    });
    expect(plan.terrainMultiplier).toBe(0.5);
    expect(plan.weatherMultiplier).toBe(0.5);
    expect(plan.effectiveMilesPerDay).toBe(7.5);
    expect(plan.passivePerceptionPenalty).toBe(-5);
    expect(plan.weatherNote).toContain('halves travel speed');
    expect(plan.rationsNeeded).toBe(12); // 4 days * 3 party
  });

  it('doubles water consumption in extreme heat and allows stealth at slow pace', () => {
    const plan = computeTravelPlan({
      distanceMiles: 18,
      pace: 'slow',
      terrain: 'desert',
      partySize: 4,
      weather: 'Scorching Heat',
    });
    expect(plan.stealthAvailable).toBe(true);
    expect(plan.waterGallonsNeeded).toBe(plan.rationsNeeded * 2);
    expect(plan.weatherNote).toContain('doubles daily water');
  });

  it('rolls weather-adjusted daily navigation, forage, and encounter checks', async () => {
    const { rollDailyTravelChecks } = await import('../travel-calculator');
    const quiet = rollDailyTravelChecks('road', 'Clear', () => 0.1);
    expect(quiet.encounterTriggered).toBe(false);
    expect(quiet.navigationDc).toBe(10);
    expect(quiet.forageDc).toBe(15);

    const storm = rollDailyTravelChecks('mountain', 'Thunderstorm', () => 0.99);
    expect(storm.encounterTriggered).toBe(true);
    expect(storm.navigationDc).toBe(17);
    expect(storm.forageDc).toBe(22);
    expect(storm.summary).toContain('Encounter triggered');
  });

  it('combines speed and water weather modifiers and uses pace mph for hours', () => {
    const hotFog = computeTravelPlan({
      distanceMiles: 12,
      pace: 'normal',
      terrain: 'road',
      partySize: 4,
      weather: 'hot and foggy',
    });
    expect(hotFog.weatherMultiplier).toBe(0.75);
    expect(hotFog.waterGallonsNeeded).toBe(8);
    expect(hotFog.weatherNote).toContain('doubles daily water');

    const fastShort = computeTravelPlan({
      distanceMiles: 4,
      pace: 'fast',
      terrain: 'road',
      partySize: 1,
    });
    expect(fastShort.hours).toBe(1);
  });
});
