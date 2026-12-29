// Monster draft <-> compendium entity conversion helpers.
import type { Activity, CompendiumEntity, CreatureSize, HitSave } from '../types/compendium';
import type { AbilityKey, ActionEconomy } from '../types/core';
import { cleanHitSave } from './hit-save';
import { inflictsOf } from './save-conditions';
import { abilityScoresFromText } from './monster-abilities';
import { isKnownDamageType } from './content-vocabulary';
import { normalizeCr, sanitizeEntity } from './import-normalize';
import { CR_XP_TABLE } from './encounter-math';
import {
  ABILITY_KEYS,
  ABILITY_NAMES,
  AB_LABEL,
  CREATURE_SIZES,
  abilityMod,
  averageFormula,
  blankMonsterAction,
  blankMonsterDraft,
  cap,
  checkFormula,
  clamp,
  csv,
  intOf,
  newHomebrewId,
  proficiencyBonusForCr,
  signed,
  spaced,
  trim,
  type CrSuggestInput,
  type DraftOptions,
  type DraftResult,
  type FieldErrors,
  type HitSaveDraft,
  type MonsterActionDraft,
  type MonsterDraft,
} from './entity-builder-drafts';

/** The generated line of an attack; without damage it stops after "Hit:" and the effect text follows. */
function attackBase(a: MonsterActionDraft, toHit: number, damage: string | undefined): string {
  const line = `${a.ranged ? 'Ranged' : 'Melee'} Weapon Attack: ${signed(toHit)} to hit, ${a.ranged ? 'range' : 'reach'} ${trim(a.reach) || '5 ft.'}, one target. Hit:`;
  if (!damage) return line;
  const avg = averageFormula(damage);
  return `${line} ${avg === null ? '' : `${avg} (${spaced(damage)}) `}${trim(a.damageType) ? `${trim(a.damageType).toLowerCase()} ` : ''}damage.`;
}

/** The SRD wording of a forced save, so a copied monster's own sentence is recognised. */
function hitSaveSentence(s: HitSave): string {
  const damage = `${averageFormula(s.damageFormula) ?? 0} (${spaced(s.damageFormula)}) ${s.damageType} damage`;
  const save = `DC ${s.dc} ${ABILITY_NAMES[s.ability]} saving throw`;
  return s.onSuccess === 'half'
    ? `The target must make a ${save}, taking ${damage} on a failed save, or half as much damage on a successful one.`
    : `The target must succeed on a ${save} or take ${damage}.`;
}

/** Reads the forced save off the draft. `undefined` = none, `null` = a field is wrong (see `errors`). */
function hitSaveFromDraft(d: HitSaveDraft, p: string, errors: FieldErrors): HitSave | null | undefined {
  if (!d.enabled) return undefined;
  const dc = intOf(d.dc);
  const dcOk = dc !== null && dc >= 1 && dc <= 40;
  if (!dcOk) errors[`${p}.dc`] = 'DC must be a whole number from 1 to 40.';
  const typeOk = isKnownDamageType(trim(d.damageType).toLowerCase());
  if (!typeOk) errors[`${p}.damageType`] = 'Pick a damage type such as poison.';
  const damage = checkFormula(d.damage, `${p}.damage`, errors, true);
  if (!dcOk || !typeOk || !damage) return null;
  const cleaned = cleanHitSave({ ability: d.ability, dc, damageFormula: damage, damageType: d.damageType, onSuccess: d.onSuccess });
  if ('value' in cleaned) return cleaned.value;
  errors[`${p}.damage`] = 'Use dice and numbers only, like 2d8.';
  return null;
}

function saveBase(a: MonsterActionDraft, dc: number, damage: string | undefined): string {
  const avg = damage ? averageFormula(damage) : null;
  const dmg = damage
    ? `, taking ${avg === null ? '' : `${avg} (${spaced(damage)}) `}${trim(a.damageType) ? `${trim(a.damageType).toLowerCase()} ` : ''}damage on a failed save${a.halfOnSave ? ', or half as much damage on a successful one' : ''}`
    : '';
  return `Each target must make a DC ${dc} ${ABILITY_NAMES[a.saveAbility]} saving throw${dmg}.`;
}

