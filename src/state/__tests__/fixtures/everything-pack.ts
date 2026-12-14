import type { FakeRepo } from '../../../engine/__tests__/fakeGithub';

/**
 * The "everything pack": one synthetic pack that uses every content field a pack can carry. The tests in
 * `pack-e2e/` install it through the mocked GitHub and follow it through the sheet, combat, the battlemap,
 * table tools, printing, Live Table and backups. All names and numbers are invented.
 *
 * A new content field gets a row here and an assertion in `pack-e2e/`.
 */
export const PACK_ID = 'everything';
export const PACK_OWNER = 'Someone';
export const PACK_REPO = 'everything-pack';
export const PACK_KEY = `${PACK_OWNER}/${PACK_REPO}`;
export const SHA_V1 = 'e1'.repeat(20);
export const SHA_V2 = 'e2'.repeat(20);

export const CLASS_NAME = 'Stormcaller';
export const SUBCLASS_NAME = 'Eye of the Gale';
export const CLASS_POOL = 'everything_storm_charge';
export const SUBCLASS_POOL = 'everything_gale_eye';

const SOURCE = 'Everything Pack';
const base = { source: SOURCE, ruleset: '2014' };
const pid = (slug: string) => `${PACK_ID}:${slug}`;

const features = [
  {
    ...base,
    name: 'Gale Fury',
    category: 'feature',
    entries: ['While your fury is up, your melee weapon attacks deal an extra 1d6 lightning damage.'],
    activities: [],
    rider: { id: pid('gale-fury'), label: 'Gale Fury', mode: 'toggle', appliesTo: ['melee_weapon_attack'], damageBonus: '1d6', damageType: 'lightning' },
  },
  {
    ...base,
    name: 'Charged Strike',
    category: 'feature',
    entries: ['You spend one Storm Charge to shock a creature you can see for 2d6 lightning damage.'],
    activities: [
      { id: 'act-charged-strike', name: 'Charged Strike', type: 'utility', actionEconomy: 'bonus_action', damageFormula: '2d6', damageType: 'lightning', resourceCost: { poolId: CLASS_POOL, amount: 1 } },
    ],
  },
  {
    ...base,
    name: 'Wind Sense',
    category: 'feature',
    entries: ['You always know which way the wind blows.'],
    activities: [],
  },
  {
    ...base,
    name: 'Calm Center',
    category: 'feature',
    entries: ['You stand in the still middle of the storm.'],
    activities: [
      { id: 'act-calm-center', name: 'Calm Center', type: 'utility', actionEconomy: 'reaction', resourceCost: { poolId: SUBCLASS_POOL, amount: 1 } },
    ],
  },
  {
    ...base,
    name: 'Sure Footing',
    category: 'feat',
    feat: { type: 'general' },
    entries: ['You gain a +1 bonus to initiative rolls.'],
    activities: [],
    modifiers: [{ target: 'initiative', value: 1 }],
  },
  {
    ...base,
    name: 'Gale Adept',
    category: 'feat',
    feat: {
      type: 'general',
      repeatable: true,
      prerequisite: { level: 4, abilities: { anyOf: [{ ability: 'dex', min: 13 }] }, text: 'Level 4+, Dexterity 13+' },
      abilityIncrease: { points: 1, from: ['dex', 'wis'], maxPerAbility: 1, cap: 20 },
      grants: { skills: { choose: 1, from: ['acrobatics', 'stealth'] } },
    },
    entries: ['You move with the wind. You can take this feat more than once.'],
    activities: [],
  },
];

