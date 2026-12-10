import { featChoiceSpec } from '../engine/feat-choices';
import { SKILL_KEYS } from '../engine/content-vocabulary';
import type { FeatChoices, RawCharacterState } from '../types/character';
import type { FeatMeta } from '../types/compendium';
import type { AbilityKey, SkillKey } from '../types/core';

interface Props {
  feat: FeatMeta;
  sheet: Pick<RawCharacterState, 'baseAbilities' | 'bonusAbilities' | 'saveProficiencies' | 'skillProficiencies' | 'structuredProficiencies'>;
  value: FeatChoices;
  onChange: (next: FeatChoices) => void;
}

const ABILITIES: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const label = (k: string): string => k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function toggle<T>(list: T[] | undefined, item: T, limit: number): T[] {
  const cur = list ?? [];
  if (cur.includes(item)) return cur.filter((x) => x !== item);
  return cur.length >= limit ? cur : [...cur, item];
}

/** The picks a feat asks for (ability points, skills, expertise, saves, tools), shared by Level-Up and the feat dialog. Returns nothing for a feat with no choices. */
export function FeatChoicesSection({ feat, sheet, value, onChange }: Props) {
  const spec = featChoiceSpec(feat);
  if (!spec) return null;
  const abilityPicks = value.abilities ?? [];

  return (
    <div className="forge-stack" data-testid="feat-choices">
      {spec.abilities && (
        <div className="forge-stack">
          <span className="forge-label">
            ABILITY {spec.abilities.points === 1 ? 'POINT' : `POINTS (${spec.abilities.points})`} · MAX {spec.abilities.cap}
          </span>
          {Array.from({ length: spec.abilities.points }, (_, i) => {
            const picked = abilityPicks[i] ?? '';
            return (
              <select
                key={i}
                className="forge-input"
                aria-label={`Ability point ${i + 1}`}
                value={picked}
                onChange={(e) => {
                  const next = [...abilityPicks];
                  if (e.target.value) next[i] = e.target.value as AbilityKey;
                  else next.splice(i, 1);
                  onChange({ ...value, abilities: next.filter(Boolean) });
                }}
              >
                <option value="">Choose an ability...</option>
                {spec.abilities!.from.map((a) => {
                  const cur = sheet.baseAbilities[a] + sheet.bonusAbilities[a];
                  const used = abilityPicks.filter((x, j) => x === a && j !== i).length;
                  const full = used >= spec.abilities!.maxPerAbility;
                  return (
                    <option key={a} value={a} disabled={full}>
                      {a.toUpperCase()} ({cur}{cur >= spec.abilities!.cap ? ' · already at the maximum' : ` -> ${Math.min(spec.abilities!.cap, cur + used + 1)}`})
                    </option>
                  );
                })}
              </select>
            );
          })}
        </div>
      )}

      {spec.skills && (
        <PickList
          title={`SKILLS (CHOOSE ${spec.skills.choose})`}
          options={(spec.skills.from ?? [...SKILL_KEYS]).map((k) => ({ key: k, text: label(k), disabled: (sheet.skillProficiencies[k as SkillKey] ?? 0) > 0, note: 'already proficient' }))}
          picked={value.skills ?? []}
          limit={spec.skills.choose}
          onToggle={(k) => onChange({ ...value, skills: toggle(value.skills as string[] | undefined, k, spec.skills!.choose) as SkillKey[] })}
        />
      )}
      {spec.expertise && (
        <PickList
          title={`EXPERTISE (CHOOSE ${spec.expertise.choose})`}
          options={SKILL_KEYS.filter((k) => sheet.skillProficiencies[k] === 1).map((k) => ({ key: k, text: label(k) }))}
          picked={value.expertise ?? []}
          limit={spec.expertise.choose}
          onToggle={(k) => onChange({ ...value, expertise: toggle(value.expertise as string[] | undefined, k, spec.expertise!.choose) as SkillKey[] })}
        />
      )}
      {spec.saves && (
        <PickList
          title={`SAVING THROWS (CHOOSE ${spec.saves.choose})`}
          options={(spec.saves.from ?? ABILITIES).map((a) => ({ key: a, text: a.toUpperCase(), disabled: sheet.saveProficiencies.includes(a), note: 'already proficient' }))}
          picked={value.saves ?? []}
          limit={spec.saves.choose}
          onToggle={(k) => onChange({ ...value, saves: toggle(value.saves as string[] | undefined, k, spec.saves!.choose) as AbilityKey[] })}
        />
      )}
      {spec.tools && (
        <div className="forge-stack">
          <span className="forge-label">TOOLS (TYPE {spec.tools.choose})</span>
          {Array.from({ length: spec.tools.choose }, (_, i) => (
            <input
              key={i}
              type="text"
              className="forge-input"
              aria-label={`Tool ${i + 1}`}
              maxLength={60}
              value={value.tools?.[i] ?? ''}
              onChange={(e) => {
                const next = [...(value.tools ?? [])];
                next[i] = e.target.value;
                onChange({ ...value, tools: next.filter((t, j) => t.trim() || j < i) });
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PickList({ title, options, picked, limit, onToggle }: {
  title: string;
  options: Array<{ key: string; text: string; disabled?: boolean; note?: string }>;
  picked: readonly string[];
  limit: number;
  onToggle: (key: string) => void;
}) {
  return (
    <div className="forge-stack">
      <div className="forge-row-between">
        <span className="forge-label">{title}</span>
        <span className="badge tabular">{picked.length} / {limit}</span>
      </div>
      <div className="pill-row">
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            className={`pill ${picked.includes(o.key) ? 'active' : ''}`}
            aria-pressed={picked.includes(o.key)}
            disabled={o.disabled || (!picked.includes(o.key) && picked.length >= limit)}
            title={o.disabled ? o.note : undefined}
            onClick={() => onToggle(o.key)}
          >
            {o.text}
          </button>
        ))}
      </div>
    </div>
  );
}
