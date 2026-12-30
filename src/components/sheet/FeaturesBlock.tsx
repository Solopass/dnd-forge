import { listProficiencySources } from '../../engine/proficiency-ledger';
import type { RawCharacterState, ResolvedCharacterSheet } from '../../types/character';
import type { RollCheckInput } from '../../state/store/activities';
import { featChoiceSummary, featChoicesMissing } from '../../engine/feat-choices';
import { useOpenFeatChoices } from '../FeatChoicesContext';
import { TaggedDescription } from './action-list';
import { defaultIconForEntity } from '../../engine/icon-catalog';
import { EntityImage } from '../EntityImage';
import { handleContextMenuKey, useContextMenu } from '../ContextMenuProvider';
import { copyToClipboard, type ContextMenuItem } from '../ContextMenu';
import { handleInspectRowClick, inspectRowClass } from './inspect-row';

export interface FeaturesBlockProps {
  sheet: ResolvedCharacterSheet;
  rawChar?: RawCharacterState;
  onRollCheck?: (input: RollCheckInput) => void;
  onRollInlineExpression: (label: string, expression: string) => void;
  onInspectItem?: (itemId: string) => void;
  inspectedItemId?: string | null;
  onOpenBuilderDrawer?: () => void;
}

/** Features, feats, proficiencies, details and notes. */
export function FeaturesBlock({ sheet, rawChar, onRollCheck, onRollInlineExpression, onInspectItem, inspectedItemId, onOpenBuilderDrawer }: FeaturesBlockProps) {
  const contextMenu = useContextMenu();
  const openFeatChoices = useOpenFeatChoices();
  const sourceTitle = (type: 'armor' | 'weapon' | 'tool', name: string): string =>
    `Source: ${listProficiencySources(rawChar?.proficiencySources, type, name) ?? 'not recorded'}`;
  const featItems = (rawChar?.items ?? []).filter(
    (i) => i.category === 'feature' || i.category === 'feat' || i.category === 'infusion'
  );
  return (
    <section className="card forge-stack">
      <div className="card-header">
        <div className="forge-section-label">FEATURES, FEATS &amp; NOTES ({featItems.length})</div>
        {onOpenBuilderDrawer && (
          <button type="button" className="btn btn-primary" onClick={onOpenBuilderDrawer}>
            Open Character Builder
          </button>
        )}
      </div>
      <div className="pill-row">
        <span className="badge tabular">Proficiency +{sheet.proficiencyBonus.final}</span>
        <span className="badge tabular">Passive Perception {sheet.passivePerception}</span>
        <span className="badge tabular">Initiative {sheet.initiative.final >= 0 ? `+${sheet.initiative.final}` : sheet.initiative.final}</span>
        {rawChar?.xp !== undefined && (
          <span className="badge tabular">XP {rawChar.xp.toLocaleString()}</span>
        )}
        {rawChar?.details?.alignment && (
          <span className="badge">{rawChar.details.alignment}</span>
        )}
        {rawChar?.details?.size && (
          <span className="badge">{rawChar.details.size}</span>
        )}
      </div>
      {rawChar?.structuredProficiencies && (
        <div className="subpanel forge-stack action-economy__subpanel-2">
          <div className="forge-section-label">PROFICIENCIES &amp; LANGUAGES</div>
          {rawChar.structuredProficiencies.armor.length > 0 && (
            <div className="forge-row wrap gap-1">
              <span className="forge-muted text-sm">Armor:</span>
              {rawChar.structuredProficiencies.armor.map((a) => (
                <span key={a} className="badge" title={sourceTitle('armor', a)}>{a}</span>
              ))}
            </div>
          )}
          {rawChar.structuredProficiencies.weapons.length > 0 && (
            <div className="forge-row wrap gap-1">
              <span className="forge-muted text-sm">Weapons:</span>
              {rawChar.structuredProficiencies.weapons.map((w) => (
                <span key={w} className="badge" title={sourceTitle('weapon', w)}>{w}</span>
              ))}
            </div>
          )}
          {rawChar.structuredProficiencies.tools.length > 0 && (
            <div className="forge-row wrap gap-1">
              <span className="forge-muted text-sm">Tools:</span>
              {rawChar.structuredProficiencies.tools.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="pill"
                  title={`Roll ${t} check (+${sheet.proficiencyBonus.final} Prof + DEX). ${sourceTitle('tool', t)}`}
                  onClick={() =>
                    onRollCheck?.({
                      label: `${t} (Tool)`,
                      modifier: sheet.proficiencyBonus.final + sheet.abilities.dex.modifier,
                      kind: 'skill',
                    })
                  }
                >
                  🎲 {t}
                </button>
              ))}
            </div>
          )}
          {rawChar.structuredProficiencies.languages.length > 0 && (
            <div className="forge-row wrap gap-1">
              <span className="forge-muted text-sm">Languages:</span>
              {rawChar.structuredProficiencies.languages.map((l) => (
                <span key={l} className="badge">{l}</span>
              ))}
            </div>
          )}
        </div>
      )}
      {rawChar?.details &&
        Object.values(rawChar.details).some((v) => Boolean(v && v.trim())) && (
          <div className="subpanel forge-stack action-economy__subpanel-3">
            <div className="forge-section-label">CHARACTER DETAILS</div>
            <div className="pill-row text-sm">
              {rawChar.details.age && <span className="badge">Age: {rawChar.details.age}</span>}
              {rawChar.details.height && <span className="badge">Height: {rawChar.details.height}</span>}
              {rawChar.details.weight && <span className="badge">Weight: {rawChar.details.weight}</span>}
              {rawChar.details.eyes && <span className="badge">Eyes: {rawChar.details.eyes}</span>}
              {rawChar.details.skin && <span className="badge">Skin: {rawChar.details.skin}</span>}
              {rawChar.details.hair && <span className="badge">Hair: {rawChar.details.hair}</span>}
            </div>
            {rawChar.details.traits && <div className="text-md"><strong>Traits:</strong> {rawChar.details.traits}</div>}
            {rawChar.details.ideals && <div className="text-md"><strong>Ideals:</strong> {rawChar.details.ideals}</div>}
            {rawChar.details.bonds && <div className="text-md"><strong>Bonds:</strong> {rawChar.details.bonds}</div>}
            {rawChar.details.flaws && <div className="text-md"><strong>Flaws:</strong> {rawChar.details.flaws}</div>}
            {rawChar.details.allies && <div className="text-md"><strong>Allies:</strong> {rawChar.details.allies}</div>}
            {rawChar.details.backstory && <div className="text-md pre-wrap"><strong>Backstory:</strong> {rawChar.details.backstory}</div>}
          </div>
        )}
      {featItems.length === 0 ? (
        <div className="forge-muted">No class features or feats listed yet.</div>
      ) : (
        featItems.map((feat) => {
          const needsChoice = Boolean(
            openFeatChoices && feat.category === 'feat' && featChoicesMissing(feat.feat, rawChar?.featChoices?.[feat.id]).length > 0
          );
          const buildFeatMenu = (): ContextMenuItem[] => {
            const items: ContextMenuItem[] = [{ key: 'g-feat', group: feat.name }];
            if (needsChoice && openFeatChoices) {
              items.push({ key: 'choose', label: 'Choose feat options…', onSelect: () => openFeatChoices(feat.id) });
            }
            if (onInspectItem) {
              items.push({ key: 'inspect', label: 'Inspect details', onSelect: () => onInspectItem(feat.id) });
            }
            items.push({
              key: 'copy',
              label: 'Copy name',
              onSelect: () => copyToClipboard(feat.name),
            });
            return items;
          };
          return (
          <div
            key={feat.id}
            className={inspectRowClass('forge-list-row action-economy__list-row-2', Boolean(onInspectItem), inspectedItemId === feat.id)}
            onClick={onInspectItem ? (e) => handleInspectRowClick(e, () => onInspectItem(feat.id)) : undefined}
            onContextMenu={(e) => contextMenu.openFromEvent(e, `${feat.name} actions`, buildFeatMenu())}
            onKeyDown={(e) => handleContextMenuKey(e, contextMenu, `${feat.name} actions`, buildFeatMenu)}
          >
            <div className="forge-row gap-2 wrap">
              <EntityImage src={feat.imageUrl} icon={feat.icon ?? defaultIconForEntity(feat)} name={feat.name} category={feat.category} size="badge" />
              {onInspectItem ? (
                <button
                  type="button"
                  onClick={() => onInspectItem(feat.id)}
                  className="action-economy__button"
                  title="Open full details in right Inspector panel"
                >
                  <strong>{feat.name}</strong>
                </button>
              ) : (
                <strong>{feat.name}</strong>
              )}{' '}
              <span className="badge">{feat.category.toUpperCase()}</span>
              {feat.source && <span className="forge-muted text-sm"> • {feat.source}</span>}
              {featChoiceSummary(rawChar?.featChoices?.[feat.id]) && (
                <span className="badge" title="Your choices for this feat">{featChoiceSummary(rawChar?.featChoices?.[feat.id])}</span>
              )}
              {openFeatChoices && feat.category === 'feat' && featChoicesMissing(feat.feat, rawChar?.featChoices?.[feat.id]).length > 0 && (
                <button type="button" className="pill" onClick={() => openFeatChoices(feat.id)} title="This feat asks you to choose something">
                  Choose
                </button>
              )}
            </div>
            {feat.entries.length > 0 && (
              <div className="forge-muted text-md">
                <TaggedDescription actName={feat.name} text={feat.entries[0] ?? ''} onRollInlineExpression={onRollInlineExpression} />
              </div>
            )}
          </div>
          );
        })
      )}
      {rawChar?.notes && (rawChar.notes.proficiencies || rawChar.notes.bio || rawChar.notes.campaign) && (
        <div className="subpanel forge-stack action-economy__subpanel-4">
          <div className="forge-section-label">PROFICIENCIES &amp; NOTES</div>
          {rawChar.notes.proficiencies && (
            <div className="pre-wrap text-md">
              <strong>Proficiencies:</strong> {rawChar.notes.proficiencies}
            </div>
          )}
          {rawChar.notes.bio && (
            <div className="pre-wrap text-md">{rawChar.notes.bio}</div>
          )}
          {rawChar.notes.campaign && (
            <div className="pre-wrap text-md">{rawChar.notes.campaign}</div>
          )}
        </div>
      )}
    </section>
  );
}
