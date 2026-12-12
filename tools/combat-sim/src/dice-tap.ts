/**
 * Records every roll the app makes, so the logs can show the d20, the modifiers and the damage dice. `run.ts` points the
 * app's `dice` imports here; nothing in the app changes. Under Vitest there is no such alias and the list stays empty.
 */
import * as dice from '../../../src/engine/dice.ts';

export * from '../../../src/engine/dice.ts';

let rolls: dice.DiceRollResult[] = [];

export const evaluateDiceExpression: typeof dice.evaluateDiceExpression = (...args) => {
  const result = dice.evaluateDiceExpression(...args);
  rolls.push(result);
  return result;
};

/** The rolls since the last call, oldest first. */
export function takeRolls(): dice.DiceRollResult[] {
  const out = rolls;
  rolls = [];
  return out;
}

export function describeRoll(r: dice.DiceRollResult): string {
  const faces = r.terms.map((t) => `${t.expression.replace(/^\+/, '')} [${t.kept.join(',')}${t.dropped.length ? ` dropped ${t.dropped.join(',')}` : ''}]`);
  return `${r.expression}: ${faces.join(' + ')}${r.flatModifier ? ` ${r.flatModifier > 0 ? '+' : '-'} ${Math.abs(r.flatModifier)}` : ''} = ${r.total}`;
}
