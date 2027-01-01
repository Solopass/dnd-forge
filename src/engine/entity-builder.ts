// Homebrew builders: form-state drafts <-> compendium entities (pure: no React, no DOM, no storage).
// Every result goes through sanitizeEntity, so builder output is exactly what an import would produce.
import type { Activity, CompendiumEntity, FeatMeta, FeatPrerequisite, ItemCategory, RiderDef, WeaponData } from '../types/compendium';
import { FEAT_TYPES, isKnownDamageType, isRiderTarget, isWeaponProperty, riderDiceOk, type WeaponProperty } from './content-vocabulary';
import type { ActionEconomy } from '../types/core';
import { sanitizeEntity } from './import-normalize';
import { guessRangedWeapon } from './weapon-data';
import { parseFeatPrerequisiteText } from './feat-prerequisite-text';
import {
  SPELL_SCHOOLS,
  blankFeatDraft,
  blankItemDraft,
  blankRiderDraft,
  blankSpellDraft,
  cap,
  checkFormula,
  intOf,
  lines,
  newHomebrewId,
  ordinal,
  trim,
  type BuilderDraft,
  type DraftOptions,
  type DraftResult,
  type FeatDraft,
  type FeatureDraft,
  type FieldErrors,
  type ItemDraft,
  type ItemRarity,
  type RiderDraft,
  type SpellDraft,
} from './entity-builder-drafts';
import { monsterEntityToDraft, monsterToEntity } from './entity-builder-monsters';

export {
  ABILITY_KEYS,
  ABILITY_NAMES,
  CREATURE_SIZES,
  SPELL_SCHOOLS,
  ITEM_RARITIES,
  DAMAGE_TYPES,
  WEAPON_PROPERTIES,
  BUILDER_SPELL_CLASSES,
  RIDER_TARGETS,
  type FieldErrors,
  type BuilderKind,
  type CrSuggestInput,
  type CrSuggestion,
  type HitSaveDraft,
  type MonsterActionDraft,
  type MonsterDraft,
  type SpellDraft,
  type RiderDraft,
  type FeatureDraft,
  type FeatDraft,
  type ItemRarity,
  type ItemDraft,
  type BuilderDraft,
  type DraftResult,
  type DraftOptions,
  abilityMod,
  crToNumber,
  proficiencyBonusForCr,
  averageFormula,
  suggestCr,
  blankFeatDraft,
  blankHitSave,
  blankMonsterAction,
  blankMonsterDraft,
  blankSpellDraft,
  blankRiderDraft,
  blankFeatureDraft,
  blankItemDraft,
  blankDraft,
  newHomebrewId,
} from './entity-builder-drafts';
export { formatSaves, monsterDraftStats } from './entity-builder-monsters';

function finish(raw: unknown): DraftResult {
  const res = sanitizeEntity(raw, { defaultRuleset: 'homebrew', sourceLabel: 'Homebrew' });
  if (!res.ok) return { ok: false, errors: { form: res.reason } };
  return { ok: true, entity: res.entity, notes: res.notes };
}

// ------------------------------------------------------------------ riders (class buttons)

