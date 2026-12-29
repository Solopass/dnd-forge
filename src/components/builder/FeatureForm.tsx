import type { FeatureDraft, FieldErrors } from '../../engine/entity-builder';
import { FEAT_TYPES } from '../../engine/content-vocabulary';
import type { AbilityKey } from '../../types/core';
import { AreaField, CheckField, SelectField, TextField } from './fields';
import { MediaFields } from './MediaFields';
import { RiderSection } from './RiderSection';

interface Props {
  draft: FeatureDraft;
  errors: FieldErrors;
  onChange: (next: FeatureDraft) => void;
}

/** A class feature or feat: name, text and an optional class button. */
const ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const TYPE_LABEL: Record<(typeof FEAT_TYPES)[number], string> = { origin: 'Origin feat', general: 'General feat', fighting_style: 'Fighting style', epic_boon: 'Epic boon', other: 'Other' };

export function FeatureForm({ draft, errors, onChange }: Props) {
  const set = (patch: Partial<FeatureDraft>) => onChange({ ...draft, ...patch });
  const setFeat = (patch: Partial<FeatureDraft['feat']>) => set({ feat: { ...draft.feat, ...patch } });
  return (
    <div className="forge-stack">
      <div className="card forge-stack">
        <div className="forge-grid-3">
          <TextField label="Name" value={draft.name} onChange={(name) => set({ name })} error={errors.name} placeholder="Storm Fury" />
          <SelectField
            label="Kind"
            value={draft.category}
            options={[
              { value: 'feature', label: 'Class feature' },
              { value: 'feat', label: 'Feat' },
            ]}
            onChange={(category) => set({ category })}
          />
        </div>
      </div>
      {draft.category === 'feat' && (
        <div className="card forge-stack">
          <span className="forge-label">FEAT RULES</span>
          <div className="forge-grid-3">
            <SelectField label="Feat type" value={draft.feat.type} options={FEAT_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} onChange={(type) => setFeat({ type })} />
            <TextField label="Prerequisite" value={draft.feat.prerequisite} onChange={(prerequisite) => setFeat({ prerequisite })} placeholder="Level 4+, Strength or Dexterity 13" hint="Read as data when it can be; shown as the reason otherwise." />
            <CheckField label="Can be taken more than once" checked={draft.feat.repeatable} onChange={(repeatable) => setFeat({ repeatable })} />
          </div>
          <div className="forge-grid-3">
            <TextField label="Ability points to hand out" value={draft.feat.abilityPoints} onChange={(abilityPoints) => setFeat({ abilityPoints })} error={errors['feat.abilityPoints']} placeholder="1" tabular />
            <TextField label="Skills to pick" value={draft.feat.skillsChoose} onChange={(skillsChoose) => setFeat({ skillsChoose })} error={errors['feat.skillsChoose']} placeholder="2" tabular />
          </div>
          {draft.feat.abilityPoints.trim() && (
            <div className="forge-row" role="group" aria-label="Abilities the points may go to">
              {ABILITIES.map((a) => (
                <CheckField key={a} label={a.toUpperCase()} checked={draft.feat.abilityFrom.includes(a)} onChange={(on) => setFeat({ abilityFrom: on ? [...draft.feat.abilityFrom, a] : draft.feat.abilityFrom.filter((x) => x !== a) })} />
              ))}
              {errors['feat.abilityFrom'] && <span className="builder-error" role="alert">{errors['feat.abilityFrom']}</span>}
            </div>
          )}
        </div>
      )}
      <RiderSection rider={draft.rider} errors={errors} fallbackLabel={draft.name} onChange={(rider) => set({ rider })} />
      <AreaField label="Description" rows={5} value={draft.description} onChange={(description) => set({ description })} placeholder="What the feature does. A new line starts a new paragraph." />
      <MediaFields
        name={draft.name}
        category={draft.category}
        imageUrl={draft.imageUrl}
        artCredit={draft.artCredit}
        icon={draft.icon}
        onChange={set}
      />
    </div>
  );
}