const items = [
  {
    ...base,
    name: 'Squall Blade',
    category: 'weapon',
    entries: ['A light curved blade that hums in a breeze.'],
    weight: 3,
    weaponMastery: 'Vex',
    weapon: { kind: 'martial', ranged: false, properties: ['finesse', 'versatile'], versatileDamage: '1d10' },
    activities: [
      { id: 'act-squall-blade', name: 'Squall Blade', type: 'attack', actionEconomy: 'action', attackBonusFormula: '@mod+@prof', damageFormula: '1d8+@mod', damageType: 'slashing' },
    ],
  },
  {
    ...base,
    name: 'Gust Bow',
    category: 'weapon',
    entries: ['A short bow strung with braided reed.'],
    weight: 2,
    weapon: { kind: 'martial', ranged: true, properties: ['ammunition', 'two-handed'], range: { normal: 80, long: 320 } },
    activities: [
      { id: 'act-gust-bow', name: 'Gust Bow', type: 'attack', actionEconomy: 'action', attackAbility: 'dex', attackBonusFormula: '@mod+@prof', damageFormula: '1d6+@mod', damageType: 'piercing' },
    ],
  },
  {
    ...base,
    name: 'Cloud Mail',
    category: 'armor',
    entries: ['Pale scales that weigh less than they should.'],
    weight: 20,
    acFormula: { base: 14, dexCap: 2 },
    activities: [],
  },
  {
    ...base,
    name: 'Wind Buckler',
    category: 'shield',
    entries: ['A small round shield.'],
    weight: 4,
    acFlatBonus: 2,
    activities: [],
  },
  {
    ...base,
    name: 'Ring of Still Air',
    category: 'gear',
    entries: ['While you wear this ring you gain a +1 bonus to Armor Class and saving throws.'],
    weight: 0.1,
    requiresAttunement: true,
    modifiers: [
      { target: 'ac.bonus', value: 1 },
      { target: 'save.all', value: 1 },
    ],
    activities: [],
  },
  {
    ...base,
    name: 'Kite Charm',
    category: 'gear',
    entries: ['A paper charm on a string.'],
    weight: 0.1,
    activities: [],
  },
];

const spellMeta = { castingTime: '1 action', components: 'V, S', duration: 'Instantaneous', concentration: false, ritual: false };

const thunderLash = (dice: string) => ({
  ...base,
  ...spellMeta,
  name: 'Thunder Lash',
  category: 'spell',
  spellLevel: 1,
  classes: [CLASS_NAME],
  range: '60 feet',
  entries: [
    `Make a ranged spell attack. On a hit, the target takes ${dice} thunder damage.`,
    'At Higher Levels: the damage increases by 1d8 for each slot level above 1st.',
  ],
  activities: [
    { id: 'act-thunder-lash', name: 'Thunder Lash', type: 'attack', actionEconomy: 'action', attackBonusFormula: '@spell_atk', damageFormula: dice, damageType: 'thunder', upcastDicePerLevel: '1d8', resourceCost: { poolId: 'spell_slot_1', amount: 1 } },
  ],
});

