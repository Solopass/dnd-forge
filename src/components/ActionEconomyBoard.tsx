import { handleRovingKeys } from '../lib/roving-keys';
import { Fragment, ReactNode, useState } from 'react';
import { RawCharacterState, ResolvedActivity, ResolvedCharacterSheet } from '../types/character';
import { ActiveBuffState, RollMode } from '../types/core';
import type { RollCheckInput } from '../state/store/activities';
import { UiMode } from '../engine/ui-mode';
import type { ActiveEffect } from '../types/combat';
import { BackpackIcon, BookIcon, HeartIcon, ScrollIcon, SparklesIcon, SwordsIcon } from './Icons';
import { InventoryHub } from './InventoryHub';
import { CampaignRecord } from '../types/campaign';
import { ItemCategory } from '../types/compendium';
import { countFeatsToChoose } from '../engine/feat-choices';
import { useActionListState } from './sheet/action-list';
import { ActionToolbarBlock } from './sheet/ActionToolbarBlock';
import { SpellsBlock } from './sheet/SpellsBlock';
import { ActionListBlock } from './sheet/ActionListBlock';
import { FeaturesBlock } from './sheet/FeaturesBlock';

import type { BlockSize, CenterSectionId } from '../types/column-layout';
import { CENTER_IDS, CENTER_LABELS } from '../engine/column-layout';

export { useButtonName } from './sheet/action-list';

const DEFAULT_SECTIONS: Record<UiMode, ReadonlyArray<{ id: CenterSectionId; size?: BlockSize }>> = {
  classic: CENTER_IDS.classic.map((id) => ({ id })),
  unified: CENTER_IDS.unified.map((id) => ({ id })),
};

export interface ActionEconomyBoardProps {
  sheet: ResolvedCharacterSheet;
  rawChar?: RawCharacterState;
  layoutVariant?: UiMode;
  rollMode: RollMode;
  onChangeRollMode: (mode: RollMode) => void;
  onTriggerActivity: (activity: ResolvedActivity, slotLevelOverride?: number, asRitual?: boolean) => void;
  onRollInlineExpression: (label: string, expression: string) => void;
  onToggleEquipped?: (itemId: string) => void;
  onTogglePrepared?: (itemId: string) => void;
  onToggleAttuned?: (itemId: string) => void;
  onAdjustResource?: (poolId: string, delta: number) => void;
  onOpenGearDrawer?: () => void;
  onOpenBuilderDrawer?: () => void;
  activeBuffs?: ActiveBuffState;
  /** Encounter effects, so a character blessed by someone else still gets the Bless toggle. */
  activeEffects?: readonly ActiveEffect[];
  flankingRule?: 'off' | 'advantage' | 'plus2';
  onToggleBuff?: (key: keyof ActiveBuffState) => void;
  /** Rider toggles other than Bless / Rage / Sneak, and the handlers for the rider buttons. */
  activeRiders?: Record<string, boolean>;
  onToggleRider?: (id: string) => void;
  /** Switches a spell's sheet effect (Shield of Faith +2 AC...) on or off. */
  onToggleSpellEffect?: (itemId: string) => void;
  onSpendRider?: (riderId: string, slotLevel: number) => void;
  onDash?: () => void;
  onRollCheck?: (input: RollCheckInput) => void;
  campaign?: CampaignRecord | null;
  onUpdateQuantity?: (itemId: string, delta: number) => void;
  onLog?: (message: string, tone?: 'info' | 'warn') => void;
  onUpdateContainer?: (itemId: string, container: string) => void;
  onUpdateCurrency?: (coin: 'cp' | 'sp' | 'ep' | 'gp' | 'pp', value: number) => void;
  onSimplifyCurrency?: () => void;
  onDepositToPartyStash?: (itemId: string) => void;
  onClaimPartyStashItem?: (stashId: string) => void;
  onUpdatePartyStashQuantity?: (stashId: string, delta: number) => void;
  onAddPartyStashItem?: (name: string, category: ItemCategory, quantity: number) => void;
  onInspectItem?: (itemId: string) => void;
  inspectedItemId?: string | null;
  onOpenCompendium?: (category: ItemCategory) => void;
  /** Editable Description panel and Companions panel (built once in app/panels.tsx); shown as tabs in the classic layout and as sections in the unified one. */
  descriptionNode?: ReactNode;
  companionsNode?: ReactNode;
  /** Quick-roll macro buttons (built once in app/panels.tsx); shown at the top of the actions list. */
  macroNode?: ReactNode;
  /** "Concentrating: <spell>" chip, built once in panels.tsx; drawn first in the buff row. */
  concentrationNode?: ReactNode;
  /** Classic: the "Actions & Sheet / Active Battlemap / Auto" pills, drawn beside the section tabs (they wrap below when there is no room). */
  stageNode?: ReactNode;
  /** The centre sections to show, in order (from the column layout). Default: all of them in the usual order. */
  centerSections?: ReadonlyArray<{ id: CenterSectionId; size?: BlockSize }>;
}

