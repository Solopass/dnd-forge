import type { OverridableStat, StatModifier } from '../types/core';
import type { BreakdownPart, StatBreakdown } from '../types/breakdown';

/**
 * The one builder the resolver computes a number WITH, so the number and its explanation cannot drift apart.
 * Order: base -> adds -> sets ("your score is N") -> min ("at least N") -> override. Pure.
 */

export type PartInput = Omit<BreakdownPart, 'applied'> & { applied?: number };

export interface BreakdownBuilder {
  /** Running total so far (before any override). */
  total(): number;
  /** A plain base or add part (applied defaults to value). */
  add(part: PartInput): void;
  /** Setters (`kind: 'set'`, value = the number it sets): the best one counts, only when it beats the running total. */
  applySets(candidates: PartInput[]): void;
  /** Floors (`kind: 'min'`, value = the lowest total): the best one tops the total up. */
  applyMin(candidates: PartInput[]): void;
  /** A hand override replaces the whole total; the computed value stays visible. */
  applyOverride(value: number | null | undefined): void;
  finish(): StatBreakdown;
}

export function startBreakdown(label: string, base: PartInput | PartInput[], unit?: StatBreakdown['unit']): BreakdownBuilder {
  const parts: BreakdownPart[] = [];
  let running = 0;
  const push = (p: PartInput, applied: number): void => {
    parts.push({ ...p, applied });
    running += applied;
  };
  const best = (candidates: PartInput[], kindWord: string): void => {
    let winner: PartInput | undefined;
    for (const c of candidates) if (!winner || c.value > winner.value) winner = c;
    for (const c of candidates) {
      if (c === winner && c.value > running) push(c, c.value - running);
      else push({ ...c, ignored: c.ignored ?? (c === winner ? `Your total is already ${kindWord}` : 'A better one applies') }, 0);
    }
  };
  for (const b of Array.isArray(base) ? base : [base]) push({ ...b, kind: 'base' }, b.applied ?? b.value);
  let overridden = false;
  return {
    total: () => running,
    add: (p) => push(p, p.applied ?? p.value),
    applySets: (c) => best(c.map((x) => ({ ...x, kind: 'set' as const })), 'higher'),
    applyMin: (c) => best(c.map((x) => ({ ...x, kind: 'min' as const })), 'higher'),
    applyOverride: (value) => {
      if (value === null || value === undefined || overridden) return;
      overridden = true;
      push({ kind: 'override', label: 'Override', value, source: { kind: 'manual', name: 'Set by hand' } }, value - running);
    },
    finish: () => ({ label, parts, total: running, ...(unit ? { unit } : {}) }),
  };
}

/** Rebuilds the `OverridableStat` the rest of the app reads, keeping the existing modifier ids (`asi-*`, `set-*`, `ac-floor`...). */
export function toOverridable(b: StatBreakdown): OverridableStat<number> {
  let base = 0;
  let override: number | null = null;
  const order: string[] = [];
  const groups = new Map<string, StatModifier>();
  b.parts.forEach((p, i) => {
    if (p.kind === 'base') base += p.applied;
    else if (p.kind === 'override') override = p.value;
    else if (!p.ignored) {
      const id = p.modId ?? `part-${i}`;
      const g = groups.get(id);
      if (g) g.value += p.applied;
      else {
        groups.set(id, { id, source: p.modSource ?? p.label, value: p.applied });
        order.push(id);
      }
    }
  });
  return { base, modifiers: order.map((id) => groups.get(id)!), override, final: b.total };
}

const signed = (n: number): string => `${n < 0 ? '-' : '+'}${Math.abs(n)}`;

/** The whole sum in one line: "Chain Mail 16, DEX +2, Shield +2 = 20". For `aria-label`s and plain tooltips. */
export function breakdownText(b: StatBreakdown): string {
  const bits = b.parts
    .filter((p) => !p.ignored)
    .map((p, i) => {
      if (p.kind === 'set') return `${p.label} sets ${p.value}`;
      if (p.kind === 'min') return `${p.label} at least ${p.value}`;
      if (p.kind === 'override') return `Override ${p.value}`;
      if (p.display) return `${p.display}`;
      return i === 0 ? `${p.label} ${p.value}` : `${p.label} ${signed(p.value)}`;
    });
  return `${bits.join(', ')} = ${b.total}${b.unit ? ` ${b.unit}` : ''}`;
}

/** Short form for a roll card: "+7 = DEX 4, Proficiency bonus +3". Dice and greyed-out parts are left out. */
export function breakdownLine(b: StatBreakdown, shownTotal: number = b.total): string {
  const bits = b.parts
    .filter((p) => !p.ignored && !p.display)
    .map((p, i) => (i === 0 ? `${p.label} ${p.value}` : `${p.label} ${signed(p.applied)}`));
  return `${signed(shownTotal)} = ${bits.join(', ')}`.slice(0, 200);
}
