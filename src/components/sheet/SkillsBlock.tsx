import { lazy, Suspense, useState } from 'react';
import { exhaustionD20Penalty } from '../../engine/edition-rules';
import { SKILL_ABILITY_MAP } from '../../engine/rules-math';
import type { ResolvedCharacterSheet } from '../../types/character';
import type { SkillKey } from '../../types/core';
import type { RollCheckInput } from '../../state/store/activities';
import type { SheetVariant } from './types';
import { BreakdownTrigger } from './StatBreakdown';
import { handleContextMenuKey, useContextMenu } from '../ContextMenuProvider';
import type { ContextMenuItem } from '../ContextMenu';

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
  const contextMenu = useContextMenu();
  const [skillsExpanded, setSkillsExpanded] = useState(true);
  const [skillFilter, setSkillFilter] = useState('');
  const [proficientOnly, setProficientOnly] = useState(false);
  const [skillView, setSkillView] = useState<'wheel' | 'list'>('wheel');
  // the Modular widget and the Unified column offer the wheel; Classic shows the list
  const isUnified = layoutVariant !== 'classic';
  const exhaustionCheckPenalty = exhaustionD20Penalty(sheet.exhaustion, sheet.ruleset);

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
  <div className="card-header skills-block-header">
    <div className="forge-section-label">PASSIVES &amp; SKILLS</div>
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
      <button type="button" className="btn skills-toggle-btn" onClick={() => setSkillsExpanded((v) => !v)}>
        {skillsExpanded ? 'Hide' : 'Show'}
      </button>
    </div>
  </div>
  <div className="passive-strip" aria-label="Passive senses">
    <BreakdownTrigger as="div" className="passive-tile passive-tile--perc" breakdown={sheet.breakdowns['passive.perception']}>
      <span className="passive-tile__label">PERC</span>
      <strong className="passive-tile__val tabular">{sheet.passivePerception}</strong>
    </BreakdownTrigger>
    <BreakdownTrigger as="div" className="passive-tile passive-tile--inv" breakdown={sheet.breakdowns['passive.investigation']}>
      <span className="passive-tile__label">INV</span>
      <strong className="passive-tile__val tabular">{sheet.passiveInvestigation}</strong>
    </BreakdownTrigger>
    <BreakdownTrigger as="div" className="passive-tile passive-tile--ins" breakdown={sheet.breakdowns['passive.insight']}>
      <span className="passive-tile__label">INS</span>
      <strong className="passive-tile__val tabular">{sheet.passiveInsight}</strong>
    </BreakdownTrigger>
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
      <div className="skills-list">
      {filteredSkills.map((skillKey) => {
        const stat = sheet.skills[skillKey];
        const sign = stat.final >= 0 ? '+' : '';
        const profMod = stat.modifiers.find((m) => m.id.startsWith('skill-prof-'));
        const profKind =
          profMod?.source === 'Expertise'
            ? 'exp'
            : profMod?.source === 'Proficiency'
            ? 'prof'
            : profMod?.source === 'Half-Proficiency'
            ? 'half'
            : 'none';
        const badge =
          profKind === 'exp'
            ? '★★'
            : profKind === 'prof'
            ? '●'
            : profKind === 'half'
            ? '◐'
            : '○';
        const label = formatSkillLabel(skillKey);
        const modText = `${sign}${stat.final}`;
        const buildSkillItems = (): ContextMenuItem[] => [
          { key: 'g-skill', group: label },
          {
            key: 'roll',
            label: `Roll ${label} (${modText})`,
            onSelect: () =>
              onRollCheck({
                label,
                modifier: stat.final,
                kind: 'skill',
                skill: skillKey,
                ability: SKILL_ABILITY_MAP[skillKey],
              }),
          },
          {
            key: 'copy-mod',
            label: `Copy modifier (${modText})`,
            onSelect: () => {
              try {
                void navigator.clipboard?.writeText(`${label} ${modText}`);
              } catch {
                // ignore clipboard failure
              }
            },
          },
          {
            key: 'toggle-prof-only',
            label: proficientOnly ? 'Show all skills' : 'Show proficient only',
            onSelect: () => setProficientOnly((v) => !v),
          },
        ];
        return (
          <div
            key={skillKey}
            className={`forge-list-row skill-row skill-row--${profKind}`}
            onContextMenu={(e) => contextMenu.openFromEvent(e, `${label} actions`, buildSkillItems())}
            onKeyDown={(e) => handleContextMenuKey(e, contextMenu, `${label} actions`, buildSkillItems)}
          >
            <BreakdownTrigger as="span" inline className="skill-row__trigger" breakdown={sheet.breakdowns[`skill.${skillKey}`]}>
              <span className="skill-row__badge" aria-hidden="true">{badge}</span>
              <span className="skill-row__name">{formatSkillLabel(skillKey)}</span>
            </BreakdownTrigger>
            <BreakdownTrigger breakdown={sheet.breakdowns[`skill.${skillKey}`]} pin={false}>
              <button
                type="button"
                className={`btn tabular skill-row__mod ${profKind !== 'none' ? 'is-prof' : ''}`}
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
      </div>
    </>
  )}
    </>
  );
}
