import { describe, expect, it } from 'vitest';
import type { Activity, CompendiumEntity } from '../../types/compendium';
import {
  cleanMultiattack,
  expandMultiattackSteps,
  formatMultiattackSteps,
  multiattackOf,
  parseMultiattackText,
} from '../multiattack';
import monsters14 from '../../custom-content/monsters/srd-2014-monsters.json';
import monsters24 from '../../custom-content/monsters/srd-2024-monsters.json';

const atk = (name: string, description = 'Melee Weapon Attack: +5 to hit, reach 5 ft.'): Activity => ({
  id: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  type: 'attack',
  actionEconomy: 'action',
  attackBonusFormula: '+5',
  damageFormula: '1d6+3',
  damageType: 'slashing',
  description,
});

describe('multiattack parser', () => {
  it('parses repeated single attacks', () => {
    const acts = [atk('Slam')];
    expect(parseMultiattackText('The elemental makes two slam attacks.', acts)).toEqual({
      steps: [{ actionName: 'Slam', count: 2 }],
    });
  });

  it('parses named combinations and skips optional Frightful Presence', () => {
    const acts = [atk('Bite'), atk('Claw'), atk('Tail')];
    const ma = parseMultiattackText(
      'The dragon can use its Frightful Presence. It then makes three attacks: one with its bite and two with its claws.',
      acts
    );
    expect(ma).toEqual({
      steps: [
        { actionName: 'Bite', count: 1 },
        { actionName: 'Claw', count: 2 },
      ],
    });
    expect(formatMultiattackSteps(ma!.steps!)).toBe('1× Bite, 2× Claw');
  });

  it('parses "or" alternatives into options', () => {
    const acts = [atk('Claws'), atk('Tail'), atk('Hurl Flame', 'Ranged Spell Attack: +5 to hit, range 150 ft.')];
    const ma = parseMultiattackText(
      'The devil makes one Claws attack and one Tail attack, or it makes two Hurl Flame attacks.',
      acts
    );
    expect(ma).toEqual({
      options: [
        [
          { actionName: 'Claws', count: 1 },
          { actionName: 'Tail', count: 1 },
        ],
        [{ actionName: 'Hurl Flame', count: 2 }],
      ],
    });
  });

  it('parses "in any combination" into selectable options', () => {
    const acts = [atk('Shortsword'), atk('Light Crossbow', 'Ranged Weapon Attack: +6 to hit, range 80/320 ft.')];
    const ma = parseMultiattackText(
      'The assassin makes three attacks, using Shortsword or Light Crossbow in any combination.',
      acts
    );
    expect(ma?.options).toHaveLength(4);
    expect(ma?.options?.[0]).toEqual([{ actionName: 'Shortsword', count: 3 }]);
    expect(ma?.options?.[3]).toEqual([{ actionName: 'Light Crossbow', count: 3 }]);
  });

  it('parses "two A or B attacks"', () => {
    const acts = [atk('Javelin'), atk('Morningstar')];
    const ma = parseMultiattackText('The bugbear makes two Javelin or Morningstar attacks.', acts);
    expect(ma).toEqual({
      options: [
        [{ actionName: 'Javelin', count: 2 }],
        [{ actionName: 'Morningstar', count: 2 }],
      ],
    });
  });

  it('returns null for unreadable text and never picks recharge actions', () => {
    const acts = [atk('Bite'), atk('Fire Breath (Recharge 5-6)')];
    expect(parseMultiattackText('The hydra makes as many Bite attacks as it has heads.', acts)).toBeNull();
    expect(parseMultiattackText('The dragon makes two Fire Breath attacks.', acts)).toBeNull();
    expect(expandMultiattackSteps([{ actionName: 'Fire Breath (Recharge 5-6)', count: 1 }], acts)).toEqual([]);
  });

  it('prefers explicit activity.multiattack over parsing description', () => {
    const acts = [atk('Bite'), atk('Claw')];
    const maAct: Activity = {
      id: 'ma',
      name: 'Multiattack',
      type: 'utility',
      actionEconomy: 'action',
      description: 'unreadable text here',
      multiattack: { steps: [{ actionName: 'Bite', count: 2 }] },
    };
    expect(multiattackOf(maAct, acts)).toEqual({ steps: [{ actionName: 'Bite', count: 2 }] });
  });

  it('validates raw multiattack payloads in cleanMultiattack', () => {
    expect(cleanMultiattack({ steps: [{ actionName: 'Bite', count: 2 }] })).toEqual({
      value: { steps: [{ actionName: 'Bite', count: 2 }] },
    });
    expect('error' in cleanMultiattack({ steps: [] })).toBe(true);
    expect('error' in cleanMultiattack({ steps: [{ actionName: 'Bite', count: 0 }] })).toBe(true);
    expect('error' in cleanMultiattack('bad')).toBe(true);
  });

  it('parses most SRD 2014 and 2024 Multiattack monsters cleanly', () => {
    const check = (list: CompendiumEntity[]) => {
      const withMa = list.filter((m) => m.activities.some((a) => /^multiattack$/i.test(a.name)));
      const parsed = withMa.filter((m) => {
        const ma = m.activities.find((a) => /^multiattack$/i.test(a.name))!;
        return parseMultiattackText(ma.description, m.activities) !== null;
      });
      return parsed.length / withMa.length;
    };
    expect(check(monsters14 as unknown as CompendiumEntity[])).toBeGreaterThanOrEqual(0.7);
    expect(check(monsters24 as unknown as CompendiumEntity[])).toBeGreaterThanOrEqual(0.9);
  });
});