/** The stored conditions and limits of an action whose text was not edited. */
function keptOf(a: MonsterActionDraft): Pick<Activity, 'inflicts' | 'affects'> {
  if (!a.kept || trim(a.kept.text) !== trim(a.text)) return {};
  const { inflicts, affects } = a.kept;
  return { ...(inflicts ? { inflicts } : {}), ...(affects ? { affects } : {}) };
}

function monsterActivity(a: MonsterActionDraft, i: number, id: string, errors: FieldErrors): Activity | null {
  const p = `actions.${i}`;
  const name = trim(a.name);
  if (!name) errors[`${p}.name`] = 'Name this action.';
  const economy: ActionEconomy = a.economy;
  if (a.kind === 'multiattack' || a.kind === 'other') {
    const text = trim(a.text);
    if (!text) errors[`${p}.text`] = a.kind === 'multiattack' ? 'Describe the multiattack ("The dragon makes three attacks...").' : 'Describe what this does.';
    return { id: `act-${id}-${i}`, name, type: 'utility', actionEconomy: economy, description: text };
  }
  if (a.kind === 'attack') {
    const toHit = intOf(a.toHit);
    if (toHit === null) errors[`${p}.toHit`] = 'To-hit must be a whole number like 6.';
    const damage = checkFormula(a.damage, `${p}.damage`, errors, false);
    const hitSave = hitSaveFromDraft(a.hitSave, `${p}.hitSave`, errors);
    const text = trim(a.text);
    // a web or a tendril deals no damage, but then the hit has to do something else
    if (!trim(a.damage) && !text && !a.hitSave.enabled) errors[`${p}.damage`] = 'Enter dice like 2d6+3, or describe below what a hit does.';
    if (toHit === null || hitSave === null || (!damage && (trim(a.damage) || (!text && !hitSave)))) return null;
    // a text that already has this save in its own words is not said twice
    const saveLine = hitSave && !text.includes(`DC ${hitSave.dc} ${ABILITY_NAMES[hitSave.ability]} saving throw`) ? hitSaveSentence(hitSave) : '';
    return {
      id: `act-${id}-${i}`,
      name,
      type: 'attack',
      actionEconomy: economy,
      attackBonusFormula: String(toHit),
      ...(damage ? { damageFormula: damage } : {}),
      ...(damage && trim(a.damageType) ? { damageType: trim(a.damageType).toLowerCase() } : {}),
      ...(hitSave ? { hitSave } : {}),
      ...keptOf(a),
      description: [attackBase(a, toHit, damage), saveLine, text].filter(Boolean).join(' '),
    };
  }
  const dc = intOf(a.saveDc);
  if (dc === null || dc < 1 || dc > 30) errors[`${p}.saveDc`] = 'DC must be a whole number from 1 to 30.';
  const damage = checkFormula(a.damage, `${p}.damage`, errors, false);
  if (dc === null || dc < 1 || dc > 30 || (trim(a.damage) && !damage)) return null;
  return {
    id: `act-${id}-${i}`,
    name,
    type: 'save',
    actionEconomy: economy,
    saveAbility: a.saveAbility,
    saveDcFormula: String(dc),
    ...(damage ? { damageFormula: damage } : {}),
    ...(damage && trim(a.damageType) ? { damageType: trim(a.damageType).toLowerCase() } : {}),
    ...keptOf(a),
    description: trim(a.text) || saveBase(a, dc, damage),
  };
}

/** Saves text ("Dex +5, Wis +3") from the proficient abilities. */
export function formatSaves(abilities: Record<AbilityKey, string>, profs: readonly AbilityKey[], cr: string): string {
  const pb = proficiencyBonusForCr(cr);
  return ABILITY_KEYS.filter((k) => profs.includes(k))
    .map((k) => `${AB_LABEL[k]} ${signed(abilityMod(intOf(abilities[k]) ?? 10) + pb)}`)
    .join(', ');
}

