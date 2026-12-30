import type { ResolvedActivity, ResolvedCharacterSheet } from '../../types/character';
import { findReactionPrompts } from '../../engine/reactions';
import { ActivityRow, ECONOMY_SECTIONS, type ActionListState } from './action-list';

export interface ActionListBlockProps {
  sheet: ResolvedCharacterSheet;
  list: ActionListState;
  onTriggerActivity: (activity: ResolvedActivity, slotLevelOverride?: number, asRitual?: boolean) => void;
  onRollInlineExpression: (label: string, expression: string) => void;
  onInspectItem?: (itemId: string) => void;
  inspectedItemId?: string | null;
}

/** Macros, pinned favorites and the Actions / Bonus Actions / Reactions / Free sections. */
export function ActionListBlock({ sheet, list, onTriggerActivity, onRollInlineExpression, onInspectItem, inspectedItemId }: ActionListBlockProps) {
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
      inspectedItemId={inspectedItemId}
    />
  );
  return (
    <>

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
    <section key={key} className="card" data-economy={key}>
      <div className="card-header">
        <div className="forge-section-label">
          {label.toUpperCase()} ({items.length})
        </div>
      </div>
      {key === 'reaction' && items.length > 0 && (() => {
        const prompts = findReactionPrompts({
          actionsByEconomy: { ...sheet.actionsByEconomy, reaction: items },
        }).filter((p) => p.trigger !== 'custom');
        if (prompts.length === 0) return null;
        return (
          <div className="action-economy__div muted-label">
            Triggers: {prompts.map((p) => `${p.activity.name} — ${p.hint}`).join(' • ')}
          </div>
        );
      })()}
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
