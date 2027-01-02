import { BreakdownTrigger } from './StatBreakdown';
import { DamageTypeSelect } from './DamageTypeSelect';
import type { StatBreakdown } from '../../types/breakdown';
import { useEffect, useState } from 'react';
import { parse5eToolsEntries } from '../../engine/tags';
import { scaleDiceForUpcast } from '../../engine/dice';
import type { ResolvedActivity, ResolvedCharacterSheet } from '../../types/character';
import { defaultIconForEntity } from '../../engine/icon-catalog';
import { EntityImage } from '../EntityImage';
import { handleContextMenuKey, useContextMenu } from '../ContextMenuProvider';
import { copyToClipboard, type ContextMenuItem } from '../ContextMenu';
import { handleInspectRowClick, inspectRowClass } from './inspect-row';
import { weaponMasteryTip } from '../../engine/weapon-mastery';

export type ActionFilter = 'all' | 'attack' | 'save' | 'heal' | 'summon' | 'concentration';

/** State shared by the action toolbar, the spells block and the action list (filter, search, upcast choice, pins). */
export interface ActionListState {
  filter: ActionFilter;
  setFilter: (f: ActionFilter) => void;
  search: string;
  setSearch: (s: string) => void;
  spellbookFilter: 'all' | 'prepared';
  setSpellbookFilter: (f: 'all' | 'prepared') => void;
  upcastOverrides: Record<string, number>;
  setUpcastOverrides: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  pinnedIds: string[];
  togglePin: (actId: string) => void;
  matchesFilter: (act: ResolvedActivity) => boolean;
}

export const ECONOMY_SECTIONS: Array<{ key: 'action' | 'bonus_action' | 'reaction' | 'free'; label: string }> = [
  { key: 'action', label: 'Actions' },
  { key: 'bonus_action', label: 'Bonus Actions' },
  { key: 'reaction', label: 'Reactions' },
  { key: 'free', label: 'Free & Special' },
];

export function isSpellActivity(act: ResolvedActivity): boolean {
  return Boolean(act.spellMeta || act.resourceCost?.poolId.startsWith('spell_slot_'));
}

