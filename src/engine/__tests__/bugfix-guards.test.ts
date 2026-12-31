import { describe, expect, it } from 'vitest';
import type { CombatantNode, TerrainCell } from '../../types/combat';
import { resolveConditionRollMode } from '../conditions';
import { evaluateDiceExpression, isRollableExpression } from '../dice';
import { getEncounterMultiplier } from '../encounter-math';
import { BUILTIN_LAYOUT_PRESETS, resizeWidget } from '../layout-engine';
import { canCompress, decodeSignal } from '../live-signal';
import { monsterSaveBonus } from '../monster-abilities';
import { decodeSetupShareCode, encodeSetupShareCode } from '../setup-sharing';
import { tabletopSoundboard } from '../soundboard';
import { explainPreparedLimit } from '../spell-limits';
import { rowsFromText } from '../table-tools';
import { BUILTIN_THEMES } from '../themes';
import { computeVisionField } from '../vtt-vision';

describe('soundboard setVolume guards', () => {
  it('ignores non-finite volume values instead of propagating NaN', () => {
    tabletopSoundboard.setVolume(0.4);
    expect(tabletopSoundboard.getVolume()).toBe(0.4);

    tabletopSoundboard.setVolume(Number.NaN);
    expect(tabletopSoundboard.getVolume()).toBe(0.4);

    tabletopSoundboard.setVolume(Number.POSITIVE_INFINITY);
    expect(tabletopSoundboard.getVolume()).toBe(0.4);
  });
});

describe('dice syntax and defensive guards', () => {
  it('skips zero-sided or zero-count dice terms cleanly', () => {
    const zeroSides = evaluateDiceExpression('1d0 + 3', 'normal', 20, () => 0.5);
    expect(zeroSides.terms).toHaveLength(0);
    expect(zeroSides.total).toBe(3);

    const zeroCount = evaluateDiceExpression('0d6 + 2', 'normal', 20, () => 0.5);
    expect(zeroCount.terms).toHaveLength(0);
    expect(zeroCount.total).toBe(2);
  });

  it('clamps huge dice counts and side counts to safe bounds', () => {
    const huge = evaluateDiceExpression('999999d99999', 'normal', 20, () => 0);
    expect(huge.terms).toHaveLength(1);
    expect(huge.terms[0]!.kept).toHaveLength(200);
    expect(huge.total).toBe(200);
  });

  it('rejects kh0, kl0, and trailing garbage in both validator and evaluator', () => {
    for (const bad of ['4d6kh0', '4d6kl0', '1d20+5foo', '2d6+', '1d6!']) {
      expect(isRollableExpression(bad)).toBe(false);
      const res = evaluateDiceExpression(bad, 'normal', 20, () => 0.5);
      expect(res.terms).toHaveLength(0);
      expect(res.total).toBe(0);
    }
    expect(isRollableExpression('4d6kh3+1')).toBe(true);
  });
});

describe('live-signal decompression cap', () => {
  it('rejects oversized decompressed DFO2 payloads inside pipeThrough', async () => {
    if (!canCompress()) return;
    const huge = 'a'.repeat(170_000);
    const stream = new CompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    void writer.write(new TextEncoder().encode(huge));
    void writer.close();
    const chunks: Uint8Array[] = [];
    const reader = stream.readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    const packed = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let offset = 0;
    for (const c of chunks) {
      packed.set(c, offset);
      offset += c.length;
    }
    let binary = '';
    for (const b of packed) binary += String.fromCharCode(b);
    const b64url = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await expect(decodeSignal('invite', `DFO2:${b64url}`)).rejects.toThrow(/oversized/i);
  });
});

describe('vtt-vision cache invalidation and clone safety', () => {
  const makeViewer = (overrides: Partial<CombatantNode> = {}): CombatantNode => ({
    id: 'pc-1',
    name: 'Hero',
    kind: 'pc',
    ac: 15,
    hp: { current: 20, max: 20, temp: 0 },
    initiative: 10,
    dexModifier: 2,
    conditions: [],
    turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    x: 2,
    y: 5,
    visionFeet: 60,
    ...overrides,
  });

  it('invalidates cache when secret door revealed flag changes', () => {
    const viewer = makeViewer();
    const hiddenSecret: TerrainCell[] = [{ x: 4, y: 5, kind: 'secret', doorOpen: true, revealed: false }];
    const revealedSecret: TerrainCell[] = [{ x: 4, y: 5, kind: 'secret', doorOpen: true, revealed: true }];

    const before = computeVisionField([viewer], 10, 10, 5, hiddenSecret);
    expect(before.visible.has('6,5')).toBe(false);

    const after = computeVisionField([viewer], 10, 10, 5, revealedSecret);
    expect(after.visible.has('6,5')).toBe(true);
  });

  it('invalidates cache when monsterMeta.senses changes in darkness', () => {
    const summonNoDv = makeViewer({
      id: 'sum-1',
      kind: 'summon',
      monsterMeta: { ac: 11, hp: 10, dexModifier: 0 },
    });
    const summonWithDv = makeViewer({
      id: 'sum-1',
      kind: 'summon',
      monsterMeta: { ac: 11, hp: 10, dexModifier: 0, senses: 'darkvision 30 ft.' },
    });

    const before = computeVisionField([summonNoDv], 10, 10, 5, [], { ambient: 'dark' });
    expect(before.visible.has('4,5')).toBe(false);

    const after = computeVisionField([summonWithDv], 10, 10, 5, [], { ambient: 'dark' });
    expect(after.visible.has('4,5')).toBe(true);
  });

  it('clones cached sets so caller mutation cannot poison subsequent lookups', () => {
    const viewer = makeViewer();
    const first = computeVisionField([viewer], 8, 8, 5);
    expect(first.visible.has('2,5')).toBe(true);
    first.visible.delete('2,5');

    const second = computeVisionField([viewer], 8, 8, 5);
    expect(second.visible.has('2,5')).toBe(true);
  });
});

