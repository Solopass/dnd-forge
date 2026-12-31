import type { Activity, CompendiumEntity } from '../types/compendium';
import type { AbilityKey } from '../types/core';
import { areNearDuplicates, normalizeEntityName, stripPossessiveAndNotes } from './compendium-dedupe';
import { normalizeFormula, normalizeTags } from './import-normalize';
import { DAMAGE_TYPES, isKnownModifierCondition, isKnownModifierTarget, isRiderTarget, unknownFormulaTokens } from './content-vocabulary';

/**
 * Content quality scoring and the Markdown quality report (pure: no DOM, no storage, no clock).
 *
 * Fields the app's entity model does not have are not checked: spells carry no school, items carry no cost
 * and monsters carry no ability scores, so those rules from a 5e checklist have nothing to look at here.
 */

export type QualitySeverity = 'high' | 'medium' | 'low';

export interface QualityIssue {
  code: string;
  message: string;
  severity: QualitySeverity;
}

export interface QualityScore {
  /** 0-100, 100 = nothing to flag. */
  score: number;
  issues: QualityIssue[];
}

const PENALTY: Record<QualitySeverity, number> = { high: 25, medium: 10, low: 3 };
const SEVERITY_ORDER: Record<QualitySeverity, number> = { high: 0, medium: 1, low: 2 };

const blank = (v: string | number | undefined | null): boolean => v === undefined || v === null || String(v).trim() === '';

/** Two words glued together ("AjarNette"), digits inside a word ("Sw0rd") or stray symbols: a typical OCR / copy-paste scar. */
const GLUED_WORD = /^(?!(?:Mc|Mac|De|Di|La|Le|Von|Van|O)[A-Z])[A-Z][a-z]{2,}[A-Z][a-z]{2,}$/;
const DIGIT_IN_WORD = /[A-Za-z][0-9][A-Za-z]|[A-Za-z][|¢©®¶][A-Za-z]/;
const CHOICE_DAMAGE_TYPE =
  /\b(?:damage\s+type|type\s+of\s+damage)\s+(?:of\s+your\s+choice|you\s+choose)\b|\bof\s+a\s+type\s+you\s+choose\b|\bchoose\s+(?:a|one)\s+(?:damage\s+type|of\s+the\s+following\s+damage\s+types)\b|\bweapon['’]?s\s+normal\s+damage\s+type\b|\b(?:you\s+choose|choose)\b[^.]{0,40}\b(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\b/i;

export function looksOcrDamaged(name: string): boolean {
  if (DIGIT_IN_WORD.test(name)) return true;
  return name.split(/[\s\-/]+/).some((w) => GLUED_WORD.test(w));
}

function activityFormulas(a: Activity): string[] {
  return [a.attackBonusFormula, a.saveDcFormula, a.damageFormula, a.upcastDicePerLevel].filter((f): f is string => typeof f === 'string' && f !== '');
}

/** Where a spell's text starts describing what a higher-level slot adds. */
const HIGHER_LEVEL_START = /at higher levels|using a higher[- ]level (?:spell )?slot|using a spell slot of \d+(?:st|nd|rd|th) level or higher/i;
const SCALES_AT_TIERS = /\b(?:5th|11th|17th)\s+level\b|\b(?:level|levels)\s+(?:5|11|17)\b/i;
const SPELL_MOD_IN_TEXT = /spellcasting (?:ability )?modifier/i;
const ANY_MODIFIER_TOKEN = /@(?:spell|mod|str|dex|con|int|wis|cha)/i;

/**
 * True when the spell text mentions the formula's dice and none of the mentions is followed by the word
 * "damage" ("add 1d4 to the roll", "1d4 x 10 minutes"): the dice are not damage, so there is no type to give.
 * A formula the text never mentions stays a gap.
 */
function diceNotDamage(text: string, formula: string): boolean {
  const dice = /\d+d\d+/.exec(formula)?.[0];
  if (!dice) return false;
  const mentions = [...text.matchAll(new RegExp(`(?<![\\d@])${dice}(?![\\d])`, 'gi'))];
  if (mentions.length === 0) return false;
  return mentions.every((m) => !/\bdamage\b(?!\s+rolls?)/i.test(text.slice(m.index + dice.length, m.index + dice.length + 70)));
}

/** True when the text gives the formula's dice a damage type ("4d8 force damage"): a "heal" activity on it is mis-typed, not a heal. */
function diceDescribedAsTypedDamage(text: string, formula: string): boolean {
  const dice = /\d+d\d+/.exec(formula)?.[0];
  return !!dice && new RegExp(`(?<![\\d@])${dice}(?![\\d])\\s+(?:${DAMAGE_TYPES.join('|')})\\s+damage`, 'i').test(text);
}

const SAVE_ABILITY_WORDS: Record<string, AbilityKey> = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };

