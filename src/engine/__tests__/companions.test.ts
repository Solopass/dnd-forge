import { describe, expect, it } from 'vitest';
import {
  adjustCompanionHp,
  blankCompanion,
  companionFromMonster,
  companionToCombatant,
  isFindFamiliarForm,
  sanitizeCompanions,
} from '../companions';
import { normalizeIncomingCharacter } from '../character-adapter';
import { BUILTIN_CONTENT_PACKS } from '../srd-packs';
import { SEED_CHARACTER } from '../../state/seed';

const cat = BUILTIN_CONTENT_PACKS.flatMap((p) => p.entities).find((e) => e.id === 'srd-beast-cat')!;

describe('companions engine', () => {
  it('builds a companion from a compendium monster, copying stats and actions', () => {
    const c = companionFromMonster(cat, 'familiar', { name: 'Whiskers' });
    expect(c.kind).toBe('familiar');
    expect(c.node.name).toBe('Whiskers');
    expect(c.node.ac).toBe(cat.monsterMeta!.ac);
    expect(c.node.hp).toEqual({ current: cat.monsterMeta!.hp, max: cat.monsterMeta!.hp, temp: 0 });
    expect(c.node.actions?.length).toBe(cat.activities.length);
    expect(c.node.actions).not.toBe(cat.activities);
    expect(c.node.monsterMeta).not.toBe(cat.monsterMeta);
    expect(c.id).toBe(c.node.id);
  });

  it('damage eats temporary hit points first and healing stops at the maximum', () => {
    let c = blankCompanion('companion', 'Wolf', 13, 11);
    c = { ...c, node: { ...c.node, hp: { current: 11, max: 11, temp: 4 } } };
    c = adjustCompanionHp(c, -6);
    expect(c.node.hp).toEqual({ current: 9, max: 11, temp: 0 });
    c = adjustCompanionHp(c, -50);
    expect(c.node.hp.current).toBe(0);
    c = adjustCompanionHp(c, 100);
    expect(c.node.hp.current).toBe(11);
  });

  it('makes an encounter combatant owned by the character with its own id', () => {
    const c = companionFromMonster(cat, 'companion');
    const node = companionToCombatant(c, 'char-1', 14, 2);
    expect(node.ownerId).toBe('char-1');
    expect(node.kind).toBe('summon');
    expect(node.initiative).toBe(14);
    expect(node.id.startsWith(`${c.id}-enc-`)).toBe(true);
    expect(node.hp).toEqual(c.node.hp);
    expect(node.hp).not.toBe(c.node.hp);
  });

  it('recognizes the SRD Find Familiar forms', () => {
    expect(isFindFamiliarForm('Owl')).toBe(true);
    expect(isFindFamiliarForm('Poisonous Snake')).toBe(true);
    expect(isFindFamiliarForm('Tyrannosaurus Rex')).toBe(false);
  });
});

describe('sanitizeCompanions', () => {
  it('returns undefined for junk and keeps clean companions', () => {
    expect(sanitizeCompanions(undefined)).toBeUndefined();
    expect(sanitizeCompanions('x')).toBeUndefined();
    expect(sanitizeCompanions([null, 5, { id: 'a' }, { id: 'b', node: { name: '' } }])).toBeUndefined();
    const good = companionFromMonster(cat, 'companion');
    const out = sanitizeCompanions([good, good])!;
    expect(out).toHaveLength(1);
    expect(out[0]!.node.name).toBe('Cat');
  });

  it('clamps numbers, caps text and drops bad activities', () => {
    const out = sanitizeCompanions([
      {
        id: 'x',
        kind: 'nonsense',
        node: {
          name: 'N'.repeat(500),
          ac: 9999,
          hp: { current: 999, max: 5, temp: -4 },
          conditions: ['Prone', 7],
          actions: [{ id: 'a1', name: 'Bite', type: 'attack', attackBonusFormula: '+4', damageFormula: '1d6+2', evil: '<script>' }, { nope: true }],
          monsterMeta: { ac: 12, hp: 5, dexModifier: 2, size: 'tiny' },
        },
      },
    ])!;
    const c = out[0]!;
    expect(c.kind).toBe('companion');
    expect(c.node.name).toHaveLength(80);
    expect(c.node.ac).toBe(40);
    expect(c.node.hp).toEqual({ current: 5, max: 5, temp: 0 });
    expect(c.node.conditions).toEqual(['Prone']);
    expect(c.node.actions).toHaveLength(1);
    expect(c.node.actions![0]).not.toHaveProperty('evil');
    expect(c.node.monsterMeta?.size).toBe('tiny');
  });

  it('an old sheet without companions or appearance loads unchanged; bad new fields are dropped', () => {
    const plain = normalizeIncomingCharacter(structuredClone(SEED_CHARACTER) as unknown as Record<string, unknown>);
    expect(plain.character).not.toBeNull();
    expect(plain.character!.companions).toBeUndefined();
    const withJunk = normalizeIncomingCharacter({
      ...(structuredClone(SEED_CHARACTER) as unknown as Record<string, unknown>),
      companions: 'not a list',
      details: { appearance: 42, age: '30' },
    });
    expect(withJunk.character!.companions).toBeUndefined();
    expect(withJunk.character!.details?.appearance).toBeUndefined();
    expect(withJunk.character!.details?.age).toBe('30');
    const good = normalizeIncomingCharacter({
      ...(structuredClone(SEED_CHARACTER) as unknown as Record<string, unknown>),
      companions: [companionFromMonster(cat, 'familiar')],
      details: { appearance: 'Tall, scarred.' },
    });
    expect(good.character!.companions).toHaveLength(1);
    expect(good.character!.details?.appearance).toBe('Tall, scarred.');
  });
});
