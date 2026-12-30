import { useEffect, useState } from 'react';
import { CombatantNode } from '../types/combat';
import { Activity } from '../types/compendium';
import { ModalDialog } from './ModalDialog';
import { MonsterStatblock } from './MonsterStatblock';
import { useContextMenu } from './ContextMenuProvider';
import { copyToClipboard } from './ContextMenu';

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
  onShowToTable?: (combatant: CombatantNode, caption?: string) => void;
  onHideReveal?: () => void;
  isRevealShown?: boolean;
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
  onShowToTable,
  onHideReveal,
  isRevealShown = false,
}: MonsterStatblockModalProps) {
  const contextMenu = useContextMenu();
  const [revealCaption, setRevealCaption] = useState('');
  useEffect(() => {
    setRevealCaption('');
  }, [combatant?.id]);
  if (!combatant) return null;
  const hideStats = playerView && combatant.kind !== 'pc';
  const canShowToTable = !playerView && combatant.kind !== 'pc' && Boolean(onShowToTable);
  return (
    <ModalDialog isOpen={Boolean(combatant)} onClose={onClose} title={`Statblock — ${combatant.name}`}>
      <div
        className="forge-stack"
        onContextMenu={(e) =>
          contextMenu.openFromEvent(e, `${combatant.name} statblock`, [
            { key: 'g-sb', group: combatant.name },
            {
              key: 'copy-name',
              label: 'Copy name',
              onSelect: () => copyToClipboard(combatant.name),
            },
            ...(canShowToTable
              ? [
                  {
                    key: 'show-table',
                    label: 'Show to Table',
                    onSelect: () => onShowToTable?.(combatant),
                  },
                ]
              : []),
            ...(hideStats
              ? []
              : [
                  {
                    key: 'copy-summary',
                    label: 'Copy stat summary',
                    onSelect: () =>
                      copyToClipboard(
                        `${combatant.name} (${combatant.size ?? 'medium'}) — AC ${combatant.ac}, HP ${combatant.hp.current}/${combatant.hp.max}`
                      ),
                  },
                ]),
          ])
        }
      >
        {canShowToTable && (
          <div className="forge-row wrap gap-2">
            <input
              type="text"
              className="forge-input flex-1"
              aria-label="Reveal card caption"
              placeholder="Optional teaser caption (spoiler-free)…"
              value={revealCaption}
              onChange={(e) => setRevealCaption(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              onClick={() => onShowToTable?.(combatant, revealCaption.trim() || undefined)}
              title="Broadcast a spoiler-free reveal card (name, portrait, optional caption) to Player Display and Live Table"
            >
              Show to Table
            </button>
            {isRevealShown && onHideReveal && (
              <button
                type="button"
                className="btn"
                onClick={onHideReveal}
              >
                Hide Reveal
              </button>
            )}
          </div>
        )}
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