/** The rider of a draft, or undefined when the section is off. Errors are keyed `rider.<field>`. */
function riderFromDraft(r: RiderDraft, entityName: string, entityId: string, errors: FieldErrors): RiderDef | undefined {
  if (!r.enabled) return undefined;
  if (r.kept) return r.kept.id ? r.kept : { ...r.kept, id: entityId };
  const appliesTo = r.appliesTo.filter(isRiderTarget);
  if (appliesTo.length === 0) errors['rider.appliesTo'] = 'Pick at least one kind of attack the button applies to.';
  const attackBonus = checkFormula(r.attackBonus, 'rider.attackBonus', errors, false);
  const damageBonus = checkFormula(r.damageBonus, 'rider.damageBonus', errors, false);
  if (!trim(r.attackBonus) && !trim(r.damageBonus)) errors['rider.damageBonus'] = 'Enter an attack bonus or a damage bonus, like 1d6.';
  for (const [field, value] of [['rider.attackBonus', attackBonus], ['rider.damageBonus', damageBonus]] as const) {
    if (value && !riderDiceOk(value)) errors[field] = 'Too many dice: at most 100 dice of up to 1000 sides.';
  }
  const damageType = trim(r.damageType).toLowerCase();
  if (damageType && !isKnownDamageType(damageType)) errors['rider.damageType'] = 'Pick a damage type from the list, or leave it empty.';
  return {
    id: entityId,
    label: trim(r.label) || entityName,
    mode: 'toggle',
    appliesTo,
    ...(attackBonus ? { attackBonus } : {}),
    ...(damageBonus ? { damageBonus } : {}),
    ...(damageType ? { damageType } : {}),
    ...(r.oncePerTurn ? { oncePerTurn: true } : {}),
  };
}

function riderToDraft(rider: RiderDef | undefined, copy: boolean): RiderDraft {
  const d = blankRiderDraft();
  if (!rider) return d;
  // Level scaling and spend riders have no form fields: keep them whole (a copy takes the new entry's id on save).
  if (rider.mode !== 'toggle' || rider.scale) return { ...d, enabled: true, label: rider.label, kept: copy ? { ...rider, id: '' } : rider };
  return {
    enabled: true,
    label: rider.label,
    appliesTo: rider.appliesTo.filter(isRiderTarget),
    attackBonus: rider.attackBonus ?? '',
    damageBonus: rider.damageBonus ?? '',
    damageType: rider.damageType ?? '',
    oncePerTurn: Boolean(rider.oncePerTurn),
  };
}

/** `finish`, plus: a rider the form asked for must survive the cleaning. */
function finishWithRider(raw: Record<string, unknown>, rider: RiderDef | undefined): DraftResult {
  const res = finish(rider ? { ...raw, rider } : raw);
  if (res.ok && rider && !res.entity.rider) return { ok: false, errors: { 'rider.form': `The class button could not be saved: ${res.notes.filter((n) => n.startsWith('rider')).join('; ') || 'check its fields'}.` } };
  return res;
}

// ------------------------------------------------------------------ features

/** The FeatMeta a feat draft stands for (field errors keyed `feat.<field>`). */
function featFromDraft(d: FeatDraft, errors: FieldErrors): FeatMeta {
  const feat: FeatMeta = { ...(d.kept ?? {}), type: d.type };
  delete feat.repeatable;
  delete feat.prerequisite;
  if (d.repeatable) feat.repeatable = true;
  else delete feat.repeatKey;
  const pre = parseFeatPrerequisiteText(d.prerequisite);
  if (pre) feat.prerequisite = pre;
  const points = trim(d.abilityPoints);
  if (points) {
    const n = intOf(points);
    if (n === null || n < 1 || n > 6) errors['feat.abilityPoints'] = 'Ability points must be a whole number from 1 to 6.';
    else if (d.abilityFrom.length === 0) errors['feat.abilityFrom'] = 'Tick the abilities the points may go to.';
    else feat.abilityIncrease = { points: n, from: [...d.abilityFrom], maxPerAbility: d.kept?.abilityIncrease?.maxPerAbility ?? 1, cap: d.kept?.abilityIncrease?.cap ?? 20 };
  } else delete feat.abilityIncrease;
  const sk = trim(d.skillsChoose);
  const grants = { ...(d.kept?.grants ?? {}) };
  if (sk) {
    const n = intOf(sk);
    if (n === null || n < 1 || n > 18) errors['feat.skillsChoose'] = 'Skills to pick must be a whole number from 1 to 18.';
    else grants.skills = { choose: n, ...(d.kept?.grants?.skills?.from ? { from: d.kept.grants.skills.from } : {}) };
  } else delete grants.skills;
  if (Object.keys(grants).length > 0) feat.grants = grants;
  else delete feat.grants;
  return feat;
}

