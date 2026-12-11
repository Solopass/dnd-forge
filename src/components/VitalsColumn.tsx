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

export interface VitalsColumnProps {
  sheet: ResolvedCharacterSheet;
  layoutVariant?: UiMode;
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

/** The left column of Classic and Unified: a composition of the shared sheet blocks (`./sheet/`). */
export function VitalsColumn(props: VitalsColumnProps) {
  const { sheet, layoutVariant = 'classic' } = props;
  const isUnified = layoutVariant === 'unified';
  return (
    <aside className={`pane ${isUnified ? 'unified-vitals-pane' : ''}`} aria-label="Character Vitals">
      <div className="card">
        <HpBlock {...props} layoutVariant={layoutVariant} />
        <RestBlock onTakeRest={props.onTakeRest} onOpenShortRest={props.onOpenShortRest} onSpendHitDie={props.onSpendHitDie} restPreview={props.restPreview} />
        <ConditionsBlock {...props} />
      </div>

      {layoutVariant !== 'classic' && (
        <div className="card">
          <AbilitiesBlock sheet={sheet} onRollCheck={props.onRollCheck} />
        </div>
      )}

      <div className="card">
        <ResourcesBlock
          sheet={sheet}
          layoutVariant={layoutVariant}
          onAdjustResource={props.onAdjustResource}
          onAddResource={props.onAddResource}
        />
      </div>

      <div className="card">
        <SkillsBlock sheet={sheet} layoutVariant={layoutVariant} onRollCheck={props.onRollCheck} />
      </div>
    </aside>
  );
}
