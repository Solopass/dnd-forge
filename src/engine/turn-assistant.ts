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

export interface TurnConditionTip {
  condition: string;
  suggestion: string;
  slot: 'action' | 'move' | 'info';
}

export interface TurnAssistantOptions {
  actions: string[];
  bonusActions: string[];
  reactions: string[];
  concentrationSpell: string | null;
  conditionTips: TurnConditionTip[];
  heroicInspirationAvailable?: boolean;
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
  ruleset?: '2014' | '2024' | 'homebrew' | string;
  inspiration?: boolean;
  heroicInspiration?: boolean;
  conditions?: readonly string[];
  activeConditions?: readonly string[];
  concentrationSpell?: string | null;
  activities?: readonly TurnAssistantActivityLike[];
  spells?: readonly TurnAssistantActivityLike[];
  attacks?: readonly TurnAssistantActivityLike[];
  features?: readonly TurnAssistantActivityLike[];
  classFeatures?: readonly TurnAssistantActivityLike[];
}

const DEFAULT_ACTIONS_2014 = ['Attack', 'Cast a Spell', 'Dash', 'Disengage', 'Dodge', 'Help', 'Hide', 'Ready'];
const DEFAULT_ACTIONS_2024 = ['Attack', 'Dash', 'Disengage', 'Dodge', 'Help', 'Hide', 'Influence', 'Magic', 'Ready', 'Search', 'Study', 'Utilize'];
const DEFAULT_REACTIONS = ['Opportunity Attack'];

const CONDITION_TIPS: ReadonlyArray<{ match: string; label: string; suggestion: string; slot: TurnConditionTip['slot'] }> = [
  { match: 'prone', label: 'Prone', suggestion: 'Stand Up (half speed; requires speed > 0)', slot: 'move' },
  { match: 'grappled', label: 'Grappled', suggestion: 'Escape Grapple (Athletics/Acrobatics)', slot: 'action' },
  { match: 'restrained', label: 'Restrained', suggestion: 'Escape Restraint (attacks have disadv.)', slot: 'action' },
  { match: 'blinded', label: 'Blinded', suggestion: 'Attacks have disadv.; foes have adv.', slot: 'info' },
  { match: 'poisoned', label: 'Poisoned', suggestion: 'Attacks & ability checks have disadv.', slot: 'info' },
  { match: 'frightened', label: 'Frightened', suggestion: "Can't approach source; checks/attacks have disadv. while source is in sight", slot: 'info' },
  { match: 'stunned', label: 'Stunned', suggestion: "Can't take actions or reactions", slot: 'info' },
  { match: 'paralyzed', label: 'Paralyzed', suggestion: "Can't take actions or reactions", slot: 'info' },
  { match: 'unconscious', label: 'Unconscious', suggestion: "Can't take actions or reactions", slot: 'info' },
  { match: 'incapacitated', label: 'Incapacitated', suggestion: "Can't take actions or reactions", slot: 'info' },
  { match: 'petrified', label: 'Petrified', suggestion: "Can't take actions or reactions", slot: 'info' },
];

const INCAPACITATING_CONDITIONS = new Set(['Stunned', 'Paralyzed', 'Unconscious', 'Incapacitated', 'Petrified']);

function extractConditionTips(char: TurnAssistantCharacterLike | null | undefined): TurnConditionTip[] {
  if (!char) return [];
  const raw = [...(char.activeConditions ?? []), ...(char.conditions ?? [])]
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  if (raw.length === 0) return [];
  const tips: TurnConditionTip[] = [];
  const seen = new Set<string>();
  for (const entry of CONDITION_TIPS) {
    if (seen.has(entry.label)) continue;
    if (raw.some((c) => c === entry.match || c.startsWith(`${entry.match}:`) || c.startsWith(`${entry.match} (`))) {
      seen.add(entry.label);
      tips.push({ condition: entry.label, suggestion: entry.suggestion, slot: entry.slot });
    }
  }
  return tips;
}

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
  if (desc.includes('as a bonus action') || desc.includes('bonus action,') || /\btake a bonus action\b/.test(desc)) return 'bonus';
  if (desc.includes('as a reaction') || desc.includes('when you are hit') || /\buse your reaction\b/.test(desc)) return 'reaction';
  return null;
}

/**
 * Derives a compact list of legal Action, Bonus Action, and Reaction options
 * for the active character, plus active Concentration and condition tips.
 */
export function analyzeTurnOptions(char: TurnAssistantCharacterLike | null | undefined): TurnAssistantOptions {
  const conditionTips = extractConditionTips(char);
  const heroicInspirationAvailable = Boolean(char?.heroicInspiration || char?.inspiration);
  if (conditionTips.some((t) => INCAPACITATING_CONDITIONS.has(t.condition))) {
    return {
      actions: [],
      bonusActions: [],
      reactions: [],
      concentrationSpell: null,
      conditionTips,
      ...(heroicInspirationAvailable ? { heroicInspirationAvailable: true } : {}),
    };
  }

  const actions = new Set<string>(char?.ruleset === '2024' ? DEFAULT_ACTIONS_2024 : DEFAULT_ACTIONS_2014);
  const bonusActions = new Set<string>();
  const reactions = new Set<string>(DEFAULT_REACTIONS);

  if (conditionTips.some((t) => t.condition === 'Grappled')) {
    actions.add('Escape Grapple');
  }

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
      else if (bucket === 'action') actions.add(label);
    }
  }

  return {
    actions: Array.from(actions),
    bonusActions: Array.from(bonusActions),
    reactions: Array.from(reactions),
    concentrationSpell: extractConcentrationSpell(char),
    conditionTips,
    ...(heroicInspirationAvailable ? { heroicInspirationAvailable: true } : {}),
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
