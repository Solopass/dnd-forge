import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import {
  PASSIVES_STRIP_LABELS,
  PASSIVES_STRIP_MODES,
  TICKER_FEED_IDS,
  TICKER_FEED_LABELS,
  TICKER_SPEED_LABELS,
  TICKER_SPEEDS,
  getPassivesBar,
  getTickerFeeds,
  getTickerSpeed,
  moveTickerFeed,
  setPassivesBar,
  setTickerSpeed,
  toggleTickerFeed,
} from '../../engine/column-layout';
import { concentrationOf } from '../../engine/combat-machine';
import { exhaustionD20Penalty } from '../../engine/edition-rules';
import { SKILL_ABILITY_MAP } from '../../engine/rules-math';
import { breakdownText } from '../../engine/stat-breakdown';
import type { SkillKey } from '../../types/core';
import type { TickerFeedId } from '../../types/column-layout';
import { BreakdownTrigger } from '../sheet/StatBreakdown';
import { handleContextMenuKey, useContextMenu } from '../ContextMenuProvider';
import type { ContextMenuItem } from '../ContextMenu';
import type { AppSectionProps } from './types';

const ALL_SKILLS = Object.keys(SKILL_ABILITY_MAP) as SkillKey[];

type TickerTone = 'teal' | 'blue' | 'amber' | 'danger' | 'gold' | 'muted';

interface TickerSegment {
  id: TickerFeedId;
  tag: string;
  tone: TickerTone;
  content: ReactNode;
}