function prerequisiteToText(p: FeatPrerequisite | undefined): string {
  if (!p) return '';
  if (p.text) return p.text;
  const parts: string[] = [];
  if (p.level) parts.push(`Level ${p.level}+`);
  if (p.abilities) parts.push(`${p.abilities.anyOf.map((a) => a.ability.toUpperCase()).join(' or ')} ${p.abilities.anyOf[0]?.min ?? ''}`);
  if (p.spellcasting) parts.push('The ability to cast at least one spell');
  if (p.proficiency) parts.push(`Proficiency with ${p.proficiency.replace('_', ' ')}`);
  return parts.join(', ');
}

function featToDraft(f: FeatMeta | undefined): FeatDraft {
  if (!f) return blankFeatDraft();
  return {
    type: (FEAT_TYPES as readonly string[]).includes(f.type) ? f.type : 'other',
    prerequisite: prerequisiteToText(f.prerequisite),
    repeatable: Boolean(f.repeatable),
    abilityPoints: f.abilityIncrease ? String(f.abilityIncrease.points) : '',
    abilityFrom: f.abilityIncrease ? [...f.abilityIncrease.from] : [],
    skillsChoose: f.grants?.skills ? String(f.grants.skills.choose) : '',
    kept: f,
  };
}

function featureToEntity(d: FeatureDraft, opts: DraftOptions): DraftResult {
  const errors: FieldErrors = {};
  const name = trim(d.name);
  if (!name) errors.name = 'Give the feature a name.';
  const id = newHomebrewId(name, d.id, opts.now);
  const rider = riderFromDraft(d.rider, name, id, errors);
  const feat = d.category === 'feat' ? featFromDraft(d.feat, errors) : undefined;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return finishWithRider(
    {
      id,
      name,
      source: 'Homebrew',
      ruleset: 'homebrew',
      category: d.category,
      ...(trim(d.imageUrl) ? { imageUrl: trim(d.imageUrl) } : {}),
      ...(trim(d.artCredit ?? '') ? { artCredit: trim(d.artCredit ?? '') } : {}),
      ...(trim(d.icon ?? '') ? { icon: trim(d.icon ?? '') } : {}),
      entries: lines(d.description),
      activities: d.keptActivities ? d.keptActivities.map((a) => ({ ...a })) : [],
      ...(d.keptModifiers?.length ? { modifiers: d.keptModifiers.map((m) => ({ ...m })) } : {}),
      ...(feat ? { feat } : {}),
    },
    rider
  );
}

// ------------------------------------------------------------------ spells

function economyOfCastingTime(t: string): ActionEconomy {
  if (/bonus action/i.test(t)) return 'bonus_action';
  if (/reaction/i.test(t)) return 'reaction';
  return 'action';
}