describe('setup-sharing and layout-engine guards', () => {
  it('enforces strict hex colors and rejects oversized setup codes', () => {
    const baseTheme = BUILTIN_THEMES[0]!;
    const baseLayout = BUILTIN_LAYOUT_PRESETS[0]!;
    const poisoned = {
      schema: 'dnd-forge-setup-v1' as const,
      name: 'Test Setup',
      exportedAt: '2026-12-30T00:00:00Z',
      theme: {
        ...baseTheme,
        tokens: {
          ...baseTheme.tokens,
          accentBrand: 'red; background:url(javascript:alert(1))',
          bgBase: '#1a2b3c',
        },
      },
      layout: baseLayout,
    };
    const decoded = decodeSetupShareCode(encodeSetupShareCode(poisoned));
    expect(decoded.theme.tokens.accentBrand).toBe(baseTheme.tokens.accentBrand);
    expect(decoded.theme.tokens.bgBase).toBe('#1a2b3c');

    expect(() => decodeSetupShareCode(`FORGE-UI:${'A'.repeat(100_005)}`)).toThrow(/too large/i);
  });

  it('ignores non-finite heightPx values in resizeWidget', () => {
    const layout = BUILTIN_LAYOUT_PRESETS[0]!;
    const withHeight = resizeWidget(layout, 'vitals', 6, 'auto', 320);
    const vitals = (l: typeof layout) => l.widgets.find((w) => w.id === 'vitals')!;
    expect(vitals(withHeight).heightPx).toBe(320);
    expect(vitals(resizeWidget(withHeight, 'vitals', 6, 'auto', Number.NaN)).heightPx).toBe(320);
    expect(vitals(resizeWidget(withHeight, 'vitals', 6, 'auto', Number.POSITIVE_INFINITY)).heightPx).toBe(320);
  });
});

describe('rules and parsing guards from 03c1167', () => {
  it('shifts encounter multiplier ladder for small and large parties', () => {
    expect(getEncounterMultiplier(2, 4)).toBe(1.5);
    expect(getEncounterMultiplier(2, 2)).toBe(2);
    expect(getEncounterMultiplier(2, 6)).toBe(1);
    expect(getEncounterMultiplier(15, 2)).toBe(4);
    expect(getEncounterMultiplier(1, 6)).toBe(0.5);
  });

  it('handles multi-digit exhaustion levels in resolveConditionRollMode', () => {
    expect(resolveConditionRollMode(['Exhaustion 10'], 'attack').mode).toBe('disadvantage');
    expect(resolveConditionRollMode(['Exhaustion 10'], 'check').mode).toBe('disadvantage');
  });

  it('parses dash-weighted table rows like "3 - Dragon"', () => {
    expect(rowsFromText('3 - Dragon\n2: Goblin\nPlain')).toEqual([
      { weight: 3, text: 'Dragon' },
      { weight: 2, text: 'Goblin' },
      { weight: 1, text: 'Plain' },
    ]);
  });

  it('guards non-finite scores and modifiers in spell-limits and monster-abilities', () => {
    const parts = explainPreparedLimit(
      [{ className: 'Wizard', level: Number.NaN, hitDie: 6, casterProgression: 'full' }],
      { str: 0, dex: 0, con: 0, int: Number.POSITIVE_INFINITY, wis: 0, cha: 0 },
      '2014'
    );
    expect(parts[0]?.value).toBe(1);
    expect(Number.isFinite(monsterSaveBonus(undefined, 'dex', Number.NaN))).toBe(true);
    expect(monsterSaveBonus({ abilities: { str: Number.NaN } }, 'str', 0)).toBe(0);
  });
});