function formatSkillLabel(key: SkillKey): string {
  return key
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatGoldSummary(currency: { cp: number; sp: number; ep: number; gp: number; pp: number } | undefined): string {
  if (!currency) return '0 gp';
  const totalGp = currency.pp * 10 + currency.gp + currency.ep * 0.5 + currency.sp * 0.1 + currency.cp * 0.01;
  return `${Number.isInteger(totalGp) ? totalGp : totalGp.toFixed(1)} gp`;
}

function renderPassiveChips(store: AppSectionProps['store'], useTitle = false) {
  const sheet = store.resolvedSheet;
  const items = [
    { key: 'perc', label: 'PERC', val: sheet.passivePerception, bd: sheet.breakdowns['passive.perception'], title: 'Passive Perception' },
    { key: 'inv', label: 'INV', val: sheet.passiveInvestigation, bd: sheet.breakdowns['passive.investigation'], title: 'Passive Investigation' },
    { key: 'ins', label: 'INS', val: sheet.passiveInsight, bd: sheet.breakdowns['passive.insight'], title: 'Passive Insight' },
  ] as const;
  return (
    <span className="beyond-ticker__group" aria-label={useTitle ? undefined : 'Passive senses'}>
      {items.map((it) => {
        const cls = `beyond-passive-chip beyond-passive-chip--${it.key} tabular`;
        if (useTitle) {
          const tip = it.bd ? `${it.title} ${it.val}: ${breakdownText(it.bd)}` : `${it.title} ${it.val}`;
          return (
            <span key={it.key} className={cls} title={tip}>
              <span className="beyond-passive-chip__label">{it.label}</span>
              <strong>{it.val}</strong>
            </span>
          );
        }
        return (
          <BreakdownTrigger key={it.key} as="span" className={cls} breakdown={it.bd}>
            <span className="beyond-passive-chip__label">{it.label}</span>
            <strong>{it.val}</strong>
          </BreakdownTrigger>
        );
      })}
    </span>
  );
}

function renderSkillPills(store: AppSectionProps['store'], isDuplicate = false) {
  const sheet = store.resolvedSheet;
  const penalty = exhaustionD20Penalty(sheet.exhaustion, sheet.ruleset);
  const profSkills = ALL_SKILLS.filter((sk) =>
    sheet.skills[sk].modifiers.some((m) => m.id.startsWith('skill-prof-'))
  );
  if (profSkills.length === 0) {
    return <span className="forge-muted text-sm">No proficient skills yet</span>;
  }
  return (
    <span className="beyond-ticker__group" aria-label={isDuplicate ? undefined : 'Proficient skills'}>
      {profSkills.map((sk) => {
        const entry = sheet.skills[sk];
        const mod = entry.final + penalty;
        const sign = mod >= 0 ? '+' : '';
        const isExpert = entry.modifiers.some((m) => m.id.startsWith('skill-prof-') && m.id.includes('expert'));
        const label = formatSkillLabel(sk);
        return (
          <button
            key={sk}
            type="button"
            tabIndex={isDuplicate ? -1 : undefined}
            className="beyond-quick-skill-btn tabular"
            title={`Roll ${label} (${sign}${mod})${isExpert ? ' — Expertise' : ''}`}
            onClick={() => store.rollCheck({ label, modifier: mod, kind: 'skill', skill: sk })}
          >
            {isExpert && <span aria-hidden="true">★</span>}
            <span>{label}</span>
            <strong>{sign}{mod}</strong>
          </button>
        );
      })}
    </span>
  );
}

export function buildPassivesStripTailItems(ui: AppSectionProps['ui']): ContextMenuItem[] {
  const currentMode = getPassivesBar(ui.columns.config);
  const items: ContextMenuItem[] = [
    {
      key: 'mode',
      label: 'Style',
      closeOnSelect: true,
      pills: PASSIVES_STRIP_MODES.map((m) => ({
        key: `mode-${m}`,
        label: PASSIVES_STRIP_LABELS[m],
        active: currentMode === m,
        onSelect: () => ui.columns.updateSaved((c) => setPassivesBar(c, m)),
      })),
    },
  ];
  if (ui.columns.canCustomize || ui.openSettings) {
    items.push({ key: 'g-more', group: 'More' });
    if (ui.columns.canCustomize) {
      items.push({
        key: 'customize',
        label: 'Customize layout…',
        onSelect: () => ui.columns.start(),
      });
    }
    if (ui.openSettings) {
      items.push({
        key: 'settings-layout',
        label: 'Interface layout settings…',
        onSelect: () => ui.openSettings('layout'),
      });
    }
  }
  return items;
}

/** Compact inline passive senses for `passivesBar === 'compact'` (inside `.beyond-combat-strip`). */
export function CompactPassivesChips({ store, ui }: { store: AppSectionProps['store']; ui?: AppSectionProps['ui'] }) {
  const contextMenu = useContextMenu();
  const menuLabel = 'Passives strip settings';
  const buildMenuItems = (): ContextMenuItem[] =>
    ui ? [{ key: 'g-passives', group: menuLabel }, ...buildPassivesStripTailItems(ui)] : [];
  return (
    <div
      className="beyond-compact-passives"
      onContextMenu={ui ? (e) => contextMenu.openFromEvent(e, menuLabel, buildMenuItems()) : undefined}
      onKeyDown={ui ? (e) => handleContextMenuKey(e, contextMenu, menuLabel, buildMenuItems) : undefined}
    >
      {renderPassiveChips(store)}
    </div>
  );
}

/**
 * Beyond Classic scrolling news-ticker bar (continuous right-to-left marquee with
 * pause-on-hover/focus, manual pause button, and speed control) plus static bar option.
 */
export function ClassicPassivesTicker({
  store,
  ui,
  variant,
}: AppSectionProps & { variant: 'ticker' | 'bar' }) {
  const contextMenu = useContextMenu();
  const feedsKey = getTickerFeeds(ui.columns.config).join(',');
  const speed = getTickerSpeed(ui.columns.config);
  const [paused, setPaused] = useState(false);
  const [repeatCount, setRepeatCount] = useState(1);
  const viewportRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);

  const menuLabel = variant === 'ticker' ? 'Ticker settings' : 'Passives bar settings';
  const buildTickerMenuItems = (targetFeed?: TickerFeedId): ContextMenuItem[] => {
    const orderedFeeds = getTickerFeeds(ui.columns.config);
    const activeFeeds = new Set(orderedFeeds);
    const items: ContextMenuItem[] = [{ key: 'g-ticker', group: menuLabel }];
    if (variant === 'ticker') {
      items.push({
        key: 'pause',
        label: paused ? 'Resume ticker' : 'Pause ticker',
        onSelect: () => setPaused((p) => !p),
      });
      if (targetFeed && activeFeeds.has(targetFeed) && orderedFeeds.length > 1) {
        const idx = orderedFeeds.indexOf(targetFeed);
        const feedLabel = TICKER_FEED_LABELS[targetFeed];
        items.push({
          key: 'move-left',
          label: `Move ${feedLabel} left`,
          disabled: idx <= 0,
          onSelect: () => ui.columns.updateSaved((c) => moveTickerFeed(c, targetFeed, -1)),
        });
        items.push({
          key: 'move-right',
          label: `Move ${feedLabel} right`,
          disabled: idx < 0 || idx >= orderedFeeds.length - 1,
          onSelect: () => ui.columns.updateSaved((c) => moveTickerFeed(c, targetFeed, 1)),
        });
      }
      items.push({
        key: 'feeds',
        label: 'Show in ticker',
        minActive: 1,
        pills: TICKER_FEED_IDS.map((f) => ({
          key: `feed-${f}`,
          label: TICKER_FEED_LABELS[f],
          active: activeFeeds.has(f),
          onSelect: () => ui.columns.updateSaved((c) => toggleTickerFeed(c, f)),
        })),
      });
      items.push({
        key: 'speed',
        label: 'Scroll speed',
        closeOnSelect: true,
        pills: TICKER_SPEEDS.map((s) => ({
          key: `speed-${s}`,
          label: TICKER_SPEED_LABELS[s],
          active: speed === s,
          onSelect: () => ui.columns.updateSaved((c) => setTickerSpeed(c, s)),
        })),
      });
    }
    return [...items, ...buildPassivesStripTailItems(ui)];
  };
  const openTickerMenu = (e: ReactMouseEvent<Element>) => {
    const segEl = e.target instanceof Element ? e.target.closest('[data-ticker-feed]') : null;
    const feedAttr = segEl?.getAttribute('data-ticker-feed');
    const targetFeed = feedAttr && TICKER_FEED_IDS.includes(feedAttr as TickerFeedId)
      ? (feedAttr as TickerFeedId)
      : undefined;
    contextMenu.openFromEvent(e, menuLabel, buildTickerMenuItems(targetFeed));
  };

  const buildSegments = (isDuplicate: boolean): TickerSegment[] => {
    const feeds = feedsKey.split(',').filter(Boolean) as TickerFeedId[];
    const out: TickerSegment[] = [];
    const sheet = store.resolvedSheet;
    const raw = store.rawChar;
    const conc = concentrationOf(store.encounter, raw.id, raw.conditions);

    for (const feed of feeds) {
      if (feed === 'passives') {
        out.push({ id: 'passives', tag: 'PASSIVES', tone: 'teal', content: renderPassiveChips(store, true) });
      } else if (feed === 'skills') {
        out.push({ id: 'skills', tag: 'SKILLS', tone: 'blue', content: renderSkillPills(store, isDuplicate) });
      } else if (feed === 'defense') {
        const initSign = sheet.initiative.final >= 0 ? '+' : '';
        out.push({
          id: 'defense',
          tag: 'VITALS',
          tone: 'teal',
          content: (
            <span className="beyond-ticker__group tabular">
              <span className="beyond-passive-chip"><span className="beyond-passive-chip__label">AC</span><strong>{sheet.ac.final}</strong></span>
              <span className="beyond-passive-chip"><span className="beyond-passive-chip__label">INIT</span><strong>{initSign}{sheet.initiative.final}</strong></span>
              <span className="beyond-passive-chip"><span className="beyond-passive-chip__label">SPD</span><strong>{sheet.speed.final} ft</strong></span>
              <span className="beyond-passive-chip"><span className="beyond-passive-chip__label">PROF</span><strong>+{sheet.proficiencyBonus.final}</strong></span>
            </span>
          ),
        });
      } else if (feed === 'conditions' && (raw.conditions.length > 0 || conc?.spellName || raw.exhaustion > 0)) {
        out.push({
          id: 'conditions',
          tag: 'STATUS',
          tone: 'amber',
          content: (
            <span className="beyond-ticker__group">
              {conc?.spellName && <span className="badge">Conc: {conc.spellName}</span>}
              {raw.conditions.map((c) => (
                <span key={c} className="badge badge--danger">{c}</span>
              ))}
              {raw.exhaustion > 0 && <span className="badge tabular">Exh {raw.exhaustion}</span>}
            </span>
          ),
        });
      } else if (feed === 'combat' && store.encounter.initiativeRolled) {
        const activeName = store.encounter.combatants[store.encounter.activeTurnIndex]?.name ?? 'None';
        out.push({
          id: 'combat',
          tag: 'COMBAT',
          tone: 'danger',
          content: (
            <span className="beyond-ticker__group tabular">
              <span className="badge">Rnd {store.encounter.round}</span>
              <span className="beyond-ticker__text">Turn: <strong>{activeName}</strong></span>
            </span>
          ),
        });
      } else if (feed === 'resources') {
        const pools = sheet.resources
          .filter((r) => r.max > 0 && !r.id.startsWith('spell_slot_') && !r.id.startsWith('pact_slot_'))
          .slice(0, 6);
        if (pools.length > 0) {
          out.push({
            id: 'resources',
            tag: 'POOLS',
            tone: 'gold',
            content: (
              <span className="beyond-ticker__group tabular">
                {pools.map((p) => {
                  const canSpend = !isDuplicate && p.current > 0;
                  const canRestore = !isDuplicate && p.current < p.max;
                  return isDuplicate ? (
                    <span key={p.id} className="beyond-passive-chip">
                      <span className="beyond-passive-chip__label">{p.name}</span>
                      <strong>{p.current}/{p.max}</strong>
                    </span>
                  ) : (
                    <button
                      key={p.id}
                      type="button"
                      className="beyond-quick-skill-btn tabular"
                      title={
                        canSpend
                          ? `${p.name} (${p.current}/${p.max}) — click to spend 1, right-click to restore 1`
                          : `${p.name} (${p.current}/${p.max}) — click to restore 1`
                      }
                      aria-label={
                        canSpend
                          ? `Spend 1 ${p.name} (${p.current} of ${p.max} remaining)`
                          : `Restore 1 ${p.name} (${p.current} of ${p.max} remaining)`
                      }
                      onClick={() => {
                        if (canSpend) store.adjustResourcePool(p.id, -1);
                        else if (canRestore) store.adjustResourcePool(p.id, 1);
                      }}
                      onContextMenu={(e) => {
                        if (!canRestore) return;
                        e.preventDefault();
                        e.stopPropagation();
                        store.adjustResourcePool(p.id, 1);
                      }}
                    >
                      <span className="beyond-passive-chip__label">{p.name}</span>
                      <strong>{p.current}/{p.max}</strong>
                    </button>
                  );
                })}
              </span>
            ),
          });
        }
      } else if (feed === 'spellSlots') {
        const slots = sheet.resources.filter(
          (r) => r.max > 0 && (r.id.startsWith('spell_slot_') || r.id.startsWith('pact_slot_'))
        );
        if (slots.length > 0) {
          out.push({
            id: 'spellSlots',
            tag: 'SLOTS',
            tone: 'blue',
            content: (
              <span className="beyond-ticker__group tabular">
                {slots.map((s) => {
                  const shortName = s.name.replace(/ Spell Slots?/i, '').replace(/ Slots?/i, '');
                  const canSpend = !isDuplicate && s.current > 0;
                  const canRestore = !isDuplicate && s.current < s.max;
                  return isDuplicate ? (
                    <span key={s.id} className="beyond-passive-chip">
                      <span className="beyond-passive-chip__label">{shortName}</span>
                      <strong>{s.current}/{s.max}</strong>
                    </span>
                  ) : (
                    <button
                      key={s.id}
                      type="button"
                      className="beyond-quick-skill-btn tabular"
                      title={
                        canSpend
                          ? `${s.name} (${s.current}/${s.max}) — click to spend 1, right-click to restore 1`
                          : `${s.name} (${s.current}/${s.max}) — click to restore 1`
                      }
                      aria-label={
                        canSpend
                          ? `Spend 1 ${shortName} slot (${s.current} of ${s.max} remaining)`
                          : `Restore 1 ${shortName} slot (${s.current} of ${s.max} remaining)`
                      }
                      onClick={() => {
                        if (canSpend) store.adjustResourcePool(s.id, -1);
                        else if (canRestore) store.adjustResourcePool(s.id, 1);
                      }}
                      onContextMenu={(e) => {
                        if (!canRestore) return;
                        e.preventDefault();
                        e.stopPropagation();
                        store.adjustResourcePool(s.id, 1);
                      }}
                    >
                      <span className="beyond-passive-chip__label">{shortName}</span>
                      <strong>{s.current}/{s.max}</strong>
                    </button>
                  );
                })}
              </span>
            ),
          });
        }
      } else if (feed === 'attunement') {
        const attuned = raw.items.filter((i) => i.attuned).map((i) => i.name);
        out.push({
          id: 'attunement',
          tag: 'ATTUNED',
          tone: 'gold',
          content: (
            <span className="beyond-ticker__group tabular">
              <span className="beyond-passive-chip">
                <span className="beyond-passive-chip__label">{sheet.attunementCount}/3</span>
                <strong>{attuned.length > 0 ? attuned.join(', ') : 'None'}</strong>
              </span>
            </span>
          ),
        });
      } else if (feed === 'currency') {
        out.push({
          id: 'currency',
          tag: 'GOLD',
          tone: 'gold',
          content: (
            <span className="beyond-ticker__group tabular">
              <span className="beyond-passive-chip">
                <strong>{formatGoldSummary(raw.currency)}</strong>
              </span>
            </span>
          ),
        });
      } else if (feed === 'xp') {
        out.push({
          id: 'xp',
          tag: 'XP',
          tone: 'muted',
          content: (
            <span className="beyond-ticker__group tabular">
              <span className="beyond-passive-chip">
                <span className="beyond-passive-chip__label">LVL {sheet.totalLevel}</span>
                <strong>{raw.xp ?? 0} XP</strong>
              </span>
            </span>
          ),
        });
      } else if (feed === 'senses') {
        const extras = [
          raw.speeds?.fly ? `Fly ${raw.speeds.fly} ft` : '',
          raw.speeds?.swim ? `Swim ${raw.speeds.swim} ft` : '',
          raw.speeds?.climb ? `Climb ${raw.speeds.climb} ft` : '',
          raw.speeds?.burrow ? `Burrow ${raw.speeds.burrow} ft` : '',
          sheet.senses.darkvision > 0 ? `DV ${sheet.senses.darkvision} ft` : '',
          sheet.senses.blindsight > 0 ? `BS ${sheet.senses.blindsight} ft` : '',
          sheet.senses.tremorsense > 0 ? `TS ${sheet.senses.tremorsense} ft` : '',
          sheet.senses.truesight > 0 ? `Truesight ${sheet.senses.truesight} ft` : '',
        ].filter(Boolean);
        out.push({
          id: 'senses',
          tag: 'SPEEDS',
          tone: 'teal',
          content: (
            <span className="beyond-ticker__group tabular">
              <span className="beyond-passive-chip">
                <span className="beyond-passive-chip__label">WALK</span>
                <strong>{sheet.speed.final} ft</strong>
              </span>
              {extras.map((e) => (
                <span key={e} className="beyond-passive-chip"><strong>{e}</strong></span>
              ))}
            </span>
          ),
        });
      } else if (feed === 'latestRoll' && store.consoleLines.length > 0) {
        out.push({
          id: 'latestRoll',
          tag: 'LATEST',
          tone: 'muted',
          content: <span className="beyond-ticker__latest">{store.consoleLines[0]?.text}</span>,
        });
      } else if (feed === 'hp') {
        const effMax = Math.max(0, sheet.hp.max - (sheet.hp.maxPenalty ?? 0));
        const tempHp = sheet.hp.temp ?? 0;
        const hpTone: TickerTone =
          effMax > 0 && sheet.hp.current <= Math.floor(effMax / 4)
            ? 'danger'
            : sheet.hp.current < effMax
              ? 'amber'
              : 'teal';
        out.push({
          id: 'hp',
          tag: 'HP',
          tone: hpTone,
          content: (
            <span className="beyond-ticker__group tabular">
              <span className="beyond-passive-chip">
                <strong>{sheet.hp.current}/{effMax}</strong>
              </span>
              {tempHp > 0 && (
                <span className="beyond-passive-chip">
                  <span className="beyond-passive-chip__label">TEMP</span>
                  <strong>+{tempHp}</strong>
                </span>
              )}
            </span>
          ),
        });
      } else if (feed === 'inspiration') {
        const hasInsp = Boolean(sheet.inspiration);
        out.push({
          id: 'inspiration',
          tag: 'INSP',
          tone: hasInsp ? 'gold' : 'muted',
          content: (
            <span className="beyond-ticker__group">
              <span className="beyond-passive-chip">
                <strong>{hasInsp ? 'Inspired' : 'None'}</strong>
              </span>
            </span>
          ),
        });
      }
    }

    if (out.length === 0) {
      out.push({ id: 'passives', tag: 'PASSIVES', tone: 'teal', content: renderPassiveChips(store, true) });
    }
    return out;
  };

  const segmentsA = useMemo(() => buildSegments(false), [feedsKey, store]);
  const segmentsB = useMemo(() => buildSegments(true), [feedsKey, store]);

  useEffect(() => {
    if (variant !== 'ticker') return;
    const viewport = viewportRef.current;
    const sample = measureRef.current;
    if (!viewport || !sample) return;

    const recalc = () => {
      const vw = viewport.clientWidth;
      const sw = sample.scrollWidth;
      if (vw > 0 && sw > 0) {
        const needed = Math.min(8, Math.max(1, Math.ceil(vw / sw)));
        setRepeatCount((prev) => (prev === needed ? prev : needed));
      }
    };

    recalc();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(recalc);
    ro.observe(viewport);
    ro.observe(sample);
    return () => ro.disconnect();
  }, [variant, feedsKey, segmentsA.length]);

  if (variant === 'bar') {
    return (
      <div
        className="beyond-passives-bar"
        role="region"
        aria-label="Passives and proficient skills"
        onContextMenu={openTickerMenu}
        onKeyDown={(e) => handleContextMenuKey(e, contextMenu, menuLabel, buildTickerMenuItems)}
      >
        {renderPassiveChips(store, true)}
        <span className="beyond-passives-bar__sep" aria-hidden="true" />
        <div className="beyond-passives-bar__skills">{renderSkillPills(store)}</div>
        <button
          type="button"
          className="beyond-ticker__ctrl beyond-passives-bar__ctrl"
          aria-label="Passives bar settings"
          title="Switch between Ticker, Bar, Compact, or Off"
          onClick={(e) => contextMenu.openAtElement(e.currentTarget, menuLabel, buildTickerMenuItems())}
        >
          ⚙
        </button>
      </div>
    );
  }

  const renderTrackItems = (prefix: string, list: TickerSegment[]) =>
    list.map((seg) => (
      <span key={`${prefix}-${seg.id}`} className="beyond-ticker__item" data-ticker-feed={seg.id}>
        <span className={`beyond-ticker__tag beyond-ticker__tag--${seg.tone}`}>{seg.tag}</span>
        {seg.content}
        <span className="beyond-ticker__sep" aria-hidden="true">•</span>
      </span>
    ));

  const extraRepeats = Array.from({ length: Math.max(0, repeatCount - 1) }, (_, idx) => idx);
  const fullLoopRepeats = Array.from({ length: repeatCount }, (_, idx) => idx);

  return (
    <div
      className={`beyond-ticker beyond-ticker--${speed} ${paused ? 'beyond-ticker--paused' : ''}`}
      role="region"
      aria-label="Character ticker"
      onContextMenu={openTickerMenu}
      onKeyDown={(e) => handleContextMenuKey(e, contextMenu, menuLabel, buildTickerMenuItems)}
    >
      <div className="beyond-ticker__viewport" ref={viewportRef}>
        <div className="beyond-ticker__track">
          <div className="beyond-ticker__half">
            <div className="beyond-ticker__set" ref={measureRef}>
              {renderTrackItems('a0', segmentsA)}
            </div>
            {extraRepeats.map((i) => (
              <div key={`a-rep-${i}`} className="beyond-ticker__set beyond-ticker__set--dup" aria-hidden="true">
                {renderTrackItems(`a${i + 1}`, segmentsB)}
              </div>
            ))}
          </div>
          <div className="beyond-ticker__half beyond-ticker__set--dup" aria-hidden="true">
            {fullLoopRepeats.map((i) => (
              <div key={`b-rep-${i}`} className="beyond-ticker__set">
                {renderTrackItems(`b${i}`, segmentsB)}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="beyond-ticker__controls">
        <button
          type="button"
          className="beyond-ticker__ctrl"
          aria-label={paused ? 'Resume ticker scroll' : 'Pause ticker scroll'}
          aria-pressed={paused}
          title={paused ? 'Resume ticker (hover also pauses)' : 'Pause ticker (hover also pauses)'}
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? '▸' : '‖'}
        </button>
        <button
          type="button"
          className="beyond-ticker__ctrl"
          aria-label="Ticker settings"
          title="Ticker feeds, speed, and style (Ticker / Bar / Compact / Off)"
          onClick={(e) => contextMenu.openAtElement(e.currentTarget, menuLabel, buildTickerMenuItems())}
        >
          ⚙
        </button>
      </div>
    </div>
  );
}
