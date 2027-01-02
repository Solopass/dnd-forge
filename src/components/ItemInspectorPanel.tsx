import React, { useEffect, useState } from 'react';
import { itemInactiveNote } from '../engine/item-notes';
import { weaponMasteryTip } from '../engine/weapon-mastery';
import { ResolvedActivity, ResolvedCharacterSheet } from '../types/character';
import { CompendiumEntity } from '../types/compendium';
import type { FieldChange } from '../engine/content-fixes';
import { parse5eToolsEntries } from '../engine/tags';
import { scaleDiceForUpcast } from '../engine/dice';
import { canHaveMagicBonus, clampMagicBonus, displayItemName } from '../engine/magic-variants';
import { checkSpellComponent } from '../engine/spell-components';
import { defaultIconForEntity } from '../engine/icon-catalog';
import { EntityImage } from './EntityImage';
import { DamageTypeSelect } from './sheet/DamageTypeSelect';
import { useSheetRefresh } from './SheetRefreshContext';

interface ItemInspectorPanelProps {
  item: CompendiumEntity | null;
  sheet: ResolvedCharacterSheet;
  /** Every item on the sheet; what is worn decides the "needs armor" notes. Defaults to just this item. */
  sheetItems?: CompendiumEntity[];
  onTriggerActivity: (activity: ResolvedActivity, slotLevelOverride?: number, asRitual?: boolean) => void;
  onRollInlineExpression: (label: string, expression: string) => void;
  onToggleEquipped: (id: string) => void;
  onTogglePrepared: (id: string) => void;
  onToggleSpellLimitExempt?: (id: string) => void;
  onToggleAttuned: (id: string) => void;
  onUpdateQuantity: (id: string, delta: number) => void;
  onUpdateContainer: (id: string, container: string) => void;
  onDepositToPartyStash: (id: string) => void;
  /** True when the inspected entity lives in campaign.partyStash rather than the character's sheet. */
  isPartyStashItem?: boolean;
  onClaimPartyStashItem?: (stashId: string, amount?: number) => void;
  onUpdatePartyStashQuantity?: (stashId: string, delta: number) => void;
  onRemoveItem: (id: string) => void;
  onUpdateMagic?: (id: string, patch: { magicBonus?: 0 | 1 | 2 | 3; customName?: string; acFormula?: CompendiumEntity['acFormula'] | null }) => void;
  /** Opens the Report / fix editor for the compendium entry this item came from (omitted when it is not from the compendium). */
  onReportFix?: (item: CompendiumEntity) => void;
  onBackToCombat?: () => void;
}

