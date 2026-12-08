import { DAMAGE_TYPES, RIDER_TARGETS, type FieldErrors, type RiderDraft } from '../../engine/entity-builder';
import { CheckField, Field, TextField } from './fields';

const TARGET_LABELS: Record<(typeof RIDER_TARGETS)[number], string> = {
  weapon_attack: 'Any weapon attack',
  melee_weapon_attack: 'Melee weapon attacks',
  ranged_weapon_attack: 'Ranged weapon attacks',
  finesse_or_ranged_weapon_attack: 'Finesse or ranged weapon attacks',
  spell_attack: 'Spell attacks',
  any_attack: 'Every attack',
};

interface Props {
  rider: RiderDraft;
  errors: FieldErrors;
  /** Shown as the button text when the label is left empty. */
  fallbackLabel: string;
  onChange: (next: RiderDraft) => void;
}

/** The "Class button" part of the spell and feature forms: a sheet toggle that adds to attacks while it is on. */
export function RiderSection({ rider, errors, fallbackLabel, onChange }: Props) {
  const set = (patch: Partial<RiderDraft>) => onChange({ ...rider, ...patch });
  const has = (t: (typeof RIDER_TARGETS)[number]) => rider.appliesTo.includes(t);

  return (
    <div className="card forge-stack" data-builder-rider>
      <div className="forge-section-label">CLASS BUTTON (optional)</div>
      <CheckField label="Add a button to the sheet that adds to attacks while it is switched on" checked={rider.enabled} onChange={(enabled) => set({ enabled })} />
      {rider.enabled && rider.kept && (
        <div className="forge-muted text-md">
          This button ({rider.kept.label}) uses level scaling or spends a resource. The form cannot edit that, so it is kept as it is.
        </div>
      )}
      {rider.enabled && !rider.kept && (
        <>
          <TextField label="Button text" value={rider.label} onChange={(label) => set({ label })} placeholder={fallbackLabel || 'Storm Fury'} />
          <Field label="Applies to" error={errors['rider.appliesTo']}>
            <div className="forge-row wrap gap-2">
              {RIDER_TARGETS.map((t) => (
                <CheckField key={t} label={TARGET_LABELS[t]} checked={has(t)} onChange={(on) => set({ appliesTo: on ? [...rider.appliesTo, t] : rider.appliesTo.filter((x) => x !== t) })} />
              ))}
            </div>
          </Field>
          <div className="forge-grid-3">
            <TextField label="Added to the attack roll" value={rider.attackBonus} onChange={(attackBonus) => set({ attackBonus })} error={errors['rider.attackBonus']} placeholder="1d4" tabular />
            <TextField label="Added to the damage" value={rider.damageBonus} onChange={(damageBonus) => set({ damageBonus })} error={errors['rider.damageBonus']} placeholder="1d6" tabular />
            <Field label="Damage type (card note only)" error={errors['rider.damageType']}>
              <input list="builder-rider-damage-types" className="forge-input" value={rider.damageType} onChange={(e) => set({ damageType: e.target.value })} />
            </Field>
          </div>
          <CheckField label="Once per turn (the button switches itself off after an attack that used it)" checked={rider.oncePerTurn} onChange={(oncePerTurn) => set({ oncePerTurn })} />
          <datalist id="builder-rider-damage-types">
            {DAMAGE_TYPES.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </>
      )}
      {errors['rider.form'] && <span className="builder-error" role="alert">{errors['rider.form']}</span>}
    </div>
  );
}
