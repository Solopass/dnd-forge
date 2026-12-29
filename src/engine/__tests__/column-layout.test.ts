import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HERO_ITEMS,
  availableBlocks,
  clampWidth,
  columnShape,
  defaultColumnLayout,
  getHeroItems,
  getPassivesBar,
  getTickerFeeds,
  getTickerSpeed,
  isDefaultColumnLayout,
  moveBlock,
  moveBlockToSide,
  moveCenter,
  moveHeroItem,
  moveTickerFeed,
  normalizeColumnLayout,
  normalizeHeroItems,
  normalizeTickerFeeds,
  resizeColumn,
  setBlockHidden,
  setCenterHidden,
  setPassivesBar,
  setStrip,
  setTickerSpeed,
  toggleHeroItem,
  toggleTickerFeed,
  visibleBlocks,
} from '../column-layout';

describe('column layout defaults', () => {
  it('Classic: four blocks left, six tabs, slim strip; the Abilities block waits for a hidden strip', () => {
    const cfg = defaultColumnLayout('classic');
    expect(cfg.blocks.map((b) => b.id)).toEqual(['hp', 'abilities', 'resources', 'skills']);
    expect(cfg.center.map((c) => c.id)).toEqual(['actions', 'spells', 'inventory', 'features', 'description', 'companions']);
    expect(visibleBlocks('classic', cfg, 'left').map((b) => b.id)).toEqual(['hp', 'resources', 'skills']);
    expect(visibleBlocks('classic', setStrip(cfg, 'hidden'), 'left').map((b) => b.id)).toEqual(['hp', 'abilities', 'resources', 'skills']);
    expect(isDefaultColumnLayout('classic', cfg)).toBe(true);
  });
  it('Unified: abilities shown, three sections', () => {
    const cfg = defaultColumnLayout('unified');
    expect(visibleBlocks('unified', cfg, 'left').map((b) => b.id)).toEqual(['hp', 'abilities', 'resources', 'skills']);
    expect(cfg.center.map((c) => c.id)).toEqual(['actions', 'companions', 'description']);
  });
});

describe('moving, hiding, resizing', () => {
  it('moves up and down inside one side and skips the other side', () => {
    let cfg = defaultColumnLayout('unified');
    cfg = moveBlockToSide(cfg, 'abilities', 'right');
    cfg = moveBlock('unified', cfg, 'skills', -1);
    expect(visibleBlocks('unified', cfg, 'left').map((b) => b.id)).toEqual(['hp', 'skills', 'resources']);
    expect(visibleBlocks('unified', cfg, 'right').map((b) => b.id)).toEqual(['abilities']);
    expect(moveBlock('unified', cfg, 'hp', -1)).toBe(cfg);
  });
  it('the Abilities block that is not drawn in Classic is skipped when moving', () => {
    const cfg = defaultColumnLayout('classic');
    const next = moveBlock('classic', cfg, 'resources', -1);
    expect(visibleBlocks('classic', next, 'left').map((b) => b.id)).toEqual(['resources', 'hp', 'skills']);
  });
  it('the last visible block and the last visible section cannot be hidden', () => {
    let cfg = defaultColumnLayout('unified');
    for (const id of ['hp', 'abilities', 'resources', 'skills'] as const) cfg = setBlockHidden('unified', cfg, id, true);
    expect(availableBlocks('unified', cfg).filter((b) => !b.hidden)).toHaveLength(1);
    let c2 = defaultColumnLayout('unified');
    for (const id of ['actions', 'companions', 'description'] as const) c2 = setCenterHidden(c2, id, true);
    expect(c2.center.filter((c) => !c.hidden)).toHaveLength(1);
  });
  it('moves centre sections and clamps widths', () => {
    const cfg = moveCenter(defaultColumnLayout('classic'), 'companions', -1);
    expect(cfg.center.map((c) => c.id).slice(-2)).toEqual(['companions', 'description']);
    expect(resizeColumn(cfg, 'left', 5).leftWidth).toBe(240);
    expect(resizeColumn(cfg, 'right', 99999).rightWidth).toBe(620);
    expect(resizeColumn(resizeColumn(cfg, 'left', 300), 'left', null).leftWidth).toBeNull();
  });
  it('columnShape: a moved block opens the right column even with the combat rail off', () => {
    const cfg = defaultColumnLayout('classic');
    expect(columnShape('classic', cfg, { combatRail: false, flat: false })).toBe('lc');
    expect(columnShape('classic', moveBlockToSide(cfg, 'skills', 'right'), { combatRail: false, flat: false })).toBe('lcr');
    expect(columnShape('classic', moveBlockToSide(cfg, 'skills', 'right'), { combatRail: false, flat: true })).toBe('lc');
  });
  it('flat (narrow screens) ignores sides but not hidden blocks', () => {
    let cfg = moveBlockToSide(defaultColumnLayout('unified'), 'hp', 'right');
    cfg = setBlockHidden('unified', cfg, 'skills', true);
    expect(visibleBlocks('unified', cfg, 'left', true).map((b) => b.id)).toEqual(['abilities', 'resources', 'hp']);
    expect(visibleBlocks('unified', cfg, 'right', true)).toEqual([]);
  });
});

