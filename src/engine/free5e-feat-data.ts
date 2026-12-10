import type { AbilityKey } from '../types/core';
import type { CompendiumEntity, FeatMeta, PassiveModifierRule } from '../types/compendium';

/**
 * Structured data of the Free5e feats (CC-BY-4.0, https://github.com/Solopass/free5e, "Feats" pages), one row per
 * entity id the Free5e importer gives (`free5e-feat-<slug of the heading>`). Prerequisites are not here: the importer
 * reads each page's "Prerequisite:" line (`feat-prerequisite-text.ts`). A row adds what the text says and the app can
 * use: ability points to hand out, picks, passive numbers and repeatability. `snippet` is the sentence the numbers
 * come from; `free5e-feat-data.test.ts` checks every number of a row appears in it.
 * `applyFree5eFeatData` runs on the Free5e pack at sync (`campaign-repo-sync.ts`), so synced copies get the data.
 * Re-read the pages with `bun run free5e:feat-data` (network, cache in `local-content/`; never in tests or CI).
 *
 * Left as text on purpose: Tenacious' saving throw (it must match the raised ability; same simplification as the
 * SRD Resilient: only the ability point is data), Skillful (the skills / tools / languages mix), Rite Master and Power Caster (a chosen ritual book
 * / cantrip), Dual-Wielding Expert (+1 AC only while wielding two weapons).
 */
export interface Free5eFeatRow {
  feat?: Pick<FeatMeta, 'repeatable' | 'abilityIncrease' | 'grants'>;
  modifiers?: PassiveModifierRule[];
  /** The rule text the numbers come from (kept short; CC-BY-4.0, Free5e). */
  snippet: string;
}

const ALL: AbilityKey[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const plusOne = (from: AbilityKey[]): NonNullable<FeatMeta['abilityIncrease']> => ({ points: 1, from, maxPerAbility: 1, cap: 20 });
const ASI = 'increases by 1, to a maximum of 20';

export const FREE5E_FEAT_DATA: Readonly<Record<string, Free5eFeatRow>> = {
  'free5e-feat-athletic': { feat: { abilityIncrease: plusOne(['str', 'dex']) }, snippet: `Your Strength or Dexterity score ${ASI}.` },
  'free5e-feat-attentive': { modifiers: [{ target: 'initiative', value: 5 }], snippet: 'When rolling initiative you gain a +5 bonus.' },
  'free5e-feat-destiny-s-call': { feat: { abilityIncrease: plusOne(ALL) }, snippet: 'An ability score of your choice increases by 1.' },
  'free5e-feat-empathic': { feat: { abilityIncrease: plusOne(['wis', 'cha']) }, snippet: `Your Wisdom or Charisma score ${ASI}.` },
  'free5e-feat-hardy-adventurer': {
    modifiers: [{ target: 'hp.perLevel', value: 2 }],
    snippet: 'you gain a number of hit points equal to twice your level. Whenever you gain a new level, you gain an additional 2 hit points to your hit point maximum.',
  },
  'free5e-feat-heavily-outfitted': { feat: { abilityIncrease: plusOne(['str']) }, snippet: `Your Strength score ${ASI}.` },
  'free5e-feat-heavy-armor-expertise': { feat: { abilityIncrease: plusOne(['str']) }, snippet: `Your Strength score ${ASI}.` },
  'free5e-feat-intuitive': { feat: { abilityIncrease: plusOne(['int', 'wis']) }, snippet: `Your Intelligence or Wisdom score ${ASI}.` },
  'free5e-feat-keen-intellect': { feat: { abilityIncrease: plusOne(['int']) }, snippet: `Your Intelligence score ${ASI}.` },
  'free5e-feat-lightly-outfitted': { feat: { abilityIncrease: plusOne(['str', 'dex']) }, snippet: `Your Strength or Dexterity score ${ASI}.` },
  'free5e-feat-linguistics-expert': { feat: { abilityIncrease: plusOne(['int']) }, snippet: `Your Intelligence score ${ASI}.` },
  'free5e-feat-moderately-outfitted': { feat: { abilityIncrease: plusOne(['str', 'dex']) }, snippet: `Your Strength or Dexterity score ${ASI}.` },
  'free5e-feat-mystical-talent': {
    feat: { grants: { spells: { lists: ['bard', 'cleric', 'sorcerer', 'vanguard', 'warlock', 'wizard', 'wodewose'], cantrips: 2, level1: 1, abilityFrom: ['int', 'wis', 'cha'], freeCast: 'long_rest' } } },
    snippet: 'You learn two cantrips of your choice from the class’s spell list. Choose a 1st-level spell to learn from that spell list. Once between long rests, you can cast this spell without expending a spell slot.',
  },
  'free5e-feat-natural-warrior': { modifiers: [{ target: 'speed.walk', value: 5 }], snippet: 'Your Speed increases by 5 feet.' },
  'free5e-feat-primordial-caster': { feat: { repeatable: true }, snippet: 'This feat can be selected multiple times, choosing a different damage type each time.' },
  'free5e-feat-skirmisher': { modifiers: [{ target: 'speed.walk', value: 10 }], snippet: 'Your Speed increases by 10 feet.' },
  'free5e-feat-stalwart': { feat: { abilityIncrease: plusOne(['con']) }, snippet: `Your Constitution score ${ASI}.` },
  'free5e-feat-street-fighter': { feat: { abilityIncrease: plusOne(['str', 'con']) }, snippet: `Your Strength or Constitution score ${ASI}.` },
  'free5e-feat-swift-combatant': { modifiers: [{ target: 'speed.walk', value: 10 }], snippet: 'Your Speed increases by 10 feet.' },
  'free5e-feat-tenacious': { feat: { abilityIncrease: plusOne(ALL) }, snippet: `Choose one ability score. The chosen ability score ${ASI}, and you gain proficiency in saving throws using it.` },
  'free5e-feat-thespian': { feat: { abilityIncrease: plusOne(['cha']) }, snippet: `Your Charisma score ${ASI}.` },
  'free5e-feat-weapons-specialist': { feat: { abilityIncrease: plusOne(['str', 'dex']) }, snippet: `Your Strength or Dexterity score ${ASI}.` },
};

/**
 * Adds the table's data to a Free5e feat entity (returns the same entity when it has no row). A prerequisite read from
 * the page text is kept; the entity's `feat` becomes `{ type: 'general', ...prerequisite, ...row.feat }`.
 */
export function applyFree5eFeatData(entity: CompendiumEntity): CompendiumEntity {
  const row = FREE5E_FEAT_DATA[entity.id];
  if (!row || entity.category !== 'feat') return entity;
  const feat: FeatMeta = { ...(entity.feat ?? { type: 'general' }), ...(row.feat ?? {}) };
  return { ...entity, feat, ...(row.modifiers ? { modifiers: row.modifiers.map((m) => ({ ...m })) } : {}) };
}
