import { breakdownText } from '../../engine/stat-breakdown';
import { BreakdownList, BreakdownTrigger } from './StatBreakdown';
import { useState } from 'react';
import { spellDcBreakdowns, spellDcLabel } from '../../engine/spell-dc-label';
import type { ResolvedCharacterSheet } from '../../types/character';
import type { SheetVariant } from './types';
import { useContextMenu } from '../ContextMenuProvider';
import type { ContextMenuItem } from '../ContextMenu';

export interface HpBlockProps {
  sheet: ResolvedCharacterSheet;
  layoutVariant?: SheetVariant;
  onAdjustHp: (delta: number) => void;
  onSetTempHp: (temp: number) => void;
  onSetExhaustion: (level: number) => void;
  onUpdateDeathSaves: (kind: 'successes' | 'failures', count: number) => void;
  onRollDeathSave: () => void;
  onToggleInspiration: () => void;
  onSetAcOverride: (val: number | null) => void;
  onRollInitiative: () => void;
  onSpendHitDie: () => void;
  onUpdateSenses?: (patch: { darkvision?: number; blindsight?: number; tremorsense?: number; truesight?: number }) => void;
  /** Spell effects that change AC (Shield of Faith...), shown under the stat tiles in the Modular widget. */
  acEffectNotes?: string[];
  /** The Classic top strip shows the name and AC: leave them out here (the AC button stays, as the way into the AC override). */
  identityInStrip?: boolean;
  onUpdateSpeeds?: (patch: { walk?: number; fly?: number; swim?: number; climb?: number; burrow?: number }) => void;
}

function getHpBarClass(current: number, max: number): string {
  if (max <= 0) return 'hp-low';
  const ratio = current / max;
  if (ratio > 0.5) return 'hp-high';
  if (ratio > 0.25) return 'hp-mid';
  return 'hp-low';
}

