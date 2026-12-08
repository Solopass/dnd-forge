import { spellDcLabel } from '../engine/spell-dc-label';
import { lazy, Suspense, useState } from 'react';
import { ResolvedCharacterSheet, WildShapeForm } from '../types/character';
import { AbilityKey, RecoveryTrigger, SkillKey, STANDARD_CONDITIONS } from '../types/core';
import { SKILL_ABILITY_MAP } from '../engine/rules-math';
import { CONDITION_RULES, resolveConditionRollMode } from '../engine/conditions';
import { WILD_SHAPE_BEAST_FORMS } from '../engine/srd-packs';
import { UiMode } from '../engine/ui-mode';
import type { RollCheckInput } from '../state/store/activities';

const SkillWheel = lazy(() =>
  import('./SkillWheel').then((m) => ({ default: m.SkillWheel }))
);

interface VitalsColumnProps {
  sheet: ResolvedCharacterSheet;
  layoutVariant?: UiMode;
  /** Druids, Wild Shape, or a shape-changing spell (Polymorph, True Polymorph, Shapechange). */
  canWildShape?: boolean;
  onAdjustHp: (delta: number) => void;
  onSetTempHp: (temp: number) => void;
  onSetExhaustion: (level: number) => void;
  onUpdateDeathSaves: (kind: 'successes' | 'failures', count: number) => void;
  onRollDeathSave: () => void;
  onToggleInspiration: () => void;
  onToggleDefense: (kind: 'resistances' | 'immunities' | 'vulnerabilities', damageType: string) => void;
  onEnterWildShape: (form: WildShapeForm) => void;
  onRevertWildShape: () => void;
  onAdjustResource: (poolId: string, delta: number) => void;
  onAddResource: (name: string, max: number, recovery: RecoveryTrigger) => void;
  onSetAcOverride: (val: number | null) => void;
  onRollCheck: (input: RollCheckInput) => void;
  onRollInitiative: () => void;
  onToggleCondition: (cond: string) => void;
  onTakeRest: (type: 'short_rest' | 'long_rest') => void;
  onOpenShortRest?: () => void;
  onSpendHitDie: () => void;
  onUpdateSenses?: (patch: { darkvision?: number; blindsight?: number; tremorsense?: number; truesight?: number }) => void;
  onUpdateSpeeds?: (patch: { walk?: number; fly?: number; swim?: number; climb?: number; burrow?: number }) => void;
}

const ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const ALL_SKILLS = Object.keys(SKILL_ABILITY_MAP) as SkillKey[];

