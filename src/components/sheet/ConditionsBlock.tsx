import { useState } from 'react';
import { CONDITION_RULES, resolveConditionRollMode } from '../../engine/conditions';
import { WILD_SHAPE_BEAST_FORMS } from '../../engine/srd-packs';
import type { ResolvedCharacterSheet, WildShapeForm } from '../../types/character';
import { STANDARD_CONDITIONS } from '../../types/core';
import { useContextMenu } from '../ContextMenuProvider';
import type { ContextMenuItem } from '../ContextMenu';

export interface ConditionsBlockProps {
  sheet: ResolvedCharacterSheet;
  /** Druids, Wild Shape, or a shape-changing spell (Polymorph, True Polymorph, Shapechange). */
  canWildShape?: boolean;
  onToggleCondition: (cond: string) => void;
  onToggleDefense: (kind: 'resistances' | 'immunities' | 'vulnerabilities', damageType: string) => void;
  onEnterWildShape: (form: WildShapeForm) => void;
  onRevertWildShape: () => void;
}

/** Condition picker, Defenses, Wild Shape, active condition pills and the auto roll note. Content only. */
export function ConditionsBlock({
  sheet,
  canWildShape,
  onToggleCondition,
  onToggleDefense,
  onEnterWildShape,
  onRevertWildShape,
}: ConditionsBlockProps) {
  const contextMenu = useContextMenu();
  const [selectedCondition, setSelectedCondition] = useState<string>('');
  const [showDefenseEditor, setShowDefenseEditor] = useState(false);
  const [showWildShapePicker, setShowWildShapePicker] = useState(false);
  const [selectedBeastId, setSelectedBeastId] = useState(WILD_SHAPE_BEAST_FORMS[0]?.id ?? '');
  const [defenseKind, setDefenseKind] = useState<'resistances' | 'immunities' | 'vulnerabilities'>('resistances');
  const [defenseType, setDefenseType] = useState('fire');

  return (
    <>
    <div
      className="vitals-cond-block"
      onContextMenu={(e) => {
        const active = new Set(sheet.conditions.map((c) => c.toLowerCase()));
        const items: ContextMenuItem[] = [
          { key: 'g-cond', group: 'Conditions & Defenses' },
          {
            key: 'quick-conds',
            label: 'Quick toggle',
            pills: (['prone', 'grappled', 'poisoned', 'restrained', 'blinded', 'stunned'] as const).map((c) => ({
              key: `qc-${c}`,
              label: c[0]!.toUpperCase() + c.slice(1),
              active: active.has(c),
              onSelect: () => onToggleCondition(c),
            })),
          },
          {
            key: 'toggle-defenses',
            label: showDefenseEditor ? 'Hide defenses editor' : 'Edit defenses…',
            onSelect: () => setShowDefenseEditor((v) => !v),
          },
        ];
        if (sheet.conditions.length > 0) {
          items.push({
            key: 'copy-conds',
            label: 'Copy active conditions',
            onSelect: () => {
              try {
                void navigator.clipboard?.writeText(sheet.conditions.join(', '));
              } catch {
                // ignore clipboard failure
              }
            },
          });
          items.push({
            key: 'clear-conds',
            label: `Clear all (${sheet.conditions.length})`,
            danger: true,
            onSelect: () => {
              for (const cond of [...sheet.conditions]) onToggleCondition(cond);
            },
          });
        }
        contextMenu.openFromEvent(e, 'Conditions actions', items);
      }}
    >
      <select
        aria-label="Condition to toggle"
        className="forge-input vitals-cond-select"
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
      <div className="vitals-cond-actions">
        <button
          type="button"
          className="btn flex-1"
          disabled={selectedCondition === ''}
          onClick={() => {
            if (selectedCondition) onToggleCondition(selectedCondition);
          }}
        >
          Toggle Cond
        </button>
        <button
          type="button"
          className={`btn btn-defenses flex-1 ${showDefenseEditor ? 'btn-primary' : ''}`}
          onClick={() => setShowDefenseEditor((v) => !v)}
          title="Edit damage resistances, immunities, and vulnerabilities"
        >
          Defenses
        </button>
        {(canWildShape || sheet.wildShapeForm) && (
          <button
            type="button"
            className={`btn flex-1 ${sheet.wildShapeForm || showWildShapePicker ? 'btn-primary' : ''}`}
            onClick={() => setShowWildShapePicker((v) => !v)}
            title="Shift into Wild Shape / Polymorph beast form"
          >
            Wild Shape
          </button>
        )}
      </div>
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
      const checkMode = resolveConditionRollMode(sheet.rollConditions, 'check');
      const atkMode = resolveConditionRollMode(sheet.rollConditions, 'attack');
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
    </>
  );
}
