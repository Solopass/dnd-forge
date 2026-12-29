import type { ResolvedCharacterSheet } from '../../types/character';
import type { AbilityKey } from '../../types/core';
import type { RollCheckInput } from '../../state/store/activities';
import { exhaustionD20Penalty } from '../../engine/edition-rules';
import { breakdownText } from '../../engine/stat-breakdown';
import { BreakdownTrigger } from './StatBreakdown';
import { handleContextMenuKey, useContextMenu } from '../ContextMenuProvider';
import type { ContextMenuItem } from '../ContextMenu';

export interface AbilitiesBlockProps {
  sheet: ResolvedCharacterSheet;
  onRollCheck: (input: RollCheckInput) => void;
}

const ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Abilities and saving throws table. Content only (the parent draws the card). */
export function AbilitiesBlock({ sheet, onRollCheck }: AbilitiesBlockProps) {
  const contextMenu = useContextMenu();
  const exhaustionCheckPenalty = exhaustionD20Penalty(sheet.exhaustion, sheet.ruleset);
  return (
    <>
    <div className="card-header">
      <div className="forge-section-label">ABILITIES &amp; SAVING THROWS</div>
      <span className="badge">★ Proficient</span>
    </div>
    <div className="ability-matrix" role="table" aria-label="Abilities and saving throws">
      <div className="ability-matrix-head" role="row">
        <span role="columnheader">ABILITY</span>
        <span role="columnheader">SCR</span>
        <span role="columnheader">CHECK</span>
        <span role="columnheader">SAVE</span>
      </div>
      {ABILITIES.map((key) => {
        const ab = sheet.abilities[key];
        const checkMod = ab.modifier + exhaustionCheckPenalty;
        const modSign = checkMod >= 0 ? '+' : '';
        const saveSign = ab.save.final >= 0 ? '+' : '';
        const isSaveProf = ab.save.modifiers.some((m) => m.id.startsWith('save-prof-'));
        const fullName = key.toUpperCase();
        const buildAbilityItems = (): ContextMenuItem[] => [
          { key: 'g-ability', group: `${fullName} (${ab.score.final})` },
          {
            key: 'roll-check',
            label: `Roll ${fullName} check (${modSign}${checkMod})`,
            onSelect: () =>
              onRollCheck({
                label: `${fullName} Check`,
                modifier: checkMod,
                kind: 'ability',
                ability: key,
              }),
          },
          {
            key: 'roll-save',
            label: `Roll ${fullName} save (${saveSign}${ab.save.final})`,
            onSelect: () =>
              onRollCheck({
                label: `${fullName} Save`,
                modifier: ab.save.final,
                kind: 'save',
                ability: key,
              }),
          },
          {
            key: 'copy',
            label: `Copy ${fullName} summary`,
            onSelect: () => {
              try {
                void navigator.clipboard?.writeText(
                  `${fullName} ${ab.score.final} (check ${modSign}${checkMod}, save ${saveSign}${ab.save.final})`
                );
              } catch {
                // ignore clipboard failure
              }
            },
          },
        ];
        return (
          <div
            key={key}
            className="ability-matrix-row"
            role="row"
            onContextMenu={(e) => contextMenu.openFromEvent(e, `${fullName} actions`, buildAbilityItems())}
            onKeyDown={(e) => handleContextMenuKey(e, contextMenu, `${fullName} actions`, buildAbilityItems)}
          >
            <strong role="rowheader" className="vitals__strong">
              {fullName}
            </strong>
            <BreakdownTrigger
              breakdown={sheet.breakdowns[`ability.${key}`]}
              role="cell"
              className="badge tabular vitals__badge-2 bd-pin"
              ariaLabel={`${fullName} score ${ab.score.final}${sheet.breakdowns[`ability.${key}`] ? `. ${breakdownText(sheet.breakdowns[`ability.${key}`]!)}` : ''}`}
            >
              {ab.score.final}
            </BreakdownTrigger>
            <BreakdownTrigger breakdown={sheet.breakdowns[`check.${key}`]} pin={false}>
              <button
                type="button"
                role="cell"
                className="btn tabular"
                onClick={() =>
                  onRollCheck({
                    label: `${fullName} Check`,
                    modifier: checkMod,
                    kind: 'ability',
                    ability: key,
                  })
                }
                aria-label={`Roll ${fullName} check, ${modSign}${checkMod}`}
              >
                {modSign}{checkMod}
              </button>
            </BreakdownTrigger>
            <BreakdownTrigger breakdown={sheet.breakdowns[`save.${key}`]} pin={false}>
              <button
                type="button"
                role="cell"
                className={`btn tabular ${isSaveProf ? 'btn-primary' : ''}`}
                onClick={() =>
                  onRollCheck({
                    label: `${fullName} Save`,
                    modifier: ab.save.final,
                    kind: 'save',
                    ability: key,
                  })
                }
                aria-label={`Roll ${fullName} saving throw${isSaveProf ? ', proficient' : ''}, ${saveSign}${ab.save.final}`}
              >
                {isSaveProf ? '★ ' : ''}
                {saveSign}{ab.save.final}
              </button>
            </BreakdownTrigger>
          </div>
        );
      })}
    </div>
    </>
  );
}
