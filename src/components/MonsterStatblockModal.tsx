import { CombatantNode } from '../types/combat';
import { Activity } from '../types/compendium';
import { ModalDialog } from './ModalDialog';
import { MonsterStatblock } from './MonsterStatblock';
import { useContextMenu } from './ContextMenuProvider';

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
  const contextMenu = useContextMenu();
  if (!combatant) return null;
  const hideStats = playerView && combatant.kind !== 'pc';
  return (
    <ModalDialog isOpen={Boolean(combatant)} onClose={onClose} title={`Statblock — ${combatant.name}`}>
      <div
        onContextMenu={(e) =>
          contextMenu.openFromEvent(e, `${combatant.name} statblock`, [
            { key: 'g-sb', group: combatant.name },
            {
              key: 'copy-name',
              label: 'Copy name',
              onSelect: () => {
                try {
                  void navigator.clipboard?.writeText(combatant.name);
                } catch {
                  // ignore clipboard failure
                }
              },
            },
            ...(hideStats
              ? []
              : [
                  {
                    key: 'copy-summary',
                    label: 'Copy stat summary',
                    onSelect: () => {
                      try {
                        void navigator.clipboard?.writeText(
                          `${combatant.name} (${combatant.size ?? 'medium'}) — AC ${combatant.ac}, HP ${combatant.hp.current}/${combatant.hp.max}`
                        );
                      } catch {
                        // ignore clipboard failure
                      }
                    },
                  },
                ]),
          ])
        }
      >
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
      </div>
    </ModalDialog>
  );
}
