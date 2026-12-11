import type { ResolvedCharacterSheet, WildShapeForm } from '../types/character';
import type { RecoveryTrigger } from '../types/core';
import type { RestPreviews } from '../engine/change-summary';
import type { UiMode } from '../engine/ui-mode';
import type { RollCheckInput } from '../state/store/activities';
import { HpBlock } from './sheet/HpBlock';
import { RestBlock } from './sheet/RestBlock';
import { ConditionsBlock } from './sheet/ConditionsBlock';
import { AbilitiesBlock } from './sheet/AbilitiesBlock';
import { ResourcesBlock } from './sheet/ResourcesBlock';
import { SkillsBlock } from './sheet/SkillsBlock';
import type { BlockSize, SheetBlockId } from '../types/column-layout';

export interface VitalsColumnProps {
  sheet: ResolvedCharacterSheet;
  layoutVariant?: UiMode;
  /** Which blocks to show, in order (from the column layout). Default: the whole sheet in the usual order. */
  blocks?: ReadonlyArray<{ id: SheetBlockId; size?: BlockSize }>;
  /** Accessible name of the column; the right-hand column has its own. */
  ariaLabel?: string;
  /** Classic with the top strip showing: the strip already has the name and AC, so this card leaves them out. */
  identityInStrip?: boolean;
  /** Druids, Wild Shape, or a shape-changing spell (Polymorph, True Polymorph, Shapechange). */
  canWildShape?: boolean;
  onAdjustHp: (delta: number) => void;
  onSetTempHp: (temp: number) => void;
  onSetExhaustion: (level: number) => void;
  onUpdateDeathSaves: (kind: 'successes' | 'failures', count: number) => void;
  onRollDeathSave: () => void;
  onToggleInspiration: () => void;
  onToggleDefense: (kind: 'resistances' | 'immunities' | 'vulnerabilities', damageType: string) => void;
  onEnterWildShape: (form: WildShapeForm) => void;
  onRevertWildShape: () => void;
  onAdjustResource: (poolId: string, delta: number) => void;
  onAddResource: (name: string, max: number, recovery: RecoveryTrigger) => void;
  onSetAcOverride: (val: number | null) => void;
  onRollCheck: (input: RollCheckInput) => void;
  onRollInitiative: () => void;
  onToggleCondition: (cond: string) => void;
  onTakeRest: (type: 'short_rest' | 'long_rest') => void;
  onOpenShortRest?: () => void;
  /** What each rest would restore, shown under the rest buttons. */
  restPreview?: RestPreviews;
  onSpendHitDie: () => void;
  onUpdateSenses?: (patch: { darkvision?: number; blindsight?: number; tremorsense?: number; truesight?: number }) => void;
  onUpdateSpeeds?: (patch: { walk?: number; fly?: number; swim?: number; climb?: number; burrow?: number }) => void;
}

const DEFAULT_BLOCKS = (variant: UiMode): Array<{ id: SheetBlockId; size?: BlockSize }> =>
  (['hp', 'abilities', 'resources', 'skills'] as const).filter((id) => !(variant === 'classic' && id === 'abilities')).map((id) => ({ id }));

/** A column of the sheet blocks (`./sheet/`): Classic and Unified use one on the left and, when the player moves blocks over, one on the right. */
export function VitalsColumn(props: VitalsColumnProps) {
  const { sheet, layoutVariant = 'classic' } = props;
  const isUnified = layoutVariant === 'unified';
  const entries = props.blocks ?? DEFAULT_BLOCKS(layoutVariant);
  const render = (id: SheetBlockId) => {
    switch (id) {
      case 'hp':
        return (
          <>
            <HpBlock {...props} layoutVariant={layoutVariant} />
            <RestBlock onTakeRest={props.onTakeRest} onOpenShortRest={props.onOpenShortRest} onSpendHitDie={props.onSpendHitDie} restPreview={props.restPreview} />
            <ConditionsBlock {...props} />
          </>
        );
      case 'abilities':
        return <AbilitiesBlock sheet={sheet} onRollCheck={props.onRollCheck} />;
      case 'resources':
        return (
          <ResourcesBlock
            sheet={sheet}
            layoutVariant={layoutVariant}
            onAdjustResource={props.onAdjustResource}
            onAddResource={props.onAddResource}
          />
        );
      case 'skills':
        return <SkillsBlock sheet={sheet} layoutVariant={layoutVariant} onRollCheck={props.onRollCheck} />;
    }
  };
  return (
    <aside className={`pane ${isUnified ? 'unified-vitals-pane' : ''}`} aria-label={props.ariaLabel ?? 'Character Vitals'}>
      {entries.map((e) => (
        <div key={e.id} className="card" data-sheet-block={e.id} data-block-size={e.size && e.size !== 'normal' ? e.size : undefined}>
          {render(e.id)}
        </div>
      ))}
    </aside>
  );
}
