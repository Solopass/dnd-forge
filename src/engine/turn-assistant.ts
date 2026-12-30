export const TURN_ASSISTANT_STORAGE_KEY = 'dnd-forge-turn-assistant-enabled';

export function readTurnAssistantEnabled(): boolean {
  try {
    return localStorage.getItem(TURN_ASSISTANT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveTurnAssistantEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(TURN_ASSISTANT_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // best effort
  }
}

export interface TurnAssistantOptions {
  actions: string[];
  bonusActions: string[];
  reactions: string[];
  concentrationSpell: string | null;
}

export interface TurnAssistantActivityLike {
  name?: string;
  kind?: string;
  castingTime?: string;
  description?: string;
  actionEconomy?: string;
  prepared?: boolean;
  level?: number;
}

export interface TurnAssistantCharacterLike {
  conditions?: readonly string[];
  activeConditions?: readonly string[];
  concentrationSpell?: string | null;
  activities?: readonly TurnAssistantActivityLike[];
  spells?: readonly TurnAssistantActivityLike[];
  attacks?: readonly TurnAssistantActivityLike[];
  features?: readonly TurnAssistantActivityLike[];
  classFeatures?: readonly TurnAssistantActivityLike[];
}

const DEFAULT_ACTIONS = ['Attack', 'Cast a Spell', 'Dash', 'Disengage', 'Dodge', 'Help', 'Hide', 'Ready'];
const DEFAULT_REACTIONS = ['Opportunity Attack'];

function extractConcentrationSpell(char: TurnAssistantCharacterLike | null | undefined): string | null {
  if (!char) return null;
  if (typeof char.concentrationSpell === 'string' && char.concentrationSpell.trim()) {
    return char.concentrationSpell.trim();
  }
  const active = [...(char.activeConditions ?? []), ...(char.conditions ?? [])];
  for (const cond of active) {
    if (cond.trim().toLowerCase().startsWith('concentrating')) {
      const colonIdx = cond.indexOf(':');
      if (colonIdx !== -1) {
        const spell = cond.slice(colonIdx + 1).trim();
        return spell || 'Unknown spell';
      }
      return 'Active concentration spell';
    }
  }
  return null;
}

function classifyEconomy(item: TurnAssistantActivityLike): 'action' | 'bonus' | 'reaction' | null {
  const eco = `${item.actionEconomy ?? ''} ${item.castingTime ?? ''}`.toLowerCase();
  if (eco.includes('bonus')) return 'bonus';
  if (eco.includes('reaction')) return 'reaction';
  if (eco.includes('action')) return 'action';
  const desc = (item.description ?? '').toLowerCase();
  if (desc.includes('as a bonus action') || desc.includes('bonus action,')) return 'bonus';
  if (desc.includes('as a reaction') || desc.includes('when you are hit')) return 'reaction';
  return null;
}

/**
 * Derives a compact list of legal Action, Bonus Action, and Reaction options
 * for the active character, plus any active Concentration spell.
 */
export function analyzeTurnOptions(char: TurnAssistantCharacterLike | null | undefined): TurnAssistantOptions {
  const actions = new Set<string>(DEFAULT_ACTIONS);
  const bonusActions = new Set<string>();
  const reactions = new Set<string>(DEFAULT_REACTIONS);

  if (char) {
    for (const attack of char.attacks ?? []) {
      if (attack.name?.trim()) actions.add(attack.name.trim());
    }

    for (const act of char.activities ?? []) {
      const label = act.name?.trim();
      if (!label) continue;
      if (act.prepared === false && (act.level ?? 0) > 0) continue;
      const bucket = classifyEconomy(act);
      if (bucket === 'bonus') bonusActions.add(label);
      else if (bucket === 'reaction') reactions.add(label);
      else if (bucket === 'action' || act.kind === 'attack' || act.kind === 'weapon') actions.add(label);
    }

    for (const spell of char.spells ?? []) {
      const isPrepared = spell.prepared !== false || spell.level === 0;
      if (!isPrepared || !spell.name?.trim()) continue;
      const bucket = classifyEconomy(spell);
      if (bucket === 'bonus') bonusActions.add(spell.name.trim());
      else if (bucket === 'reaction') reactions.add(spell.name.trim());
      else if (bucket === 'action') actions.add(spell.name.trim());
    }

    for (const feat of [...(char.features ?? []), ...(char.classFeatures ?? [])]) {
      const label = feat.name?.trim();
      if (!label) continue;
      const bucket = classifyEconomy(feat);
      if (bucket === 'bonus') bonusActions.add(label);
      else if (bucket === 'reaction') reactions.add(label);
    }
  }

  return {
    actions: Array.from(actions).slice(0, 10),
    bonusActions: Array.from(bonusActions).slice(0, 8),
    reactions: Array.from(reactions).slice(0, 8),
    concentrationSpell: extractConcentrationSpell(char),
  };
}

/**
 * Returns a warning message if casting `newSpellName` would break the current
 * Concentration spell, otherwise null.
 */
export function getConcentrationOverwriteWarning(
  currentConcentration: string | null | undefined,
  newSpellName: string,
  newSpellRequiresConcentration: boolean
): string | null {
  if (!currentConcentration?.trim() || !newSpellRequiresConcentration) return null;
  const next = newSpellName.trim() || 'this spell';
  return `Casting ${next} will end your concentration on ${currentConcentration.trim()}.`;
}