function spellToEntity(d: SpellDraft, opts: DraftOptions): DraftResult {
  const errors: FieldErrors = {};
  const name = trim(d.name);
  if (!name) errors.name = 'Give the spell a name.';
  const level = intOf(d.level);
  if (level === null || level < 0 || level > 9) errors.level = 'Level must be 0 (cantrip) to 9.';
  const damage = checkFormula(d.damage, 'damage', errors, false);
  if (d.effect === 'heal' && !trim(d.damage)) errors.damage = 'Enter the healing dice, like 1d8.';
  const upcast = checkFormula(d.upcast, 'upcast', errors, false);
  const upcastStepTrimmed = upcast ? trim(d.upcastStep ?? '') : '';
  const upcastStepNum = upcastStepTrimmed ? intOf(upcastStepTrimmed) : null;
  if (upcastStepTrimmed && (upcastStepNum === null || upcastStepNum < 1)) {
    errors.upcastStep = 'Must be a whole number of 1 or more.';
  }
  const id = newHomebrewId(name, d.id, opts.now);
  const rider = riderFromDraft(d.rider, name, id, errors);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const lvl = level!;
  const description = lines(d.description);
  const schoolLine = trim(d.school) ? (lvl === 0 ? `${cap(trim(d.school))} cantrip` : `${ordinal(lvl)}-level ${trim(d.school).toLowerCase()}`) : '';
  const upcastStep = upcastStepNum !== null && upcastStepNum > 1 ? upcastStepNum : undefined;
  const damageTypeOptions = d.effect !== 'heal' && d.effect !== 'none' && d.damageTypeOptions?.length
    ? [...new Set(d.damageTypeOptions.map((t) => trim(t).toLowerCase()).filter(Boolean))]
    : [];
  const hasChoiceTypes = damage && damageTypeOptions.length > 1;
  const singleDamageType = !hasChoiceTypes && damage
    ? (damageTypeOptions[0] ?? (trim(d.damageType) ? trim(d.damageType).toLowerCase() : ''))
    : '';
  const activity: Activity = {
    id: `act-${id}`,
    name,
    type: d.effect === 'none' ? 'utility' : d.effect,
    actionEconomy: economyOfCastingTime(d.castingTime),
    ...(d.effect === 'attack' ? { attackBonusFormula: '@prof+@spell' } : {}),
    ...(d.effect === 'save' ? { saveAbility: d.saveAbility, saveDcFormula: '8+@prof+@spell' } : {}),
    ...(damage ? { damageFormula: damage } : {}),
    ...(singleDamageType ? { damageType: singleDamageType } : {}),
    ...(hasChoiceTypes ? { damageTypeOptions } : {}),
    ...(upcast ? { upcastDicePerLevel: upcast, ...(upcastStep ? { upcastStep } : {}) } : {}),
    ...(lvl >= 1 ? { resourceCost: { poolId: `spell_slot_${lvl}`, amount: 1 } } : {}),
    description: description.join('\n') || name,
  };
  return finishWithRider({
    id,
    name,
    source: 'Homebrew',
    ruleset: 'homebrew',
    category: 'spell',
    ...(trim(d.imageUrl) ? { imageUrl: trim(d.imageUrl) } : {}),
    ...(trim(d.artCredit ?? '') ? { artCredit: trim(d.artCredit ?? '') } : {}),
    ...(trim(d.icon ?? '') ? { icon: trim(d.icon ?? '') } : {}),
    spellLevel: lvl,
    ...(trim(d.castingTime) ? { castingTime: trim(d.castingTime) } : {}),
    ...(trim(d.range) ? { range: trim(d.range) } : {}),
    ...(trim(d.components) ? { components: trim(d.components) } : {}),
    ...(trim(d.duration) ? { duration: trim(d.duration) } : {}),
    concentration: d.concentration,
    ritual: d.ritual,
    classes: d.classes,
    entries: [...(schoolLine ? [schoolLine] : []), ...description],
    activities: [activity, ...(d.extraActivities ?? []).map((a) => ({ ...a }))],
    ...(d.keptModifiers?.length ? { modifiers: d.keptModifiers.map((m) => ({ ...m })) } : {}),
  }, rider);
}

// ------------------------------------------------------------------ items

