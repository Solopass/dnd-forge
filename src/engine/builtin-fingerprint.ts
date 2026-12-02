/**
 * A short fingerprint of the built-in content set (app version + number of ids + the sorted ids).
 * The store compares it with the one saved after the last startup upsert: if it is the same and the
 * rows are still in the database, re-writing ~4,000 built-in entries is skipped.
 * FNV-1a (32 bit): not a security hash, only a cheap "did the built-in set change" check.
 */
export function builtinFingerprint(version: string, ids: readonly string[]): string {
  const sorted = [...new Set(ids)].sort();
  let h = 0x811c9dc5;
  const feed = (s: string): void => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= 0x1f; // separator so ["ab","c"] differs from ["a","bc"]
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  feed(version);
  feed(String(sorted.length));
  for (const id of sorted) feed(id);
  return h.toString(16).padStart(8, '0');
}

export const BUILTIN_FINGERPRINT_KEY = 'sidereroll-builtin-fp';
