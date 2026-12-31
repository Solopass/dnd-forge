/**
 * "Has anything the person owns changed since the last backup?" kept in memory only.
 * The db.ts save/delete helpers call `noteDataChanged()`; the backup slice reads `pendingChangeSince()`.
 * Rebuildable startup writes (built-in compendium, Free5e auto-sync) do not call it.
 */

let pendingSince: number | null = null;
let lastTouch = 0;

export function noteDataChanged(now: number = Date.now()): void {
  if (pendingSince === null) pendingSince = now;
  lastTouch = now;
}

/** Epoch ms of the first change not yet backed up, or null. */
export function pendingChangeSince(): number | null {
  return pendingSince;
}

/** Call after a successful backup that started at `startedAt`; changes made during the write (including same-ms) stay pending. */
export function markBackedUp(startedAt: number): void {
  pendingSince = lastTouch < startedAt ? null : lastTouch;
}

export function resetChangeTracker(): void {
  pendingSince = null;
  lastTouch = 0;
}
