import { DAMAGE_TYPES, ITEM_RARITIES, type FieldErrors, type ItemDraft } from '../../engine/entity-builder';
import { AreaField, CheckField, Field, SelectField, TextField, opts } from './fields';

interface Props {
  draft: ItemDraft;
  errors: FieldErrors;
  onChange: (next: ItemDraft) => void;
}

export function ItemForm({ draft, errors, onChange }: Props) {
  const set = (patch: Partial<ItemDraft>) => onChange({ ...draft, ...patch });
  return (
    <div className="forge-stack">
      <div className="card forge-stack">
        <div className="forge-grid-3">
          <TextField label="Name" value={draft.name} onChange={(name) => set({ name })} error={errors.name} placeholder="Sunblade" />
          <SelectField
            label="Category"
            value={draft.category}
            options={[
              { value: 'weapon', label: 'Weapon' },
              { value: 'armor', label: 'Armor' },
              { value: 'shield', label: 'Shield' },
              { value: 'gear', label: 'Gear / wondrous item' },
            ]}
            onChange={(category) => set({ category })}
          />
          <SelectField label="Rarity" value={draft.rarity} options={opts(ITEM_RARITIES, (v) => (v === 'none' ? '(mundane)' : v[0]!.toUpperCase() + v.slice(1)))} onChange={(rarity) => set({ rarity })} />
        </div>
        <div className="forge-grid-3">
          <TextField label="Weight (lb)" value={draft.weight} onChange={(weight) => set({ weight })} error={errors.weight} tabular />
          <TextField label="Cost" value={draft.cost} onChange={(cost) => set({ cost })} placeholder="50 gp" />
          <CheckField label="Requires attunement" checked={draft.attunement} onChange={(attunement) => set({ attunement })} />
        </div>
      </div>

      {draft.category === 'weapon' && (
        <div className="card forge-stack">
          <div className="forge-section-label">WEAPON</div>
          <div className="forge-grid-3">
            <TextField label="Damage dice" value={draft.damage} onChange={(damage) => set({ damage })} error={errors.damage} placeholder="1d8" tabular />
            <Field label="Damage type">
              <input list="builder-item-damage-types" className="forge-input" value={draft.damageType} onChange={(e) => set({ damageType: e.target.value })} />
            </Field>
            <SelectField
              label="Attack ability"
              value={draft.weaponAbility}
              options={[{ value: 'str', label: 'Strength' }, { value: 'dex', label: 'Dexterity (finesse / ranged)' }]}
              onChange={(weaponAbility) => set({ weaponAbility })}
            />
            <TextField label="Magic bonus (0 to 3)" value={draft.magicBonus} onChange={(magicBonus) => set({ magicBonus })} error={errors.magicBonus} tabular />
          </div>
          <datalist id="builder-item-damage-types">
            {DAMAGE_TYPES.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
      )}

      {draft.category === 'armor' && (
        <div className="card forge-stack">
          <div className="forge-section-label">ARMOR</div>
          <div className="forge-grid-3">
            <TextField label="Base AC" value={draft.armorBase} onChange={(armorBase) => set({ armorBase })} error={errors.armorBase} tabular />
            <SelectField
              label="Dexterity bonus"
              value={draft.armorKind}
              options={[
                { value: 'light', label: 'Full Dex (light)' },
                { value: 'medium', label: 'Dex up to +2 (medium)' },
                { value: 'heavy', label: 'No Dex (heavy)' },
              ]}
              onChange={(armorKind) => set({ armorKind })}
            />
            <TextField label="Extra AC bonus (optional)" value={draft.acBonus} onChange={(acBonus) => set({ acBonus })} error={errors.acBonus} tabular />
          </div>
        </div>
      )}

      {(draft.category === 'shield' || draft.category === 'gear') && (
        <div className="card forge-stack">
          <div className="forge-grid-3">
            <TextField
              label={draft.category === 'shield' ? 'AC bonus (default 2)' : 'AC bonus while carried (optional)'}
              value={draft.acBonus}
              onChange={(acBonus) => set({ acBonus })}
              error={errors.acBonus}
              tabular
            />
            <TextField label="Charges (optional)" value={draft.charges} onChange={(charges) => set({ charges })} error={errors.charges} tabular />
          </div>
        </div>
      )}

      <AreaField label="Description" rows={4} value={draft.description} onChange={(description) => set({ description })} placeholder="What it does. A new line starts a new paragraph." />
      <TextField label="Image URL or path (optional)" value={draft.imageUrl} onChange={(imageUrl) => set({ imageUrl })} />
    </div>
  );
}