/** Offense numbers read off the draft for the "suggested CR" hint. */
export function monsterDraftStats(d: MonsterDraft): CrSuggestInput | null {
  const ac = intOf(d.ac);
  const hp = averageFormula(d.hp);
  if (ac === null || hp === null || hp < 1) return null;
  const attacks = d.actions.filter((a) => a.kind === 'attack');
  const attackDamage = attacks.map(
    (a) => (averageFormula(a.damage) ?? 0) + (a.hitSave.enabled ? (averageFormula(a.hitSave.damage) ?? 0) * (a.hitSave.onSuccess === 'half' ? 0.75 : 1) : 0)
  );
  const hasMulti = d.actions.some((a) => a.kind === 'multiattack');
  const melee = hasMulti ? attackDamage.reduce((s, x) => s + x, 0) : Math.max(0, ...attackDamage);
  const saves = d.actions.filter((a) => a.kind === 'save' && trim(a.damage));
  const saveDamage = Math.max(0, ...saves.map((a) => (averageFormula(a.damage) ?? 0) * (a.halfOnSave ? 0.75 : 1)));
  const toHits = attacks.map((a) => intOf(a.toHit)).filter((n): n is number => n !== null);
  const dcs = d.actions.filter((a) => a.kind === 'save').map((a) => intOf(a.saveDc)).filter((n): n is number => n !== null);
  return {
    ac,
    hp,
    dpr: Math.max(melee, saveDamage),
    ...(toHits.length ? { attackBonus: Math.max(...toHits) } : {}),
    ...(dcs.length ? { saveDc: Math.max(...dcs) } : {}),
  };
}

export function monsterToEntity(d: MonsterDraft, opts: DraftOptions): DraftResult {
  const errors: FieldErrors = {};
  const name = trim(d.name);
  if (!name) errors.name = 'Give the monster a name.';
  const ac = intOf(d.ac);
  if (ac === null || ac < 0 || ac > 50) errors.ac = 'Armor class must be a whole number from 0 to 50.';
  const hpAvg = averageFormula(d.hp);
  if (hpAvg === null || hpAvg < 1) errors.hp = 'Enter hit points as a number (45) or hit dice (6d10+12).';
  const scores = {} as Record<AbilityKey, number>;
  for (const k of ABILITY_KEYS) {
    const n = intOf(d.abilities[k]);
    if (n === null || n < 1 || n > 30) errors[`abilities.${k}`] = 'Score must be a whole number from 1 to 30.';
    scores[k] = n ?? 10;
  }
  const cr = normalizeCr(d.cr);
  if (cr === undefined || !(cr in CR_XP_TABLE)) errors.cr = 'Challenge rating must be 0, 1/8, 1/4, 1/2 or a whole number up to 30.';
  const legendary = trim(d.legendaryActionsMax) ? intOf(d.legendaryActionsMax) : 0;
  if (legendary === null || legendary < 0 || legendary > 10) errors.legendaryActionsMax = 'Use a whole number from 0 to 10.';

  const id = newHomebrewId(name, d.id, opts.now);
  const activities: Activity[] = [];
  d.actions.forEach((a, i) => {
    const act = monsterActivity(a, i, id, errors);
    if (act) activities.push(act);
  });
  d.traits.forEach((t, i) => {
    if (!trim(t.name)) errors[`traits.${i}.name`] = 'Name this trait.';
    if (!trim(t.text)) errors[`traits.${i}.text`] = 'Describe this trait.';
  });
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const type = [cap(d.size), trim(d.creatureType).toLowerCase()].filter(Boolean).join(' ');
  const header = trim(d.alignment) ? `${type}, ${trim(d.alignment).toLowerCase()}` : type;
  const hpText = /^\d+$/.test(trim(d.hp)) ? trim(d.hp) : `${hpAvg} (${spaced(trim(d.hp))})`;
  const abilityLine = ABILITY_KEYS.map((k) => `${k.toUpperCase()} ${scores[k]} (${signed(abilityMod(scores[k]))})`).join(' ');
  const saves = formatSaves(d.abilities, d.saveProfs, cr!);
  const raw = {
    id,
    name,
    source: 'Homebrew',
    ruleset: 'homebrew',
    category: 'monster',
    ...(trim(d.imageUrl) ? { imageUrl: trim(d.imageUrl) } : {}),
    ...(trim(d.artCredit ?? '') ? { artCredit: trim(d.artCredit ?? '') } : {}),
    ...(trim(d.icon ?? '') ? { icon: trim(d.icon ?? '') } : {}),
    entries: [header, `Hit Points: ${hpText}`, abilityLine],
    activities,
    monsterMeta: {
      ac,
      hp: hpAvg,
      dexModifier: abilityMod(scores.dex),
      abilities: scores,
      cr,
      size: d.size,
      ...(trim(d.creatureType) ? { creatureType: trim(d.creatureType).toLowerCase() } : {}),
      ...(trim(d.speeds) ? { speeds: trim(d.speeds) } : {}),
      ...(saves ? { saves } : {}),
      ...(trim(d.skills) ? { skills: trim(d.skills) } : {}),
      ...(trim(d.senses) ? { senses: trim(d.senses) } : {}),
      resistances: csv(d.resistances),
      immunities: csv(d.immunities),
      ...(trim(d.conditionImmunities) ? { conditionImmunities: csv(d.conditionImmunities) } : {}),
      vulnerabilities: csv(d.vulnerabilities),
      traits: d.traits.map((t) => `${trim(t.name)}: ${trim(t.text)}`),
      ...(legendary ? { legendaryActionsMax: legendary } : {}),
    },
  };
  const res = sanitizeEntity(raw, { defaultRuleset: 'homebrew', sourceLabel: 'Homebrew' });
  if (!res.ok) return { ok: false, errors: { form: res.reason } };
  return { ok: true, entity: res.entity, notes: res.notes };
}

