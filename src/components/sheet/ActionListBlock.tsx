import type { ReactNode } from 'react';
import type { ResolvedActivity, ResolvedCharacterSheet } from '../../types/character';
import { ActivityRow, ECONOMY_SECTIONS, type ActionListState } from './action-list';

export interface ActionListBlockProps {
  sheet: ResolvedCharacterSheet;
  list: ActionListState;
  onTriggerActivity: (activity: ResolvedActivity, slotLevelOverride?: number, asRitual?: boolean) => void;
  onRollInlineExpression: (label: string, expression: string) => void;
  onInspectItem?: (itemId: string) => void;
  /** Quick-roll macro buttons (built once in app/panels.tsx); shown at the top of the list. */
  macroNode?: ReactNode;
}

/** Macros, pinned favorites and the Actions / Bonus Actions / Reactions / Free sections. */
export function ActionListBlock({ sheet, list, onTriggerActivity, onRollInlineExpression, onInspectItem, macroNode }: ActionListBlockProps) {
  const { pinnedIds, matchesFilter } = list;
  const renderActivityRow = (act: ResolvedActivity) => (
    <ActivityRow
      key={act.id}
      act={act}
      sheet={sheet}
      list={list}
      onTriggerActivity={onTriggerActivity}
      onRollInlineExpression={onRollInlineExpression}
      onInspectItem={onInspectItem}
    />
  );
  return (
    <>
      {macroNode}

{(() => {
  const allAvailable = [
    ...sheet.actionsByEconomy.action,
    ...sheet.actionsByEconomy.bonus_action,
    ...sheet.actionsByEconomy.reaction,
    ...sheet.actionsByEconomy.free,
    ...sheet.actionsByEconomy.special,
  ];
  const pinnedItems = allAvailable.filter((act) => pinnedIds.includes(act.id) && matchesFilter(act));
  if (pinnedItems.length === 0) return null;
  return (
    <section className="card action-economy__card">
      <div className="card-header">
        <div className="forge-section-label action-economy__muted-label">
          ★ PINNED FAVORITES ({pinnedItems.length})
        </div>
      </div>
      {pinnedItems.map(renderActivityRow)}
    </section>
  );
})()}

{
ECONOMY_SECTIONS.map(({ key, label }) => {
  const pool =
    key === 'free'
      ? [...sheet.actionsByEconomy.free, ...sheet.actionsByEconomy.special]
      : sheet.actionsByEconomy[key];
  const items = pool.filter((act) => matchesFilter(act));
  return (
    <section key={key} className="card">
      <div className="card-header">
        <div className="forge-section-label">
          {label.toUpperCase()} ({items.length})
        </div>
      </div>
      {items.length === 0 ? (
        <div className="action-economy__div">No matching actions.</div>
      ) : (
        items.map(renderActivityRow)
      )}
    </section>
  );
})}
    </>
  );
}