function formatSkillLabel(key: SkillKey): string {
  return key
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function getHpBarClass(current: number, max: number): string {
  if (max <= 0) return 'hp-low';
  const ratio = current / max;
  if (ratio > 0.5) return 'hp-high';
  if (ratio > 0.25) return 'hp-mid';
  return 'hp-low';
}

export function VitalsColumn({
  sheet,
  layoutVariant = 'classic',
  canWildShape,
  onAdjustHp,
  onSetTempHp,
  onSetExhaustion,
  onUpdateDeathSaves,
  onRollDeathSave,
  onToggleInspiration,
  onToggleDefense,
  onEnterWildShape,
  onRevertWildShape,
  onAdjustResource,
  onAddResource,
  onSetAcOverride,
  onRollCheck,
  onRollInitiative,
  onToggleCondition,
  onTakeRest,
  onOpenShortRest,
  onSpendHitDie,
  onUpdateSenses,
  onUpdateSpeeds,
}: VitalsColumnProps) {
  const [inspectAc, setInspectAc] = useState(false);
  const [inspectSenses, setInspectSenses] = useState(false);
  const [acInput, setAcInput] = useState('');
  const [hpDeltaInput, setHpDeltaInput] = useState('');
  const [tempHpInput, setTempHpInput] = useState('');
  const [skillsExpanded, setSkillsExpanded] = useState(true);
  const [skillFilter, setSkillFilter] = useState('');
  const [selectedCondition, setSelectedCondition] = useState<string>('');
  const [showDefenseEditor, setShowDefenseEditor] = useState(false);
  const [showWildShapePicker, setShowWildShapePicker] = useState(false);
  const [selectedBeastId, setSelectedBeastId] = useState(WILD_SHAPE_BEAST_FORMS[0]?.id ?? '');
  const [defenseKind, setDefenseKind] = useState<'resistances' | 'immunities' | 'vulnerabilities'>('resistances');
  const [defenseType, setDefenseType] = useState('fire');
  const [newPoolName, setNewPoolName] = useState('');
  const [newPoolMax, setNewPoolMax] = useState('3');
  const [showHpExtras, setShowHpExtras] = useState(false);
  const [showAddPool, setShowAddPool] = useState(false);
  const [proficientOnly, setProficientOnly] = useState(false);
  const [skillView, setSkillView] = useState<'wheel' | 'list'>('wheel');

  const isUnified = layoutVariant === 'unified';
  const initSign = sheet.initiative.final >= 0 ? '+' : '';
  // in beast form the big readout and the bar follow the beast's hit points (damage lands there first)
  const shownHp = sheet.wildShapeForm ? sheet.wildShapeForm.hp : sheet.hp;
  const hpPct = shownHp.max > 0 ? Math.max(0, Math.min(100, (shownHp.current / shownHp.max) * 100)) : 0;
  const exhaustionCheckPenalty = sheet.ruleset === '2024' ? -2 * sheet.exhaustion : 0;

  const filteredSkills = ALL_SKILLS.filter((sk) => {
    if (!formatSkillLabel(sk).toLowerCase().includes(skillFilter.trim().toLowerCase())) {
      return false;
    }
    if (proficientOnly) {
      return sheet.skills[sk].modifiers.some((m) => m.id.startsWith('skill-prof-'));
    }
    return true;
  });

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
    <aside className={`pane ${isUnified ? 'unified-vitals-pane' : ''}`} aria-label="Character Vitals">
      <div className="card">
        <div className="forge-row-between gap-2 wrap">
          <div>
            <strong>{sheet.name}</strong>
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
                onClick={() => setInspectAc((v) => !v)}
                title="Inspect AC formula or set manual AC override"
              >
                AC {sheet.ac.final}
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
            <button
              type="button"
              className="stat-tile"
              onClick={() => setInspectAc((v) => !v)}
              title="Click to inspect AC math or set override"
            >
              <span className="stat-tile-label">AC</span>
              <span className="stat-tile-val tabular">{sheet.ac.final}</span>
            </button>
            <button
              type="button"
              className="stat-tile"
              onClick={onRollInitiative}
              title="Roll Initiative and join Active Combat"
            >
              <span className="stat-tile-label">INIT</span>
              <span className="stat-tile-val tabular">{initSign}{sheet.initiative.final}</span>
            </button>
            <button
              type="button"
              className="stat-tile"
              onClick={() => setInspectSenses((v) => !v)}
              title="Click to edit Walk/Fly/Swim/Climb/Burrow speeds & Senses"
            >
              <span className="stat-tile-label">SPEED</span>
              <span className="stat-tile-val tabular">{sheet.speed.final}ft</span>
            </button>
            <div className="stat-tile">
              <span className="stat-tile-label">
                {sheet.spellcasting.primaryAbility ? 'SPELL DC' : 'PROF'}
              </span>
              <span className="stat-tile-val tabular">
                {sheet.spellcasting.primaryAbility
                  ? <span title={spellDcLabel(sheet.spellcasting).title || undefined}>{spellDcLabel(sheet.spellcasting).text}</span>
                  : `+${sheet.proficiencyBonus.final}`}
              </span>
            </div>
          </div>
        )}

        {inspectAc && (
          <div className="vitals__div">
            <div className="forge-muted text-sm">
              Formula: {sheet.ac.activeFormulaSource} ({sheet.ac.base})
              {sheet.ac.modifiers.map((m) => ` + ${m.value} (${m.source})`).join('')}
            </div>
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

        <div className="forge-row-between vitals__row-between">
          <span className="tabular">
            HP <strong>{shownHp.current}</strong> / {shownHp.max}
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
            className={`hp-bar-fill ${getHpBarClass(shownHp.current, shownHp.max)}`}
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
                  onClick={() => onUpdateDeathSaves('failures', (sheet.deathSaves.failures + 1) % 4)}
                >
                  +
                </button>
              </span>
            </div>
          </div>
        )}

        {!isUnified && (
          <div className="forge-row vitals__row-2">
            <button
              type="button"
              className="btn flex-1"
              onClick={() => (onOpenShortRest ? onOpenShortRest() : onTakeRest('short_rest'))}
            >
              Short Rest
            </button>
            <button type="button" className="btn flex-1" onClick={onSpendHitDie}>
              Spend Hit Die
            </button>
            <button type="button" className="btn flex-1" onClick={() => onTakeRest('long_rest')}>
              Long Rest
            </button>
          </div>
        )}

        <div className="forge-row vitals__row-2">
          <select
            aria-label="Condition to toggle"
            className="forge-input vitals__input-6"
            value={selectedCondition}
            onChange={(e) => setSelectedCondition(e.target.value)}
          >
            <option value="">Add condition…</option>
            {STANDARD_CONDITIONS.map((cond) => (
              <option key={cond} value={cond}>
                {cond}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={selectedCondition === ''}
            onClick={() => {
              if (selectedCondition) onToggleCondition(selectedCondition);
            }}
          >
            Toggle Cond
          </button>
          <button
            type="button"
            className={`btn ${showDefenseEditor ? 'btn-primary' : ''}`}
            onClick={() => setShowDefenseEditor((v) => !v)}
            title="Edit damage resistances, immunities, and vulnerabilities"
          >
            Defenses
          </button>
          {(canWildShape || sheet.wildShapeForm) && (
            <button
              type="button"
              className={`btn ${sheet.wildShapeForm || showWildShapePicker ? 'btn-primary' : ''}`}
              onClick={() => setShowWildShapePicker((v) => !v)}
              title="Shift into Wild Shape / Polymorph beast form"
            >
              Wild Shape
            </button>
          )}
        </div>

        {sheet.wildShapeForm && (
          <div className="wild-shape-banner">
            <div className="forge-row-between">
              <strong className="tabular">
                Wild Shape: {sheet.wildShapeForm.name} • {sheet.wildShapeForm.hp.current}/{sheet.wildShapeForm.hp.max} HP
              </strong>
              <button type="button" className="btn btn-danger" onClick={onRevertWildShape}>
                Revert Form
              </button>
            </div>
            <div className="forge-muted text-sm">
              AC {sheet.wildShapeForm.ac} • Speed {sheet.wildShapeForm.speed} ft • Damage hits beast HP first
            </div>
          </div>
        )}

        {showWildShapePicker && (
          <div className="forge-row mt-2 wrap">
            <select
              aria-label="Wild Shape beast form"
              className="forge-input vitals__input-7"
              value={selectedBeastId}
              onChange={(e) => setSelectedBeastId(e.target.value)}
            >
              {WILD_SHAPE_BEAST_FORMS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} (AC {b.ac}, HP {b.hp.max}, {b.speed}ft)
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const chosen = WILD_SHAPE_BEAST_FORMS.find((b) => b.id === selectedBeastId);
                if (chosen) {
                  onEnterWildShape(chosen);
                  setShowWildShapePicker(false);
                }
              }}
            >
              Shift
            </button>
          </div>
        )}

        {(sheet.defenses.resistances.length > 0 ||
          sheet.defenses.immunities.length > 0 ||
          sheet.defenses.vulnerabilities.length > 0) && (
          <div className="pill-row mt-2">
            {sheet.defenses.resistances.map((d) => (
              <button
                key={`res-${d}`}
                type="button"
                className="pill def-res"
                onClick={() => onToggleDefense('resistances', d)}
                title="Resistance (click to remove)"
              >
                Res: {d} ×
              </button>
            ))}
            {sheet.defenses.immunities.map((d) => (
              <button
                key={`imm-${d}`}
                type="button"
                className="pill def-imm"
                onClick={() => onToggleDefense('immunities', d)}
                title="Immunity (click to remove)"
              >
                Imm: {d} ×
              </button>
            ))}
            {sheet.defenses.vulnerabilities.map((d) => (
              <button
                key={`vuln-${d}`}
                type="button"
                className="pill def-vuln"
                onClick={() => onToggleDefense('vulnerabilities', d)}
                title="Vulnerability (click to remove)"
              >
                Vuln: {d} ×
              </button>
            ))}
          </div>
        )}

        {showDefenseEditor && (
          <div className="forge-row mt-2 wrap">
            <select
              aria-label="Defense category"
              className="forge-input vitals__input-8"
              value={defenseKind}
              onChange={(e) => setDefenseKind(e.target.value as 'resistances' | 'immunities' | 'vulnerabilities')}
            >
              <option value="resistances">Resistance</option>
              <option value="immunities">Immunity</option>
              <option value="vulnerabilities">Vulnerability</option>
            </select>
            <select
              aria-label="Damage type"
              className="forge-input vitals__input-7"
              value={defenseType}
              onChange={(e) => setDefenseType(e.target.value)}
            >
              {['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'].map(
                (dt) => (
                  <option key={dt} value={dt}>
                    {dt}
                  </option>
                )
              )}
            </select>
            <button
              type="button"
              className="btn"
              onClick={() => onToggleDefense(defenseKind, defenseType)}
            >
              +Toggle
            </button>
          </div>
        )}

        {sheet.conditions.length > 0 && (
          <div className="pill-row mt-2">
            {sheet.conditions.map((cond) => (
              <button
                key={cond}
                type="button"
                className="pill active"
                onClick={() => onToggleCondition(cond)}
                title={CONDITION_RULES[cond] ?? 'Click to remove condition'}
              >
                {cond} ×
              </button>
            ))}
          </div>
        )}

        {sheet.conditionWarnings.length > 0 && (
          <div className="cond-warning-box" role="status">
            {sheet.conditionWarnings.map((warn, i) => (
              <div key={i}>{warn}</div>
            ))}
          </div>
        )}

        {(() => {
          const checkMode = resolveConditionRollMode(sheet.conditions, 'check');
          const atkMode = resolveConditionRollMode(sheet.conditions, 'attack');
          const reasons = Array.from(new Set([...atkMode.reasons, ...checkMode.reasons]));
          if (reasons.length === 0) return null;
          return (
            <div className="forge-row-between mt-2">
              <span className="forge-muted text-xs">Auto Roll Effect</span>
              <span className="badge vitals__badge">
                {reasons[0]}
              </span>
            </div>
          );
        })()}
      </div>

      {layoutVariant !== 'classic' && (
        <div className="card">
          <div className="card-header">
            <div className="forge-section-label">ABILITIES &amp; SAVING THROWS</div>
            <span className="badge">★ Proficient</span>
          </div>
          <div className="ability-matrix" role="table" aria-label="Abilities and saving throws">
            <div className="ability-matrix-head" role="row">
              <span role="columnheader">ABILITY</span>
              <span role="columnheader">SCR</span>
              <span role="columnheader">CHECK</span>
              <span role="columnheader">SAVE</span>
            </div>
            {ABILITIES.map((key) => {
              const ab = sheet.abilities[key];
              const checkMod = ab.modifier + exhaustionCheckPenalty;
              const modSign = checkMod >= 0 ? '+' : '';
              const saveSign = ab.save.final >= 0 ? '+' : '';
              const isSaveProf = ab.save.modifiers.some((m) => m.id.startsWith('save-prof-'));
              const fullName = key.toUpperCase();
              return (
                <div key={key} className="ability-matrix-row" role="row">
                  <strong role="rowheader" className="vitals__strong">
                    {fullName}
                  </strong>
                  <span role="cell" className="badge tabular vitals__badge-2">
                    {ab.score.final}
                  </span>
                  <button
                    type="button"
                    role="cell"
                    className="btn tabular"
                    onClick={() =>
                      onRollCheck({
                        label: `${fullName} Check`,
                        modifier: checkMod,
                        kind: 'ability',
                        ability: key,
                      })
                    }
                    aria-label={`Roll ${fullName} check, ${modSign}${checkMod}`}
                  >
                    {modSign}{checkMod}
                  </button>
                  <button
                    type="button"
                    role="cell"
                    className={`btn tabular ${isSaveProf ? 'btn-primary' : ''}`}
                    onClick={() =>
                      onRollCheck({
                        label: `${fullName} Save`,
                        modifier: ab.save.final,
                        kind: 'save',
                        ability: key,
                      })
                    }
                    aria-label={`Roll ${fullName} saving throw${isSaveProf ? ', proficient' : ''}, ${saveSign}${ab.save.final}`}
                  >
                    {isSaveProf ? '★ ' : ''}
                    {saveSign}{ab.save.final}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header">
          <div className="forge-section-label">RESOURCE POOLS</div>
          {isUnified && (
            <button
              type="button"
              className={`pill ${showAddPool ? 'active' : ''}`}
              aria-expanded={showAddPool}
              onClick={() => setShowAddPool((v) => !v)}
            >
              {showAddPool ? 'Close' : '+ Pool'}
            </button>
          )}
        </div>
        {isUnified ? (
          (() => {
            const spellSlots = sheet.resources.filter(
              (p) => /^spell_slot_\d+$/.test(p.id) || p.id === 'pact_slot' || p.id === 'pact_magic' || p.id === 'auto_class_pact_magic'
            );
            const otherPools = sheet.resources.filter(
              (p) => !/^spell_slot_\d+$/.test(p.id) && p.id !== 'pact_slot' && p.id !== 'pact_magic' && p.id !== 'auto_class_pact_magic'
            );
            return (
              <div className="forge-stack gap-2">
                {spellSlots.length > 0 && (
                  <div className="resource-slot-grid" role="group" aria-label="Spell slots">
                    {spellSlots.map((pool) => {
                      const shortLbl =
                        pool.id === 'pact_slot' || pool.id === 'pact_magic' || pool.id === 'auto_class_pact_magic'
                          ? 'Pact'
                          : `L${pool.id.replace('spell_slot_', '')}`;
                      return (
                        <div key={pool.id} className="resource-slot-chip">
                          <span className="muted-label tabular vitals__muted-label">
                            {shortLbl}
                          </span>
                          <div className="pip-row vitals__pip-row">
                            {Array.from({ length: Math.min(pool.max, 9) }, (_, idx) => {
                              const filled = idx < pool.current;
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  className={`pip ${filled ? 'filled' : ''}`}
                                  aria-pressed={filled}
                                  aria-label={`${pool.name} slot ${idx + 1} of ${pool.max} (${filled ? 'available' : 'spent'})`}
                                  onClick={() => onAdjustResource(pool.id, filled ? -1 : 1)}
                                />
                              );
                            })}
                          </div>
                          <span className="tabular forge-muted text-xs">
                            {pool.current}/{pool.max}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {otherPools.map((pool) => (
                  <div key={pool.id} className="resource-inline-row">
                    <span className="resource-inline-name" title={pool.name}>
                      {pool.name}
                    </span>
                    {pool.max > 0 && pool.max <= 6 && (
                      <div className="pip-row vitals__pip-row-2">
                        {Array.from({ length: pool.max }, (_, idx) => {
                          const filled = idx < pool.current;
                          return (
                            <button
                              key={idx}
                              type="button"
                              className={`pip ${filled ? 'filled' : ''}`}
                              aria-pressed={filled}
                              aria-label={`${pool.name} use ${idx + 1} of ${pool.max} (${filled ? 'available' : 'spent'})`}
                              onClick={() => onAdjustResource(pool.id, filled ? -1 : 1)}
                            />
                          );
                        })}
                      </div>
                    )}
                    <div className="forge-row vitals__pip-row-2">
                      <button
                        type="button"
                        className="btn"
                        aria-label={`Spend ${pool.name}`}
                        onClick={() => onAdjustResource(pool.id, -1)}
                      >
                        -
                      </button>
                      <span className="tabular vitals__tabular-2">
                        {pool.current}/{pool.max}
                      </span>
                      <button
                        type="button"
                        className="btn"
                        aria-label={`Restore ${pool.name}`}
                        onClick={() => onAdjustResource(pool.id, 1)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()
        ) : (
          sheet.resources.map((pool) => (
            <div key={pool.id} className="forge-list-row vitals__list-row">
              <div className="forge-row-between">
                <span>{pool.name}</span>
                <div className="forge-row">
                  <button type="button" className="btn btn-icon" aria-label={`Spend ${pool.name}`} onClick={() => onAdjustResource(pool.id, -1)}>-</button>
                  <span className="tabular vitals__tabular-3">
                    {pool.current}/{pool.max}
                  </span>
                  <button type="button" className="btn btn-icon" aria-label={`Restore ${pool.name}`} onClick={() => onAdjustResource(pool.id, 1)}>+</button>
                </div>
              </div>
              {pool.max > 0 && pool.max <= 10 && (
                <div className="pip-row">
                  {Array.from({ length: pool.max }, (_, idx) => {
                    const filled = idx < pool.current;
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`pip ${filled ? 'filled' : ''}`}
                        aria-pressed={filled}
                        aria-label={`${pool.name} ${idx + 1} of ${pool.max} (${filled ? 'available' : 'spent'})`}
                        onClick={() => onAdjustResource(pool.id, filled ? -1 : 1)}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          ))
        )}
        {(!isUnified || showAddPool) && (
          <div className="forge-row mt-2">
            <input
              aria-label="Custom resource pool name"
              type="text"
              placeholder="Custom Pool (e.g. Luck)"
              value={newPoolName}
              onChange={(e) => setNewPoolName(e.target.value)}
              className="forge-input vitals__input-6"
            />
            <input
              aria-label="Custom resource pool max"
              type="number"
              value={newPoolMax}
              onChange={(e) => setNewPoolMax(e.target.value)}
              className="forge-input tabular vitals__input-9"
            />
            <button
              type="button"
              className="btn"
              aria-label="Add custom resource pool"
              onClick={() => {
                if (!newPoolName.trim()) return;
                onAddResource(newPoolName, Number.parseInt(newPoolMax, 10) || 1, 'short_rest');
                setNewPoolName('');
                setShowAddPool(false);
              }}
            >
              +
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <div className="forge-row-between vitals__row-between-3">
          <span className="forge-label tabular">
            PASSIVE: PERC {sheet.passivePerception} • INV {sheet.passiveInvestigation} • INS {sheet.passiveInsight}
          </span>
          <div className="forge-row gap-1">
            {isUnified && (
              <div className="pill-row" role="group" aria-label="Skills display mode">
                <button
                  type="button"
                  className={`pill ${skillView === 'wheel' ? 'active' : ''}`}
                  onClick={() => setSkillView('wheel')}
                >
                  Wheel
                </button>
                <button
                  type="button"
                  className={`pill ${skillView === 'list' ? 'active' : ''}`}
                  onClick={() => setSkillView('list')}
                >
                  List
                </button>
              </div>
            )}
            <button type="button" className="btn" onClick={() => setSkillsExpanded((v) => !v)}>
              {skillsExpanded ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>
        {skillsExpanded && isUnified && skillView === 'wheel' && (
          <Suspense fallback={null}>
            <SkillWheel
              sheet={sheet}
              exhaustionCheckPenalty={exhaustionCheckPenalty}
              onRollCheck={onRollCheck}
            />
          </Suspense>
        )}
        {skillsExpanded && (!isUnified || skillView === 'list') && (
          <>
            <div className="forge-row vitals__row-3">
              <input
                aria-label="Filter skills"
                type="text"
                placeholder="Filter skills..."
                value={skillFilter}
                onChange={(e) => setSkillFilter(e.target.value)}
                className="forge-input vitals__input-6"
              />
              <button
                type="button"
                className={`pill forge-nowrap ${proficientOnly ? 'active' : ''}`}
                aria-pressed={proficientOnly}
                onClick={() => setProficientOnly((v) => !v)}
                title="Show only proficient or expertise skills"
              >
                Prof Only
              </button>
            </div>
            {filteredSkills.map((skillKey) => {
              const stat = sheet.skills[skillKey];
              const sign = stat.final >= 0 ? '+' : '';
              const profMod = stat.modifiers.find((m) => m.id.startsWith('skill-prof-'));
              const badge =
                profMod?.source === 'Expertise'
                  ? '★★ '
                  : profMod?.source === 'Proficiency'
                  ? '● '
                  : profMod?.source === 'Half-Proficiency'
                  ? '◐ '
                  : '○ ';
              return (
                <div
                  key={skillKey}
                  className="forge-list-row vitals__list-row-2"
                >
                  <span style={{ color: profMod ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                    {badge}
                    {formatSkillLabel(skillKey)}
                  </span>
                  <button
                    type="button"
                    className="btn tabular"
                    onClick={() =>
                      onRollCheck({
                        label: formatSkillLabel(skillKey),
                        modifier: stat.final,
                        kind: 'skill',
                        skill: skillKey,
                        ability: SKILL_ABILITY_MAP[skillKey],
                      })
                    }
                  >
                    {sign}{stat.final}
                  </button>
                </div>
              );
            })}
          </>
        )}
      </div>
    </aside>
  );
}
