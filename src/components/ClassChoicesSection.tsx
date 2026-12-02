import { useMemo } from 'react';
import {
  ChoiceSelection,
  ChoiceSlot,
  choiceOptions,
  expertiseOptions,
  pickedCount,
} from '../engine/class-choices';
import { RawCharacterState } from '../types/character';
import { CompendiumEntity } from '../types/compendium';
import { SkillKey } from '../types/core';

interface ClassChoicesSectionProps {
  title: string;
  slots: ChoiceSlot[];
  pool: CompendiumEntity[];
  sheet: Pick<RawCharacterState, 'items' | 'ruleset'>;
  /** Skills that can take Expertise (proficient, not yet doubled). */
  skillProficiencies: Record<SkillKey, 0 | 0.5 | 1 | 2>;
  selection: ChoiceSelection;
  onToggleEntity: (id: string, kind: ChoiceSlot['kind'], limit: number) => void;
  onToggleSkill: (skill: SkillKey, limit: number) => void;
}

function skillLabel(skill: SkillKey): string {
  return skill.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The "Class choices" block shared by the level-up wizard and the new-character dialog. */
export function ClassChoicesSection({
  title,
  slots,
  pool,
  sheet,
  skillProficiencies,
  selection,
  onToggleEntity,
  onToggleSkill,
}: ClassChoicesSectionProps) {
  const optionsByKind = useMemo(() => {
    const out: Record<string, CompendiumEntity[]> = {};
    for (const slot of slots) {
      if (slot.kind !== 'expertise') out[slot.kind] = choiceOptions(slot.kind, pool, sheet);
    }
    return out;
  }, [slots, pool, sheet]);
  const expertiseSkills = useMemo(() => expertiseOptions(skillProficiencies), [skillProficiencies]);

  if (slots.length === 0) return null;
  return (
    <div className="card forge-stack" data-testid="class-choices">
      <div className="forge-section-label">{title}</div>
      {slots.map((slot) => {
        const picked = pickedCount(slot, pool, selection);
        return (
          <div key={slot.kind} className="forge-stack">
            <div className="forge-row-between">
              <strong className="text-md">{slot.label}</strong>
              <span className={`badge tabular ${picked > slot.count ? 'badge--danger' : picked === slot.count ? 'badge--success' : ''}`}>
                {picked} / {slot.count} chosen
              </span>
            </div>
            <span className="forge-muted text-sm">{slot.hint}</span>
            <div className="pill-row">
              {slot.kind === 'expertise'
                ? expertiseSkills.map((sk) => {
                    const on = selection.expertiseSkills.includes(sk);
                    return (
                      <button
                        key={sk}
                        type="button"
                        className={`pill ${on ? 'active' : ''}`}
                        onClick={() => onToggleSkill(sk, slot.count)}
                      >
                        {on ? '✓ ' : ''}
                        {skillLabel(sk)}
                      </button>
                    );
                  })
                : (optionsByKind[slot.kind] ?? []).map((opt) => {
                    const on = selection.entityIds.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`pill ${on ? 'active' : ''}`}
                        title={opt.entries[0] ?? opt.name}
                        onClick={() => onToggleEntity(opt.id, slot.kind, slot.count)}
                      >
                        {on ? '✓ ' : ''}
                        {opt.name.replace(/^(?:Eldritch )?(?:Invocation|Metamagic|Fighting Style):\s*/i, '')}
                      </button>
                    );
                  })}
            </div>
            {slot.kind === 'expertise' && expertiseSkills.length === 0 && (
              <span className="forge-muted text-sm">No proficient skills without Expertise to choose from.</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
