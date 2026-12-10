import type { ActionEconomyBoardProps } from '../ActionEconomyBoard';
import { useActionListState } from './action-list';
import { ActionToolbarBlock } from './ActionToolbarBlock';
import { ActionListBlock } from './ActionListBlock';
import { SpellsBlock } from './SpellsBlock';

export type SheetBoardProps = Omit<ActionEconomyBoardProps, 'layoutVariant'>;

/** Toolbar plus action list as one self-contained block (own filter / search state): the Modular "actions" widget. */
export function ActionsPanel(props: SheetBoardProps) {
  const list = useActionListState(props.sheet.id, props.onLog);
  return (
    <div className="forge-stack">
      <ActionToolbarBlock {...props} list={list} layoutVariant="modular" />
      <ActionListBlock {...props} list={list} />
    </div>
  );
}

/** The spellcasting block on its own (own state): the Modular "spells" widget. */
export function SpellsPanel(props: SheetBoardProps) {
  const list = useActionListState(props.sheet.id, props.onLog);
  return <SpellsBlock {...props} list={list} />;
}
