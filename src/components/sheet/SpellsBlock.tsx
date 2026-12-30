import { spellDcBreakdowns, spellDcLabel } from '../../engine/spell-dc-label';
import { BreakdownTrigger } from './StatBreakdown';
import type { RawCharacterState, ResolvedActivity, ResolvedCharacterSheet } from '../../types/character';
import type { ItemCategory } from '../../types/compendium';
import { defaultIconForEntity } from '../../engine/icon-catalog';
import { EntityImage } from '../EntityImage';
import { ActivityRow, ECONOMY_SECTIONS, isSpellActivity, type ActionListState } from './action-list';
import { handleInspectRowClick, inspectRowClass } from './inspect-row';

export interface SpellsBlockProps {
  sheet: ResolvedCharacterSheet;
  rawChar?: RawCharacterState;
  list: ActionListState;
  onTriggerActivity: (activity: ResolvedActivity, slotLevelOverride?: number, asRitual?: boolean) => void;
  onRollInlineExpression: (label: string, expression: string) => void;
  onTogglePrepared?: (itemId: string) => void;
  onAdjustResource?: (poolId: string, delta: number) => void;
  onInspectItem?: (itemId: string) => void;
  inspectedItemId?: string | null;
  onOpenCompendium?: (category: ItemCategory) => void;
}

