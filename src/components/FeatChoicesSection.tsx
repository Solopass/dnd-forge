import { useMemo } from 'react';
import { onePerName } from '../engine/compendium-dedupe';
import { featChoiceSpec } from '../engine/feat-choices';
import { SKILL_KEYS } from '../engine/content-vocabulary';
import type { FeatChoices, RawCharacterState } from '../types/character';
import type { CompendiumEntity, FeatMeta } from '../types/compendium';
import type { AbilityKey, SkillKey } from '../types/core';

interface Props {
  feat: FeatMeta;
  sheet: Pick<RawCharacterState, 'baseAbilities' | 'bonusAbilities' | 'saveProficiencies' | 'skillProficiencies' | 'structuredProficiencies'> & Partial<Pick<RawCharacterState, 'ruleset'>>;
  /** Spells to pick granted spells from (the compendium), and whether one is on a class list. */
  spellPool?: readonly CompendiumEntity[];
  onList?: (spell: CompendiumEntity, list: string) => boolean;
  /** Class lists this feat's other copies already took (a repeatable Magic Initiate needs a new one). */
  takenLists?: readonly string[];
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
export function FeatChoicesSection({ feat, sheet, value, onChange, spellPool, onList, takenLists }: Props) {
  const spec = featChoiceSpec(feat);
  const list = value.spellList;
  const options = useMemo(() => {
    if (!spec?.spells || !list || !spellPool || !onList) return { cantrips: [] as CompendiumEntity[], level1: [] as CompendiumEntity[] };
    const onTheList = spellPool.filter((e) => e.category === 'spell' && onList(e, list));
    const unique = onePerName(onTheList, sheet.ruleset ?? '2024');
    const byName = (a: CompendiumEntity, b: CompendiumEntity) => a.name.localeCompare(b.name);
    return {
      cantrips: unique.filter((e) => (e.spellLevel ?? 0) === 0).sort(byName),
      level1: unique.filter((e) => e.spellLevel === 1).sort(byName),
    };
  }, [spec?.spells, list, spellPool, onList, sheet.ruleset]);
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
      {spec.spells && (
        <div className="forge-stack">
          <span className="forge-label">SPELLS FROM A CLASS LIST</span>
          <div className="forge-grid-2">
            <select
              className="forge-input"
              aria-label="Spell list"
              value={value.spellList ?? ''}
              onChange={(e) => onChange({ ...value, spellList: e.target.value || undefined, cantrips: [], spells: [] })}
            >
              <option value="">Choose a class list...</option>
              {spec.spells.lists.map((l) => (
                <option key={l} value={l} disabled={takenLists?.includes(l)}>
                  {label(l)}{takenLists?.includes(l) ? ' (already taken)' : ''}
                </option>
              ))}
            </select>
            <select
              className="forge-input"
              aria-label="Spellcasting ability"
              value={value.spellAbility ?? ''}
              onChange={(e) => onChange({ ...value, spellAbility: (e.target.value || undefined) as AbilityKey | undefined })}
            >
              <option value="">Casting ability...</option>
              {spec.spells.abilityFrom.map((a) => (
                <option key={a} value={a}>{a.toUpperCase()}</option>
              ))}
            </select>
          </div>
          {list && spec.spells.cantrips > 0 && (
            <PickList
              title={`CANTRIPS (CHOOSE ${spec.spells.cantrips})`}
              options={options.cantrips.map((e) => ({ key: e.id, text: e.name }))}
              picked={value.cantrips ?? []}
              limit={spec.spells.cantrips}
              onToggle={(k) => onChange({ ...value, cantrips: toggle(value.cantrips, k, spec.spells!.cantrips) })}
            />
          )}
          {list && spec.spells.level1 > 0 && (
            <PickList
              title={`LEVEL 1 SPELLS (CHOOSE ${spec.spells.level1})${spec.spells.freeCast ? ' · ONE FREE CAST A DAY' : ''}`}
              options={options.level1.map((e) => ({ key: e.id, text: e.name }))}
              picked={value.spells ?? []}
              limit={spec.spells.level1}
              onToggle={(k) => onChange({ ...value, spells: toggle(value.spells, k, spec.spells!.level1) })}
            />
          )}
        </div>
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
                while (next.length > 0 && !next[next.length - 1]?.trim()) next.pop();
                onChange({ ...value, tools: next });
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
