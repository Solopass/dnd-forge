import { CombatantNode } from '../types/combat';
import { Activity } from '../types/compendium';
import { ModalDialog } from './ModalDialog';
import { MonsterStatblock } from './MonsterStatblock';

interface MonsterStatblockModalProps {
  combatant: CombatantNode | null;
  playerView: boolean;
  selectedTargetIds?: string[];
  onClose: () => void;
  onTriggerActivity: (combatantName: string, act: Activity, targetIds?: string[]) => void;
  onTargetAttack?: (attackerName: string, targetIds: string[], act: Activity) => void;
  onTargetSave?: (attackerName: string, targetIds: string[], act: Activity) => void;
  onAdjustLegendary: (combatantId: string, delta: number) => void;
  onToggleOrRollRecharge: (combatantId: string, abilityName: string, forceSpend?: boolean) => void;
}

export function MonsterStatblockModal({
  combatant,
  playerView,
  selectedTargetIds = [],
  onClose,
  onTriggerActivity,
  onTargetAttack,
  onTargetSave,
  onAdjustLegendary,
  onToggleOrRollRecharge,
}: MonsterStatblockModalProps) {
  if (!combatant) return null;
  return (
    <ModalDialog isOpen={Boolean(combatant)} onClose={onClose} title={`Statblock — ${combatant.name}`}>
      <MonsterStatblock
        combatant={combatant}
        playerView={playerView}
        selectedTargetIds={selectedTargetIds}
        onTriggerActivity={onTriggerActivity}
        onTargetAttack={onTargetAttack}
        onTargetSave={onTargetSave}
        onAdjustLegendary={onAdjustLegendary}
        onToggleOrRollRecharge={onToggleOrRollRecharge}
      />
    </ModalDialog>
  );
}