/** Spellcasting header (DC, attack, prepared / known counts), slots, spell actions and the spellbook. */
export function SpellsBlock({
  sheet,
  rawChar,
  list,
  onTriggerActivity,
  onRollInlineExpression,
  onTogglePrepared,
  onAdjustResource,
  onInspectItem,
  inspectedItemId,
  onOpenCompendium,
}: SpellsBlockProps) {
  const { spellbookFilter, setSpellbookFilter, matchesFilter } = list;
  const spellSlotPools = sheet.resources
    .map((r) => {
      const m = r.id.match(/^spell_slot_(\d+)$/);
      return m?.[1] ? { lvl: Number.parseInt(m[1], 10), pool: r } : null;
    })
    .filter((x): x is { lvl: number; pool: typeof sheet.resources[number] } => Boolean(x && x.pool.max > 0))
    .sort((a, b) => a.lvl - b.lvl);

  const pactPool = sheet.resources.find(
    (r) => (r.id === 'pact_slot' || r.id === 'pact_magic' || r.id === 'auto_class_pact_magic') && r.max > 0
  );

  return (
      <section className="card forge-stack">
        <div className="card-header">
          <div className="forge-section-label">SPELLCASTING</div>
          <div className="pill-row tabular">
            <BreakdownTrigger as="span" inline className="badge" breakdown={spellDcBreakdowns(sheet)}>
              <span title={spellDcLabel(sheet.spellcasting).title || undefined}>Save DC {spellDcLabel(sheet.spellcasting).text}</span>
            </BreakdownTrigger>
            <BreakdownTrigger as="span" inline className="badge" breakdown={sheet.breakdowns['spell.attack']}>Atk +{sheet.spellcasting.attackBonus.final}</BreakdownTrigger>
            <BreakdownTrigger as="span" inline className="badge" breakdown={sheet.breakdowns['spells.prepared']}>
            <span
              className="badge"
              style={
                sheet.spellcasting.maxPrepared !== null &&
                sheet.spellcasting.preparedCount > sheet.spellcasting.maxPrepared
                  ? { color: 'var(--accent-amber)', borderColor: 'var(--accent-amber-border)' }
                  : undefined
              }
              title={
                sheet.spellcasting.maxPrepared !== null &&
                sheet.spellcasting.preparedCount > sheet.spellcasting.maxPrepared
                  ? 'Over your class prepared spell limit'
                  : undefined
              }
            >
              {sheet.spellcasting.maxPrepared !== null
                ? `Prepared ${sheet.spellcasting.preparedCount}/${sheet.spellcasting.maxPrepared}${
                    sheet.spellcasting.preparedCount > sheet.spellcasting.maxPrepared ? ' ⚠' : ''
                  }`
                : `Prepared ${sheet.spellcasting.preparedCount}`}
            </span>
            </BreakdownTrigger>
            {sheet.spellcasting.maxKnown !== null && (
              <span
                className={`badge ${sheet.spellcasting.knownCount > sheet.spellcasting.maxKnown ? 'badge--danger' : ''}`}
                title={
                  sheet.spellcasting.knownCount > sheet.spellcasting.maxKnown
                    ? 'Over your class spells-known limit'
                    : 'Spells known (class table)'
                }
              >
                Known {sheet.spellcasting.knownCount}/{sheet.spellcasting.maxKnown}
                {sheet.spellcasting.knownCount > sheet.spellcasting.maxKnown ? ' ⚠' : ''}
              </span>
            )}
            {sheet.spellcasting.maxCantrips !== null && (
              <span
                className={`badge ${sheet.spellcasting.cantripCount > sheet.spellcasting.maxCantrips ? 'badge--danger' : ''}`}
                title={
                  sheet.spellcasting.cantripCount > sheet.spellcasting.maxCantrips
                    ? 'Over your class cantrips-known limit'
                    : 'Cantrips known (class table)'
                }
              >
                Cantrips {sheet.spellcasting.cantripCount}/{sheet.spellcasting.maxCantrips}
                {sheet.spellcasting.cantripCount > sheet.spellcasting.maxCantrips ? ' ⚠' : ''}
              </span>
            )}
            {onOpenCompendium && (
              <button
                type="button"
                className="btn btn-sm btn-primary action-economy__btn-2"
                onClick={() => onOpenCompendium('spell')}
              >
                + Add Spell
              </button>
            )}
          </div>
        </div>
        {(spellSlotPools.length > 0 || pactPool) && (
          <div className="subpanel forge-row action-economy__subpanel">
            {spellSlotPools.map(({ lvl, pool }) => (
              <div key={pool.id} className="forge-row gap-1">
                <span className="muted-label tabular">L{lvl}</span>
                {Array.from({ length: pool.max }).map((_, idx) => {
                  const filled = idx < pool.current;
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={`pill ${filled ? 'active' : ''}`}
                      style={{ minWidth: 22, padding: '1px 5px', fontSize: 11 }}
                      aria-label={`Level ${lvl} spell slot ${idx + 1} (${filled ? 'available' : 'spent'})`}
                      title={filled ? `Spend Level ${lvl} slot` : `Restore Level ${lvl} slot`}
                      onClick={() => onAdjustResource?.(pool.id, filled ? -1 : 1)}
                    >
                      {filled ? '●' : '○'}
                    </button>
                  );
                })}
              </div>
            ))}
            {pactPool && (
              <div className="forge-row action-economy__row" style={{ borderLeft: spellSlotPools.length > 0 ? '1px solid var(--border-subtle)' : undefined, paddingLeft: spellSlotPools.length > 0 ? 10 : 0 }}>
                <span className="muted-label tabular action-economy__muted-label">
                  Pact (SR)
                </span>
                {Array.from({ length: pactPool.max }).map((_, idx) => {
                  const filled = idx < pactPool.current;
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={`pill ${filled ? 'active' : ''}`}
                      style={{ minWidth: 22, padding: '1px 5px', fontSize: 11, borderColor: 'var(--accent-amber-border)' }}
                      aria-label={`Pact Magic slot ${idx + 1} (${filled ? 'available' : 'spent'})`}
                      title={filled ? 'Spend Pact Magic slot (Short Rest)' : 'Restore Pact Magic slot'}
                      onClick={() => onAdjustResource?.(pactPool.id, filled ? -1 : 1)}
                    >
                      {filled ? '◆' : '◇'}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {ECONOMY_SECTIONS.flatMap((s) =>
          (s.key === 'free'
            ? [...sheet.actionsByEconomy.free, ...sheet.actionsByEconomy.special]
            : sheet.actionsByEconomy[s.key]
          ).filter((act) => isSpellActivity(act) && matchesFilter(act))
        ).map((act) => (
  <ActivityRow key={act.id} act={act} sheet={sheet} list={list} onTriggerActivity={onTriggerActivity} onRollInlineExpression={onRollInlineExpression} onInspectItem={onInspectItem} inspectedItemId={inspectedItemId} />
))}
        {(() => {
          const allSpells = (rawChar?.items ?? [])
            .filter((i) => i.category === 'spell')
            .filter(
              (i) =>
                spellbookFilter === 'all' ||
                i.prepared !== false ||
                Boolean(i.alwaysPrepared) ||
                Boolean(i.excludeFromSpellLimits) ||
                (i.spellLevel ?? 0) === 0
            )
            .sort((a, b) => (a.spellLevel ?? 0) - (b.spellLevel ?? 0) || a.name.localeCompare(b.name));
          if (allSpells.length === 0) {
            return (
              <div className="forge-muted text-md">
                No spells on your sheet yet. Click <strong>+ Add Spell</strong> above to browse 650+ spells.
              </div>
            );
          }
          return (
            <div className="forge-stack action-economy__stack">
              <div className="forge-row-between wrap gap-2">
                <div className="forge-section-label mb-0">
                  SPELLBOOK &amp; PREPARATION ({allSpells.length})
                </div>
                <div className="pill-row">
                  <button
                    type="button"
                    className={`pill ${spellbookFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setSpellbookFilter('all')}
                  >
                    All Known
                  </button>
                  <button
                    type="button"
                    className={`pill ${spellbookFilter === 'prepared' ? 'active' : ''}`}
                    onClick={() => setSpellbookFilter('prepared')}
                  >
                    Prepared Only
                  </button>
                </div>
              </div>
              {allSpells.map((sp) => (
                <div
                  key={sp.id}
                  className={inspectRowClass('forge-list-row action-economy__list-row', Boolean(onInspectItem), inspectedItemId === sp.id)}
                  onClick={onInspectItem ? (e) => handleInspectRowClick(e, () => onInspectItem(sp.id)) : undefined}
                >
                  <div className="forge-row gap-2 wrap">
                    <EntityImage src={sp.imageUrl} icon={sp.icon ?? defaultIconForEntity(sp)} name={sp.name} category="spell" size="badge" />
                    <span className="badge tabular text-xs">
                      {(sp.spellLevel ?? 0) === 0 ? 'Cantrip' : `L${sp.spellLevel}`}
                    </span>
                    {onInspectItem ? (
                      <button
                        type="button"
                        onClick={() => onInspectItem(sp.id)}
                        className="action-economy__button-2"
                      >
                        <strong>{sp.name}</strong>
                      </button>
                    ) : (
                      <strong>{sp.name}</strong>
                    )}
                    {sp.concentration && <span className="conc-badge">CONC</span>}
                    {sp.ritual && <span className="ritual-badge">RITUAL</span>}
                  </div>
                  {(sp.spellLevel ?? 0) > 0 && !sp.alwaysPrepared && !sp.excludeFromSpellLimits && onTogglePrepared ? (
                    <button
                      type="button"
                      className={`pill ${sp.prepared !== false ? 'active' : ''}`}
                      onClick={() => onTogglePrepared(sp.id)}
                    >
                      {sp.prepared !== false ? 'Prepared ★' : 'Prepare'}
                    </button>
                  ) : (
                    <span
                      className="badge text-xs"
                      title={
                        sp.excludeFromSpellLimits
                          ? 'Granted by gear, a weapon, or another non-class source (does not count toward class spell limits)'
                          : undefined
                      }
                    >
                      {sp.alwaysPrepared
                        ? 'Always Prep'
                        : sp.excludeFromSpellLimits
                          ? 'From gear'
                          : 'Ready'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          );
        })()}
      </section>
  );
}
