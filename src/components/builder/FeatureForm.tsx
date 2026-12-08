import type { FeatureDraft, FieldErrors } from '../../engine/entity-builder';
import { AreaField, SelectField, TextField } from './fields';
import { RiderSection } from './RiderSection';

interface Props {
  draft: FeatureDraft;
  errors: FieldErrors;
  onChange: (next: FeatureDraft) => void;
}

/** A class feature or feat: name, text and an optional class button. */
export function FeatureForm({ draft, errors, onChange }: Props) {
  const set = (patch: Partial<FeatureDraft>) => onChange({ ...draft, ...patch });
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
      <RiderSection rider={draft.rider} errors={errors} fallbackLabel={draft.name} onChange={(rider) => set({ rider })} />
      <AreaField label="Description" rows={5} value={draft.description} onChange={(description) => set({ description })} placeholder="What the feature does. A new line starts a new paragraph." />
      <TextField label="Image URL or path (optional)" value={draft.imageUrl} onChange={(imageUrl) => set({ imageUrl })} />
    </div>
  );
}
