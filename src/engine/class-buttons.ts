import type { RawCharacterState } from '../types/character';
import type { ActiveEffect } from '../types/combat';

/** Which class-specific quick buttons a sheet shows (Bless, Rage, Sneak Attack, Divine Smite, Wild Shape). */
export interface ClassButtons {
  /** The Bless +1d4 toggle: the character knows Bless, is under a Bless effect, or already has the toggle on. */
  bless: boolean;
  rage: boolean;
  /** Sneak Attack dice count, or null when the character has no Sneak Attack. */
  sneakDice: number | null;
  smite: boolean;
  /** Wild Shape / beast form: druids, Wild Shape or shape-changing spells, or a character already in a form. */
  wildShape: boolean;
}

export interface ClassButtonContext {
  activeEffects?: readonly ActiveEffect[];
  blessActive?: boolean;
  rageActive?: boolean;
  sneakActive?: boolean;
  inBeastForm?: boolean;
}

const SHAPE_SPELLS = new Set(['polymorph', 'true polymorph', 'shapechange']);
const SMITE_NAMES = new Set(['divine smite', "paladin's smite"]);

/** "Rage (2/day)" -> "rage", "Sneak Attack: Rogue" -> "sneak attack". */
function baseName(name: string): string {
  return name.toLowerCase().replace(/\s*\(.*\)\s*$/, '').replace(/\s*:.*$/, '').trim();
}

function classLevel(char: RawCharacterState, className: string): number {
  return char.classes.filter((c) => c.className.toLowerCase() === className).reduce((sum, c) => sum + c.level, 0);
}

export function classButtonsFor(char: RawCharacterState, ctx: ClassButtonContext = {}): ClassButtons {
  const names = new Set(char.items.map((i) => baseName(i.name)));
  const has = (n: string) => names.has(n);
  const totalLevel = char.classes.reduce((sum, c) => sum + c.level, 0);

  const blessedByEffect = (ctx.activeEffects ?? []).some(
    (e) => e.targetCombatantId === char.id && baseName(e.name) === 'bless'
  );

  const rogueLevel = classLevel(char, 'rogue');
  const hasSneak = rogueLevel > 0 || has('sneak attack') || !!ctx.sneakActive;
  const sneakDice = hasSneak ? Math.max(1, Math.ceil((rogueLevel > 0 ? rogueLevel : totalLevel) / 2)) : null;

  return {
    bless: has('bless') || blessedByEffect || !!ctx.blessActive,
    rage: classLevel(char, 'barbarian') > 0 || has('rage') || !!ctx.rageActive,
    sneakDice,
    smite: classLevel(char, 'paladin') > 0 || [...names].some((n) => SMITE_NAMES.has(n)),
    wildShape:
      classLevel(char, 'druid') > 0 || has('wild shape') || [...names].some((n) => SHAPE_SPELLS.has(n)) || !!ctx.inBeastForm,
  };
}
