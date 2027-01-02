import { BUILTIN_PRESETS, type LayoutPreset } from '../engine/layout-preset';

export interface LayoutRulesConfig {
  combatPresetId: string | null;
  outOfCombatPresetId: string | null;
  characterPresetIds: Record<string, string>;
}

export const LAYOUT_RULES_KEY = 'sidereroll-layout-rules';
export const LAYOUT_RULES_EVENT = 'sidereroll-layout-rules-changed';

export const EMPTY_LAYOUT_RULES: LayoutRulesConfig = {
  combatPresetId: null,
  outOfCombatPresetId: null,
  characterPresetIds: {},
};

const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isSafePresetId(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length > 0 && SAFE_ID.test(trimmed) && !FORBIDDEN_KEYS.has(trimmed);
}

function cleanOptionalId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return isSafePresetId(trimmed) ? trimmed : null;
}

export function cleanLayoutRules(raw: unknown): LayoutRulesConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { combatPresetId: null, outOfCombatPresetId: null, characterPresetIds: {} };
  }
  const obj = raw as Record<string, unknown>;
  const characterPresetIds: Record<string, string> = {};
  if (obj.characterPresetIds && typeof obj.characterPresetIds === 'object' && !Array.isArray(obj.characterPresetIds)) {
    for (const [charId, presetId] of Object.entries(obj.characterPresetIds as Record<string, unknown>)) {
      const cleanChar = cleanOptionalId(charId);
      const cleanPreset = cleanOptionalId(presetId);
      if (cleanChar && cleanPreset) {
        characterPresetIds[cleanChar] = cleanPreset;
      }
    }
  }
  return {
    combatPresetId: cleanOptionalId(obj.combatPresetId),
    outOfCombatPresetId: cleanOptionalId(obj.outOfCombatPresetId),
    characterPresetIds,
  };
}

export function readLayoutRules(): LayoutRulesConfig {
  try {
    const raw = localStorage.getItem(LAYOUT_RULES_KEY);
    if (!raw) return { combatPresetId: null, outOfCombatPresetId: null, characterPresetIds: {} };
    return cleanLayoutRules(JSON.parse(raw));
  } catch {
    return { combatPresetId: null, outOfCombatPresetId: null, characterPresetIds: {} };
  }
}

export function writeLayoutRules(rules: LayoutRulesConfig): void {
  try {
    const clean = cleanLayoutRules(rules);
    localStorage.setItem(LAYOUT_RULES_KEY, JSON.stringify(clean));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(LAYOUT_RULES_EVENT));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function resolvePresetById(
  presetId: string | null | undefined,
  savedPresets: readonly LayoutPreset[]
): LayoutPreset | null {
  if (!presetId) return null;
  return (
    savedPresets.find((p) => p.id === presetId) ??
    BUILTIN_PRESETS.find((p) => p.id === presetId) ??
    null
  );
}

export function layoutRulesForBackup(): LayoutRulesConfig {
  return readLayoutRules();
}

export function restoreLayoutRulesFromBackup(raw: unknown, mode: 'merge' | 'replace'): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const incoming = cleanLayoutRules(raw);
  if (mode === 'replace') {
    writeLayoutRules(incoming);
    return;
  }
  const current = readLayoutRules();
  writeLayoutRules({
    combatPresetId: current.combatPresetId ?? incoming.combatPresetId,
    outOfCombatPresetId: current.outOfCombatPresetId ?? incoming.outOfCombatPresetId,
    characterPresetIds: { ...incoming.characterPresetIds, ...current.characterPresetIds },
  });
}
