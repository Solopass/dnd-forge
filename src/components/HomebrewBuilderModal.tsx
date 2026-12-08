import { useEffect, useMemo, useRef, useState } from 'react';
import { blankDraft, draftToEntity, type BuilderDraft, type BuilderKind, type FieldErrors } from '../engine/entity-builder';
import type { CombatantNode } from '../types/combat';
import type { CompendiumEntity } from '../types/compendium';
import type { SaveBuiltOptions, SaveBuiltResult } from '../state/store/builders';
import { ModalDialog } from './ModalDialog';
import { MonsterStatblock } from './MonsterStatblock';
import { MonsterForm } from './builder/MonsterForm';
import { SpellForm } from './builder/SpellForm';
import { ItemForm } from './builder/ItemForm';
import { FeatureForm } from './builder/FeatureForm';

/** What to show when the dialog opens: a tab, and optionally a draft to start from (copy / edit). `nonce` makes every open a new request. */
export interface BuilderSeed {
  kind: BuilderKind;
  draft: BuilderDraft | null;
  nonce: number;
}

interface HomebrewBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  seed: BuilderSeed;
  /** Class names from installed packs / homebrew spell lists, offered next to the core classes. */
  extraClasses?: readonly string[];
  onSave: (entity: CompendiumEntity, options?: SaveBuiltOptions) => Promise<SaveBuiltResult>;
}

const TABS: Array<{ kind: BuilderKind; label: string }> = [
  { kind: 'monster', label: 'Monster' },
  { kind: 'spell', label: 'Spell' },
  { kind: 'item', label: 'Item' },
  { kind: 'feature', label: 'Feature' },
];

function previewCombatant(e: CompendiumEntity): CombatantNode {
  const m = e.monsterMeta!;
  return {
    id: 'builder-preview',
    name: e.name,
    kind: 'monster',
    cr: m.cr,
    size: m.size,
    initiative: 0,
    dexModifier: m.dexModifier,
    ac: m.ac,
    hp: { current: m.hp, max: m.hp, temp: 0 },
    conditions: [],
    actions: e.activities,
    legendaryActions: m.legendaryActionsMax ? { current: m.legendaryActionsMax, max: m.legendaryActionsMax } : undefined,
    monsterMeta: m,
    notes: e.entries.join(' '),
    portraitUrl: e.imageUrl,
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
  };
}

