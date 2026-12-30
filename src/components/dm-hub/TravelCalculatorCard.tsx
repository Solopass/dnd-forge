import { useEffect, useMemo, useRef, useState } from 'react';
import { tabletopSoundboard } from '../../engine/soundboard';
import {
  computeTravelPlan,
  rollDailyTravelChecks,
  type DailyTravelCheckResult,
  type TerrainType,
  type TravelPace,
} from '../../engine/travel-calculator';

interface TravelCalculatorCardProps {
  weather?: string;
  defaultPartySize?: number;
  onAdvanceClock?: (deltaMinutes: number) => void;
  onSetWeather?: (weather: string) => void;
}

const WEATHER_PRESETS = ['Clear', 'Rain', 'Storm', 'Fog', 'Snow'] as const;

const TERRAINS: { value: TerrainType; label: string }[] = [
  { value: 'road', label: 'Road' },
  { value: 'plains', label: 'Plains' },
  { value: 'forest', label: 'Forest' },
  { value: 'hills', label: 'Hills' },
  { value: 'desert', label: 'Desert' },
  { value: 'swamp', label: 'Swamp' },
  { value: 'mountain', label: 'Mountain' },
  { value: 'arctic', label: 'Arctic' },
];

export function TravelCalculatorCard({ weather, defaultPartySize = 4, onAdvanceClock, onSetWeather }: TravelCalculatorCardProps) {
  const [mode, setMode] = useState<'hexes' | 'miles'>('hexes');
  const [hexes, setHexes] = useState(4);
  const [milesPerHex, setMilesPerHex] = useState(6);
  const [distanceMiles, setDistanceMiles] = useState(24);
  const [pace, setPace] = useState<TravelPace>('normal');
  const [terrain, setTerrain] = useState<TerrainType>('road');
  const [partySize, setPartySize] = useState(defaultPartySize);
  const [mounted, setMounted] = useState(false);
  const [selectedWeather, setSelectedWeather] = useState(weather?.trim() || 'Clear');
  const [clockAdvanced, setClockAdvanced] = useState(false);
  const [appliedToTable, setAppliedToTable] = useState(false);
  const [dailyCheck, setDailyCheck] = useState<DailyTravelCheckResult | null>(null);
  const clockTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const applyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const prevWeatherRef = useRef<string>(weather?.trim() ?? '');

  useEffect(() => {
    const incoming = weather?.trim() ?? '';
    if (incoming && incoming !== prevWeatherRef.current) {
      setSelectedWeather(incoming);
    }
    prevWeatherRef.current = incoming;
  }, [weather]);

  useEffect(() => () => {
    clearTimeout(clockTimerRef.current);
    clearTimeout(applyTimerRef.current);
  }, []);

  const plan = useMemo(
    () =>
      computeTravelPlan({
        hexes: mode === 'hexes' ? hexes : undefined,
        milesPerHex,
        distanceMiles: mode === 'miles' ? distanceMiles : undefined,
        pace,
        terrain,
        partySize,
        weather: selectedWeather,
        mounted,
      }),
    [mode, hexes, milesPerHex, distanceMiles, pace, terrain, partySize, selectedWeather, mounted]
  );

  const handleApplyToTable = () => {
    onSetWeather?.(selectedWeather);
    const w = selectedWeather.toLowerCase();
    if (w.includes('rain') || w.includes('storm')) {
      if (tabletopSoundboard.getActiveLoop() !== 'rain') {
        tabletopSoundboard.toggleAmbient('rain');
      }
    } else if (tabletopSoundboard.getActiveLoop() === 'rain') {
      tabletopSoundboard.stopAmbient();
    }
    setAppliedToTable(true);
    clearTimeout(applyTimerRef.current);
    applyTimerRef.current = window.setTimeout(() => setAppliedToTable(false), 1800);
  };

  return (
    <div className="card forge-stack" data-testid="travel-calculator-card">
      <div className="card-header">
        <div className="forge-section-label">HEX / MILE TRAVEL CALCULATOR</div>
        <select
          aria-label="Travel weather"
          className="forge-input"
          value={selectedWeather}
          onChange={(e) => setSelectedWeather(e.target.value)}
        >
          {WEATHER_PRESETS.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
          {!WEATHER_PRESETS.some((w) => w.toLowerCase() === selectedWeather.toLowerCase()) && (
            <option value={selectedWeather}>{selectedWeather}</option>
          )}
        </select>
      </div>

      <div className="forge-row wrap gap-2">
        <div className="mode-switcher" role="group" aria-label="Distance input mode">
          <button
            type="button"
            className={`mode-switcher-btn ${mode === 'hexes' ? 'active' : ''}`}
            aria-pressed={mode === 'hexes'}
            onClick={() => setMode('hexes')}
          >
            Hexes
          </button>
          <button
            type="button"
            className={`mode-switcher-btn ${mode === 'miles' ? 'active' : ''}`}
            aria-pressed={mode === 'miles'}
            onClick={() => setMode('miles')}
          >
            Miles
          </button>
        </div>

        {mode === 'hexes' ? (
          <>
            <label className="forge-row gap-1 text-sm">
              Hexes
              <input
                type="number"
                className="forge-input dm-hub__input-short tabular"
                min={0}
                value={hexes}
                onChange={(e) => setHexes(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
            <label className="forge-row gap-1 text-sm">
              Mi/hex
              <input
                type="number"
                className="forge-input dm-hub__input-short tabular"
                min={1}
                value={milesPerHex}
                onChange={(e) => setMilesPerHex(Math.max(1, Number(e.target.value) || 6))}
              />
            </label>
          </>
        ) : (
          <label className="forge-row gap-1 text-sm">
            Miles
            <input
              type="number"
              className="forge-input dm-hub__input-short tabular"
              min={0}
              value={distanceMiles}
              onChange={(e) => setDistanceMiles(Math.max(0, Number(e.target.value) || 0))}
            />
          </label>
        )}

        <select
          aria-label="Travel pace"
          className="forge-input"
          value={pace}
          onChange={(e) => setPace(e.target.value as TravelPace)}
        >
          <option value="slow">Slow (18 mi/day · Stealth)</option>
          <option value="normal">Normal (24 mi/day)</option>
          <option value="fast">Fast (30 mi/day · -5 Percep.)</option>
        </select>

        <select
          aria-label="Terrain"
          className="forge-input"
          value={terrain}
          onChange={(e) => setTerrain(e.target.value as TerrainType)}
        >
          {TERRAINS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>

        <label className="forge-row gap-1 text-sm">
          Party
          <input
            type="number"
            className="forge-input dm-hub__input-short tabular"
            min={1}
            value={partySize}
            onChange={(e) => setPartySize(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>

        <label className="forge-row gap-1 text-sm clickable">
          <input
            type="checkbox"
            checked={mounted}
            onChange={(e) => setMounted(e.target.checked)}
          />
          Mounted
        </label>
      </div>

      <div className="forge-row wrap gap-3 text-sm tabular" data-testid="travel-calculator-summary">
        <span><strong>{plan.totalMiles}</strong> mi</span>
        <span><strong>{plan.hours}</strong> hrs ({plan.days} days)</span>
        <span><strong>{plan.rationsNeeded}</strong> rations</span>
        <span><strong>{plan.waterGallonsNeeded}</strong> gal water</span>
        <span>Rate: <strong>{plan.effectiveMilesPerDay}</strong> mi/day</span>
        {plan.passivePerceptionPenalty < 0 && (
          <span className="badge badge-warning">Passive Perception {plan.passivePerceptionPenalty}</span>
        )}
        {plan.stealthAvailable && <span className="badge">Stealth allowed</span>}
      </div>

      {plan.weatherNote && <div className="forge-muted text-sm">{plan.weatherNote}</div>}

      <div className="forge-row wrap gap-2">
        {onAdvanceClock && plan.hours > 0 && (
          <button
            type="button"
            className="btn btn-sm"
            data-testid="travel-advance-clock-btn"
            onClick={() => {
              onAdvanceClock(Math.round(plan.hours * 60));
              setClockAdvanced(true);
              clearTimeout(clockTimerRef.current);
              clockTimerRef.current = window.setTimeout(() => setClockAdvanced(false), 1800);
            }}
          >
            {clockAdvanced ? 'Clock advanced!' : `Advance World Clock (+${plan.hours} hrs)`}
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm"
          data-testid="travel-roll-day-btn"
          onClick={() => setDailyCheck(rollDailyTravelChecks(terrain, selectedWeather))}
        >
          Roll Day Check
        </button>
        {onSetWeather && (
          <button
            type="button"
            className="btn btn-sm"
            data-testid="travel-apply-table-btn"
            onClick={handleApplyToTable}
          >
            {appliedToTable ? 'Applied to table!' : 'Apply Day to Table'}
          </button>
        )}
        {dailyCheck && (
          <span
            className={`badge ${dailyCheck.encounterTriggered ? 'badge-warning' : ''}`}
            data-testid="travel-day-check-result"
          >
            {dailyCheck.summary}
          </span>
        )}
      </div>
    </div>
  );
}
