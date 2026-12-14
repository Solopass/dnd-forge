import { describe, expect, it } from 'vitest';
import { loadCustomRepoEntities } from '../custom-content-loader';
import { affectsFromText, cleanAffects, creatureKindsOf, creatureTypeFromText, unaffectedReason } from '../creature-types';
import type { CombatantNode } from '../../types/combat';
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

describe('worse failures', () => {
  it('a second failed save turns one condition into another', () => {
    expect(inflictsFromText('Hit: 3 (1d4 + 1) piercing damage, and the target must succeed on a DC 11 Constitution saving throw against being magically petrified. On a failed save, the creature begins to turn to stone and is restrained. It must repeat the saving throw at the end of its next turn. On a success, the effect ends. On a failure, the creature is petrified for 24 hours.', 'attack')).toEqual({ conditions: ['Restrained'], save: { ability: 'con', dc: 11 }, then: { conditions: ['Petrified'], rounds: 14400 }, repeat: 'end' });
    expect(inflictsFromText('Constitution Saving Throw: DC 13, each creature in a 15-foot Cone. First Failure: The target has the Incapacitated condition until the end of its next turn, when it repeats the save. Second Failure: The target has the Paralyzed condition, and it repeats the save at the end of each of its turns, ending the effect on itself on a success. After 1 minute, it succeeds automatically.', 'save')).toEqual({ conditions: ['Incapacitated'], then: { conditions: ['Paralyzed'], rounds: 10, repeat: 'end' }, repeat: 'end' });
    expect(inflictsFromText('On a failed save, it is restrained as its flesh begins to harden. A creature restrained by this spell must make another constitution saving throw at the end of each of its turns. If it successfully saves against this spell three times, the spell ends. If it fails its saves three times, it is turned to stone and subjected to the petrified condition for the duration.', 'save')).toMatchObject({ conditions: ['Restrained'], tally: 3, then: { conditions: ['Petrified'] } });
  });

  it('failing by 5 or more adds to it', () => {
    expect(inflictsFromText('Hit: 5 (1d6 + 2) piercing damage, and the target must succeed on a DC 13 Constitution saving throw or be poisoned for 1 hour. If the saving throw fails by 5 or more, the target is also unconscious while poisoned in this way. The target wakes up if it takes damage or if another creature takes an action to shake it awake.', 'attack')).toMatchObject({ conditions: ['Poisoned'], rounds: 600, by5: { conditions: ['Unconscious'], endsOnDamage: true } });
    expect(inflictsFromText("Constitution Saving Throw: DC 12. Failure: The target has the Poisoned condition until the end of the homunculus's next turn. Failure by 5 or More: The target has the Poisoned condition for 1 minute. While Poisoned, the target has the Unconscious condition, which ends early if the target takes any damage.", 'save')?.by5).toEqual({ conditions: ['Poisoned', 'Unconscious'], rounds: 10, endsOnDamage: true });
  });

  it('both survive the cleaning of outside data, nonsense does not', () => {
    const value = { conditions: ['Restrained'], repeat: 'end', then: { conditions: ['Petrified'], rounds: 10, repeat: 'end' }, tally: 3, by5: { conditions: ['Prone'] } };
    expect(cleanInflicts(value)).toEqual({ value });
    expect(cleanInflicts({ conditions: ['Restrained'], then: { conditions: ['Dead'] }, tally: 3, by5: 7 })).toEqual({ value: { conditions: ['Restrained'] } });
  });
});

describe('creature types', () => {
  const mob = (creatureType?: string, conditionImmunities?: string[]) => ({ kind: 'monster', monsterMeta: { creatureType, conditionImmunities } }) as unknown as CombatantNode;
  const pc = { kind: 'pc' } as CombatantNode;

  it('reads whom a spell or a hit works on', () => {
    expect(affectsFromText('Choose a humanoid that you can see within range. At Higher Levels: you can target one additional humanoid.', 'save')).toEqual({ only: ['humanoid'] });
    expect(affectsFromText('If the target is a creature other than an elf or undead, it must succeed on a DC 10 Constitution saving throw.', 'attack')).toEqual({ not: ['undead', 'elf'] });
    expect(affectsFromText('The spell has no effect on undead or constructs. If you target a plant creature, it has disadvantage.', 'save')).toEqual({ not: ['construct', 'undead'] });
    expect(affectsFromText("Creatures that don't sleep, such as elves, or that have Immunity to the Exhaustion condition automatically succeed on saves against this spell.", 'save')).toEqual({ not: ['elf'], notIfImmune: ['exhaustion'] });
    expect(affectsFromText('Each creature in a 20-foot radius must make a Dexterity saving throw. A humanoid killed by this spell rises as a zombie.', 'save')).toBeNull();
    expect(cleanAffects({ only: ['Humanoid', 'x'], evil: 1 })).toEqual({ only: ['humanoid'] });
    expect(cleanAffects({ only: 'humanoid' })).toBeNull();
  });

  it('decides by type, and never against an unknown one', () => {
    const hold = { only: ['humanoid'] };
    expect(unaffectedReason(hold, mob('undead'))).toBe('not a humanoid');
    expect(unaffectedReason(hold, mob('humanoid (goblinoid)'))).toBeNull();
    expect(unaffectedReason(hold, mob())).toBeNull();
    expect(unaffectedReason(hold, pc, 'Dwarf')).toBeNull();
    const ghoul = { not: ['undead', 'elf'] };
    expect(unaffectedReason(ghoul, pc, 'High Elf')).toBe('elf');
    expect(unaffectedReason(ghoul, pc, 'Half-Elf')).toBeNull();
    expect(unaffectedReason(ghoul, mob('humanoid (elf)'))).toBe('elf');
    expect(unaffectedReason({ notIfImmune: ['exhaustion'] }, mob('construct', ['exhaustion']))).toBe('immune to exhaustion');
    expect(creatureTypeFromText('Medium or Small Humanoid (any race), neutral')).toBe('humanoid (any race)');
    expect(creatureKindsOf({ kind: 'monster', notes: 'Large monstrosity, unaligned' } as CombatantNode)).toEqual(['monstrosity']);
  });
});