/** The centre column of Classic and Unified: a composition of the shared sheet blocks (`./sheet/`). */
export function ActionEconomyBoard({
  sheet,
  rawChar,
  layoutVariant = 'classic',
  rollMode,
  onChangeRollMode,
  onTriggerActivity,
  onRollInlineExpression,
  onToggleEquipped,
  onTogglePrepared,
  onToggleAttuned,
  onAdjustResource,
  onOpenGearDrawer,
  onOpenBuilderDrawer,
  activeBuffs,
  activeEffects,
  flankingRule = 'off',
  onToggleBuff,
  activeRiders,
  onToggleRider,
  onToggleSpellEffect,
  onSpendRider,
  onDash,
  onRollCheck,
  campaign,
  onUpdateQuantity,
  onUpdateContainer,
  onUpdateCurrency,
  onSimplifyCurrency,
  onDepositToPartyStash,
  onClaimPartyStashItem,
  onUpdatePartyStashQuantity,
  onAddPartyStashItem,
  onInspectItem,
  inspectedItemId,
  onOpenCompendium,
  onLog,
  descriptionNode,
  companionsNode,
  macroNode,
  concentrationNode,
  stageNode,
  centerSections,
}: ActionEconomyBoardProps) {
  const [chosenTab, setBeyondTab] = useState<CenterSectionId>('actions');
  const list = useActionListState(sheet.id, onLog);
  const featsToChoose = countFeatsToChoose(rawChar?.items ?? [], rawChar?.featChoices);

  const sections = centerSections ?? DEFAULT_SECTIONS[layoutVariant];
  const sizeOf = (id: CenterSectionId) => sections.find((s) => s.id === id)?.size ?? 'normal';
  // a tab that was hidden in Customize falls back to the first one that is left
  const beyondTab: CenterSectionId = sections.some((s) => s.id === chosenTab) ? chosenTab : (sections[0]?.id ?? 'actions');
  /** Small / Large sections get a wrapper that carries the zoom; Normal adds nothing to the page. */
  const sized = (id: CenterSectionId, node: ReactNode) =>
    sizeOf(id) === 'normal' ? node : (
      <div key={id} className="center-section" data-block-size={sizeOf(id)}>
        {node}
      </div>
    );

  const toolbar = (
    <ActionToolbarBlock
      sheet={sheet}
      rawChar={rawChar}
      list={list}
      layoutVariant={layoutVariant}
      rollMode={rollMode}
      onChangeRollMode={onChangeRollMode}
      activeBuffs={activeBuffs}
      activeEffects={activeEffects}
      flankingRule={flankingRule}
      onToggleBuff={onToggleBuff}
      activeRiders={activeRiders}
      onToggleRider={onToggleRider}
      onToggleSpellEffect={onToggleSpellEffect}
      onSpendRider={onSpendRider}
      onDash={onDash}
      onOpenCompendium={onOpenCompendium}
      concentrationNode={concentrationNode}
      macroNode={macroNode}
    />
  );
  const actionList = (
    <ActionListBlock
      sheet={sheet}
      list={list}
      onTriggerActivity={onTriggerActivity}
      onRollInlineExpression={onRollInlineExpression}
      onInspectItem={onInspectItem}
      inspectedItemId={inspectedItemId}
    />
  );

  const tabIcons: Record<CenterSectionId, ReactNode> = {
    actions: <SwordsIcon size={13} />,
    spells: <SparklesIcon size={13} />,
    inventory: <BackpackIcon size={13} />,
    features: <ScrollIcon size={13} />,
    description: <BookIcon size={13} />,
    companions: <HeartIcon size={13} />,
  };

  const classicBody = (): ReactNode => {
    switch (beyondTab) {
      case 'actions':
        return (
          <>
            {toolbar}
            {actionList}
          </>
        );
      case 'spells':
        return (
          <>
            {toolbar}
            <SpellsBlock
              sheet={sheet}
              rawChar={rawChar}
              list={list}
              onTriggerActivity={onTriggerActivity}
              onRollInlineExpression={onRollInlineExpression}
              onTogglePrepared={onTogglePrepared}
              onAdjustResource={onAdjustResource}
              onInspectItem={onInspectItem}
              inspectedItemId={inspectedItemId}
              onOpenCompendium={onOpenCompendium}
            />
          </>
        );
      case 'inventory':
        return rawChar ? (
          <section className="card forge-stack">
            <InventoryHub
              mode="both"
              characterName={rawChar.name}
              items={rawChar.items}
              currency={rawChar.currency}
              attunementCount={sheet.attunementCount}
              carry={sheet.carry}
              carryBreakdown={sheet.breakdowns['carry.capacity']}
              campaign={campaign ?? null}
              onToggleEquipped={onToggleEquipped ?? (() => {})}
              onToggleAttuned={onToggleAttuned ?? (() => {})}
              onUpdateQuantity={onUpdateQuantity ?? (() => {})}
              onUpdateContainer={onUpdateContainer}
              onUpdateCurrency={onUpdateCurrency}
              onSimplifyCurrency={onSimplifyCurrency}
              onDepositToPartyStash={onDepositToPartyStash}
              onClaimPartyStashItem={onClaimPartyStashItem}
              onUpdatePartyStashQuantity={onUpdatePartyStashQuantity}
              onAddPartyStashItem={onAddPartyStashItem}
              onOpenGearDrawer={onOpenGearDrawer}
              onInspectItem={onInspectItem}
              inspectedItemId={inspectedItemId}
              onOpenCompendium={onOpenCompendium}
            />
          </section>
        ) : null;
      case 'features':
        return (
          <FeaturesBlock
            sheet={sheet}
            rawChar={rawChar}
            onRollCheck={onRollCheck}
            onRollInlineExpression={onRollInlineExpression}
            onInspectItem={onInspectItem}
            inspectedItemId={inspectedItemId}
            onOpenBuilderDrawer={onOpenBuilderDrawer}
          />
        );
      case 'description':
        return descriptionNode;
      case 'companions':
        return companionsNode;
    }
  };

  return (
    <main className="pane" aria-label="Action Economy Dashboard">
      {layoutVariant === 'classic' && (
        <div className="beyond-tabbar">
        <div
          className="beyond-tabs"
          role="tablist"
          aria-label="Character sheet sections"
          onKeyDown={(e) => handleRovingKeys(e, '[role="tab"]', { activate: true })}
        >
          {sections.map(({ id: key }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={beyondTab === key}
              tabIndex={beyondTab === key ? 0 : -1}
              className={`beyond-tab ${beyondTab === key ? 'active' : ''}`}
              onClick={() => setBeyondTab(key)}
            >
              {tabIcons[key]}
              <span>{CENTER_LABELS[key]}</span>
              {key === 'features' && featsToChoose > 0 && (
                <span className="badge badge--warn" data-testid="feats-to-choose" title={`${featsToChoose} to choose`}>{featsToChoose}<span className="beyond-tab__words"> to choose</span></span>
              )}
            </button>
          ))}
        </div>
        {stageNode}
        </div>
      )}

      {layoutVariant === 'classic' && sized(beyondTab, classicBody())}

      {layoutVariant === 'unified' &&
        sections.map(({ id }) => {
          if (id === 'actions') {
            return sized(
              id,
              <Fragment key={id}>
                {toolbar}
                {actionList}
              </Fragment>
            );
          }
          if (id === 'companions' && companionsNode) {
            return sized(
              id,
              <details key={id} className="card unified-extra">
                <summary className="forge-section-label clickable">COMPANIONS &amp; FAMILIARS</summary>
                {companionsNode}
              </details>
            );
          }
          if (id === 'description' && descriptionNode) {
            return sized(
              id,
              <details key={id} className="card unified-extra">
                <summary className="forge-section-label clickable">DESCRIPTION</summary>
                {descriptionNode}
              </details>
            );
          }
          return null;
        })}
    </main>
  );
}