function itemToEntity(d: ItemDraft, opts: DraftOptions): DraftResult {
  const errors: FieldErrors = {};
  const name = trim(d.name);
  if (!name) errors.name = 'Give the item a name.';
  if (trim(d.weight) && !(Number(d.weight) >= 0)) errors.weight = 'Weight is a number of pounds.';
  const bonus = trim(d.magicBonus) ? intOf(d.magicBonus) : 0;
  if (bonus === null || bonus < 0 || bonus > 3) errors.magicBonus = 'Magic bonus is 0 to 3.';
  const acBonus = trim(d.acBonus) ? intOf(d.acBonus) : null;
  if (trim(d.acBonus) && acBonus === null) errors.acBonus = 'AC bonus must be a whole number.';
  const charges = trim(d.charges) ? intOf(d.charges) : null;
  if (trim(d.charges) && (charges === null || charges < 1)) errors.charges = 'Charges must be a whole number of 1 or more.';
  let damage: string | undefined;
  let versatile: string | undefined;
  let armorBase: number | null = null;
  let range: WeaponData['range'];
  if (d.category === 'weapon') {
    damage = checkFormula(d.damage, 'damage', errors, true);
    versatile = checkFormula(d.versatileDamage, 'versatileDamage', errors, false);
    if (trim(d.rangeNormal) || trim(d.rangeLong)) {
      const normal = intOf(d.rangeNormal);
      const long = intOf(d.rangeLong);
      if (normal === null || long === null || normal < 1 || long < normal) {
        errors.rangeNormal = 'Range is two whole numbers of feet, the long range at least the normal one.';
      } else range = { normal, long };
    }
  }
  if (d.category === 'armor') {
    armorBase = intOf(d.armorBase);
    if (armorBase === null || armorBase < 1 || armorBase > 30) errors.armorBase = 'Base AC must be a whole number from 1 to 30.';
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const id = newHomebrewId(name, d.id, opts.now);
  const b = bonus ?? 0;
  const weaponModPart =
    damage && (d.weaponUsesMod === false || damage.includes('@mod')) ? '' : '+@mod';
  const activities: Activity[] =
    d.category === 'weapon' && damage
      ? [
          {
            id: `act-${id}`,
            name,
            type: 'attack',
            actionEconomy: 'action',
            attackAbility: d.weaponAbility,
            attackBonusFormula: `@mod+@prof${b ? `+${b}` : ''}`,
            damageFormula: `${damage}${weaponModPart}${b ? `+${b}` : ''}`,
            ...(trim(d.damageType) ? { damageType: trim(d.damageType).toLowerCase() } : {}),
          },
          ...(d.keptActivities ?? []).map((a) => ({ ...a })),
        ]
      : (d.keptActivities ?? []).map((a) => ({ ...a }));
  const rarityLine = d.rarity === 'none' ? '' : `${cap(d.rarity)}${d.attunement ? ' (requires attunement)' : ''}`;
  const entries = [
    ...(rarityLine ? [rarityLine] : []),
    ...(trim(d.cost) ? [`Cost: ${trim(d.cost)}`] : []),
    ...(charges ? [`Charges: ${charges}`] : []),
    ...lines(d.description),
  ];
  const flat = d.category === 'shield' ? (acBonus ?? 2) : d.category === 'gear' || d.category === 'armor' ? acBonus : null;
  return finish({
    id,
    name,
    source: 'Homebrew',
    ruleset: 'homebrew',
    category: d.category,
    ...(trim(d.imageUrl) ? { imageUrl: trim(d.imageUrl) } : {}),
    ...(trim(d.artCredit ?? '') ? { artCredit: trim(d.artCredit ?? '') } : {}),
    ...(trim(d.icon ?? '') ? { icon: trim(d.icon ?? '') } : {}),
    ...(trim(d.weight) ? { weight: Number(d.weight) } : {}),
    ...(d.attunement ? { requiresAttunement: true } : {}),
    ...(d.category === 'weapon'
      ? {
          weapon: {
            kind: d.weaponKind,
            ranged: d.weaponRanged,
            properties: [...new Set<WeaponProperty>([...d.weaponProperties, ...(versatile ? (['versatile'] as const) : [])])],
            ...(range ? { range } : {}),
            ...(versatile ? { versatileDamage: versatile } : {}),
          },
        }
      : {}),
    ...(d.category === 'armor' && armorBase !== null
      ? { acFormula: { base: armorBase, dexCap: d.armorKind === 'light' ? null : d.armorKind === 'medium' ? 2 : 0 } }
      : {}),
    ...(flat !== null && flat !== undefined ? { acFlatBonus: flat } : {}),
    ...(d.keptModifiers?.length ? { modifiers: d.keptModifiers.map((m) => ({ ...m })) } : {}),
    entries,
    activities,
  });
}

// ------------------------------------------------------------------ public

/** Checks a draft and builds the entity (cleaned by sanitizeEntity). Field errors are keyed like "name", "actions.0.damage"; `form` is a whole-entry problem. */
export function draftToEntity(draft: BuilderDraft, opts: DraftOptions = {}): DraftResult {
  if (draft.kind === 'monster') return monsterToEntity(draft, opts);
  if (draft.kind === 'spell') return spellToEntity(draft, opts);
  if (draft.kind === 'feature') return featureToEntity(draft, opts);
  return itemToEntity(draft, opts);
}

/**
 * Opens an existing entry as a draft. With `copy`, the id is dropped and the name gets " (copy)" so saving makes a new
 * homebrew entry. Returns null for categories the builders do not cover (class features, backgrounds...).
 */
export function entityToDraft(entity: CompendiumEntity, opts: { copy?: boolean } = {}): BuilderDraft | null {
  const common = {
    ...(opts.copy ? {} : { id: entity.id }),
    name: opts.copy ? `${entity.name} (copy)` : entity.name,
    imageUrl: entity.imageUrl ?? '',
    artCredit: entity.artCredit ?? '',
    icon: entity.icon ?? '',
  };
  if (entity.category === 'monster') {
    return monsterEntityToDraft(entity, common);
  }
  if (entity.category === 'spell') {
    const d = blankSpellDraft();
    const act = entity.activities[0];
    const extraActivities = entity.activities.length > 1 ? entity.activities.slice(1).map((a) => ({ ...a })) : undefined;
    const schoolRe = new RegExp(`^(?:(${SPELL_SCHOOLS.join('|')}) cantrip|\\d(?:st|nd|rd|th)-level (${SPELL_SCHOOLS.join('|')}))$`, 'i');
    const sm = entity.entries[0]?.match(schoolRe);
    const school = sm ? cap((sm[1] ?? sm[2] ?? '').toLowerCase()) : '';
    const body = sm ? entity.entries.slice(1) : entity.entries;
    const description = body.join('\n');
    return {
      ...d,
      ...common,
      kind: 'spell',
      level: String(entity.spellLevel ?? 0),
      school,
      castingTime: entity.castingTime ?? '',
      range: entity.range ?? '',
      components: entity.components ?? '',
      duration: entity.duration ?? '',
      concentration: Boolean(entity.concentration),
      ritual: Boolean(entity.ritual),
      classes: entity.classes ?? [],
      effect: act?.type === 'attack' || act?.type === 'save' || act?.type === 'heal' ? act.type : 'none',
      saveAbility: act?.saveAbility ?? 'dex',
      damage: act?.damageFormula ?? '',
      damageType: act?.damageType ?? '',
      ...(act?.damageTypeOptions?.length ? { damageTypeOptions: [...act.damageTypeOptions] } : {}),
      upcast: act?.upcastDicePerLevel ?? '',
      ...(act?.upcastStep && act.upcastStep > 1 ? { upcastStep: String(act.upcastStep) } : {}),
      description,
      rider: riderToDraft(entity.rider, Boolean(opts.copy)),
      ...(extraActivities ? { extraActivities } : {}),
      ...(entity.modifiers?.length ? { keptModifiers: entity.modifiers.map((m) => ({ ...m })) } : {}),
    };
  }
  if (entity.category === 'feature' || entity.category === 'feat') {
    return {
      ...common,
      kind: 'feature',
      category: entity.category,
      description: entity.entries.join('\n'),
      rider: riderToDraft(entity.rider, Boolean(opts.copy)),
      feat: entity.category === 'feat' ? featToDraft(entity.feat) : blankFeatDraft(),
      ...(entity.activities.length > 0 ? { keptActivities: entity.activities.map((a) => ({ ...a })) } : {}),
      ...(entity.modifiers?.length ? { keptModifiers: entity.modifiers.map((m) => ({ ...m })) } : {}),
    };
  }
  const itemCategories: readonly ItemCategory[] = ['weapon', 'armor', 'shield', 'gear', 'infusion'];
  const category = (itemCategories as readonly string[]).includes(entity.category) ? (entity.category as ItemDraft['category']) : 'gear';
  if (!['weapon', 'armor', 'shield', 'gear', 'feat', 'feature', 'infusion'].includes(entity.category)) return null;
  const d = blankItemDraft();
  const rest = [...entity.entries];
  let rarity: ItemRarity = 'none';
  let attunement = Boolean(entity.requiresAttunement);
  const rm = rest[0]?.match(/^(Common|Uncommon|Rare|Very rare|Legendary|Artifact)(?: \(requires attunement\))?$/i);
  if (rm) {
    rarity = rm[1]!.toLowerCase() as ItemRarity;
    attunement = attunement || /requires attunement/i.test(rest[0]!);
    rest.shift();
  }
  let cost = '';
  let charges = '';
  while (rest[0] && /^(?:Cost|Charges): /.test(rest[0])) {
    const line = rest.shift()!;
    if (line.startsWith('Cost: ')) cost = line.slice(6);
    else charges = line.slice(9);
  }
  const act = entity.activities[0];
  const bonusMatch = act?.attackBonusFormula?.match(/\+(\d+)$/);
  const dmgMatch = act?.damageFormula?.match(/^(.*?)\+@mod(?:\+\d+)?$/);
  const weaponUsesMod = category === 'weapon' && act?.damageFormula ? Boolean(dmgMatch) : true;
  const keptActivities =
    category === 'weapon'
      ? entity.activities.length > 1
        ? entity.activities.slice(1).map((a) => ({ ...a }))
        : undefined
      : entity.activities.length > 0
        ? entity.activities.map((a) => ({ ...a }))
        : undefined;
  const base = entity.acFormula?.base;
  return {
    ...d,
    ...common,
    kind: 'item',
    category,
    weight: entity.weight !== undefined ? String(entity.weight) : '',
    cost,
    rarity,
    attunement,
    weaponAbility: act?.attackAbility === 'dex' ? 'dex' : 'str',
    weaponKind: entity.weapon?.kind ?? d.weaponKind,
    // Older homebrew has no `weapon` field: keep it ranged when the old name/text guess says so.
    weaponRanged: entity.weapon?.ranged ?? (category === 'weapon' && guessRangedWeapon(entity.name, `${act?.description ?? ''} ${entity.entries.join(' ')}`)),
    weaponProperties: (entity.weapon?.properties ?? []).filter(isWeaponProperty),
    rangeNormal: entity.weapon?.range ? String(entity.weapon.range.normal) : '',
    rangeLong: entity.weapon?.range ? String(entity.weapon.range.long) : '',
    versatileDamage: entity.weapon?.versatileDamage ?? '',
    damage: dmgMatch?.[1] ?? act?.damageFormula ?? d.damage,
    damageType: act?.damageType ?? '',
    weaponUsesMod,
    magicBonus: bonusMatch?.[1] ?? '0',
    armorBase: base !== undefined ? String(base) : d.armorBase,
    armorKind: entity.acFormula?.dexCap === null ? 'light' : entity.acFormula?.dexCap === 0 ? 'heavy' : entity.acFormula?.dexCap === 2 ? 'medium' : d.armorKind,
    acBonus: entity.acFlatBonus !== undefined ? String(entity.acFlatBonus) : '',
    charges,
    description: rest.join('\n'),
    ...(keptActivities ? { keptActivities } : {}),
    ...(entity.modifiers?.length ? { keptModifiers: entity.modifiers.map((m) => ({ ...m })) } : {}),
  };
}
