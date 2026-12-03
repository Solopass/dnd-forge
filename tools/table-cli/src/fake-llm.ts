/**
 * A stand-in "model" for `--fake-llm` and the tests: no network, no randomness. It walks at the nearest foe and
 * uses the first usable action on it. Real models are checked by the same rules code, so this exercises the whole turn.
 */
import { visibleOthers, type TurnDecision } from './ai-prompt';
import type { LlmClient, LlmRequest } from './llm';

export function heuristicDecision(req: LlmRequest): TurnDecision {
  const view = req.view;
  if (!view) return { action: { type: 'dodge' } };
  const foe = visibleOthers(view, 12).find((o) => o.node.kind !== 'pc' && o.node.kind !== 'summon' && o.node.healthBand !== 'down');
  const attack = view.activities.find((a) => a.type === 'attack' || a.type === 'save');
  if (!foe || !attack) return { action: { type: 'dodge' } };
  const base: TurnDecision = {
    action: { type: 'activity', activityId: attack.id, targetId: foe.node.id },
    ...(typeof foe.node.x === 'number' && typeof foe.node.y === 'number' ? { move: { x: foe.node.x, y: foe.node.y } } : {}),
    say: `${view.character.name} goes for ${foe.node.name}.`,
  };
  return base;
}

/** A fake client. `script` may return a raw reply string, a decision, or throw/return a truncated reply to test failures. */
export function createFakeLlm(
  script: (req: LlmRequest, call: number) => string | TurnDecision | { truncated: true; text?: string } | Promise<string | TurnDecision | { truncated: true; text?: string }> = (req) => heuristicDecision(req)
): LlmClient & { calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  return {
    calls,
    async chat(req) {
      calls.push(req);
      const out = await script(req, calls.length);
      if (typeof out === 'string') return { text: out, truncated: false };
      if ('truncated' in out) return { text: out.text ?? '{"action":{"ty', truncated: true };
      if (req.schemaName === 'say') return { text: JSON.stringify({ say: out.say ?? 'Hm.' }), truncated: false };
      return { text: JSON.stringify(out), truncated: false };
    },
  };
}