const spells = (lashDice: string) => [
  thunderLash(lashDice),
  {
    ...base,
    ...spellMeta,
    name: 'Static Field',
    category: 'spell',
    spellLevel: 2,
    classes: [CLASS_NAME],
    range: '60 feet',
    entries: [
      'Each creature in a 10-foot-radius sphere must make a Dexterity saving throw. A creature takes 3d6 lightning damage on a failed save, or half as much on a successful one.',
      'At Higher Levels: the damage increases by 1d6 for each slot level above 2nd.',
    ],
    activities: [
      { id: 'act-static-field', name: 'Static Field', type: 'save', actionEconomy: 'action', saveAbility: 'dex', saveDcFormula: '@spell_dc', damageFormula: '3d6', damageType: 'lightning', upcastDicePerLevel: '1d6', resourceCost: { poolId: 'spell_slot_2', amount: 1 } },
    ],
  },
  {
    ...base,
    ...spellMeta,
    name: 'Spark Flick',
    category: 'spell',
    spellLevel: 0,
    classes: [CLASS_NAME],
    range: '60 feet',
    entries: ['Make a ranged spell attack. On a hit, the target takes 1d8 lightning damage.', "This spell's damage increases by 1d8 when you reach 5th level (2d8), 11th level (3d8), and 17th level (4d8)."],
    activities: [
      { id: 'act-spark-flick', name: 'Spark Flick', type: 'attack', actionEconomy: 'action', attackBonusFormula: '@prof+@spell', damageFormula: '@cantripd8', damageType: 'lightning' },
    ],
  },
  {
    ...base,
    ...spellMeta,
    name: 'Mending Breeze',
    category: 'spell',
    spellLevel: 1,
    classes: [CLASS_NAME],
    range: 'Touch',
    entries: ['A creature you touch regains a number of hit points equal to 1d8 + your spellcasting ability modifier.', 'At Higher Levels: the healing increases by 1d8 for each slot level above 1st.'],
    activities: [
      { id: 'act-mending-breeze', name: 'Mending Breeze', type: 'heal', actionEconomy: 'action', damageFormula: '1d8+@spell', upcastDicePerLevel: '1d8', resourceCost: { poolId: 'spell_slot_1', amount: 1 } },
    ],
  },
  {
    // No `classes` of its own: it reaches the class only through `spellLists` in pack.json.
    ...base,
    ...spellMeta,
    name: 'Fog Step',
    category: 'spell',
    spellLevel: 1,
    range: 'Self',
    entries: ['You step through mist and appear up to 30 feet away.'],
    activities: [{ id: 'act-fog-step', name: 'Fog Step', type: 'utility', actionEconomy: 'bonus_action', resourceCost: { poolId: 'spell_slot_1', amount: 1 } }],
  },
];

const monsters = [
  {
    ...base,
    name: 'Gale Wisp',
    category: 'monster',
    entries: ['Small elemental', 'Hit Points: 22 (4d6+8)'],
    monsterMeta: {
      ac: 13,
      hp: 22,
      dexModifier: 3,
      cr: '1',
      size: 'small',
      speeds: 'fly 40 ft.',
      saves: 'Dex +5, Wis +2',
      senses: 'darkvision 60 ft., passive Perception 10',
      resistances: ['lightning'],
      immunities: [],
      vulnerabilities: [],
      traits: ['Drift: The wisp can move through a space as narrow as 1 inch.'],
    },
    activities: [
      { id: 'act-gale-wisp-shock', name: 'Shock', type: 'attack', actionEconomy: 'action', attackBonusFormula: '5', damageFormula: '1d8+3', damageType: 'lightning', hitSave: { ability: 'con', dc: 12, damageFormula: '2d6', damageType: 'poison', onSuccess: 'half' }, description: 'Melee Spell Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) lightning damage, and the target must make a DC 12 Constitution saving throw, taking 7 (2d6) poison damage on a failed save, or half as much damage on a successful one.' },
      { id: 'act-gale-wisp-burst', name: 'Burst', type: 'save', actionEconomy: 'action', saveAbility: 'con', saveDcFormula: '12', damageFormula: '2d6', damageType: 'thunder', description: 'Each creature within 10 feet must make a DC 12 Constitution saving throw, taking 7 (2d6) thunder damage on a failed save.' },
    ],
  },
];

const STORM_HOUND_MD = `### Storm Hound
Large beast
Armor Class 14
Hit Points 37 (5d10 + 10)
Speed 50 ft.
STR DEX CON INT WIS CHA
17 (+3) 14 (+2) 15 (+2) 3 (-4) 12 (+1) 6 (-2)
Senses passive Perception 13
Challenge 2 (450 XP)
Actions
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) piercing damage.
`;