/** "The compendium entry changed": what differs, and one button to update this copy (your quantity, equipped, attuned, magic bonus and name stay). */
function SheetItemUpdateBox({ changes, onUpdate }: { changes: readonly FieldChange[]; onUpdate: () => void }) {
  const shown = (v: unknown): string => {
    if (v === undefined || v === null) return '(none)';
    const text = Array.isArray(v) ? v.join(' / ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return text.length > 80 ? `${text.slice(0, 77)}...` : text;
  };
  return (
    <div className="sheet-refresh" role="status">
      <strong>Update available</strong>
      <span className="forge-muted text-sm"> The compendium entry differs from the copy on your sheet.</span>
      <ul className="sheet-refresh__diff">
        {changes.slice(0, 8).map((c) => (
          <li key={c.path}>
            {c.label}: <span className="forge-muted">{shown(c.before)}</span> {'->'} <strong>{shown(c.after)}</strong>
          </li>
        ))}
        {changes.length > 8 && <li className="forge-muted">... and {changes.length - 8} more</li>}
      </ul>
      <button type="button" className="btn btn-primary text-sm" onClick={onUpdate}>
        Update this item
      </button>
    </div>
  );
}

export const ItemInspectorPanel: React.FC<ItemInspectorPanelProps> = ({
  item,
  sheet,
  sheetItems,
  onTriggerActivity,
  onRollInlineExpression,
  onToggleEquipped,
  onTogglePrepared,
  onToggleSpellLimitExempt,
  onToggleAttuned,
  onUpdateQuantity,
  onUpdateContainer,
  onDepositToPartyStash,
  isPartyStashItem = false,
  onClaimPartyStashItem,
  onUpdatePartyStashQuantity,
  onRemoveItem,
  onUpdateMagic,
  onReportFix,
  onBackToCombat,
}) => {
  const [upcastLevels, setUpcastLevels] = useState<Record<string, number>>({});
  useEffect(() => {
    setUpcastLevels({});
  }, [item?.id]);
  const [damageTypes, setDamageTypes] = useState<Record<string, string>>({});
  const refreshApi = useSheetRefresh();

  if (!item) {
    return (
      <div className="card forge-stack inspector-empty">
        <div className="forge-section-label">ITEM &amp; SPELL INSPECTOR</div>
        <div className="forge-muted text-md">
          Click any <strong>spell, weapon, inventory item, or feature/feat</strong> on your sheet to inspect its full rules text, metadata, and rollable actions here.
        </div>
      </div>
    );
  }

  const allResolvedActivities = [
    ...sheet.actionsByEconomy.action,
    ...sheet.actionsByEconomy.bonus_action,
    ...sheet.actionsByEconomy.reaction,
    ...sheet.actionsByEconomy.free,
    ...sheet.actionsByEconomy.special,
  ].filter((a) => a.parentItemId === item.id);

  const isPhysical =
    item.category === 'weapon' ||
    item.category === 'armor' ||
    item.category === 'shield' ||
    item.category === 'gear';

  const isSpell = item.category === 'spell';

  const renderTaggedText = (text: string, keyPrefix: string) => {
    const segments = parse5eToolsEntries(text);
    return segments.map((seg, i) => {
      if (seg.kind === 'text') return <span key={`${keyPrefix}-${i}`}>{seg.value}</span>;
      if (seg.kind === 'roll') {
        return (
          <button
            key={`${keyPrefix}-${i}`}
            type="button"
            className="inline-roll-chip"
            title={`Roll ${seg.expression}`}
            onClick={() => onRollInlineExpression(`${item.name}: ${seg.display}`, seg.expression)}
          >
            {seg.display}
          </button>
        );
      }
      if (seg.kind === 'save') {
        return (
          <span key={`${keyPrefix}-${i}`} className="badge inspector-save-badge">
            {seg.display}
          </span>
        );
      }
      return (
        <span
          key={`${keyPrefix}-${i}`}
          className="tag-ref-chip"
          title={`${seg.category}: ${seg.name}`}
        >
          {seg.display}
        </span>
      );
    });
  };

  return (
    <div className="card forge-stack gap-4">
      <div className="forge-row-between inspector-head">
        <div>
          <div className="inspector-title">{displayItemName(item)}</div>
          <div className="pill-row inspector-pills">
            <span className="badge">{item.category.toUpperCase()}</span>
            {isPartyStashItem && <span className="badge">PARTY STASH</span>}
            {item.ruleset && <span className="badge">{item.ruleset}</span>}
            {item.source && <span className="badge">{item.source}</span>}
            {item.alsoIn && item.alsoIn.length > 0 && (
              <span className="badge" title="Duplicate copies folded into this entry">
                also in: {item.alsoIn.join(', ')}
              </span>
            )}
            {isSpell && item.spellLevel !== undefined && (
              <span className="badge tabular">
                {item.spellLevel === 0 ? 'Cantrip' : `Level ${item.spellLevel}`}
              </span>
            )}
            {item.concentration && <span className="conc-badge">CONC</span>}
            {item.ritual && <span className="ritual-badge">RITUAL</span>}
            {item.weaponMastery && (
              <span className="badge inspector-mastery-badge" title={weaponMasteryTip(item.weaponMastery)}>
                Mastery: {item.weaponMastery}
              </span>
            )}
          </div>
        </div>
        <div className="forge-row gap-2">
          {onReportFix && (
            <button type="button" className="btn text-sm" title="Report a mistake in this entry or propose a fix" onClick={() => onReportFix(item)}>
              Report / fix
            </button>
          )}
          {onBackToCombat && (
            <button type="button" className="btn text-sm" onClick={onBackToCombat}>
              Combat
            </button>
          )}
        </div>
      </div>

      {refreshApi?.updates.find((u) => u.itemId === item.id) && (
        <SheetItemUpdateBox
          changes={refreshApi.updates.find((u) => u.itemId === item.id)?.changes ?? []}
          onUpdate={() => refreshApi.refresh([item.id])}
        />
      )}

      {item.imageUrl && (
        <EntityImage
          src={item.imageUrl}
          icon={item.icon ?? defaultIconForEntity(item)}
          name={item.name}
          category={item.category}
          size="inspector"
          artCredit={item.artCredit}
        />
      )}

      {itemInactiveNote(item, sheetItems ?? [item]) && (
        <div className="item-note" data-testid="item-inactive-note">{itemInactiveNote(item, sheetItems ?? [item])}</div>
      )}

      {/* Quick State Controls */}
      {isPhysical && isPartyStashItem && (
        <div className="subpanel forge-row inspector-controls" data-testid="inspector-stash-controls">
          {onUpdatePartyStashQuantity && (
            <div className="forge-row inspector-qty-group">
              <button
                type="button"
                className="btn inspector-qty-btn"
                aria-label="Decrease party stash quantity"
                onClick={() => onUpdatePartyStashQuantity(item.id, -1)}
              >
                -
              </button>
              <span className="tabular inspector-qty-val">
                ×{item.quantity ?? 1}
              </span>
              <button
                type="button"
                className="btn inspector-qty-btn"
                aria-label="Increase party stash quantity"
                onClick={() => onUpdatePartyStashQuantity(item.id, 1)}
              >
                +
              </button>
            </div>
          )}
          {onClaimPartyStashItem && (
            <>
              <button
                type="button"
                className="btn btn-primary text-sm"
                onClick={() => onClaimPartyStashItem(item.id, 1)}
              >
                Claim 1 → Sheet
              </button>
              {(item.quantity ?? 1) > 1 && (
                <button
                  type="button"
                  className="btn text-sm"
                  onClick={() => onClaimPartyStashItem(item.id, item.quantity ?? 1)}
                >
                  Claim All ({item.quantity ?? 1})
                </button>
              )}
            </>
          )}
        </div>
      )}

      {isPhysical && !isPartyStashItem && (
        <div className="subpanel forge-row inspector-controls">
          <button
            type="button"
            className={`pill ${item.equipped ? 'active' : ''}`}
            onClick={() => onToggleEquipped(item.id)}
          >
            {item.equipped ? 'Unequip' : 'Equip'}
          </button>
          {item.requiresAttunement && (
            <button
              type="button"
              className={`pill ${item.attuned ? 'active' : ''}`}
              onClick={() => onToggleAttuned(item.id)}
            >
              {item.attuned ? 'Attuned' : 'Attune'}
            </button>
          )}
          <div className="forge-row inspector-qty-group">
            <button
              type="button"
              className="btn inspector-qty-btn"
              onClick={() => onUpdateQuantity(item.id, -1)}
            >
              -
            </button>
            <span className="tabular inspector-qty-val">
              ×{item.quantity ?? 1}
            </span>
            <button
              type="button"
              className="btn inspector-qty-btn"
              onClick={() => onUpdateQuantity(item.id, 1)}
            >
              +
            </button>
          </div>
          <select
            aria-label="Item container"
            className="forge-input inspector-container-select"
            value={item.container ?? ''}
            onChange={(e) => onUpdateContainer(item.id, e.target.value)}
          >
            <option value="">Carried</option>
            <option value="Backpack">Backpack</option>
            <option value="Bag of Holding">Bag of Holding</option>
            <option value="Pouch">Pouch</option>
          </select>
          <button
            type="button"
            className="btn text-sm"
            onClick={() => onDepositToPartyStash(item.id)}
          >
            → Party
          </button>
        </div>
      )}

      {isPhysical && !isPartyStashItem && canHaveMagicBonus(item) && onUpdateMagic && (
        <div className="subpanel magic-row">
          <label className="forge-muted text-sm" htmlFor={`magic-bonus-${item.id}`}>Magic bonus</label>
          <select
            id={`magic-bonus-${item.id}`}
            aria-label="Magic bonus"
            className="forge-input magic-row__bonus"
            value={item.magicBonus ?? 0}
            onChange={(e) => onUpdateMagic(item.id, { magicBonus: clampMagicBonus(Number(e.target.value)) })}
          >
            <option value={0}>+0</option>
            <option value={1}>+1</option>
            <option value={2}>+2</option>
            <option value={3}>+3</option>
          </select>
          <input
            type="text"
            aria-label="Custom item name"
            className="forge-input magic-row__name"
            placeholder={`Name (default: ${item.name})`}
            defaultValue={item.customName ?? ''}
            key={`${item.id}-${item.customName ?? ''}`}
            onBlur={(e) => {
              const trimmed = e.target.value.trim();
              if (trimmed !== (item.customName ?? '')) onUpdateMagic(item.id, { customName: trimmed });
            }}
          />
          {item.category === 'armor' && (!item.acFormula || /\([^)]*\bor\b[^)]*\)|\((?:any\s+)?(?:light|medium|heavy)\b/i.test(item.entries?.[0] ?? '')) && (
            <select
              aria-label="Base armor"
              className="forge-input magic-row__bonus"
              value={item.acFormula ? `${item.acFormula.base}:${item.acFormula.dexCap ?? 'none'}` : ''}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  onUpdateMagic(item.id, { acFormula: null });
                  return;
                }
                const [baseStr, capStr] = val.split(':');
                onUpdateMagic(item.id, {
                  acFormula: {
                    base: Number(baseStr),
                    dexCap: capStr === 'none' ? null : Number(capStr),
                  },
                });
              }}
            >
              <option value="">Base armor...</option>
              <optgroup label="Light">
                <option value="11:none">Padded / Leather (11 + DEX)</option>
                <option value="12:none">Studded Leather (12 + DEX)</option>
              </optgroup>
              <optgroup label="Medium">
                <option value="12:2">Hide (12 + DEX max 2)</option>
                <option value="13:2">Chain Shirt (13 + DEX max 2)</option>
                <option value="14:2">Scale Mail / Breastplate (14 + DEX max 2)</option>
                <option value="15:2">Half Plate (15 + DEX max 2)</option>
              </optgroup>
              <optgroup label="Heavy">
                <option value="14:0">Ring Mail (14)</option>
                <option value="16:0">Chain Mail (16)</option>
                <option value="17:0">Splint (17)</option>
                <option value="18:0">Plate (18)</option>
              </optgroup>
            </select>
          )}
        </div>
      )}

      {isSpell && (
        <div className="subpanel forge-row-between inspector-spell-row">
          <div className="pill-row">
            {item.alwaysPrepared ? (
              <span className="badge inspector-always-prep">
                Always Prepared
              </span>
            ) : (item.spellLevel ?? 0) > 0 && !item.excludeFromSpellLimits ? (
              <button
                type="button"
                className={`pill ${item.prepared !== false ? 'active' : ''}`}
                onClick={() => onTogglePrepared(item.id)}
              >
                {item.prepared !== false ? 'Prepared ★' : 'Prepare Spell'}
              </button>
            ) : item.excludeFromSpellLimits ? (
              <span
                className="badge"
                title="Granted by gear, a weapon, or another non-class source (excluded from class spell limits)"
              >
                From gear / free
              </span>
            ) : (
              <span className="badge">Cantrip (Always Ready)</span>
            )}
            {!item.alwaysPrepared && onToggleSpellLimitExempt && (
              <button
                type="button"
                className={`pill ${item.excludeFromSpellLimits ? 'active' : ''}`}
                title="Exclude this spell from class Prepared, Known, and Cantrip limits (for spells granted by weapons, items, or other non-class sources)"
                onClick={() => onToggleSpellLimitExempt(item.id)}
              >
                {item.excludeFromSpellLimits ? 'Count vs limits' : 'Mark from gear / free'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Spell / Item Metadata Grid */}
      {(isSpell || item.acFormula || item.acFlatBonus || item.weight) && (
        <div className="subpanel inspector-meta-grid">
          {item.castingTime && (
            <div>
              <span className="forge-muted">Casting Time:</span> <strong>{item.castingTime}</strong>
            </div>
          )}
          {item.range && (
            <div>
              <span className="forge-muted">Range:</span> <strong>{item.range}</strong>
            </div>
          )}
          {item.components && (() => {
            const compCheck = isSpell ? checkSpellComponent(item.components, sheetItems ?? [item]) : null;
            return (
              <div>
                <span className="forge-muted">Components:</span> <strong>{item.components}</strong>
                {compCheck?.warning && (
                  <div className="forge-row gap-2 wrap forge-muted text-sm" role="status">
                    <span>{compCheck.warning}</span>
                    {compCheck.consumed && compCheck.matchingItemId && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onUpdateQuantity(compCheck.matchingItemId!, -1)}
                      >
                        Consume 1
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
          {item.duration && (
            <div>
              <span className="forge-muted">Duration:</span> <strong>{item.duration}</strong>
            </div>
          )}
          {item.acFormula && (
            <div>
              <span className="forge-muted">Base AC:</span>{' '}
              <strong>
                {item.acFormula.base}
                {item.acFormula.dexCap === null
                  ? ' + DEX'
                  : item.acFormula.dexCap > 0
                    ? ` + DEX (max ${item.acFormula.dexCap})`
                    : ''}
              </strong>
            </div>
          )}
          {item.acFlatBonus !== undefined && (
            <div>
              <span className="forge-muted">AC Bonus:</span> <strong>+{item.acFlatBonus}</strong>
            </div>
          )}
          {item.weight !== undefined && (
            <div>
              <span className="forge-muted">Weight:</span> <strong>{item.weight} lb</strong>
            </div>
          )}
        </div>
      )}

      {/* Full Description / Blocks of Text */}
      <div className="forge-stack inspector-entries">
        {item.entries.length > 0 ? (
          item.entries.map((para, idx) => (
            <div key={idx} className="pre-wrap">
              {renderTaggedText(para, `entry-${idx}`)}
            </div>
          ))
        ) : (
          <div className="forge-muted text-sm">
            No description text recorded for this item yet.
          </div>
        )}
      </div>

      {/* Rollable Activities */}
      {allResolvedActivities.length > 0 && (
        <div className="forge-stack inspector-actions">
          <div className="forge-section-label">ACTIONS &amp; ROLLS</div>
          {allResolvedActivities.map((act) => {
            const slotMatch = act.resourceCost?.poolId.match(/^spell_slot_(\d+)$/);
            const baseSlotLvl = slotMatch?.[1] ? Number.parseInt(slotMatch[1], 10) : 0;
            const higherSlots =
              baseSlotLvl > 0 && act.upcastDicePerLevel
                ? sheet.resources
                    .map((r) => {
                      const m = r.id.match(/^spell_slot_(\d+)$/);
                      const lvl = m?.[1] ? Number.parseInt(m[1], 10) : 0;
                      return { lvl, pool: r };
                    })
                    .filter((x) => x.lvl >= baseSlotLvl && x.pool.max > 0)
                : [];
            const chosenSlot = upcastLevels[act.id] ?? baseSlotLvl;
            const extraLevels = baseSlotLvl > 0 ? Math.max(0, chosenSlot - baseSlotLvl) : 0;
            const damageOptions = act.damageTypeOptions && act.damageTypeOptions.length > 1 ? act.damageTypeOptions : [];
            const storedDamageType = damageTypes[act.id];
            const chosenDamageType =
              damageOptions.length > 0
                ? (storedDamageType && damageOptions.includes(storedDamageType) ? storedDamageType : damageOptions[0]!)
                : (act.damageType ?? '');
            const effectiveAct = damageOptions.length > 0 && chosenDamageType ? { ...act, damageType: chosenDamageType } : act;
            const previewDamage =
              act.computedDamage && act.upcastDicePerLevel && extraLevels > 0
                ? scaleDiceForUpcast(act.computedDamage, act.upcastDicePerLevel, extraLevels, act.upcastStep)
                : act.computedDamage;

            return (
              <div key={act.id} className="subpanel forge-row-between inspector-action-row">
                <div>
                  <strong className="text-md">{act.name}</strong>
                  <div className="forge-muted tabular text-sm">
                    {act.computedAttackBonus !== null &&
                      `Hit ${act.computedAttackBonus >= 0 ? `+${act.computedAttackBonus}` : act.computedAttackBonus}`}
                    {act.computedSaveDc !== null && `DC ${act.computedSaveDc} ${act.saveAbility?.toUpperCase()}`}
                    {previewDamage && ` • ${previewDamage} ${effectiveAct.damageType ?? ''}`}
                  </div>
                </div>
                <div className="forge-row gap-1">
                  <DamageTypeSelect
                    actName={act.name}
                    options={damageOptions}
                    value={chosenDamageType}
                    className="inspector-upcast-select"
                    onChange={(next) => setDamageTypes((prev) => ({ ...prev, [act.id]: next }))}
                  />
                  {higherSlots.length > 1 && (
                    <select
                      aria-label="Upcast slot level"
                      className="forge-input tabular inspector-upcast-select"
                      value={chosenSlot}
                      onChange={(e) => {
                        const lvl = Number.parseInt(e.target.value, 10);
                        setUpcastLevels((prev) => ({ ...prev, [act.id]: lvl }));
                      }}
                    >
                      {higherSlots.map((s) => (
                        <option key={s.lvl} value={s.lvl}>
                          L{s.lvl}
                        </option>
                      ))}
                    </select>
                  )}
                  {act.ritual && (
                    <button
                      type="button"
                      className="btn btn-purple"
                      onClick={() => onTriggerActivity(effectiveAct, undefined, true)}
                    >
                      Ritual
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onTriggerActivity(effectiveAct, baseSlotLvl > 0 ? chosenSlot : undefined)}
                    aria-label={`${act.type === 'attack' ? 'Attack' : act.type === 'save' ? 'Cast' : act.type === 'heal' ? 'Heal' : 'Use'} ${act.name}`}
                  >
                    {act.type === 'attack'
                      ? 'Attack'
                      : act.type === 'save'
                        ? 'Cast / Save'
                        : act.type === 'heal'
                          ? 'Heal'
                          : 'Use'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="forge-row-between inspector-footer">
        <span className="forge-muted text-xs">
          ID: {item.id}
        </span>
        {!isPartyStashItem && (
          <button
            type="button"
            className="btn inspector-remove-btn"
            onClick={() => onRemoveItem(item.id)}
          >
            Remove from Sheet
          </button>
        )}
      </div>
    </div>
  );
};
