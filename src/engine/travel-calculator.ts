export type TravelPace = 'fast' | 'normal' | 'slow';

export type TerrainType =
  | 'road'
  | 'plains'
  | 'forest'
  | 'hills'
  | 'swamp'
  | 'mountain'
  | 'desert'
  | 'arctic';

export interface TravelPlanInput {
  distanceMiles?: number;
  hexes?: number;
  milesPerHex?: number;
  pace: TravelPace;
  terrain: TerrainType;
  partySize: number;
  weather?: string;
  mounted?: boolean;
}

export interface TravelPlanResult {
  totalMiles: number;
  paceMph: number;
  paceMilesPerDay: number;
  terrainMultiplier: number;
  weatherMultiplier: number;
  effectiveMilesPerDay: number;
  hours: number;
  days: number;
  rationsNeeded: number;
  waterGallonsNeeded: number;
  passivePerceptionPenalty: number;
  stealthAvailable: boolean;
  weatherNote: string | null;
}

const PACE_BASE: Record<TravelPace, { mph: number; milesPerDay: number; perceptionPenalty: number; stealth: boolean }> = {
  fast: { mph: 4, milesPerDay: 30, perceptionPenalty: -5, stealth: false },
  normal: { mph: 3, milesPerDay: 24, perceptionPenalty: 0, stealth: false },
  slow: { mph: 2, milesPerDay: 18, perceptionPenalty: 0, stealth: true },
};

// Effective speed multiplier (1 = clear road/plains, 0.5 = difficult terrain per PHB).
const TERRAIN_MULTIPLIER: Record<TerrainType, number> = {
  road: 1,
  plains: 1,
  forest: 0.75,
  hills: 0.75,
  swamp: 0.5,
  mountain: 0.5,
  desert: 0.75,
  arctic: 0.5,
};

function getWeatherModifier(weather: string | undefined): { multiplier: number; waterMultiplier: number; note: string | null } {
  const w = (weather ?? '').trim().toLowerCase();
  if (!w) return { multiplier: 1, waterMultiplier: 1, note: null };

  let multiplier = 1;
  let waterMultiplier = 1;
  const notes: string[] = [];

  if (/\b(storm|thunderstorm|blizzard|hurricane|gale|tornado)\b/.test(w)) {
    multiplier = 0.5;
    notes.push('Severe weather halves travel speed and obscures vision.');
  } else if (/\b(heavy rain|snow|sleet|fog|foggy|mist|misty)\b/.test(w)) {
    multiplier = 0.75;
    notes.push('Poor weather slows travel by 25%.');
  } else if (/\b(rain|drizzle|shower)\b/.test(w)) {
    multiplier = 0.9;
    notes.push('Light rain slightly slows marching speed (-10%).');
  }

  if (/\b(heat|scorching|hot|drought)\b/.test(w)) {
    waterMultiplier = 2;
    notes.push('Extreme heat doubles daily water consumption (2 gal/day).');
  }

  return { multiplier, waterMultiplier, note: notes.length > 0 ? notes.join(' ') : null };
}

export function computeTravelPlan(input: TravelPlanInput): TravelPlanResult {
  const milesPerHex = Number.isFinite(input.milesPerHex) && (input.milesPerHex ?? 0) > 0 ? input.milesPerHex! : 6;
  const rawMiles =
    typeof input.hexes === 'number' && Number.isFinite(input.hexes) && input.hexes > 0
      ? input.hexes * milesPerHex
      : Math.max(0, Number.isFinite(input.distanceMiles) ? input.distanceMiles! : 0);

  const partySize = Math.max(1, Math.round(Number.isFinite(input.partySize) ? input.partySize : 4));
  const pace = PACE_BASE[input.pace] ?? PACE_BASE.normal;
  const terrainMultiplier = TERRAIN_MULTIPLIER[input.terrain] ?? 1;
  const weatherMod = getWeatherModifier(input.weather);
  const mountedMultiplier = input.mounted ? 1.33 : 1;

  const effectiveMilesPerDay = Number(
    Math.max(1, pace.milesPerDay * terrainMultiplier * weatherMod.multiplier * mountedMultiplier).toFixed(1)
  );
  const effectiveMph = Number(
    Math.max(0.25, pace.mph * terrainMultiplier * weatherMod.multiplier * mountedMultiplier).toFixed(2)
  );
  const hours = rawMiles > 0 ? Number((rawMiles / effectiveMph).toFixed(1)) : 0;
  const days = rawMiles > 0 ? Math.max(0.1, Number((rawMiles / effectiveMilesPerDay).toFixed(1))) : 0;
  const fullDays = rawMiles > 0 ? Math.ceil(rawMiles / effectiveMilesPerDay) : 0;
  const rationsNeeded = fullDays * partySize;
  const waterGallonsNeeded = Math.ceil(fullDays * partySize * weatherMod.waterMultiplier);

  return {
    totalMiles: Number(rawMiles.toFixed(1)),
    paceMph: pace.mph,
    paceMilesPerDay: pace.milesPerDay,
    terrainMultiplier,
    weatherMultiplier: weatherMod.multiplier,
    effectiveMilesPerDay,
    hours,
    days,
    rationsNeeded,
    waterGallonsNeeded,
    passivePerceptionPenalty: pace.perceptionPenalty,
    stealthAvailable: pace.stealth,
    weatherNote: weatherMod.note,
  };
}

export interface DailyTravelCheckResult {
  navigationDc: number;
  forageDc: number;
  encounterRoll: number;
  encounterThreshold: number;
  encounterTriggered: boolean;
  summary: string;
}

const FORAGE_BASE_DC: Record<TerrainType, number> = {
  road: 15,
  plains: 10,
  forest: 10,
  hills: 15,
  swamp: 10,
  mountain: 20,
  desert: 20,
  arctic: 20,
};

/**
 * Rolls a daily travel check (navigation DC, foraging DC, and random encounter check)
 * adjusted automatically for terrain and active campaign weather.
 */
export function rollDailyTravelChecks(
  terrain: TerrainType,
  weather?: string,
  rng: () => number = Math.random
): DailyTravelCheckResult {
  const weatherMod = getWeatherModifier(weather);
  const harshWeather = weatherMod.multiplier <= 0.75 || weatherMod.waterMultiplier > 1;
  const navigationDc = (terrain === 'road' || terrain === 'plains' ? 10 : 15) + (harshWeather ? 2 : 0);
  const forageDc = (FORAGE_BASE_DC[terrain] ?? 10) + (harshWeather ? 2 : 0);
  const encounterThreshold =
    (terrain === 'road' ? 19 : terrain === 'plains' || terrain === 'forest' ? 17 : 16) -
    (weatherMod.multiplier <= 0.5 ? 1 : 0);
  const encounterRoll = Math.floor(Math.max(0, Math.min(0.999999, rng())) * 20) + 1;
  const encounterTriggered = encounterRoll >= encounterThreshold;
  const summary = encounterTriggered
    ? `Encounter triggered (d20: ${encounterRoll} ≥ ${encounterThreshold})! Nav DC ${navigationDc} · Forage DC ${forageDc}`
    : `Quiet road (d20: ${encounterRoll} < ${encounterThreshold}). Nav DC ${navigationDc} · Forage DC ${forageDc}`;

  return {
    navigationDc,
    forageDc,
    encounterRoll,
    encounterThreshold,
    encounterTriggered,
    summary,
  };
}
