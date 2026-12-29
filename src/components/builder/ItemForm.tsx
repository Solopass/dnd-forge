import { DAMAGE_TYPES, ITEM_RARITIES, WEAPON_PROPERTIES, type FieldErrors, type ItemDraft } from '../../engine/entity-builder';
import { AreaField, CheckField, Field, SelectField, TextField, opts } from './fields';
import { MediaFields } from './MediaFields';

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
          <div className="forge-grid-3">
            <SelectField
              label="Weapon type"
              value={draft.weaponKind}
              options={[{ value: 'simple', label: 'Simple' }, { value: 'martial', label: 'Martial' }]}
              onChange={(weaponKind) => set({ weaponKind })}
            />
            <CheckField label="Ranged weapon" checked={draft.weaponRanged} onChange={(weaponRanged) => set({ weaponRanged })} />
            <TextField label="Versatile damage (two hands)" value={draft.versatileDamage} onChange={(versatileDamage) => set({ versatileDamage })} error={errors.versatileDamage} placeholder="1d10" tabular />
            <TextField label="Normal range (ft)" value={draft.rangeNormal} onChange={(rangeNormal) => set({ rangeNormal })} error={errors.rangeNormal} tabular />
            <TextField label="Long range (ft)" value={draft.rangeLong} onChange={(rangeLong) => set({ rangeLong })} tabular />
          </div>
          <div className="forge-section-label">PROPERTIES</div>
          <div className="forge-grid-3">
            {WEAPON_PROPERTIES.map((prop) => (
              <CheckField
                key={prop}
                label={prop}
                checked={draft.weaponProperties.includes(prop)}
                onChange={(on) =>
                  set({ weaponProperties: on ? [...draft.weaponProperties, prop] : draft.weaponProperties.filter((x) => x !== prop) })
                }
              />
            ))}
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