export function useActionListState(
  sheetId: string,
  onLog?: (message: string, tone?: 'info' | 'warn') => void
): ActionListState {
  const [filter, setFilter] = useState<ActionFilter>('all');
  const [search, setSearch] = useState('');
  const [spellbookFilter, setSpellbookFilter] = useState<'all' | 'prepared'>('all');
  const [upcastOverrides, setUpcastOverrides] = useState<Record<string, number>>({});
  useEffect(() => {
    setUpcastOverrides({});
  }, [sheetId]);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('dnd-forge-pinned-actions');
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  const togglePin = (actId: string) => {
    setPinnedIds((prev) => {
      const next = prev.includes(actId) ? prev.filter((id) => id !== actId) : [...prev, actId];
      try {
        localStorage.setItem('dnd-forge-pinned-actions', JSON.stringify(next));
      } catch (err) {
        onLog?.(`Could not save pinned action: ${err instanceof Error ? err.message : String(err)}`, 'warn');
      }
      return next;
    });
  };

  const matchesFilter = (act: ResolvedActivity): boolean => {
    const q = search.trim().toLowerCase();
    if (q) {
      const hay = `${act.name} ${act.parentItemName} ${act.resolvedDescription ?? act.description ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filter === 'attack') return act.type === 'attack';
    if (filter === 'save') return act.type === 'save';
    if (filter === 'heal') return act.type === 'heal';
    if (filter === 'summon') return act.type === 'summon';
    if (filter === 'concentration') return act.concentration;
    return true;
  };

  return {
    filter,
    setFilter,
    search,
    setSearch,
    spellbookFilter,
    setSpellbookFilter,
    upcastOverrides,
    setUpcastOverrides,
    pinnedIds,
    togglePin,
    matchesFilter,
  };
}

function formatResourceBadge(poolId: string): string {
  const slotMatch = poolId.match(/^spell_slot_(\d+)$/);
  if (slotMatch && slotMatch[1]) {
    const lvl = Number.parseInt(slotMatch[1], 10);
    const ord = lvl === 1 ? '1st' : lvl === 2 ? '2nd' : lvl === 3 ? '3rd' : `${lvl}th`;
    return `${ord} Slot`;
  }
  return poolId
    .replace(/^auto_class_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Accessible name of a Use button: the activity name first, then the visible label so the two agree. */
export function useButtonName(name: string, label: string): string {
  return label === 'Use' ? `Use ${name}` : `Use ${name} (${label})`;
}

function formatActivityActionLabel(act: ResolvedActivity, overrideDamage?: string | null): string {
  const dmgText = overrideDamage ?? act.computedDamage;
  if (act.computedAttackBonus !== null) {
    const sign = act.computedAttackBonus >= 0 ? '+' : '';
    return `${sign}${act.computedAttackBonus} / ${dmgText ?? 'Roll'}`;
  }
  if (act.type === 'save' && act.computedSaveDc !== null && act.saveAbility) {
    const dmg = dmgText ? ` • ${dmgText}` : '';
    return `DC ${act.computedSaveDc} ${act.saveAbility.toUpperCase()}${dmg}`;
  }
  if (act.type === 'heal' && dmgText) {
    return `Heal ${dmgText}`;
  }
  if (act.type === 'summon') {
    return 'Summon';
  }
  if (dmgText) {
    return `Roll ${dmgText}`;
  }
  return 'Use';
}

/** A description with its inline dice / save / reference tags turned into buttons and spans. */
export function TaggedDescription({
  actName,
  text,
  onRollInlineExpression,
}: {
  actName: string;
  text: string;
  onRollInlineExpression: (label: string, expression: string) => void;
}) {
  const segments = parse5eToolsEntries(text);
  return (
    <>
      {segments.map((seg, i) => {
        if (seg.kind === 'roll') {
          return (
            <button
              key={i}
              type="button"
              className="inline-tag-btn"
              onClick={() => onRollInlineExpression(`${actName} (${seg.tag})`, seg.expression)}
            >
              {seg.display}
            </button>
          );
        }
        if (seg.kind === 'save') {
          return (
            <span key={i} className="action-economy__span">
              {seg.display}
            </span>
          );
        }
        if (seg.kind === 'ref') {
          return (
            <span key={i} className="action-economy__span-2">
              {seg.display}
            </span>
          );
        }
        return <span key={i}>{seg.value}</span>;
      })}
    </>
  );
}

export interface ActivityRowProps {
  act: ResolvedActivity;
  sheet: ResolvedCharacterSheet;
  list: ActionListState;
  onTriggerActivity: (activity: ResolvedActivity, slotLevelOverride?: number, asRitual?: boolean) => void;
  onRollInlineExpression: (label: string, expression: string) => void;
  onInspectItem?: (itemId: string) => void;
  inspectedItemId?: string | null;
}

/** One action or spell row: name, badges, description, pin, ritual, cast level and the Use button. */
export function ActivityRow({ act, sheet, list, onTriggerActivity, onRollInlineExpression, onInspectItem, inspectedItemId }: ActivityRowProps) {
  const contextMenu = useContextMenu();
  const { pinnedIds, togglePin, upcastOverrides, setUpcastOverrides } = list;
  const desc = act.resolvedDescription ?? act.description;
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
  const fallbackSlotLvl =
    higherSlots.length > 0 && !higherSlots.some((x) => x.lvl === baseSlotLvl)
      ? higherSlots[0]!.lvl
      : baseSlotLvl;
  const chosenSlot = upcastOverrides[act.id] ?? fallbackSlotLvl;
  const extraLevels = baseSlotLvl > 0 ? Math.max(0, chosenSlot - baseSlotLvl) : 0;
  const damageOptions = act.damageTypeOptions && act.damageTypeOptions.length > 1 ? act.damageTypeOptions : [];
  const [chosenDamageType, setChosenDamageType] = useState<string>(damageOptions[0] ?? act.damageType ?? '');
  const selectedDamageType =
    damageOptions.length > 0
      ? (damageOptions.includes(chosenDamageType) ? chosenDamageType : damageOptions[0]!)
      : (act.damageType ?? '');
  const effectiveAct = damageOptions.length > 0 && selectedDamageType ? { ...act, damageType: selectedDamageType } : act;
  const previewDamage =
    act.computedDamage && act.upcastDicePerLevel && extraLevels > 0
      ? scaleDiceForUpcast(act.computedDamage, act.upcastDicePerLevel, extraLevels, act.upcastStep)
      : act.computedDamage;

  const rowBreakdowns = [act.breakdowns?.attack, act.breakdowns?.saveDc, act.breakdowns?.damage].filter((b): b is StatBreakdown => Boolean(b));

  const isPinned = pinnedIds.includes(act.id);
  const buildActionItems = (): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [
      { key: 'g-act', group: act.name },
      {
        key: 'use',
        label: isSpellActivity(act) ? 'Cast / Use' : 'Use / Roll',
        onSelect: () => onTriggerActivity(effectiveAct, extraLevels > 0 ? chosenSlot : undefined),
      },
    ];
    if (act.ritual) {
      items.push({
        key: 'ritual',
        label: 'Cast as Ritual',
        onSelect: () => onTriggerActivity(effectiveAct, baseSlotLvl || undefined, true),
      });
    }
    if (higherSlots.length > 1) {
      items.push({
        key: 'upcast',
        label: 'Cast level',
        closeOnSelect: true,
        pills: higherSlots.map(({ lvl }) => ({
          key: `lvl-${lvl}`,
          label: `L${lvl}`,
          active: chosenSlot === lvl,
          onSelect: () => setUpcastOverrides((prev) => ({ ...prev, [act.id]: lvl })),
        })),
      });
    }
    items.push({
      key: 'pin',
      label: isPinned ? 'Unpin action' : 'Pin action',
      onSelect: () => togglePin(act.id),
    });
    if (onInspectItem) {
      items.push({
        key: 'inspect',
        label: 'Inspect details',
        onSelect: () => onInspectItem(act.parentItemId),
      });
    }
    items.push({
      key: 'copy',
      label: 'Copy name',
      onSelect: () => copyToClipboard(act.name),
    });
    return items;
  };

  return (
    <div
      key={act.id}
      className={inspectRowClass('forge-list-row', Boolean(onInspectItem), inspectedItemId === act.parentItemId)}
      onClick={onInspectItem ? (e) => handleInspectRowClick(e, () => onInspectItem(act.parentItemId)) : undefined}
      onContextMenu={(e) => contextMenu.openFromEvent(e, `${act.name} actions`, buildActionItems())}
      onKeyDown={(e) => handleContextMenuKey(e, contextMenu, `${act.name} actions`, buildActionItems)}
    >
      <div className="forge-row gap-2 wrap">
        <EntityImage
          src={act.parentImageUrl}
          icon={act.parentIcon ?? defaultIconForEntity({ category: act.parentCategory ?? (isSpellActivity(act) ? 'spell' : 'feature'), name: act.parentItemName, activities: [act] })}
          name={act.parentItemName}
          category={act.parentCategory ?? (isSpellActivity(act) ? 'spell' : 'feature')}
          size="badge"
        />
        {onInspectItem ? (
          <button
            type="button"
            onClick={() => onInspectItem(act.parentItemId)}
            className="action-economy__button"
            title="Open full details in right Inspector panel"
          >
            <strong>{act.name}</strong>
          </button>
        ) : (
          <strong>{act.name}</strong>
        )}{' '}
        <span className="forge-muted text-sm">
          ({act.parentItemName})
          {act.sourceNote ? <span className="action-source"> · {act.sourceNote}</span> : null}
        </span>
        {act.concentration && <span className="conc-badge">CONC</span>}
        {act.ritual && <span className="ritual-badge">RITUAL</span>}
        {act.weaponMastery && (
          <span
            className="badge action-economy__badge"
            title={weaponMasteryTip(act.weaponMastery)}
          >
            Mastery: {act.weaponMastery}
          </span>
        )}
        {act.resourceCost && (
          <span className="cost-badge">
            {formatResourceBadge(act.resourceCost.poolId)}
          </span>
        )}
        {act.spellMeta && (
          <div className="forge-muted text-xs">
            {[act.spellMeta.castingTime, act.spellMeta.range, act.spellMeta.duration, act.spellMeta.components]
              .filter(Boolean)
              .join(' • ')}
          </div>
        )}
        {desc && (
          <div className="forge-muted">
            <TaggedDescription actName={act.name} text={desc} onRollInlineExpression={onRollInlineExpression} />
          </div>
        )}
      </div>

      <div className="forge-row">
        <button
          type="button"
          className="btn btn-sm action-economy__btn"
          style={{ color: pinnedIds.includes(act.id) ? 'var(--accent-amber)' : 'var(--text-muted)' }}
          title={pinnedIds.includes(act.id) ? 'Unpin from favorites' : 'Pin to favorites'}
          aria-label={pinnedIds.includes(act.id) ? `Unpin ${act.name}` : `Pin ${act.name}`}
          onClick={() => togglePin(act.id)}
        >
          {pinnedIds.includes(act.id) ? '★' : '☆'}
        </button>
        {act.ritual && (
          <button
            type="button"
            className="btn forge-nowrap"
            title="Cast as Ritual (10 min, spends no spell slot)"
            onClick={() => onTriggerActivity(effectiveAct, baseSlotLvl || undefined, true)}
          >
            Ritual
          </button>
        )}
        <DamageTypeSelect
          actName={act.name}
          options={damageOptions}
          value={selectedDamageType}
          className="action-economy__input"
          onChange={setChosenDamageType}
        />
        {higherSlots.length > 1 && (
          <select
            aria-label={`Cast level for ${act.name}`}
            className="forge-input tabular action-economy__input"
            value={chosenSlot}
            onChange={(e) => {
              const lvl = Number.parseInt(e.target.value, 10);
              setUpcastOverrides((prev) => ({ ...prev, [act.id]: lvl }));
            }}
          >
            {higherSlots.map(({ lvl, pool }) => (
              <option key={lvl} value={lvl}>
                L{lvl} ({pool.current}/{pool.max})
              </option>
            ))}
          </select>
        )}
        <BreakdownTrigger breakdown={rowBreakdowns} pin={false}>
          <button
            type="button"
            className="btn btn-primary tabular forge-nowrap"
            aria-label={useButtonName(act.name, formatActivityActionLabel(effectiveAct, previewDamage))}
            onClick={() =>
              onTriggerActivity(effectiveAct, chosenSlot > baseSlotLvl ? chosenSlot : undefined)
            }
          >
            {formatActivityActionLabel(effectiveAct, previewDamage)}
          </button>
        </BreakdownTrigger>
      </div>
    </div>
  );
}
