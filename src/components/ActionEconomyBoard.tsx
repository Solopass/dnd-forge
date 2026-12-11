import { handleRovingKeys } from '../lib/roving-keys';
import { ReactNode, useState } from 'react';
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

export { useButtonName } from './sheet/action-list';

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
  onAddPartyStashItem?: (name: string, category: ItemCategory, quantity: number) => void;
  onInspectItem?: (itemId: string) => void;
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
  onAddPartyStashItem,
  onInspectItem,
  onOpenCompendium,
  onLog,
  descriptionNode,
  companionsNode,
  macroNode,
  concentrationNode,
  stageNode,
}: ActionEconomyBoardProps) {
  const [beyondTab, setBeyondTab] = useState<'actions' | 'spells' | 'inventory' | 'features' | 'description' | 'companions'>('actions');
  const list = useActionListState(sheet.id, onLog);
  const featsToChoose = countFeatsToChoose(rawChar?.items ?? [], rawChar?.featChoices);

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
          {(
            [
              ['actions', 'Actions', <SwordsIcon key="i-a" size={13} />],
              ['spells', 'Spells', <SparklesIcon key="i-s" size={13} />],
              ['inventory', 'Inventory', <BackpackIcon key="i-i" size={13} />],
              ['features', 'Features & Notes', <ScrollIcon key="i-f" size={13} />],
              ['description', 'Description', <BookIcon key="i-d" size={13} />],
              ['companions', 'Companions', <HeartIcon key="i-c" size={13} />],
            ] as const
          ).map(([key, label, icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={beyondTab === key}
              tabIndex={beyondTab === key ? 0 : -1}
              className={`beyond-tab ${beyondTab === key ? 'active' : ''}`}
              onClick={() => setBeyondTab(key)}
            >
              {icon}
              <span>{label}</span>
              {key === 'features' && featsToChoose > 0 && (
                <span className="badge badge--warn" data-testid="feats-to-choose" title={`${featsToChoose} to choose`}>{featsToChoose}<span className="beyond-tab__words"> to choose</span></span>
              )}
            </button>
          ))}
        </div>
        {stageNode}
        </div>
      )}

      {(layoutVariant === 'unified' || beyondTab === 'actions' || beyondTab === 'spells') && (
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
      )}

      {layoutVariant === 'classic' && beyondTab === 'spells' && (
        <SpellsBlock
          sheet={sheet}
          rawChar={rawChar}
          list={list}
          onTriggerActivity={onTriggerActivity}
          onRollInlineExpression={onRollInlineExpression}
          onTogglePrepared={onTogglePrepared}
          onAdjustResource={onAdjustResource}
          onInspectItem={onInspectItem}
          onOpenCompendium={onOpenCompendium}
        />
      )}

      {layoutVariant === 'classic' && beyondTab === 'inventory' && rawChar && (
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
            onAddPartyStashItem={onAddPartyStashItem}
            onOpenGearDrawer={onOpenGearDrawer}
            onInspectItem={onInspectItem}
            onOpenCompendium={onOpenCompendium}
          />
        </section>
      )}

      {layoutVariant === 'classic' && beyondTab === 'features' && (
        <FeaturesBlock
          sheet={sheet}
          rawChar={rawChar}
          onRollCheck={onRollCheck}
          onRollInlineExpression={onRollInlineExpression}
          onInspectItem={onInspectItem}
          onOpenBuilderDrawer={onOpenBuilderDrawer}
        />
      )}

      {layoutVariant === 'classic' && beyondTab === 'description' && descriptionNode}
      {layoutVariant === 'classic' && beyondTab === 'companions' && companionsNode}

      {(layoutVariant === 'unified' || beyondTab === 'actions') && (
        <ActionListBlock
          sheet={sheet}
          list={list}
          onTriggerActivity={onTriggerActivity}
          onRollInlineExpression={onRollInlineExpression}
          onInspectItem={onInspectItem}
        />
      )}

      {layoutVariant === 'unified' && companionsNode && (
        <details className="card unified-extra">
          <summary className="forge-section-label clickable">COMPANIONS &amp; FAMILIARS</summary>
          {companionsNode}
        </details>
      )}
      {layoutVariant === 'unified' && descriptionNode && (
        <details className="card unified-extra">
          <summary className="forge-section-label clickable">DESCRIPTION</summary>
          {descriptionNode}
        </details>
      )}
    </main>
  );
}
