import { useMemo } from 'react';
import { backgroundAbilityPoints, creationSlotLevels, type BackgroundPointsMode, type CreationSlotPick } from '../engine/creation-feats';
import { getEditionRule } from '../engine/edition-rules';
import { featOptions } from '../engine/feats';
import { featChoiceSpec } from '../engine/feat-choices';
import type { BackgroundPreset } from '../engine/backgrounds';
import type { FeatChoices, RawCharacterState } from '../types/character';
import type { CompendiumEntity } from '../types/compendium';
import type { AbilityKey } from '../types/core';
import { FeatChoicesSection } from './FeatChoicesSection';

export interface CreationFeatsState {
  mode: BackgroundPointsMode;
  plusTwo?: AbilityKey;
  plusOne?: AbilityKey;
  originChoices: FeatChoices;
  slots: CreationSlotPick[];
}

export const EMPTY_CREATION_FEATS: CreationFeatsState = { mode: 'two_one', originChoices: {}, slots: [] };

interface Props {
  ruleset: RawCharacterState['ruleset'];
  background: BackgroundPreset;
  /** The character as it would be built without any feats (for prerequisites and choices). */
  preview: RawCharacterState;
  pool: readonly CompendiumEntity[];
  slotLevels: number[];
  onList: (spell: CompendiumEntity, list: string) => boolean;
  value: CreationFeatsState;
  onChange: (next: CreationFeatsState) => void;
}

const ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** New Character: the 2024 background's ability points and origin feat, and a pick for each feat slot of the starting level. */
export function CreationFeatsSection({ ruleset, background, preview, pool, slotLevels, onList, value, onChange }: Props) {
  const origin = getEditionRule('originAbilityBonuses', ruleset) === 'background' ? background.origin : undefined;
  const originFeat = origin ? pool.find((e) => e.id === origin.featId) : undefined;
  const levels = creationSlotLevels(slotLevels, preview.classes.reduce((n, c) => n + c.level, 0));
  const options = useMemo(
    () => (levels.length > 0 ? featOptions(pool, preview, { slot: 'asi', totalLevel: preview.classes.reduce((n, c) => n + c.level, 0) }) : []),
    [pool, preview, levels.length, ruleset]
  );
  if (!origin && levels.length === 0) return null;
  const points = origin ? backgroundAbilityPoints(origin.abilities, value.mode, value.plusTwo, value.plusOne) : {};
  const setSlot = (i: number, pick: CreationSlotPick) => onChange({ ...value, slots: levels.map((_, n) => (n === i ? pick : value.slots[n] ?? { kind: 'asi' })) });
  return (
    <div className="card forge-stack">
      {origin && (
        <div className="forge-stack">
          <span className="forge-label">BACKGROUND ABILITY POINTS ({origin.abilities.map((a) => a.toUpperCase()).join(' / ')})</span>
          <div className="forge-grid-3">
            <select className="forge-input" aria-label="Background points" value={value.mode} onChange={(e) => onChange({ ...value, mode: e.target.value as BackgroundPointsMode })}>
              <option value="two_one">+2 and +1</option>
              <option value="one_each">+1 to all three</option>
            </select>
            {value.mode === 'two_one' && (
              <>
                <select
                  className="forge-input"
                  aria-label="Background +2"
                  value={value.plusTwo ?? ''}
                  onChange={(e) => {
                    const nextPlusTwo = (e.target.value || undefined) as AbilityKey | undefined;
                    onChange({
                      ...value,
                      plusTwo: nextPlusTwo,
                      plusOne: nextPlusTwo && nextPlusTwo === value.plusOne ? undefined : value.plusOne,
                    });
                  }}
                >
                  <option value="">+2 to...</option>
                  {origin.abilities.map((a) => <option key={a} value={a}>{a.toUpperCase()}</option>)}
                </select>
                <select className="forge-input" aria-label="Background +1" value={value.plusOne ?? ''} onChange={(e) => onChange({ ...value, plusOne: (e.target.value || undefined) as AbilityKey | undefined })}>
                  <option value="">+1 to...</option>
                  {origin.abilities.filter((a) => a !== value.plusTwo).map((a) => <option key={a} value={a}>{a.toUpperCase()}</option>)}
                </select>
              </>
            )}
          </div>
          <span className="forge-muted text-xs">
            {Object.keys(points).length === 0 ? 'No points picked yet.' : Object.entries(points).map(([a, n]) => `+${n} ${a.toUpperCase()}`).join(', ')}
          </span>
        </div>
      )}
      {originFeat?.feat && featChoiceSpec(originFeat.feat) && (
        <div className="forge-stack">
          <span className="forge-label">ORIGIN FEAT: {originFeat.name.toUpperCase()}</span>
          <FeatChoicesSection feat={originFeat.feat} sheet={preview} value={value.originChoices} onChange={(originChoices) => onChange({ ...value, originChoices })} spellPool={pool} onList={onList} />
        </div>
      )}
      {origin && originFeat && !featChoiceSpec(originFeat.feat) && <span className="forge-muted text-xs">Origin feat: {originFeat.name}.</span>}
      {levels.map((lvl, i) => {
        const pick: CreationSlotPick = value.slots[i] ?? { kind: 'asi' };
        const chosen = pick.kind === 'feat' ? options.find((o) => o.entity.id === pick.entityId)?.entity : undefined;
        return (
          <div key={lvl} className="forge-stack">
            <span className="forge-label">LEVEL {lvl}: ABILITY SCORE IMPROVEMENT OR FEAT</span>
            <div className="forge-grid-3">
              <select className="forge-input" aria-label={`Level ${lvl} slot`} value={pick.kind} onChange={(e) => setSlot(i, e.target.value === 'feat' ? { kind: 'feat', choices: {} } : { kind: 'asi' })}>
                <option value="asi">Ability scores (+2 total)</option>
                <option value="feat">Feat</option>
              </select>
              {pick.kind === 'asi' ? (
                <>
                  {(['first', 'second'] as const).map((k) => (
                    <select key={k} className="forge-input" aria-label={`Level ${lvl} ${k} ability`} value={pick[k] ?? ''} onChange={(e) => setSlot(i, { ...pick, [k]: (e.target.value || undefined) as AbilityKey | undefined })}>
                      <option value="">+1 to...</option>
                      {ABILITIES.map((a) => <option key={a} value={a}>{a.toUpperCase()}</option>)}
                    </select>
                  ))}
                </>
              ) : (
                <select className="forge-input" aria-label={`Level ${lvl} feat`} value={pick.entityId ?? ''} onChange={(e) => setSlot(i, { kind: 'feat', entityId: e.target.value || undefined, choices: {} })}>
                  <option value="">Choose a feat...</option>
                  {options.map((o) => (
                    <option key={o.entity.id} value={o.entity.id} disabled={!o.check.ok}>
                      {o.entity.name}{o.check.ok ? '' : ` (${o.check.reasons.join(', ')})`}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {pick.kind === 'feat' && chosen?.feat && featChoiceSpec(chosen.feat) && (
              <FeatChoicesSection feat={chosen.feat} sheet={preview} value={pick.choices} onChange={(choices) => setSlot(i, { ...pick, choices })} spellPool={pool} onList={onList} />
            )}
          </div>
        );
      })}
    </div>
  );
}