/** Name, AC / Init / Speed, senses, HP bar with damage and healing, temp HP and death saves. Content only: the parent draws the card. */
export function HpBlock({
  sheet,
  layoutVariant = 'classic',
  onAdjustHp,
  onSetTempHp,
  onSetExhaustion,
  onUpdateDeathSaves,
  onRollDeathSave,
  onToggleInspiration,
  onSetAcOverride,
  onRollInitiative,
  onSpendHitDie,
  onUpdateSenses,
  onUpdateSpeeds,
  acEffectNotes,
  identityInStrip = false,
}: HpBlockProps) {
  const contextMenu = useContextMenu();
  const [inspectAc, setInspectAc] = useState(false);
  const [inspectSenses, setInspectSenses] = useState(false);
  const [acInput, setAcInput] = useState('');
  const [hpDeltaInput, setHpDeltaInput] = useState('');
  const [tempHpInput, setTempHpInput] = useState('');
  const [showHpExtras, setShowHpExtras] = useState(false);

  const isUnified = layoutVariant === 'unified';
  const initSign = sheet.initiative.final >= 0 ? '+' : '';
  // in beast form the big readout and the bar follow the beast's hit points (damage lands there first)
  const shownHp = sheet.wildShapeForm ? sheet.wildShapeForm.hp : sheet.hp;
  const effectiveMax = sheet.wildShapeForm ? shownHp.max : Math.max(0, shownHp.max - (sheet.hp.maxPenalty ?? 0));
  const hpPct = effectiveMax > 0 ? Math.max(0, Math.min(100, (shownHp.current / effectiveMax) * 100)) : 0;

  const applyCustomHp = (sign: 1 | -1, multiplier = 1) => {
    const rawAmount = Math.abs(Number.parseInt(hpDeltaInput, 10));
    if (!Number.isNaN(rawAmount) && rawAmount > 0) {
      const scaled = multiplier === 1 ? rawAmount : Math.floor(rawAmount * multiplier);
      if (scaled > 0) {
        onAdjustHp(sign * scaled);
      }
      setHpDeltaInput('');
    }
  };

  return (
    <>
    <div className="forge-row-between gap-2 wrap">
      <div>
        {!identityInStrip && <strong>{sheet.name}</strong>}
        <div className="forge-muted text-sm">
          Lvl {sheet.totalLevel} • {sheet.ruleset.toUpperCase()} • Prof +{sheet.proficiencyBonus.final}
          {sheet.critThreshold < 20 ? ` • Crit ${sheet.critThreshold}–20` : ''}
        </div>
      </div>
      <div className="forge-row gap-1">
        {layoutVariant === 'classic' && (
          <button
            type="button"
            className={`pill forge-nowrap ${inspectAc ? 'active' : ''}`}
            aria-expanded={inspectAc}
            onClick={() => setInspectAc((v) => !v)}
            title="Inspect AC formula or set manual AC override"
          >
            {identityInStrip ? 'AC override' : `AC ${sheet.ac.final}`}
          </button>
        )}
        <button
          type="button"
          className={`pill forge-nowrap ${sheet.inspiration ? 'active' : ''}`}
          aria-pressed={sheet.inspiration}
          onClick={onToggleInspiration}
          title="Toggle Heroic Inspiration"
        >
          {sheet.inspiration ? '★ Insp' : '☆ Insp'}
        </button>
        <span className="forge-muted text-sm">Exh</span>
        <button
          type="button"
          className="btn"
          aria-label="Decrease exhaustion"
          onClick={() => onSetExhaustion(sheet.exhaustion - 1)}
        >
          -
        </button>
        <span className="tabular vitals__tabular">
          {sheet.exhaustion}
        </span>
        <button
          type="button"
          className="btn"
          aria-label="Increase exhaustion"
          onClick={() => onSetExhaustion(sheet.exhaustion + 1)}
        >
          +
        </button>
      </div>
    </div>

    {layoutVariant !== 'classic' && (
      <div className="stat-strip">
        <BreakdownTrigger breakdown={sheet.breakdowns.ac} pin={false}>
          <button
            type="button"
            className="stat-tile"
            aria-expanded={inspectAc}
            onClick={() => setInspectAc((v) => !v)}
            aria-label={`AC ${sheet.ac.final}${sheet.breakdowns.ac ? `. ${breakdownText(sheet.breakdowns.ac)}` : ''}. Click to inspect AC math or set override`}
          >
            <span className="stat-tile-label">AC</span>
            <span className="stat-tile-val tabular">{sheet.ac.final}</span>
          </button>
        </BreakdownTrigger>
        <BreakdownTrigger breakdown={sheet.breakdowns.initiative} pin={false}>
          <button
            type="button"
            className="stat-tile"
            onClick={onRollInitiative}
            title="Roll Initiative and join Active Combat"
          >
            <span className="stat-tile-label">INIT</span>
            <span className="stat-tile-val tabular">{initSign}{sheet.initiative.final}</span>
          </button>
        </BreakdownTrigger>
        <BreakdownTrigger breakdown={sheet.breakdowns.speed} pin={false}>
          <button
            type="button"
            className="stat-tile"
            onClick={() => setInspectSenses((v) => !v)}
            title="Click to edit Walk/Fly/Swim/Climb/Burrow speeds & Senses"
          >
            <span className="stat-tile-label">SPEED</span>
            <span className="stat-tile-val tabular">{sheet.speed.final}ft</span>
          </button>
        </BreakdownTrigger>
        <BreakdownTrigger
          as="div"
          className="stat-tile"
          breakdown={sheet.spellcasting.primaryAbility ? spellDcBreakdowns(sheet) : sheet.breakdowns.prof}
        >
          <span className="stat-tile-label">
            {sheet.spellcasting.primaryAbility ? 'SPELL DC' : 'PROF'}
          </span>
          <span className="stat-tile-val tabular">
            {sheet.spellcasting.primaryAbility
              ? <span title={spellDcLabel(sheet.spellcasting).title || undefined}>{spellDcLabel(sheet.spellcasting).text}</span>
              : `+${sheet.proficiencyBonus.final}`}
          </span>
        </BreakdownTrigger>
      </div>
    )}

    {layoutVariant === 'modular' && acEffectNotes && acEffectNotes.length > 0 && (
      <div className="pill-row mt-2">
        {acEffectNotes.map((n) => (
          <span key={n} className="ac-effect-note" data-ac-effect={n}>{n}</span>
        ))}
      </div>
    )}

    {inspectAc && (
      <div className="vitals__div">
        {sheet.breakdowns.ac ? (
          <BreakdownList breakdown={sheet.breakdowns.ac} />
        ) : (
          <div className="forge-muted text-sm">
            Formula: {sheet.ac.activeFormulaSource} ({sheet.ac.base})
            {sheet.ac.modifiers.map((m) => ` + ${m.value} (${m.source})`).join('')}
          </div>
        )}
        <div className="forge-row mt-2">
          <input
            aria-label="Override AC"
            type="number"
            placeholder="Override AC"
            value={acInput}
            onChange={(e) => setAcInput(e.target.value)}
            className="forge-input tabular vitals__input"
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              const parsed = Number.parseInt(acInput, 10);
              onSetAcOverride(Number.isNaN(parsed) ? null : parsed);
            }}
          >
            Set
          </button>
          <button type="button" className="btn" onClick={() => onSetAcOverride(null)}>
            Reset
          </button>
        </div>
      </div>
    )}

    {(sheet.speeds.fly > 0 ||
      sheet.speeds.swim > 0 ||
      sheet.speeds.climb > 0 ||
      sheet.speeds.burrow > 0 ||
      sheet.senses.darkvision > 0 ||
      sheet.senses.blindsight > 0 ||
      sheet.senses.tremorsense > 0 ||
      sheet.senses.truesight > 0 ||
      onUpdateSenses ||
      onUpdateSpeeds) && (
      <div className="pill-row mt-2">
        {sheet.speeds.fly > 0 && <span className="badge tabular">Fly {sheet.speeds.fly}ft</span>}
        {sheet.speeds.swim > 0 && <span className="badge tabular">Swim {sheet.speeds.swim}ft</span>}
        {sheet.speeds.climb > 0 && <span className="badge tabular">Climb {sheet.speeds.climb}ft</span>}
        {sheet.speeds.burrow > 0 && <span className="badge tabular">Burrow {sheet.speeds.burrow}ft</span>}
        {sheet.senses.darkvision > 0 && <span className="badge tabular">Darkvision {sheet.senses.darkvision}ft</span>}
        {sheet.senses.blindsight > 0 && <span className="badge tabular">Blindsight {sheet.senses.blindsight}ft</span>}
        {sheet.senses.tremorsense > 0 && <span className="badge tabular">Tremorsense {sheet.senses.tremorsense}ft</span>}
        {sheet.senses.truesight > 0 && <span className="badge tabular">Truesight {sheet.senses.truesight}ft</span>}
        {(onUpdateSenses || onUpdateSpeeds) && (
          <button
            type="button"
            className="pill"
            aria-expanded={inspectSenses}
            onClick={() => setInspectSenses((v) => !v)}
            title="Edit Senses & Movement Speeds"
          >
            {inspectSenses ? 'Hide Senses/Speeds' : '+ Senses/Speeds'}
          </button>
        )}
      </div>
    )}

    {inspectSenses && (onUpdateSenses || onUpdateSpeeds) && (
      <div className="vitals__div">
        <div className="forge-stack gap-2">
          {onUpdateSpeeds && (
            <div className="forge-row wrap gap-2">
              {(['walk', 'fly', 'swim', 'climb', 'burrow'] as const).map((k) => (
                <label key={k} className="forge-row gap-1 text-sm">
                  <span className="forge-muted vitals__muted">{k}</span>
                  <input
                    type="number"
                    min={0}
                    step={5}
                    className="forge-input tabular vitals__input-2"
                    value={k === 'walk' ? sheet.speeds.walk : sheet.speeds[k]}
                    onChange={(e) =>
                      onUpdateSpeeds({ [k]: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                    }
                  />
                </label>
              ))}
            </div>
          )}
          {onUpdateSenses && (
            <div className="forge-row wrap gap-2">
              {(['darkvision', 'blindsight', 'tremorsense', 'truesight'] as const).map((k) => (
                <label key={k} className="forge-row gap-1 text-sm">
                  <span className="forge-muted vitals__muted">{k}</span>
                  <input
                    type="number"
                    min={0}
                    step={5}
                    className="forge-input tabular vitals__input-2"
                    value={sheet.senses[k]}
                    onChange={(e) =>
                      onUpdateSenses({ [k]: Math.max(0, Number.parseInt(e.target.value, 10) || 0) })
                    }
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
    )}

    <div
      className="forge-row-between vitals__row-between"
      onContextMenu={(e) => {
        const items: ContextMenuItem[] = [
          { key: 'g-hp', group: `HP ${shownHp.current}/${effectiveMax}` },
          {
            key: 'hp-quick',
            label: 'Quick HP',
            pills: [
              { key: 'hp-m10', label: '−10', onSelect: () => onAdjustHp(-10) },
              { key: 'hp-m5', label: '−5', onSelect: () => onAdjustHp(-5) },
              { key: 'hp-m1', label: '−1', onSelect: () => onAdjustHp(-1) },
              { key: 'hp-p1', label: '+1', onSelect: () => onAdjustHp(1) },
              { key: 'hp-p5', label: '+5', onSelect: () => onAdjustHp(5) },
              { key: 'hp-p10', label: '+10', onSelect: () => onAdjustHp(10) },
            ],
          },
        ];
        if (shownHp.current < effectiveMax) {
          items.push({
            key: 'full-heal',
            label: `Full heal (+${effectiveMax - shownHp.current})`,
            onSelect: () => onAdjustHp(effectiveMax - shownHp.current),
          });
        }
        if (sheet.hp.temp > 0) {
          items.push({
            key: 'clear-temp',
            label: 'Clear temp HP',
            onSelect: () => onSetTempHp(0),
          });
        }
        items.push({
          key: 'roll-init',
          label: `Roll initiative (${initSign}${sheet.initiative.final})`,
          onSelect: onRollInitiative,
        });
        items.push({
          key: 'toggle-insp',
          label: sheet.inspiration ? 'Spend Heroic Inspiration' : 'Grant Heroic Inspiration',
          onSelect: onToggleInspiration,
        });
        if (sheet.hp.current === 0) {
          items.push({
            key: 'death-save',
            label: 'Roll death save',
            onSelect: onRollDeathSave,
          });
        }
        contextMenu.openFromEvent(e, 'HP actions', items);
      }}
    >
      <span className="tabular">
        HP <strong>{shownHp.current}</strong> /{' '}
        {sheet.wildShapeForm ? shownHp.max : (
          <BreakdownTrigger as="span" inline className="bd-pin-text" breakdown={sheet.breakdowns['hp.max']}>
            {effectiveMax}
          </BreakdownTrigger>
        )}
        {!sheet.wildShapeForm && (sheet.hp.maxPenalty ?? 0) > 0 && (
          <span className="forge-muted text-sm" title={`Maximum HP reduced from ${shownHp.max} by ${sheet.hp.maxPenalty} (clears on Long Rest)`}>
            {' '}({shownHp.max} − {sheet.hp.maxPenalty})
          </span>
        )}
        {sheet.hp.temp > 0 ? ` (+${sheet.hp.temp} tmp)` : ''}
        {sheet.wildShapeForm && (
          <span className="forge-muted text-sm" data-own-hp>
            {' '}
            {sheet.wildShapeForm.name} form • your own HP {sheet.hp.current}/{sheet.hp.max}
          </span>
        )}
      </span>
      <div className="forge-row gap-1">
        <button type="button" className="btn" aria-label="Damage 5 HP" onClick={() => onAdjustHp(-5)}>-5</button>
        <button type="button" className="btn" aria-label="Damage 1 HP" onClick={() => onAdjustHp(-1)}>-1</button>
        <button type="button" className="btn" aria-label="Heal 1 HP" onClick={() => onAdjustHp(1)}>+1</button>
        <button type="button" className="btn" aria-label="Heal 5 HP" onClick={() => onAdjustHp(5)}>+5</button>
        {isUnified && (
          <button
            type="button"
            className={`pill ${showHpExtras ? 'active' : ''}`}
            aria-expanded={showHpExtras}
            onClick={() => setShowHpExtras((v) => !v)}
            title="Exact HP, Temp HP, Resistance/Vulnerability & Hit Die"
          >
            ±
          </button>
        )}
      </div>
    </div>

    <div className="hp-bar-track" aria-hidden="true">
      <div
        className={`hp-bar-fill ${getHpBarClass(shownHp.current, effectiveMax)}`}
        style={{ width: `${hpPct}%` }}
      />
    </div>

    {!isUnified && (
      <div className="forge-row vitals__row">
        <input
          aria-label="Exact damage or healing amount"
          type="number"
          min={1}
          placeholder="Amt"
          value={hpDeltaInput}
          onChange={(e) => setHpDeltaInput(e.target.value)}
          className="forge-input tabular vitals__input-3"
        />
        <button type="button" className="btn btn-danger" onClick={() => applyCustomHp(-1)}>
          Dmg
        </button>
        <button type="button" className="btn btn-primary" onClick={() => applyCustomHp(1)}>
          Heal
        </button>
        <button
          type="button"
          className={`pill ${showHpExtras ? 'active' : ''}`}
          aria-expanded={showHpExtras}
          onClick={() => setShowHpExtras((v) => !v)}
          title="Half/Double damage and Temp HP"
        >
          Temp / ½×2
        </button>
      </div>
    )}

    {showHpExtras && (
      <div className="forge-row mt-2 wrap">
        {isUnified && (
          <>
            <input
              aria-label="Exact damage or healing amount"
              type="number"
              min={1}
              placeholder="Amt"
              value={hpDeltaInput}
              onChange={(e) => setHpDeltaInput(e.target.value)}
              className="forge-input tabular vitals__input-4"
            />
            <button type="button" className="btn btn-danger" onClick={() => applyCustomHp(-1)}>
              Dmg
            </button>
            <button type="button" className="btn btn-primary" onClick={() => applyCustomHp(1)}>
              Heal
            </button>
          </>
        )}
        <button
          type="button"
          className="btn"
          title="Apply half damage (Resistance)"
          onClick={() => applyCustomHp(-1, 0.5)}
        >
          ÷2 Res
        </button>
        <button
          type="button"
          className="btn"
          title="Apply double damage (Vulnerability)"
          onClick={() => applyCustomHp(-1, 2)}
        >
          ×2 Vuln
        </button>
        <input
          aria-label="Temporary HP"
          type="number"
          placeholder="Temp"
          value={tempHpInput}
          onChange={(e) => setTempHpInput(e.target.value)}
          className="forge-input tabular vitals__input-5"
        />
        <button
          type="button"
          className="btn"
          onClick={() => {
            const val = Number.parseInt(tempHpInput, 10);
            if (!Number.isNaN(val)) onSetTempHp(val);
            setTempHpInput('');
          }}
        >
          Set Temp
        </button>
        {isUnified && (
          <button type="button" className="btn" onClick={onSpendHitDie}>
            Hit Die
          </button>
        )}
      </div>
    )}

    {sheet.hp.current === 0 && (
      <div className="vitals__div-2">
        <div className="forge-row-between vitals__row-between-2">
          <span className="vitals__span">
            DEATH SAVING THROWS
          </span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onRollDeathSave}
            disabled={sheet.deathSaves.failures >= 3 || sheet.deathSaves.successes >= 3}
          >
            Roll Death Save
          </button>
        </div>
        {(sheet.deathSaves.failures >= 3 || sheet.deathSaves.successes >= 3) && (
          <div className="text-md" role="status" data-death-state>
            {sheet.deathSaves.failures >= 3 ? 'Dead (3 failed death saves).' : 'Stable: unconscious at 0 HP, no more death saves.'}
          </div>
        )}
        <div className="forge-row-between text-md">
          <span>
            Succ: {sheet.deathSaves.successes}/3{' '}
            <button
              type="button"
              className="btn"
              aria-label="Add death save success"
              onClick={() => onUpdateDeathSaves('successes', (sheet.deathSaves.successes + 1) % 4)}
            >
              +
            </button>
          </span>
          <span>
            Fail: {sheet.deathSaves.failures}/3{' '}
            <button
              type="button"
              className="btn"
              aria-label="Add death save failure"
              onClick={() => onUpdateDeathSaves('failures', (sheet.deathSaves.failures + 1) % 4)}
            >
              +
            </button>
          </span>
        </div>
      </div>
    )}
    </>
  );
}
