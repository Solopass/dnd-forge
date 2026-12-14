import { describe, expect, it } from 'vitest';
import { loadCustomRepoEntities } from '../custom-content-loader';
import { cleanInflicts, fitsSize, inflictsFromText, inflictsOf, inflictsOfItem } from '../save-conditions';

describe('conditions read from the text', () => {
  it('a spell: what, how long, and the repeat save', () => {
    const hold = 'The target must succeed on a Wisdom saving throw or have the Paralyzed condition for the duration. At the end of each of its turns, the target repeats the save, ending the spell on itself on a success.';
    expect(inflictsFromText(hold, 'save', { duration: 'up to 1 minute', concentration: true })).toEqual({ conditions: ['Paralyzed'], rounds: 10, repeat: 'end', concentration: true });
    const pattern = 'On a failed save, the creature becomes charmed for the duration. While charmed by this spell, the creature is incapacitated and has a speed of 0. The spell ends for an affected creature if it takes any damage.';
    expect(inflictsFromText(pattern, 'save', { duration: '1 minute' })).toMatchObject({ conditions: ['Charmed', 'Incapacitated'], endsOnDamage: true });
    expect(inflictsFromText('If it fails, the target is either blinded or deafened (your choice) for the duration.', 'save')?.conditions).toEqual(['Blinded']);
  });

  it('a monster attack: the save, a plain hit, the size and the turn it ends on', () => {
    expect(inflictsFromText('Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage. If the target is a creature, it must succeed on a DC 10 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.', 'attack')).toEqual({ conditions: ['Paralyzed'], save: { ability: 'con', dc: 10 }, rounds: 10, repeat: 'end' });
    expect(inflictsFromText('Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage, and the target has the Poisoned condition until the start of the devil’s next turn.', 'attack')).toEqual({ conditions: ['Poisoned'], until: 'start_of_source_turn' });
    expect(inflictsFromText('Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage. If the target is a Medium or smaller creature, it has the Prone condition.', 'attack')).toEqual({ conditions: ['Prone'], maxSize: 'medium' });
    expect(fitsSize('large', 'medium')).toBe(false);
    expect(fitsSize(undefined, 'medium')).toBe(true);
  });

  it('leaves alone what the app cannot decide', () => {
    for (const text of [
      'Melee Weapon Attack: +8 to hit, reach 5 ft., one prone creature. Hit: 22 (3d10 + 6) bludgeoning damage.',
      'Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 7 (1d10 + 2) piercing damage. If the poison damage reduces the target to 0 hit points, the target is stable but poisoned for 1 hour.',
      'Melee Attack Roll: +5, reach 5 ft. Hit: 9 (2d6 + 2) damage. If the boar moved 20+ feet straight toward it, the target has the Prone condition.',
    ]) expect(inflictsFromText(text, 'attack'), text).toBeNull();
    expect(inflictsFromText('On a failed save, the target is affected by one of the following effects. Asleep: it is unconscious.', 'save')).toBeNull();
  });

  it('a weapon on a sheet offers, it does not do', () => {
    const text = 'Hit: the target has the Prone condition.';
    expect(inflictsOf({ id: 'a', name: 'Maul', type: 'attack', actionEconomy: 'action', description: text })).not.toBeNull();
    expect(inflictsOf({ id: 'a', name: 'Maul', type: 'attack', actionEconomy: 'action', description: text, parentItemId: 'maul' } as never)).toBeNull();
  });

  it('cleans data from outside', () => {
    expect(cleanInflicts({ conditions: ['paralyzed', 'nonsense'], save: { ability: 'con', dc: 12 }, rounds: 10, repeat: 'end', evil: 1 })).toEqual({ value: { conditions: ['Paralyzed'], save: { ability: 'con', dc: 12 }, rounds: 10, repeat: 'end' } });
    expect(cleanInflicts({ conditions: [] })).toHaveProperty('error');
    expect(cleanInflicts({ conditions: ['Prone'], save: { ability: 'con', dc: 999 } })).toHaveProperty('error');
  });
});

describe('the built-in spells', () => {
  it('ask for their save in both rulesets and carry the condition', async () => {
    const all = await loadCustomRepoEntities();
    const want: Array<[string, string, string[]]> = [['Hold Person', 'wis', ['Paralyzed']], ['Blindness/Deafness', 'con', ['Blinded']], ['Hypnotic Pattern', 'wis', ['Charmed', 'Incapacitated']], ['Entangle', 'str', ['Restrained']], ['Fear', 'wis', ['Frightened']], ['Hideous Laughter', 'wis', ['Prone', 'Incapacitated']]];
    for (const year of ['14', '24']) {
      for (const [name, ability, conditions] of want) {
        const spell = all.find((e) => e.name === name && e.id.startsWith(`srd${year}-spl`))!;
        const act = spell.activities[0]!;
        expect([year, name, act.type, act.saveAbility]).toEqual([year, name, 'save', ability]);
        expect(inflictsOfItem(spell, act)?.conditions, `${year} ${name}`).toEqual(conditions);
      }
    }
    // Bane's d4 is no damage
    expect(all.find((e) => e.id === 'srd24-spl-bane')!.activities[0]).not.toHaveProperty('damageFormula');
    expect(all.find((e) => e.id === 'srd14-mob-iron-golem')!.monsterMeta!.conditionImmunities).toContain('paralyzed');
  });
});
