import { lazy, Suspense, useState } from 'react';
import { SKILL_ABILITY_MAP } from '../../engine/rules-math';
import type { ResolvedCharacterSheet } from '../../types/character';
import type { SkillKey } from '../../types/core';
import type { RollCheckInput } from '../../state/store/activities';
import type { SheetVariant } from './types';
import { BreakdownTrigger } from './StatBreakdown';

const SkillWheel = lazy(() => import('../SkillWheel').then((m) => ({ default: m.SkillWheel })));

export interface SkillsBlockProps {
  sheet: ResolvedCharacterSheet;
  layoutVariant?: SheetVariant;
  onRollCheck: (input: RollCheckInput) => void;
}

const ALL_SKILLS = Object.keys(SKILL_ABILITY_MAP) as SkillKey[];

function formatSkillLabel(key: SkillKey): string {
  return key
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** Passive scores and the skill list (wheel or list). Content only. */
export function SkillsBlock({ sheet, layoutVariant = 'classic', onRollCheck }: SkillsBlockProps) {
  const [skillsExpanded, setSkillsExpanded] = useState(true);
  const [skillFilter, setSkillFilter] = useState('');
  const [proficientOnly, setProficientOnly] = useState(false);
  const [skillView, setSkillView] = useState<'wheel' | 'list'>('wheel');
  // the Modular widget and the Unified column offer the wheel; Classic shows the list
  const isUnified = layoutVariant !== 'classic';
  const exhaustionCheckPenalty = sheet.ruleset === '2024' ? -2 * sheet.exhaustion : 0;

  const filteredSkills = ALL_SKILLS.filter((sk) => {
    if (!formatSkillLabel(sk).toLowerCase().includes(skillFilter.trim().toLowerCase())) {
      return false;
    }
    if (proficientOnly) {
      return sheet.skills[sk].modifiers.some((m) => m.id.startsWith('skill-prof-'));
    }
    return true;
  });

  return (
    <>
  <div className="forge-row-between vitals__row-between-3">
    <span className="forge-label tabular">
      PASSIVE:{' '}
      <BreakdownTrigger inline className="bd-pin-text" breakdown={sheet.breakdowns['passive.perception']}>PERC {sheet.passivePerception}</BreakdownTrigger>
      {' • '}
      <BreakdownTrigger inline className="bd-pin-text" breakdown={sheet.breakdowns['passive.investigation']}>INV {sheet.passiveInvestigation}</BreakdownTrigger>
      {' • '}
      <BreakdownTrigger inline className="bd-pin-text" breakdown={sheet.breakdowns['passive.insight']}>INS {sheet.passiveInsight}</BreakdownTrigger>
    </span>
    <div className="forge-row gap-1">
      {isUnified && (
        <div className="pill-row" role="group" aria-label="Skills display mode">
          <button
            type="button"
            className={`pill ${skillView === 'wheel' ? 'active' : ''}`}
            onClick={() => setSkillView('wheel')}
          >
            Wheel
          </button>
          <button
            type="button"
            className={`pill ${skillView === 'list' ? 'active' : ''}`}
            onClick={() => setSkillView('list')}
          >
            List
          </button>
        </div>
      )}
      <button type="button" className="btn" onClick={() => setSkillsExpanded((v) => !v)}>
        {skillsExpanded ? 'Hide' : 'Show'}
      </button>
    </div>
  </div>
  {skillsExpanded && isUnified && skillView === 'wheel' && (
    <Suspense fallback={null}>
      <SkillWheel
        sheet={sheet}
        exhaustionCheckPenalty={exhaustionCheckPenalty}
        onRollCheck={onRollCheck}
      />
    </Suspense>
  )}
  {skillsExpanded && (!isUnified || skillView === 'list') && (
    <>
      <div className="forge-row vitals__row-3">
        <input
          aria-label="Filter skills"
          type="text"
          placeholder="Filter skills..."
          value={skillFilter}
          onChange={(e) => setSkillFilter(e.target.value)}
          className="forge-input vitals__input-6"
        />
        <button
          type="button"
          className={`pill forge-nowrap ${proficientOnly ? 'active' : ''}`}
          aria-pressed={proficientOnly}
          onClick={() => setProficientOnly((v) => !v)}
          title="Show only proficient or expertise skills"
        >
          Prof Only
        </button>
      </div>
      {filteredSkills.map((skillKey) => {
        const stat = sheet.skills[skillKey];
        const sign = stat.final >= 0 ? '+' : '';
        const profMod = stat.modifiers.find((m) => m.id.startsWith('skill-prof-'));
        const badge =
          profMod?.source === 'Expertise'
            ? '★★ '
            : profMod?.source === 'Proficiency'
            ? '● '
            : profMod?.source === 'Half-Proficiency'
            ? '◐ '
            : '○ ';
        return (
          <div
            key={skillKey}
            className="forge-list-row vitals__list-row-2"
          >
            <BreakdownTrigger as="span" inline className="bd-pin-text" breakdown={sheet.breakdowns[`skill.${skillKey}`]}>
              <span style={{ color: profMod ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                {badge}
                {formatSkillLabel(skillKey)}
              </span>
            </BreakdownTrigger>
            <BreakdownTrigger breakdown={sheet.breakdowns[`skill.${skillKey}`]} pin={false}>
              <button
                type="button"
                className="btn tabular"
                onClick={() =>
                  onRollCheck({
                    label: formatSkillLabel(skillKey),
                    modifier: stat.final,
                    kind: 'skill',
                    skill: skillKey,
                    ability: SKILL_ABILITY_MAP[skillKey],
                  })
                }
              >
                {sign}{stat.final}
              </button>
            </BreakdownTrigger>
          </div>
        );
      })}
    </>
  )}
    </>
  );
}
