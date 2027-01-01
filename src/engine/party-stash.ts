import type { CompendiumEntity } from '../types/compendium';

/**
 * One change to the shared party stash, sent as a delta so two players editing at the same moment
 * both keep their changes (a full-stash replace would drop one of them).
 * `delta` is the change in quantity. `item` is the full entry, sent when the stash did not have it yet.
 */
export interface PartyStashOp {
  id: string;
  name: string;
  category: CompendiumEntity['category'];
  delta: number;
  item?: CompendiumEntity;
}

/** The ops that turn `prev` into `next`, matched by id. */
export function diffPartyStash(prev: CompendiumEntity[], next: CompendiumEntity[]): PartyStashOp[] {
  const ops: PartyStashOp[] = [];
  const prevById = new Map(prev.map((e) => [e.id, e]));
  const nextById = new Map(next.map((e) => [e.id, e]));
  for (const [id, n] of nextById) {
    const p = prevById.get(id);
    const delta = (n.quantity ?? 1) - (p ? (p.quantity ?? 1) : 0);
    if (delta === 0) continue;
    ops.push({ id, name: n.name, category: n.category, delta, ...(p ? {} : { item: n }) });
  }
  for (const [id, p] of prevById) {
    if (!nextById.has(id)) ops.push({ id, name: p.name, category: p.category, delta: -(p.quantity ?? 1) });
  }
  return ops;
}

/** Apply ops to a stash. An entry is found by id, then by name + category; a missing one is added from `item`. */
export function applyPartyStashOps(stash: CompendiumEntity[], ops: PartyStashOp[]): CompendiumEntity[] {
  let out = stash;
  for (const op of ops) {
    let idx = out.findIndex((e) => e.id === op.id);
    if (idx < 0) idx = out.findIndex((e) => e.name === op.name && e.category === op.category);
    if (idx < 0) {
      if (op.delta > 0 && op.item) out = [{ ...op.item, quantity: op.delta }, ...out];
      continue;
    }
    const cur = out[idx]!;
    const qty = (cur.quantity ?? 1) + op.delta;
    out = qty > 0 ? out.map((e, i) => (i === idx ? { ...e, quantity: qty } : e)) : out.filter((_, i) => i !== idx);
  }
  return out;
}