/** "Melee Weapon Attack: +5 to hit, reach 5 ft., ..." (2014) and "Melee Attack Roll: +5, reach 5 ft. Hit:" (2024). */
const ATTACK_LINE = /^(Melee or Ranged|Melee|Ranged) (?:(?:Weapon|Spell) )?Attack(?: Roll)?: [+-]?\d+(?: to hit)?(?: \([^)]*\))?, (?:reach|range) (.+?)(?=,|\s+Hit:)/i;

/** What an attack's text says beyond the part the builder writes itself (to hit, reach, damage, forced save). */
function attackExtraText(a: Activity): string {
  const desc = (a.description ?? '').trim();
  const at = desc.indexOf('Hit:');
  if (at < 0 || !ATTACK_LINE.test(desc)) return desc;
  let rest = desc.slice(at + 4).trim();
  if (a.damageFormula) {
    const first = /^\d+(?:\s*\([^)]*\))?(?:\s+[a-z]+(?: \+ [a-z]+)*)?\s+damage/i.exec(rest);
    if (first) {
      rest = rest.slice(first[0].length);
      // "plus 3 (1d6) fire damage" is in the damage fields too when the type names both
      for (let n = (a.damageType ?? '').split(' + ').length; n > 1; n--) rest = rest.replace(/^,?\s*plus\s+\d+(?:\s*\([^)]*\))?\s+[a-z]+\s+damage/i, '');
      if (rest.startsWith('.')) rest = rest.slice(1).trim();
      else {
        // "..., and the target is grappled" becomes its own sentence
        rest = rest.replace(/^[\s,;\u2014]+/, '').replace(/^and\s+/i, '');
        rest = rest.charAt(0).toUpperCase() + rest.slice(1);
      }
    }
  }
  if (a.hitSave) {
    const sentence = hitSaveSentence(a.hitSave);
    if (rest.startsWith(sentence)) rest = rest.slice(sentence.length).trim();
  }
  return rest;
}

