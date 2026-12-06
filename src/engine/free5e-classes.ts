import type { PackClassDef } from '../types/pack';

/**
 * Free5e classes that are not in the SRD, written as pack class definitions so Level-Up and New
 * Character offer them without the Free5e repo having a pack.json `classes` list.
 *
 * Source: Solopass/free5e, licensed CC-BY-4.0 (https://github.com/Solopass/free5e). Values were read
 * from these class pages and nothing else:
 *   - Vanguard:  en-US/Characters_Codex/03_Creating_a_Character/Classes/Vanguard/Vanguard.md
 *                (subclass names from Oath_of_Devotion.md and Oath_of_the_Exemplar.md in that folder)
 *   - Wodewose:  en-US/Characters_Codex/03_Creating_a_Character/Classes/Wodewose/Wodewose.md
 *                (subclass names from Circle_of_the_City.md and Circle_of_the_Land.md in that folder)
 * Spell lists are not stored here: spells get their `classes` tag from
 * Spell_Lists/Vanguard_Spells.md and Spell_Lists/Wodewose_Spells.md during the Free5e sync.
 *
 * Not carried over (the format has no field for it, or the page does not say): subclass level (Oath of
 * Duty at 3rd, Wodewose Circle at 2nd), cantrips known and spells prepared tables, Divine Sense uses,
 * starting equipment choices, armor/weapon/tool proficiencies, recommended ability array, features by level.
 */
export const FREE5E_CLASS_DEFS: PackClassDef[] = [
  {
    // Hit Dice 1d10; saves Wisdom + Charisma; Half Caster slot table, Spellcasting from 2nd level
    name: 'Vanguard',
    hitDie: 10,
    casterProgression: 'half',
    saveProficiencies: ['wis', 'cha'],
    skills: { choose: 2, from: ['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion'] },
    subclasses: [{ name: 'Oath of Devotion' }, { name: 'Oath of the Exemplar' }],
    resourcePools: [
      {
        // "a total number of hit points equal to your Vanguard level x 5", replenished on a long rest
        id: 'free5e_vanguard_lay_on_hands',
        name: 'Lay on Hands',
        recovery: 'long_rest',
        minLevel: 1,
        maxByLevel: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 1, (i + 1) * 5])),
      },
    ],
  },
  {
    // Hit Dice 1d8; saves Intelligence + Wisdom; Full Caster slot table, 2 cantrips at 1st level
    name: 'Wodewose',
    hitDie: 8,
    casterProgression: 'full',
    spellcastingAbility: 'wis',
    saveProficiencies: ['int', 'wis'],
    skills: {
      choose: 2,
      from: ['arcana', 'animal_handling', 'insight', 'medicine', 'nature', 'perception', 'religion', 'survival'],
    },
    subclasses: [{ name: 'Circle of the City' }, { name: 'Circle of the Land' }],
    resourcePools: [
      {
        // Wild Shape (2nd level): "twice", regained on a short or long rest
        id: 'free5e_wodewose_wild_shape',
        name: 'Wild Shape',
        recovery: 'short_rest',
        minLevel: 2,
        maxFlat: 2,
      },
    ],
  },
];