function EntityPreview({ entity }: { entity: CompendiumEntity }) {
  const facts: string[] = [];
  if (entity.category === 'spell') {
    facts.push(entity.spellLevel ? `Level ${entity.spellLevel}` : 'Cantrip');
    for (const f of [entity.castingTime, entity.range, entity.components, entity.duration]) if (f) facts.push(f);
    if (entity.concentration) facts.push('Concentration');
    if (entity.ritual) facts.push('Ritual');
    if (entity.classes?.length) facts.push(entity.classes.join(', '));
  } else {
    facts.push(entity.category.toUpperCase());
    if (entity.weight !== undefined) facts.push(`${entity.weight} lb`);
    if (entity.acFormula) facts.push(`AC ${entity.acFormula.base}${entity.acFormula.dexCap === null ? ' + Dex' : entity.acFormula.dexCap === 0 ? '' : ` + Dex (max ${entity.acFormula.dexCap})`}`);
    if (entity.acFlatBonus !== undefined) facts.push(`${entity.acFlatBonus >= 0 ? '+' : ''}${entity.acFlatBonus} AC`);
    if (entity.requiresAttunement) facts.push('Requires attunement');
  }
  const rider = entity.rider;
  return (
    <div className="forge-stack">
      <div className="card forge-stack">
        <strong>{entity.name}</strong>
        <div className="forge-muted text-md">{facts.join(' • ')}</div>
      </div>
      {entity.activities.length > 0 && (
        <div className="card forge-stack">
          <div className="forge-section-label">ROLLS</div>
          {entity.activities.map((a) => (
            <div key={a.id} className="text-md">
              <strong>{a.name}</strong>{' '}
              <span className="forge-muted tabular text-sm">
                {a.attackBonusFormula ? `${a.attackBonusFormula} to hit` : ''}
                {a.saveDcFormula ? `${a.saveAbility?.toUpperCase()} save, DC ${a.saveDcFormula}` : ''}
                {a.damageFormula ? ` • ${a.damageFormula}${a.damageType ? ` ${a.damageType}` : ''}` : ''}
                {a.upcastDicePerLevel ? ` • +${a.upcastDicePerLevel} per slot level` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
      {rider && (
        <div className="card forge-stack" data-builder-rider-preview>
          <div className="forge-section-label">CLASS BUTTON</div>
          <div className="text-md">
            <strong>{rider.label}</strong>{' '}
            <span className="forge-muted tabular text-sm">
              {[rider.attackBonus ? `+${rider.attackBonus} to hit` : '', rider.damageBonus ? `+${rider.damageBonus}${rider.damageType ? ` ${rider.damageType}` : ''} damage` : '', rider.mode === 'spend' ? 'spends a slot' : '', rider.oncePerTurn ? 'once per turn' : ''].filter(Boolean).join(' • ')}
            </span>
          </div>
        </div>
      )}
      {entity.entries.length > 0 && (
        <div className="card forge-stack text-md">
          {entity.entries.map((p, i) => (
            <div key={`${i}-${p.slice(0, 12)}`}>{p}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export function HomebrewBuilderModal({ isOpen, onClose, seed, extraClasses = [], onSave }: HomebrewBuilderModalProps) {
  const [tab, setTab] = useState<BuilderKind>(seed.kind);
  const [drafts, setDrafts] = useState<Record<BuilderKind, BuilderDraft>>(() => ({
    monster: seed.kind === 'monster' && seed.draft ? seed.draft : blankDraft('monster'),
    spell: seed.kind === 'spell' && seed.draft ? seed.draft : blankDraft('spell'),
    item: seed.kind === 'item' && seed.draft ? seed.draft : blankDraft('item'),
    feature: seed.kind === 'feature' && seed.draft ? seed.draft : blankDraft('feature'),
  }));
  const [showErrors, setShowErrors] = useState(false);
  const [status, setStatus] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // Every new open request picks the tab; a draft in the request replaces that tab's form, no draft keeps your work.
  useEffect(() => {
    if (!isOpen) return;
    setTab(seed.kind);
    if (seed.draft) setDrafts((prev) => ({ ...prev, [seed.kind]: seed.draft! }));
    setShowErrors(false);
    setStatus(null);
  }, [isOpen, seed]);

  const draft = drafts[tab];
  const result = useMemo(() => draftToEntity(draft), [draft]);
  const lastGood = useRef<Partial<Record<BuilderKind, CompendiumEntity>>>({});
  if (result.ok) lastGood.current[tab] = result.entity;
  const errors: FieldErrors = result.ok ? {} : result.errors;
  const shownErrors: FieldErrors = showErrors ? errors : {};
  const previewEntity = result.ok ? result.entity : (lastGood.current[tab] ?? null);

  const setDraft = (next: BuilderDraft) => {
    setDrafts((prev) => ({ ...prev, [tab]: next }));
    setStatus(null);
  };

  const save = async (options?: SaveBuiltOptions) => {
    setShowErrors(true);
    if (!result.ok) {
      setStatus({ tone: 'bad', text: 'Fix the highlighted fields first.' });
      return;
    }
    setSaving(true);
    try {
      const res = await onSave(result.entity, options);
      if (res.ok) {
        const where = options?.addToEncounter ? ' and added it to the encounter' : options?.addToSheet ? ' and added it to the sheet' : '';
        setStatus({ tone: 'ok', text: `Saved "${res.entity.name}" to the compendium${where}.` });
        setDrafts((prev) => ({ ...prev, [tab]: blankDraft(tab) }));
        delete lastGood.current[tab];
        setShowErrors(false);
      } else {
        setStatus({ tone: 'bad', text: `Not saved: ${res.error}` });
      }
    } finally {
      setSaving(false);
    }
  };

  const monsterPreview = previewEntity && previewEntity.category === 'monster' && previewEntity.monsterMeta ? previewEntity : null;

  return (
    <ModalDialog isOpen={isOpen} wide onClose={onClose} title="Homebrew Builder">
      <div className="forge-stack">
        <div className="pill-row" role="tablist" aria-label="What to build">
          {TABS.map((t) => (
            <button
              key={t.kind}
              type="button"
              role="tab"
              aria-selected={tab === t.kind}
              className={`pill ${tab === t.kind ? 'active' : ''}`}
              onClick={() => {
                setTab(t.kind);
                setStatus(null);
                setShowErrors(false);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="builder-layout">
          <div className="builder-form">
            {draft.kind === 'monster' && <MonsterForm draft={draft} errors={shownErrors} onChange={setDraft} />}
            {draft.kind === 'spell' && <SpellForm draft={draft} errors={shownErrors} extraClasses={extraClasses} onChange={setDraft} />}
            {draft.kind === 'item' && <ItemForm draft={draft} errors={shownErrors} onChange={setDraft} />}
            {draft.kind === 'feature' && <FeatureForm draft={draft} errors={shownErrors} onChange={setDraft} />}
          </div>

          <aside className="builder-preview" aria-label="Preview">
            <div className="forge-section-label">PREVIEW</div>
            {showErrors && Object.keys(errors).length > 0 && (
              <div className="card builder-error-list" role="alert">
                <strong>{Object.keys(errors).length} thing(s) to fix:</strong>
                <ul>
                  {Object.entries(errors).map(([k, v]) => (
                    <li key={k}>{v}</li>
                  ))}
                </ul>
              </div>
            )}
            {monsterPreview ? (
              <MonsterStatblock combatant={previewCombatant(monsterPreview)} playerView={false} readOnly />
            ) : previewEntity && previewEntity.category !== 'monster' ? (
              <EntityPreview entity={previewEntity} />
            ) : (
              <div className="forge-muted text-md">Fill in the form and the finished entry shows up here.</div>
            )}
          </aside>
        </div>

        <div className="forge-row wrap gap-2 builder-actions">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
            Save
          </button>
          {tab === 'monster' ? (
            <button type="button" className="btn" disabled={saving} onClick={() => void save({ addToEncounter: true })}>
              Save and add to encounter
            </button>
          ) : (
            <button type="button" className="btn" disabled={saving} onClick={() => void save({ addToSheet: true })}>
              Save and add to sheet
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={saving}
            onClick={() => {
              setDrafts((prev) => ({ ...prev, [tab]: blankDraft(tab) }));
              setShowErrors(false);
              setStatus(null);
            }}
          >
            Clear form
          </button>
          {status && (
            <span role="status" className={status.tone === 'ok' ? 'builder-status-ok' : 'builder-error'}>
              {status.text}
            </span>
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