const vael = {
  name: 'Vael',
  ruleset: '2014',
  species: 'Human',
  background: 'Sailor',
  classes: [{ name: CLASS_NAME, level: 3, hitDie: 'd8' }],
  abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 16 },
  hp: { current: 21, max: 21, temp: 0 },
  savingThrows: ['dex', 'cha'],
  skills: ['acrobatics', 'persuasion'],
  equipment: [pid('squall-blade'), pid('cloud-mail'), pid('ring-of-still-air')],
  features: [pid('gale-fury'), { id: pid('gale-adept'), choices: { abilities: ['wis'], skills: ['stealth'] } }],
  spells: [pid('thunder-lash'), pid('spark-flick')],
};

const manifest = (version: string) => ({
  format: 'dnd-forge-pack@1',
  id: PACK_ID,
  name: 'Everything Pack',
  version,
  author: 'Test',
  license: 'CC-BY-4.0',
  ruleset: '2014',
  description: 'A synthetic pack that uses every content field.',
  content: ['features/*.json', 'items/*.json', 'spells/*.json', 'monsters/*.json', 'monsters/*.md'],
  characters: ['characters/*.json'],
  classes: [
    {
      name: CLASS_NAME,
      hitDie: 8,
      casterProgression: 'full',
      spellcastingAbility: 'cha',
      primaryAbility: 'cha',
      saveProficiencies: ['dex', 'cha'],
      skills: { choose: 2, from: ['acrobatics', 'persuasion', 'nature'] },
      startingEntityIds: [pid('squall-blade')],
      grantsByLevel: { 1: [pid('wind-sense')], 2: [pid('charged-strike')], 3: [pid('gale-fury')] },
      subclasses: [{ name: SUBCLASS_NAME, summary: 'The still middle of the storm.' }],
      resourcePools: [{ id: CLASS_POOL, name: 'Storm Charge', recovery: 'short_rest', minLevel: 2, maxByLevel: { 2: 2, 4: 3 } }],
    },
  ],
  subclasses: [
    {
      id: 'eye-of-the-gale',
      parentClass: CLASS_NAME,
      name: SUBCLASS_NAME,
      summary: 'The still middle of the storm.',
      grantsByLevel: { 3: [pid('calm-center')] },
      resourcePools: [{ id: SUBCLASS_POOL, name: 'Gale Eye', recovery: 'long_rest', minLevel: 3, maxFlat: 1 }],
    },
  ],
  spellLists: { stormcaller: ['Fog Step'] },
  rollTables: [
    {
      name: 'Storm omens',
      formula: '1d6',
      rows: [
        { weight: 3, text: 'A green flash on the horizon.' },
        { weight: 2, text: 'Every rope on deck hums.' },
        'The birds fly backwards.',
      ],
    },
  ],
  decks: [{ name: 'Weather cards', cards: ['Calm', { name: 'Squall', text: 'Hold on to something.' }, { name: 'Fog', count: 2 }] }],
});

const json = (v: unknown) => JSON.stringify(v, null, 2);

function files(version: string, opts: { lashDice: string; v2: boolean }): Record<string, string> {
  return {
    'pack.json': json(manifest(version)),
    'features/features.json': json(
      opts.v2
        ? [...features, { ...base, name: 'Second Wind of the Gale', category: 'feature', entries: ['A feature added in version 2.'], activities: [] }]
        : features
    ),
    'items/items.json': json(opts.v2 ? items.filter((i) => i.name !== 'Kite Charm') : items),
    'spells/spells.json': json(spells(opts.lashDice)),
    'monsters/monsters.json': json(monsters),
    'monsters/storm-hound.md': STORM_HOUND_MD,
    'characters/vael.json': json(vael),
  };
}

/** Version 1.0.0. */
export const everythingPackV1 = (): FakeRepo => ({ sha: SHA_V1, files: files('1.0.0', { lashDice: '3d8', v2: false }) });
/** Version 1.1.0: Thunder Lash deals 4d8, the Kite Charm is gone, one feature is new. */
export const everythingPackV2 = (): FakeRepo => ({ sha: SHA_V2, files: files('1.1.0', { lashDice: '4d8', v2: true }) });

export const packEntityId = pid;
