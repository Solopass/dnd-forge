import type { RawCharacterState } from '../types/character';
import type { ActiveEffect } from '../types/combat';
import { riderBaseName, ridersFor, type ResolvedRider } from './class-riders';

/** Which class-specific quick buttons a sheet shows. The riders are the data-driven buttons; the rest is derived from them. */
export interface ClassButtons {
  /** Every rider button the sheet has: toggles first, spend riders (Divine Smite) last. See `class-riders.ts`. */
  riders: ResolvedRider[];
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
  /** Ids of any other rider toggles that are on (they stay visible so they can be turned off). */
  activeRiderIds?: readonly string[];
  inBeastForm?: boolean;
}

const SHAPE_SPELLS = new Set(['polymorph', 'true polymorph', 'shapechange']);

function classLevel(char: RawCharacterState, className: string): number {
  return char.classes.filter((c) => c.className.toLowerCase() === className).reduce((sum, c) => sum + c.level, 0);
}

export function classButtonsFor(char: RawCharacterState, ctx: ClassButtonContext = {}): ClassButtons {
  const names = new Set(char.items.map((i) => riderBaseName(i.name)));
  const has = (n: string) => names.has(n);

  const activeIds = [
    ...(ctx.activeRiderIds ?? []),
    ...(ctx.blessActive ? ['bless'] : []),
    ...(ctx.rageActive ? ['rage'] : []),
    ...(ctx.sneakActive ? ['sneak-attack'] : []),
  ];
  const riders = ridersFor(char, { ...(ctx.activeEffects ? { activeEffects: ctx.activeEffects } : {}), activeIds });
  const byId = (id: string) => riders.find((r) => r.id === id);

  const sneak = byId('sneak-attack');
  const sneakDice = sneak ? Number.parseInt(sneak.damageBonus ?? '1', 10) || 1 : null;

  return {
    riders,
    bless: !!byId('bless'),
    rage: !!byId('rage'),
    sneakDice,
    smite: !!byId('divine-smite'),
    wildShape:
      classLevel(char, 'druid') > 0 || has('wild shape') || [...names].some((n) => SHAPE_SPELLS.has(n)) || !!ctx.inBeastForm,
  };
}
