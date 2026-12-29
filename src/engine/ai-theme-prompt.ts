import { ThemeDefinition } from '../types/theme';
import { WorkspaceLayoutConfig } from '../types/layout';
import { BUILTIN_THEMES, computeContrastRatio } from './themes';
import { normalizeLayoutConfig } from './layout-engine';
import { decodeSetupShareCode, sanitizeThemeDefinition } from './setup-sharing';

export type AiDesignTarget = 'theme' | 'layout' | 'both';

export interface AiThemePromptRequest {
  description: string;
  target: AiDesignTarget;
  moods?: string[];
  colorScheme?: 'auto' | 'dark' | 'light';
  currentTheme?: ThemeDefinition;
  currentLayout?: WorkspaceLayoutConfig;
}

export interface AiThemeParseResult {
  theme?: ThemeDefinition;
  layout?: WorkspaceLayoutConfig;
  contrastRatio?: number;
  warnings: string[];
}

export interface AiEndpointSettings {
  baseUrl: string;
  model: string;
}

export const AI_ENDPOINT_STORAGE_KEY = 'dnd-forge-ai-theme-endpoint';

export const AI_VIBE_PRESETS: Array<{ label: string; description: string; moods: string[] }> = [
  {
    label: 'Cozy Tavern',
    description: 'Warm candlelit tavern parchment with rich oak surfaces, brass gold buttons, and tavern-red accents.',
    moods: ['Warm', 'Parchment', 'Comfortable'],
  },
  {
    label: 'Blood Moon Vampire',
    description: 'Gothic midnight obsidian with velvet burgundy panels, glowing crimson accents, and antique silver text.',
    moods: ['Grimdark', 'High Contrast', 'Sharp'],
  },
  {
    label: 'Starship Tactical HUD',
    description: 'Compact sci-fi tactical interface with deep navy glass, electric cyan buttons, amber warnings, and grid texture.',
    moods: ['Compact', 'Neon', 'Tactical'],
  },
  {
    label: 'Emerald Feywild',
    description: 'Enchanted woodland moss theme with bioluminescent teal, sunlit gold highlights, and rounded soft cards.',
    moods: ['Arcane', 'Rounded', 'Comfortable'],
  },
  {
    label: 'Readable E-Ink Light',
    description: 'Crisp high-contrast light mode inspired by printed books with ink-black text and restrained sapphire buttons.',
    moods: ['Light', 'High Contrast', 'Minimal'],
  },
];

const DEFAULT_THEME_SCHEMA = `{
  "name": "My Theme",
  "description": "Short description",
  "colorScheme": "dark",
  "tokens": {
    "bgBase": "#0d1117",
    "bgSurface": "#161b22",
    "bgElevated": "#21262d",
    "bgCardHeader": "#1b222c",
    "borderSubtle": "#30363d",
    "textPrimary": "#f0f6fc",
    "textSecondary": "#9ba3b0",
    "textMuted": "#7d8590",
    "accentBrand": "#3b82f6",
    "accentSecondary": "#f59e0b",
    "accentSuccess": "#3fb950",
    "accentDanger": "#f85149",
    "accentWarning": "#d29922",
    "accentTeal": "#2dd4bf",
    "accentMagenta": "#d946ef",
    "accentPurple": "#c084fc"
  },
  "overrides": {
    "btnInfoAccent": "#38bdf8",
    "btnSuccessAccent": "#34d399",
    "btnWarningAccent": "#fbbf24",
    "btnDangerAccent": "#fb7185",
    "btnPurpleAccent": "#c084fc",
    "btnTealAccent": "#2dd4bf",
    "btnGoldAccent": "#f59e0b",
    "btnDiceAccent": "#d946ef"
  },
  "typography": {
    "displayFont": "Inter | Cinzel | Fraunces | Space Grotesk | System",
    "bodyFont": "Inter | Fraunces | System",
    "monoFont": "JetBrains Mono | Fira Code | System Monospace",
    "fontScale": 1
  },
  "surface": {
    "radiusScale": "sharp | balanced | rounded | pill",
    "elevation": "flat | subtle | elevated | glass",
    "texture": "none | parchment | grid | noise",
    "density": "compact | comfortable | spacious"
  }
}`;

