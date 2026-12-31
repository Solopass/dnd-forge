import { BreakdownTrigger } from './StatBreakdown';
import { useState } from 'react';
import type { ResolvedCharacterSheet } from '../../types/character';
import type { RecoveryTrigger } from '../../types/core';
import type { SheetVariant } from './types';
import { useContextMenu } from '../ContextMenuProvider';
import type { ContextMenuItem } from '../ContextMenu';

export interface ResourcesBlockProps {
  sheet: ResolvedCharacterSheet;
  layoutVariant?: SheetVariant;
  onAdjustResource: (poolId: string, delta: number) => void;
  onAddResource: (name: string, max: number, recovery: RecoveryTrigger) => void;
}

/** Spell slots and resource pools with pips, plus the custom pool form. Content only. */
export function ResourcesBlock({ sheet, layoutVariant = 'classic', onAdjustResource, onAddResource }: ResourcesBlockProps) {
  const contextMenu = useContextMenu();
  const [newPoolName, setNewPoolName] = useState('');
  const [newPoolMax, setNewPoolMax] = useState('3');
  const [showAddPool, setShowAddPool] = useState(false);
  const poolContextMenu = (pool: ResolvedCharacterSheet['resources'][number]): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      { key: 'g-pool', group: `${pool.name} (${pool.current}/${pool.max})` },
      {
        key: 'spend',
        label: 'Spend 1',
        disabled: pool.current <= 0,
        onSelect: () => onAdjustResource(pool.id, -1),
      },
      {
        key: 'restore',
        label: 'Restore 1',
        disabled: pool.current >= pool.max,
        onSelect: () => onAdjustResource(pool.id, 1),
      },
    ];
    if (pool.current < pool.max) {
      items.push({
        key: 'refill',
        label: `Refill to max (${pool.max})`,
        onSelect: () => onAdjustResource(pool.id, pool.max - pool.current),
      });
    }
    if (pool.current > 0) {
      items.push({
        key: 'empty',
        label: 'Empty pool (0)',
        danger: true,
        onSelect: () => onAdjustResource(pool.id, -pool.current),
      });
    }
    return items;
  };
  // the Modular widget and the Unified column share the compact slot grid
  const isUnified = layoutVariant !== 'classic';
  return (
    <>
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
          {spellSlots.length > 0 && sheet.breakdowns['caster.level'] && (
            <div className="forge-muted text-xs">
              <BreakdownTrigger as="span" inline className="bd-pin-text" breakdown={sheet.breakdowns['caster.level']}>
                Caster level {sheet.breakdowns['caster.level']?.total}
              </BreakdownTrigger>
            </div>
          )}
          {spellSlots.length > 0 && (
            <div className="resource-slot-grid" role="group" aria-label="Spell slots">
              {spellSlots.map((pool) => {
                const shortLbl =
                  pool.id === 'pact_slot' || pool.id === 'pact_magic' || pool.id === 'auto_class_pact_magic'
                    ? 'Pact'
                    : `L${pool.id.replace('spell_slot_', '')}`;
                return (
                  <div
                    key={pool.id}
                    className="resource-slot-chip"
                    onContextMenu={(e) => contextMenu.openFromEvent(e, `${pool.name} actions`, poolContextMenu(pool))}
                  >
                    <span className="muted-label tabular vitals__muted-label">
                      {shortLbl}
                    </span>
                    <div className="pip-row vitals__pip-row">
                      {Array.from({ length: Math.max(0, Math.min(pool.max, 9)) }, (_, idx) => {
                        const filled = idx < pool.current;
                        const target = filled ? idx : idx + 1;
                        return (
                          <button
                            key={idx}
                            type="button"
                            className={`pip ${filled ? 'filled' : ''}`}
                            aria-pressed={filled}
                            aria-label={`${pool.name} slot ${idx + 1} of ${pool.max} (${filled ? 'available' : 'spent'})`}
                            onClick={() => onAdjustResource(pool.id, target - pool.current)}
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
            <div
              key={pool.id}
              className="resource-inline-row"
              onContextMenu={(e) => contextMenu.openFromEvent(e, `${pool.name} actions`, poolContextMenu(pool))}
            >
              <span className="resource-inline-name" title={pool.maxSource ? `${pool.name}: max ${pool.max} from ${pool.maxSource}` : pool.name}>
                {pool.name}
              </span>
              {pool.max > 0 && pool.max <= 6 && (
                <div className="pip-row vitals__pip-row-2">
                  {Array.from({ length: Math.max(0, pool.max) }, (_, idx) => {
                    const filled = idx < pool.current;
                    const target = filled ? idx : idx + 1;
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`pip ${filled ? 'filled' : ''}`}
                        aria-pressed={filled}
                        aria-label={`${pool.name} use ${idx + 1} of ${pool.max} (${filled ? 'available' : 'spent'})`}
                        onClick={() => onAdjustResource(pool.id, target - pool.current)}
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
      <div
        key={pool.id}
        className="forge-list-row vitals__list-row"
        onContextMenu={(e) => contextMenu.openFromEvent(e, `${pool.name} actions`, poolContextMenu(pool))}
      >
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
            {Array.from({ length: Math.max(0, pool.max) }, (_, idx) => {
              const filled = idx < pool.current;
              const target = filled ? idx : idx + 1;
              return (
                <button
                  key={idx}
                  type="button"
                  className={`pip ${filled ? 'filled' : ''}`}
                  aria-pressed={filled}
                  aria-label={`${pool.name} ${idx + 1} of ${pool.max} (${filled ? 'available' : 'spent'})`}
                  onClick={() => onAdjustResource(pool.id, target - pool.current)}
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
    </>
  );
}
