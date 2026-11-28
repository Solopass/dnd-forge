import { describe, expect, it } from 'vitest';
import { computeVisibleCells } from '../vtt-vision';
import { resolveTargetAttack, resolveTargetSaves } from '../target-combat';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import {
  checkLineOfSightAndCover,
  getCombatantsInAoe,
  measureGridDistanceFeet,
  parseAoeFromActivity,
  parseAttackRangeFeet,
} from '../vtt-aoe';
import { generateRandomEncounter, generateRandomNpc, generateRandomTavern } from '../improv';
import { tabletopSoundboard } from '../soundboard';
import { CombatantNode } from '../../types/combat';
import { Activity } from '../../types/compendium';

describe('Tactical VTT Line-of-Sight & Target-Aware Combat', () => {
  it('computes PC vision radius and blocks line-of-sight behind wall cells', () => {
    const pc: CombatantNode = {
      id: 'pc-1',
      name: 'Ranger',
      kind: 'pc',
      x: 2,
      y: 2,
      visionFeet: 30, // 6 cells at 5ft/cell
      initiative: 15,
      dexModifier: 3,
      ac: 16,
      hp: { current: 30, max: 30, temp: 0 },
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };

    const visible = computeVisibleCells(pc ? [pc] : [], 12, 12, 5, [{ x: 4, y: 2, kind: 'wall' }]);
    // Origin and wall face are visible
    expect(visible.has('2,2')).toBe(true);
    expect(visible.has('3,2')).toBe(true);
    expect(visible.has('4,2')).toBe(true);
    // Behind the wall is occluded
    expect(visible.has('5,2')).toBe(false);
    expect(visible.has('6,2')).toBe(false);
    // Out of 30ft radius is occluded
    expect(visible.has('2,10')).toBe(false);
  });

  it('resolves targeted attacks with crit doubling, resistance halving, and immunity nullification', () => {
    const sword: Activity = {
      id: 'atk-1',
      name: 'Flame Tongue',
      type: 'attack',
      actionEconomy: 'action',
      attackBonusFormula: '+7',
      damageFormula: '2d6+4',
      damageType: 'fire',
    };

    const resistantTarget: CombatantNode = {
      id: 'mob-res',
      name: 'Fire Elemental',
      kind: 'monster',
      initiative: 10,
      dexModifier: 3,
      ac: 13,
      hp: { current: 50, max: 50, temp: 0 },
      conditions: [],
      monsterMeta: { ac: 13, hp: 50, dexModifier: 3, resistances: ['fire'] },
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };

    const hitRes = resolveTargetAttack(sword, resistantTarget, 'normal', 7, (expr) =>
      expr.startsWith('1d20')
        ? { total: 18, isCrit: false, isFumble: false }
        : { total: 15, isCrit: false, isFumble: false }
    );
    expect(hitRes.hit).toBe(true);
    expect(hitRes.appliedDamage).toBe(7); // floor(15 / 2)
    expect(hitRes.nextHp).toBe(43);

    const critRes = resolveTargetAttack(sword, resistantTarget, 'normal', 7, (expr) => {
      if (expr.startsWith('1d20')) return { total: 27, isCrit: true, isFumble: false };
      expect(expr).toBe('4d6+4'); // doubled dice on crit
      return { total: 20, isCrit: false, isFumble: false };
    });
    expect(critRes.isCrit).toBe(true);
    expect(critRes.appliedDamage).toBe(10);

    const immuneTarget: CombatantNode = {
      ...resistantTarget,
      id: 'mob-imm',
      monsterMeta: { ac: 13, hp: 50, dexModifier: 3, immunities: ['fire'] },
    };
    const immRes = resolveTargetAttack(sword, immuneTarget, 'normal', 7, () => ({
      total: 20,
      isCrit: false,
      isFumble: false,
    }));
    expect(immRes.hit).toBe(true);
    expect(immRes.appliedDamage).toBe(0);
    expect(immRes.nextHp).toBe(50);
  });

  it('resolves group AoE saves with half damage on pass and full damage on fail', () => {
    const fireball: Activity = {
      id: 'spell-fb',
      name: 'Fireball',
      type: 'save',
      actionEconomy: 'action',
      saveAbility: 'dex',
      saveDcFormula: '15',
      damageFormula: '8d6',
      damageType: 'fire',
    };

    const goblin: CombatantNode = {
      id: 'g1',
      name: 'Goblin',
      kind: 'monster',
      initiative: 12,
      dexModifier: 2,
      ac: 15,
      hp: { current: 30, max: 30, temp: 0 },
      conditions: [],
      turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false },
    };
    const ogre: CombatantNode = {
      ...goblin,
      id: 'o1',
      name: 'Ogre',
      dexModifier: -1,
      hp: { current: 59, max: 59, temp: 0 },
    };

    const outcomes = resolveTargetSaves(fireball, [goblin, ogre], 15, (expr) => {
      if (expr === '8d6') return { total: 28 };
      if (expr.includes('+2')) return { total: 16 }; // Goblin passes DC 15
      return { total: 8 }; // Ogre fails DC 15
    });

    expect(outcomes[0]?.passed).toBe(true);
    expect(outcomes[0]?.appliedDamage).toBe(14);
    expect(outcomes[0]?.nextHp).toBe(16);
    expect(outcomes[1]?.passed).toBe(false);
    expect(outcomes[1]?.appliedDamage).toBe(28);
    expect(outcomes[1]?.nextHp).toBe(31);
  });

  it('generates improv NPCs, taverns, scaled encounters, and clamps soundboard volume', () => {
    const npc = generateRandomNpc(() => 0.25);
    expect(npc.category).toBe('npc');
    expect(npc.title.length).toBeGreaterThan(3);

    const tavern = generateRandomTavern(() => 0.5);
    expect(tavern.category).toBe('location');
    expect(tavern.summary).toContain('Barkeep:');

    const enc = generateRandomEncounter([5, 5, 5, 5], 'Forest', () => 0.3);
    expect(enc.environment).toBe('Forest');
    expect(enc.monsters.length).toBeGreaterThan(0);
    expect(enc.adjustedXp).toBeGreaterThan(0);

    tabletopSoundboard.setVolume(1.5);
    expect(tabletopSoundboard.getVolume()).toBe(1);
    tabletopSoundboard.setVolume(-0.2);
    expect(tabletopSoundboard.getVolume()).toBe(0);
  });

  it('parses AoE shapes from spell text and finds overlapping tokens on the grid', () => {
    expect(parseAoeFromActivity({ name: 'Fireball', description: 'Each creature in a 20-foot-radius sphere.' })).toEqual({
      kind: 'sphere',
      radiusFeet: 20,
    });
    expect(parseAoeFromActivity({ name: 'Burning Hands', description: 'Each creature in a 15-foot cone.' })).toEqual({
      kind: 'cone',
      radiusFeet: 15,
    });
    expect(parseAoeFromActivity({ name: 'Lightning Bolt', description: 'A stroke of lightning forming a 100-foot line.' })).toEqual({
      kind: 'line',
      radiusFeet: 100,
    });

    const tokens = [
      { id: 'g1', name: 'Goblin 1', kind: 'monster' as const, x: 5, y: 5, ac: 15, hp: { current: 7, max: 7, temp: 0 }, initiative: 10, dexModifier: 2, conditions: [], turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false } },
      { id: 'g2', name: 'Goblin Far', kind: 'monster' as const, x: 18, y: 18, ac: 15, hp: { current: 7, max: 7, temp: 0 }, initiative: 10, dexModifier: 2, conditions: [], turnEconomyUsed: { action: false, bonus_action: false, reaction: false, free: false, special: false } },
    ];
    const hit = getCombatantsInAoe({ kind: 'sphere', x: 6, y: 5, radiusFeet: 20 }, tokens, 5);
    expect(hit.map((c) => c.id)).toEqual(['g1']);
  });

  it('parses weapon/spell ranges, measures grid distance, and detects wall cover or fog obscuration', () => {
    expect(parseAttackRangeFeet({ range: '30/120 ft.' })).toEqual({ normalFeet: 30, longFeet: 120 });
    expect(parseAttackRangeFeet({ description: 'Reach 10 ft.' })).toEqual({ normalFeet: 10 });
    expect(parseAttackRangeFeet({ name: 'Longsword' })).toEqual({ normalFeet: 5 });

    const attacker = { x: 2, y: 2, size: 'medium' as const };
    const near = { x: 3, y: 2, size: 'medium' as const };
    const far = { x: 10, y: 2, size: 'medium' as const };
    expect(measureGridDistanceFeet(attacker, near, 5)).toBe(5);
    expect(measureGridDistanceFeet(attacker, far, 5)).toBe(40);

    const encWithWall = {
      id: 'enc-1',
      name: 'Test',
      round: 1,
      activeTurnIndex: 0,
      combatants: [],
      activeEffects: [],
      log: [],
      map: {
        cols: 20,
        rows: 12,
        gridFeet: 5,
        templates: [],
        terrainCells: [{ x: 6, y: 2, kind: 'wall' as const }],
        fogCells: ['10,2'],
      },
    };
    expect(checkLineOfSightAndCover(attacker, far, encWithWall).obscuredOrCover).toBe(true);
    expect(checkLineOfSightAndCover(attacker, near, encWithWall).obscuredOrCover).toBe(false);
  });

  it('ensures all SRD 2014/2024 monster attack activities with Hit damage text have a non-empty damageFormula', () => {
    const monsters = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).filter(
      (e) => e.category === 'monster'
    );
    const missing: string[] = [];
    for (const m of monsters) {
      for (const act of m.activities) {
        if (act.type === 'attack' && /Hit:\s*\d+/i.test(act.description ?? '') && !act.damageFormula) {
          missing.push(`${m.name}:${act.name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
