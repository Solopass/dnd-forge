import type { CompendiumEntity } from '../types/compendium';

export interface EncounterPreset {
  id: string;
  name: string;
  items: Array<{ entityId: string; name: string; count: number }>;
}

export const ENCOUNTER_PRESETS_KEY = 'sidereroll-encounter-presets';
export const ENCOUNTER_WAVES_KEY = 'sidereroll-encounter-waves';
export const WAVES_CHANGED_EVENT = 'sidereroll-waves-changed';

function isValidPreset(value: unknown): value is EncounterPreset {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.name === 'string' && Array.isArray(v.items);
}

function readEncounterList(key: string): EncounterPreset[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter(isValidPreset) : [];
  } catch {
    return [];
  }
}

export const MAX_WAVE_ITEM_COUNT = 50;

function saveEncounterList(key: string, next: EncounterPreset[]): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function readEncounterPresets(): EncounterPreset[] {
  return readEncounterList(ENCOUNTER_PRESETS_KEY);
}

export function saveEncounterPresets(next: EncounterPreset[]): void {
  saveEncounterList(ENCOUNTER_PRESETS_KEY, next);
}

export function readWaveQueue(): EncounterPreset[] {
  return readEncounterList(ENCOUNTER_WAVES_KEY);
}

export function saveWaveQueue(next: EncounterPreset[]): boolean {
  const saved = saveEncounterList(ENCOUNTER_WAVES_KEY, next);
  if (saved) {
    try {
      window.dispatchEvent(new Event(WAVES_CHANGED_EVENT));
    } catch {
      // ignore non-DOM environments
    }
  }
  return saved;
}

export function resolvePresetMonsters(
  preset: EncounterPreset,
  compendiumMonsters: readonly CompendiumEntity[]
): CompendiumEntity[] {
  const out: CompendiumEntity[] = [];
  for (const item of preset.items) {
    if (!item || typeof item.name !== 'string') continue;
    const match =
      compendiumMonsters.find((m) => m.id === item.entityId) ??
      compendiumMonsters.find((m) => m.name.toLowerCase() === item.name.toLowerCase());
    if (!match) continue;
    const count = Number.isFinite(item.count)
      ? Math.min(MAX_WAVE_ITEM_COUNT, Math.max(1, Math.floor(item.count)))
      : 1;
    for (let i = 0; i < count; i++) {
      out.push(match);
    }
  }
  return out;
}

export interface PoppedWaveResult {
  wave: EncounterPreset;
  monsters: CompendiumEntity[];
  remaining: EncounterPreset[];
}

export function popNextWave(
  compendiumMonsters: readonly CompendiumEntity[]
): { ok: true; result: PoppedWaveResult } | { ok: false; empty?: boolean; waveName?: string; storageError?: boolean } {
  const queue = readWaveQueue();
  const [head, ...rest] = queue;
  if (!head) return { ok: false, empty: true };
  const monsters = resolvePresetMonsters(head, compendiumMonsters);
  if (monsters.length === 0) {
    return { ok: false, waveName: head.name };
  }
  if (!saveWaveQueue(rest)) {
    return { ok: false, waveName: head.name, storageError: true };
  }
  return { ok: true, result: { wave: head, monsters, remaining: rest } };
}