describe('normalizeColumnLayout with hostile input', () => {
  it('gives the defaults for anything that is not an object', () => {
    for (const bad of [null, undefined, 5, 'x', [], true]) {
      expect(normalizeColumnLayout('classic', bad)).toEqual(defaultColumnLayout('classic'));
    }
  });
  it('keeps known ids once, drops unknown ones, adds missing ones, clamps numbers', () => {
    const cfg = normalizeColumnLayout('classic', {
      leftWidth: 1e9,
      rightWidth: 'wide',
      strip: 'giant',
      rail: 'icons',
      blocks: [
        { id: 'skills', side: 'right', hidden: true, size: 'large' },
        { id: 'skills', side: 'left' },
        { id: '__proto__', side: 'left' },
        { id: 'constructor' },
        { id: 'resources', side: 'sideways', hidden: 'yes', size: 'huge' },
        'junk',
        null,
      ],
      center: [{ id: 'spells' }, { id: 'spells' }, { id: 'nope' }, { id: 'actions', hidden: true }],
    });
    expect(cfg.leftWidth).toBe(560);
    expect(cfg.rightWidth).toBeNull();
    expect(cfg.strip).toBe('slim');
    expect(cfg.rail).toBe('full');
    expect(cfg.blocks.map((b) => b.id)).toEqual(['skills', 'resources', 'hp', 'abilities']);
    expect(cfg.blocks[0]).toEqual({ id: 'skills', side: 'right', hidden: true, size: 'large' });
    expect(cfg.blocks[1]).toEqual({ id: 'resources', side: 'left', hidden: false, size: 'normal' });
    expect(cfg.center.map((c) => c.id)).toEqual(['spells', 'actions', 'inventory', 'features', 'description', 'companions']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('never ends with everything hidden, and ignores a huge list', () => {
    const all = ['hp', 'abilities', 'resources', 'skills'].map((id) => ({ id, hidden: true }));
    const cfg = normalizeColumnLayout('unified', { blocks: [...all, ...Array.from({ length: 5000 }, () => ({ id: 'hp' }))], center: [{ id: 'actions', hidden: true }, { id: 'companions', hidden: true }, { id: 'description', hidden: true }] });
    expect(cfg.blocks.some((b) => !b.hidden)).toBe(true);
    expect(cfg.center.some((c) => !c.hidden)).toBe(true);
    expect(cfg.blocks).toHaveLength(4);
  });
  it('is idempotent and survives a JSON round trip', () => {
    const once = normalizeColumnLayout('unified', { leftWidth: 300, rail: 'icons', blocks: [{ id: 'abilities', side: 'right' }] });
    expect(normalizeColumnLayout('unified', JSON.parse(JSON.stringify(once)))).toEqual(once);
    expect(once.rail).toBe('icons');
  });
  it('clampWidth refuses non-numbers', () => {
    expect(clampWidth('left', NaN)).toBeNull();
    expect(clampWidth('left', '300')).toBeNull();
    expect(clampWidth('left', 300.4)).toBe(300);
  });
});

describe('heroItems helpers', () => {
  it('defaults Classic heroItems and preserves empty arrays on normalize', () => {
    expect(getHeroItems(defaultColumnLayout('classic'))).toEqual([...DEFAULT_HERO_ITEMS]);
    expect(normalizeHeroItems(undefined)).toEqual([...DEFAULT_HERO_ITEMS]);
    expect(normalizeHeroItems([])).toEqual([]);
    expect(normalizeHeroItems(['ac', 'ac', 'bogus', 123, 'xp'])).toEqual(['ac', 'xp']);
  });
  it('toggles and reorders hero banner items', () => {
    const base = defaultColumnLayout('classic');
    const added = toggleHeroItem(base, 'xp');
    expect(getHeroItems(added)).toContain('xp');
    const removed = toggleHeroItem(added, 'xp');
    expect(getHeroItems(removed)).not.toContain('xp');
    const moved = moveHeroItem(base, 'passive', -1);
    expect(getHeroItems(moved).slice(0, 2)).toEqual(['passive', 'hp']);
    expect(moveHeroItem(base, 'hp', -1)).toBe(base);
  });
});

describe('passivesBar and tickerFeeds helpers', () => {
  it('defaults Classic passivesBar to ticker with passives and skills feeds', () => {
    const base = defaultColumnLayout('classic');
    expect(getPassivesBar(base)).toBe('ticker');
    expect(getTickerFeeds(base)).toEqual(['passives', 'skills']);
    expect(normalizeTickerFeeds([])).toEqual(['passives', 'skills']);
    expect(normalizeTickerFeeds(['skills', 'skills', 'bogus', 'combat'])).toEqual(['skills', 'combat']);
  });
  it('switches passivesBar mode and never removes the last ticker feed', () => {
    const base = defaultColumnLayout('classic');
    expect(getPassivesBar(setPassivesBar(base, 'bar'))).toBe('bar');
    expect(getPassivesBar(setPassivesBar(base, 'compact'))).toBe('compact');
    expect(getPassivesBar(setPassivesBar(base, 'off'))).toBe('off');
    const withCombat = toggleTickerFeed(base, 'combat');
    expect(getTickerFeeds(withCombat)).toEqual(['passives', 'skills', 'combat']);
    const onlyOne = toggleTickerFeed(base, 'passives');
    expect(getTickerFeeds(onlyOne)).toEqual(['skills']);
    expect(getTickerFeeds(toggleTickerFeed(onlyOne, 'skills'))).toEqual(['skills']);
    expect(getTickerSpeed(base)).toBe('normal');
    expect(getTickerSpeed(setTickerSpeed(base, 'slow'))).toBe('slow');
    expect(getTickerSpeed(setTickerSpeed(base, 'fast'))).toBe('fast');
    const withCombatMoved = moveTickerFeed(withCombat, 'combat', -1);
    expect(getTickerFeeds(withCombatMoved)).toEqual(['passives', 'combat', 'skills']);
    expect(moveTickerFeed(base, 'passives', -1)).toBe(base);
    expect(moveTickerFeed(base, 'skills', 1)).toBe(base);
  });
});
