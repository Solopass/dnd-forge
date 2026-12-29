import {
  ABILITY_KEYS,
  BUILDER_SPELL_CLASSES,
  DAMAGE_TYPES,
  SPELL_SCHOOLS,
  type FieldErrors,
  type SpellDraft,
} from '../../engine/entity-builder';
import { AreaField, CheckField, Field, SelectField, TextField, opts } from './fields';
import { MediaFields } from './MediaFields';
import { RiderSection } from './RiderSection';

interface Props {
  draft: SpellDraft;
  errors: FieldErrors;
  /** Extra class names (from installed packs and homebrew class lists). */
  extraClasses: readonly string[];
  onChange: (next: SpellDraft) => void;
}

export function SpellForm({ draft, errors, extraClasses, onChange }: Props) {
  const set = (patch: Partial<SpellDraft>) => onChange({ ...draft, ...patch });
  const classNames = [...BUILDER_SPELL_CLASSES, ...extraClasses.filter((c) => !BUILDER_SPELL_CLASSES.some((b) => b.toLowerCase() === c.toLowerCase()))];
  // keep classes the spell already has even when no list names them
  for (const c of draft.classes) if (!classNames.some((n) => n.toLowerCase() === c.toLowerCase())) classNames.push(c);
  const has = (c: string) => draft.classes.some((x) => x.toLowerCase() === c.toLowerCase());

  return (
    <div className="forge-stack">
      <div className="card forge-stack">
        <div className="forge-grid-3">
          <TextField label="Name" value={draft.name} onChange={(name) => set({ name })} error={errors.name} placeholder="Ash Lance" />
          <TextField label="Level (0 = cantrip)" value={draft.level} onChange={(level) => set({ level })} error={errors.level} tabular />
          <SelectField label="School" value={draft.school} options={[{ value: '', label: '(none)' }, ...opts(SPELL_SCHOOLS)]} onChange={(school) => set({ school })} />
        </div>
        <div className="forge-grid-3">
          <TextField label="Casting time" value={draft.castingTime} onChange={(castingTime) => set({ castingTime })} placeholder="1 action" />
          <TextField label="Range" value={draft.range} onChange={(range) => set({ range })} placeholder="60 feet" />
          <TextField label="Components" value={draft.components} onChange={(components) => set({ components })} placeholder="V, S, M (a pinch of ash)" />
        </div>
        <div className="forge-grid-3">
          <TextField label="Duration" value={draft.duration} onChange={(duration) => set({ duration })} placeholder="Instantaneous" />
          <CheckField label="Concentration" checked={draft.concentration} onChange={(concentration) => set({ concentration })} />
          <CheckField label="Ritual" checked={draft.ritual} onChange={(ritual) => set({ ritual })} />
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-section-label">CLASSES</div>
        <div className="forge-row wrap gap-2">
          {classNames.map((c) => (
            <CheckField
              key={c}
              label={c}
              checked={has(c)}
              onChange={(on) => set({ classes: on ? [...draft.classes, c] : draft.classes.filter((x) => x.toLowerCase() !== c.toLowerCase()) })}
            />
          ))}
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-section-label">EFFECT (what the Roll button does)</div>
        <div className="forge-grid-3">
          <SelectField
            label="Effect"
            value={draft.effect}
            options={[
              { value: 'none', label: 'No roll' },
              { value: 'attack', label: 'Spell attack' },
              { value: 'save', label: 'Saving throw' },
              { value: 'heal', label: 'Healing' },
            ]}
            onChange={(effect) => set({ effect })}
          />
          {draft.effect === 'save' && (
            <SelectField label="Save ability" value={draft.saveAbility} options={opts(ABILITY_KEYS, (v) => v.toUpperCase())} onChange={(saveAbility) => set({ saveAbility })} />
          )}
        </div>
        {draft.effect !== 'none' && (
          <div className="forge-grid-3">
            <TextField label={draft.effect === 'heal' ? 'Healing dice' : 'Damage dice'} value={draft.damage} onChange={(damage) => set({ damage })} error={errors.damage} placeholder="3d6" tabular />
            {draft.effect !== 'heal' && (
              <Field label="Damage type">
                <input list="builder-spell-damage-types" className="forge-input" value={draft.damageType} onChange={(e) => set({ damageType: e.target.value })} />
              </Field>
            )}
            <TextField label="Extra dice per slot level above" value={draft.upcast} onChange={(upcast) => set({ upcast })} error={errors.upcast} placeholder="1d6" tabular />
            {draft.upcast.trim() && (
              <TextField label="Every N slot levels" value={draft.upcastStep ?? ''} onChange={(upcastStep) => set({ upcastStep })} error={errors.upcastStep} placeholder="1" tabular />
            )}
          </div>
        )}
        {draft.effect !== 'none' && draft.effect !== 'heal' && (
          <div className="forge-stack">
            <div className="forge-section-label">SELECTABLE DAMAGE TYPES (optional — shows a picker when 2+ are checked)</div>
            <div className="forge-row wrap gap-2">
              {DAMAGE_TYPES.map((t) => {
                const selected = draft.damageTypeOptions ?? [];
                const checked = selected.includes(t);
                return (
                  <CheckField
                    key={t}
                    label={t.charAt(0).toUpperCase() + t.slice(1)}
                    checked={checked}
                    onChange={(on) => {
                      const next = on ? [...selected, t] : selected.filter((x) => x !== t);
                      set({ damageTypeOptions: next.length > 0 ? next : undefined });
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}
        <datalist id="builder-spell-damage-types">
          {DAMAGE_TYPES.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      </div>

      <RiderSection rider={draft.rider} errors={errors} fallbackLabel={draft.name} onChange={(rider) => set({ rider })} />

      <AreaField label="Description" rows={5} value={draft.description} onChange={(description) => set({ description })} placeholder="What the spell does. A new line starts a new paragraph." />
      <MediaFields
        name={draft.name}
        category="spell"
        imageUrl={draft.imageUrl}
        artCredit={draft.artCredit}
        icon={draft.icon}
        onChange={set}
      />
    </div>
  );
}