function monsterActionFromActivity(a: Activity, i: number): MonsterActionDraft {
  const base = blankMonsterAction('other');
  const economy = a.actionEconomy === 'bonus_action' || a.actionEconomy === 'reaction' ? a.actionEconomy : 'action';
  const out: MonsterActionDraft = { ...base, key: `a${i}`, name: a.name, economy, damage: a.damageFormula ?? '', damageType: a.damageType ?? '', text: a.description ?? '' };
  if (a.type === 'attack') {
    const hit = a.attackBonusFormula ? intOf(a.attackBonusFormula) : null;
    out.kind = 'attack';
    if (a.hitSave) {
      const { ability, dc, damageFormula, damageType, onSuccess } = a.hitSave;
      out.hitSave = { enabled: true, ability, dc: String(dc), damage: damageFormula, damageType, onSuccess };
    }
    out.toHit = hit === null ? '0' : String(hit);
    const m = ATTACK_LINE.exec(a.description ?? '');
    out.ranged = m?.[1]?.toLowerCase() === 'ranged';
    out.reach = m?.[2]?.trim() ?? '5 ft.';
    out.text = attackExtraText(a);
    // hand-made monsters write an effect as "0 restrained" damage: in the builder that is no damage and a text
    if (a.damageFormula?.trim() === '0') {
      out.damage = '';
      out.damageType = '';
      if (!out.text && a.damageType && !isKnownDamageType(a.damageType)) out.text = `The target is ${a.damageType}.`;
    }
  } else if (a.type === 'save') {
    out.kind = 'save';
    out.saveAbility = a.saveAbility ?? 'dex';
    out.saveDc = a.saveDcFormula && intOf(a.saveDcFormula) !== null ? a.saveDcFormula : '12';
    out.halfOnSave = /half as much damage/i.test(a.description ?? '');
    const dc = intOf(out.saveDc) ?? 12;
    if ((a.description ?? '') === saveBase(out, dc, a.damageFormula)) out.text = '';
  } else if (a.type === 'utility' && /^multiattack$/i.test(a.name.trim())) {
    out.kind = 'multiattack';
  }
  // "one Medium or smaller creature" is in the part of the line the builder writes anew
  const read = a.inflicts ? null : inflictsOf(a);
  const inflicts = a.inflicts ?? (read?.maxSize ? read : undefined);
  if (inflicts || a.affects) out.kept = { text: out.text, ...(inflicts ? { inflicts } : {}), ...(a.affects ? { affects: a.affects } : {}) };
  return out;
}

export function monsterEntityToDraft(
  entity: CompendiumEntity,
  common: { id?: string; name: string; imageUrl: string; artCredit?: string; icon?: string }
): MonsterDraft {
  const meta = entity.monsterMeta;
  const d = blankMonsterDraft();
  const dexScore = meta ? clamp(10 + 2 * meta.dexModifier, 1, 30) : 10;
  const header = entity.entries[0] ?? '';
  const hm = header.match(/^(\w+)\s+([^,]*?)(?:,\s*(.+))?$/);
  const sizeWord = hm?.[1]?.toLowerCase();
  const hasHeader = Boolean(sizeWord && (CREATURE_SIZES as readonly string[]).includes(sizeWord));
  const hpLine = entity.entries.find((e) => /^Hit Points:/i.test(e));
  const hpDice = hpLine?.match(/\(([^)]+)\)/)?.[1]?.replace(/\s+/g, '');
  const abilities = { ...d.abilities, dex: String(dexScore) };
  for (const [k, score] of Object.entries(meta?.abilities ?? abilityScoresFromText(entity.entries) ?? {})) abilities[k as AbilityKey] = String(score);
  const cr = meta?.cr ? normalizeCr(meta.cr) ?? d.cr : d.cr;
  const saveProfs = ABILITY_KEYS.filter((k) => new RegExp(`\\b${AB_LABEL[k]}\\s*[+-]\\d`, 'i').test(meta?.saves ?? ''));
  return {
    ...d,
    ...common,
    kind: 'monster',
    size: meta?.size ?? (hasHeader ? (sizeWord as CreatureSize) : d.size),
    creatureType: meta?.creatureType ?? (hasHeader ? (hm?.[2]?.trim() ?? '') : ''),
    alignment: hasHeader ? (hm?.[3]?.trim() ?? '') : '',
    ac: String(meta?.ac ?? d.ac),
    hp: hpDice && averageFormula(hpDice) !== null ? hpDice : String(meta?.hp ?? d.hp),
    speeds: meta?.speeds ?? '',
    abilities,
    saveProfs,
    skills: meta?.skills ?? '',
    senses: meta?.senses ?? '',
    resistances: (meta?.resistances ?? []).join(', '),
    immunities: (meta?.immunities ?? []).join(', '),
    conditionImmunities: (meta?.conditionImmunities ?? []).join(', '),
    vulnerabilities: (meta?.vulnerabilities ?? []).join(', '),
    cr,
    traits: (meta?.traits ?? []).map((t, i) => {
      const at = t.indexOf(': ');
      return at > 0 ? { key: `t${i}`, name: t.slice(0, at), text: t.slice(at + 2) } : { key: `t${i}`, name: t, text: t };
    }),
    actions: entity.activities.map(monsterActionFromActivity),
    legendaryActionsMax: meta?.legendaryActionsMax ? String(meta.legendaryActionsMax) : '',
  };
}
