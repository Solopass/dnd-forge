import { classButtonsFor } from '../../engine/class-buttons';
import { resolveConditionRollMode } from '../../engine/conditions';
import type { ResolvedCharacterSheet, RawCharacterState } from '../../types/character';
import type { ActiveBuffState, RollMode } from '../../types/core';
import type { ActiveEffect } from '../../types/combat';
import type { ItemCategory } from '../../types/compendium';
import { RiderSpendButtons, RiderToggleButtons } from '../RiderButtons';
import { SpellEffectButtons } from '../SpellEffectButtons';
import type { ReactNode } from 'react';
import type { ActionListState } from './action-list';
import type { SheetVariant } from './types';

export interface ActionToolbarBlockProps {
  sheet: ResolvedCharacterSheet;
  rawChar?: RawCharacterState;
  list: ActionListState;
  layoutVariant?: SheetVariant;
  rollMode: RollMode;
  onChangeRollMode: (mode: RollMode) => void;
  activeBuffs?: ActiveBuffState;
  /** Encounter effects, so a character blessed by someone else still gets the Bless toggle. */
  activeEffects?: readonly ActiveEffect[];
  flankingRule?: 'off' | 'advantage' | 'plus2';
  onToggleBuff?: (key: keyof ActiveBuffState) => void;
  activeRiders?: Record<string, boolean>;
  onToggleRider?: (id: string) => void;
  onToggleSpellEffect?: (itemId: string) => void;
  onSpendRider?: (riderId: string, slotLevel: number) => void;
  onDash?: () => void;
  onOpenCompendium?: (category: ItemCategory) => void;
  /** "Concentrating: <spell>" chip, built once in panels.tsx; drawn first in the buff row. */
  concentrationNode?: ReactNode;
  /** Macro buttons (`MacroBar`), drawn last in the buff row. */
  macroNode?: ReactNode;
}

/** Filter pills, roll mode, search box, class buttons, flanking, Dash and the auto roll note. */
export function ActionToolbarBlock({
  sheet,
  rawChar,
  list,
  layoutVariant = 'classic',
  rollMode,
  onChangeRollMode,
  activeBuffs,
  activeEffects,
  flankingRule = 'off',
  onToggleBuff,
  activeRiders,
  onToggleRider,
  onToggleSpellEffect,
  onSpendRider,
  onDash,
  onOpenCompendium,
  concentrationNode,
  macroNode,
}: ActionToolbarBlockProps) {
  const { filter, setFilter, search, setSearch } = list;
  const buttons = rawChar
    ? classButtonsFor(rawChar, {
        activeEffects,
        blessActive: activeBuffs?.bless,
        rageActive: activeBuffs?.rage,
        sneakActive: activeBuffs?.sneakAttack,
        activeRiderIds: Object.keys(activeRiders ?? {}).filter((id) => activeRiders?.[id]),
      })
    : { riders: [], bless: !!activeBuffs?.bless, rage: !!activeBuffs?.rage, sneakDice: null, smite: false, wildShape: false };
  return (
    <div className="card forge-stack">
      <div className="forge-row-between wrap gap-2">
        {layoutVariant === 'unified' && onOpenCompendium && (
          <div className="forge-row gap-2">
            <button
              type="button"
              className="btn btn-sm btn-primary action-economy__btn-2"
              onClick={() => onOpenCompendium('spell')}
            >
              + Add Spell
            </button>
            <button
              type="button"
              className="btn btn-sm action-economy__btn-2"
              onClick={() => onOpenCompendium('gear')}
            >
              + Add Gear
            </button>
          </div>
        )}
        {(concentrationNode ||
          onToggleRider ||
          (onToggleSpellEffect && rawChar) ||
          (onToggleBuff && flankingRule !== 'off') ||
          onDash ||
          onSpendRider ||
          macroNode) && (
          <div className="pill-row" aria-label="Combat buff toggles">
            {concentrationNode}
            {onToggleRider && (
              <RiderToggleButtons riders={buttons.riders} activeBuffs={activeBuffs} activeRiders={activeRiders} onToggle={onToggleRider} />
            )}
            {onToggleSpellEffect && rawChar && <SpellEffectButtons items={rawChar.items} onToggle={onToggleSpellEffect} />}
            {onToggleBuff && flankingRule !== 'off' && (
              <button
                type="button"
                className={`pill ${activeBuffs?.flanking ? 'active' : ''}`}
                title={`Optional Flanking rule (${flankingRule === 'advantage' ? 'Advantage on melee attacks' : '+2 to melee attack rolls'})`}
                onClick={() => onToggleBuff('flanking')}
              >
                Flanking {flankingRule === 'advantage' ? '(ADV)' : '(+2)'}
              </button>
            )}
            {onDash && (
              <button
                type="button"
                className="pill"
                onClick={onDash}
                title="Take the Dash action (doubles your movement speed this turn)"
              >
                Dash (2× Move)
              </button>
            )}
            {onSpendRider && (
              <RiderSpendButtons
                key={sheet.id}
                riders={buttons.riders}
                slotsLeft={(lvl) => sheet.resources.find((r) => r.id === `spell_slot_${lvl}`)?.current ?? 0}
                onSpend={onSpendRider}
                selectClassName="forge-input tabular action-economy__input-2"
                buttonClassName="pill action-economy__pill"
              />
            )}
            {macroNode}
          </div>
        )}

        {(() => {
          const autoCond = resolveConditionRollMode(sheet.rollConditions, 'attack', undefined, rollMode);
          if (autoCond.reasons.length === 0) return null;
          return (
            <span
              className="badge"
              style={{
                borderColor:
                  autoCond.mode === 'disadvantage'
                    ? 'var(--accent-red-border)'
                    : autoCond.mode === 'advantage'
                      ? 'var(--accent-green-border)'
                      : 'var(--border-subtle)',
                color:
                  autoCond.mode === 'disadvantage'
                    ? 'var(--accent-red)'
                    : autoCond.mode === 'advantage'
                      ? 'var(--accent-green)'
                      : 'var(--text-secondary)',
              }}
              title={`Auto condition roll state: ${autoCond.reasons.join(', ')}`}
            >
              {autoCond.reasons[0]}
            </span>
          );
        })()}
      </div>
      <div className="action-toolbar-compact-row">
        <div className="pill-row">
          {(['all', 'attack', 'save', 'heal', 'summon', 'concentration'] as const).map((pill) => (
            <button
              key={pill}
              type="button"
              className={`pill ${filter === pill ? 'active' : ''}`}
              onClick={() => setFilter(pill)}
            >
              {pill === 'concentration' ? 'CONC' : pill.toUpperCase()}
            </button>
          ))}
        </div>

        <div className="pill-row action-toolbar-rollmode">
          {(['disadvantage', 'normal', 'advantage'] as RollMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`pill ${rollMode === mode ? 'active' : ''}`}
              onClick={() => onChangeRollMode(mode)}
            >
              {mode === 'disadvantage' ? 'DIS' : mode === 'advantage' ? 'ADV' : 'FLAT'}
            </button>
          ))}
        </div>
      </div>

      <input
        aria-label="Filter actions and spells"
        type="text"
        className="forge-input"
        placeholder="Filter actions, spells, features..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

    </div>
  );
}
