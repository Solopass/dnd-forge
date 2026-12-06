import { useState } from 'react';
import { riderIsOn, spendDice, type ResolvedRider } from '../engine/class-riders';
import type { ActiveBuffState } from '../types/core';

/** Toggle riders (Bless, Rage, Sneak, Hex, pack riders) as pill buttons. */
export function RiderToggleButtons({
  riders,
  activeBuffs,
  activeRiders,
  onToggle,
}: {
  riders: readonly ResolvedRider[];
  activeBuffs: Partial<ActiveBuffState> | undefined;
  activeRiders: Readonly<Record<string, boolean>> | undefined;
  onToggle: (id: string) => void;
}) {
  return (
    <>
      {riders
        .filter((r) => r.mode === 'toggle')
        .map((r) => {
          const on = riderIsOn(r.id, activeBuffs, activeRiders);
          return (
            <button
              key={r.id}
              type="button"
              className={`pill ${on ? 'active' : ''}`}
              title={`${r.sourceName}: ${r.valueText} ${r.attackBonus && !r.damageBonus ? 'to attack rolls' : 'damage'}${r.oncePerTurn ? ' (once per turn, switches off after an attack)' : ''}`}
              onClick={() => onToggle(r.id)}
            >
              {r.label} {r.valueText}
            </button>
          );
        })}
    </>
  );
}

/** Spend riders (Divine Smite): a slot-level picker and one button that spends the slot and rolls the dice. */
export function RiderSpendButtons({
  riders,
  slotsLeft,
  onSpend,
  selectClassName,
  buttonClassName = 'pill',
}: {
  riders: readonly ResolvedRider[];
  /** Spell slots left per level (index = level). */
  slotsLeft: (level: number) => number;
  onSpend: (riderId: string, slotLevel: number) => void;
  selectClassName: string;
  buttonClassName?: string;
}) {
  const [levels, setLevels] = useState<Record<string, number>>({});
  return (
    <>
      {riders
        .filter((r) => r.mode === 'spend' && r.spend)
        .map((r) => {
          const spend = r.spend!;
          const available = [1, 2, 3, 4, 5].filter((lvl) => slotsLeft(lvl) > 0);
          if (available.length === 0) return null;
          const wanted = levels[r.id] ?? 1;
          const chosen = available.includes(wanted) ? wanted : available[0]!;
          const dice = spendDice(spend, chosen);
          return (
            <div key={r.id} className="forge-row gap-1">
              {available.length > 1 && (
                <select
                  aria-label={`${r.sourceName} slot level`}
                  className={selectClassName}
                  value={chosen}
                  onChange={(e) => setLevels((prev) => ({ ...prev, [r.id]: Number.parseInt(e.target.value, 10) }))}
                >
                  {available.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      L{lvl}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className={buttonClassName}
                title={`Spend a Level ${chosen} slot to roll ${dice} ${spend.damageType} ${r.sourceName}`}
                onClick={() => onSpend(r.id, chosen)}
              >
                {r.label} L{chosen} ({dice})
              </button>
            </div>
          );
        })}
    </>
  );
}
