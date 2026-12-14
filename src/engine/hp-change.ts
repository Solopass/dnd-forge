import type { RawCharacterState, WildShapeForm } from '../types/character';

/**
 * Damage and healing on a character, the one rule for every path (the open sheet, a saved one, a targeted hit):
 * temporary hit points first, and in Wild Shape the beast's hit points first, with what is left over going to the
 * character's own when the form drops.
 */
export interface HpSheet {
  hp: RawCharacterState['hp'];
  wildShapeForm?: WildShapeForm | null;
  deathSaves: RawCharacterState['deathSaves'];
}

export interface ShapeOutcome {
  kind: 'damage' | 'heal';
  beastName: string;
  amount: number;
  nextBeastHp: number;
  beastMaxHp: number;
  reverted: boolean;
  /** Damage that went through to the character. */
  leftover: number;
}

export interface HpChange {
  /** The three fields after the change: spread them over the character. */
  sheet: HpSheet;
  shape?: ShapeOutcome;
}

const NO_DEATH_SAVES = { successes: 0, failures: 0 };

function damageOwn(hp: HpSheet['hp'], damage: number): HpSheet['hp'] {
  const absorbed = Math.min(hp.temp, damage);
  return { ...hp, temp: hp.temp - absorbed, current: Math.max(0, hp.current - (damage - absorbed)) };
}

export function applyHpDelta(sheet: HpSheet, delta: number): HpChange {
  const beast = sheet.wildShapeForm;
  if (!beast) {
    const hp = delta < 0 ? damageOwn(sheet.hp, -delta) : { ...sheet.hp, current: Math.min(sheet.hp.max, sheet.hp.current + delta) };
    return { sheet: { hp, wildShapeForm: sheet.wildShapeForm, deathSaves: hp.current > 0 ? { ...NO_DEATH_SAVES } : sheet.deathSaves } };
  }

  const shape = { beastName: beast.name, amount: Math.abs(delta), beastMaxHp: beast.hp.max };
  if (delta >= 0) {
    const nextBeastHp = Math.min(beast.hp.max, beast.hp.current + delta);
    return {
      sheet: { hp: sheet.hp, wildShapeForm: { ...beast, hp: { ...beast.hp, current: nextBeastHp } }, deathSaves: sheet.deathSaves },
      shape: { ...shape, kind: 'heal', nextBeastHp, reverted: false, leftover: 0 },
    };
  }

  const absorbed = Math.min(beast.hp.current, -delta);
  const leftover = -delta - absorbed;
  const nextBeastHp = beast.hp.current - absorbed;
  const reverted = nextBeastHp <= 0;
  const hp = reverted && leftover > 0 ? damageOwn(sheet.hp, leftover) : sheet.hp;
  return {
    sheet: {
      hp,
      wildShapeForm: reverted ? null : { ...beast, hp: { ...beast.hp, current: nextBeastHp } },
      deathSaves: reverted && hp.current > 0 ? { ...NO_DEATH_SAVES } : sheet.deathSaves,
    },
    shape: { ...shape, kind: 'damage', nextBeastHp, reverted, leftover },
  };
}

/** The log line for what happened to the beast form. */
export function shapeLine(s: ShapeOutcome, name?: string): string {
  const who = name ? `${name}: ` : '';
  if (s.kind === 'heal') return `${who}Wild Shape (${s.beastName}) healed +${s.amount} (${s.nextBeastHp}/${s.beastMaxHp} HP).`;
  if (s.reverted) return `${who}${s.beastName} dropped to 0 HP — reverted!${s.leftover > 0 ? ` Carry-over damage: ${s.leftover}.` : ''}`;
  return `${who}Wild Shape (${s.beastName}) took ${s.amount} damage (${s.nextBeastHp}/${s.beastMaxHp} HP).`;
}
