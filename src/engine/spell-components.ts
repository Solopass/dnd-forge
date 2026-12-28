import type { CompendiumEntity } from '../types/compendium';

export interface ParsedSpellComponents {
  hasVerbal: boolean;
  hasSomatic: boolean;
  hasMaterial: boolean;
  /** Text inside parentheses after `M`, if present. */
  materialText?: string;
  /** Lowest parsed gp cost for costly material components (e.g. 300 for "300 gp"). */
  gpValue?: number;
  /** True if the component text indicates the spell consumes the material. */
  consumed: boolean;
}

export interface SpellComponentCheck {
  ok: boolean;
  costly: boolean;
  consumed: boolean;
  gpValue?: number;
  matchingItemId?: string;
  warning?: string;
}

const GP_MULTIPLIER: Record<string, number> = {
  cp: 0.01,
  sp: 0.1,
  ep: 0.5,
  gp: 1,
  pp: 10,
};

/** Parses standard 5e component text (e.g. "V, S, M (a diamond worth 300 gp, which the spell consumes)"). */
export function parseSpellComponents(raw?: string): ParsedSpellComponents {
  if (!raw || !raw.trim()) {
    return { hasVerbal: false, hasSomatic: false, hasMaterial: false, consumed: false };
  }
  const text = raw.trim();
  const parenMatch = /\(([^)]+)\)/.exec(text);
  const materialText = parenMatch?.[1]?.trim();
  const head = parenMatch ? text.slice(0, parenMatch.index) : text;

  const hasVerbal = /\bV\b/i.test(head);
  const hasSomatic = /\bS\b/i.test(head);
  const hasMaterial = /\bM\b/i.test(head) || Boolean(materialText);
  const consumed = Boolean(materialText && /\bconsumes?\b/i.test(materialText));

  let gpValue: number | undefined;
  if (materialText) {
    const costMatch = /(\d[\d,]*(?:\.\d+)?)\s*\+?\s*(cp|sp|ep|gp|pp)\b/i.exec(materialText);
    if (costMatch?.[1] && costMatch[2]) {
      const amount = Number.parseFloat(costMatch[1].replace(/,/g, ''));
      const mult = GP_MULTIPLIER[costMatch[2].toLowerCase()] ?? 1;
      if (Number.isFinite(amount) && amount > 0) {
        gpValue = Math.round(amount * mult * 100) / 100;
      }
    }
  }

  return {
    hasVerbal,
    hasSomatic,
    hasMaterial,
    ...(materialText ? { materialText } : {}),
    ...(gpValue !== undefined ? { gpValue } : {}),
    consumed,
  };
}

function normalizeMaterialWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(
      /\b(?:a|an|the|of|worth|at|least|which|spell|consumes?|gp|sp|cp|pp|ep|for|each|and|or|with|that|from|into|onto|upon|some|such|this|then|them|have|been|will|both|cost|value|total|used|more|than|made|make|over|under|same|only|also|when|where)\b/g,
      ' '
    )
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
}

/** Checks a character's inventory for costly/consumed spell material components. */
export function checkSpellComponent(
  componentsRaw: string | undefined,
  items: readonly Pick<CompendiumEntity, 'id' | 'name' | 'category' | 'quantity'>[]
): SpellComponentCheck {
  const parsed = parseSpellComponents(componentsRaw);
  const costly = parsed.gpValue !== undefined && parsed.gpValue > 0;
  if (!costly && !parsed.consumed) {
    return { ok: true, costly: false, consumed: false };
  }

  const keywords = parsed.materialText ? normalizeMaterialWords(parsed.materialText) : [];
  const physical = items.filter(
    (it) => it.category !== 'spell' && it.category !== 'feat' && it.category !== 'feature' && (it.quantity ?? 1) > 0
  );
  const match = keywords.length > 0
    ? physical.find((it) => {
        const lower = it.name.toLowerCase();
        return keywords.some((kw) => lower.includes(kw));
      })
    : undefined;

  if (match) {
    return {
      ok: true,
      costly,
      consumed: parsed.consumed,
      ...(parsed.gpValue !== undefined ? { gpValue: parsed.gpValue } : {}),
      matchingItemId: match.id,
      ...(parsed.consumed ? { warning: `Consumes ${match.name} on cast.` } : {}),
    };
  }

  const detail = [
    parsed.gpValue !== undefined ? `${parsed.gpValue} gp material` : 'material component',
    parsed.consumed ? 'consumed on cast' : '',
  ].filter(Boolean).join(', ');
  return {
    ok: false,
    costly,
    consumed: parsed.consumed,
    ...(parsed.gpValue !== undefined ? { gpValue: parsed.gpValue } : {}),
    warning: `Check inventory: ${detail}${parsed.materialText ? ` (${parsed.materialText})` : ''}.`,
  };
}

/** Returns a single-unit inventory deduction descriptor when a spell consumes a matched material component. */
export function getConsumableComponentDeduction(
  componentsRaw: string | undefined,
  items: readonly Pick<CompendiumEntity, 'id' | 'name' | 'category' | 'quantity'>[]
): { itemId: string; itemName: string; delta: -1; remainingAfter: number } | null {
  const check = checkSpellComponent(componentsRaw, items);
  if (!check.consumed || !check.matchingItemId) return null;
  const item = items.find((it) => it.id === check.matchingItemId);
  if (!item) return null;
  const qty = Math.max(0, item.quantity ?? 1);
  if (qty <= 0) return null;
  return { itemId: item.id, itemName: item.name, delta: -1, remainingAfter: qty - 1 };
}
