export interface FavoriteRoll {
  id: string;
  label: string;
  expression: string;
}

const STORAGE_PREFIX = 'dnd-forge-favorite-rolls:';
const MAX_FAVORITE_ROLLS = 12;

export function readFavoriteRolls(characterId: string): FavoriteRoll[] {
  if (!characterId) return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${characterId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is FavoriteRoll =>
        typeof r === 'object' &&
        r !== null &&
        typeof r.id === 'string' &&
        typeof r.label === 'string' &&
        typeof r.expression === 'string'
    );
  } catch {
    return [];
  }
}

export function saveFavoriteRolls(characterId: string, rolls: readonly FavoriteRoll[]): void {
  if (!characterId) return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${characterId}`, JSON.stringify(rolls.slice(0, MAX_FAVORITE_ROLLS)));
  } catch {
    // best effort storage
  }
}

export function addFavoriteRoll(
  characterId: string,
  label: string,
  expression: string
): FavoriteRoll[] {
  const cleanLabel = label.trim();
  const cleanExpr = expression.trim();
  if (!characterId || !cleanLabel || !cleanExpr) return readFavoriteRolls(characterId);
  const existing = readFavoriteRolls(characterId);
  const entry: FavoriteRoll = {
    id: `fav-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    label: cleanLabel,
    expression: cleanExpr,
  };
  const next = [entry, ...existing].slice(0, MAX_FAVORITE_ROLLS);
  saveFavoriteRolls(characterId, next);
  return next;
}

export function removeFavoriteRoll(characterId: string, rollId: string): FavoriteRoll[] {
  const next = readFavoriteRolls(characterId).filter((r) => r.id !== rollId);
  saveFavoriteRolls(characterId, next);
  return next;
}