const DEFAULT_LAYOUT_SCHEMA = `{
  "id": "ai-custom-layout",
  "name": "Custom Layout",
  "gap": "tight | normal | wide",
  "widgets": [
    { "id": "vitals", "label": "Vitals & HP", "colSpan": 4, "heightPreset": "auto", "accent": "brand", "visible": true },
    { "id": "buffs_actions", "label": "Actions", "colSpan": 8, "heightPreset": "auto", "accent": "default", "visible": true }
  ]
}`;

export function buildAiThemePrompt(req: AiThemePromptRequest): string {
  const desc = req.description.trim() || 'A cohesive, readable D&D 5e character sheet theme';
  const moods = req.moods && req.moods.length > 0 ? req.moods.join(', ') : 'none specified';
  const schemeNote =
    req.colorScheme === 'light'
      ? 'Must use a light colorScheme with dark readable text.'
      : req.colorScheme === 'dark'
      ? 'Must use a dark colorScheme with light readable text.'
      : 'Choose dark or light based on the description.';

  const parts: string[] = [
    'You are designing a custom UI theme/layout for Sidereroll (a D&D 5e character sheet app).',
    'Return ONLY a single valid JSON object inside a ```json code block. No extra commentary.',
    '',
    `User request: ${desc}`,
    `Moods / style tags: ${moods}`,
    `Color scheme rule: ${schemeNote}`,
    'Contrast rule: textPrimary vs bgSurface MUST have WCAG contrast ratio >= 4.5:1 (prefer >= 7:1).',
    'Every color MUST be a valid 6-digit hex code like #1a202c.',
    'All buttons, badges, ability tiles (abStr..abCha), action economy (econAction, econBonus, econReaction, econFree), and vitals (vitalAc, vitalInit, vitalSpeed, vitalSpell, vitalHp, vitalTempHp) can be customized in "overrides".',
    '',
  ];

  if (req.target === 'theme') {
    parts.push('Output JSON matching this exact shape (omit any unused overrides):', DEFAULT_THEME_SCHEMA);
  } else if (req.target === 'layout') {
    const widgetIds = req.currentLayout?.widgets.map((w) => w.id).join(', ') ??
      'vitals, abilities, skills, conditions, buffs_actions, pinned_favorites, spells, inventory, party_inventory, features_notes, description, companions, combat_tracker, mini_vtt, dice_console, dm_notes, dm_loot, table_tools';
    parts.push(
      `Allowed widget ids: ${widgetIds}`,
      'Allowed colSpan values: 3, 4, 5, 6, 7, 8, 9, 10, 12.',
      'Allowed accent values: default, brand, gold.',
      'Output JSON matching this exact shape:',
      DEFAULT_LAYOUT_SCHEMA
    );
  } else {
    const widgetIds = req.currentLayout?.widgets.map((w) => w.id).join(', ') ??
      'vitals, abilities, skills, conditions, buffs_actions, spells, inventory, features_notes, dice_console';
    parts.push(
      'Output JSON with top-level "theme" and "layout" keys:',
      '{',
      `  "theme": ${DEFAULT_THEME_SCHEMA.replace(/\n/g, '\n  ')},`,
      `  "layout": ${DEFAULT_LAYOUT_SCHEMA.replace(/\n/g, '\n  ')}`,
      '}',
      `Allowed widget ids: ${widgetIds}`
    );
  }

  return parts.join('\n');
}

