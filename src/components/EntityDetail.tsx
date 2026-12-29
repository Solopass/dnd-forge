import { hitSaveText } from '../engine/hit-save';
import { defaultIconForEntity } from '../engine/icon-catalog';
import type { CombatantNode } from '../types/combat';
import type { CompendiumEntity } from '../types/compendium';
import { EntityImage } from './EntityImage';
import { MonsterStatblock } from './MonsterStatblock';

export function previewCombatant(e: CompendiumEntity): CombatantNode {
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

export function EntityPreview({ entity }: { entity: CompendiumEntity }) {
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
        <EntityImage
          src={entity.imageUrl}
          icon={entity.icon ?? defaultIconForEntity(entity)}
          name={entity.name}
          category={entity.category}
          size="inspector"
          artCredit={entity.artCredit}
        />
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
                {a.damageFormula
                  ? ` • ${a.damageFormula}${a.damageType ? ` ${a.damageType}` : a.damageTypeOptions?.length ? ` (${a.damageTypeOptions.join('/')})` : ''}`
                  : ''}
                {a.hitSave ? ` • ${hitSaveText(a.hitSave)}` : ''}
                {a.upcastDicePerLevel ? ` • +${a.upcastDicePerLevel} per ${a.upcastStep && a.upcastStep > 1 ? `${a.upcastStep} slot levels` : 'slot level'}` : ''}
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

/** The read-only text of any compendium entry: a monster statblock or the facts, rolls and text of other kinds. Shared by the Compendium detail pane and the builder preview. */
export function EntityDetail({ entity }: { entity: CompendiumEntity }) {
  if (entity.category === 'monster' && entity.monsterMeta) {
    return <MonsterStatblock combatant={previewCombatant(entity)} playerView={false} readOnly />;
  }
  return <EntityPreview entity={entity} />;
}