/** The distinct abilities the text names as a saving throw ("a Dexterity saving throw"), in order of first mention. */
export function savingThrowAbilities(text: string): AbilityKey[] {
  const out: AbilityKey[] = [];
  for (const m of text.matchAll(/\b(strength|dexterity|constitution|intelligence|wisdom|charisma) saving throws?\b/gi)) {
    const key = SAVE_ABILITY_WORDS[m[1]!.toLowerCase()];
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

/** True when the text makes a melee or ranged spell attack. */
export function hasSpellAttackText(text: string): boolean {
  return /\b(?:melee|ranged) spell attacks?\b/i.test(text);
}

/** True when the text says a creature regains hit points (or they are restored): what a "heal" activity does. */
export function saysRegainsHitPoints(text: string): boolean {
  return /\bregains?\b[^.]{0,80}\bhit points\b|\brestores?\b[^.]{0,60}\bhit points\b|\bhit points\b[^.]{0,30}\b(?:are|is) restored\b/i.test(text);
}

/**
 * True when the text itself calls the formula's dice damage: "takes 8d6 fire damage", "Fire damage equal to 3d6".
 * A formula that is a `@cantripdN` placeholder counts the "1dN" the text gives. Dice the text never mentions,
 * or mentions as something else ("roll 6d10 ... hit points"), are not described as damage.
 */
export function diceDescribedAsDamage(text: string, formula: string): boolean {
  const dice = /\d+d\d+/.exec(formula)?.[0] ?? (/@cantripd(\d+)/i.exec(formula) ? `1d${/@cantripd(\d+)/i.exec(formula)![1]}` : undefined);
  if (!dice) return false;
  for (const m of text.matchAll(new RegExp(`(?<![\\d@])${dice}(?![\\d])`, 'gi'))) {
    const after = text.slice(m.index + dice.length, m.index + dice.length + 60).split(/[.;]/)[0] ?? '';
    const before = text.slice(Math.max(0, m.index - 40), m.index).split(/[.;]/).pop() ?? '';
    if (/\bdamage\b(?!\s+rolls?)/i.test(after) || /\bdamage\b[^.]*$/i.test(before)) return true;
  }
  return false;
}

/** Checks that need the vocabulary and the spell text; one issue per code per entry. */
function contentContractIssues(e: CompendiumEntity, activities: readonly Activity[], text: string): QualityIssue[] {
  const out: QualityIssue[] = [];
  const add = (code: string, severity: QualitySeverity, message: string) => {
    if (!out.some((i) => i.code === code)) out.push({ code, severity, message });
  };

  for (const m of e.modifiers ?? []) {
    if (!isKnownModifierTarget(m.target)) add('unknown-modifier-target', 'medium', `Modifier target "${m.target}" is not one the sheet reads: it does nothing.`);
    else if (m.condition !== undefined && !isKnownModifierCondition(m.condition)) {
      add('unknown-modifier-target', 'medium', `Modifier condition "${m.condition}" is unknown: the sheet would ignore the condition.`);
    }
  }

  if (e.rider) {
    const bad = e.rider.appliesTo.find((t) => !isRiderTarget(t));
    if (bad !== undefined) add('rider-unknown-target', 'medium', `Rider "${e.rider.label}": target "${bad}" is not one the sheet knows: the button never applies.`);
    else if (e.rider.mode === 'toggle' && e.rider.appliesTo.length === 0) add('rider-unknown-target', 'medium', `Rider "${e.rider.label}" applies to no attack.`);
  }

  for (const a of activities) {
    const unknown = activityFormulas(a).flatMap((f) => unknownFormulaTokens(f));
    if (unknown.length > 0) {
      add('unknown-formula-token', 'medium', `Activity "${a.name}": formula token ${[...new Set(unknown)].join(', ')} is not replaced by the sheet.`);
      break;
    }
  }

  if (e.category === 'spell' || e.category === 'weapon') {
    const isChoiceDamage = e.category === 'spell' && CHOICE_DAMAGE_TYPE.test(text);
    const untyped = activities.find((a) => a.damageFormula && a.type !== 'heal' && blank(a.damageType) && !isChoiceDamage && !(e.category === 'spell' && diceNotDamage(text, a.damageFormula)));
    if (untyped) add('damage-no-type', 'medium', `Activity "${untyped.name}" has damage but no damage type.`);
  }

  if (e.category === 'spell') {
    const allText = [text, ...activities.map((a) => a.description ?? '')].join('\n');
    const damaging = activities.filter((a) => a.damageFormula && a.type !== 'heal');
    if ((e.spellLevel ?? 0) === 0 && SCALES_AT_TIERS.test(allText)) {
      const flat = damaging.find((a) => !/@cantrip/i.test(a.damageFormula ?? ''));
      if (flat && damaging.length > 0) add('cantrip-no-scaling', 'medium', `Cantrip text scales its damage by level, but "${flat.name}" uses a fixed formula (use @cantripd10 style).`);
    }
    const heal = activities.find((a) => (a.type === 'heal' || a.damageType === 'healing') && a.damageFormula);
    if (heal && SPELL_MOD_IN_TEXT.test(allText) && !ANY_MODIFIER_TOKEN.test(heal.damageFormula ?? '') && !diceDescribedAsTypedDamage(text, heal.damageFormula ?? '')) {
      add('heal-no-mod', 'medium', `Healing text adds the spellcasting modifier, but "${heal.name}" has no @spell or @mod in its formula.`);
    }
    // An activity type that contradicts the text: a "heal" that never restores hit points, or a damaging
    // "utility" whose text makes a saving throw or a spell attack (the cast button would never roll it).
    const healNotHealing = activities.find((a) => a.type === 'heal' && !saysRegainsHitPoints(allText));
    const utilityDamage = activities.find(
      (a) => a.type === 'utility' && a.damageFormula && (savingThrowAbilities(text).length > 0 || hasSpellAttackText(text)) && diceDescribedAsDamage(text, a.damageFormula)
    );
    if (healNotHealing) add('activity-type-mismatch', 'medium', `Activity "${healNotHealing.name}" is a heal, but the text never says a creature regains hit points.`);
    else if (utilityDamage) add('activity-type-mismatch', 'medium', `Activity "${utilityDamage.name}" deals damage and the text names a saving throw or spell attack, but its type is utility.`);
    if ((e.spellLevel ?? 0) >= 1) {
      // The spell's own text only: the activity descriptions are appended to allText and carry the base dice.
      const at = text.search(HIGHER_LEVEL_START);
      const higher = at >= 0 ? text.slice(at) : '';
      const hasDamage = activities.some((a) => a.damageFormula);
      if (hasDamage && /\d+d\d+/.test(higher) && !activities.some((a) => !blank(a.upcastDicePerLevel))) {
        add('spell-no-upcast', 'medium', 'The text adds dice at higher spell levels, but no activity has upcastDicePerLevel.');
      }
    }
  }

  // "Weapon (any sword)": the owner picks the base weapon, so there is no one weapon's data to carry.
  if (e.category === 'weapon' && !e.weapon && !/^Weapon \(any\b/i.test(e.entries[0] ?? '')) {
    add('weapon-no-properties', 'low', 'No weapon data (ranged, properties, range): the sheet falls back to guessing from the name and text.');
  }
  return out;
}

export function scoreEntity(e: CompendiumEntity): QualityScore {
  const issues: QualityIssue[] = [];
  const add = (code: string, severity: QualitySeverity, message: string) => issues.push({ code, severity, message });
  const text = e.entries.join('\n');
  const activities = e.activities ?? [];

  switch (e.category) {
    case 'spell': {
      if (e.spellLevel === undefined) add('spell-no-level', 'high', 'Spell level is missing.');
      if (!e.classes || e.classes.length === 0) add('spell-no-classes', 'medium', 'No class list: the spell only shows with "All classes".');
      if (blank(e.components)) add('spell-no-components', 'medium', 'Components are missing.');
      if (blank(e.range)) add('spell-no-range', 'medium', 'Range is missing.');
      if (blank(e.duration)) add('spell-no-duration', 'medium', 'Duration is missing.');
      if (blank(e.castingTime)) add('spell-no-casting-time', 'low', 'Casting time is missing.');
      if (activities.length === 0) add('spell-no-activity', 'medium', 'No damage, heal, save or utility activity: no cast button.');
      break;
    }
    case 'monster': {
      const m = e.monsterMeta;
      if (!m) {
        add('monster-no-stats', 'high', 'monsterMeta (AC, HP) is missing.');
      } else {
        if (!(m.ac > 0)) add('monster-no-ac', 'high', 'AC is missing or zero.');
        if (!(m.hp > 0)) add('monster-no-hp', 'high', 'HP is missing or zero.');
        if (blank(m.cr)) add('monster-no-cr', 'medium', 'Challenge rating is missing.');
        if (m.size === undefined) add('monster-no-size', 'low', 'Size is missing.');
        if (blank(m.speeds)) add('monster-no-speed', 'medium', 'Speed is missing.');
        if (blank(m.senses)) add('monster-no-senses', 'low', 'Senses are missing.');
        if (blank(m.saves) && !m.abilities) add('monster-no-saves', 'low', 'Ability scores and saving throws are missing: saves roll +0.');
      }
      if (activities.length === 0 && text.trim() === '') add('monster-no-actions', 'high', 'No actions: neither activities nor a description.');
      break;
    }
    case 'weapon': {
      if (!activities.some((a) => !!a.damageFormula)) add('weapon-no-damage', 'high', 'No damage formula on any activity.');
      if (e.weight === undefined) add('item-no-weight', 'low', 'Weight is missing.');
      break;
    }
    case 'armor':
    case 'shield': {
      if (!e.acFormula && e.acFlatBonus === undefined) add('armor-no-ac', 'high', 'No AC formula or flat AC bonus.');
      if (e.weight === undefined) add('item-no-weight', 'low', 'Weight is missing.');
      break;
    }
    case 'gear': {
      if (e.weight === undefined) add('item-no-weight', 'low', 'Weight is missing.');
      break;
    }
    case 'feat': {
      if (!e.feat) add('feat-no-type', 'low', 'No feat data: the type, prerequisite and what the feat gives are not set.');
      else if (e.feat.prerequisite && Object.keys(e.feat.prerequisite).every((k) => k === 'text')) add('feat-prereq-text-only', 'low', `The prerequisite "${e.feat.prerequisite.text ?? ''}" is text only: it is not checked at Level-Up.`);
      break;
    }
    default:
      break;
  }

  if (e.category !== 'monster' && text.trim() === '' && !activities.some((a) => !blank(a.description))) {
    add('no-description', 'medium', 'The description is empty.');
  }
  for (const a of activities) {
    const bad = activityFormulas(a).find((f) => {
      const r = normalizeFormula(f);
      return r.kind !== 'ok' || r.value !== f;
    });
    if (bad !== undefined) {
      add('bad-dice', 'medium', `Activity "${a.name}": "${bad}" is not a clean dice expression.`);
      break;
    }
  }
  issues.push(...contentContractIssues(e, activities, text));
  const allText = [text, ...activities.map((a) => a.description ?? '')].join('\n');
  if (allText.includes('{@') && normalizeTags(allText) !== allText) add('leftover-tags', 'medium', 'Leftover {@...} formatting tags in the text.');
  if (blank(e.imageUrl)) add('no-image', 'low', 'No image.');
  if (looksOcrDamaged(e.name)) add('name-ocr', 'low', `The name "${e.name}" looks OCR-damaged (glued words or stray symbols).`);

  const penalty = issues.reduce((sum, i) => sum + PENALTY[i.severity], 0);
  issues.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.code.localeCompare(b.code));
  return { score: Math.max(0, 100 - penalty), issues };
}

// ---------------------------------------------------------------- clashes

export interface QualityClash {
  kind: 'exact' | 'near';
  entity: CompendiumEntity;
  other: CompendiumEntity;
}

const nameKey = (e: CompendiumEntity): string => `${normalizeEntityName(e.name)}|${e.category}|${e.ruleset}`;

/** Pack entries that share a name with an entry of `against` (exact), or are possible near duplicates of one. */
export function findCrossPackClashes(entities: readonly CompendiumEntity[], against: readonly CompendiumEntity[]): QualityClash[] {
  const byKey = new Map<string, CompendiumEntity>();
  for (const o of against) if (!byKey.has(nameKey(o))) byKey.set(nameKey(o), o);
  const byCat = new Map<string, Array<{ e: CompendiumEntity; len: number }>>();
  for (const o of against) {
    const list = byCat.get(o.category) ?? [];
    list.push({ e: o, len: normalizeEntityName(stripPossessiveAndNotes(o.name)).length });
    byCat.set(o.category, list);
  }
  const out: QualityClash[] = [];
  for (const e of entities) {
    const exact = byKey.get(nameKey(e));
    if (exact) {
      out.push({ kind: 'exact', entity: e, other: exact });
      continue;
    }
    const len = normalizeEntityName(stripPossessiveAndNotes(e.name)).length;
    const near = (byCat.get(e.category) ?? []).find((o) => o.len <= len * 1.4 + 2 && len <= o.len * 1.4 + 2 && areNearDuplicates(e, o.e));
    if (near) out.push({ kind: 'near', entity: e, other: near.e });
  }
  return out;
}

// ---------------------------------------------------------------- report

export interface QualityDoctorInput {
  files?: number;
  accepted?: number;
  repaired?: number;
  rejected?: ReadonlyArray<{ source: string; reason: string }>;
  unreadable?: readonly string[];
  warnings?: readonly string[];
}

export interface QualityReportInput {
  packName: string;
  entities: readonly CompendiumEntity[];
  characters?: readonly unknown[];
  doctor?: QualityDoctorInput;
  /** Entries to compare against: the SRD built-ins and optionally other packs. */
  against?: readonly CompendiumEntity[];
}

export const REPORT_ROW_CAP = 200;
const CLASH_ROW_CAP = 100;

const cell = (s: string): string => s.replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function buildQualityReport(input: QualityReportInput): string {
  const { packName, entities, characters = [], doctor, against = [] } = input;
  const scored = entities.map((e) => ({ e, ...scoreEntity(e) }));
  const average = scored.length === 0 ? 0 : Math.round((scored.reduce((s, x) => s + x.score, 0) / scored.length) * 10) / 10;
  const byCode = new Map<string, { count: number; severity: QualitySeverity }>();
  for (const s of scored) {
    for (const i of s.issues) {
      const cur = byCode.get(i.code);
      const severity = cur && SEVERITY_ORDER[cur.severity] < SEVERITY_ORDER[i.severity] ? cur.severity : i.severity;
      byCode.set(i.code, { count: (cur?.count ?? 0) + 1, severity });
    }
  }
  const codes = [...byCode.entries()].sort((a, b) => b[1].count - a[1].count || cmp(a[0], b[0]));
  const byCategory = new Map<string, number>();
  for (const e of entities) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + 1);

  const lines: string[] = [];
  lines.push(`# Content quality report: ${packName}`, '', '## Summary', '');
  lines.push(`- Entries: ${entities.length}`);
  lines.push(`- Characters: ${characters.length}`);
  lines.push(`- Average score: ${average.toFixed(1)} / 100`);
  lines.push(`- Entries with no issues: ${scored.filter((s) => s.issues.length === 0).length}`);
  const cats = [...byCategory.entries()].sort((a, b) => cmp(a[0], b[0])).map(([c, n]) => `${c} ${n}`);
  lines.push(`- By category: ${cats.length > 0 ? cats.join(', ') : 'none'}`);
  if (doctor) {
    lines.push(`- Import check: ${doctor.accepted ?? entities.length} accepted, ${doctor.repaired ?? 0} auto-repaired, ${doctor.rejected?.length ?? 0} rejected, ${doctor.unreadable?.length ?? 0} unreadable file(s)`);
  }
  lines.push('');
  if (codes.length > 0) {
    lines.push('### Issues by code', '', '| Code | Severity | Entries |', '|---|---|---:|');
    for (const [code, v] of codes) lines.push(`| ${code} | ${v.severity} | ${v.count} |`);
    lines.push('');
  } else {
    lines.push('No issues found.', '');
  }

  if (doctor && ((doctor.rejected?.length ?? 0) > 0 || (doctor.unreadable?.length ?? 0) > 0)) {
    lines.push('## Import problems', '');
    for (const f of doctor.unreadable ?? []) lines.push(`- Unreadable: ${cell(f)}`);
    for (const r of (doctor.rejected ?? []).slice(0, 20)) lines.push(`- Rejected ${cell(r.source)}: ${cell(r.reason)}`);
    if ((doctor.rejected?.length ?? 0) > 20) lines.push(`- ...and ${(doctor.rejected?.length ?? 0) - 20} more rejected`);
    lines.push('');
  }

  const clashes = findCrossPackClashes(entities, against).sort(
    (a, b) => cmp(a.kind, b.kind) || cmp(a.entity.name.toLowerCase(), b.entity.name.toLowerCase()) || cmp(a.entity.id, b.entity.id)
  );
  const exactCount = clashes.filter((c) => c.kind === 'exact').length;
  lines.push('## Cross-pack clashes', '');
  lines.push(`Compared with ${against.length} entries (SRD built-ins and any other packs given): ${exactCount} exact name match(es), ${clashes.length - exactCount} near duplicate(s).`, '');
  if (clashes.length > 0) {
    lines.push('| Kind | Category | This pack | Other | Other source |', '|---|---|---|---|---|');
    for (const c of clashes.slice(0, CLASH_ROW_CAP)) {
      lines.push(`| ${c.kind} | ${c.entity.category} | ${cell(c.entity.name)} | ${cell(c.other.name)} | ${cell(c.other.source)} (${c.other.ruleset}) |`);
    }
    if (clashes.length > CLASH_ROW_CAP) lines.push('', `...and ${clashes.length - CLASH_ROW_CAP} more`);
    lines.push('');
  }

  const worst = [...scored].sort(
    (a, b) => a.score - b.score || cmp(a.e.category, b.e.category) || cmp(a.e.name.toLowerCase(), b.e.name.toLowerCase()) || cmp(a.e.id, b.e.id)
  );
  lines.push('## Entries, worst first', '');
  if (worst.length === 0) {
    lines.push('No entries.');
  } else {
    lines.push('| Score | Category | Name | File | Top issues |', '|---:|---|---|---|---|');
    for (const s of worst.slice(0, REPORT_ROW_CAP)) {
      const top = s.issues.slice(0, 3).map((i) => i.code).join(', ');
      lines.push(`| ${s.score} | ${s.e.category} | ${cell(s.e.name)} | ${cell(s.e.packFile ?? '')} | ${top} |`);
    }
    if (worst.length > REPORT_ROW_CAP) lines.push('', `...and ${worst.length - REPORT_ROW_CAP} more`);
  }
  return `${lines.join('\n')}\n`;
}

/** One line for logs / PR bodies: "Pack: N entries, average X, top issues a x3, b x2". */
export function summarizeQuality(entities: readonly CompendiumEntity[]): string {
  const scored = entities.map(scoreEntity);
  const avg = scored.length === 0 ? 0 : scored.reduce((s, x) => s + x.score, 0) / scored.length;
  const counts = new Map<string, number>();
  for (const s of scored) for (const i of s.issues) counts.set(i.code, (counts.get(i.code) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).slice(0, 3);
  return `${entities.length} entries, average score ${avg.toFixed(1)}, top issues: ${top.map(([c, n]) => `${c} x${n}`).join(', ') || 'none'}`;
}