function extractJsonCandidate(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function parseAiThemeResponse(rawText: string): AiThemeParseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Paste a JSON response or FORGE-UI share code first.');
  }

  const warnings: string[] = [];

  if (trimmed.startsWith('FORGE-UI:')) {
    const bundle = decodeSetupShareCode(trimmed);
    const ratio = computeContrastRatio(bundle.theme.tokens.textPrimary, bundle.theme.tokens.bgSurface);
    if (ratio < 4.5) warnings.push(`Text contrast is low (${ratio}:1). Use Auto-Fix Contrast.`);
    return {
      theme: { ...bundle.theme, builtIn: false },
      layout: bundle.layout,
      contrastRatio: ratio,
      warnings,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonCandidate(trimmed));
  } catch {
    throw new Error('Could not find valid JSON in the pasted response.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected a JSON object for the theme or layout.');
  }

  const obj = parsed as Record<string, unknown>;
  let theme: ThemeDefinition | undefined;
  let layout: WorkspaceLayoutConfig | undefined;

  if (obj.theme && typeof obj.theme === 'object') {
    theme = sanitizeThemeDefinition(obj.theme as Partial<ThemeDefinition>);
  } else if (obj.tokens && typeof obj.tokens === 'object') {
    theme = sanitizeThemeDefinition(obj as Partial<ThemeDefinition>);
  }

  if (obj.layout && typeof obj.layout === 'object') {
    layout = normalizeLayoutConfig(obj.layout as Partial<WorkspaceLayoutConfig>);
  } else if (Array.isArray(obj.widgets)) {
    layout = normalizeLayoutConfig(obj as Partial<WorkspaceLayoutConfig>);
  }

  if (!theme && !layout) {
    // Graceful fallback: maybe the AI returned flat token keys directly
    const base = BUILTIN_THEMES[0]!;
    if (typeof obj.bgBase === 'string' || typeof obj.bgSurface === 'string' || typeof obj.accentBrand === 'string') {
      theme = sanitizeThemeDefinition({
        name: typeof obj.name === 'string' ? obj.name : 'AI Custom Theme',
        colorScheme: obj.colorScheme === 'light' ? 'light' : 'dark',
        tokens: { ...base.tokens, ...(obj as Partial<ThemeDefinition['tokens']>) },
      });
      warnings.push('Imported flat color palette into a full theme.');
    } else {
      throw new Error('JSON must contain a theme ("tokens" / "theme") or a layout ("widgets" / "layout").');
    }
  }

  let contrastRatio: number | undefined;
  if (theme) {
    theme = {
      ...theme,
      id: theme.id.startsWith('ai-') ? theme.id : `ai-${Date.now().toString(36)}`,
      author: theme.author ?? 'AI Designer',
      builtIn: false,
    };
    contrastRatio = computeContrastRatio(theme.tokens.textPrimary, theme.tokens.bgSurface);
    if (contrastRatio < 4.5) {
      warnings.push(`Text contrast is low (${contrastRatio}:1). Click Auto-Fix Contrast before applying.`);
    }
  }

  return { theme, layout, contrastRatio, warnings };
}

export function readAiEndpointSettings(): AiEndpointSettings {
  try {
    const raw = localStorage.getItem(AI_ENDPOINT_STORAGE_KEY);
    if (!raw) return { baseUrl: 'http://127.0.0.1:11440/v1', model: 'sol-fast' };
    const parsed = JSON.parse(raw) as Partial<AiEndpointSettings>;
    return {
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : 'http://127.0.0.1:11440/v1',
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : 'sol-fast',
    };
  } catch {
    return { baseUrl: 'http://127.0.0.1:11440/v1', model: 'sol-fast' };
  }
}

export function saveAiEndpointSettings(settings: AiEndpointSettings): void {
  try {
    localStorage.setItem(AI_ENDPOINT_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function isAllowedLocalOrHttpsEndpoint(url: string): boolean {
  try {
    const parsed = new URL(url);
    const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]';
    return isLocal ? parsed.protocol === 'http:' || parsed.protocol === 'https:' : parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
