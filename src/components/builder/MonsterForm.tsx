import {
  ABILITY_KEYS,
  CREATURE_SIZES,
  DAMAGE_TYPES,
  abilityMod,
  averageFormula,
  blankMonsterAction,
  monsterDraftStats,
  suggestCr,
  type FieldErrors,
  type HitSaveDraft,
  type MonsterActionDraft,
  type MonsterDraft,
} from '../../engine/entity-builder';
import { AreaField, CheckField, Field, SelectField, TextField, opts } from './fields';
import { MediaFields } from './MediaFields';

interface Props {
  draft: MonsterDraft;
  errors: FieldErrors;
  onChange: (next: MonsterDraft) => void;
}

const KIND_LABEL: Record<MonsterActionDraft['kind'], string> = { attack: 'Attack', save: 'Saving throw', multiattack: 'Multiattack', other: 'Other' };

export function MonsterForm({ draft, errors, onChange }: Props) {
  const set = (patch: Partial<MonsterDraft>) => onChange({ ...draft, ...patch });
  const setAction = (i: number, patch: Partial<MonsterActionDraft>) =>
    set({ actions: draft.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const setHitSave = (i: number, patch: Partial<HitSaveDraft>) =>
    set({ actions: draft.actions.map((a, j) => (j === i ? { ...a, hitSave: { ...a.hitSave, ...patch } } : a)) });
  const stats = monsterDraftStats(draft);
  const suggestion = stats ? suggestCr(stats) : null;
  const hpAvg = averageFormula(draft.hp);

  return (
    <div className="forge-stack">
      <div className="card forge-stack">
        <div className="forge-grid-3">
          <TextField label="Name" value={draft.name} onChange={(name) => set({ name })} error={errors.name} placeholder="Ashfang Drake" />
          <SelectField label="Size" value={draft.size} options={opts(CREATURE_SIZES)} onChange={(size) => set({ size })} />
          <TextField label="Type" value={draft.creatureType} onChange={(creatureType) => set({ creatureType })} placeholder="dragon" />
        </div>
        <div className="forge-grid-3">
          <TextField label="Alignment" value={draft.alignment} onChange={(alignment) => set({ alignment })} placeholder="unaligned" />
          <TextField label="Armor class" value={draft.ac} onChange={(ac) => set({ ac })} error={errors.ac} tabular />
          <TextField
            label="Hit points (number or dice)"
            value={draft.hp}
            onChange={(hp) => set({ hp })}
            error={errors.hp}
            hint={hpAvg !== null && !/^\d+$/.test(draft.hp.trim()) ? `Average ${hpAvg}` : undefined}
            tabular
          />
        </div>
        <TextField label="Speeds" value={draft.speeds} onChange={(speeds) => set({ speeds })} placeholder="walk 40 ft., fly 60 ft." />
      </div>

      <div className="card forge-stack">
        <div className="forge-section-label">ABILITY SCORES (tick the saves the monster is proficient in)</div>
        <div className="builder-abilities">
          {ABILITY_KEYS.map((k) => {
            const score = Number.parseInt(draft.abilities[k], 10);
            const err = errors[`abilities.${k}`];
            return (
              <div key={k} className={`forge-field${err ? ' builder-invalid' : ''}`}>
                <span className="forge-label">{k.toUpperCase()}</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="forge-input tabular"
                  aria-label={`${k.toUpperCase()} score`}
                  aria-invalid={err ? true : undefined}
                  aria-describedby={err ? `builder-err-ability-${k}` : undefined}
                  value={draft.abilities[k]}
                  onChange={(e) => set({ abilities: { ...draft.abilities, [k]: e.target.value } })}
                />
                <span className="forge-muted tabular text-sm">
                  {Number.isFinite(score) ? (abilityMod(score) >= 0 ? `+${abilityMod(score)}` : abilityMod(score)) : '?'}
                </span>
                <label className="forge-row text-sm">
                  <input
                    type="checkbox"
                    checked={draft.saveProfs.includes(k)}
                    onChange={(e) => set({ saveProfs: e.target.checked ? [...draft.saveProfs, k] : draft.saveProfs.filter((x) => x !== k) })}
                  />
                  <span>Save</span>
                </label>
                {err && <span id={`builder-err-ability-${k}`} className="builder-error" role="alert">{err}</span>}
              </div>
            );
          })}
        </div>
        <div className="forge-grid-3">
          <TextField label="Skills" value={draft.skills} onChange={(skills) => set({ skills })} placeholder="Perception +4, Stealth +6" />
          <TextField label="Senses" value={draft.senses} onChange={(senses) => set({ senses })} placeholder="darkvision 60 ft., passive Perception 14" />
          <TextField label="Damage resistances" value={draft.resistances} onChange={(resistances) => set({ resistances })} placeholder="cold, fire" />
          <TextField label="Damage immunities" value={draft.immunities} onChange={(immunities) => set({ immunities })} />
          <TextField label="Condition immunities" value={draft.conditionImmunities} onChange={(conditionImmunities) => set({ conditionImmunities })} placeholder="charmed, poisoned" />
          <TextField label="Damage vulnerabilities" value={draft.vulnerabilities} onChange={(vulnerabilities) => set({ vulnerabilities })} />
          <TextField label="Legendary actions per round" value={draft.legendaryActionsMax} onChange={(legendaryActionsMax) => set({ legendaryActionsMax })} error={errors.legendaryActionsMax} />
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-grid-3">
          <TextField label="Challenge rating" value={draft.cr} onChange={(cr) => set({ cr })} error={errors.cr} placeholder="1/4, 1/2, 1 ... 30" tabular />
          <div className="forge-field builder-cr-hint">
            <span className="forge-label">Suggested CR</span>
            {suggestion ? (
              <>
                <span className="tabular">
                  <strong>CR {suggestion.cr}</strong> ({suggestion.xp.toLocaleString()} XP, proficiency +{suggestion.proficiencyBonus})
                </span>
                <span className="forge-muted text-sm">
                  Rough estimate from AC, hit points and damage per round (defense CR {suggestion.defensiveCr}, offense CR {suggestion.offensiveCr}). It is not a published table: check it at the table.
                </span>
                <button type="button" className="btn" disabled={suggestion.cr === draft.cr} onClick={() => set({ cr: suggestion.cr })}>
                  Use CR {suggestion.cr}
                </button>
              </>
            ) : (
              <span className="forge-muted text-sm">Fill in a valid AC and hit points to get a rough suggestion.</span>
            )}
          </div>
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-section-label">TRAITS</div>
        {draft.traits.map((t, i) => (
          <div key={t.key} className="builder-row-card forge-stack">
            <div className="forge-row-between gap-2">
              <TextField
                label="Trait name"
                value={t.name}
                className="builder-grow"
                error={errors[`traits.${i}.name`]}
                onChange={(name) => set({ traits: draft.traits.map((x, j) => (j === i ? { ...x, name } : x)) })}
              />
              <button type="button" className="btn" onClick={() => set({ traits: draft.traits.filter((_, j) => j !== i) })}>
                Remove trait
              </button>
            </div>
            <AreaField
              label="Trait text"
              rows={2}
              value={t.text}
              error={errors[`traits.${i}.text`]}
              onChange={(text) => set({ traits: draft.traits.map((x, j) => (j === i ? { ...x, text } : x)) })}
            />
          </div>
        ))}
        <div>
          <button type="button" className="btn" onClick={() => set({ traits: [...draft.traits, { key: `t${Date.now().toString(36)}${draft.traits.length}`, name: '', text: '' }] })}>
            + Trait
          </button>
        </div>
      </div>

      <div className="card forge-stack">
        <div className="forge-section-label">ACTIONS</div>
        {draft.actions.map((a, i) => (
          <div key={a.key} className="builder-row-card forge-stack">
            <div className="forge-grid-3">
              <SelectField
                label="Action type"
                value={a.kind}
                options={opts(Object.keys(KIND_LABEL) as MonsterActionDraft['kind'][], (v) => KIND_LABEL[v])}
                onChange={(kind) => setAction(i, { kind })}
              />
              <TextField label="Action name" value={a.name} error={errors[`actions.${i}.name`]} onChange={(name) => setAction(i, { name })} />
              <SelectField
                label="Uses"
                value={a.economy}
                options={[{ value: 'action', label: 'Action' }, { value: 'bonus_action', label: 'Bonus action' }, { value: 'reaction', label: 'Reaction' }]}
                onChange={(economy) => setAction(i, { economy })}
              />
            </div>
            {a.kind === 'attack' && (
              <div className="forge-grid-3">
                <TextField label="To hit (+)" value={a.toHit} error={errors[`actions.${i}.toHit`]} onChange={(toHit) => setAction(i, { toHit })} tabular />
                <TextField label={a.ranged ? 'Range' : 'Reach'} value={a.reach} onChange={(reach) => setAction(i, { reach })} placeholder={a.ranged ? '80/320 ft.' : '5 ft.'} />
                <CheckField label="Ranged attack" checked={a.ranged} onChange={(ranged) => setAction(i, { ranged, reach: ranged ? '80/320 ft.' : '5 ft.' })} />
              </div>
            )}
            {a.kind === 'save' && (
              <div className="forge-grid-3">
                <TextField label="Save DC" value={a.saveDc} error={errors[`actions.${i}.saveDc`]} onChange={(saveDc) => setAction(i, { saveDc })} tabular />
                <SelectField label="Save ability" value={a.saveAbility} options={opts(ABILITY_KEYS, (v) => v.toUpperCase())} onChange={(saveAbility) => setAction(i, { saveAbility })} />
                <CheckField label="Half damage on a successful save" checked={a.halfOnSave} onChange={(halfOnSave) => setAction(i, { halfOnSave })} />
              </div>
            )}
            {(a.kind === 'attack' || a.kind === 'save') && (
              <div className="forge-grid-3">
                <TextField label="Damage dice" value={a.damage} error={errors[`actions.${i}.damage`]} onChange={(damage) => setAction(i, { damage })} placeholder={a.kind === 'attack' ? '2d6+4, empty = none' : '2d6+4'} tabular />
                <Field label="Damage type" error={errors[`actions.${i}.damageType`]}>
                  <input list="builder-damage-types" className="forge-input" value={a.damageType} onChange={(e) => setAction(i, { damageType: e.target.value })} />
                </Field>
              </div>
            )}
            {a.kind === 'attack' && (
              <CheckField label="A hit forces a save for extra damage" checked={a.hitSave.enabled} onChange={(enabled) => setHitSave(i, { enabled })} />
            )}
            {a.kind === 'attack' && a.hitSave.enabled && (
              <div className="forge-grid-3">
                <TextField label="Forced save DC" value={a.hitSave.dc} error={errors[`actions.${i}.hitSave.dc`]} onChange={(dc) => setHitSave(i, { dc })} tabular />
                <SelectField label="Forced save ability" value={a.hitSave.ability} options={opts(ABILITY_KEYS, (v) => v.toUpperCase())} onChange={(ability) => setHitSave(i, { ability })} />
                <SelectField
                  label="On a successful save"
                  value={a.hitSave.onSuccess}
                  options={[{ value: 'half', label: 'Half damage' }, { value: 'none', label: 'No extra damage' }]}
                  onChange={(onSuccess) => setHitSave(i, { onSuccess })}
                />
                <TextField label="Extra damage dice" value={a.hitSave.damage} error={errors[`actions.${i}.hitSave.damage`]} onChange={(damage) => setHitSave(i, { damage })} placeholder="2d8" tabular />
                <Field label="Extra damage type" error={errors[`actions.${i}.hitSave.damageType`]}>
                  <input list="builder-damage-types" className="forge-input" value={a.hitSave.damageType} onChange={(e) => setHitSave(i, { damageType: e.target.value })} />
                </Field>
              </div>
            )}
            <AreaField
              label={a.kind === 'attack' ? 'Extra effect (optional)' : a.kind === 'save' ? 'Description (leave empty to generate one)' : 'Description'}
              rows={2}
              value={a.text}
              error={errors[`actions.${i}.text`]}
              onChange={(text) => setAction(i, { text })}
            />
            <div>
              <button type="button" className="btn" onClick={() => set({ actions: draft.actions.filter((_, j) => j !== i) })}>
                Remove action
              </button>
            </div>
          </div>
        ))}
        <datalist id="builder-damage-types">
          {DAMAGE_TYPES.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <div className="forge-row wrap gap-2">
          <button type="button" className="btn" onClick={() => set({ actions: [...draft.actions, blankMonsterAction('attack')] })}>+ Attack</button>
          <button type="button" className="btn" onClick={() => set({ actions: [...draft.actions, blankMonsterAction('save')] })}>+ Saving throw</button>
          <button type="button" className="btn" onClick={() => set({ actions: [...draft.actions, blankMonsterAction('multiattack')] })}>+ Multiattack</button>
          <button type="button" className="btn" onClick={() => set({ actions: [...draft.actions, blankMonsterAction('other')] })}>+ Other action</button>
        </div>
      </div>

      <MediaFields
        name={draft.name}
        category="monster"
        imageUrl={draft.imageUrl}
        artCredit={draft.artCredit}
        icon={draft.icon}
        onChange={set}
      />
    </div>
  );
}
